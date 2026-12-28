"use client";

import { Bone, ChartBones, RowBones, SignBones } from "./Skeleton";
import { writeUrl } from "../lib/url";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DayFile, ForecastAccuracyFile, RankingsFile, RevenueDayFile, RevenueFile, SeasonFile } from "@puls/shared";
import { localParts } from "@puls/shared";
import { load, type Segment } from "../lib/data";
import { date, euros, num, pct, time } from "../lib/format";
import { Week } from "./Week";
import { useLang } from "../lib/i18n";
import { isState } from "../lib/stateroads";
import { ROADS_2025, YEARS } from "../lib/official";
import { Board, Choice, Odometer } from "./Board";
import { Plot, PlotFigure } from "./Charts";
import { buildRoads } from "../lib/roads";
import { segmentName, titleCase } from "./Panel";
import { RoadPicker } from "./RoadPicker";
import { StateStats } from "./StateStats";
import { SegmentPicker } from "./SegmentPicker";
import { DayPicker } from "./DayPicker";
import { DayTraffic } from "./DayTraffic";
import { RevenueYears } from "./RevenueYears";
import { Revenue } from "./Revenue";

const TABS = ["zarada", "godine", "promet", "usporedba"] as const;
type Tab = (typeof TABS)[number];
/** Hours a segment needs to count as measured for the day. */
const FULL_DAY_HOURS = 20;
const RANK_ROWS = 10;
/** Rows shown before the list is opened. */
const RANK_SHORT = 5;
const COMPARE_COLORS = ["var(--c1)", "var(--c2)", "var(--c3)"];

/** A time axis with a few whole days, written the Croatian way in both languages. */
const dayAxis = (dates: string[]) => ({
  type: "time" as const,
  label: null,
  ticks: dates.filter((_, i) => i % Math.ceil(dates.length / 7) === 0).map((d) => new Date(`${d}T12:00:00Z`)),
  tickFormat: (d: Date) => `${d.getUTCDate()}.${d.getUTCMonth() + 1}.`,
});

/** Hours of the day up to the last one with any count. */
const hoursSoFar = (day: DayFile | null | undefined) => (day ? day.hoursUtc.reduce((n, _, i) => (Object.values(day.vph).some((v) => v[i] != null) ? i + 1 : n), 0) : 0);

