"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { addDays, localParts, type DayFile, type MeteoFile, type NowFile, type PublicEvent, type RestAreasFile } from "@puls/shared";
import { load, type Segment } from "../lib/data";
import { minutes, num, pct, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import { loadLive, type Live } from "../lib/live";
import { colorFor, METRICS, NO_DATA, SCALES, valueOf, type Metric } from "../lib/scale";
import { MapView, type SegmentStyle, type View } from "./MapView";
import { Panel, segmentName, titleCase } from "./Panel";

const DEFAULT_VIEW: View = { lon: 16.0, lat: 44.6, zoom: 6.4 };
const EVENT_TYPES = ["accident", "closure", "roadworks", "weather", "other"] as const;

type Slider = { date: string; index: number; playing: boolean } | null;

function readUrl() {
  const q = new URLSearchParams(location.search);
  const v = q.get("v")?.split(",").map(Number);
  return {
    selected: q.get("s"),
    metric: (METRICS as string[]).includes(q.get("m") ?? "") ? (q.get("m") as Metric) : "vph",
    view: v && v.length === 3 && v.every((x) => Number.isFinite(x)) ? { lon: v[0]!, lat: v[1]!, zoom: v[2]!, explicit: true } : DEFAULT_VIEW,
  };
}

export function Home() {
  const { t, lang } = useLang();
  const [network, setNetwork] = useState<Segment[] | null | undefined>(undefined);
  const [now, setNow] = useState<NowFile | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [meteo, setMeteo] = useState<MeteoFile | null>(null);
  const [rest, setRest] = useState<RestAreasFile | null>(null);
  const [metric, setMetric] = useState<Metric>("vph");
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [show, setShow] = useState({ events: true, meteo: false, rest: false, labels: true });
  const [types, setTypes] = useState<Set<string>>(new Set(EVENT_TYPES));
  const [slider, setSlider] = useState<Slider>(null);
  const [day, setDay] = useState<DayFile | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const u = readUrl();
    setMetric(u.metric);
    setSelected(u.selected);
    setView(u.view);
    load.network().then((n) => setNetwork(n ? n.features.filter((f) => !f.properties.composite) : null));
    load.meteo().then(setMeteo);
    load.restAreas().then(setRest);
  }, []);

  // Hourly statistics and the live feed refresh every 5 minutes.
  useEffect(() => {
    if (!network) return;
    const tick = () => {
      load.now(true).then(setNow);
      loadLive(network).then(setLive);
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
    metric !== "vph" ? u.searchParams.set("m", metric) : u.searchParams.delete("m");
    u.searchParams.set("v", `${view.lon},${view.lat},${view.zoom}`);
    history.replaceState(null, "", u);
  }, [selected, metric, view]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  // Time slider: load the chosen day and animate.
  useEffect(() => {
    if (!slider) return setDay(null);
    load.day(slider.date).then(setDay);
  }, [slider?.date]);
  useEffect(() => {
    if (!slider?.playing || !day) return;
    const id = setInterval(() => setSlider((s) => (s ? { ...s, index: (s.index + 1) % day.hoursUtc.length } : s)), 900);
    return () => clearInterval(id);
  }, [slider?.playing, day]);

  const events = useMemo(() => (now?.events ?? []).filter((e) => types.has(e.type)), [now, types]);
  const sliderHour = slider && day ? day.hoursUtc[Math.min(slider.index, day.hoursUtc.length - 1)] ?? null : null;
  const effMetric: Metric = slider && (metric === "dev" || metric === "delay") ? "vph" : metric;

  const styles = useMemo(() => {
    const m = new Map<string, SegmentStyle>();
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
      const label = v === null ? "" : labelOf(effMetric, v);
      m.set(s.id, {
        color: colorFor(effMetric, v),
        label,
        title: `${segmentName(s)}\n${t[`m_${effMetric}`]}: ${label || t.noData}`,
      });
    }
    return m;
  }, [network, now, live, effMetric, slider, day, t]);

  const selectedSeg = network?.find((s) => s.id === selected) ?? null;
  const segEvents = useMemo(() => (selected ? (now?.events ?? []).filter((e) => e.segmentIds.includes(selected)) : []), [now, selected]);
  const eventTitle = useCallback((e: PublicEvent) => `${t.eventType[e.type]}: ${(lang === "en" ? e.description.en : e.description.hr) ?? ""}`.slice(0, 240), [t, lang]);
  const meteoTitle = useCallback(
    (s: MeteoFile["stations"][number]) =>
      `${titleCase(s.name?.split(":").pop() ?? s.id)}\n${t.wind}: ${num(s.windSpeedKmh, lang)} km/h, ${t.gust}: ${num(s.windGustKmh, lang)} km/h\n${t.temp}: ${num(s.airTemperatureC, lang, 1)} °C, ${t.roadTemp}: ${num(s.roadSurfaceTemperatureC, lang, 1)} °C\n${time(s.hourUtc, lang, true)}`,
    [t, lang],
  );
  const restTitle = useCallback((r: RestAreasFile["areas"][number]) => `${r.name ?? r.id}${r.spaces ? `\n${t.spaces}: ${r.spaces}` : ""}${r.facilities.length ? `\n${t.facilities}: ${r.facilities.join(", ")}` : ""}`, [t]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !network) return [];
    return network.filter((s) => segmentName(s).toLowerCase().includes(q) || s.id.includes(q)).slice(0, 8);
  }, [query, network]);

  const today = localParts(new Date()).date;

  if (network === null) return <main className="center-msg">{t.loadFailed}</main>;

  return (
    <main className={`home ${selectedSeg ? "has-panel" : ""}`}>
      {view && network && (
        <MapView
          segments={network}
          styles={styles}
          selectedId={selected}
          onSelect={setSelected}
          events={events}
          eventTitle={eventTitle}
          meteo={meteo?.stations ?? []}
          meteoTitle={meteoTitle}
          restAreas={rest?.areas ?? []}
          restTitle={restTitle}
          show={show}
          view={view}
          onView={setView}
        />
      )}
      {network === undefined && <div className="center-msg">{t.loading}</div>}

      <div className="controls">
        <div className="search">
          <label htmlFor="seg-search" className="sr-only">
            {t.search}
          </label>
          <input id="seg-search" type="search" placeholder={`${t.search}: ${t.searchPlaceholder}`} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
          {matches.length > 0 && (
            <ul className="search-results" role="listbox">
              {matches.map((s) => (
                <li key={s.id}>
                  <button
                    onClick={() => {
                      setSelected(s.id);
                      setQuery("");
                    }}
                  >
                    {segmentName(s)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <fieldset className="metric">
          <legend className="sr-only">{t.measure}</legend>
          {METRICS.map((m) => (
            <label key={m} className={m === metric ? "on" : ""}>
              <input type="radio" name="metric" value={m} checked={m === metric} onChange={() => setMetric(m)} />
              {t[`m_${m}`]}
            </label>
          ))}
        </fieldset>
        <Legend metric={effMetric} />
        <details className="layers">
          <summary>{t.layers}</summary>
          {(
            [
              ["events", t.layerEvents],
              ["meteo", t.layerMeteo],
              ["rest", t.layerRest],
              ["labels", t.layerLabels],
            ] as const
          ).map(([k, label]) => (
            <label key={k}>
              <input type="checkbox" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} /> {label}
            </label>
          ))}
          {show.events && (
            <div className="event-filter">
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
                  />{" "}
                  {t.eventTypes[ty]} ({(now?.events ?? []).filter((x) => x.type === ty && x.endedAtUtc === null).length})
                </label>
              ))}
            </div>
          )}
        </details>
        <div className="slider">
          <div className="slider-row">
            <strong>{t.timeSlider}</strong>
            <button className={!slider ? "chip on" : "chip"} onClick={() => setSlider(null)}>
              {live ? t.liveBadge : t.sliderNow}
            </button>
            {[
              [today, t.today],
              [addDays(today, -1), t.yesterday],
            ].map(([d, label]) => (
              <button key={d} className={slider?.date === d ? "chip on" : "chip"} onClick={() => setSlider({ date: d!, index: slider && slider.date === d ? slider.index : 8, playing: false })}>
                {label}
              </button>
            ))}
          </div>
          {slider && day && (
            <div className="slider-row">
              <button className="chip" onClick={() => setSlider({ ...slider, playing: !slider.playing })} aria-label={slider.playing ? t.pause : t.play}>
                {slider.playing ? "❚❚" : "▶"}
              </button>
              <input
                type="range"
                min={0}
                max={day.hoursUtc.length - 1}
                value={slider.index}
                onChange={(e) => setSlider({ ...slider, index: Number(e.target.value), playing: false })}
                aria-label={t.timeSlider}
              />
              <output>{sliderHour ? time(sliderHour, lang) : ""}</output>
            </div>
          )}
          {slider && day === null && <p className="muted small">{t.noData}</p>}
        </div>
        <p className="muted small status-line">
          {live ? (
            <>
              <span className="badge live">{t.liveBadge}</span> {time(live.atUtc, lang)}
            </>
          ) : now?.hourUtc ? (
            <>
              <span className="badge">{t.hourBadge}</span> {time(now.hourUtc, lang, true)}
            </>
          ) : (
            t.noData
          )}
        </p>
      </div>

      {selectedSeg && (
        <Panel
          segment={selectedSeg}
          now={now?.segments[selectedSeg.id]}
          live={live?.segments.get(selectedSeg.id)}
          hourUtc={now?.hourUtc ?? null}
          events={segEvents}
          meteo={(meteo?.stations ?? []).filter((m) => m.nearestSegmentId === selectedSeg.id)}
          onClose={() => setSelected(null)}
          onCompare={(id) => {
            location.href = `/statistika/?c=${encodeURIComponent(id)}${lang === "en" ? "&lang=en" : ""}#usporedba`;
          }}
        />
      )}
    </main>
  );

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

function Legend({ metric }: { metric: Metric }) {
  const { t } = useLang();
  const s = SCALES[metric];
  const unit = metric === "vph" ? t.unitVph : metric === "speed" ? t.unitKmh : "";
  return (
    <div className="legend" aria-label={t.legend}>
      <div className="legend-title">
        {t[`m_${metric}`]} {unit && `(${unit})`}
      </div>
      <div className="legend-scale">
        {s.colors.map((c, i) => (
          <div key={c} className="legend-step">
            <span style={{ background: c }} />
            <small>{i === 0 ? `< ${s.format(s.stops[0]!)}` : i === s.colors.length - 1 ? `≥ ${s.format(s.stops[i - 1]!)}` : s.format(s.stops[i - 1]!)}</small>
          </div>
        ))}
        <div className="legend-step">
          <span style={{ background: NO_DATA }} />
          <small>{t.noData}</small>
        </div>
      </div>
    </div>
  );
}
