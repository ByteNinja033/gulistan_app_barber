// All shop times are Uzbekistan local time (UTC+5, no DST).
const TZ = "Asia/Tashkent";
const pad = (n) => String(n).padStart(2, "0");

/** 'YYYY-MM-DD' for today + offset days in Tashkent. */
export const dayStr = (offset = 0) =>
  new Date(Date.now() + offset * 864e5).toLocaleDateString("en-CA", { timeZone: TZ });

/** 'HH:MM' in Tashkent. */
export const hm = (iso) =>
  new Date(iso).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

/** Short date label, e.g. "Fri, 14 Nov". */
export const dayLabel = (iso, locale) =>
  new Date(iso).toLocaleDateString(locale, { timeZone: TZ, weekday: "short", day: "numeric", month: "short" });

/** "Fri, 14 Nov · 15:30" */
export const dt = (iso, locale) => `${dayLabel(iso, locale)} · ${hm(iso)}`;

/** Local 'YYYY-MM-DD' + 'HH:MM' -> ISO string in UTC. */
export const toIso = (date, time) => new Date(`${date}T${time}:00+05:00`).toISOString();

/** Value for <input type="datetime-local"> -> ISO. */
export const localInputToIso = (v) => (v ? new Date(`${v}:00+05:00`).toISOString() : null);
export const nowInput = (addMin = 0) => {
  const d = new Date(Date.now() + addMin * 60e3 + 5 * 3600e3); // shift so UTC getters show Tashkent time
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};

export const money = (n) => Number(n || 0).toLocaleString("ru-RU");
export const sliceHM = (t) => (t || "").slice(0, 5); // "09:00:00" -> "09:00"
