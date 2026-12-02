"use client";
import { useState } from "react";
import { uploadImage, removeImage } from "@/lib/api";
import { money } from "@/lib/time";

const G = ["#e2e8f0,#94a3b8", "#f1f5f9,#a8b5c7", "#e5e7eb,#9ca3af", "#f3f4f6,#b0b8c4"];
export const Ph = ({ u, i }) =>
  u ? <img className="ph" src={u} alt="" loading="lazy" /> : <div className="ph" style={{ background: `linear-gradient(135deg,${G[i % 4]})` }} />;
export const Gallery4 = ({ photos = [] }) => <div className="g4">{[0, 1, 2, 3].map((i) => <Ph key={i} u={photos[i]} i={i} />)}</div>;
export const Av = ({ b }) => b.avatar_url ? <img className="av" src={b.avatar_url} alt="" /> : <div className="av">{b.name[0]}</div>;
export const holdLeft = (b, now) => (b.hold_until ? new Date(b.hold_until) - now : 0);
export const isFree = (b, now) => b.status === "work" && b.queue_count === 0 && holdLeft(b, now) <= 0;
export const fmt = (ms) => { const s = Math.ceil(ms / 1e3); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
export const mapUrl = (addr) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(addr + " Guliston");
export const one = (x) => [].concat(x || [])[0]; // PostgREST returns a 1:1 embed as object (or array)
export const svcName = (s, lang) => s.name?.[lang] || s.name?.uz || "";

/** Bottom-sheet modal. */
export const Modal = ({ onClose, children }) => (
  <div className="modal" onClick={onClose}><div onClick={(e) => e.stopPropagation()}>{children}</div></div>
);

/** Up to 4 photos with remove (×) buttons and an add button. Admin use. `value` is an array of URLs. */
export function PhotoPicker({ sb, uid, value, onChange, t, toast, max = 4 }) {
  const [busy, setBusy] = useState(false);
  const add = async (e) => {
    const files = [...e.target.files].slice(0, max - value.length);
    e.target.value = "";
    setBusy(true);
    let next = [...value];
    for (const f of files) {
      try { next = [...next, await uploadImage(sb, uid, f)]; onChange(next); }
      catch (x) { toast(x.message); }
    }
    setBusy(false);
  };
  const remove = (i) => { removeImage(sb, value[i]); onChange(value.filter((_, j) => j !== i)); };
  return (
    <>
      <div className="g4">{[0, 1, 2, 3].slice(0, max).map((i) => (
        <div className="ph-edit" key={i}>
          <Ph u={value[i]} i={i} />
          {value[i] && <button type="button" className="x" aria-label={t("rmPh")} onClick={() => remove(i)}>×</button>}
        </div>))}</div>
      {value.length < max && (
        <label className="btn o sm">{busy ? t("up") : t("addPh")}
          <input type="file" multiple accept="image/jpeg,image/png,image/webp" hidden onChange={add} disabled={busy} /></label>)}
    </>
  );
}

/** Barber summary card. `services` (optional) renders this barber's own price list. */
export function BarberCard({ b, shopName, t, lang, now, services, children }) {
  const lunch = b.status === "lunch", left = holdLeft(b, now);
  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "flex-start", flexWrap: "nowrap" }}>
        <Av b={b} />
        <div>
          <b>{b.name}</b>
          <div className="mu">{t("exp")}: {b.experience_years} {t("yr")}{b.phone && <> · <a href={`tel:${b.phone}`} style={{ color: "inherit" }}>{b.phone}</a></>}</div>
        </div>
      </div>
      <div style={{ marginTop: 6 }}>
        <span className="b">{t("wp")}: {shopName}</span>
        <span className={`b ${lunch ? "bad" : "ok"}`}>{lunch ? t("lun") : t("work")}</span>
        {!lunch && (left > 0 ? <span className="b bad">{t("lock").replace("{t}", fmt(left))}</span>
          : b.queue_count ? <span className="b bad">{t("busy").replace("{n}", b.queue_count)}</span>
          : <span className="b ok">{t("free")}</span>)}
      </div>
      {services?.length > 0 && (
        <div style={{ marginTop: 6 }}>{services.map((s) => (
          <div className="row mu" key={s.id} style={{ padding: "2px 0" }}>
            <span>{svcName(s, lang)} · {s.duration_min} {t("min")}</span><b style={{ color: "var(--tx)" }}>{money(s.price_uzs)} {t("cur")}</b>
          </div>))}</div>)}
      {children}
    </div>
  );
}
