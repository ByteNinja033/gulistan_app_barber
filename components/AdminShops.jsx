"use client";
// Admin-only: create / edit / delete barbershops, upload photos, manage barbers
// (incl. their Telegram link and access to the private leaderboard).
import { useCallback, useEffect, useState } from "react";
import {
  adminShops, adminCreateShop, adminUpdateShop, adminDeleteShop, adminSaveBarber, adminDeleteBarber,
  adminActivate, adminExpire, uploadImage, removeImage,
} from "@/lib/api";
import { errText } from "@/lib/i18n";
import { PhotoPicker, Gallery4, one } from "./ui";

const EMPTY = { name: "", address: "", kids: false, photos: [], ownerTg: "" };

export default function AdminShops({ ses, lang, t, toast }) {
  const { sb, profile } = ses;
  const [shops, setShops] = useState(null), [open, setOpen] = useState(null), [creating, setCreating] = useState(false);
  const load = useCallback(() => adminShops(sb).then(setShops).catch((e) => { toast(errText(lang, e)); setShops([]); }), [sb]);
  useEffect(() => { load(); }, [load]);
  const run = (fn, msg) => async (...a) => {
    try { await fn(...a); if (msg) toast(t(msg)); await load(); return true; }
    catch (e) { toast(errText(lang, e)); return false; }
  };

  return (
    <>
      {!creating
        ? <button className="btn w" onClick={() => setCreating(true)}>{t("addShop")}</button>
        : <div className="card"><b>{t("addShop")}</b>
            <ShopForm init={EMPTY} {...{ sb, profile, t, toast }}
              onCancel={() => setCreating(false)}
              onSave={async (v) => { if (await run(adminCreateShop, "shAdded")(sb, v)) setCreating(false); }} /></div>}
      {!shops && <p className="mu">{t("ld")}</p>}
      {(shops || []).map((s) => {
        const sub = one(s.subscriptions), expired = !sub || sub.status === "expired" || new Date(sub.ends_at) <= new Date();
        return (
          <div className="card" key={s.id}>
            <div className="row">
              <b>{s.name}</b>
              <span className={`b ${expired ? "bad" : "ok"}`}>{t(expired ? "EXPIRED" : sub.status.toUpperCase())}</span>
            </div>
            <div className="mu">📍 {s.address} · {s.owner ? `${t("owner")}: ${s.owner.name || s.owner.tg_id}` : t("noOwner")}</div>
            <Gallery4 photos={s.photos} />
            <div className="row">
              <button className="btn sm" onClick={() => setOpen(open === s.id ? null : s.id)}>{t("editShop")}</button>
              <button className="btn sm o" onClick={() => run(adminActivate)(sb, s.id)}>{t("ovr")}</button>
              <button className="btn sm o" onClick={() => run(adminExpire)(sb, s.id)}>{t("exB")}</button>
            </div>
            {open === s.id && (
              <div className="sec">
                <ShopForm init={{ name: s.name, address: s.address, kids: s.kids, photos: s.photos, ownerTg: s.owner?.tg_id || "" }}
                  {...{ sb, profile, t, toast }} saved
                  onSave={(v) => run(adminUpdateShop, "shSaved")(sb, s.id, v)}
                  onDelete={async () => { await run(adminDeleteShop)(sb, s.id); (s.photos || []).forEach((u) => removeImage(sb, u)); setOpen(null); }} />
                <h2>{t("brs")} ({s.barbers.length}/5)</h2>
                {s.barbers.map((b) => <BarberForm key={b.id} shop={s} b={b} {...{ sb, profile, t, toast, run }} />)}
                {s.barbers.length < 5 && <BarberForm shop={s} b={null} {...{ sb, profile, t, toast, run }} />}
              </div>)}
          </div>);
      })}
    </>
  );
}

