"use client";

import { useEffect, useMemo, useState } from "react";
import { TOLL_CLASSES, type TollClass, type TollFile, type TollHistoryFile, type TollPrices } from "@puls/shared";
import { getData } from "../lib/data";
import { date } from "../lib/format";
import { useLang, type Lang } from "../lib/i18n";

const eur = (v: number, lang: Lang) => v.toLocaleString(lang === "en" ? "en-GB" : "hr-HR", { style: "currency", currency: "EUR" });
const perKm = (price: number, km: number, lang: Lang) => `${((price / km) * 100).toLocaleString(lang === "en" ? "en-GB" : "hr-HR", { maximumFractionDigits: 1 })} c/km`;

export function Tolls() {
  const { t, lang } = useLang();
  const [file, setFile] = useState<TollFile | null | undefined>(undefined);
  const [history, setHistory] = useState<TollHistoryFile | null>(null);
  const [from, setFrom] = useState("Zagreb");
  const [to, setTo] = useState("Split");
  const [cls, setCls] = useState<TollClass>("I");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get("od")) setFrom(q.get("od")!);
    if (q.get("do")) setTo(q.get("do")!);
    const k = q.get("k");
    if ((TOLL_CLASSES as readonly string[]).includes(k ?? "")) setCls(k as TollClass);
    setReady(true);
    getData<TollFile>("tolls.json").then(setFile);
    getData<TollHistoryFile>("tolls-history.json").then(setHistory);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const u = new URL(location.href);
    u.searchParams.set("od", from);
    u.searchParams.set("do", to);
    u.searchParams.set("k", cls);
    window.history.replaceState(null, "", u);
  }, [ready, from, to, cls]);

  const byEntry = useMemo(() => {
    const m = new Map<string, Map<string, { prices: TollPrices; km: number | null }>>();
    for (const [f, x, prices, km] of file?.rows ?? []) {
      const a = file!.stations[f]!;
      (m.get(a) ?? m.set(a, new Map()).get(a)!).set(file!.stations[x]!, { prices, km });
    }
    return m;
  }, [file]);

  if (file === undefined || file === null)
    return (
      <main className="page">
        <h1>{t.tollsTitle}</h1>
        <p className="muted">{file === null ? t.loadFailed : t.loading}</p>
      </main>
    );

  const exits = byEntry.get(from);
  const hit = exits?.get(to);
  const ci = TOLL_CLASSES.indexOf(cls);
  const changes = (history?.changes ?? []).flatMap((c) => c.rows.filter((r) => r.from === from && r.to === to).map((r) => ({ at: c.atUtc, ...r })));

  return (
    <main className="page">
      <h1>{t.tollsTitle}</h1>
      <div className="toll-form">
        <label>
          {t.tollFrom}
          <select value={exits ? from : ""} onChange={(e) => setFrom(e.target.value)}>
            {!exits && <option value="">–</option>}
            {[...byEntry.keys()].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <button className="btn" onClick={() => (setFrom(to), setTo(from))} disabled={!byEntry.has(to)} aria-label={t.tollSwap} title={t.tollSwap}>
          ⇄
        </button>
        <label>
          {t.tollTo}
          <select value={hit ? to : ""} onChange={(e) => setTo(e.target.value)}>
            {!hit && <option value="">{t.tollPickExit}</option>}
            {[...(exits?.keys() ?? [])].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          {t.tollClass}
          <select value={cls} onChange={(e) => setCls(e.target.value as TollClass)}>
            {TOLL_CLASSES.map((c) => (
              <option key={c} value={c}>
                {c} – {t.tollClasses[c]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!hit ? (
        <p className="muted">{t.tollNoDirect}</p>
      ) : (
        <>
          <p className="toll-price" aria-live="polite">
            <strong>{eur(hit.prices[ci]!, lang)}</strong>
            {hit.km !== null && (
              <span className="muted">
                {" "}
                ≈ {Math.round(hit.km)} km · {perKm(hit.prices[ci]!, hit.km, lang)}
              </span>
            )}
          </p>
          <table className="day-types toll-table">
            <thead>
              <tr>
                <th>{t.tollClass}</th>
                <th scope="col">{t.tollPrice}</th>
                <th scope="col">{t.tollPerKm}</th>
              </tr>
            </thead>
            <tbody>
              {TOLL_CLASSES.map((c, i) => (
                <tr key={c}>
                  <th scope="row">
                    {c} – {t.tollClasses[c]}
                  </th>
                  <td>{eur(hit.prices[i]!, lang)}</td>
                  <td>{hit.km !== null ? perKm(hit.prices[i]!, hit.km, lang) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <section>
        <h2>{t.tollHistory}</h2>
        {changes.length === 0 ? (
          <p className="muted">{t.tollNoChanges(date((history?.sinceUtc ?? file.changedAtUtc).slice(0, 10), lang))}</p>
        ) : (
          <ul>
            {changes.map((c) => (
              <li key={c.at}>
                {date(c.at.slice(0, 10), lang)}: {c.before ? eur(c.before[ci]!, lang) : "–"} → {c.after ? eur(c.after[ci]!, lang) : "–"}
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="muted small">
        {t.tollNote} {t.tollChecked(date(file.checkedAtUtc.slice(0, 10), lang))}
      </p>
    </main>
  );
}
