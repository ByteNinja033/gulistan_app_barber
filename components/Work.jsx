"use client";
// Work panel for shop OWNERS (all barbers of their shop) and BARBERS (only themselves).
// The UI only lists what the person manages; the database refuses everything else (can_manage_barber).
import { useCallback, useEffect, useRef, useState } from "react";
import {
  myWork, barberBookings, busyList, addBarber, deleteBarber, queueChange, setStatus, setProfile,
  setBookingStatus, cancelBooking, saveService, addService, deleteService, addBusy, deleteBusy,
  uploadImage, startPayment,
} from "@/lib/api";
import { useNow } from "@/lib/hooks";
import { errText, LOCALE } from "@/lib/i18n";
import { dt, hm, localInputToIso, nowInput, money, sliceHM } from "@/lib/time";
import { BarberCard, svcName, fmt } from "./ui";

const PRICE = process.env.NEXT_PUBLIC_SUBSCRIPTION_PRICE_UZS || "99000";

export default function Work({ ses, lang, t, toast }) {
  const { sb, token, profile } = ses;
  const [data, setData] = useState(null), [books, setBooks] = useState([]), [busy, setBusy] = useState([]);
  const now = useNow();
  const timer = useRef(null);

  const load = useCallback(async () => {
    try {
      const d = await myWork(sb);
      const ids = [...d.owned.flatMap((s) => s.barbers), ...d.mine].map((b) => b.id);
      const [bk, bz] = await Promise.all([barberBookings(sb, ids), busyList(sb, ids)]);
      setData(d); setBooks(bk); setBusy(bz);
    } catch (e) { toast(errText(lang, e)); setData((x) => x || { owned: [], mine: [] }); }
  }, [sb, profile.id, lang]);

  useEffect(() => {
    load();
    // Live: a new booking / queue change appears without refreshing (RLS limits what each person receives)
    const ch = sb.channel("work-" + profile.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "bookings" }, () => { clearTimeout(timer.current); timer.current = setTimeout(load, 400); })
      .on("postgres_changes", { event: "*", schema: "public", table: "barbers" }, () => { clearTimeout(timer.current); timer.current = setTimeout(load, 400); })
      .subscribe();
    return () => { clearTimeout(timer.current); sb.removeChannel(ch); };
  }, [load]);

  if (!data) return <p className="mu">{t("ld")}</p>;
  const run = (fn) => async (...a) => { try { await fn(...a); await load(); } catch (e) { toast(errText(lang, e)); } };
  const panel = (b, shopName, owner, live = true) => (
    <BarberPanel key={b.id} {...{ b, shopName, owner, live, sb, token, lang, t, toast, now, run, load }}
      books={books.filter((k) => k.barber_id === b.id)} busy={busy.filter((k) => k.barber_id === b.id)} />);

  if (!data.owned.length && !data.mine.length)
    return <><h1 style={{ marginTop: 12 }}>{t("ownT")}</h1><div className="banner">{t("noWork")}</div></>;

  return (
    <>
      <h1 style={{ marginTop: 12 }}>{t("ownT")}</h1>
      {data.owned.map((shop) => {
        const sub = shop.subscriptions;
        const days = sub ? Math.max(0, Math.ceil((new Date(sub.ends_at) - now) / 864e5)) : 0;
        const expired = !sub || days === 0 || sub.status === "expired";
        const state = expired ? "EXPIRED" : sub.status.toUpperCase();
        return (
          <div key={shop.id}>
            {!expired && days <= 3 && <div className="banner">{t("warn")}</div>}
            <div className="card">
              <div className="mu">{t("myShop")}</div><b>{shop.name}</b>
              <div><span className={`b ${expired ? "bad" : "ok"}`}>{t(state)}</span></div>
              <p>{expired ? t("exps") : sub.status === "trial" ? t("trial").replace("{n}", days) : t("act").replace("{n}", days)}</p>
              <button className="btn" onClick={() => startPayment(token, shop.id).catch((e) => toast(errText(lang, e)))}>{t("pc")} ({money(PRICE)} {t("cur")})</button>
            </div>
            <h2>{t("brs")} ({shop.barbers.length}/5)</h2>
            {expired ? <div className="banner">{t("exps")}</div> : shop.barbers.map((b) => panel(b, shop.name, true))}
            {!expired && shop.barbers.length < 5 && <AddBarber {...{ sb, shop, profile, t, toast, lang, run }} />}
          </div>);
      })}
      {data.mine.length > 0 && <h2>{t("to")}</h2>}
      {data.mine.map((b) => panel(b, b.shops?.name, false))}
    </>
  );
}