function ShopForm({ init, sb, profile, t, toast, onSave, onCancel, onDelete }) {
  const [v, setV] = useState(init), [sure, setSure] = useState(false);
  const ok = v.name.trim().length >= 2 && v.address.trim().length >= 3;
  return (
    <>
      <input placeholder={t("sn")} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      <input placeholder={t("sa")} value={v.address} onChange={(e) => setV({ ...v, address: e.target.value })} />
      <label className="mu"><input type="checkbox" style={{ width: "auto" }} checked={v.kids} onChange={(e) => setV({ ...v, kids: e.target.checked })} /> {t("kids")}</label>
      <input type="number" inputMode="numeric" placeholder={t("ownTg")} value={v.ownerTg} onChange={(e) => setV({ ...v, ownerTg: e.target.value })} />
      <div className="mu">{t("ownTgH")}</div>
      <div className="mu" style={{ marginTop: 6 }}>{t("ph")}</div>
      <PhotoPicker {...{ sb, t, toast }} uid={profile.id} value={v.photos} onChange={(photos) => setV((x) => ({ ...x, photos }))} />
      <div className="sticky-actions" style={{ marginTop: 8 }}>
        {onCancel && <button className="btn o" onClick={onCancel}>{t("close")}</button>}
        <button className="btn" disabled={!ok} onClick={() => onSave({ ...v, name: v.name.trim(), address: v.address.trim(), ownerTg: v.ownerTg ? Number(v.ownerTg) : null })}>{t("save")}</button>
      </div>
      {onDelete && (!sure
        ? <button className="btn sm o" style={{ marginTop: 8 }} onClick={() => setSure(true)}>{t("delShop")}</button>
        : <button className="btn sm" style={{ marginTop: 8 }} onClick={onDelete}>{t("sure")} {t("yes")}</button>)}
    </>
  );
}

function BarberForm({ shop, b, sb, profile, t, toast, run }) {
  const acc = b ? one(b.barber_access) : null;
  const [v, setV] = useState({
    id: b?.id, name: b?.name || "", exp: b?.experience_years ?? "", phone: b?.phone || "",
    avatar: b?.avatar_url || null, tg: acc?.tg_id || "", rating: !!acc?.rating_access,
  });
  const [up, setUp] = useState(false), [sure, setSure] = useState(false);
  const onAvatar = async (e) => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    setUp(true);
    try { const u = await uploadImage(sb, profile.id, file); setV((x) => ({ ...x, avatar: u })); }
    catch (x) { toast(errText("en", x)); }
    setUp(false);
  };
  const save = async () => {
    const ok = await run(adminSaveBarber, "shSaved")(sb, shop.id, v);
    if (ok && !b) setV({ id: undefined, name: "", exp: "", phone: "", avatar: null, tg: "", rating: false });
  };
  return (
    <div className="card">
      <b>{b ? b.name : t("addB")}</b>
      <input placeholder={t("bn")} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      <input type="number" placeholder={t("be")} value={v.exp} onChange={(e) => setV({ ...v, exp: e.target.value })} />
      <input type="tel" placeholder={t("bt")} value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />
      <input type="number" inputMode="numeric" placeholder={t("tgId")} value={v.tg}
        onChange={(e) => setV({ ...v, tg: e.target.value, rating: e.target.value ? v.rating : false })} />
      <div className="mu">{t("tgIdH")}</div>
      <label style={{ display: "block", margin: "8px 0" }}>
        <input type="checkbox" style={{ width: "auto" }} disabled={!v.tg} checked={v.rating} onChange={(e) => setV({ ...v, rating: e.target.checked })} /> 🏆 {t("ratAcc")}
        {!v.tg && <div className="mu">{t("needTg")}</div>}
      </label>
      <div className="row">
        <label className="btn o sm">{up ? t("up") : t("avU")}<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onAvatar} /></label>
        {v.avatar && <img className="av" src={v.avatar} alt="" />}
      </div>
      <div className="sticky-actions" style={{ marginTop: 8 }}>
        <button className="btn" disabled={v.name.trim().length < 2} onClick={save}>{b ? t("save") : t("add")}</button>
        {b && (!sure ? <button className="btn o" onClick={() => setSure(true)}>{t("del")}</button>
          : <button className="btn" onClick={() => run(adminDeleteBarber)(sb, b.id)}>{t("sure")} {t("yes")}</button>)}
      </div>
    </div>
  );
}
