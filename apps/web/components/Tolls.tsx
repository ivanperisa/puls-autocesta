"use client";

import { ScreenBones } from "./Skeleton";
import { writeUrl } from "../lib/url";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { FREE_ROAD, TOLL_CLASSES, isFreeRoad, type TollClass, type TollFile, type TollHistoryFile } from "@puls/shared";
import { getData, load, type Segment } from "../lib/data";
import type { NowFile } from "@puls/shared";
import { date, eur } from "../lib/format";
import { useLang, type Lang } from "../lib/i18n";
import { buildPlaces, findRoute, nearestPlace, loadTravel, placeNamed, discounted, routeTime, routeTolls, type Travel } from "../lib/route";
import { buildFares, exitsBetween, placeOfStation, stationOptions } from "../lib/tolls";
import { encOff, setPrefs, usePrefs, type Enc } from "../lib/prefs";
import { Board, Choice, Odometer } from "./Board";
import { Tools } from "./Header";
import { Icon } from "./Icons";
import { OldRoad, useOldRoad } from "./OldRoad";
import { titleCase } from "./Panel";
import { StationField } from "./StationField";
import { ShareButton } from "./Share";
import { Vehicle } from "./Vehicle";

const perKm = (price: number, km: number, lang: Lang) => `${((price / km) * 100).toLocaleString(lang === "en" ? "en-GB" : "hr-HR", { maximumFractionDigits: 1 })} c/km`;

