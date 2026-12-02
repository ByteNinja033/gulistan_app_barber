// Daily job: 3-day reminders, expiry, monthly counter reset. Vercel Cron calls it automatically (vercel.json);
// elsewhere: curl -H "Authorization: Bearer $CRON_SECRET" https://YOUR-DOMAIN/api/cron/daily
import { safeEqual, tgSend } from "@/lib/server";
import { q } from "@/lib/db";
import { sweep } from "@/lib/rpc";

export async function GET(req) {
  if (!process.env.CRON_SECRET || process.env.CRON_SECRET.length < 16 || !safeEqual(req.headers.get("authorization") || "", `Bearer ${process.env.CRON_SECRET}`))
    return new Response("unauthorized", { status: 401 });

  const soon = (await q(`select s.id, s.name, p.tg_id from shops s join profiles p on p.id=s.owner_id
    where s.sub_status<>'expired' and not s.sub_reminded and s.sub_ends_at<=now()+interval '3 days' and s.sub_ends_at>now()`)).rows;
  let reminded = 0;
  for (const s of soon) {
    if (await tgSend(s.tg_id,
      `⚠️ ${s.name}: obunangiz 3 kundan keyin tugaydi. Bloklanmaslik uchun toʻlang.\n` +
      `⚠️ Подписка заканчивается через 3 дня. Оплатите, чтобы аккаунт не заблокировали.`)) {
      await q("update shops set sub_reminded=true where id=$1", [s.id]); reminded++;
    }
  }
  const expiredHolds = await sweep();
  await q("update shops set sub_status='expired' where sub_status<>'expired' and sub_ends_at<=now()");
  if (new Date().getUTCDate() === 1) { await q("update shops set views_month=0, bookings_month=0"); await q("delete from shop_views where day<current_date"); }
  return Response.json({ reminded, expiredHolds });
}
