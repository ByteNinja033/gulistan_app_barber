// Owner taps "Pay" -> we create a payment record and return the Click checkout URL.
import { rateLimit, requireUser } from "@/lib/server";
import { q } from "@/lib/db";

export async function POST(req) {
  const user = await requireUser(req);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit("pay:" + user.sub, 10, 60e3)) return Response.json({ error: "too many requests" }, { status: 429 });
  const { shopId } = await req.json().catch(() => ({}));
  const shop = /^[0-9a-f-]{36}$/i.test(String(shopId)) &&
    (await q("select id from shops where id=$1 and ($2 or owner_id=$3)", [shopId, user.isAdmin, user.sub])).rows[0];
  if (!shop) return Response.json({ error: "forbidden" }, { status: 403 });
  if (!process.env.CLICK_SERVICE_ID || !process.env.CLICK_MERCHANT_ID)
    return Response.json({ error: "Click is not configured" }, { status: 503 });

  const amount = Number(process.env.SUBSCRIPTION_PRICE_UZS || 99000);
  const pay = (await q("insert into payments(shop_id,amount_uzs) values ($1,$2) returning id", [shop.id, amount])).rows[0];

  const url = "https://my.click.uz/services/pay?" + new URLSearchParams({
    service_id: process.env.CLICK_SERVICE_ID, merchant_id: process.env.CLICK_MERCHANT_ID,
    amount: String(amount), transaction_param: pay.id, return_url: process.env.APP_URL || "",
  });
  return Response.json({ url });
}
