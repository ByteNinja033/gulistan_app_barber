"use client";
// Thin data layer. Every function takes the session object `sb` ({ token, ... }) and calls /api/rpc.
// Permissions are enforced on the server (lib/rpc.js); nothing here is a security boundary.
const auth = (token) => ({ "Content-Type": "application/json", Authorization: `Bearer ${token}` });
const call = async (sb, fn, ...args) => {
  const r = await fetch("/api/rpc", { method: "POST", headers: auth(sb.token), body: JSON.stringify({ fn, args }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "request failed");
  return j.data;
};

// ---------------------------------------------------------------- images
const OK_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 3 * 1024 * 1024;

/** Shrink phone photos (often 5-10 MB) to a max side of 1600 px JPEG before upload. */
async function compress(file, maxSide = 1600) {
  if (!OK_TYPES.includes(file.type)) throw new Error("JPG/PNG/WebP");
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { return file; }
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
  return blob && blob.size < file.size ? blob : file;
}

/** Upload a photo to the server. Returns its URL. */
export async function uploadImage(sb, uid, file) {
  const f = await compress(file);
  if (f.size > MAX_BYTES) throw new Error("max 3 MB");
  const fd = new FormData();
  fd.append("file", new Blob([f], { type: f.type || "image/jpeg" }), "photo");
  const r = await fetch("/api/upload", { method: "POST", headers: { Authorization: `Bearer ${sb.token}` }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "upload failed");
  return j.url;
}

/** Best-effort delete of a previously uploaded image by its URL. */
export async function removeImage(sb, url) {
  const m = /\/api\/media\/([^/?]+)/.exec(url || "");
  if (!m) return;
  try { await fetch("/api/upload?name=" + encodeURIComponent(m[1]), { method: "DELETE", headers: auth(sb.token) }); } catch {}
}

// ---------------------------------------------------------------- client
export const listShops = (sb) => call(sb, "listShops");
export const getShop = (sb, id) => call(sb, "getShop", id);
export const bumpView = (sb, id) => call(sb, "bumpView", id).catch(() => {});
export const addReview = (sb, r) => call(sb, "addReview", r);
export const freeSlots = (sb, barberId, day, minutes) => call(sb, "freeSlots", barberId, day, minutes);

/** Fire-and-forget Telegram alert; the server re-checks the booking, so this cannot be abused. */
export const notify = (token, bookingId, event) =>
  fetch("/api/notify-booking", { method: "POST", headers: auth(token), body: JSON.stringify({ bookingId, event }) }).catch(() => {});

export async function holdBarber(sb, token, barberId, phone, name) {
  const id = await call(sb, "holdBarber", barberId, phone, name || null);
  notify(token, id, "new");
  return id;
}
export async function bookSlot(sb, token, { barber, service, start, phone, name }) {
  const id = await call(sb, "bookSlot", { barber, service, start, phone, name: name || null });
  notify(token, id, "new");
  return id;
}
export async function cancelBooking(sb, token, bookingId) {
  await call(sb, "cancelBooking", bookingId);
  notify(token, bookingId, "cancel");
}
export const myBookings = (sb) => call(sb, "myBookings");

// ---------------------------------------------------------------- barber / owner
export const myWork = (sb) => call(sb, "myWork");
export const barberBookings = (sb, ids) => (ids.length ? call(sb, "barberBookings", ids) : Promise.resolve([]));
export const busyList = (sb, ids) => (ids.length ? call(sb, "busyList", ids) : Promise.resolve([]));

export const addBarber = (sb, row) => call(sb, "addBarber", row);
export const deleteBarber = (sb, id) => call(sb, "deleteBarber", id);
export const queueChange = (sb, id, delta) => call(sb, "queueChange", id, delta);
export const setStatus = (sb, id, status) => call(sb, "setStatus", id, status);
export const setProfile = (sb, id, phone, start, end) => call(sb, "setProfile", id, phone || "", start, end);
export const setBookingStatus = (sb, id, status) => call(sb, "setBookingStatus", id, status);

export const saveService = (sb, s) => call(sb, "saveService", s);
export const addService = (sb, barberId, name, price, dur) => call(sb, "addService", barberId, name, price, dur);
export const deleteService = (sb, id) => call(sb, "deleteService", id);
export const addBusy = (sb, barberId, starts, ends, note) => call(sb, "addBusy", barberId, starts, ends, note || null);
export const deleteBusy = (sb, id) => call(sb, "deleteBusy", id);

export async function startPayment(token, shopId) {
  const r = await fetch("/api/payments/create", { method: "POST", headers: auth(token), body: JSON.stringify({ shopId }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  const tg = window.Telegram?.WebApp;
  tg?.openLink ? tg.openLink(j.url) : window.open(j.url, "_blank");
}

// ---------------------------------------------------------------- admin (checked on the server)
export const adminStats = (sb) => call(sb, "adminStats");
export const adminShops = (sb) => call(sb, "adminShops");
export const adminCreateShop = (sb, s) => call(sb, "adminCreateShop", s);
export const adminUpdateShop = (sb, id, s) => call(sb, "adminUpdateShop", id, s);
export const adminDeleteShop = (sb, id) => call(sb, "adminDeleteShop", id);
export const adminSaveBarber = (sb, shopId, b) => call(sb, "adminSaveBarber", shopId, b);
export const adminDeleteBarber = (sb, id) => call(sb, "adminDeleteBarber", id);
export const adminActivate = (sb, id) => call(sb, "adminActivate", id);
export const adminExpire = (sb, id) => call(sb, "adminExpire", id);

// ---------------------------------------------------------------- private leaderboard (admin + granted barbers)
export const leaderboard = (sb) => call(sb, "leaderboard");
