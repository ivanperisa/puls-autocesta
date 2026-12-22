"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, localParts, type DayFile, type NowFile, type PublicEvent, type RestAreasFile } from "@puls/shared";
import { load, type Segment } from "../lib/data";
import { date, minutes, num, pct, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import { loadLive, type Live } from "../lib/live";
import { icy, loadSigns, loadWeather, weatherFor, type Signs, type SignSpot, type Weather } from "../lib/conditions";
import { buildRoads, opposite, searchStretches, type Stretch } from "../lib/roads";
import { colorFor, METRICS, NO_DATA, SCALES, valueOf, type Metric } from "../lib/scale";
import { useSheet } from "../lib/useSheet";
import { LangButton } from "./Header";
import { Icon } from "./Icons";
import { MapView, type SegmentStyle, type View } from "./MapView";
import { facilityList, Panel, segmentName, stationName, titleCase } from "./Panel";
import { RoadPicker, RoadStrip } from "./RoadPicker";

const DEFAULT_VIEW: View = { lon: 16.0, lat: 44.6, zoom: 6.4 };
/** The live feed normally trails by a few minutes. */
const LIVE_LATE_MS = 30 * 60_000;
const LIST_ROWS = 6;
const NO_SPOTS: SignSpot[] = [];
const EVENT_TYPES = ["accident", "closure", "roadworks", "weather", "other"] as const;

type Slider = { date: string; index: number; playing: boolean } | null;

function readUrl() {
  const q = new URLSearchParams(location.search);
  const v = q.get("v")?.split(",").map(Number);
  return {
    selected: q.get("s"),
    road: q.get("r"),
    metric: (METRICS as string[]).includes(q.get("m") ?? "") ? (q.get("m") as Metric) : "speed",
    view: v && v.length === 3 && v.every((x) => Number.isFinite(x)) ? { lon: v[0]!, lat: v[1]!, zoom: v[2]!, explicit: true } : DEFAULT_VIEW,
  };
}

export function Home() {
  const { t, lang } = useLang();
  const [network, setNetwork] = useState<Segment[] | null | undefined>(undefined);
  const [now, setNow] = useState<NowFile | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [rest, setRest] = useState<RestAreasFile | null>(null);
  const [metric, setMetric] = useState<Metric>("speed");
  const [road, setRoad] = useState<string | null>(null);
  const [signs, setSigns] = useState<Signs | null>(null);
  const [weather, setWeather] = useState<Weather[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [show, setShow] = useState({ events: true, signs: true, chargers: false, meteo: false, rest: false, labels: true });
  const [types, setTypes] = useState<Set<string>>(new Set(["accident", "closure", "roadworks"]));
  const [slider, setSlider] = useState<Slider>(null);
  const [day, setDay] = useState<DayFile | null>(null);
  const [query, setQuery] = useState("");
  const [allEvents, setAllEvents] = useState(false);
  const side = useRef<HTMLElement>(null);
  const sheet = useSheet(side, selected);
  const select = useCallback(
    (id: string | null) => {
      setSelected(id);
      sheet.setSnap(id || road ? "half" : "peek");
    },
    [sheet.setSnap, road],
  );

  useEffect(() => {
    const u = readUrl();
    setMetric(u.metric);
    setSelected(u.selected);
    setRoad(u.road);
    if (u.road) sheet.setSnap("half");
    setView(u.view);
    load.network().then((n) => setNetwork(n ? n.features.filter((f) => !f.properties.composite) : null));
    load.restAreas().then(setRest);
  }, [sheet.setSnap]);

  // Hourly statistics and the live feed refresh every 5 minutes.
  useEffect(() => {
    if (!network) return;
    const tick = () => {
      load.now(true).then(setNow);
      loadLive(network).then(setLive);
      loadSigns().then(setSigns);
      load.meteo().then((m) => loadWeather(m?.stations ?? [])).then(setWeather);
    };
    tick();
    const id = setInterval(tick, 5 * 60_000);
    return () => clearInterval(id);
  }, [network]);

  // URL keeps segment, metric and map position, so links can be shared.
  useEffect(() => {
    if (!view) return;
    const u = new URL(location.href);
    if (!view.explicit) return;
    selected ? u.searchParams.set("s", selected) : u.searchParams.delete("s");
    road ? u.searchParams.set("r", road) : u.searchParams.delete("r");
    metric !== "speed" ? u.searchParams.set("m", metric) : u.searchParams.delete("m");
    u.searchParams.set("v", `${view.lon},${view.lat},${view.zoom}`);
    history.replaceState(null, "", u);
  }, [selected, road, metric, view]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") select(null);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [select]);

  // Time slider: load the chosen day and animate.
  useEffect(() => {
    if (!slider) return setDay(null);
    load.day(slider.date).then(setDay);
  }, [slider?.date]);
  // A day in progress has no hours after now.
  const lastIndex = useMemo(() => {
    if (!day) return 0;
    let last = 0;
    for (const row of Object.values(day.vph)) for (let i = row.length - 1; i > last; i--) if (row[i] !== null) last = i;
    return last;
  }, [day]);
  useEffect(() => {
    if (!slider?.playing || !day) return;
    const id = setInterval(() => setSlider((s) => (s ? { ...s, index: (s.index + 1) % (lastIndex + 1) } : s)), 900);
    return () => clearInterval(id);
  }, [slider?.playing, day, lastIndex]);

  const events = useMemo(() => (now?.events ?? []).filter((e) => types.has(e.type)), [now, types]);
  const sliderHour = slider && day ? day.hoursUtc[Math.min(slider.index, day.hoursUtc.length - 1)] ?? null : null;
  const effMetric: Metric = slider && (metric === "dev" || metric === "delay") ? "vph" : metric;

  const values = useMemo(() => {
    const m = new Map<string, number | null>();
    for (const s of network ?? []) {
      let v: number | null;
      if (slider && day) {
        const arr = effMetric === "speed" ? day.speed[s.id] : day.vph[s.id];
        v = arr?.[slider.index] ?? null;
      } else {
        const base = now?.segments[s.id];
        const lv = live?.segments.get(s.id);
        const merged = base ? { ...base, ...(lv && effMetric !== "dev" ? { vph: lv.vph ?? base.vph, speed: lv.speed ?? base.speed } : {}) } : undefined;
        v = valueOf(effMetric, merged);
      }
      m.set(s.id, v);
    }
    return m;
  }, [network, now, live, effMetric, slider, day]);

  const styles = useMemo(() => {
    const m = new Map<string, SegmentStyle>();
    for (const s of network ?? []) {
      const v = values.get(s.id) ?? null;
      const label = v === null ? "" : labelOf(effMetric, v);
      m.set(s.id, { color: colorFor(effMetric, v), label, title: `${segmentName(s)}\n${t[`m_${effMetric}`]}: ${label || t.noData}` });
    }
    return m;
  }, [network, values, effMetric, t]);

  // The list says the same thing as the map: the segments that stand out for the chosen measure.
  const ranked = useMemo(() => {
    const rows = (network ?? []).flatMap((s) => {
      const v = values.get(s.id) ?? null;
      return v === null || (effMetric === "delay" && v < 60) ? [] : [{ s, v }];
    });
    const key = (v: number) => (effMetric === "speed" ? v : effMetric === "dev" ? -Math.abs(v) : -v);
    return rows.sort((a, b) => key(a.v) - key(b.v)).slice(0, LIST_ROWS);
  }, [network, values, effMetric]);
  const missing = [...values.values()].filter((v) => v === null).length;
  const roadEvents = useMemo(
    () =>
      (now?.events ?? [])
        .filter((e) => e.endedAtUtc === null && (e.type === "accident" || e.type === "closure" || e.type === "roadworks"))
        .sort((a, b) => EVENT_TYPES.indexOf(a.type) - EVENT_TYPES.indexOf(b.type) || b.startedAtUtc.localeCompare(a.startedAtUtc)),
    [now],
  );

  const selectedSeg = network?.find((s) => s.id === selected) ?? null;
  const segEvents = useMemo(() => (selected ? (now?.events ?? []).filter((e) => e.segmentIds.includes(selected)) : []), [now, selected]);
  const eventTitle = useCallback((e: PublicEvent) => `${t.eventType[e.type]}: ${(lang === "en" ? e.description.en : e.description.hr) ?? ""}`.slice(0, 240), [t, lang]);
  const meteoTitle = useCallback(
    (w: Weather) =>
      [
        stationName(w),
        w.airTemperatureC !== null && `${t.temp}: ${num(w.airTemperatureC, lang, 1)} °C`,
        w.roadSurfaceTemperatureC !== null && `${t.roadTemp}: ${num(w.roadSurfaceTemperatureC, lang, 1)} °C`,
        w.roadCondition && w.roadCondition !== "other" && `${t.surface}: ${t.surfaceIs[w.roadCondition]}`,
        w.precipitation && `${t.precipitation}: ${t.precipitationIs[w.precipitation]}`,
        w.windGustKmh !== null && `${t.gust}: ${num(w.windGustKmh, lang)} km/h`,
        icy(w) && t.icyHint,
        time(w.measuredAtUtc, lang),
      ]
        .filter(Boolean)
        .join("\n"),
    [t, lang],
  );
  const restTitle = useCallback(
    (r: RestAreasFile["areas"][number]) =>
      [r.name ?? r.id, r.facilities.includes("electricChargingStation") && t.layerChargers, facilityList(r, t.facility), r.spaces ? `${t.spaces}: ${r.spaces}` : null, r.updatedAtUtc && t.restSource(date(r.updatedAtUtc.slice(0, 10), lang))].filter(Boolean).join("\n"),
    [t, lang],
  );

  const roads = useMemo(() => buildRoads(network ?? []), [network]);
  const roadShown = roads.find((r) => r.road === road) ?? null;
  const other = selectedSeg ? opposite(roads, selectedSeg) : null;
  const selectedWeather = useMemo(() => (selectedSeg ? weatherFor(weather, selectedSeg, other) : null), [weather, selectedSeg, other]);
  const chargers = useMemo(() => (rest?.areas ?? []).filter((a) => a.facilities.includes("electricChargingStation")), [rest]);
  const signTitle = useCallback(
    (s: SignSpot) => {
      const seg = network?.find((x) => x.id === s.segmentId);
      return [
        s.limitKmh !== null ? t.limitShown(s.limitKmh) : null,
        ...s.kinds.map((k) => t.signKind[k]),
        s.message,
        seg && t.towards(titleCase(seg.properties.toJunction)),
        s.setAtUtc && t.signSet(time(s.setAtUtc, lang, true)),
      ]
        .filter(Boolean)
        .join("\n");
    },
    [network, t, lang],
  );
  const chooseRoad = (r: string | null) => {
    setRoad(r);
    setSelected(null);
    if (r) sheet.setSnap("half");
  };
  // The points of the network where the weather matters most now.
  const extremes = useMemo(() => {
    const pick = (value: (w: Weather) => number | null, better: (a: number, b: number) => boolean) =>
      weather.reduce<Weather | null>((best, w) => {
        const v = value(w);
        return v !== null && w.nearestSegmentId && (!best || better(v, value(best)!)) ? w : best;
      }, null);
    const surface = weather.filter((w) => w.roadCondition === "dry" || w.roadCondition === "wet");
    return {
      wet: surface.filter((w) => w.roadCondition === "wet").length,
      surface: surface.length,
      cold: pick((w) => w.roadSurfaceTemperatureC, (a, b) => a < b),
      gust: pick((w) => w.windGustKmh, (a, b) => a > b),
      fog: pick((w) => (w.visibilityM !== null && w.visibilityM < 1000 ? w.visibilityM : null), (a, b) => a < b),
    };
  }, [weather]);

  const matches = useMemo(() => searchStretches(roads, query).slice(0, 8), [roads, query]);

  const today = localParts(new Date()).date;

  if (network === null) return <main className="center-msg">{t.loadFailed}</main>;

  return (
    <main className={`home ${selectedSeg ? "has-panel" : ""}`}>
      {view && network && (
        <MapView
          segments={network}
          styles={styles}
          selectedId={selected}
          onSelect={select}
          events={events}
          eventTitle={eventTitle}
          road={road}
          signs={signs?.spots ?? NO_SPOTS}
          signTitle={signTitle}
          chargers={chargers}
          meteo={weather}
          meteoTitle={meteoTitle}
          restAreas={rest?.areas ?? []}
          restTitle={restTitle}
          show={show}
          view={view}
          onView={setView}
        />
      )}
      {network === undefined && <div className="center-msg">{t.loading}</div>}

      <RoadPicker roads={roads} road={road} onRoad={chooseRoad} />
      <div className="search">
        <label htmlFor="seg-search" className="sr-only">
          {t.search}
        </label>
        <span className="search-icon">
          <Icon name="search" size={20} />
        </span>
        <input
          id="seg-search"
          type="search"
          placeholder={t.searchPlaceholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !matches[0]) return;
            pick(matches[0].stretch);
            e.currentTarget.blur();
          }}
          autoComplete="off"
          enterKeyHint="search"
        />
        <LangButton />
        {matches.length > 0 && (
          <ul className="search-results">
            {matches.map(({ road: r, stretch }) => (
              <li key={stretch.key}>
                <button onClick={() => pick(stretch)}>
                  <span className="seg-label">
                    <span className="shield">{r}</span>
                    <span>
                      {titleCase(stretch.from)} – {titleCase(stretch.to)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <aside className="side" ref={side} data-snap={sheet.snap} {...sheet.handlers}>
        <button className="grab" data-grab onClick={sheet.toggle} aria-label={t.sheetSize} />
        <div className="side-scroll" data-scroll>
          {selectedSeg ? (
            <Panel
              key={selectedSeg.id}
              segment={selectedSeg}
              now={now?.segments[selectedSeg.id]}
              live={live?.segments.get(selectedSeg.id)}
              hourUtc={now?.hourUtc ?? null}
              events={segEvents}
              weather={selectedWeather}
              signs={signs?.bySegment.get(selectedSeg.id)}
              restAreas={(rest?.areas ?? []).filter((a) => a.nearestSegmentId && (a.nearestSegmentId === selectedSeg.id || a.nearestSegmentId === other?.id))}
              opposite={other}
              onSelect={select}
              onClose={() => select(null)}
              onCompare={(id) => {
                location.href = `/statistika/?c=${encodeURIComponent(id)}${lang === "en" ? "&lang=en" : ""}#usporedba`;
              }}
            />
          ) : (
            <>
              <div data-peek className="now">
                <fieldset className="seg" style={{ "--i": METRICS.indexOf(metric) } as React.CSSProperties}>
                  <legend className="sr-only">{t.measure}</legend>
                  {METRICS.map((m) => (
                    <label key={m}>
                      <input type="radio" name="metric" value={m} checked={m === metric} onChange={() => setMetric(m)} />
                      {t[`short_${m}`]}
                    </label>
                  ))}
                </fieldset>
                <Legend metric={effMetric} />
                <div className="when">
                  <button aria-pressed={!slider} onClick={() => setSlider(null)}>
                    {t.sliderNow}
                  </button>
                  {[
                    [today, t.today],
                    [addDays(today, -1), t.yesterday],
                  ].map(([d, label]) => (
                    <button key={d} aria-pressed={slider?.date === d} onClick={() => setSlider({ date: d!, index: slider && slider.date === d ? slider.index : 0, playing: false })}>
                      {label}
                    </button>
                  ))}
                  <span className="muted small when-note">
                    {slider ? (day ? "" : t.noData) : live ? t.liveAt(time(live.atUtc, lang)) : now?.hourUtc ? t.hourAt(time(now.hourUtc, lang)) : t.loading}
                  </span>
                </div>
                {slider && day && (
                  <div className="scrub">
                    <button className="icon-btn" onClick={() => setSlider({ ...slider, playing: !slider.playing })} aria-label={slider.playing ? t.pause : t.play}>
                      <Icon name={slider.playing ? "pause" : "play"} size={20} />
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={lastIndex}
                      value={Math.min(slider.index, lastIndex)}
                      onChange={(e) => setSlider({ ...slider, index: Number(e.target.value), playing: false })}
                      aria-label={t.timeSlider}
                      aria-valuetext={sliderHour ? time(sliderHour, lang) : undefined}
                    />
                    <output>{sliderHour ? time(sliderHour, lang) : ""}</output>
                  </div>
                )}
                {live && !slider && Date.now() - Date.parse(live.atUtc) > LIVE_LATE_MS && <p className="small warn">{t.stale(time(live.atUtc, lang, true))}</p>}
              </div>

              {roadShown && <RoadStrip road={roadShown} colour={(id) => styles.get(id)?.color ?? NO_DATA} label={(id) => styles.get(id)?.label ?? ""} signs={slider ? null : signs} onSelect={select} />}

              <section>
                <h2>{t[`list_${effMetric}`]}</h2>
                {ranked.length === 0 ? (
                  <p className="muted">{now ? t.metricPending : t.loading}</p>
                ) : (
                  <ul className="rows">
                    {ranked.map(({ s, v }) => (
                      <li key={s.id}>
                        <button onClick={() => select(s.id)}>
                          <SegmentLabel s={s} />
                          <span className="row-value">
                            <span className="swatch" style={{ background: colorFor(effMetric, v) }} aria-hidden />
                            {labelOf(effMetric, v)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {ranked.length > 0 && missing > 0 && <p className="muted small">{t.missingCount(missing, values.size)}</p>}
              </section>

              {weather.length > 0 && (
                <section>
                  <h2>{t.weatherNow}</h2>
                  <ul className="rows">
                    {extremes.surface > 0 && (
                      <li className="row-plain">
                        <span>{t.wetStations}</span>
                        <span className="row-value">{t.ofStations(extremes.wet, extremes.surface)}</span>
                      </li>
                    )}
                    {(
                      [
                        [t.coldestRoad, extremes.cold, extremes.cold && `${num(extremes.cold.roadSurfaceTemperatureC, lang, 1)} °C`],
                        [t.strongestGust, extremes.gust, extremes.gust && `${num(extremes.gust.windGustKmh, lang)} km/h`],
                        [t.worstVisibility, extremes.fog, extremes.fog && `${num(extremes.fog.visibilityM, lang)} m`],
                      ] as const
                    ).map(
                      ([label, w, value]) =>
                        w && (
                          <li key={label}>
                            <button onClick={() => select(w.nearestSegmentId)}>
                              <span>
                                {label}
                                <span className="muted small row-note">{stationName(w)}</span>
                              </span>
                              <span className="row-value">{value}</span>
                            </button>
                          </li>
                        ),
                    )}
                  </ul>
                </section>
              )}

              <section>
                <h2>{t.onRoad}</h2>
                {now && roadEvents.length === 0 && <p className="muted">{t.onRoadNone}</p>}
                <ul className="rows">
                  {(allEvents ? roadEvents : roadEvents.slice(0, LIST_ROWS)).map((e) => (
                    <li key={e.id}>
                      <button onClick={() => e.segmentIds[0] && select(e.segmentIds[0])} disabled={!e.segmentIds[0]}>
                        <span className="event-row">
                          <strong className={`type-${e.type}`}>
                            {e.road} {t.eventType[e.type]}
                          </strong>
                          <span className="clamp">{(lang === "en" ? e.description.en : e.description.hr) ?? e.description.hr ?? ""}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {!allEvents && roadEvents.length > LIST_ROWS && (
                  <button className="link" onClick={() => setAllEvents(true)}>
                    {t.showAll(roadEvents.length)}
                  </button>
                )}
              </section>

              <section>
                <h2>{t.layers}</h2>
                <div className="toggles">
                  {EVENT_TYPES.map((ty) => (
                    <label key={ty}>
                      <input
                        type="checkbox"
                        checked={types.has(ty)}
                        onChange={(e) => {
                          const n = new Set(types);
                          e.target.checked ? n.add(ty) : n.delete(ty);
                          setTypes(n);
                        }}
                      />
                      {t.eventTypes[ty]}
                      <span className="muted">{(now?.events ?? []).filter((x) => x.type === ty && x.endedAtUtc === null).length}</span>
                    </label>
                  ))}
                  {(
                    [
                      ["signs", t.layerSigns],
                      ["chargers", t.layerChargers],
                      ["meteo", t.layerMeteo],
                      ["rest", t.layerRest],
                      ["labels", t.layerLabels],
                    ] as const
                  ).map(([k, label]) => (
                    <label key={k}>
                      <input type="checkbox" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} />
                      {label}
                    </label>
                  ))}
                </div>
              </section>
              <p className="muted small">{t.footer}</p>
            </>
          )}
        </div>
      </aside>
    </main>
  );

  function pick(st: Stretch) {
    select((st.down ?? st.up)!.id);
    setQuery("");
  }

  function labelOf(m: Metric, v: number): string {
    switch (m) {
      case "vph":
        return `${num(v, lang)}`;
      case "speed":
        return `${num(v, lang)} km/h`;
      case "dev":
        return pct(v, lang, true);
      case "delay":
        return minutes(v, lang);
    }
  }
}

function SegmentLabel({ s }: { s: Segment }) {
  const p = s.properties;
  return (
    <span className="seg-label">
      <span className="shield">{p.road}</span>
      <span>
        {titleCase(p.fromJunction)} → {titleCase(p.toJunction)}
      </span>
    </span>
  );
}

function Legend({ metric }: { metric: Metric }) {
  const { t } = useLang();
  const s = SCALES[metric];
  const unit = metric === "vph" ? t.unitVph : metric === "speed" ? t.unitKmh : "";
  return (
    <div className="legend" role="img" aria-label={`${t.legend}: ${t[`m_${metric}`]} ${unit}`}>
      {s.colors.map((c, i) => (
        <span key={c} style={{ background: c }}>
          {i > 0 && <small>{s.format(s.stops[i - 1]!)}</small>}
        </span>
      ))}
      <span className="legend-none" style={{ background: NO_DATA }}>
        <small>{t.noData}</small>
      </span>
    </div>
  );
}
