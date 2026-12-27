"use client";

import { useEffect, useMemo, useState } from "react";
import type { Camera, PublicEvent, StateHoursFile, StateReport, StateWeather } from "@puls/shared";
import { distanceKm } from "../lib/conditions";
import { load } from "../lib/data";
import { num, pct, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import { NO_DATA } from "../lib/scale";
import { ALL_STATE, alongRoad, asEvent, asWeather, nearest, roadNumber, searchState, STATE_SCALES, stateColour, type SiteValue, type StateData, type StateMetric } from "../lib/stateroads";
import { Choice } from "./Board";
import { Cameras } from "./Cameras";
import { Plot, PlotFigure } from "./Charts";
import { Meter, WeatherTiles } from "./Conditions";
import { Icon } from "./Icons";
import { EventItem, Figure } from "./Panel";
import { ShareButton } from "./Share";
import { Bone, ChartBones, RowBones } from "./Skeleton";

const LIST_ROWS = 6;
const BIG_ROADS = 11;
/** Fewer vehicles than this are no news, however slow. */
const BUSY_VPH = 60;
const SLOW = 0.8;
const NEAR_REPORT_KM = 8;
const NEAR_CAMERA_KM = 20;
const NEAR_STATION_KM = 20;
const SPEED_SCALE_KMH = 130;

export type StateLayers = { closures: boolean; roadworks: boolean; cameras: boolean; meteo: boolean; labels: boolean };

export const siteName = (v: SiteValue, fallback: string) => v.site.near || fallback;

function Shield({ road }: { road: string | null }) {
  return road ? <span className={`shield ${road.startsWith("D") ? "shield-state" : "shield-local"}`}>{road}</span> : null;
}

type Props = {
  data: StateData | null | undefined;
  road: string;
  metric: StateMetric;
  onMetric: (m: StateMetric) => void;
  onRoad: (road: string) => void;
  onSite: (id: string) => void;
  onReport: (r: StateReport) => void;
  onStation: (w: StateWeather) => void;
  layers: StateLayers;
  onLayers: (l: StateLayers) => void;
};

/** All state roads, or one of them from end to end. */
export function StatePanel({ data, road, metric, onMetric, onRoad, onSite, onReport, onStation, layers, onLayers }: Props) {
  const { t, lang } = useLang();
  const one = road === ALL_STATE ? null : road;
  const scale = STATE_SCALES[metric];
  const sites = useMemo(() => (!data ? [] : one ? alongRoad(data.sites, one) : data.sites), [data, one]);
  const ranked = useMemo(() => {
    const rows = sites.filter((s) => (metric === "speed" ? s.ratio !== null && s.ratio < SLOW && (s.vph ?? 0) >= BUSY_VPH : (s.vph ?? 0) > 0));
    return rows.sort((a, b) => (metric === "speed" ? a.ratio! - b.ratio! : b.vph! - a.vph!)).slice(0, LIST_ROWS);
  }, [sites, metric]);
  const reports = (data?.now?.reports ?? []).filter((r) => !one || r.road === one);
  const weather = (data?.now?.weather ?? []).filter((w) => !one || w.road === one);
  const value = (v: SiteValue) => (metric === "speed" ? (v.speed === null ? "–" : `${num(v.speed, lang)} km/h`) : num(v.vph, lang));

  return (
    <>
      <div data-peek className="now">
        <Choice label={t.measure} name="state-metric" options={[["speed", t.short_speed], ["vph", t.short_vph]] as const} value={metric} onChange={onMetric} />
        <div className="legend" role="img" aria-label={`${t.legend}: ${metric === "speed" ? t.stateRatio : t.stateVph}`}>
          {scale.colors.map((c, i) => (
            <span key={c} style={{ background: c }}>
              {i > 0 && <small>{scale.format(scale.stops[i - 1]!)}</small>}
            </span>
          ))}
          <span className="legend-none" style={{ background: NO_DATA }}>
            <small>{metric === "speed" ? t.stateFew : t.noData}</small>
          </span>
        </div>
        <p className="legend-note small muted">
          <span>{metric === "speed" ? t.stateRatio : t.stateVph}</span>
          <span>{data === undefined ? <Bone w="5rem" /> : data?.measuredAtUtc ? (data.live ? t.liveAt : t.hourAt)(time(data.measuredAtUtc, lang)) : ""}</span>
        </p>
      </div>

      {data === null && <p className="muted">{t.loadFailed}</p>}

      {one ? (
        <section>
          <div className="state-head">
            <h2>
              <Shield road={one} /> {t.stateRoad}
            </h2>
            <button className="link" onClick={() => onRoad(ALL_STATE)}>
              {t.stateAll}
            </button>
          </div>
          {!data ? (
            <RowBones n={LIST_ROWS} />
          ) : sites.length === 0 ? (
            <p className="muted">{data.network.roads[one] ? t.stateNoCounters(one) : t.stateNoRoad(one)}</p>
          ) : (
            <ol className="state-line">
              {sites.map((v) => (
                <li key={v.id}>
                  <button onClick={() => onSite(v.id)}>
                    <span className="state-dot" style={{ background: stateColour(metric, v) }} aria-hidden />
                    <span>{siteName(v, t.stateCounter)}</span>
                    <span className="row-value">{value(v)}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      ) : (
        <>
          <RoadSearch data={data ?? null} onRoad={onRoad} onSite={onSite} />
          <section>
            <h2>{metric === "speed" ? t.stateSlowest : t.stateBusiest}</h2>
            {!data ? (
              data === undefined && <RowBones n={LIST_ROWS} />
            ) : ranked.length === 0 ? (
              <p className="muted">{metric === "speed" ? (sites.some((s) => s.free !== null) ? t.stateNoneSlow : t.metricPending) : t.noData}</p>
            ) : (
              <ul className="rows">
                {ranked.map((v) => (
                  <li key={v.id}>
                    <button onClick={() => onSite(v.id)}>
                      <span className="seg-label">
                        <Shield road={v.site.road} />
                        <span>
                          {siteName(v, t.stateCounter)}
                          {metric === "speed" && v.free !== null && <span className="muted small row-note">{t.stateUsually(num(v.free, lang))}</span>}
                        </span>
                      </span>
                      <span className="row-value">
                        <span className="swatch" style={{ background: stateColour(metric, v) }} aria-hidden />
                        {value(v)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {data && (
        <>
          <Reports title={t.stateClosed} items={reports.filter((r) => r.type !== "roadworks")} none={one ? null : t.onRoadNone} onReport={onReport} />
          <Reports title={t.eventTypes.roadworks!} items={reports.filter((r) => r.type === "roadworks")} none={null} onReport={onReport} />
          {weather.length > 0 && <WeatherRows weather={weather} onStation={onStation} />}
          <section>
            <h2>{t.layers}</h2>
            <div className="toggles">
              {(
                [
                  ["closures", t.stateClosed, reports.filter((r) => r.type !== "roadworks").length],
                  ["roadworks", t.eventTypes.roadworks!, reports.filter((r) => r.type === "roadworks").length],
                  ["cameras", t.layerCameras, null],
                  ["meteo", t.layerMeteo, null],
                  ["labels", t.layerLabels, null],
                ] as const
              ).map(([k, label, n]) => (
                <label key={k}>
                  <input type="checkbox" checked={layers[k]} onChange={(e) => onLayers({ ...layers, [k]: e.target.checked })} />
                  {label}
                  {n !== null && <span className="muted">{n}</span>}
                </label>
              ))}
            </div>
          </section>
          <p className="muted small">{t.stateFooter}</p>
        </>
      )}
    </>
  );
}

/** 209 roads do not fit on buttons: the big ones do, the rest come by typing a number or a place. */
function RoadSearch({ data, onRoad, onSite }: { data: StateData | null; onRoad: (r: string) => void; onSite: (id: string) => void }) {
  const { t } = useLang();
  const [query, setQuery] = useState("");
  const big = useMemo(() => {
    const count = new Map<string, number>();
    for (const s of data?.sites ?? []) if (s.site.road) count.set(s.site.road, (count.get(s.site.road) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1]).slice(0, BIG_ROADS).map(([r]) => r).sort((a, b) => roadNumber(a) - roadNumber(b));
  }, [data]);
  const found = useMemo(() => (data && query.trim() ? searchState(data, query) : null), [data, query]);
  const none = found && found.roads.length + found.sites.length === 0;
  return (
    <section className="state-search">
      <h2>{t.statePick}</h2>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            setQuery("");
          }
          if (e.key !== "Enter" || !found) return;
          if (found.roads[0]) onRoad(found.roads[0]);
          else if (found.sites[0]) onSite(found.sites[0].id);
        }}
        placeholder={t.stateSearch}
        aria-label={t.stateSearch}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
      />
      {(!found || found.roads.length > 0) && (
        <div className="roads">
          {(found ? found.roads.slice(0, 18) : big).map((r) => (
            <button key={r} className="state" onClick={() => onRoad(r)}>
              {r}
            </button>
          ))}
        </div>
      )}
      {found && found.sites.length > 0 && (
        <ul className="rows">
          {found.sites.slice(0, 8).map((s) => (
            <li key={s.id}>
              <button onClick={() => onSite(s.id)}>
                <span className="seg-label">
                  <Shield road={s.site.road} />
                  {siteName(s, t.stateCounter)}
                </span>
                <span className="row-value">
                  <span className="swatch" style={{ background: stateColour("speed", s) }} aria-hidden />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {none && <p className="muted">{t.stateNotFound}</p>}
    </section>
  );
}

const ORDER = ["closure", "accident", "weather", "other", "roadworks"];
function Reports({ title, items, none, onReport }: { title: string; items: StateReport[]; none: string | null; onReport: (r: StateReport) => void }) {
  const { t, lang } = useLang();
  const [all, setAll] = useState(false);
  const sorted = useMemo(() => [...items].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || (b.since ?? "").localeCompare(a.since ?? "")), [items]);
  if (sorted.length === 0 && none === null) return null;
  return (
    <section>
      <h2>{title}</h2>
      {sorted.length === 0 && <p className="muted">{none}</p>}
      <ul className="rows">
        {(all ? sorted : sorted.slice(0, LIST_ROWS)).map((r) => (
          <li key={r.id}>
            <button onClick={() => onReport(r)}>
              <span className="event-row">
                <strong className={`type-${r.type}`}>
                  <Shield road={r.road} /> {r.type === "other" ? cap((lang === "en" ? r.title.en : r.title.hr) ?? t.eventType.other!) : t.eventType[r.type]}
                </strong>
                <span className="clamp">{(lang === "en" ? r.title.en : null) ?? r.text ?? r.title.hr}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!all && sorted.length > LIST_ROWS && (
        <button className="link" onClick={() => setAll(true)}>
          {t.showAll(sorted.length)}
        </button>
      )}
    </section>
  );
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function WeatherRows({ weather, onStation }: { weather: StateWeather[]; onStation: (w: StateWeather) => void }) {
  const { t, lang } = useLang();
  return (
    <section>
      <h2>{t.weatherNow}</h2>
      <ul className="rows">
        {[...weather]
          .sort((a, b) => (b.windGustKmh ?? 0) - (a.windGustKmh ?? 0))
          .map((w) => (
            <li key={w.id}>
              <button onClick={() => onStation(w)}>
                <span className="seg-label">
                  <Shield road={w.road} />
                  {w.near}
                </span>
                <span className="row-value weather-value">
                  {w.airTemperatureC !== null && <span>{num(w.airTemperatureC, lang)} °C</span>}
                  {w.windGustKmh !== null && (
                    <span>
                      <Icon name="wind" size={18} />
                      <span className="sr-only">{t.gust}</span> {num(w.windGustKmh, lang)} km/h
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
      </ul>
    </section>
  );
}

type SiteProps = { value: SiteValue; data: StateData; cameras: Camera[]; onCamera: (id: string) => void; onSite: (id: string) => void; onRoad: (road: string) => void; onClose: () => void };

/** One counter: how traffic runs there now and in the last two days, and what else is known nearby. */
export function SitePanel({ value: v, data, cameras, onCamera, onSite, onRoad, onClose }: SiteProps) {
  const { t, lang } = useLang();
  const [hours, setHours] = useState<StateHoursFile | null | undefined>(undefined);
  useEffect(() => {
    load.stateHours().then(setHours);
  }, []);
  const { road, near } = v.site;
  const line = useMemo(() => (road ? alongRoad(data.sites, road) : []), [data, road]);
  const i = line.findIndex((s) => s.id === v.id);
  const events: PublicEvent[] = nearest(data.now?.reports ?? [], v.site, NEAR_REPORT_KM).slice(0, 5).map(asEvent);
  const station = nearest(data.now?.weather ?? [], v.site, NEAR_STATION_KM)[0];
  const row = hours?.sites[v.id];
  const points = useMemo(() => (hours && row ? hours.hoursUtc.map((h, k) => ({ x: new Date(h), vph: row.vph[k] ?? null, speed: row.speed[k] ?? null })) : []), [hours, row]);
  const axis = { type: "time", label: null, ticks: 6, tickFormat: (d: Date) => d.toLocaleTimeString(lang === "en" ? "en-GB" : "hr-HR", { timeZone: "Europe/Zagreb", hour: "2-digit" }) } as const;
  const said = (x: Date) => time(x.toISOString(), lang, true);
  return (
    <article className="panel" aria-labelledby="site-title">
      <div data-peek>
        <div className="panel-head" data-grab>
          <button className="icon-btn" onClick={onClose} aria-label={t.back} title={t.back}>
            <Icon name="back" />
          </button>
          <h2 id="site-title">
            <Shield road={road} /> {near || t.stateCounter}
          </h2>
        </div>
        <div className="figures">
          <Figure value={num(v.speed, lang)} unit={t.unitKmh} label={v.ratio !== null ? t.stateOfFree(pct(Math.min(1, v.ratio), lang), num(v.free, lang)) : v.speed === null ? t.stateNoSpeed : t.m_speed}>
            <Meter value={v.speed} max={v.free ?? SPEED_SCALE_KMH} colour={stateColour("speed", v)} />
          </Figure>
          <Figure value={num(v.vph, lang)} unit={t.unitVph} label={v.vph === null ? t.countersSilent : t.stateVph}>
            {row && <Meter value={v.vph} max={Math.max(1, v.vph ?? 0, ...row.vph.map((x) => x ?? 0))} colour="var(--ink)" />}
          </Figure>
        </div>
      </div>
      {data.measuredAtUtc && (
        <p className="muted small">
          {t.lastMeasured} {time(data.measuredAtUtc, lang)}.
        </p>
      )}

      {events.length > 0 && (
        <section>
          <h3>{t.stateNearby}</h3>
          <ul className="event-list">
            {events.map((e) => (
              <EventItem key={e.id} e={e} />
            ))}
          </ul>
        </section>
      )}

      <Cameras cameras={nearest(cameras, v.site, NEAR_CAMERA_KM).slice(0, 8)} title={t.stateCameras} onOpen={onCamera} />

      <section>
        <h3>{t.stateLast48}</h3>
        {hours === undefined ? (
          <ChartBones />
        ) : points.every((p) => p.vph === null && p.speed === null) ? (
          <p className="muted">{t.noData}</p>
        ) : (
          <>
            <PlotFigure
              label={t.stateVph}
              deps={[points, lang]}
              points={points.map((p) => ({ x: p.x, text: `${said(p.x)}, ${num(p.vph, lang)} ${t.unitVph}` }))}
              make={(width) =>
                Plot.plot({
                  width,
                  height: 160,
                  marginLeft: 44,
                  x: axis,
                  y: { label: t.unitVph, grid: true, zero: true, ticks: 4, tickFormat: (n: number) => num(n, lang) },
                  marks: [
                    Plot.areaY(points, { x: "x", y: "vph", fill: "var(--bar)", fillOpacity: 0.12, curve: "monotone-x" }),
                    Plot.lineY(points, { x: "x", y: "vph", stroke: "var(--bar)", strokeWidth: 2.5, curve: "monotone-x" }),
                  ],
                })
              }
            />
            <PlotFigure
              label={t.m_speed}
              deps={[points, lang, v.free]}
              points={points.map((p) => ({ x: p.x, text: `${said(p.x)}, ${num(p.speed, lang)} ${t.unitKmh}` }))}
              make={(width) =>
                Plot.plot({
                  width,
                  height: 130,
                  marginLeft: 44,
                  x: axis,
                  y: { label: t.unitKmh, grid: true, ticks: 4, zero: true, tickFormat: (n: number) => num(n, lang) },
                  marks: [
                    v.free !== null ? Plot.ruleY([v.free], { stroke: "var(--muted)", strokeDasharray: "4,3" }) : null,
                    Plot.lineY(points, { x: "x", y: "speed", stroke: "var(--c1)", strokeWidth: 2.5, curve: "monotone-x" }),
                  ],
                })
              }
            />
            {v.free !== null && <p className="muted small">{t.stateFreeNote}</p>}
          </>
        )}
      </section>

      {station && <WeatherTiles station={asWeather(station)} km={distanceKm(station, v.site)} gust={station.windGustKmh ?? 0} />}

      {road && line.length > 1 && (
        <section>
          <h3>{t.stateAlong(road)}</h3>
          <ul className="rows">
            {[line[i - 1], line[i + 1]].map(
              (s) =>
                s && (
                  <li key={s.id}>
                    <button onClick={() => onSite(s.id)}>
                      <span>{siteName(s, t.stateCounter)}</span>
                      <span className="row-value">
                        <span className="swatch" style={{ background: stateColour("speed", s) }} aria-hidden />
                        {s.speed === null ? "–" : `${num(s.speed, lang)} km/h`}
                      </span>
                    </button>
                  </li>
                ),
            )}
          </ul>
          <button className="link" onClick={() => onRoad(road)}>
            {t.stateWhole(road)}
          </button>
        </section>
      )}
      <div className="panel-actions">
        <ShareButton title={[road, near].filter(Boolean).join(", ")} path={`/?r=${road ?? ALL_STATE}&b=${encodeURIComponent(v.id)}`} />
      </div>
    </article>
  );
}
