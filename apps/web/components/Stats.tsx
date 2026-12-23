"use client";

import { useEffect, useMemo, useState } from "react";
import type { ForecastAccuracyFile, RankingsFile, RevenueFile, SeasonFile, SegmentFile } from "@puls/shared";
import { load, type Segment } from "../lib/data";
import { date, num, pct, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import { Plot, PlotFigure } from "./Charts";
import { buildRoads } from "../lib/roads";
import { segmentName, titleCase } from "./Panel";
import { RevenueYears } from "./RevenueYears";
import { Revenue } from "./Revenue";

const COMPARE_COLORS = ["#2a5f9e", "#d8613c", "#1b7f79"];

export function Stats() {
  const { t, lang } = useLang();
  const [network, setNetwork] = useState<Segment[]>([]);
  const [rank, setRank] = useState<RankingsFile | null | undefined>(undefined);
  const [revenue, setRevenue] = useState<RevenueFile | null>(null);
  const [season, setSeason] = useState<SeasonFile | null>(null);
  const [acc, setAcc] = useState<ForecastAccuracyFile | null>(null);
  const [compare, setCompare] = useState<string[]>([]);
  const [files, setFiles] = useState<Record<string, SegmentFile | null>>({});

  useEffect(() => {
    load.network().then((n) => setNetwork(n?.features.filter((f) => !f.properties.composite) ?? []));
    load.rankings().then(setRank);
    load.revenue().then(setRevenue);
    load.season().then(setSeason);
    load.accuracy().then(setAcc);
    const c = new URLSearchParams(location.search).get("c");
    if (c) setCompare(c.split(",").filter(Boolean).slice(0, 3));
  }, []);

  useEffect(() => {
    const u = new URL(location.href);
    compare.length ? u.searchParams.set("c", compare.join(",")) : u.searchParams.delete("c");
    history.replaceState(null, "", u);
    for (const id of compare) if (!(id in files)) load.segment(id).then((f) => setFiles((x) => ({ ...x, [id]: f })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compare]);

  const byId = useMemo(() => new Map(network.map((s) => [s.id, s])), [network]);
  const name = (id: string) => (byId.get(id) ? segmentName(byId.get(id)!) : id);
  const link = (id: string) => `/?s=${encodeURIComponent(id)}${lang === "en" ? "&lang=en" : ""}`;

  const roads = useMemo(() => buildRoads(network), [network]);
  const series = compare.flatMap((id, i) =>
    (files[id]?.recent ?? []).map((r) => ({ x: new Date(r.h), vph: r.vph, name: name(id), color: COMPARE_COLORS[i]! })),
  );

  return (
    <main className="page">
      <h1>{t.navStats}</h1>
      {rank?.firstDataUtc && <p className="muted">{t.since(date(rank.firstDataUtc.slice(0, 10), lang))}</p>}

      {revenue && network.length > 0 && <Revenue file={revenue} network={network} />}
      <RevenueYears />

      <section>
        <h2>{t.rankings}</h2>
        {rank === undefined && <p className="muted">{t.loading}</p>}
        {rank === null && <p className="muted">{t.loadFailed}</p>}
        {rank && rank.busiest.length + rank.slowest.length + rank.heaviest.length + rank.unusual.length === 0 && <p className="muted">{t.rankingsPending}</p>}
        {rank && (
          <div className="rank-grid">
            <RankTable title={t.rankBusiest} note={rank.date ? t.rankFor(date(rank.date, lang)) : t.insufficient} rows={rank.busiest} fmt={(v) => num(v, lang)} name={name} link={link} />
            <RankTable title={t.rankSlowest} note={rank.date ? t.rankFor(date(rank.date, lang)) : t.insufficient} rows={rank.slowest} fmt={(v) => `${num(v, lang, 1)} ${t.unitKmh}`} name={name} link={link} />
            <RankTable title={t.rankHeaviest} note={rank.date ? t.rankFor(date(rank.date, lang)) : t.insufficient} rows={rank.heaviest} fmt={(v) => pct(v, lang)} name={name} link={link} />
            <RankTable title={t.rankUnusual} note={rank.hourUtc ? time(rank.hourUtc, lang, true) : t.insufficient} rows={rank.unusual} fmt={(v) => pct(v, lang, true)} name={name} link={link} />
          </div>
        )}
      </section>

      {rank && (
        <section>
          <h2>{t.networkRecords}</h2>
          <dl className="records">
            <dt>{t.busiestHour}</dt>
            <dd>
              {rank.records.busiestHour ? (
                <>
                  {num(rank.records.busiestHour.vph, lang)} {t.unitVph}, <a href={link(rank.records.busiestHour.id)}>{name(rank.records.busiestHour.id)}</a>, {time(rank.records.busiestHour.h, lang, true)}
                </>
              ) : (
                "–"
              )}
            </dd>
            {rank.records.busiestDay && (
              <>
                <dt>{t.busiestDay}</dt>
                <dd>
                  {num(rank.records.busiestDay.vehicles, lang)}, <a href={link(rank.records.busiestDay.id)}>{name(rank.records.busiestDay.id)}</a>, {date(rank.records.busiestDay.date, lang)}
                </dd>
              </>
            )}
          </dl>
        </section>
      )}

      <section id="usporedba">
        <h2>{t.comparison}</h2>
        <p className="muted">{t.compareHint}</p>
        <div className="compare-pick">
          {compare.map((id, i) => (
            <span key={id} className="chip on" style={{ borderColor: COMPARE_COLORS[i] }}>
              <span className="swatch" style={{ background: COMPARE_COLORS[i] }} /> {name(id)}{" "}
              <button aria-label={`${t.remove} ${name(id)}`} onClick={() => setCompare(compare.filter((x) => x !== id))}>
                ✕
              </button>
            </span>
          ))}
          {compare.length < 3 && (
            <select aria-label={t.addSegment} value="" onChange={(e) => e.target.value && setCompare([...compare, e.target.value])}>
              <option value="">{t.addSegment}…</option>
              {roads.map((r) => (
                <optgroup key={r.road} label={`${r.road} ${titleCase(r.start)} – ${titleCase(r.end)}`}>
                  {r.stretches
                    .flatMap((st) => [st.down, st.up])
                    .filter((s) => s !== null && !compare.includes(s.id))
                    .map((s) => (
                      <option key={s!.id} value={s!.id}>
                        {titleCase(s!.properties.fromJunction)} → {titleCase(s!.properties.toJunction)}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          )}
        </div>
        {series.length > 0 && (
          <PlotFigure
            label={t.comparison}
            deps={[series.length, compare.join(), lang]}
            make={(width) =>
              Plot.plot({
                width,
                height: 240,
                marginLeft: 50,
                y: { label: t.unitVph, grid: true, zero: true, tickFormat: (v: number) => num(v, lang) },
                x: { type: "time", label: null, tickFormat: (d: Date) => d.toLocaleString(lang === "en" ? "en-GB" : "hr-HR", { timeZone: "Europe/Zagreb", day: "numeric", month: "numeric", hour: "2-digit" }) },
                color: { domain: compare.map(name), range: COMPARE_COLORS.slice(0, compare.length), legend: true },
                marks: [Plot.lineY(series, { x: "x", y: "vph", stroke: "name", strokeWidth: 2 }), Plot.tip(series, Plot.pointerX({ x: "x", y: "vph", stroke: "name" }))],
              })
            }
          />
        )}
      </section>

      <section>
        <h2>{t.season}</h2>
        <p className="muted">{t.seasonNote}</p>
        {season && season.roads.some((r) => r.days.length) ? (
          season.roads.map((r) => {
            const rows = r.days.flatMap((d) => [
              { x: new Date(`${d.date}T12:00:00Z`), v: d.toSea, dir: t.toSea },
              { x: new Date(`${d.date}T12:00:00Z`), v: d.fromSea, dir: t.fromSea },
            ]);
            return (
              <div key={r.road}>
                <h3>{r.road}</h3>
                <PlotFigure
                  label={`${t.season} ${r.road}`}
                  deps={[season, lang]}
                  make={(width) =>
                    Plot.plot({
                      width,
                      height: 160,
                      marginLeft: 56,
                      y: { label: null, grid: true, zero: true, tickFormat: (v: number) => num(v, lang) },
                      x: { type: "time", label: null },
                      color: { domain: [t.toSea, t.fromSea], range: ["#1b7f79", "#d8613c"], legend: true },
                      marks: [Plot.lineY(rows, { x: "x", y: "v", stroke: "dir", strokeWidth: 2 }), Plot.dot(rows, { x: "x", y: "v", fill: "dir", r: 2 })],
                    })
                  }
                />
              </div>
            );
          })
        ) : (
          <p className="muted">{t.insufficient}</p>
        )}
      </section>

      <section>
        <h2>{t.accuracy}</h2>
        <p className="muted">{t.accuracyNote}</p>
        {acc && acc.days.some((d) => d.mape !== null) ? (
          <PlotFigure
            label={t.accuracy}
            deps={[acc, lang]}
            make={(width) =>
              Plot.plot({
                width,
                height: 150,
                marginLeft: 50,
                y: { label: "%", grid: true, zero: true, tickFormat: (v: number) => `${Math.round(v * 100)}` },
                x: { type: "time", label: null },
                marks: [Plot.lineY(acc.days, { x: (d: { date: string }) => new Date(d.date), y: "mape", stroke: "#2a5f9e" }), Plot.dot(acc.days, { x: (d: { date: string }) => new Date(d.date), y: "mape", r: 2 })],
              })
            }
          />
        ) : (
          <p className="muted">{t.insufficient}</p>
        )}
      </section>
    </main>
  );
}

function RankTable({ title, note, rows, fmt, name, link }: { title: string; note: string; rows: { id: string; value: number }[]; fmt: (v: number) => string; name: (id: string) => string; link: (id: string) => string }) {
  if (rows.length === 0) return null;
  return (
    <div className="rank">
      <h3>{title}</h3>
      <p className="muted small">{note}</p>
      <ol>
        {rows.map((r) => (
          <li key={r.id}>
            <a href={link(r.id)}>{name(r.id)}</a> <span className="num">{fmt(r.value)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
