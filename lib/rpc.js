// Server-only business logic + permissions, on PostgreSQL.
// Every function gets ctx = { uid, isAdmin } from the verified token and checks access itself.
import { q, tx } from "./db";

const MIN = 6e4, DAY = 864e5, TZ = "+05:00";
export class AppError extends Error {}
const fail = (m) => { throw new AppError(m); };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMG_RE = /^\/api\/media\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
/** Only our own uploaded images are accepted as photo URLs (no external/tracking/javascript: URLs). */
const img = (u) => (u == null || u === "" ? null : IMG_RE.test(String(u)) ? String(u) : fail("bad image"));
const str = (v, max) => String(v ?? "").trim().slice(0, max);
const svcName = (n) => {
  if (!n || typeof n !== "object") fail("bad name");
  const o = {}; for (const k of ["uz", "ru", "en"]) o[k] = str(n[k], 60);
  if (!o.uz && !o.ru && !o.en) fail("bad name");
  o.uz ||= o.ru || o.en; o.ru ||= o.uz; o.en ||= o.uz; return o;
};
const rows = async (sql, p, c) => (await q(sql, p, c)).rows;
const one = async (sql, p, c) => (await q(sql, p, c)).rows[0];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v) || lo)));
const hm = (t) => String(t || "").slice(0, 5);
const dayStart = (day, t) => new Date(`${day}T${hm(t)}:00${TZ}`);
const cleanPhone = (p) => { const s = String(p || "").replace(/[\s\-()]/g, ""); if (!/^\+?[0-9]{9,15}$/.test(s)) fail("invalid phone"); return s; };
const nm = (n) => { n = String(n || "").trim(); if (n.length < 2 || n.length > 60) fail("bad name"); return n; };
const live = (s) => s.sub_status !== "expired" && new Date(s.sub_ends_at) > Date.now();
const adminOnly = (ctx) => { if (!ctx.isAdmin) fail("forbidden"); };
const me = async (ctx, c) => (await one("select * from profiles where id=$1", [ctx.uid], c)) || fail("auth required");

const BARBER_PUB = "b.id,b.shop_id,b.name,b.experience_years,b.phone,b.avatar_url,b.status,b.queue_count,b.hold_until,b.work_start,b.work_end";
const SHOP_PUB = "s.id,s.name,s.address,s.kids,s.photos,s.views_month";

/** Barber + its shop's owner/subscription (optionally locking the barber row). */
async function barberRow(id, c, lock) {
  if (!UUID_RE.test(String(id))) return null;
  return one(`select b.*, s.owner_id, s.sub_status, s.sub_ends_at, s.name as shop_name from barbers b join shops s on s.id=b.shop_id
              where b.id=$1 ${lock ? "for update of b" : ""}`, [id], c);
}
const canManage = (ctx, b, tg) => ctx.isAdmin || b.owner_id === ctx.uid || (b.tg_id && b.tg_id === tg);
async function manage(ctx, id, c, lock) {
  const b = await barberRow(id, c, lock);
  if (!b || !canManage(ctx, b, (await me(ctx, c)).tg_id)) fail("forbidden");
  return b;
}

/** Attach services (and optionally private fields) to barbers. */
async function withServices(barbers) {
  if (!barbers.length) return barbers;
  const sv = await rows("select * from barber_services where barber_id = any($1) order by price_uzs", [barbers.map((b) => b.id)]);
  return barbers.map((b) => ({ ...b, barber_services: sv.filter((x) => x.barber_id === b.id) }));
}
const pubBarbers = (shopIds) =>
  rows(`select ${BARBER_PUB} from barbers b where shop_id = any($1) order by created_at`, [shopIds]).then(withServices);

/** Unconfirmed "I'm on my way" holds expire -> no-show for the barber. Runs on every call and from cron. */
export async function sweep() {
  const r = await q(`with ex as (update bookings set status='expired' where kind='hold' and status='held' and hold_until<=now() returning barber_id)
    update barbers b set no_shows=b.no_shows+c.k from (select barber_id, count(*)::int k from ex group by barber_id) c where b.id=c.barber_id`);
  return r.rowCount;
}

export async function activate(shopId, days) {
  return q(`update shops set sub_status='active', sub_reminded=false, sub_ends_at = greatest(sub_ends_at, now()) + make_interval(days => $2) where id=$1`, [shopId, days]);
}