function BarberPanel({ b, shopName, owner, live, books, busy, sb, token, lang, t, toast, now, run, load }) {
  const [hrs, setHrs] = useState({ phone: b.phone || "", s: sliceHM(b.work_start), e: sliceHM(b.work_end) });
  const [nb, setNb] = useState({ from: nowInput(60), to: nowInput(120), note: "" });
  const [ns, setNs] = useState({ name: "", price: "", dur: "30" });
  const [del, setDel] = useState(false);
  const services = [...(b.barber_services || [])].sort((x, y) => x.price_uzs - y.price_uzs);
  const list = books
    .filter((k) => (k.status === "booked") || (k.status === "held" && new Date(k.hold_until) > now))
    .sort((x, y) => new Date(x.starts_at || x.created_at) - new Date(y.starts_at || y.created_at));

  const cancel = (k) => run(() => cancelBooking(sb, token, k.id))();

  return (
    <BarberCard b={b} shopName={shopName} t={t} lang={lang} now={now}>
      <div className="row" style={{ marginTop: 6 }}>
        <button className="btn sm" onClick={() => run(queueChange)(sb, b.id, 1)}>{t("came")}</button>
        <button className="btn sm o" onClick={() => run(queueChange)(sb, b.id, -1)}>{t("left")}</button>
        <button className="btn sm o" onClick={() => run(setStatus)(sb, b.id, b.status === "work" ? "lunch" : "work")}>
          {b.status === "work" ? t("lunB") : t("backB")}</button>
      </div>

      <details className="sec" open={list.length > 0}>
        <summary>📅 {t("secBook")} ({list.length})</summary>
        {!list.length && <div className="mu">{t("noBook")}</div>}
        {list.map((k) => {
          const isSlot = k.kind === "slot", over = isSlot && new Date(k.ends_at) < now;
          return (
            <div className="card" key={k.id} style={over ? { borderColor: "var(--bad)" } : null}>
              <div className="row"><b>{isSlot ? dt(k.starts_at, LOCALE[lang]) : `🚶 ${t("holdLeft").replace("{t}", fmt(new Date(k.hold_until) - now))}`}</b>
                {k.price_uzs != null && <span>{money(k.price_uzs)} {t("cur")}</span>}</div>
              <div className="mu">{k.service_name}</div>
              <div>👤 {k.client_name} · <a href={`tel:${k.client_phone}`} style={{ color: "inherit" }}>📞 {k.client_phone}</a></div>
              {over && <div className="err">{t("overdue")}</div>}
              <div className="row" style={{ marginTop: 6 }}>
                {isSlot && <button className="btn sm" onClick={() => run(setBookingStatus)(sb, k.id, "done")}>✓ {t("doneB")}</button>}
                {isSlot && <button className="btn sm o" onClick={() => run(setBookingStatus)(sb, k.id, "no_show")}>✗ {t("noshowB")}</button>}
                <button className="btn sm o" onClick={() => cancel(k)}>{t("cancel")}</button>
              </div>
            </div>);
        })}
      </details>

      <details className="sec">
        <summary>💈 {t("secPrice")}</summary>
        {services.map((s) => <ServiceRow key={s.id} s={s} {...{ sb, lang, t, run }} />)}
        <div className="mini" style={{ marginTop: 6 }}>
          <input placeholder={t("svcName")} value={ns.name} onChange={(e) => setNs({ ...ns, name: e.target.value })} />
          <input type="number" inputMode="numeric" placeholder={t("price")} value={ns.price} onChange={(e) => setNs({ ...ns, price: e.target.value })} />
          <input type="number" inputMode="numeric" placeholder={t("min")} value={ns.dur} onChange={(e) => setNs({ ...ns, dur: e.target.value })} />
          <button className="btn sm" disabled={!ns.name.trim() || ns.price === ""}
            onClick={() => run(addService)(sb, b.id, ns.name.trim(), Number(ns.price), Number(ns.dur) || 30).then(() => setNs({ name: "", price: "", dur: "30" }))}>+</button>
        </div>
      </details>

      <details className="sec">
        <summary>⛔ {t("secBusy")} ({busy.length})</summary>
        {!busy.length && <div className="mu">{t("noBusy")}</div>}
        {busy.map((y) => (
          <div className="row" key={y.id} style={{ padding: "3px 0" }}>
            <span>{dt(y.starts_at, LOCALE[lang])} → {hm(y.ends_at)}{y.note && <span className="mu"> · {y.note}</span>}</span>
            <button className="btn sm o" onClick={() => run(deleteBusy)(sb, y.id)}>×</button>
          </div>))}
        <label className="mu">{t("busyFrom")}</label>
        <input type="datetime-local" value={nb.from} onChange={(e) => setNb({ ...nb, from: e.target.value })} />
        <label className="mu">{t("busyTo")}</label>
        <input type="datetime-local" value={nb.to} onChange={(e) => setNb({ ...nb, to: e.target.value })} />
        <input placeholder={t("busyNote")} value={nb.note} maxLength={100} onChange={(e) => setNb({ ...nb, note: e.target.value })} />
        <button className="btn w" disabled={!nb.from || !nb.to || nb.to <= nb.from}
          onClick={() => run(addBusy)(sb, b.id, localInputToIso(nb.from), localInputToIso(nb.to), nb.note).then(() => setNb({ ...nb, note: "" }))}>{t("addBusy")}</button>
      </details>

      <details className="sec">
        <summary>🕘 {t("secHours")}</summary>
        <div className="row">
          <span>{t("from")}</span><input type="time" style={{ width: 110 }} value={hrs.s} onChange={(e) => setHrs({ ...hrs, s: e.target.value })} />
          <span>{t("to2")}</span><input type="time" style={{ width: 110 }} value={hrs.e} onChange={(e) => setHrs({ ...hrs, e: e.target.value })} />
        </div>
        <input type="tel" placeholder={t("bt")} value={hrs.phone} onChange={(e) => setHrs({ ...hrs, phone: e.target.value })} />
        <button className="btn w" disabled={!hrs.s || !hrs.e || hrs.e <= hrs.s}
          onClick={() => run(setProfile)(sb, b.id, hrs.phone, hrs.s, hrs.e).then(() => toast(t("hrsSaved")))}>{t("save")}</button>
      </details>

      {owner && (
        <div style={{ marginTop: 8 }}>
          {!del ? <button className="btn sm o" onClick={() => setDel(true)}>{t("delBarber")}</button>
            : <button className="btn sm" onClick={() => run(deleteBarber)(sb, b.id)}>{t("sure")} {t("yes")}</button>}
        </div>)}
    </BarberCard>
  );
}

