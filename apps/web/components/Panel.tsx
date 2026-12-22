"use client";

import { useEffect, useMemo, useState } from "react";
import { RULES, isCroatianHoliday, localParts, median, type MeteoStation, type PublicEvent, type SegmentFile, type SegmentNow } from "@puls/shared";
import { load, type Segment } from "../lib/data";
import { arrow, date, minutes, num, pct, time } from "../lib/format";
import { useLang } from "../lib/i18n";
import type { LiveValue } from "../lib/live";
import { colorFor, SCALES } from "../lib/scale";
import { Heatmap, Plot, PlotFigure } from "./Charts";

type Props = {
  segment: Segment;
  now: SegmentNow | undefined;
  live: LiveValue | undefined;
  hourUtc: string | null;
  events: PublicEvent[];
  meteo: MeteoStation[];
  onClose: () => void;
  onCompare: (id: string) => void;
};

/** Gusts from which HAC usually starts restricting high-sided vehicles. */
const STRONG_GUST_KMH = 60;

export function segmentName(s: Segment): string {
  const p = s.properties;
  return `${p.road} ${titleCase(p.fromJunction)} ${arrow("increasing")} ${titleCase(p.toJunction)}`;
}

export function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/(^|[\s.\-(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
    .replace(/\bGp\b/, "GP");
}

export function Panel({ segment, now, live, hourUtc, events, meteo, onClose, onCompare }: Props) {
  const { t, lang } = useLang();
  const [file, setFile] = useState<SegmentFile | null | undefined>(undefined);
  const p = segment.properties;
  useEffect(() => {
    setFile(undefined);
    load.segment(segment.id).then(setFile);
  }, [segment.id]);

  const vph = live?.vph ?? now?.vph ?? null;
  const speed = live?.speed ?? now?.speed ?? null;
  const lp = hourUtc ? localParts(hourUtc) : localParts(new Date());
  const todayWd = localParts(new Date()).weekday;
  const maxGust = Math.max(0, ...meteo.map((m) => m.windGustKmh ?? 0));

  return (
    <aside className="panel" aria-labelledby="panel-title">
      <div className="panel-head">
        <div>
          <div className="road-badge">{p.road}</div>
          <h2 id="panel-title">
            {titleCase(p.fromJunction)} <span aria-hidden>→</span>
            <span className="sr-only"> – </span> {titleCase(p.toJunction)}
          </h2>
          <p className="muted">
            {num(p.lengthKm, lang, 1)} km · {p.sensorIds.length ? t.sensors(p.sensorIds.length, p.sections.length) : t.noSensors}
          </p>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label={t.close} title={t.close}>
          ✕
        </button>
      </div>

      <section className="now-grid" aria-label={t.current}>
        <Stat label={t.m_vph} value={num(vph, lang)} unit={t.unitVph} color={colorFor("vph", vph)} />
        <Stat label={t.m_speed} value={num(speed, lang)} unit={t.unitKmh} color={colorFor("speed", speed)} />
        <Stat
          label={t.m_dev}
          value={pct(now?.dev ?? null, lang, true)}
          unit=""
          color={colorFor("dev", now?.dev ?? null)}
          note={now?.typVph != null ? `${t.typical}: ${num(now.typVph, lang)} ${t.unitVph}` : t.insufficient}
        />
        <Stat label={t.heavy} value={pct(now?.heavy ?? null, lang)} unit="" />
      </section>
      <p className="muted small">
        {live ? (
          <>
            <span className="badge live">{t.liveBadge}</span> {t.lastMeasured}: {time(live.atUtc, lang, true)}
          </>
        ) : (
          <>
            <span className="badge">{t.hourBadge}</span> {hourUtc ? `${time(hourUtc, lang, true)}–${time(new Date(Date.parse(hourUtc) + 3_600_000).toISOString(), lang)}` : t.noData}
          </>
        )}
      </p>

      {meteo.length > 0 && (
        <section>
          <h3>{t.layerMeteo}</h3>
          {meteo.map((m) => (
            <p key={m.id} className="small">
              <strong>{titleCase(m.name?.split(":").pop() ?? m.id)}</strong> ({time(m.hourUtc, lang)}): {t.wind} {num(m.windSpeedKmh, lang)} km/h, {t.gust} {num(m.windGustKmh, lang)} km/h · {t.temp}{" "}
              {num(m.airTemperatureC, lang, 1)} °C · {t.roadTemp} {num(m.roadSurfaceTemperatureC, lang, 1)} °C
              {m.visibilityM !== null && m.visibilityM < 1000 ? ` · ${t.visibility} ${num(m.visibilityM, lang)} m` : ""}
            </p>
          ))}
          {maxGust >= STRONG_GUST_KMH && <p className="small warn">{t.windWarning}</p>}
        </section>
      )}

      {events.length > 0 && (
        <section>
          <h3>{t.events}</h3>
          <ul className="event-list">
            {events.map((e) => (
              <EventItem key={e.id} e={e} />
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3>{t.travelTime}</h3>
        <div className="now-grid">
          <Stat label={t.current} value={minutes(now?.travelS, lang)} unit="" />
          <Stat label={t.freeFlow} value={minutes(now?.freeFlowS ?? null, lang)} unit="" note={now?.freeFlowS == null ? t.notEnoughDays(file?.window.days ?? 0, RULES.minDaysForFreeFlow) : undefined} />
          <Stat label={t.delay} value={minutes(now?.delayS ?? null, lang)} unit="" color={colorFor("delay", now?.delayS ?? null)} />
          <Stat label={t.hacExpected} value={minutes(now?.hacExpectedS ?? null, lang)} unit="" />
        </div>
        {file && <BestDeparture file={file} weekday={todayWd} />}
      </section>

      {file === undefined && <p className="muted">{t.loading}</p>}
      {file === null && <p className="muted">{t.loadFailed}</p>}
      {file && <SegmentCharts file={file} segment={segment} weekday={lp.weekday} />}

      <div className="panel-actions">
        {file && (
          <button className="btn" onClick={() => downloadCsv(segment, file)}>
            {t.downloadCsv}
          </button>
        )}
        <button className="btn" onClick={() => onCompare(segment.id)}>
          {t.compare}
        </button>
      </div>
    </aside>
  );
}

function Stat({ label, value, unit, color, note }: { label: string; value: string; unit: string; color?: string; note?: string }) {
  return (
    <div className="stat">
      <div className="stat-label">
        {color && <span className="swatch" style={{ background: color }} aria-hidden />}
        {label}
      </div>
      <div className="stat-value">
        {value} {value !== "–" && unit && <span className="unit">{unit}</span>}
      </div>
      {note && <div className="stat-note">{note}</div>}
    </div>
  );
}

export function EventItem({ e }: { e: PublicEvent }) {
  const { t, lang } = useLang();
  const text = (lang === "en" ? e.description.en : e.description.hr) ?? e.description.hr ?? e.description.en ?? "";
  return (
    <li className={`event event-${e.type}`}>
      <div className="event-type">{t.eventType[e.type]}</div>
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
  if (!day) return <p className="muted small">{t.bestDeparture}: {t.notEnoughDays(file.window.days, RULES.minDaysForFreeFlow)}</p>;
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
              make={(width) =>
                Plot.plot({
                  width,
                  height: 180,
                  marginLeft: 44,
                  y: { label: t.unitVph, grid: true, zero: true, tickFormat: (v: number) => num(v, lang) },
                  x: { type: "time", label: null, tickFormat: (d: Date) => d.toLocaleTimeString(lang === "en" ? "en-GB" : "hr-HR", { ...tz, hour: "2-digit" }) },
                  marks: [
                    Plot.areaY(last24, { x: "x", y1: "lo", y2: "hi", fill: "#9aa3ab", fillOpacity: 0.25 }),
                    Plot.lineY(last24, { x: "x", y: "m", stroke: "#6b7680", strokeDasharray: "4,3" }),
                    Plot.lineY(last24, { x: "x", y: "vph", stroke: "#2a5f9e", strokeWidth: 2 }),
                    Plot.tip(last24, Plot.pointerX({ x: "x", y: "vph", title: (d: (typeof last24)[number]) => `${d.x.toLocaleTimeString(lang, { ...tz, hour: "2-digit", minute: "2-digit" })}\n${num(d.vph, lang)} ${t.unitVph}\n${t.typical}: ${num(d.m, lang)}` })),
                  ],
                })
              }
            />
          )}
          {last24.some((r) => r.speed !== null) && (
            <PlotFigure
              label={t.m_speed}
              deps={[file, lang]}
              make={(width) =>
                Plot.plot({
                  width,
                  height: 110,
                  marginLeft: 44,
                  y: { label: t.unitKmh, grid: true, domain: [0, 140], tickFormat: (v: number) => num(v, lang) },
                  x: { type: "time", label: null, tickFormat: (d: Date) => d.toLocaleTimeString(lang === "en" ? "en-GB" : "hr-HR", { ...tz, hour: "2-digit" }) },
                  marks: [
                    Plot.ruleY([SCALES.speed.stops[2]!], { stroke: "#e67e22", strokeDasharray: "2,3" }),
                    Plot.lineY(last24, { x: "x", y: "speed", stroke: "#1b7f79", strokeWidth: 2 }),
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
                make={(width) =>
                  Plot.plot({
                    width,
                    height: 160,
                    marginLeft: 44,
                    y: { label: t.unitVph, grid: true, zero: true, tickFormat: (v: number) => num(v, lang) },
                    x: { type: "time", label: null, tickFormat: (d: Date) => d.toLocaleDateString(lang === "en" ? "en-GB" : "hr-HR", { weekday: "short", day: "numeric" }) },
                    marks: [
                      Plot.areaY(forecast, { x: "x", y1: "lo", y2: "hi", fill: "#6fb0cf", fillOpacity: 0.3 }),
                      Plot.lineY(forecast, { x: "x", y: "m", stroke: "#2a5f9e" }),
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
            make={(width) =>
              Plot.plot({
                width,
                height: 130,
                marginLeft: 50,
                y: { label: null, grid: true, tickFormat: (v: number) => num(v, lang) },
                x: { type: "band", label: null, tickFormat: (d: string) => d.slice(8), ticks: daily.filter((_, i) => i % 7 === 0).map((d) => d.date) },
                marks: [Plot.barY(daily, { x: "date", y: "vehicles", fill: "#3d88b8", title: (d: (typeof daily)[number]) => `${date(d.date, lang, true)}: ${num(d.vehicles, lang)}` })],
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
