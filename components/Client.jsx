"use client";
import { useCallback, useEffect, useState } from "react";
import {
  listShops, getShop, bumpView, addReview, holdBarber, bookSlot, freeSlots, myBookings, cancelBooking,
} from "@/lib/api";
import { useNow } from "@/lib/hooks";
import { errText, LOCALE } from "@/lib/i18n";
import { dayStr, hm, dt, money } from "@/lib/time";
import { Gallery4, BarberCard, Modal, isFree, mapUrl, svcName, fmt } from "./ui";

export default function Client(props) {
  const [sel, setSel] = useState(null), [view, setView] = useState("shops");
  const { t } = props;
  if (sel) return <Shop id={sel} back={() => setSel(null)} {...props} />;
  return (
    <>
      <div className="seg">
        <button className={`chip ${view === "shops" ? "on" : ""}`} onClick={() => setView("shops")}>{t("shops")}</button>
        <button className={`chip ${view === "mine" ? "on" : ""}`} onClick={() => setView("mine")}>{t("myb")}</button>
      </div>
      {view === "shops" ? <Directory open={setSel} {...props} /> : <MyBookings {...props} />}
    </>
  );
}

function Directory({ ses, t, open }) {
  const [shops, setShops] = useState(null), [q, setQ] = useState(""), [f, setF] = useState("");
  const now = useNow();
  useEffect(() => { listShops(ses.sb).then(setShops).catch(() => setShops([])); }, [ses]);
  const list = (shops || []).filter((s) =>
    (s.name + s.address).toLowerCase().includes(q.toLowerCase()) &&
    (f !== "kids" || s.kids) && (f !== "free" || s.barbers.some((b) => isFree(b, now))));
  return (
    <>
      <input placeholder={`🔍 ${t("q")}`} value={q} onChange={(e) => setQ(e.target.value)} />
      <div>{[["", "all"], ["kids", "kids"], ["free", "fr"]].map(([v, k]) =>
        <button key={v} className={`chip ${f === v ? "on" : ""}`} onClick={() => setF(v)}>{t(k)}</button>)}</div>
      {!shops && <p className="mu">{t("ld")}</p>}
      {shops && !list.length && <p className="mu">{t("ns")}</p>}
      {list.map((s) => {
        const freeN = s.barbers.filter((b) => isFree(b, now)).length;
        return (
          <div className="card" key={s.id} onClick={() => open(s.id)} style={{ cursor: "pointer" }}>
            <div className="row"><b>{s.name}</b>{freeN > 0 && <span className="b ok">{t("free")}: {freeN}</span>}</div>
            <div className="mu">📍 {s.address}</div>
            <Gallery4 photos={s.photos} />
            <div className="row">
              <span className="mu">👁 {s.views_month} {t("vw")}</span>
              <a className="btn sm o" target="_blank" rel="noopener" href={mapUrl(s.address)} onClick={(e) => e.stopPropagation()}>{t("map")}</a>
            </div>
          </div>);
      })}
    </>
  );
}

