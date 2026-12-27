"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { addDays, localParts, type StateDayFile, type StateDaysFile, type StateNetworkFile } from "@puls/shared";
import { load } from "../lib/data";
import { date, num, pct, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import { ALL_STATE, alongRoad, roadEnds, searchState, siteLabel, stateRoadList } from "../lib/stateroads";
import { asDay, busiestRoads, changes, hoursCounted, siteDays, slowdowns, totalChange, type SiteRow } from "../lib/statestats";
import { writeUrl } from "../lib/url";
import { Board, Choice, Odometer } from "./Board";
import { Plot, PlotFigure } from "./Charts";
import { DayPicker } from "./DayPicker";
import { DayTraffic } from "./DayTraffic";
import { Bone, ChartBones, RowBones, SignBones } from "./Skeleton";
import { Shield } from "./StatePanel";
import { RankTable } from "./Stats";

const RANK_ROWS = 10;
const ROADS_SHORT = 8;
const MAX_COMPARED = 3;
const COLORS = ["var(--c1)", "var(--c2)", "var(--c3)"];

type Props = { road: string; picked: string | null; onDay: (d: string) => void; comparing: boolean; onComparing: (c: boolean) => void; picker: ReactNode; onRoad: (road: string) => void };

/** Statistics of the state roads: a day on all of them or along one, and counters side by side. */
export function StateStats({ road, picked, onDay, comparing, onComparing, picker, onRoad }: Props) {
  const { t, lang } = useLang();
  const router = useRouter();
  const [network, setNetwork] = useState<StateNetworkFile | null | undefined>(undefined);
  const [days, setDays] = useState<StateDaysFile | null | undefined>(undefined);
  const [today, setToday] = useState<StateDayFile | null | undefined>(undefined);
  const [day, setDay] = useState<StateDayFile | null | undefined>(undefined);
  const [before, setBefore] = useState<StateDayFile | null>(null);
  const [compare, setCompare] = useState<string[] | null>(null);
  const [query, setQuery] = useState("");
  const [measure, setMeasure] = useState<"vph" | "speed">("vph");
  const [allRoads, setAllRoads] = useState(false);

  useEffect(() => {
    void load.stateNetwork().then(setNetwork);
    void load.stateDays().then(setDays);
    void load.stateDay(localParts(new Date()).date).then(setToday);
    const c = new URLSearchParams(location.search).get("cb");
    if (c) setCompare(c.split(",").filter(Boolean).slice(0, MAX_COMPARED));
    else setCompare((x) => x ?? []);
  }, []);
  useEffect(() => {
    if (!compare) return;
    const u = new URL(location.href);
    compare.length ? u.searchParams.set("cb", compare.join(",")) : u.searchParams.delete("cb");
    writeUrl(u);
  }, [compare]);

  const loaded = days !== undefined && today !== undefined;
  const lastDay = loaded ? (today?.date ?? days?.dates.at(-1) ?? null) : null;
  const firstDay = days?.dates[0] ?? lastDay;
  const shown = picked && lastDay && firstDay ? (picked > lastDay ? lastDay : picked < firstDay ? firstDay : picked) : lastDay;
  useEffect(() => {
    if (!shown) return;
    let current = true;
    void load.stateDay(shown).then((d) => current && setDay(d));
    void load.stateDay(addDays(shown, -1)).then((d) => current && setBefore(d));
    return () => {
      current = false;
    };
  }, [shown]);

  const one = road === ALL_STATE ? null : road;
  const all = useMemo<SiteRow[]>(() => Object.entries(network?.sites ?? {}).map(([id, site]) => ({ id, site })), [network]);
  const sites = useMemo(() => (one ? alongRoad(all, one) : all), [all, one]);
  const byId = useMemo(() => new Map(all.map((s) => [s.id, s])), [all]);
  const name = (id: string) => ((s) => (s ? [s.site.road, siteLabel(s.site, t.stateCounter)].filter(Boolean).join(" ") : id))(byId.get(id));
  const link = (id: string) => `/?r=${byId.get(id)?.site.road ?? ALL_STATE}&b=${encodeURIComponent(id)}${lang === "en" ? "&lang=en" : ""}`;

  const rows = useMemo(() => (day ? siteDays(day, sites) : []), [day, sites]);
  const counted = useMemo(() => rows.flatMap((r) => (r.vehicles === null ? [] : [{ ...r, vehicles: r.vehicles }])), [rows]);
  const busiest = useMemo(() => [...counted].sort((a, b) => b.vehicles - a.vehicles).slice(0, RANK_ROWS).map((r) => ({ id: r.id, value: r.vehicles })), [counted]);
  const slow = useMemo(() => (day && days ? slowdowns(day, sites, days.free).slice(0, RANK_ROWS) : []), [day, days, sites]);
  const slowAt = new Map(slow.map((s) => [s.id, s]));
  const changed = useMemo(() => (day && before && before.date === addDays(day.date, -1) ? changes(day, before, sites).slice(0, RANK_ROWS) : []), [day, before, sites]);
  const byRoad = useMemo(() => busiestRoads(rows), [rows]);
  const change = useMemo(() => (day && before && before.date === addDays(day.date, -1) ? totalChange(day, before, sites) : null), [day, before, sites]);
  const ends = useMemo(() => (network && one ? roadEnds(stateRoadList(network).find((r) => r.road === one)) : null), [network, one]);
  const history = useMemo(() => {
    if (!days) return [];
    return days.dates.flatMap((d, i) => {
      const v = sites.flatMap((s) => days.sites[s.id]?.vehicles[i] ?? []);
      return v.length ? [{ date: d, value: v.reduce((a, b) => a + b, 0) / v.length }] : [];
    });
  }, [days, sites]);
  const weighed = useMemo(() => sites.map((s) => ({ id: s.id, properties: { lengthKm: 1 } })), [sites]);
  const chartDay = useMemo(() => (day ? asDay(day) : null), [day]);
  const loadDay = useCallback((d: string) => load.stateDay(d).then((x) => x && asDay(x)), []);

  const running = day && today && day.date === today.date;
  const n = day ? hoursCounted(day) : 0;
  const until = running && n ? time(new Date(Date.parse(day.hoursUtc[n - 1]!) + 3_600_000).toISOString(), lang) : null;
  const note = !shown ? "" : until ? t.rankSoFar(until) : t.rankFor(date(shown, lang));
  const top = busiest[0];
  const waiting = !!day && day.date !== shown;
  const ready = network && day && !(loaded && !shown);
  const missing = network === null || (loaded && !shown) || day === null;
  const chosen = compare ?? [];
  const title = comparing ? t.stateComparison : until ? t.busiestSoFar(until) : shown ? t.busiestStretch(date(shown, lang)) : t.viewTraffic;
  const found = network && query.trim() ? searchState({ network, sites: all }, query) : null;
  const offered = (found ? [...found.sites, ...found.roads.flatMap((r) => alongRoad(all, r))] : one ? sites : busiest.flatMap((b) => byId.get(b.id) ?? [])).filter((s) => !chosen.includes(s.id)).slice(0, found ? 20 : 60);
  const maxRoad = byRoad[0]?.value ?? 1;

  return (
    <main className="screen">
      <div className="col">
        <Board title={title} share={title}>
          {comparing ? (
            <>
              <p className="board-sub">{chosen.length < MAX_COMPARED ? t.stateCompareHint : t.stateCompareFull}</p>
              {chosen.length < MAX_COMPARED && (
                <input className="board-find" type="search" aria-label={t.stateSearch} placeholder={t.stateSearch} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" />
              )}
            </>
          ) : top ? (
            <>
              <Odometer text={num(top.value, lang)} />
              <p className="board-sub">
                <Link prefetch={false} href={link(top.id)}>
                  {name(top.id)}
                </Link>
              </p>
            </>
          ) : ready || missing ? (
            <p className="board-sub">{network === null ? t.loadFailed : one && ready ? t.rankNoRoad(one) : t.dayMissing}</p>
          ) : (
            <SignBones />
          )}
        </Board>
        {picker}
        <Choice label={t.statsView} name="state-view" options={[["promet", t.viewTraffic], ["usporedba", t.viewCompare]] as const} value={comparing ? "usporedba" : "promet"} onChange={(v) => onComparing(v === "usporedba")} />
        {!loaded && <Bone h="46px" />}
        {shown && firstDay && lastDay && <DayPicker value={shown} min={firstDay} max={lastDay} onChange={onDay} />}
      </div>

      <div className={waiting ? "stage waiting" : "stage"} aria-busy={waiting}>
        {!ready && !missing && (
          <>
            <ChartBones />
            <RowBones n={6} />
          </>
        )}
        {missing && <p className="muted">{network === null ? t.loadFailed : t.dayMissing}</p>}

        {ready && !comparing && (
          <>
            {one && (
              <h2 className="stage-road">
                <Shield road={one} /> {ends}
              </h2>
            )}
            {counted.length > 0 && chartDay && <DayTraffic day={chartDay} segments={weighed} firstDay={firstDay} loadDay={loadDay} lead={change === null ? null : { value: pct(change, lang, true), label: running ? t.stateChangeSoFar : t.stateChangeDay }} />}

            {one && counted.length > 2 && (
              <section>
                <h3>{t.stateProfile(one)}</h3>
                <p className="muted small">{t.stateProfileNote}</p>
                <PlotFigure
                  label={t.stateProfile(one)}
                  deps={[day, one, lang]}
                  start={counted.findIndex((r) => r.id === top?.id)}
                  points={counted.map((r) => ({ x: r.id, text: `${siteLabel(r.site, t.stateCounter)}, ${t.stateVehicles(num(r.vehicles, lang))}${r.speed === null ? "" : `, ${num(r.speed, lang)} km/h`}` }))}
                  onPick={(i) => router.push(link(counted[i]!.id), { scroll: false })}
                  make={(width) =>
                    Plot.plot({
                      width,
                      height: 190,
                      marginLeft: 52,
                      marginBottom: 8,
                      x: { type: "band", axis: null, domain: counted.map((r) => r.id), padding: 0.15 },
                      y: { label: null, grid: true, zero: true, ticks: 4, tickFormat: (v: number) => num(v, lang) },
                      marks: [Plot.barY(counted, { x: "id", y: "vehicles", fill: (r: { id: string }) => (r.id === top?.id ? "#1f5fa8" : "var(--state-soft)") })],
                    })
                  }
                />
                <p className="profile-ends small" aria-hidden>
                  <span>{counted[0]!.site.near}</span>
                  <span>{counted.at(-1)!.site.near}</span>
                </p>
              </section>
            )}

            {!one && byRoad.length > 0 && (
              <section>
                <h3>{t.stateRoadRank}</h3>
                <p className="muted small">{t.stateRoadRankNote}</p>
                <ul className="bars road-bars">
                  {(allRoads ? byRoad : byRoad.slice(0, ROADS_SHORT)).map((r) => (
                    <li key={r.road}>
                      <button
                        onClick={() => {
                          onRoad(r.road);
                          scrollTo({ top: 0, behavior: "smooth" });
                        }}
                      >
                        <span className="bar-head">
                          <span>
                            <Shield road={r.road} /> {siteLabel(r.site, t.stateCounter)}
                          </span>
                          <span className="num">{num(r.value, lang)}</span>
                        </span>
                        <span className="bar">
                          <span style={{ width: `${(r.value / maxRoad) * 100}%` }} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {byRoad.length > ROADS_SHORT && (
                  <button className="btn" onClick={() => setAllRoads(!allRoads)}>
                    {allRoads ? t.revenueLess : t.revenueAll(byRoad.length)}
                  </button>
                )}
              </section>
            )}

            <section>
              <h3>{t.rankings}</h3>
              <div className="rank-grid">
                {one && <RankTable title={t.stateBusiestCounters} note={note} rows={busiest} fmt={(v) => num(v, lang)} name={name} link={link} />}
                <RankTable title={t.stateSlowdowns} note={t.stateSlowdownsNote} rows={slow.map((s) => ({ id: s.id, value: s.speed }))} fmt={(v) => `${num(v, lang)} km/h`} detail={(id) => ((s) => s && t.stateSlowAt(pct(s.ratio, lang), time(s.h, lang)))(slowAt.get(id))} name={name} link={link} />
                <RankTable title={t.stateChanges} note={shown ? t.stateChangesNote(date(addDays(shown, -1), lang)) : ""} rows={changed} fmt={(v) => pct(v, lang, true)} name={name} link={link} />
              </div>
            </section>

            <section>
              <h3>{t.stateByDay}</h3>
              {history.length < 2 ? (
                <p className="muted">{t.stateByDayPending}</p>
              ) : (
                <>
                  <p className="muted small">{t.stateByDayNote}</p>
                  <PlotFigure
                    label={t.stateByDay}
                    deps={[history, shown, lang]}
                    points={history.map((d) => ({ x: d.date, text: `${date(d.date, lang, true)}, ${t.stateVehicles(num(d.value, lang))}` }))}
                    onPick={(i) => onDay(history[i]!.date)}
                    make={(width) =>
                      Plot.plot({
                        width,
                        height: 170,
                        marginLeft: 52,
                        x: { type: "band", label: null, domain: history.map((d) => d.date), ticks: history.filter((_, i) => i % Math.ceil(history.length / 7) === 0).map((d) => d.date), tickFormat: (d: string) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}.` },
                        y: { label: null, grid: true, zero: true, ticks: 4, tickFormat: (v: number) => num(v, lang) },
                        marks: [Plot.barY(history, { x: "date", y: "value", fill: (d: { date: string }) => (d.date === shown ? "var(--bar)" : "var(--bar-soft)") })],
                      })
                    }
                  />
                </>
              )}
            </section>
          </>
        )}

        {ready && comparing && (
          <>
            {chosen.length > 0 && (
              <div className="compare-pick">
                {chosen.map((id, i) => (
                  <span key={id} className="chip on" style={{ borderColor: COLORS[i] }}>
                    <span className="swatch" style={{ background: COLORS[i] }} /> {name(id)}{" "}
                    <button aria-label={`${t.remove} ${name(id)}`} onClick={() => setCompare(chosen.filter((x) => x !== id))}>
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}
            {chosen.length > 0 && (
              <section>
                <Choice label={t.measure} name="compare-measure" options={[["vph", t.short_vph], ["speed", t.short_speed]] as const} value={measure} onChange={setMeasure} />
                <PlotFigure
                  label={t.comparison}
                  deps={[day, chosen.join(), measure, network, lang]}
                  points={day.hoursUtc.slice(0, n).map((h, k) => ({ x: new Date(h), text: [time(h, lang), ...chosen.map((id) => `${name(id)}: ${num(day.sites[id]?.[measure][k], lang)} ${measure === "vph" ? t.unitVph : t.unitKmh}`)].join("\n") }))}
                  make={(width) =>
                    Plot.plot({
                      width,
                      height: 240,
                      marginLeft: 50,
                      y: { label: measure === "vph" ? t.unitVph : t.unitKmh, grid: true, zero: true, tickFormat: (v: number) => num(v, lang) },
                      x: { type: "time", label: null, tickFormat: (d: Date) => d.toLocaleString(lang === "en" ? "en-GB" : "hr-HR", { timeZone: "Europe/Zagreb", hour: "2-digit", minute: "2-digit" }) },
                      marks: chosen.map((id, i) => Plot.lineY(day.hoursUtc.map((h, k) => ({ x: new Date(h), y: day.sites[id]?.[measure][k] ?? null })), { x: "x", y: "y", stroke: COLORS[i]!, strokeWidth: 2.5 })),
                    })
                  }
                />
              </section>
            )}
            {chosen.length < MAX_COMPARED && (
              <section>
                <h3>{found ? t.stateFound : one ? t.stateOn(one) : t.stateBusiestCounters}</h3>
                {offered.length === 0 && <p className="muted">{t.stateNotFound}</p>}
                <ul className="pick">
                  {offered.map((s) => (
                    <li key={s.id}>
                      <button
                        className="pick-road"
                        onClick={() => {
                          setCompare([...chosen, s.id]);
                          setQuery("");
                          scrollTo({ top: 0 });
                        }}
                      >
                        <Shield road={s.site.road} /> {siteLabel(s.site, t.stateCounter)}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
