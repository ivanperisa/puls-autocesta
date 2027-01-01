"use client";

import { ChartBones } from "./Skeleton";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { RULES, type Camera, isCroatianHoliday, localParts, median, type MeteoStation, type PublicEvent, type RestArea, type RevenueFile, type SegmentFile, type SegmentNow } from "@puls/shared";
import { load, type Segment, type TruckPark } from "../lib/data";
import { arrow, date, euros, minutes, num, pct, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import type { LiveValue } from "../lib/live";
import { colorFor } from "../lib/scale";
import { Heatmap, Plot, PlotFigure } from "./Charts";
import type { SegmentSigns, Weather } from "../lib/conditions";
import { Meter, SignSummary, WeatherTiles } from "./Conditions";
import { Cameras } from "./Cameras";
import { eventKind } from "../lib/events";
import { Icon } from "./Icons";
import { ShareButton } from "./Share";

type Props = {
  segment: Segment;
  now: SegmentNow | undefined;
  live: LiveValue | undefined;
  hourUtc: string | null;
  events: PublicEvent[];
  weather: { station: Weather; km: number; gust: number } | null;
  signs: SegmentSigns | undefined;
  restAreas: RestArea[];
  cameras: Camera[];
  onCamera: (id: string) => void;
  trucks: TruckPark[];
  opposite: Segment | null;
  onSelect: (id: string) => void;
  onClose: () => void;
  onCompare: (id: string) => void;
};

/** Top of the speed ruler: just above the 130 km/h general limit. */
const SPEED_SCALE_KMH = 150;
/** Before this the "record" is just the last few hours. */
const RECORD_MIN_DAYS = 3;

export function segmentName(s: Segment): string {
  const p = s.properties;
  return `${p.road} ${titleCase(p.fromJunction)} ${arrow("increasing")} ${titleCase(p.toJunction)}`;
}

/** "MS5_IVR:5001:Lipovljani - Nova Gradiška:Đakovo" → the stretch; the last part is the maintenance unit. */
export function stationName(s: Pick<MeteoStation, "id" | "name">): string {
  const parts = s.name?.split(":") ?? [];
  return (parts.length >= 4 ? parts[2]! : (parts.at(-1) ?? s.id)).trim();
}

export function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/(^|[\s.\-(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
    .replace(/\bGp\b/, "GP");
}

export function Panel({ segment, now, live, hourUtc, events, weather, signs, restAreas, cameras, onCamera, trucks, opposite, onSelect, onClose, onCompare }: Props) {
  const { t, lang } = useLang();
  const [file, setFile] = useState<SegmentFile | null | undefined>(undefined);
  const [revenue, setRevenue] = useState<RevenueFile | null>(null);
  const p = segment.properties;
  const earned = revenue?.segments.find((s) => s.id === segment.id);
  useEffect(() => {
    load.revenue().then(setRevenue);
  }, []);
  useEffect(() => {
    setFile(undefined);
    load.segment(segment.id).then(setFile);
  }, [segment.id]);

  const vph = live?.vph ?? now?.vph ?? null;
  const speed = live?.speed ?? now?.speed ?? null;
  const speedFromTravel = live?.speed == null && now?.speedFrom === "travelTime";
  const lp = hourUtc ? localParts(hourUtc) : localParts(new Date());
  const todayWd = localParts(new Date()).weekday;
  const open = events.filter((e) => e.endedAtUtc === null);
  const ended = events.filter((e) => e.endedAtUtc !== null);
  const days = file?.window.days ?? 0;
  const record = days >= RECORD_MIN_DAYS ? Math.max(file?.records.busiestHour?.vph ?? 0, vph ?? 0) || null : null;
  const listed = restAreas.map((a) => a.updatedAtUtc).filter((d): d is string => !!d).sort()[0];

  return (
    <article className="panel" aria-labelledby="panel-title">
      <div data-peek>
        <div className="panel-head" data-grab>
          <button className="icon-btn" onClick={onClose} aria-label={t.back} title={t.back}>
            <Icon name="back" />
          </button>
          <h2 id="panel-title">
            <span className="shield">{p.road}</span> {titleCase(p.fromJunction)} <span aria-hidden>→</span>
            <span className="sr-only"> – </span> {titleCase(p.toJunction)}
          </h2>
          {opposite && (
            <button className="icon-btn swap" onClick={() => onSelect(opposite.id)} aria-label={t.oppositeWay} title={t.oppositeWay}>
              <Icon name="swap" />
            </button>
          )}
        </div>
        <div className="figures peek-figures">
          {(speed !== null || p.sensorIds.length > 0) && <Figure value={num(speed, lang)} unit={t.unitKmh} label={speedFromTravel ? t.speedFromTravel : t.m_speed}>
            <Meter value={speed} max={SPEED_SCALE_KMH} colour={colorFor("speed", speed)} />
          </Figure>}
          {(vph !== null || p.sensorIds.length > 0) && <Figure value={num(vph, lang)} unit={t.unitVph} label={vph === null && p.sensorIds.length > 0 ? t.countersSilent : record !== null ? `${t.m_vph}, ${t.record(num(record, lang))}` : t.m_vph}>
            {record !== null && vph !== null && <Meter value={vph} max={record} colour="var(--ink)" />}
          </Figure>}
          {now?.travelS != null && (
            <div className="figure">
              <div className="figure-value">{minutes(now.travelS, lang)}</div>
              <div className={(now.delayS ?? 0) >= LATE_S ? "small warn-text" : "muted small"}>{(now.delayS ?? 0) >= LATE_S ? t.routeDelay(minutes(now.delayS!, lang)) : t.m_travel}</div>
            </div>
          )}
        </div>
        <PeekEvent events={open} />
      </div>

      {signs && <SignSummary signs={signs} />}

      <dl className="facts">
        {now?.hacExpectedS != null && <Fact label={t.travelExpected} value={minutes(now.hacExpectedS, lang)} />}
        {now?.delayS != null && <Fact label={t.delay} value={minutes(now.delayS, lang)} note={`${t.freeFlow} ${minutes(now.freeFlowS, lang)}`} />}
        {now?.dev != null && <Fact label={t.m_dev} value={pct(now.dev, lang, true)} note={`${t.typical} ${num(now.typVph, lang)} ${t.unitVph}`} />}
        {now?.heavy != null && <Fact label={t.heavy} value={pct(now.heavy, lang)} />}
        {earned && revenue?.date && <Fact label={t.revenue} value={`${earned.filled ? "≈ " : ""}${euros(earned.eur, lang)}`} note={t.revenueFact(date(revenue.date, lang))} />}
        <Fact label={t.length} value={`${num(p.lengthKm, lang, 1)} km`} note={p.sensorIds.length ? t.sensors(p.sensorIds.length, p.sections.length) : t.noSensors} />
      </dl>
      <p className="muted small">
        {live
          ? `${t.lastMeasured} ${time(live.atUtc, lang)}.`
          : hourUtc
            ? `${t.hourBadge}: ${time(hourUtc, lang, true)}–${time(new Date(Date.parse(hourUtc) + 3_600_000).toISOString(), lang)}.`
            : t.noData}
        {file && (p.sensorIds.length > 0 || now?.travelS != null) && days < RULES.minDaysForFreeFlow ? ` ${t.collecting(days, RULES.minDaysForFreeFlow)}` : ""}
      </p>

      {open.length > 0 && (
        <section>
          <h3>{t.events}</h3>
          <ul className="event-list">
            {open.map((e) => (
              <EventItem key={e.id} e={e} />
            ))}
          </ul>
        </section>
      )}

      <Cameras cameras={cameras} title={t.cameras} onOpen={onCamera} />

      {weather && <WeatherTiles {...weather} />}

      <TruckList trucks={trucks} />

      {restAreas.length > 0 && (
        <section>
          <h3>{t.restAreas}</h3>
          <ul className="rest-list">
            {restAreas.map((a) => (
              <li key={a.id}>
                <strong>{a.name}</strong>
                {a.facilities.includes("electricChargingStation") && (
                  <span className="charger">
                    <Icon name="bolt" size={16} />
                    {t.facility.electricChargingStation}
                  </span>
                )}
                <div className="muted small">{facilityList(a, t.facility)}</div>
              </li>
            ))}
          </ul>
          {listed && <p className="muted small">{t.restSource(date(listed.slice(0, 10), lang))}</p>}
        </section>
      )}

      {file && file.bestDeparture.length > 0 && <BestDeparture file={file} weekday={todayWd} />}

      {file === undefined && <ChartBones />}
      {file === null && <p className="muted">{t.loadFailed}</p>}
      {file && <SegmentCharts file={file} segment={segment} weekday={lp.weekday} />}

      {ended.length > 0 && (
        <details className="more">
          <summary>{t.endedEvents(ended.length)}</summary>
          <ul className="event-list">
            {ended.map((e) => (
              <EventItem key={e.id} e={e} />
            ))}
          </ul>
        </details>
      )}

      <div className="panel-actions">
        {file && (
          <button className="btn" onClick={() => downloadCsv(segment, file)}>
            {t.downloadCsv}
          </button>
        )}
        <ShareButton title={`${p.road} ${titleCase(p.fromJunction)} – ${titleCase(p.toJunction)}`} path={`/?s=${encodeURIComponent(segment.id)}`} />
        <button className="btn" onClick={() => onCompare(segment.id)}>
          {t.compare}
        </button>
      </div>
    </article>
  );
}

/** From here on a delay on one segment is worth a colour. */
const LATE_S = 60;
const WEIGHT = ["closure", "accident", "roadworks"];
/** The gravest thing on the road in one line, seen without opening the sheet. */
export function PeekEvent({ events }: { events: PublicEvent[] }) {
  const { t, lang } = useLang();
  const [e, ...rest] = [...events].sort((a, b) => ((x, y) => (x < 0 ? 9 : x) - (y < 0 ? 9 : y))(WEIGHT.indexOf(eventKind(a)), WEIGHT.indexOf(eventKind(b))));
  if (!e) return null;
  return (
    <p className="peek-event small">
      <strong className={`type-${eventKind(e)}`}>{t.eventType[eventKind(e)]}</strong>
      <span>{(lang === "en" ? e.description.en : null) ?? e.description.hr ?? ""}</span>
      {rest.length > 0 && <b>{t.more(rest.length)}</b>}
    </p>
  );
}

export function Figure({ value, unit, label, children }: { value: string; unit: string; label: string; children?: ReactNode }) {
  return (
    <div className="figure">
      <div className="figure-value">
        {value} {value !== "–" && <span className="unit">{unit}</span>}
      </div>
      {children}
      <div className="muted small">{label}</div>
    </div>
  );
}

/** What a rest area offers, in words; the charger has its own mark. */
export function facilityList(a: RestArea, names: Record<string, string>): string {
  return a.facilities.flatMap((f) => (f === "electricChargingStation" ? [] : (names[f] ?? []))).join(", ");
}

export const truckFacilities = (p: TruckPark, names: Record<string, string>) => p.has.flatMap((h) => names[h] ?? []).join(", ");

export function TruckList({ trucks }: { trucks: TruckPark[] }) {
  const { t } = useLang();
  if (trucks.length === 0) return null;
  return (
    <details className="more">
      <summary>
        {t.trucks} <span className="muted count">{trucks.length}</span>
      </summary>
      <ul className="rest-list">
        {trucks.map((p) => (
          <li key={`${p.name}${p.lat}`}>
            <strong>{p.name}</strong>
            <div className="muted small">
              {t.truckSpaces(p.spaces)}, {truckFacilities(p, t.truckHas)}
            </div>
          </li>
        ))}
      </ul>
      <p className="muted small">{t.truckSource}</p>
    </details>
  );
}

function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {value}
        {note && <span className="muted small">{note}</span>}
      </dd>
    </div>
  );
}

export function EventItem({ e }: { e: PublicEvent }) {
  const { t, lang } = useLang();
  const text = (lang === "en" ? e.description.en : e.description.hr) ?? e.description.hr ?? e.description.en ?? "";
  return (
    <li className={`event event-${e.type}`}>
      <div className="event-type">{t.eventType[eventKind(e)]}</div>
      <div>{text}</div>
      <div className="muted small">
        {t.eventStarted}: {time(e.startedAtUtc, lang, true)}
        {e.endedAtUtc ? ` · ${t.eventEnded}: ${time(e.endedAtUtc, lang, true)}` : e.plannedEndUtc ? ` · ${t.eventEnds}: ${time(e.plannedEndUtc, lang, true)}` : ""}
      </div>
      {e.impact && e.impact.dev !== null && <div className="muted small">{t.eventImpact(pct(e.impact.dev, lang, true), e.impact.hours)}</div>}
    </li>
  );
}

function BestDeparture({ file, weekday }: { file: SegmentFile; weekday: number }) {
  const { t, lang } = useLang();
  const day = file.bestDeparture.find((d) => d.weekday === weekday);
  if (!day) return null;
  return (
    <p className="small">
      <strong>{t.bestDeparture}.</strong> {t.bestDepartureText(t.weekdaysLong[weekday]!)}{" "}
      {day.hours.map((h) => `${h.hour}:00 (+${minutes(h.delayS, lang)})`).join(", ")}
    </p>
  );
}

function SegmentCharts({ file, segment, weekday }: { file: SegmentFile; segment: Segment; weekday: number }) {
  const { t, lang } = useLang();
  const last24 = useMemo(() => {
    const from = Date.now() - 25 * 3_600_000;
    return file.recent
      .filter((r) => Date.parse(r.h) >= from)
      .map((r) => {
        const lp = localParts(r.h);
        const c = file.typical.vph[lp.weekday]![lp.hour]!;
        return { x: new Date(r.h), vph: r.vph, speed: r.speed, m: c.m, lo: c.lo, hi: c.hi };
      });
  }, [file]);
  const hasTypical = last24.some((r) => r.m !== null);
  const forecast = useMemo(
    () =>
      file.forecast.flatMap((d) =>
        d.hours.map((c, h) => ({ x: new Date(`${d.date}T${String(h).padStart(2, "0")}:00:00`), m: c.m, lo: c.lo, hi: c.hi, holiday: d.holidays.length > 0 })),
      ),
    [file],
  );
  const hasForecast = forecast.some((f) => f.m !== null);
  const daily = file.daily.filter((d) => d.vehicles !== null).slice(-42);
  const tz = { timeZone: "Europe/Zagreb" } as const;
  const hasSensors = segment.properties.sensorIds.length > 0;

  return (
    <>
      {hasSensors && (
        <section>
          <h3>{hasTypical ? t.todayVsTypical : t.last24}</h3>
          {last24.length === 0 ? (
            <p className="muted">{t.noData}</p>
          ) : (
            <PlotFigure
              label={t.last24}
              deps={[file, lang]}
              points={last24.map((r) => ({ x: r.x, text: `${time(r.x.toISOString(), lang)}, ${num(r.vph, lang)} ${t.unitVph}${r.m !== null ? `, ${t.typical} ${num(r.m, lang)}` : ""}` }))}
              make={(width) =>
                Plot.plot({
                  width,
                  height: 180,
                  marginLeft: 44,
                  y: { label: t.unitVph, grid: true, zero: true, tickFormat: (v: number) => num(v, lang) },
                  x: { type: "time", label: null, tickFormat: (d: Date) => d.toLocaleTimeString(lang === "en" ? "en-GB" : "hr-HR", { ...tz, hour: "2-digit" }) },
                  marks: [
                    Plot.areaY(last24, { x: "x", y1: "lo", y2: "hi", fill: "#9aa3ab", fillOpacity: 0.25 }),
                    Plot.lineY(last24, { x: "x", y: "m", stroke: "var(--muted)", strokeDasharray: "4,3" }),
                    Plot.areaY(last24, { x: "x", y: "vph", fill: "var(--bar)", fillOpacity: 0.12, curve: "monotone-x" }),
                    Plot.lineY(last24, { x: "x", y: "vph", stroke: "var(--bar)", strokeWidth: 2.5, curve: "monotone-x" }),
                  ],
                })
              }
            />
          )}
          {last24.some((r) => r.speed !== null) && (
            <PlotFigure
              label={t.m_speed}
              deps={[file, lang]}
              points={last24.map((r) => ({ x: r.x, text: `${time(r.x.toISOString(), lang)}, ${num(r.speed, lang)} ${t.unitKmh}` }))}
              make={(width) =>
                Plot.plot({
                  width,
                  height: 110,
                  marginLeft: 44,
                  color: { type: "identity" },
                  y: { label: t.unitKmh, grid: true, ticks: 4, domain: [0, 150], tickFormat: (v: number) => num(v, lang) },
                  x: { type: "time", label: null, tickFormat: (d: Date) => d.toLocaleTimeString(lang === "en" ? "en-GB" : "hr-HR", { ...tz, hour: "2-digit" }) },
                  marks: [
                    Plot.lineY(last24, { x: "x", y: "speed", z: null, stroke: (d: (typeof last24)[number]) => colorFor("speed", d.speed), strokeWidth: 4, strokeLinecap: "round" }),
                  ],
                })
              }
            />
          )}
          {!hasTypical && <p className="muted small">{t.notEnoughDays(file.window.days, RULES.minDaysForTypical)}</p>}
        </section>
      )}

      {hasSensors && (
        <section>
          <h3>{t.heatmap}</h3>
          {file.window.days >= RULES.minDaysForTypical ? (
            <>
              <Heatmap grid={file.typical.vph} weekdays={t.weekdays} lang={lang} unit={t.unitVph} />
              <p className="muted small">
                {t.heatmapNote}. {t.window(date(file.window.from, lang), date(file.window.to, lang), file.window.days)}
              </p>
            </>
          ) : (
            <p className="muted">{t.notEnoughDays(file.window.days, RULES.minDaysForTypical)}</p>
          )}
        </section>
      )}

      {hasSensors && (
        <section>
          <h3>{t.forecast}</h3>
          {hasForecast ? (
            <>
              <PlotFigure
                label={t.forecast}
                deps={[file, lang]}
                start={0}
                points={forecast.map((r) => ({ x: r.x, text: `${r.x.toLocaleString(lang === "en" ? "en-GB" : "hr-HR", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}, ${num(r.m, lang)} ${t.unitVph}` }))}
                make={(width) =>
                  Plot.plot({
                    width,
                    height: 160,
                    marginLeft: 44,
                    y: { label: t.unitVph, grid: true, zero: true, tickFormat: (v: number) => num(v, lang) },
                    x: { type: "time", label: null, tickFormat: (d: Date) => d.toLocaleDateString(lang === "en" ? "en-GB" : "hr-HR", { weekday: "short", day: "numeric" }) },
                    marks: [
                      Plot.areaY(forecast, { x: "x", y1: "lo", y2: "hi", fill: "#6fb0cf", fillOpacity: 0.3 }),
                      Plot.lineY(forecast, { x: "x", y: "m", stroke: "var(--c1)" }),
                    ],
                  })
                }
              />
              <p className="muted small">
                {t.forecastNote}
                {file.forecast.some((d) => d.holidays.length) && (
                  <>
                    {" "}
                    {file.forecast
                      .filter((d) => d.holidays.length)
                      .map((d) => `${date(d.date, lang, true)}: ${d.holidays.join(", ")}`)
                      .join("; ")}
                  </>
                )}
              </p>
            </>
          ) : (
            <p className="muted">{t.notEnoughDays(file.window.days, RULES.minDaysForTypical)}</p>
          )}
        </section>
      )}

      <DayTypes file={file} />

      {daily.length > 0 && (
        <section>
          <h3>{t.daily}</h3>
          <PlotFigure
            label={t.daily}
            deps={[file, lang]}
            points={daily.map((d) => ({ x: d.date, text: `${date(d.date, lang, true)}, ${num(d.vehicles, lang)}` }))}
            make={(width) =>
              Plot.plot({
                width,
                height: 130,
                marginLeft: 50,
                y: { label: null, grid: true, tickFormat: (v: number) => num(v, lang) },
                x: { type: "band", label: null, tickFormat: (d: string) => d.slice(8), ticks: daily.filter((_, i) => i % 7 === 0).map((d) => d.date) },
                marks: [Plot.barY(daily, { x: "date", y: "vehicles", fill: "var(--c1)" })],
              })
            }
          />
        </section>
      )}

      {hasSensors && (
        <section>
          <h3>{t.records}</h3>
          <dl className="records">
            <dt>{t.busiestHour}</dt>
            <dd>{file.records.busiestHour ? `${num(file.records.busiestHour.vph, lang)} ${t.unitVph}, ${time(file.records.busiestHour.h, lang, true)}` : "–"}</dd>
            <dt>{t.busiestDay}</dt>
            <dd>{file.records.busiestDay ? `${num(file.records.busiestDay.vehicles, lang)}, ${date(file.records.busiestDay.date, lang)}` : "–"}</dd>
            <dt>{t.slowestHour}</dt>
            <dd>{file.records.slowestHour ? `${num(file.records.slowestHour.speed, lang)} ${t.unitKmh}, ${time(file.records.slowestHour.h, lang, true)}` : "–"}</dd>
          </dl>
          {file.firstDataUtc && <p className="muted small">{t.since(date(file.firstDataUtc.slice(0, 10), lang))}</p>}
        </section>
      )}
    </>
  );
}

/** Median vehicles per day on working days, weekends and Croatian holidays. */
function DayTypes({ file }: { file: SegmentFile }) {
  const { t, lang } = useLang();
  const groups: Record<"work" | "weekend" | "holiday", number[]> = { work: [], weekend: [], holiday: [] };
  for (const d of file.daily) {
    if (d.vehicles === null) continue;
    const wd = new Date(`${d.date}T12:00:00Z`).getUTCDay();
    groups[isCroatianHoliday(d.date) ? "holiday" : wd === 0 || wd === 6 ? "weekend" : "work"].push(d.vehicles);
  }
  if (groups.work.length < 3 || groups.weekend.length < 2) return null;
  const base = median(groups.work)!;
  const row = (label: string, xs: number[]) => {
    const m = median(xs);
    return (
      <tr key={label}>
        <th scope="row">{label}</th>
        <td>{m === null ? "–" : num(m, lang)}</td>
        <td>{m === null || label === t.workdays ? "" : pct(m / base - 1, lang, true)}</td>
        <td className="muted">{xs.length}</td>
      </tr>
    );
  };
  return (
    <section>
      <h3>{t.dayTypes}</h3>
      <table className="day-types">
        <thead>
          <tr>
            <th />
            <th scope="col">{t.vehiclesPerDay}</th>
            <th scope="col">{t.vsWorkdays}</th>
            <th scope="col">{t.days}</th>
          </tr>
        </thead>
        <tbody>
          {row(t.workdays, groups.work)}
          {row(t.weekends, groups.weekend)}
          {row(t.holidays, groups.holiday)}
        </tbody>
      </table>
    </section>
  );
}

function downloadCsv(segment: Segment, file: SegmentFile) {
  const rows = [
    "type,time_utc,vehicles_per_hour,speed_kmh,heavy_share,travel_time_s",
    ...file.recent.map((r) => ["hour", r.h, r.vph ?? "", r.speed ?? "", r.heavy ?? "", r.travelS ?? ""].join(",")),
    ...file.daily.map((d) => ["day", d.date, d.vehicles ?? "", d.speed ?? "", d.heavy ?? "", ""].join(",")),
  ];
  const blob = new Blob([`# ${segment.id} – izvor: Nacionalna pristupna točka RH (promet-info.hr), HAC\n${rows.join("\n")}\n`], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${segment.id}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
