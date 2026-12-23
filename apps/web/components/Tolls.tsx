"use client";

import { useEffect, useMemo, useState } from "react";
import { FREE_ROAD, TOLL_CLASSES, isFreeRoad, type TollClass, type TollFile, type TollHistoryFile } from "@puls/shared";
import { getData, load, type Segment } from "../lib/data";
import { date, eur } from "../lib/format";
import { useLang, type Lang } from "../lib/i18n";
import { buildPlaces, findRoute, placeNamed } from "../lib/route";
import { buildFares, exitsBetween, placeOfStation } from "../lib/tolls";
import { Icon } from "./Icons";
import { titleCase } from "./Panel";
import { Vehicle } from "./Vehicle";

const perKm = (price: number, km: number, lang: Lang) => `${((price / km) * 100).toLocaleString(lang === "en" ? "en-GB" : "hr-HR", { maximumFractionDigits: 1 })} c/km`;

export function Tolls() {
  const { t, lang } = useLang();
  const [file, setFile] = useState<TollFile | null | undefined>(undefined);
  const [history, setHistory] = useState<TollHistoryFile | null>(null);
  const [from, setFrom] = useState("Zagreb");
  const [to, setTo] = useState("Split");
  const [cls, setCls] = useState<TollClass>("I");
  const [network, setNetwork] = useState<Segment[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get("od")) setFrom(q.get("od")!);
    if (q.get("do")) setTo(q.get("do")!);
    const k = q.get("k");
    if ((TOLL_CLASSES as readonly string[]).includes(k ?? "")) setCls(k as TollClass);
    setReady(true);
    load.network().then((n) => setNetwork(n?.features.filter((f) => !f.properties.composite) ?? []));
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

  const byEntry = useMemo(() => buildFares(file), [file]);
  const exitsOnWay = useMemo(() => exitsBetween(byEntry, from, to), [byEntry, from, to]);
  const places = useMemo(() => buildPlaces(network, titleCase), [network]);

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

  const a = placeNamed(places, placeOfStation(from));
  const b = placeNamed(places, placeOfStation(to));
  const onMap = a && b && findRoute(network, a, b);
  const free = isFreeRoad(FREE_ROAD.road) && [from, to].every((s) => FREE_ROAD.stations.includes(s));
  const total = hit?.prices[ci] ?? 0;
  const stops = hit ? [{ name: from, eur: 0 }, ...exitsOnWay.map((x) => ({ name: x.name, eur: x.fare.prices[ci]! })), { name: to, eur: total }] : [];

  return (
    <main className="page tolls">
      <h1>{t.tollsTitle}</h1>
      <div className="toll-sign">
        <div className="toll-ends">
          <label>
            <span>{t.tollFrom}</span>
            <select value={exits ? from : ""} onChange={(e) => setFrom(e.target.value)}>
              {!exits && <option value="">–</option>}
              {[...byEntry.keys()].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <button onClick={() => (setFrom(to), setTo(from))} disabled={!byEntry.has(to)} aria-label={t.tollSwap} title={t.tollSwap}>
            <Icon name="swap" />
          </button>
          <label>
            <span>{t.tollTo}</span>
            <select value={hit ? to : ""} onChange={(e) => setTo(e.target.value)}>
              {!hit && <option value="">{t.tollPickExit}</option>}
              {[...(exits?.keys() ?? [])].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        {hit ? (
          <>
            <p className="sr-only" aria-live="polite">
              {eur(total, lang)}
            </p>
            <Odometer text={eur(total, lang)} />
            <p className="toll-sub">{hit.km !== null ? `${Math.round(hit.km)} km, ${perKm(total, hit.km, lang)}` : t.tollClasses[cls]}</p>
          </>
        ) : (
          <p className="toll-sub">{t.tollNoDirect}</p>
        )}
        {free && <p className="toll-sub">{t.tollFree(date(FREE_ROAD.until, lang))}</p>}
      </div>

      <fieldset className="vehicles">
        <legend>{t.tollClass}</legend>
        {TOLL_CLASSES.map((c, i) => (
          <label key={c} title={t.tollClasses[c]}>
            <input type="radio" name="toll-class" value={c} checked={c === cls} onChange={() => setCls(c)} />
            <Vehicle kind={c} />
            <span className="vehicle-price">{hit ? eur(hit.prices[i]!, lang) : "–"}</span>
            <span className="muted small">{c}</span>
          </label>
        ))}
      </fieldset>
      <p className="muted small vehicle-name">
        {cls}: {t.tollClasses[cls]}
      </p>

      {onMap && (
        <a className="btn" href={`/?od=${encodeURIComponent(a.name)}&do=${encodeURIComponent(b.name)}${lang === "en" ? "&lang=en" : ""}`}>
          <Icon name="route" size={20} /> {t.tollOnMap}
        </a>
      )}

      {stops.length > 2 && (
        <section>
          <h2>{t.tollAlong}</h2>
          <p className="muted small">{t.tollAlongNote}</p>
          <ol className="toll-line">
            {stops.map((s, i) => (
              <li key={s.name}>
                <button onClick={() => setTo(s.name)} disabled={i === 0 || i === stops.length - 1}>
                  <span>{s.name}</span>
                  <span className="toll-bar" aria-hidden>
                    <span style={{ transform: `scaleX(${total ? s.eur / total : 0})` }} />
                  </span>
                  <span className="row-value">{eur(s.eur, lang)}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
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

/** The amount rolls to its new value like the display at a toll booth. */
function Odometer({ text }: { text: string }) {
  const chars = [...text];
  return (
    <p className="odometer" aria-hidden>
      {chars.map((c, i) =>
        /\d/.test(c) ? (
          // Counted from the right, so cents stay cents when the amount gets longer.
          <span key={`d${chars.length - i}`} className="digit">
            <span style={{ transform: `translateY(${-10 * Number(c)}%)` }}>
              {[..."0123456789"].map((d) => (
                <span key={d}>{d}</span>
              ))}
            </span>
          </span>
        ) : (
          <span key={`c${chars.length - i}`}>{c}</span>
        ),
      )}
    </p>
  );
}