export function Stats() {
  const { t, lang } = useLang();
  const [network, setNetwork] = useState<Segment[]>([]);
  const [rank, setRank] = useState<RankingsFile | null | undefined>(undefined);
  const [revenue, setRevenue] = useState<RevenueFile | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>("zarada");
  const [road, setRoad] = useState<string | null>(null);
  const [day, setDay] = useState<DayFile | null | undefined>(undefined);
  const [season, setSeason] = useState<SeasonFile | null>(null);
  const [acc, setAcc] = useState<ForecastAccuracyFile | null>(null);
  const [compare, setCompare] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  /** The list to choose from; folds away after a pick so the chart is in view. */
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [dayRevenue, setDayRevenue] = useState<RevenueDayFile | null | undefined>(undefined);

  useEffect(() => {
    load.network().then((n) => setNetwork(n?.features.filter((f) => !f.properties.composite) ?? []));
    load.rankings().then(setRank);
    load.revenue().then(setRevenue);
    load.season().then(setSeason);
    load.accuracy().then(setAcc);
    const q = new URLSearchParams(location.search);
    const c = q.get("c");
    const hash = TABS.find((x) => x === location.hash.slice(1));
    // Coming back by the tab bar names nothing: everything stays as it was.
    if (!hash && !["c", "r", "d"].some((k) => q.has(k))) return;
    setTab(hash ?? "zarada");
    setRoad(q.get("r"));
    setPicked(/^\d{4}-\d\d-\d\d$/.test(q.get("d") ?? "") ? q.get("d") : null);
    if (c) setCompare(c.split(",").filter(Boolean).slice(0, 3));
  }, []);

  useEffect(() => {
    const u = new URL(location.href);
    compare.length ? u.searchParams.set("c", compare.join(",")) : u.searchParams.delete("c");
    writeUrl(u);
  }, [compare]);

  useEffect(() => {
    const u = new URL(location.href);
    road ? u.searchParams.set("r", road) : u.searchParams.delete("r");
    picked ? u.searchParams.set("d", picked) : u.searchParams.delete("d");
    // State roads earn nothing: there the page opens on traffic.
    const at = isState(road) && tab !== "usporedba" ? "promet" : tab;
    if (at !== "zarada" || u.hash) u.hash = at;
    writeUrl(u);
  }, [road, tab, picked]);

  // Opens on the newest day with data: today, or yesterday until the first hour after midnight is in.
  const firstDay = rank?.firstDataUtc ? localParts(rank.firstDataUtc).date : null;
  const lastDay = rank?.hourUtc ? localParts(rank.hourUtc).date : (rank?.date ?? null);
  const shown = picked && lastDay && picked <= lastDay ? (firstDay && picked < firstDay ? firstDay : picked) : lastDay;
  useEffect(() => {
    if (!shown) return;
    let current = true;
    // The day before stays in view until the new one is here, so the page does not jump.
    void load.day(shown).then((d) => current && setDay(d));
    void load.revenueDay(shown).then((r) => current && setDayRevenue(r));
    return () => {
      current = false;
    };
  }, [shown]);

  const state = isState(road);
  // Only on leaving the state roads: on opening, the road in the link is not read yet.
  const wasState = useRef(false);
  useEffect(() => {
    const left = wasState.current && !state;
    wasState.current = state;
    if (!left) return;
    const u = new URL(location.href);
    u.searchParams.delete("cb");
    writeUrl(u);
  }, [state]);

  const byId = useMemo(() => new Map(network.map((s) => [s.id, s])), [network]);
  const name = (id: string) => (byId.get(id) ? segmentName(byId.get(id)!) : id);
  const link = (id: string) => `/?s=${encodeURIComponent(id)}${lang === "en" ? "&lang=en" : ""}`;

  const roads = useMemo(() => buildRoads(network), [network]);
  const roadSegments = useMemo(() => (road ? network.filter((s) => s.properties.road === road) : network), [network, road]);
  const series = compare.flatMap((id, i) =>
    (day?.hoursUtc ?? []).map((h, k) => ({ x: new Date(h), vph: day!.vph[id]?.[k] ?? null, name: name(id), color: COMPARE_COLORS[i]! })),
  );

  /** Rankings cover the network; for one motorway they are worked out from the same day. */
  const ranks = useMemo(() => {
    const none = { busiest: [], slowest: [], heaviest: [], unusual: [] } as Pick<RankingsFile, "busiest" | "slowest" | "heaviest" | "unusual">;
    if (!rank) return none;
    // Only the last day knows what is unusual right now.
    const unusual = !road && shown === lastDay ? rank.unusual : [];
    if (!road && shown === rank.date) return { ...rank, unusual };
    const mine = network.filter((s) => !road || s.properties.road === road);
    const full = (row: (number | null)[] | undefined) => (row ?? []).flatMap((v) => v ?? []);
    const rows = mine.map((s) => ({ id: s.id, vph: full(day?.vph[s.id]), speed: full(day?.speed[s.id]) }));
    // While the day is running, only the hours so far can be expected.
    const enough = Math.max(1, FULL_DAY_HOURS - ((day?.hoursUtc.length ?? 24) - hoursSoFar(day)));
    return {
      ...none,
      unusual,
      busiest: rows.filter((r) => r.vph.length >= enough).map((r) => ({ id: r.id, value: r.vph.reduce((a, b) => a + b, 0) })).sort((a, b) => b.value - a.value).slice(0, RANK_ROWS),
      heaviest: mine.flatMap((s) => (day?.heavy?.[s.id] !== undefined ? [{ id: s.id, value: day.heavy[s.id]! }] : [])).sort((a, b) => b.value - a.value).slice(0, RANK_ROWS),
      slowest: rows.filter((r) => r.speed.length >= enough).map((r) => ({ id: r.id, value: r.speed.reduce((a, b) => a + b, 0) / r.speed.length })).sort((a, b) => a.value - b.value).slice(0, RANK_ROWS),
    };
  }, [rank, road, network, day, shown, lastDay]);

  const money = useMemo<RevenueFile | null | undefined>(() => {
    if (!revenue || !shown || shown === revenue.date) return revenue;
    return dayRevenue && { ...revenue, ...dayRevenue, days: dayRevenue.soFar ? [...revenue.days, dayRevenue.soFar] : revenue.days, today: null };
  }, [revenue, dayRevenue, shown]);
  const paid = money?.days.find((d) => d.date === money.date);
  const paidRoad = road === "A2" ? (money?.a2?.eur ? money.a2 : null) : money?.roads.find((r) => r.road === road && r.eur > 0);
  const official = road ? ROADS_2025.find((r) => r.roads.includes(road)) : null;
  const lastYear = YEARS[0]!;
  const top = ranks.busiest[0];
  /** End of the last counted hour while the shown day is still running. */
  const until = shown && shown === lastDay && shown !== rank?.date && rank?.hourUtc ? time(new Date(Date.parse(rank.hourUtc) + 3_600_000).toISOString(), lang) : null;
  const title = { zarada: t.revenueOf, godine: t.yearsCollected(lastYear.year), promet: until ? t.busiestSoFar(until) : shown ? t.busiestStretch(date(shown, lang)) : t.viewTraffic, usporedba: t.comparison }[tab];
  const dayNote = !shown ? t.insufficient : until ? t.rankSoFar(until) : t.rankFor(date(shown, lang));
  const paidSoFar = until && money?.date === shown ? until : null;
  const waiting = tab === "zarada" ? !!money && money.date !== shown : tab !== "godine" && !!day && day.date !== shown;
  const toTop = () => scrollTo({ top: 0, behavior: "smooth" });
  const mln = (v: number) => `${num(v / 1_000_000, lang, 1)} ${t.yearsMln}`;

  if (state)
    return (
      <StateStats
        road={road!}
        picked={picked}
        onRoad={setRoad}
        onDay={setPicked}
        comparing={tab === "usporedba"}
        onComparing={(c) => setTab(c ? "usporedba" : "promet")}
        picker={<RoadPicker roads={roads} road={road} onRoad={setRoad} />}
      />
    );

  return (
    <main className="screen">
      <div className="col">
        <Board title={title} share={title}>
          {tab === "zarada" &&
            (road && !paidRoad ? (
              money === undefined ? <SignBones /> : <p className="board-sub">{t.revenueNone(road)}</p>
            ) : paid ? (
              <>
                <Odometer text={euros(road ? paidRoad!.eur : paid.eur, lang)} />
                <p className="board-sub">
                  {road && <span className="shield">{road}</span>} {paidSoFar ? t.revenueSoFar(paidSoFar) : t.revenueDay(date(road === "A2" ? money!.a2!.date : money!.date, lang))}
                </p>
                {road === "A2" && <p className="board-sub">{t.revenueA2}</p>}
              </>
            ) : (
              money === undefined && revenue !== null ? <SignBones /> : <p className="board-sub">{revenue === null ? t.loadFailed : t.dayMissing}</p>
            ))}
          {tab === "godine" &&
            (road && !official ? (
              <p className="board-sub">{t.yearsNoRoad(road)}</p>
            ) : (
              <>
                <Odometer text={mln(official?.eur ?? lastYear.eur)} />
                <p className="board-sub">
                  {official ? (
                    <>
                      {official.roads.map((r) => (
                        <span key={r} className="shield">
                          {r}
                        </span>
                      ))}{" "}
                      {t.yearsRoadPart(official.from, official.to)}
                    </>
                  ) : (
                    t.yearsPerDay(lastYear.year, euros(lastYear.eur / 365, lang))
                  )}
                </p>
              </>
            ))}
          {tab === "promet" &&
            (top ? (
              <>
                <Odometer text={num(top.value, lang)} />
                <p className="board-sub">
                  <Link prefetch={false} href={link(top.id)}>{name(top.id)}</Link>
                </p>
              </>
            ) : (
              rank === undefined ? <SignBones /> : <p className="board-sub">{rank === null ? t.loadFailed : road ? t.rankNoRoad(road) : t.rankingsPending}</p>
            ))}
          {tab === "usporedba" && (
            <>
              <p className="board-sub">{compare.length < 3 ? t.compareHint : t.compareFull}</p>
              {compare.length < 3 && (
                <input
                  className="board-find"
                  type="search"
                  aria-label={t.addSegment}
                  placeholder={t.compareSearch}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onFocus={() => setAdding(true)}
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="search"
                />
              )}
            </>
          )}
        </Board>
        <RoadPicker
          roads={roads}
          road={road}
          onRoad={(r) => {
            setRoad(r);
            setQuery("");
            setAdding(true);
          }}
        />
        <Choice label={t.statsView} name="view" options={[["zarada", t.viewRevenue], ["godine", t.viewYears], ["promet", t.viewTraffic], ["usporedba", t.viewCompare]] as const} value={tab} onChange={setTab} />
        {tab !== "godine" && rank === undefined && <Bone h="46px" />}
        {tab !== "godine" && shown && firstDay && lastDay && <DayPicker value={shown} min={firstDay} max={lastDay} onChange={setPicked} />}
      </div>

      <div className={waiting ? "stage waiting" : "stage"} aria-busy={waiting}>
        {tab === "zarada" && revenue !== null && (money === undefined || network.length === 0) && (
          <>
            <ChartBones />
            <RowBones n={6} />
          </>
        )}
        {tab === "zarada" && money && network.length > 0 && (!road || (paidRoad && road !== "A2")) && <Revenue file={money} network={network} road={road} onDay={setPicked} onRoad={(r) => (setRoad(r), toTop())} />}
        {tab === "godine" && <RevenueYears road={road} />}
        {tab === "promet" && (rank === undefined || (day === undefined && shown) || network.length === 0) && (
          <>
            <ChartBones />
            <RowBones n={6} />
          </>
        )}
        {tab === "promet" && rank !== undefined && (day !== undefined || !shown) && network.length > 0 && (
          <>
      {day === null && <p className="muted">{t.dayMissing}</p>}
      {day && network.length > 0 && <DayTraffic firstDay={firstDay} day={day} segments={road ? network.filter((s) => s.properties.road === road) : network} />}
      <section>
        <h3>{t.rankings}</h3>
        {rank === null && <p className="muted">{t.loadFailed}</p>}
        {rank && ranks.busiest.length + ranks.slowest.length + ranks.heaviest.length + ranks.unusual.length === 0 && <p className="muted">{road ? t.rankNoRoad(road) : t.rankingsPending}</p>}
        {rank && (
          <div className="rank-grid">
            <RankTable title={t.rankBusiest} note={dayNote} rows={ranks.busiest} fmt={(v) => num(v, lang)} name={name} link={link} />
            <RankTable title={t.rankSlowest} note={dayNote} rows={ranks.slowest} fmt={(v) => `${num(v, lang, 1)} ${t.unitKmh}`} name={name} link={link} />
            <RankTable title={t.rankHeaviest} note={dayNote} rows={ranks.heaviest} fmt={(v) => pct(v, lang)} name={name} link={link} />
            <RankTable title={t.rankUnusual} note={rank.hourUtc ? time(rank.hourUtc, lang, true) : t.insufficient} rows={ranks.unusual} fmt={(v) => pct(v, lang, true)} name={name} link={link} />
          </div>
        )}
      </section>

      {rank?.date && firstDay && <Week last={shown && shown < rank.date ? shown : rank.date} first={firstDay} segments={roadSegments} road={road} name={name} link={link} />}

      {rank && !road && (
        <section>
          <h3>{t.networkRecords}</h3>
          <dl className="records">
            <dt>{t.busiestHour}</dt>
            <dd>
              {rank.records.busiestHour ? (
                <>
                  {num(rank.records.busiestHour.vph, lang)} {t.unitVph}, <Link prefetch={false} href={link(rank.records.busiestHour.id)}>{name(rank.records.busiestHour.id)}</Link>, {time(rank.records.busiestHour.h, lang, true)}
                </>
              ) : (
                "–"
              )}
            </dd>
            {rank.records.busiestDay && (
              <>
                <dt>{t.busiestDay}</dt>
                <dd>
                  {num(rank.records.busiestDay.vehicles, lang)}, <Link prefetch={false} href={link(rank.records.busiestDay.id)}>{name(rank.records.busiestDay.id)}</Link>, {date(rank.records.busiestDay.date, lang)}
                </dd>
              </>
            )}
          </dl>
        </section>
      )}

      <section>
        <h3>{t.season}</h3>
        <p className="muted">{t.seasonNote}</p>
        {season && season.roads.some((r) => r.days.length) ? (
          season.roads.filter((r) => !road || r.road === road || !season.roads.some((x) => x.road === road)).map((r) => {
            const rows = r.days.flatMap((d) => [
              { x: new Date(`${d.date}T12:00:00Z`), v: d.toSea, dir: t.toSea },
              { x: new Date(`${d.date}T12:00:00Z`), v: d.fromSea, dir: t.fromSea },
            ]);
            return (
              <div key={r.road}>
                <h4>{r.road}</h4>
                <PlotFigure
                  label={`${t.season} ${r.road}`}
                  deps={[season, lang]}
                  points={r.days.map((d) => ({ x: new Date(`${d.date}T12:00:00Z`), text: `${date(d.date, lang, true)}\n${t.toSea} ${num(d.toSea, lang)}, ${t.fromSea} ${num(d.fromSea, lang)}` }))}
                  make={(width) =>
                    Plot.plot({
                      width,
                      height: 160,
                      marginLeft: 56,
                      y: { label: null, grid: true, zero: true, tickFormat: (v: number) => num(v, lang) },
                      x: dayAxis(r.days.map((d) => d.date)),
                      color: { domain: [t.toSea, t.fromSea], range: ["var(--c3)", "var(--c2)"], legend: true },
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

      {acc && acc.days.some((d) => d.mape !== null) && (
        <section>
          <h3>{t.accuracy}</h3>
          <p className="muted">{t.accuracyNote}</p>
          <PlotFigure
            label={t.accuracy}
            deps={[acc, lang]}
            points={acc.days.map((d) => ({ x: new Date(`${d.date}T12:00:00Z`), text: `${date(d.date, lang, true)}, ${pct(d.mape, lang)}` }))}
            make={(width) =>
              Plot.plot({
                width,
                height: 150,
                marginLeft: 50,
                y: { label: "%", grid: true, zero: true, tickFormat: (v: number) => `${Math.round(v * 100)}` },
                x: dayAxis(acc.days.map((d) => d.date)),
                marks: [
                  Plot.lineY(acc.days, { x: (d: { date: string }) => new Date(`${d.date}T12:00:00Z`), y: "mape", stroke: "var(--c1)" }),
                  Plot.dot(acc.days, { x: (d: { date: string }) => new Date(`${d.date}T12:00:00Z`), y: "mape", r: 2 }),
                ],
              })
            }
          />
        </section>
      )}
          </>
        )}
        {tab === "usporedba" && (
          <>
        <div className="compare-pick">
          {compare.map((id, i) => (
            <span key={id} className="chip on" style={{ borderColor: COMPARE_COLORS[i] }}>
              <span className="swatch" style={{ background: COMPARE_COLORS[i] }} /> {name(id)}{" "}
              <button aria-label={`${t.remove} ${name(id)}`} onClick={() => setCompare(compare.filter((x) => x !== id))}>
                ✕
              </button>
            </span>
          ))}
          {compare.length > 0 && compare.length < 3 && !adding && (
            <button className="chip add" onClick={() => setAdding(true)}>
              + {t.addSegment}
            </button>
          )}
        </div>
        {compare.length < 3 && (adding || compare.length === 0) && (
          <SegmentPicker
            roads={roads}
            road={road}
            query={query}
            chosen={compare}
            onRoad={setRoad}
            onPick={(id) => {
              setCompare([...compare, id]);
              setQuery("");
              setAdding(false);
              window.scrollTo({ top: 0 });
            }}
          />
        )}
      <section id="usporedba">
        {compare.length > 0 && day !== undefined && !series.some((s) => s.vph !== null) && <p className="muted">{t.dayMissing}</p>}
        {series.some((s) => s.vph !== null) && (
          <PlotFigure
            label={t.comparison}
            deps={[day, compare.join(), network.length, lang]}
            points={day!.hoursUtc.slice(0, hoursSoFar(day)).map((h, k) => ({ x: new Date(h), text: [time(h, lang), ...compare.map((id) => `${name(id)}: ${num(day!.vph[id]?.[k], lang)} ${t.unitVph}`)].join("\n") }))}
            make={(width) =>
              Plot.plot({
                width,
                height: 240,
                marginLeft: 50,
                y: { label: t.unitVph, grid: true, zero: true, tickFormat: (v: number) => num(v, lang) },
                x: { type: "time", label: null, tickFormat: (d: Date) => d.toLocaleString(lang === "en" ? "en-GB" : "hr-HR", { timeZone: "Europe/Zagreb", hour: "2-digit", minute: "2-digit" }) },
                color: { domain: compare.map(name), range: COMPARE_COLORS.slice(0, compare.length) },
                marks: [Plot.lineY(series, { x: "x", y: "vph", stroke: "name", strokeWidth: 2 })],
              })
            }
          />
        )}
      </section>

          </>
        )}
      </div>
    </main>
  );
}

export function RankTable({ title, note, rows, fmt, detail, name, link }: { title: string; note: string; rows: { id: string; value: number }[]; fmt: (v: number) => string; /** A second line under the name. */ detail?: (id: string) => string | undefined; name: (id: string) => string; link: (id: string) => string }) {
  const { t } = useLang();
  const [all, setAll] = useState(false);
  if (rows.length === 0) return null;
  return (
    <div className="rank">
      <h4>{title}</h4>
      <p className="muted small">{note}</p>
      <ol>
        {(all ? rows : rows.slice(0, RANK_SHORT)).map((r) => (
          <li key={r.id}>
            <span>
              <Link prefetch={false} href={link(r.id)}>{name(r.id)}</Link>
              {detail && <span className="muted small row-note">{detail(r.id)}</span>}
            </span>{" "}
            <span className="num">{fmt(r.value)}</span>
          </li>
        ))}
      </ol>
      {rows.length > RANK_SHORT && (
        <button className="btn" onClick={() => setAll(!all)}>
          {all ? t.revenueLess : t.revenueAll(rows.length)}
        </button>
      )}
    </div>
  );
}
