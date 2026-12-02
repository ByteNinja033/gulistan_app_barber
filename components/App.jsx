"use client";
import { useEffect, useState } from "react";
import { startSession } from "@/lib/session";
import { T } from "@/lib/i18n";
import Client from "./Client";
import Work from "./Work";
import Admin from "./Admin";
import Rating from "./Rating";

const pickLang = (tgLang) => {
  try { const s = localStorage.getItem("lang"); if (["uz", "ru", "en"].includes(s)) return s; } catch {}
  const l = (tgLang || "").slice(0, 2);
  return l === "ru" ? "ru" : l === "en" ? "en" : "uz";
};

export default function App() {
  const [ses, setSes] = useState(null), [err, setErr] = useState(null);
  const [lang, setLangState] = useState("uz"), [tab, setTab] = useState("client"), [msg, setMsg] = useState("");
  const t = (k) => T(lang, k);
  const toast = (m) => { setMsg(m); setTimeout(() => setMsg(""), 3200); };
  const setLang = (l) => { setLangState(l); try { localStorage.setItem("lang", l); } catch {} };

  useEffect(() => {
    startSession().then((s) => { setLangState(pickLang(s.tgLang)); setSes(s); }).catch((e) => setErr(e.message || "error"));
  }, []);
  if (err) return <div id="app"><p className="card">{t("ae")}<br /><small style={{ opacity: 0.6 }}>{String(err)}</small></p></div>;
  if (!ses) return <div id="app"><p className="mu" style={{ padding: 20 }}>{t("ld")}</p></div>;

  const props = { ses, lang, t, toast };
  // The Admin / Rating tabs exist ONLY when the server said so at login (and the database enforces it again).
  const showRating = ses.canRating && !ses.isAdmin; // admin already has Rating inside the Admin tab
  return (
    <div id="app">
      <header>
        <h1>✂️ {t("ttl")}</h1>
        <div className="lang">{["uz", "ru", "en"].map((l) =>
          <button key={l} className={lang === l ? "on" : ""} onClick={() => setLang(l)}>{l.toUpperCase()}</button>)}</div>
      </header>
      {tab === "client" && <Client {...props} />}
      {tab === "owner" && <Work {...props} />}
      {tab === "rating" && showRating && <Rating {...props} />}
      {tab === "admin" && ses.isAdmin && <Admin {...props} />}
      <nav>
        <button className={tab === "client" ? "on" : ""} onClick={() => setTab("client")}>{t("tc")}</button>
        <button className={tab === "owner" ? "on" : ""} onClick={() => setTab("owner")}>{t("to")}</button>
        {showRating && <button className={tab === "rating" ? "on" : ""} onClick={() => setTab("rating")}>{t("rt")}</button>}
        {ses.isAdmin && <button className={tab === "admin" ? "on" : ""} onClick={() => setTab("admin")}>{t("at")}</button>}
      </nav>
      {msg && <div className="toast">{msg}</div>}
    </div>
  );
}