function ServiceRow({ s, sb, lang, t, run }) {
  const [v, setV] = useState({ name: svcName(s, lang), price: s.price_uzs, dur: s.duration_min });
  const dirty = v.name !== svcName(s, lang) || Number(v.price) !== s.price_uzs || Number(v.dur) !== s.duration_min;
  return (
    <div className="mini">
      <input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      <input type="number" inputMode="numeric" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} />
      <input type="number" inputMode="numeric" value={v.dur} onChange={(e) => setV({ ...v, dur: e.target.value })} />
      <span style={{ display: "flex", gap: 4 }}>
        <button className="btn sm" disabled={!dirty || !v.name.trim()}
          onClick={() => run(saveService)(sb, { id: s.id, name: { ...s.name, [lang]: v.name.trim() }, price_uzs: Number(v.price) || 0, duration_min: Number(v.dur) || 30 })}>✓</button>
        <button className="btn sm o" onClick={() => run(deleteService)(sb, s.id)}>×</button>
      </span>
    </div>
  );
}

function AddBarber({ sb, shop, profile, t, toast, lang, run }) {
  const [bd, setBd] = useState({ name: "", exp: "", phone: "", avatar: null }), [up, setUp] = useState(false);
  const onAvatar = async (e) => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    setUp(true);
    try { const u = await uploadImage(sb, profile.id, file); setBd((d) => ({ ...d, avatar: u })); }
    catch (x) { toast(errText(lang, x)); }
    setUp(false);
  };
  const save = run(async () => {
    if (!bd.name.trim()) return;
    await addBarber(sb, { shop_id: shop.id, name: bd.name.trim(), experience_years: Number(bd.exp) || 0, phone: bd.phone || null, avatar_url: bd.avatar });
    setBd({ name: "", exp: "", phone: "", avatar: null });
  });
  return (
    <div className="card"><b>{t("addB")}</b>
      <input placeholder={t("bn")} value={bd.name} onChange={(e) => setBd({ ...bd, name: e.target.value })} />
      <input type="number" placeholder={t("be")} value={bd.exp} onChange={(e) => setBd({ ...bd, exp: e.target.value })} />
      <input type="tel" placeholder={t("bt")} value={bd.phone} onChange={(e) => setBd({ ...bd, phone: e.target.value })} />
      <div className="row">
        <label className="btn o sm">{up ? t("up") : t("avU")}<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onAvatar} /></label>
        {bd.avatar && <img className="av" src={bd.avatar} alt="" />}
      </div>
      <div className="mu">{t("wp")}: {shop.name}</div>
      <button className="btn w" onClick={save}>{t("add")}</button>
    </div>
  );
}
