// Server-only helpers (never import from client components)
import crypto from "crypto";
import { jwtVerify, SignJWT } from "jose";
import { q } from "./db";

const secret = () => {
  const s = process.env.AUTH_SECRET || (process.env.NODE_ENV !== "production" ? "dev-only-secret-change-me" : "");
  if (s.length < 16 || (process.env.NODE_ENV === "production" && s.length < 32)) throw new Error("AUTH_SECRET must be a long random string (32+ chars)");
  return new TextEncoder().encode(s);
};

/** Constant-time string comparison. */
export const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export const adminIds = () => (process.env.ADMIN_TG_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);

/** Tiny in-memory sliding-window rate limiter (per server process). Returns true if the call is allowed. */
export function rateLimit(key, max, windowMs) {
  const m = (globalThis.__rl ||= new Map()), now = Date.now();
  const hits = (m.get(key) || []).filter((t) => now - t < windowMs);
  if (hits.length >= max) { m.set(key, hits); return false; }
  hits.push(now); m.set(key, hits);
  if (m.size > 20000) for (const [k, v] of m) if (!v.length || now - v[v.length - 1] > 3600e3) m.delete(k);
  return true;
}
export const clientIp = (req) =>
  (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "local";

/** Validate Telegram Mini App initData (HMAC-SHA256 per Telegram docs). Returns the user or null. */
export function verifyInitData(initData, botToken, maxAgeSec = 86400) {
  if (!initData || !botToken) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get("hash");
  if (!hash) return null;
  p.delete("hash");
  const check = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("\n");
  const key = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const calc = crypto.createHmac("sha256", key).update(check).digest("hex");
  const a = Buffer.from(calc), b = Buffer.from(hash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Date.now() / 1000 - Number(p.get("auth_date")) > maxAgeSec) return null;
  try { return JSON.parse(p.get("user") || "null"); } catch { return null; }
}

export const signToken = (profileId) =>
  new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(profileId).setIssuedAt().setExpirationTime("24h").sign(secret());

/** Verify OUR session JWT, then re-check the user in the database. Admin rights are NOT stored in the token:
 *  they are derived from ADMIN_TG_IDS on every request, so removing an ID takes effect immediately. */
export async function requireUser(req) {
  const h = req.headers.get("authorization") || "";
  if (!h.startsWith("Bearer ")) return null;
  try {
    const { sub } = (await jwtVerify(h.slice(7), secret(), { algorithms: ["HS256"] })).payload;
    const p = (await q("select id, tg_id from profiles where id=$1", [sub])).rows[0];
    if (!p) return null;
    const isAdmin = adminIds().includes(String(p.tg_id));
    return { sub: p.id, tg_id: p.tg_id, isAdmin, app_role: isAdmin ? "admin" : "user" };
  } catch { return null; }
}

export async function tgSend(chatId, text) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chatId, text }),
    });
    return r.ok;
  } catch { return false; }
}

/** Local time in Uzbekistan, e.g. "14.11, 15:30" */
export const fmtLocal = (iso) =>
  new Date(iso).toLocaleString("ru-RU", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