export function Tolls() {
  const { t, lang } = useLang();
  const [file, setFile] = useState<TollFile | null | undefined>(undefined);
  const [history, setHistory] = useState<TollHistoryFile | null>(null);
  const [from, setFrom] = useState("Zagreb");
  const [to, setTo] = useState("Split");
  const { cls, enc } = usePrefs();
  const setCls = (c: TollClass) => setPrefs({ cls: c, litres: null });
  const [network, setNetwork] = useState<Segment[]>([]);
  const [now, setNow] = useState<NowFile | null>(null);
  const [travel, setTravel] = useState<Map<string, Travel>>(new Map());
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get("od")) setFrom(q.get("od")!);
    if (q.get("do")) setTo(q.get("do")!);
    const k = q.get("k");
    if ((TOLL_CLASSES as readonly string[]).includes(k ?? "")) setPrefs({ cls: k as TollClass });
    setReady(true);
    load.network().then((n) => {
      const all = n?.features.filter((f) => !f.properties.composite) ?? [];
      setNetwork(all);
      void loadTravel(all).then(setTravel);
    });
    load.now().then(setNow);
    getData<TollFile>("tolls.json").then(setFile);
    getData<TollHistoryFile>("tolls-history.json").then(setHistory);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const u = new URL(location.href);
    u.searchParams.set("od", from);
    u.searchParams.set("do", to);
    u.searchParams.set("k", cls);
    writeUrl(u);
  }, [ready, from, to, cls]);

  const byEntry = useMemo(() => buildFares(file), [file]);
  const exitsOnWay = useMemo(() => exitsBetween(byEntry, from, to), [byEntry, from, to]);
  const places = useMemo(() => buildPlaces(network, titleCase), [network]);

  const options = useMemo(() => stationOptions(file?.stations ?? [], places, titleCase), [file, places]);

  const nearest = (at: { lat: number; lon: number }) => {
    // Only junctions with a toll station.
    const byNode = new Map(options.flatMap((o) => o.nodes.map((n) => [n, o.station] as const)));
    for (const p of places) {
      const own = options.find((o) => placeNamed([p], placeOfStation(o.station)));
      if (own) for (const n of p.nodes) byNode.set(n, own.station);
    }
    const place = nearestPlace(places, network.filter((s) => byNode.has(s.properties.fromJunction)), at);
    return place?.nodes.map((n) => byNode.get(n)).find(Boolean) ?? null;
  };

  const a = placeNamed(places, placeOfStation(from));
  const b = placeNamed(places, placeOfStation(to));
  const legs = useMemo(() => (a && b && a !== b ? findRoute(network, a, b) : null), [network, a, b]);
  const oldRoad = useOldRoad(legs);

  if (file === undefined) return <ScreenBones />;
  if (file === null)
    return (
      <main className="screen">
        <div className="col">
          <Board title={t.tollsTitle}>
            <p className="board-sub">{t.loadFailed}</p>
          </Board>
        </div>
      </main>
    );

  const hit = byEntry.get(from)?.get(to);
  const ci = TOLL_CLASSES.indexOf(cls);
  const changes = (history?.changes ?? []).flatMap((c) => c.rows.filter((r) => r.from === from && r.to === to).map((r) => ({ at: c.atUtc, ...r })));

  const onMap = a && b && legs;
  const drive = legs && routeTime(legs, travel, now?.segments ?? {});
  const free = isFreeRoad(FREE_ROAD.road) && [from, to].every((s) => FREE_ROAD.stations.includes(s));
  // No single price: the trip crosses several toll systems and each is paid on its own.
  const parts = (i: number) => {
    const p = !hit && legs ? routeTolls(legs, file, i) : [];
    return p[0]?.from === from && p.at(-1)?.to === to ? p : [];
  };
  const priceOf = (i: number) => (hit ? hit.prices[i]! : parts(i).reduce((s, p) => s + p.eur, 0) || null);
  const paid = parts(ci);
  const total = priceOf(ci) ?? 0;
  const less = discounted(hit ? [{ from, to, eur: total }] : paid, encOff(enc, new Date().getMonth() + 1));
  const stops = hit ? [{ name: from, eur: 0 }, ...exitsOnWay.map((x) => ({ name: x.name, eur: x.fare.prices[ci]! })), { name: to, eur: total }] : [];

  return (
    <main className="screen">
      <div className="col">
        <Board className="toll-sign">
          <h1 className="sr-only">{t.tollsTitle}</h1>
          <div className="toll-ends">
            <StationField label={t.tollFrom} value={from} options={options} onChange={setFrom} nearest={nearest} />
            <Tools />
            <StationField label={t.tollTo} value={to} options={options} onChange={setTo} nearest={nearest} />
            <button className="icon-btn" onClick={() => (setFrom(to), setTo(from))} aria-label={t.tollSwap} title={t.tollSwap}>
              <Icon name="swap" size={20} />
            </button>
          </div>
          {hit || paid.length > 0 ? (
            <>
              <Odometer text={eur(total, lang)} />
              <p className="board-sub">{hit && hit.km !== null ? `${Math.round(hit.km)} km, ${perKm(total, hit.km, lang)}` : drive ? `${Math.round(drive.km)} km, ${perKm(total, drive.km, lang)}` : t.tollClasses[cls]}</p>
            </>
          ) : (
            <p className="board-sub">{t.tollNoDirect}</p>
          )}
          {free && <p className="board-sub">{t.tollFree(date(FREE_ROAD.until, lang))}</p>}
        </Board>

        <fieldset className="tiles-row vehicles">
          <legend className="sr-only">{t.tollClass}</legend>
          {TOLL_CLASSES.map((c, i) => (
            <label key={c} title={t.tollClasses[c]}>
              <input type="radio" name="toll-class" value={c} checked={c === cls} onChange={() => setCls(c)} />
              <Vehicle kind={c} />
              <span className="vehicle-price">{((v) => (v === null ? "–" : eur(v, lang)))(priceOf(i))}</span>
              <span className="small">{c}</span>
            </label>
          ))}
        </fieldset>
        <p className="muted small vehicle-name">
          {cls}: {t.tollClasses[cls]}
        </p>
        <Choice label="ENC" name="toll-enc" options={(["none", "enc", "season"] as Enc[]).map((e) => [e, t.enc[e]!] as const)} value={enc} onChange={(e) => setPrefs({ enc: e })} />
        {less > 0 && (
          <p className="enc-price">
            {t.withEnc} <strong>{eur(total - less, lang)}</strong>
            <span className="muted small">{t.encNote}</span>
          </p>
        )}
        <div className="actions">
        {onMap && (
          <Link prefetch={false} className="btn with-icon" href={`/?od=${encodeURIComponent(a.name)}&do=${encodeURIComponent(b.name)}${lang === "en" ? "&lang=en" : ""}`}>
            <Icon name="route" size={20} /> {t.tollOnMap}
          </Link>
        )}
        <ShareButton title={`${t.tollsTitle}: ${from} – ${to}`} path={`/cestarina/?od=${encodeURIComponent(from)}&do=${encodeURIComponent(to)}&k=${cls}`} />
        </div>
      </div>

      <div className="stage narrow">
      {paid.length > 0 && (
        <section>
          <h3>{t.tollParts}</h3>
          <dl className="facts">
            {paid.map((p) => (
              <div key={`${p.from}${p.to}`}>
                <dt>{p.from === p.to ? p.from : `${p.from} – ${p.to}`}</dt>
                <dd>{eur(p.eur, lang)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {total > 0 && drive && <OldRoad old={oldRoad} km={drive.km} s={drive.totalS} toll={free ? 0 : total} roads={[...new Set(legs!.map((l) => l.properties.road))]} />}

      {stops.length > 2 && (
        <section>
          <h3>{t.tollAlong}</h3>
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

      {hit && changes.length > 0 && <section>
        <h3>{t.tollHistory}</h3>
          <ul>
            {changes.map((c) => (
              <li key={c.at}>
                {date(c.at.slice(0, 10), lang)}: {c.before ? eur(c.before[ci]!, lang) : "–"} → {c.after ? eur(c.after[ci]!, lang) : "–"}
              </li>
            ))}
          </ul>
      </section>}
      <p className="muted small">
        {t.tollNote} {t.tollChecked(date(file.checkedAtUtc.slice(0, 10), lang))}{hit && changes.length === 0 && ` ${t.tollNoChanges(date((history?.sinceUtc ?? file.changedAtUtc).slice(0, 10), lang))}`}
      </p>
      </div>
    </main>
  );
}
