// POST { initData } -> { token, profile, isAdmin, canRating, lang }
// The browser can never choose its own identity: we verify Telegram's signature,
// upsert the profile, and mint a signed session token.
import { adminIds, clientIp, rateLimit, signToken, verifyInitData } from "@/lib/server";
import { q } from "@/lib/db";

export async function POST(req) {
  if (!rateLimit("auth:" + clientIp(req), 30, 60e3)) return Response.json({ error: "too many requests" }, { status: 429 });
  const { initData } = await req.json().catch(() => ({}));
  if (typeof initData !== "string" || initData.length > 4096) return Response.json({ error: "invalid initData" }, { status: 401 });
  let user = verifyInitData(initData, process.env.TELEGRAM_BOT_TOKEN);

  // Local development only (never active in production builds)
  if (!user && process.env.NODE_ENV !== "production" && !process.env.VERCEL && process.env.DEV_FAKE_TG_ID) {
    user = { id: Number(process.env.DEV_FAKE_TG_ID), first_name: "Dev" };
  }
  if (!user) {
    // Human-readable reason (safe to show: it reveals no secrets) so setup mistakes are easy to find.
    const reason = !initData ? "Откройте через Telegram (кнопка бота), а не в браузере / Telegram orqali oching"
      : !process.env.TELEGRAM_BOT_TOKEN ? "TELEGRAM_BOT_TOKEN не задан в .env"
      : "Подпись Telegram не прошла: токен в .env не от того бота, через которого открыто приложение (или данные устарели)";
    return Response.json({ error: "invalid initData", reason }, { status: 401 });
  }

  const name = ([user.first_name, user.last_name].filter(Boolean).join(" ") || user.username || "User").slice(0, 100);
  if (!Number.isSafeInteger(user.id)) return Response.json({ error: "invalid initData" }, { status: 401 });
  const p = (await q(`insert into profiles(tg_id,name) values ($1,$2)
    on conflict (tg_id) do update set name=excluded.name returning id,name,phone`, [user.id, name])).rows[0];

  const isAdmin = adminIds().includes(String(user.id));
  const canRating = isAdmin || (await q("select 1 from barbers where tg_id=$1 and rating_access limit 1", [user.id])).rowCount > 0;
  const token = await signToken(p.id);
  return Response.json({ token, profile: p, isAdmin, canRating, lang: user.language_code || null });
}
