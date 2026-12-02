"use client";
import { useCallback, useEffect, useState } from "react";
import { adminStats, adminActivate, adminExpire } from "@/lib/api";
import { errText } from "@/lib/i18n";
import AdminShops from "./AdminShops";
import Rating from "./Rating";

export default function Admin(props) {
  const { t } = props;
  const [tab, setTab] = useState("shops");
  return (
    <>
      <h1 style={{ marginTop: 12 }}>{t("adm")}</h1>
      <div className="tabs">
        {[["shops", "tabShops"], ["stats", "tabStats"], ["rating", "tabRating"]].map(([k, l]) =>
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{t(l)}</button>)}
      </div>
      {tab === "shops" && <AdminShops {...props} />}
      {tab === "stats" && <Stats {...props} />}
      {tab === "rating" && <Rating {...props} />}
    </>
  );
}

function Stats({ ses, lang, t, toast }) {
  const { sb } = ses;
  const [stats, setStats] = useState([]), [f, setF] = useState("all");
  const load = useCallback(() => adminStats(sb).then(setStats).catch((e) => toast(errText(lang, e))), [sb]);
  useEffect(() => { load(); }, [load]);
  const act = (fn, id) => fn(sb, id).then(load).catch((e) => toast(errText(lang, e)));
  const sum = (k) => stats.reduce((a, s) => a + (s[k] || 0), 0);
  return (
    <>
      <h2>{t("anl")}</h2>
      <div className="card row">
        <span>🏪 {stats.length}</span><span>👁 {sum("views_month")}</span><span>📅 {sum("bookings_month")} {t("bks")}</span>
        <span>✂️ {sum("served_total")} {t("srv")}</span>
      </div>
      <div>{["all", "trial", "active", "expired"].map((k) =>
        <button key={k} className={`chip ${f === k ? "on" : ""}`} onClick={() => setF(k)}>{k === "all" ? t("all") : t(k.toUpperCase())}</button>)}</div>
      {stats.filter((s) => f === "all" || s.status === f).map((s) => (
        <div className="card" key={s.shop_id}>
          <div className="row"><b>{s.name}</b>
            <span className={`b ${s.status === "active" ? "ok" : s.status === "expired" ? "bad" : ""}`}>{t(s.status.toUpperCase())}</span></div>
          <div className="mu">👁 {s.views_month} {t("vw")} · 📅 {s.bookings_month} {t("bks")} · ✂️ {s.served_total} {t("srv")} · ✗ {s.no_shows} {t("noShows")} · {s.barbers_count} {t("brs").toLowerCase()}</div>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn sm" onClick={() => act(adminActivate, s.shop_id)}>{t("ovr")}</button>
            <button className="btn sm o" onClick={() => act(adminExpire, s.shop_id)}>{t("exB")}</button>
          </div>
        </div>))}
    </>
  );
}
