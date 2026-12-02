// Telegram alerts for bookings.
//   POST { bookingId, event: "new" | "cancel" }
//   new    -> the client created it:    tell the barber (+ shop owner) with the client's name and phone
//   cancel -> client cancelled:         tell the barber (+ owner)
//          -> staff cancelled:          tell the client
// The caller is verified against the booking itself, so nobody can spam arbitrary people.
import { rateLimit, requireUser, tgSend, fmtLocal } from "@/lib/server";
import { q } from "@/lib/db";

export async function POST(req) {
  const user = await requireUser(req);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { bookingId, event } = await req.json().catch(() => ({}));
  // each booking/event can notify only once per hour; plus a per-user cap (stops Telegram spam)
  if (!rateLimit("nu:" + user.sub, 20, 60e3) || !rateLimit(`nb:${bookingId}:${event}`, 1, 3600e3))
    return Response.json({ error: "too many requests" }, { status: 429 });
  if (!["new", "cancel"].includes(event)) return Response.json({ error: "bad event" }, { status: 400 });

  if (!/^[0-9a-f-]{36}$/i.test(String(bookingId))) return Response.json({ error: "not found" }, { status: 404 });
  const bk = (await q("select * from bookings where id=$1", [bookingId])).rows[0];
  if (!bk) return Response.json({ error: "not found" }, { status: 404 });
  const info = (await q(`select b.name as bname, b.tg_id as btg, s.name as sname, s.owner_id, o.tg_id as otg, c.tg_id as ctg
    from barbers b join shops s on s.id=b.shop_id left join profiles o on o.id=s.owner_id left join profiles c on c.id=$2 where b.id=$1`, [bk.barber_id, bk.client_id])).rows[0] || {};
  const staffTg = [...new Set([info.btg, info.otg].filter(Boolean))];
  const isClient = bk.client_id === user.sub;
  const myTg = (await q("select tg_id from profiles where id=$1", [user.sub])).rows[0]?.tg_id;

  const what = bk.kind === "slot"
    ? `${fmtLocal(bk.starts_at)} · ${bk.service_name || ""}${bk.price_uzs != null ? ` · ${bk.price_uzs.toLocaleString("ru-RU")} so'm` : ""}`
    : "15 min (men yo'ldaman / в пути)";
  const who = `${bk.client_name || "Client"} · ${bk.client_phone || "—"}`;
  const head = `${info.bname} (${info.sname})`;

  if (event === "new") {
    if (!isClient || !["held", "booked"].includes(bk.status) || Date.now() - new Date(bk.created_at) > 120e3)
      return Response.json({ error: "forbidden" }, { status: 403 });
    const text = bk.kind === "slot"
      ? `📅 Yangi bron / Новая запись\n${head}\n🕒 ${what}\n👤 ${who}`
      : `🔔 Mijoz yo'lda / Клиент в пути\n${head}\n⏱ ${what}\n👤 ${who}`;
    await Promise.all(staffTg.map((id) => tgSend(id, text)));
    return Response.json({ ok: true });
  }

  if (bk.status !== "cancelled") return Response.json({ error: "not cancelled" }, { status: 409 });
  if (isClient) {
    const text = `❌ Bron bekor qilindi / Запись отменена клиентом\n${head}\n🕒 ${what}\n👤 ${who}`;
    await Promise.all(staffTg.map((id) => tgSend(id, text)));
    return Response.json({ ok: true });
  }
  const allowed = user.app_role === "admin" || info.owner_id === user.sub || (info.btg && info.btg === myTg);
  if (!allowed) return Response.json({ error: "forbidden" }, { status: 403 });
  if (info.ctg) await tgSend(info.ctg, `❌ Bron bekor qilindi / Ваша запись отменена\n${head}\n🕒 ${what}`);
  return Response.json({ ok: true });
}
