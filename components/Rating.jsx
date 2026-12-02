"use client";
// Private leaderboard. The database function leaderboard() refuses everyone except the admin and
// the barbers the admin granted access to, so this component simply shows an error to anybody else.
import { useEffect, useState } from "react";
import { leaderboard } from "@/lib/api";
import { errText } from "@/lib/i18n";

export default function Rating({ ses, lang, t, toast }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { leaderboard(ses.sb).then(setRows).catch((e) => { toast(errText(lang, e)); setRows([]); }); }, [ses]);
  return (
    <>
      <h2>🏆 {t("lead")}</h2>
      <div className="banner" style={{ borderColor: "var(--ok)" }}>🔒 {t("hid")}</div>
      {!rows && <p className="mu">{t("ld")}</p>}
      {(rows || []).map((x, i) => (
        <div className="card row" key={x.barber_id}>
          <div><b>#{i + 1} {x.barber_name}</b>
            <div className="mu">{x.shop_name} · ★{x.avg_rating} · {x.served_total} {t("srv")} · {x.no_shows} {t("noShows")}</div></div>
          <b>{x.score} {t("pts")}</b>
        </div>))}
    </>
  );
}