function Shop({ ses, id, back, lang, t, toast }) {
  const { sb, token, profile } = ses;
  const [s, setS] = useState(null), [star, setStar] = useState(5), [nm, setNm] = useState(profile.name || ""), [tx, setTx] = useState("");
  const [dlg, setDlg] = useState(null); // { mode: "slot" | "hold", barber }
  const now = useNow();
  const load = useCallback(() => getShop(sb, id).then(setS).catch((e) => toast(errText(lang, e))), [sb, id]);

  useEffect(() => {
    load(); bumpView(sb, id);
    // LIVE QUEUE: re-fetch whenever this shop's barbers change (barber pressed +/-/lunch, someone booked)
    const ch = sb.channel("shop-" + id)
      .on("postgres_changes", { event: "*", schema: "public", table: "barbers", filter: `shop_id=eq.${id}` }, load)
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, [id]);

  if (!s) return <p className="mu">{t("ld")}</p>;
  const send = async () => {
    if (!tx.trim()) return;
    try {
      await addReview(sb, { shop_id: id, author_id: profile.id, author_name: nm || t("cl"), stars: star, body: tx.trim() });
      setTx(""); load();
    } catch (e) { toast(errText(lang, e)); }
  };
  const reviews = [...s.reviews].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return (
    <>
      <button className="btn sm o" style={{ margin: "10px 0" }} onClick={back}>{t("bk")}</button>
      <h1>{s.name}</h1><div className="mu">📍 {s.address} · <a href={mapUrl(s.address)} target="_blank" rel="noopener" style={{ color: "inherit" }}>{t("map")}</a></div>
      <h2>{t("gal")}</h2><Gallery4 photos={s.photos} />
      <h2>{t("brs")} ({s.barbers.length}/5)</h2>
      {s.barbers.map((b) => (
        <BarberCard key={b.id} b={b} shopName={s.name} t={t} lang={lang} now={now}
          services={[...b.barber_services].sort((x, y) => x.price_uzs - y.price_uzs)}>
          <div className="sticky-actions" style={{ marginTop: 8 }}>
            {b.barber_services.length > 0 && <button className="btn" onClick={() => setDlg({ mode: "slot", barber: b })}>📅 {t("book")}</button>}
            {isFree(b, now) && <button className="btn o" onClick={() => setDlg({ mode: "hold", barber: b })}>🚶 {t("holdT")}</button>}
          </div>
        </BarberCard>))}
      <h2>{t("rv")}</h2>
      <div className="card">
        {reviews.map((r) => (
          <div key={r.id} style={{ padding: "4px 0" }}><b>{r.author_name}</b> <span style={{ color: "#f59e0b" }}>{"★".repeat(r.stars)}{"☆".repeat(5 - r.stars)}</span>
            <div className="mu">{r.body}</div></div>))}
        <div>{[1, 2, 3, 4, 5].map((n) => <button key={n} className="star" onClick={() => setStar(n)}>{n <= star ? "★" : "☆"}</button>)}</div>
        <input placeholder={t("nm")} value={nm} onChange={(e) => setNm(e.target.value)} />
        <textarea rows={2} placeholder={t("tx")} value={tx} onChange={(e) => setTx(e.target.value)} />
        <button className="btn w" onClick={send}>{t("send")}</button>
      </div>
      {dlg && <BookDialog {...dlg} {...{ ses, lang, t, toast }} shopName={s.name}
        onClose={() => setDlg(null)} onDone={() => { setDlg(null); load(); }} />}
    </>
  );
}

/** One dialog for both flows: pick service + day + time (slot) or just leave a phone (hold). */
function BookDialog({ mode, barber, shopName, ses, lang, t, toast, onClose, onDone }) {
  const { sb, token, profile } = ses;
  const services = [...barber.barber_services].sort((a, b) => a.price_uzs - b.price_uzs);
  const [svc, setSvc] = useState(services[0]?.id || null);
  const [day, setDay] = useState(dayStr(0)), [slots, setSlots] = useState(null), [slot, setSlot] = useState(null);
  const [phone, setPhone] = useState(profile.phone || ""), [name, setName] = useState(profile.name || "");
  const [busy, setBusy] = useState(false);
  const sv = services.find((x) => x.id === svc);
  const days = [...Array(8)].map((_, i) => dayStr(i));

  useEffect(() => {
    if (mode !== "slot" || !sv) return;
    let live = true; setSlots(null); setSlot(null);
    freeSlots(sb, barber.id, day, sv.duration_min).then((r) => live && setSlots(r.map((x) => x.slot)))
      .catch((e) => { toast(errText(lang, e)); live && setSlots([]); });
    return () => { live = false; };
  }, [day, svc]);

  const go = async () => {
    setBusy(true);
    try {
      if (mode === "slot") {
        await bookSlot(sb, token, { barber: barber.id, service: svc, start: slot, phone, name });
        toast(t("booked"));
      } else {
        await holdBarber(sb, token, barber.id, phone, name);
        toast(t("sent"));
      }
      profile.phone = phone; // remember for next time
      onDone();
    } catch (e) { toast(errText(lang, e)); setBusy(false); }
  };
  const ready = phone.trim().length >= 9 && (mode === "hold" || (svc && slot));
  return (
    <Modal onClose={onClose}>
      <h1>{mode === "slot" ? t("book") : t("holdT")}</h1>
      <div className="mu">{barber.name} · {shopName}</div>
      {mode === "hold" && <p className="mu">{t("holdD")}</p>}
      {mode === "slot" && (
        <>
          <h2>{t("pickSvc")}</h2>
          {services.map((x) => (
            <label className={`sv ${svc === x.id ? "on" : ""}`} key={x.id}>
              <span><input type="radio" name="svc" checked={svc === x.id} onChange={() => setSvc(x.id)} /> {svcName(x, lang)} <span className="mu">· {x.duration_min} {t("min")}</span></span>
              <b>{money(x.price_uzs)} {t("cur")}</b>
            </label>))}
          <h2>{t("pickDay")}</h2>
          <div className="days">{days.map((d) => (
            <button key={d} className={`chip ${day === d ? "on" : ""}`} onClick={() => setDay(d)}>
              {new Date(d + "T12:00:00+05:00").toLocaleDateString(LOCALE[lang], { timeZone: "Asia/Tashkent", weekday: "short" })}<br />
              {new Date(d + "T12:00:00+05:00").toLocaleDateString(LOCALE[lang], { timeZone: "Asia/Tashkent", day: "numeric", month: "short" })}
            </button>))}</div>
          <h2>{t("pickTime")}</h2>
          {!slots && <p className="mu">{t("ld")}</p>}
          {slots && !slots.length && <p className="mu">{t("noSlots")}</p>}
          <div className="slots">{(slots || []).map((x) => (
            <button key={x} className={`chip ${slot === x ? "on" : ""}`} onClick={() => setSlot(x)}>{hm(x)}</button>))}</div>
        </>
      )}
      <h2>{t("phone")}</h2>
      <input type="tel" inputMode="tel" placeholder="+998 90 123 45 67" value={phone} onChange={(e) => setPhone(e.target.value)} />
      <div className="mu">{t("phoneHint")}</div>
      <input placeholder={t("nm")} value={name} onChange={(e) => setName(e.target.value)} />
      {mode === "slot" && sv && <div className="row" style={{ margin: "8px 0" }}><span>{t("total")}</span><b>{money(sv.price_uzs)} {t("cur")}</b></div>}
      <div className="sticky-actions" style={{ marginTop: 8 }}>
        <button className="btn o" onClick={onClose}>{t("close")}</button>
        <button className="btn" disabled={!ready || busy} onClick={go}>{busy ? "…" : t("confirm")}</button>
      </div>
    </Modal>
  );
}

function MyBookings({ ses, lang, t, toast }) {
  const { sb, token, profile } = ses;
  const [rows, setRows] = useState(null);
  const now = useNow();
  const load = useCallback(() => myBookings(sb).then(setRows).catch((e) => { toast(errText(lang, e)); setRows([]); }), [sb]);
  useEffect(() => { load(); }, [load]);
  const cancel = async (b) => { try { await cancelBooking(sb, token, b.id); toast(t("cancelled")); load(); } catch (e) { toast(errText(lang, e)); } };
  if (!rows) return <p className="mu">{t("ld")}</p>;
  if (!rows.length) return <p className="mu">{t("nob")}</p>;
  return rows.map((b) => {
    const active = b.status === "booked" || (b.status === "held" && new Date(b.hold_until) > now);
    const st = b.status === "held" && !active ? "expired" : b.status;
    return (
      <div className="card" key={b.id}>
        <div className="row"><b>{b.barbers?.name}</b><span className={`b ${active ? "ok" : st === "done" ? "ok" : "bad"}`}>{t("s_" + st)}</span></div>
        <div className="mu">{b.barbers?.shops?.name} · 📍 {b.barbers?.shops?.address}</div>
        <div style={{ margin: "4px 0" }}>
          {b.kind === "slot" ? `🕒 ${dt(b.starts_at, LOCALE[lang])}` : active ? `🚶 ${t("holdLeft").replace("{t}", fmt(new Date(b.hold_until) - now))}` : `🚶 ${t("holdT")}`}
          {b.service_name && <> · {b.service_name} · {money(b.price_uzs)} {t("cur")}</>}
        </div>
        {active && <button className="btn sm o" onClick={() => cancel(b)}>{t("cancel")}</button>}
      </div>);
  });
}
