// Click SHOP-API webhook (Prepare action=0, Complete action=1). Set this URL in the Click merchant cabinet.
// Error codes: 0 ok, -1 sign failed, -2 wrong amount, -4 already paid, -5 order not found,
//              -6 transaction not found, -9 cancelled.
import crypto from "crypto";
import { q } from "@/lib/db";
import { safeEqual } from "@/lib/server";
import { activate } from "@/lib/rpc";

const md5 = (s) => crypto.createHash("md5").update(s).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req) {
  const fail = (error, error_note) => Response.json({ error, error_note });
  // Without the secret key every signature would be forgeable -> refuse to run unconfigured.
  if (!process.env.CLICK_SECRET_KEY || !process.env.CLICK_SERVICE_ID) return fail(-9, "Not configured");
  const p = Object.fromEntries(await req.formData().catch(() => new FormData()));
  for (const k of ["click_trans_id", "service_id", "merchant_trans_id", "amount", "action", "sign_time", "sign_string"])
    if (typeof p[k] !== "string") return fail(-8, "Bad request");

  const expected = md5(
    p.click_trans_id + p.service_id + process.env.CLICK_SECRET_KEY + p.merchant_trans_id +
    (p.action === "1" ? p.merchant_prepare_id : "") + p.amount + p.action + p.sign_time
  );
  if (!safeEqual(expected, p.sign_string)) return fail(-1, "SIGN CHECK FAILED");

  if (p.service_id !== process.env.CLICK_SERVICE_ID) return fail(-8, "Wrong service");
  if (!UUID.test(p.merchant_trans_id || "")) return fail(-5, "Order not found");
  const pay = (await q("select * from payments where id=$1", [p.merchant_trans_id])).rows[0];
  if (!pay) return fail(-5, "Order not found");
  if (Number(p.amount) !== pay.amount_uzs) return fail(-2, "Incorrect amount");
  if (pay.state === "paid") return fail(-4, "Already paid");
  if (pay.state === "cancelled") return fail(-9, "Transaction cancelled");

  const base = { click_trans_id: p.click_trans_id, merchant_trans_id: p.merchant_trans_id };

  if (p.action === "0") { // Prepare
    await q("update payments set state='prepared', provider_trans_id=$2 where id=$1 and state in ('new','prepared')", [pay.id, p.click_trans_id]);
    return Response.json({ ...base, merchant_prepare_id: pay.seq, error: 0, error_note: "Success" });
  }

  if (p.action === "1") { // Complete
    if (String(pay.seq) !== String(p.merchant_prepare_id)) return fail(-6, "Transaction not found");
    if (Number(p.error) < 0) {
      await q("update payments set state='cancelled' where id=$1", [pay.id]);
      return fail(-9, "Transaction cancelled");
    }
    // Atomic prepared -> paid: a repeated/parallel Complete can never extend the subscription twice.
    const done = await q("update payments set state='paid', paid_at=now() where id=$1 and state='prepared' returning shop_id", [pay.id]);
    if (!done.rowCount) return fail(-6, "Transaction not prepared");
    await activate(done.rows[0].shop_id, 30);
    return Response.json({ ...base, merchant_confirm_id: pay.seq, error: 0, error_note: "Success" });
  }
  return fail(-3, "Action not found");
}