/** true if the barber is not free during [st, e) */
async function conflict(c, barberId, st, e) {
  return !!(await one(`select 1 from bookings where barber_id=$1 and kind='slot' and status='booked' and starts_at<$3 and ends_at>$2
    union all select 1 from barber_busy where barber_id=$1 and starts_at<$3 and ends_at>$2
    union all select 1 from bookings where barber_id=$1 and kind='hold' and status='held' and hold_until>now() and created_at<$3 and hold_until>$2 limit 1`, [barberId, st, e], c));
}

// ------------------------------------------------------------ functions
const fns = {
  // ---- client
  async listShops() {
    const shops = await rows(`select ${SHOP_PUB} from shops s where sub_status<>'expired' and sub_ends_at>now() order by views_month desc`);
    const bs = shops.length ? await rows("select id,shop_id,status,queue_count,hold_until from barbers where shop_id = any($1)", [shops.map((s) => s.id)]) : [];
    return shops.map((s) => ({ ...s, barbers: bs.filter((b) => b.shop_id === s.id) }));
  },
  async getShop(ctx, id) {
    const s = UUID_RE.test(String(id)) && await one(`select ${SHOP_PUB}, owner_id, sub_status, sub_ends_at from shops s where id=$1`, [id]);
    if (!s || !(live(s) || s.owner_id === ctx.uid || ctx.isAdmin)) fail("not available");
    const { owner_id, sub_status, sub_ends_at, ...shop } = s;
    return { ...shop, barbers: await pubBarbers([id]), reviews: await rows("select * from reviews where shop_id=$1", [id]) };
  },
  async bumpView(ctx, id) {
    const s = UUID_RE.test(String(id)) && await one("select owner_id, sub_status, sub_ends_at from shops where id=$1", [id]);
    if (!s || ctx.isAdmin || s.owner_id === ctx.uid || !live(s)) return;
    const r = await q("insert into shop_views(shop_id,viewer_id,day) values ($1,$2,current_date) on conflict do nothing", [id, ctx.uid]);
    if (r.rowCount) await q("update shops set views_month=views_month+1 where id=$1", [id]);
  },
  async addReview(ctx, r) {
    const s = UUID_RE.test(String(r.shop_id)) && await one("select owner_id, sub_status, sub_ends_at from shops where id=$1", [r.shop_id]);
    if (!s || !live(s) || s.owner_id === ctx.uid) fail("forbidden");
    await q(`insert into reviews(shop_id,author_id,author_name,stars,body) values ($1,$2,$3,$4,$5)
             on conflict (shop_id,author_id) do update set author_name=excluded.author_name, stars=excluded.stars, body=excluded.body`,
      [r.shop_id, ctx.uid, String(r.author_name || "Client").slice(0, 60), clamp(r.stars || 5, 1, 5), String(r.body || "").slice(0, 500)]);
  },
  async freeSlots(ctx, barberId, day, minutes) {
    const b = await barberRow(barberId);
    if (!b || !live(b) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return [];
    const from = dayStart(day, b.work_start), end = dayStart(day, b.work_end), mins = clamp(minutes, 10, 240);
    const busy = [
      ...await rows("select starts_at s, ends_at e from bookings where barber_id=$1 and kind='slot' and status='booked' and ends_at>$2 and starts_at<$3", [b.id, from, end]),
      ...await rows("select starts_at s, ends_at e from barber_busy where barber_id=$1 and ends_at>$2 and starts_at<$3", [b.id, from, end]),
      ...await rows("select created_at s, hold_until e from bookings where barber_id=$1 and kind='hold' and status='held' and hold_until>now()", [b.id]),
    ];
    const out = [];
    for (let t = +from; t + mins * MIN <= +end; t += 30 * MIN) {
      if (t < Date.now() + 10 * MIN) continue;
      if (!busy.some((x) => +x.s < t + mins * MIN && +x.e > t)) out.push({ slot: new Date(t).toISOString() });
    }
    return out;
  },
  holdBarber: (ctx, barberId, phone, name) => tx(async (c) => {
    const ph = cleanPhone(phone), b = await barberRow(barberId, c, true);
    if (!b || !live(b)) fail("not available");
    const until = new Date(Date.now() + 15 * MIN);
    if (b.status !== "work" || b.queue_count > 0 || (b.hold_until && new Date(b.hold_until) > Date.now()) || await conflict(c, b.id, new Date(), until))
      fail("barber is busy");
    if (await one("select 1 from bookings where client_id=$1 and kind='hold' and status='held' and hold_until>now()", [ctx.uid], c)) fail("you already have an active hold");
    if ((await one("select count(*)::int n from bookings where client_id=$1 and kind='hold' and status='expired' and created_at>now()-interval '24 hours'", [ctx.uid], c)).n >= 3)
      fail("too many no-shows");
    const p = await me(ctx, c), cname = String(name || "").trim().slice(0, 60) || p.name || "Client";
    await q("update barbers set hold_until=$2 where id=$1", [b.id, until], c);
    const k = await one(`insert into bookings(shop_id,barber_id,client_id,kind,status,hold_until,client_name,client_phone)
      values ($1,$2,$3,'hold','held',$4,$5,$6) returning id`, [b.shop_id, b.id, ctx.uid, until, cname, ph], c);
    await q("update profiles set phone=$2 where id=$1", [ctx.uid, ph], c);
    await q("update shops set bookings_month=bookings_month+1 where id=$1", [b.shop_id], c);
    return k.id;
  }),
  bookSlot: (ctx, { barber, service, start, phone, name }) => tx(async (c) => {
    const ph = cleanPhone(phone), b = await barberRow(barber, c, true);
    if (!b || !live(b)) fail("not available");
    const sv = (UUID_RE.test(String(service)) && await one("select * from barber_services where id=$1 and barber_id=$2", [service, b.id], c)) || fail("service not found");
    const st = new Date(start), e = new Date(+st + sv.duration_min * MIN);
    if (isNaN(st) || +st < Date.now() + 10 * MIN || +st > Date.now() + 14 * DAY) fail("bad time");
    const day = new Date(+st + 5 * 3600e3).toISOString().slice(0, 10);
    if (+st < +dayStart(day, b.work_start) || +e > +dayStart(day, b.work_end)) fail("outside working hours");
    if (await conflict(c, b.id, st, e)) fail("slot taken");
    if ((await one("select count(*)::int n from bookings where client_id=$1 and kind='slot' and status='booked' and starts_at>now()", [ctx.uid], c)).n >= 3) fail("too many bookings");
    const p = await me(ctx, c), cname = String(name || "").trim().slice(0, 60) || p.name || "Client";
    const k = await one(`insert into bookings(shop_id,barber_id,client_id,kind,status,starts_at,ends_at,service_id,service_name,price_uzs,client_name,client_phone)
      values ($1,$2,$3,'slot','booked',$4,$5,$6,$7,$8,$9,$10) returning id`,
      [b.shop_id, b.id, ctx.uid, st, e, sv.id, sv.name.ru || sv.name.uz, sv.price_uzs, cname, ph], c);
    await q("update profiles set phone=$2 where id=$1", [ctx.uid, ph], c);
    await q("update shops set bookings_month=bookings_month+1 where id=$1", [b.shop_id], c);
    return k.id;
  }),
  cancelBooking: (ctx, id) => tx(async (c) => {
    const k = (UUID_RE.test(String(id)) && await one("select * from bookings where id=$1 for update", [id], c)) || fail("not found");
    const b = await barberRow(k.barber_id, c);
    if (!(k.client_id === ctx.uid || (b && canManage(ctx, b, (await me(ctx, c)).tg_id)))) fail("forbidden");
    if (!["held", "booked"].includes(k.status)) return;
    await q("update bookings set status='cancelled' where id=$1", [id], c);
    if (k.kind === "hold") await q("update barbers set hold_until=null where id=$1 and hold_until=$2", [k.barber_id, k.hold_until], c);
  }),
  async myBookings(ctx) {
    const r = await rows(`select k.*, b.name as bn, s.name as sn, s.address as sa from bookings k join barbers b on b.id=k.barber_id join shops s on s.id=k.shop_id
      where k.client_id=$1 order by k.created_at desc limit 30`, [ctx.uid]);
    return r.map(({ bn, sn, sa, ...k }) => ({ ...k, barbers: { name: bn, shops: { name: sn, address: sa } } }));
  },

  // ---- barber / owner
  async myWork(ctx) {
    const tg = (await me(ctx)).tg_id;
    const owned = await rows(`select ${SHOP_PUB}, sub_status, sub_ends_at, sub_reminded from shops s where owner_id=$1 order by created_at`, [ctx.uid]);
    const ob = await pubBarbers(owned.map((s) => s.id));
    const out = owned.map(({ sub_status, sub_ends_at, sub_reminded, ...s }) => ({ ...s,
      subscriptions: { status: sub_status, ends_at: sub_ends_at, reminded_3d: sub_reminded }, barbers: ob.filter((b) => b.shop_id === s.id) }));
    let mine = [];
    if (!ctx.isAdmin) {
      const m = await withServices(await rows(`select ${BARBER_PUB}, s.name as shop_name from barbers b join shops s on s.id=b.shop_id
        where b.tg_id=$1 and s.owner_id is distinct from $2`, [tg, ctx.uid]));
      mine = m.map(({ shop_name, ...b }) => ({ ...b, shops: { id: b.shop_id, name: shop_name } }));
    }
    return { owned: out, mine };
  },
  async barberBookings(ctx, ids) {
    const ok = await allowed(ctx, ids);
    return ok.length ? rows("select * from bookings where barber_id = any($1) and status in ('booked','held') order by created_at limit 200", [ok]) : [];
  },
  async busyList(ctx, ids) {
    const ok = await allowed(ctx, ids);
    return ok.length ? rows("select * from barber_busy where barber_id = any($1) and ends_at>now() order by starts_at", [ok]) : [];
  },
  async addBarber(ctx, row) {
    const s = UUID_RE.test(String(row.shop_id)) && await one("select * from shops where id=$1", [row.shop_id]);
    if (!s || !(ctx.isAdmin || s.owner_id === ctx.uid) || !live(s)) fail("forbidden");
    await newBarber(s.id, row.name, row.experience_years, row.phone, img(row.avatar_url));
  },
  async deleteBarber(ctx, id) {
    const b = await barberRow(id);
    if (!b || !(ctx.isAdmin || b.owner_id === ctx.uid)) fail("forbidden");
    await q("delete from barbers where id=$1", [id]);
  },
  async queueChange(ctx, id, delta) {
    const b = await manage(ctx, id);
    if (!live(b)) fail("subscription expired");
    if (delta > 0) {
      await q("update barbers set queue_count=queue_count+1, hold_until=null where id=$1", [id]);
      await q(`update bookings set status='arrived' where id=(select id from bookings where barber_id=$1 and kind='hold' and status='held' and hold_until>now() order by created_at limit 1)`, [id]);
    } else await q("update barbers set queue_count=queue_count-1, hold_until=null, served_total=served_total+1 where id=$1 and queue_count>0", [id]);
  },
  async setStatus(ctx, id, status) {
    const b = await manage(ctx, id);
    if (!live(b)) fail("subscription expired");
    if (!["work", "lunch"].includes(status)) fail("bad status");
    await q("update barbers set status=$2 where id=$1", [id, status]);
  },
  async setProfile(ctx, id, phone, start, end) {
    await manage(ctx, id);
    if (!/^\d{2}:\d{2}$/.test(hm(start)) || !/^\d{2}:\d{2}$/.test(hm(end)) || !(hm(end) > hm(start))) fail("bad time");
    await q("update barbers set phone=$2, work_start=$3, work_end=$4 where id=$1", [id, str(phone, 30) || null, hm(start), hm(end)]);
  },
  setBookingStatus: (ctx, id, status) => tx(async (c) => {
    const k = (UUID_RE.test(String(id)) && await one("select * from bookings where id=$1 for update", [id], c)) || fail("forbidden");
    await manage(ctx, k.barber_id, c);
    if (!["done", "no_show"].includes(status) || k.kind !== "slot" || k.status !== "booked") fail("bad status");
    await q("update bookings set status=$2 where id=$1", [id, status], c);
    await q(`update barbers set ${status === "done" ? "served_total=served_total+1" : "no_shows=no_shows+1"} where id=$1`, [k.barber_id], c);
  }),
  async saveService(ctx, s) {
    const sv = (UUID_RE.test(String(s.id)) && await one("select * from barber_services where id=$1", [s.id])) || fail("not found");
    await manage(ctx, sv.barber_id);
    await q("update barber_services set name=$2, price_uzs=$3, duration_min=$4 where id=$1",
      [s.id, JSON.stringify(svcName(s.name)), clamp(s.price_uzs, 0, 1e8), clamp(s.duration_min, 10, 240)]);
  },
  async addService(ctx, barberId, name, price, dur) {
    await manage(ctx, barberId);
    const n = String(name || "").trim().slice(0, 60) || fail("bad name");
    await q("insert into barber_services(barber_id,name,price_uzs,duration_min) values ($1,$2,$3,$4)",
      [barberId, JSON.stringify({ uz: n, ru: n, en: n }), clamp(price, 0, 1e8), clamp(dur, 10, 240)]);
  },
  async deleteService(ctx, id) {
    const sv = (UUID_RE.test(String(id)) && await one("select * from barber_services where id=$1", [id])) || fail("not found");
    await manage(ctx, sv.barber_id);
    await q("delete from barber_services where id=$1", [id]);
  },
  async addBusy(ctx, barberId, starts, ends, note) {
    await manage(ctx, barberId);
    const a = new Date(starts), e = new Date(ends);
    if (isNaN(a) || isNaN(e) || !(e > a)) fail("bad time");
    await q("insert into barber_busy(barber_id,starts_at,ends_at,note) values ($1,$2,$3,$4)", [barberId, a, e, note ? str(note, 100) : null]);
  },
  async deleteBusy(ctx, id) {
    const y = (UUID_RE.test(String(id)) && await one("select * from barber_busy where id=$1", [id])) || fail("not found");
    await manage(ctx, y.barber_id);
    await q("delete from barber_busy where id=$1", [id]);
  },

  // ---- admin
  async adminStats(ctx) {
    adminOnly(ctx);
    return rows(`select s.id as shop_id, s.name, s.views_month, s.bookings_month,
      case when s.sub_ends_at<=now() then 'expired' else s.sub_status end as status, s.sub_ends_at as ends_at,
      (select count(*)::int from barbers b where b.shop_id=s.id) as barbers_count,
      coalesce((select sum(served_total)::int from barbers b where b.shop_id=s.id),0) as served_total,
      coalesce((select sum(no_shows)::int from barbers b where b.shop_id=s.id),0) as no_shows
      from shops s order by s.views_month desc`);
  },
  async adminShops(ctx) {
    adminOnly(ctx);
    const shops = await rows(`select ${SHOP_PUB}, s.created_at, s.sub_status, s.sub_ends_at, p.tg_id as o_tg, p.name as o_name
      from shops s left join profiles p on p.id=s.owner_id order by s.created_at desc`);
    const bs = shops.length ? await withServices(await rows("select b.*, b.tg_id as tg from barbers b where shop_id = any($1) order by created_at", [shops.map((s) => s.id)])) : [];
    return shops.map(({ sub_status, sub_ends_at, o_tg, o_name, ...s }) => ({ ...s, subscriptions: { status: sub_status, ends_at: sub_ends_at },
      owner: o_tg ? { tg_id: o_tg, name: o_name } : null,
      barbers: bs.filter((b) => b.shop_id === s.id).map((b) => ({ ...b, barber_access: { tg_id: b.tg_id, rating_access: b.rating_access } })) }));
  },
  adminCreateShop: (ctx, s) => tx(async (c) => {
    adminOnly(ctx);
    const v = await shopFields(s, c);
    return (await one("insert into shops(owner_id,name,address,kids,photos) values ($1,$2,$3,$4,$5) returning id", [v.owner, v.name, v.address, v.kids, v.photos], c)).id;
  }),
  adminUpdateShop: (ctx, id, s) => tx(async (c) => {
    adminOnly(ctx);
    const v = await shopFields(s, c);
    const r = await q("update shops set owner_id=$2,name=$3,address=$4,kids=$5,photos=$6 where id=$1", [id, v.owner, v.name, v.address, v.kids, v.photos], c);
    if (!r.rowCount) fail("not found");
  }),
  async adminDeleteShop(ctx, id) { adminOnly(ctx); await q("delete from shops where id=$1", [id]); },
  adminSaveBarber: (ctx, shopId, b) => tx(async (c) => {
    adminOnly(ctx);
    let id = b.id;
    if (!id) id = await newBarber(shopId, b.name, b.exp, b.phone, img(b.avatar), c);
    else {
      const r = await q("update barbers set name=$3, experience_years=$4, phone=$5, avatar_url=$6 where id=$1 and shop_id=$2",
        [id, shopId, nm(b.name), clamp(b.exp, 0, 60), str(b.phone, 30) || null, img(b.avatar)], c);
      if (!r.rowCount) fail("not found");
    }
    const tg = b.tg ? Number(b.tg) : null;
    if (tg !== null && !Number.isSafeInteger(tg)) fail("bad telegram id");
    await q("update barbers set tg_id=$2, rating_access=$3 where id=$1", [id, tg, !!(b.rating && tg)], c);
    return id;
  }),
  async adminDeleteBarber(ctx, id) { adminOnly(ctx); await q("delete from barbers where id=$1", [id]); },
  async adminActivate(ctx, id) { adminOnly(ctx); await activate(id, 30); },
  async adminExpire(ctx, id) { adminOnly(ctx); await q("update shops set sub_status='expired', sub_ends_at=now() where id=$1", [id]); },
  async leaderboard(ctx) {
    const tg = (await me(ctx)).tg_id;
    if (!ctx.isAdmin && !(await one("select 1 from barbers where tg_id=$1 and rating_access", [tg]))) fail("forbidden");
    return rows(`select b.id as barber_id, b.name as barber_name, s.name as shop_name, b.served_total, b.no_shows,
      round(coalesce(r.a,0),2)::float as avg_rating, round((b.served_total*1.5 + coalesce(r.a,0)*10 - b.no_shows*3)::numeric,1)::float as score
      from barbers b join shops s on s.id=b.shop_id left join (select shop_id, avg(stars) a from reviews group by shop_id) r on r.shop_id=b.shop_id
      order by score desc`);
  },
};

// ------------------------------------------------------------ internals
async function allowed(ctx, ids) {
  const tg = (await me(ctx)).tg_id, out = [];
  for (const id of (ids || []).slice(0, 50)) { const b = await barberRow(id); if (b && canManage(ctx, b, tg)) out.push(id); }
  return out;
}
async function shopFields(s, c) {
  const name = String(s.name || "").trim(), address = String(s.address || "").trim();
  if (name.length < 2 || address.length < 3) fail("bad name");
  let owner = null;
  if (s.ownerTg && !Number.isSafeInteger(Number(s.ownerTg))) fail("bad telegram id");
  if (s.ownerTg) owner = (await one(`insert into profiles(tg_id) values ($1) on conflict (tg_id) do update set tg_id=excluded.tg_id returning id`, [Number(s.ownerTg)], c)).id;
  return { owner, name: name.slice(0, 80), address: address.slice(0, 200), kids: !!s.kids, photos: (Array.isArray(s.photos) ? s.photos : []).slice(0, 4).map(img).filter(Boolean) };
}
async function newBarber(shopId, name, exp, phone, avatar, c) {
  if (!UUID_RE.test(String(shopId))) fail("not found");
  if ((await one("select count(*)::int n from barbers where shop_id=$1", [shopId], c)).n >= 5) fail("max 5 barbers");
  const b = await one("insert into barbers(shop_id,name,experience_years,phone,avatar_url) values ($1,$2,$3,$4,$5) returning id",
    [shopId, nm(name), clamp(exp, 0, 60), str(phone, 30) || null, avatar || null], c);
  const d = (uz, ru, en, p, m) => [b.id, JSON.stringify({ uz, ru, en }), p, m];
  for (const x of [d("Soch olish", "Стрижка", "Haircut", 40000, 30), d("Soqol olish", "Бритьё бороды", "Beard trim", 25000, 30),
    d("Bolalar soch olishi", "Детская стрижка", "Kids haircut", 30000, 30), d("Soch + soqol", "Стрижка + борода", "Haircut + beard", 60000, 60)])
    await q("insert into barber_services(barber_id,name,price_uzs,duration_min) values ($1,$2,$3,$4)", x, c);
  return b.id;
}

export async function callRpc(ctx, fn, args) {
  if (!Object.hasOwn(fns, fn)) fail("unknown function");
  await sweep();
  return fns[fn](ctx, ...(Array.isArray(args) ? args : []));
}
