"use client";

/** Log in via Telegram initData -> get our JWT. `sb` is the session handle used by lib/api.js.
 *  channel() polls every few seconds so the queue / bookings stay live (replaces realtime). */
export async function startSession() {
  const tg = window.Telegram?.WebApp;
  tg?.ready();
  tg?.expand();
  const r = await fetch("/api/auth/telegram", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ initData: tg?.initData || "" }),
  });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.reason || j.error || "auth failed"); }
  const { token, profile, isAdmin, canRating, lang } = await r.json();
  const sb = {
    token,
    channel() {
      const cbs = []; let iv = null;
      const ch = {
        on(_e, _c, cb) { cbs.push(cb); return ch; },
        subscribe() { iv = setInterval(() => document.visibilityState === "visible" && cbs.forEach((cb) => cb()), 6000); return ch; },
        stop() { clearInterval(iv); },
      };
      return ch;
    },
    removeChannel(ch) { ch?.stop(); },
  };
  return { sb, token, profile, isAdmin, canRating, tgLang: lang };
}
