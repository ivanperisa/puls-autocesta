import {
  RULES,
  addDays,
  deviation,
  delaySeconds,
  freeFlowSeconds,
  holidaysOn,
  isCroatianHoliday,
  localParts,
  quantile,
  typicalValue,
  utcHoursOfLocalDate,
  type Cell,
  type DayFile,
  type DayTotal,
  type ForecastAccuracyFile,
  type ForecastDay,
  type Grid,
  type HourlyTraffic,
  type LatLon,
  type MeasurementSite,
  type MeteoFile,
  type NowFile,
  type ParkingSite,
  type PredefinedLocation,
  type PublicEvent,
  type CameraPlace,
  type CamerasFile,
  type RankingsFile,
  type RevenueDayFile,
  type RevenueFile,
  type RestAreasFile,
  type SignPlace,
  type SignSite,
  type SignsFile,
  type RoadEvent,
  type SeasonFile,
  type SegmentFile,
  type SegmentNow,
  type TollFile,
} from "@puls/shared";
import { selectCameras, type CameraViews, type PictureTime } from "./cameras";
import { CONCESSION_ROADS } from "./concessions";
import { distanceM, pointToLineM } from "./geometry";
import type { TravelTimeHour, WeatherHour } from "./hourly";
import type { Network, SegmentFeature } from "./network";
import { MIN_HOURS, badLengthCounters, revenueFile, segmentRevenue, segmentTolls, type RevenueStore } from "./revenue";
import { getJson, getJsonGz, putJson, putJsonGz, type Store } from "./store";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** Local days behind "typical" values (the plan: 8 weeks). */
export const WINDOW_DAYS = RULES.typicalWindowWeeks * 7;
const RECENT_HOURS = 48;
const EVENT_KEEP_DAYS = 7;
const FORECAST_DAYS = 7;
const TOP = 10;
/** Coastal motorways and the direction that heads to the sea. */
export const TO_SEA: { road: string; toSea: "increasing" | "decreasing" }[] = [
  { road: "A1", toSea: "increasing" },
  { road: "A6", toSea: "increasing" },
];

type SegRow = HourlyTraffic & { sections?: number };

export type PublishOptions = {
  raw: Store;
  pub: Store;
  now: Date;
  network: Network;
  /** Sites that no feed table lists (A2). */
  extraSites?: readonly MeasurementSite[];
  cameraViews?: CameraViews;
  pictureTime?: PictureTime;
  log?: (msg: string) => void;
};

type Meta = { firstDataUtc: string | null };
type DailyStore = { version: 1; segments: Record<string, Record<string, DayTotal>> };
type RecordsStore = {
  version: 1;
  segments: Record<string, { busiestHour: { h: string; vph: number } | null; slowestHour: { h: string; speed: number } | null }>;
};
type ForecastSnapshot = { version: 1; issued: string; segments: Record<string, Record<string, (number | null)[]>> };

const r0 = (v: number | null) => (v === null ? null : Math.round(v));
const r1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
const r3 = (v: number | null) => (v === null ? null : Math.round(v * 1000) / 1000);

async function loadDays<T>(raw: Store, source: string, fromMs: number, toMs: number): Promise<T[]> {
  const out: T[] = [];
  for (let t = Date.parse(new Date(fromMs).toISOString().slice(0, 10)); t <= toMs; t += DAY_MS) {
    const d = new Date(t).toISOString().slice(0, 10);
    const f = await getJsonGz<{ rows: T[] }>(raw, `hourly/${source}/${d}.json.gz`);
    if (f) out.push(...f.rows);
  }
  return out;
}

function index<T extends { hourUtc: string }>(rows: readonly T[], id: (r: T) => string): Map<string, Map<string, T>> {
  const m = new Map<string, Map<string, T>>();
  for (const r of rows) {
    const k = id(r);
    (m.get(k) ?? m.set(k, new Map()).get(k)!).set(r.hourUtc, r);
  }
  return m;
}

/** 7 × 24 grid from (weekday, hour) → values. */
function grid(values: Map<number, number[]>): Grid {
  const g: Grid = [];
  for (let wd = 0; wd < 7; wd++) {
    const row: Cell[] = [];
    for (let h = 0; h < 24; h++) {
      const t = typicalValue(values.get(wd * 24 + h) ?? []);
      row.push({ m: r1(t.median), lo: r1(t.p25), hi: r1(t.p75), n: t.days });
    }
    g.push(row);
  }
  return g;
}

function push(m: Map<number, number[]>, k: number, v: number | null) {
  if (v === null) return;
  (m.get(k) ?? m.set(k, []).get(k)!).push(v);
}

/** Hours before this were first stored with "1 km/h" error codes counted as speeds. */
const SPEED_FIX_UTC = "2026-12-22T08:00:00.000Z";

/** Mean speed over a segment from HAC's travel time; null when missing or impossible. */
export function travelSpeed(lengthKm: number, travelTimeS: number | null): number | null {
  if (!travelTimeS) return null;
  const v = lengthKm / (travelTimeS / 3600);
  return v >= 2 && v <= 160 ? Math.round(v) : null;
}

export async function publishStats(opts: PublishOptions): Promise<void> {
  const { raw, pub, now, network } = opts;
  const log = opts.log ?? (() => {});
  const nowMs = now.getTime();
  const today = localParts(now).date;
  const windowFrom = addDays(today, -WINDOW_DAYS);
  const windowTo = addDays(today, -1);
  const loadFrom = Date.parse(`${windowFrom}T00:00:00Z`) - DAY_MS;

  const segRows = await loadDays<SegRow>(raw, "segments", loadFrom, nowMs);
  const ttRows = await loadDays<TravelTimeHour>(raw, "travelTimes", loadFrom, nowMs);
  const bySeg = index(segRows, (r) => r.segmentId);
  const byLoc = index(ttRows, (r) => r.locationId);
  const features = network.features.filter((f) => !f.properties.composite);
  for (const id of badLengthCounters(features, (id) => bySeg.get(id)?.values() ?? [])) for (const r of bySeg.get(id)!.values()) r.heavyVehicleShare = null;

  // First hour with data, kept once found (records and rankings name it).
  const meta = (await getJsonGz<Meta>(raw, "stats/meta.json.gz")) ?? { firstDataUtc: null };
  const withData = segRows.filter((r) => r.vehiclesPerHour !== null).map((r) => r.hourUtc).sort();
  if (withData.length && (!meta.firstDataUtc || withData[0]! < meta.firstDataUtc)) {
    meta.firstDataUtc = withData[0]!;
    await putJsonGz(raw, "stats/meta.json.gz", meta);
  }
  const latestHour = withData.at(-1) ?? null;

  // Local hour info, cached per UTC hour.
  const lp = new Map<string, ReturnType<typeof localParts>>();
  const local = (h: string) => lp.get(h) ?? lp.set(h, localParts(h)).get(h)!;
  const inWindow = (h: string) => {
    const p = local(h);
    return p.date >= windowFrom && p.date <= windowTo && !isCroatianHoliday(p.date);
  };

  // Per segment: typical grids and free flow.
  type Stats = { vph: Grid; speed: Grid; travelS: Grid; delayS: Grid; freeFlowS: number | null; days: Set<string> };
  const stats = new Map<string, Stats>();
  for (const f of network.features) {
    const rows = [...(bySeg.get(f.id)?.values() ?? [])].filter((r) => inWindow(r.hourUtc));
    const tts = [...(byLoc.get(f.properties.hacLocationId)?.values() ?? [])].filter((r) => inWindow(r.hourUtc));
    const vph = new Map<number, number[]>();
    const speed = new Map<number, number[]>();
    const travel = new Map<number, number[]>();
    const days = new Set<string>();
    for (const r of rows) {
      const p = local(r.hourUtc);
      push(vph, p.weekday * 24 + p.hour, r.vehiclesPerHour);
      push(speed, p.weekday * 24 + p.hour, r.averageSpeedKmh);
      if (r.vehiclesPerHour !== null) days.add(p.date);
    }
    const ttDays = new Set<string>();
    const ttValues: number[] = [];
    for (const r of tts) {
      if (r.travelTimeS === null) continue;
      const p = local(r.hourUtc);
      push(travel, p.weekday * 24 + p.hour, r.travelTimeS);
      ttValues.push(r.travelTimeS);
      ttDays.add(p.date);
    }
    const freeFlowS = r0(freeFlowSeconds(ttValues, ttDays.size));
    const delay = new Map<number, number[]>();
    if (freeFlowS !== null) {
      for (const [k, vs] of travel) for (const v of vs) push(delay, k, delaySeconds(v, freeFlowS));
    }
    stats.set(f.id, { vph: grid(vph), speed: grid(speed), travelS: grid(travel), delayS: grid(delay), freeFlowS, days });
  }
  const cellAt = (g: Grid, h: string) => {
    const p = local(h);
    return g[p.weekday]![p.hour]!;
  };

  // Events: open ones and those that ended in the last week, with their effect on traffic.
  const months = new Set([today.slice(0, 7), addDays(today, -EVENT_KEEP_DAYS).slice(0, 7)]);
  for (let t = loadFrom; t <= nowMs; t += 28 * DAY_MS) months.add(new Date(t).toISOString().slice(0, 7));
  const allEvents: RoadEvent[] = [];
  for (const m of [...months].sort()) allEvents.push(...((await getJsonGz<{ events: RoadEvent[] }>(raw, `events/${m}.json.gz`))?.events ?? []));
  const cutoff = new Date(nowMs - EVENT_KEEP_DAYS * DAY_MS).toISOString();
  const events: PublicEvent[] = withoutTwins(allEvents)
    .filter((e) => e.endedAtUtc === null || e.endedAtUtc >= cutoff)
    .map((e) => ({
      id: e.id,
      type: e.type,
      severity: e.severity,
      road: e.road,
      direction: e.direction,
      position: e.position,
      segmentIds: e.segmentIds,
      startedAtUtc: e.startedAtUtc,
      endedAtUtc: e.endedAtUtc,
      plannedEndUtc: e.plannedEndUtc,
      description: e.description,
      impact: eventImpact(e, nowMs, bySeg, stats, cellAt),
    }))
    .sort((a, b) => b.startedAtUtc.localeCompare(a.startedAtUtc));

  // now.json
  const segNow: Record<string, SegmentNow> = {};
  for (const f of features) {
    const s = stats.get(f.id)!;
    const row = latestHour ? bySeg.get(f.id)?.get(latestHour) : undefined;
    const ttHour = latestTravel(byLoc.get(f.properties.hacLocationId), nowMs);
    const typVph = latestHour ? cellAt(s.vph, latestHour).m : null;
    const vph = row?.vehiclesPerHour ?? null;
    const counterSpeed = row?.averageSpeedKmh ?? null;
    const speed = counterSpeed ?? travelSpeed(f.properties.lengthKm, ttHour?.travelTimeS ?? null);
    segNow[f.id] = {
      vph,
      speed,
      speedFrom: speed === null ? null : counterSpeed !== null ? "counter" : "travelTime",
      heavy: row?.heavyVehicleShare ?? null,
      typVph,
      dev: r3(deviation(vph, typVph)),
      travelS: ttHour?.travelTimeS ?? null,
      freeFlowS: s.freeFlowS,
      delayS: r0(delaySeconds(ttHour?.travelTimeS ?? null, s.freeFlowS)),
      hacExpectedS: ttHour?.normallyExpectedS ?? null,
    };
  }
  const nowFile: NowFile = {
    version: 1,
    generatedAtUtc: now.toISOString(),
    hourUtc: latestHour,
    firstDataUtc: meta.firstDataUtc,
    segments: segNow,
    events,
  };
  await putJson(pub, "now.json", nowFile);

  // Daily totals (kept in raw, updated for the local days in the loaded range).
  const daily = (await getJsonGz<DailyStore>(raw, "stats/daily.json.gz")) ?? { version: 1, segments: {} };
  const touched = new Set<string>();
  for (const r of segRows) touched.add(local(r.hourUtc).date);
  touched.delete(today); // incomplete
  for (const f of features) {
    const store = (daily.segments[f.id] ??= {});
    const rows = bySeg.get(f.id);
    for (const date of touched) {
      const hours = utcHoursOfLocalDate(date).map((h) => rows?.get(h)).filter((r): r is SegRow => !!r && r.vehiclesPerHour !== null);
      if (hours.length === 0) continue;
      store[date] = dayTotal(date, hours);
    }
  }
  await putJsonGz(raw, "stats/daily.json.gz", daily);

  // Records (kept in raw, so they survive the 8-week load window).
  const records = (await getJsonGz<RecordsStore>(raw, "stats/records.json.gz")) ?? { version: 1, segments: {} };
  for (const f of features) {
    const rec = (records.segments[f.id] ??= { busiestHour: null, slowestHour: null });
    if (rec.busiestHour && rec.busiestHour.h < SPEED_FIX_UTC) rec.busiestHour = null;
    if (rec.slowestHour && rec.slowestHour.h < SPEED_FIX_UTC) rec.slowestHour = null; // rebuilt from the corrected hours below
    for (const r of bySeg.get(f.id)?.values() ?? []) {
      if (r.vehiclesPerHour !== null && (!rec.busiestHour || r.vehiclesPerHour > rec.busiestHour.vph)) rec.busiestHour = { h: r.hourUtc, vph: r.vehiclesPerHour };
      // Slowest only with real traffic, so a quiet night hour is not a "record".
      if (r.averageSpeedKmh !== null && (r.vehiclesPerHour ?? 0) >= 300 && (!rec.slowestHour || r.averageSpeedKmh < rec.slowestHour.speed)) {
        rec.slowestHour = { h: r.hourUtc, speed: r.averageSpeedKmh };
      }
    }
  }
  await putJsonGz(raw, "stats/records.json.gz", records);

  // Forecast for the next days, from typical values (holidays use Sunday's).
  const forecastDates = Array.from({ length: FORECAST_DAYS }, (_, i) => addDays(today, i));
  const snapshot: ForecastSnapshot = { version: 1, issued: today, segments: {} };
  const forecasts = new Map<string, ForecastDay[]>();
  for (const f of features) {
    const s = stats.get(f.id)!;
    const days: ForecastDay[] = forecastDates.map((date) => {
      const wd = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
      const use = isCroatianHoliday(date) ? 6 : wd;
      return { date, weekday: wd, holidays: holidaysOn(date).map((h) => `${h.country}: ${h.name}`), hours: s.vph[use]!.map((c) => ({ ...c })) };
    });
    forecasts.set(f.id, days);
    snapshot.segments[f.id] = Object.fromEntries(days.map((d) => [d.date, d.hours.map((c) => c.m)]));
  }
  if (!(await raw.get(`forecasts/${today}.json.gz`))) await putJsonGz(raw, `forecasts/${today}.json.gz`, snapshot);
  await publishAccuracy(raw, pub, now, today, bySeg, local);

  // segments/{id}.json
  const recentFrom = new Date(Math.floor(nowMs / HOUR_MS) * HOUR_MS - RECENT_HOURS * HOUR_MS).toISOString();
  for (const f of features) {
    const s = stats.get(f.id)!;
    const rows = bySeg.get(f.id);
    const tt = byLoc.get(f.properties.hacLocationId);
    const recent = [];
    for (let t = Date.parse(recentFrom); t < nowMs; t += HOUR_MS) {
      const h = new Date(t).toISOString();
      const r = rows?.get(h);
      const tr = tt?.get(h);
      if (!r && !tr) continue;
      recent.push({ h, vph: r?.vehiclesPerHour ?? null, speed: r?.averageSpeedKmh ?? null, heavy: r?.heavyVehicleShare ?? null, travelS: tr?.travelTimeS ?? null });
    }
    const dailyRows = Object.values(daily.segments[f.id] ?? {}).sort((a, b) => a.date.localeCompare(b.date));
    const busiestDay = dailyRows.filter((d) => d.vehicles !== null && d.hours >= 23).reduce<DayTotal | null>((b, d) => (!b || d.vehicles! > b.vehicles! ? d : b), null);
    const file: SegmentFile = {
      version: 1,
      id: f.id,
      generatedAtUtc: now.toISOString(),
      firstDataUtc: meta.firstDataUtc,
      window: { from: windowFrom, to: windowTo, days: s.days.size },
      recent,
      typical: { vph: s.vph, speed: s.speed, travelS: s.travelS, delayS: s.delayS },
      freeFlowS: s.freeFlowS,
      bestDeparture: bestDeparture(s.delayS),
      daily: dailyRows.slice(-400),
      records: {
        busiestHour: records.segments[f.id]?.busiestHour ?? null,
        busiestDay: busiestDay ? { date: busiestDay.date, vehicles: busiestDay.vehicles! } : null,
        slowestHour: records.segments[f.id]?.slowestHour ?? null,
      },
      forecast: forecasts.get(f.id)!,
    };
    await putJson(pub, `segments/${f.id}.json`, file);
  }

  // rankings.json
  const lastDay = addDays(today, -1);
  const dayVals = (pick: (d: DayTotal) => number | null) =>
    features
      .map((f) => ({ id: f.id, d: daily.segments[f.id]?.[lastDay] }))
      .filter((x): x is { id: string; d: DayTotal } => !!x.d && x.d.hours >= 20)
      .map((x) => ({ id: x.id, value: pick(x.d) }))
      .filter((x): x is { id: string; value: number } => x.value !== null);
  const top = (rows: { id: string; value: number }[], dir: 1 | -1) => [...rows].sort((a, b) => dir * (b.value - a.value)).slice(0, TOP);
  let bh: RankingsFile["records"]["busiestHour"] = null;
  let bd: RankingsFile["records"]["busiestDay"] = null;
  for (const f of features) {
    const r = records.segments[f.id]?.busiestHour;
    if (r && (!bh || r.vph > bh.vph)) bh = { id: f.id, ...r };
    for (const d of Object.values(daily.segments[f.id] ?? {})) {
      if (d.vehicles !== null && d.hours >= 23 && (!bd || d.vehicles > bd.vehicles)) bd = { id: f.id, date: d.date, vehicles: d.vehicles };
    }
  }
  const rankings: RankingsFile = {
    version: 1,
    generatedAtUtc: now.toISOString(),
    firstDataUtc: meta.firstDataUtc,
    date: dayVals((d) => d.vehicles).length ? lastDay : null,
    busiest: top(dayVals((d) => d.vehicles), 1),
    slowest: top(dayVals((d) => d.speed), -1),
    heaviest: top(dayVals((d) => d.heavy), 1),
    unusual: Object.entries(segNow)
      .filter(([, s]) => s.dev !== null && (s.vph ?? 0) + (s.typVph ?? 0) >= 200)
      .map(([id, s]) => ({ id, value: s.dev! }))
      .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
      .slice(0, TOP),
    hourUtc: latestHour,
    records: { busiestHour: bh, busiestDay: bd },
  };
  await putJson(pub, "rankings.json", rankings);

  // network/day/{date}.json for the days that can still change; older ones stay as they are.
  for (const date of [addDays(today, -2), lastDay, today]) {
    const hoursUtc = utcHoursOfLocalDate(date);
    const day: DayFile = { version: 1, date, hoursUtc, vph: {}, speed: {}, heavy: {} };
    let any = false;
    for (const f of features) {
      const rows = bySeg.get(f.id);
      const v = hoursUtc.map((h) => rows?.get(h)?.vehiclesPerHour ?? null);
      const tt = byLoc.get(f.properties.hacLocationId);
      const sp = hoursUtc.map((h) => rows?.get(h)?.averageSpeedKmh ?? travelSpeed(f.properties.lengthKm, tt?.get(h)?.travelTimeS ?? null));
      if (v.some((x) => x !== null) || sp.some((x) => x !== null)) any = true;
      day.vph[f.id] = v;
      day.speed[f.id] = sp;
      // The running day has no daily total yet.
      const heavy = date === today ? dayTotal(date, hoursUtc.flatMap((h) => (rows?.get(h)?.vehiclesPerHour != null ? [rows.get(h)!] : []))).heavy : daily.segments[f.id]?.[date]?.heavy;
      if (heavy != null) day.heavy![f.id] = heavy;
    }
    if (any) await putJson(pub, `network/day/${date}.json`, day);
  }

  // season.json
  const season: SeasonFile = { version: 1, generatedAtUtc: now.toISOString(), roads: [] };
  for (const { road, toSea } of TO_SEA) {
    const dates = new Set<string>();
    const per = (dir: string) => features.filter((f) => f.properties.road === road && f.properties.direction === dir);
    for (const f of per(toSea)) for (const d of Object.keys(daily.segments[f.id] ?? {})) dates.add(d);
    const med = (dir: string, date: string) => {
      const v = per(dir)
        .map((f) => daily.segments[f.id]?.[date])
        .filter((d): d is DayTotal => !!d && d.vehicles !== null && d.hours >= 20)
        .map((d) => d.vehicles!);
      return r0(quantile(v, 0.5));
    };
    const other = toSea === "increasing" ? "decreasing" : "increasing";
    season.roads.push({ road, toSea, days: [...dates].sort().map((date) => ({ date, toSea: med(toSea, date), fromSea: med(other, date) })) });
  }
  await putJson(pub, "season.json", season);

  await publishRevenue(raw, pub, now, features, bySeg, touched, today);
  await publishMeteo(raw, pub, now, features, opts.extraSites ?? []);
  await publishRestAreas(raw, pub, now, features);
  await publishSigns(raw, pub, now, features);
  await publishCameras(raw, pub, now, features, opts.pictureTime, opts.cameraViews);
  log(`publish: ${features.length} segments, latest hour ${latestHour ?? "none"}, ${events.length} events`);
}

function latestTravel(rows: Map<string, TravelTimeHour> | undefined, nowMs: number): TravelTimeHour | null {
  if (!rows) return null;
  let best: TravelTimeHour | null = null;
  for (const r of rows.values()) {
    if (r.travelTimeS === null || Date.parse(r.hourUtc) < nowMs - 3 * HOUR_MS) continue;
    if (!best || r.hourUtc > best.hourUtc) best = r;
  }
  return best;
}

function dayTotal(date: string, hours: SegRow[]): DayTotal {
  let vehicles = 0;
  let speedW = 0;
  let speedN = 0;
  let heavyW = 0;
  let heavyN = 0;
  for (const r of hours) {
    const v = r.vehiclesPerHour!;
    vehicles += v;
    if (r.averageSpeedKmh !== null) {
      speedW += r.averageSpeedKmh * v;
      speedN += v;
    }
    if (r.heavyVehicleShare !== null) {
      heavyW += r.heavyVehicleShare * v;
      heavyN += v;
    }
  }
  const expected = utcHoursOfLocalDate(date).length;
  return {
    date,
    // A daily total needs (almost) every hour; otherwise it would undercount.
    vehicles: hours.length >= expected - 1 ? Math.round((vehicles * expected) / hours.length) : null,
    speed: speedN ? Math.round((speedW / speedN) * 10) / 10 : null,
    heavy: heavyN ? Math.round((heavyW / heavyN) * 1000) / 1000 : null,
    hours: hours.length,
  };
}

function bestDeparture(delay: Grid): SegmentFile["bestDeparture"] {
  return delay
    .map((row, weekday) => ({
      weekday,
      hours: row
        .map((c, hour) => ({ hour, delayS: c.m }))
        .filter((x): x is { hour: number; delayS: number } => x.delayS !== null)
        .sort((a, b) => a.delayS - b.delayS || a.hour - b.hour)
        .slice(0, 3),
    }))
    .filter((d) => d.hours.length > 0);
}

function eventImpact(
  e: RoadEvent,
  nowMs: number,
  bySeg: Map<string, Map<string, SegRow>>,
  stats: Map<string, { vph: Grid }>,
  cellAt: (g: Grid, h: string) => Cell,
): PublicEvent["impact"] {
  if (e.segmentIds.length === 0) return null;
  const from = Math.ceil(Date.parse(e.startedAtUtc) / HOUR_MS) * HOUR_MS;
  const to = Math.min(e.endedAtUtc ? Date.parse(e.endedAtUtc) : nowMs, nowMs);
  // Long roadworks would dominate; the effect is about the first days.
  const end = Math.min(to, from + 72 * HOUR_MS);
  const devs: number[] = [];
  let hours = 0;
  for (let t = from; t + HOUR_MS <= end; t += HOUR_MS) {
    const h = new Date(t).toISOString();
    for (const id of e.segmentIds) {
      const r = bySeg.get(id)?.get(h);
      const s = stats.get(id);
      if (!r || !s) continue;
      const d = deviation(r.vehiclesPerHour, cellAt(s.vph, h).m);
      if (d !== null) devs.push(d);
    }
    hours++;
  }
  if (devs.length === 0) return null;
  return { dev: Math.round((devs.reduce((a, b) => a + b, 0) / devs.length) * 1000) / 1000, hours };
}

async function publishAccuracy(
  raw: Store,
  pub: Store,
  now: Date,
  today: string,
  bySeg: Map<string, Map<string, SegRow>>,
  local: (h: string) => { date: string; hour: number },
): Promise<void> {
  const file = (await getJsonGz<ForecastAccuracyFile>(raw, "stats/forecast-accuracy.json.gz")) ?? {
    version: 1,
    generatedAtUtc: now.toISOString(),
    days: [],
  };
  const known = new Map(file.days.map((d) => [d.date, d]));
  for (let i = 1; i <= 14; i++) {
    const date = addDays(today, -i);
    if (known.has(date)) continue;
    const snap = await getJsonGz<ForecastSnapshot>(raw, `forecasts/${addDays(date, -1)}.json.gz`);
    if (!snap) continue;
    const errs: number[] = [];
    for (const [id, days] of Object.entries(snap.segments)) {
      const fc = days[date];
      if (!fc) continue;
      for (const h of utcHoursOfLocalDate(date)) {
        const actual = bySeg.get(id)?.get(h)?.vehiclesPerHour ?? null;
        const expected = fc[local(h).hour] ?? null;
        if (actual === null || expected === null || actual < 100) continue;
        errs.push(Math.abs(expected - actual) / actual);
      }
    }
    known.set(date, { date, mape: errs.length ? Math.round((errs.reduce((a, b) => a + b, 0) / errs.length) * 1000) / 1000 : null, n: errs.length });
  }
  file.days = [...known.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-120);
  file.generatedAtUtc = now.toISOString();
  await putJsonGz(raw, "stats/forecast-accuracy.json.gz", file);
  await putJson(pub, "forecast-accuracy.json", file);
}

/** Recent days can still get late hours; older ones keep the prices they were computed with. */
const REVENUE_REDO_DAYS = 3;
/** A stretch may miss this many hours of the running day before its neighbours are used instead. */
const MAX_MISSING_HOURS = 24 - MIN_HOURS;

async function publishRevenue(raw: Store, pub: Store, now: Date, features: SegmentFeature[], bySeg: Map<string, Map<string, SegRow>>, days: Set<string>, today: string): Promise<void> {
  const prices = await getJson<TollFile>(pub, "tolls.json");
  if (!prices) return;
  const hac = features.filter((f) => !CONCESSION_ROADS.includes(f.properties.road));
  const a2 = features.filter((f) => f.properties.road === "A2");
  // Separately: a trip price never spans two operators.
  const tolls = new Map([...segmentTolls(hac, prices, now), ...segmentTolls(a2, prices, now)]);
  const store = (await getJsonGz<RevenueStore>(raw, "stats/revenue.json.gz")) ?? { version: 1, days: {} };
  const hoursOf = (id: string, date: string) =>
    utcHoursOfLocalDate(date)
      .map((h) => bySeg.get(id)?.get(h))
      .filter((r): r is SegRow => !!r && r.vehiclesPerHour !== null);
  const usualHeavy = (date: string) => quantile(features.flatMap((f) => hoursOf(f.id, date).flatMap((r) => r.heavyVehicleShare ?? [])), 0.5) ?? 0;

  for (const date of days) {
    if (store.days[date] && date < addDays(today, -REVENUE_REDO_DAYS)) continue;
    const heavy = usualHeavy(date);
    const expected = utcHoursOfLocalDate(date).length;
    const day: RevenueStore["days"][string] = {};
    for (const [id, toll] of tolls) {
      const hours = hoursOf(id, date);
      if (hours.length < MIN_HOURS) continue;
      const [eur, heavyEur, vehicles] = segmentRevenue(hours, toll, heavy).map((v) => (v * expected) / hours.length) as [number, number, number];
      day[id] = [Math.round(eur * 100) / 100, Math.round(heavyEur * 100) / 100, Math.round(vehicles)];
    }
    if (Object.keys(day).length) store.days[date] = day;
  }
  await putJsonGz(raw, "stats/revenue.json.gz", store);

  // Today so far, like a whole day: gaps scaled up, silent stretches taken from their neighbours.
  const latest = [...tolls.keys()].flatMap((id) => hoursOf(id, today).map((h) => h.hourUtc)).reduce((a, b) => (b > a ? b : a), "");
  const elapsed = latest ? utcHoursOfLocalDate(today).filter((h) => h <= latest).length : 0;
  const throughUtc = latest ? new Date(Date.parse(latest) + HOUR_MS).toISOString() : "";
  const running: RevenueStore["days"][string] = {};
  const heavy = usualHeavy(today);
  for (const [id, toll] of tolls) {
    const hours = hoursOf(id, today);
    if (hours.length === 0 || hours.length < elapsed - MAX_MISSING_HOURS) continue;
    running[id] = segmentRevenue(hours, toll, heavy).map((v) => (v * elapsed) / hours.length) as [number, number, number];
  }
  const oneDay = (date: string, day: RevenueStore["days"][string], own: SegmentFeature[]) => revenueFile({ now, store: { version: 1, days: { [date]: day } }, features: own, tolls, today: null });
  const file = (own: SegmentFeature[]) => {
    const eur = latest ? oneDay(today, running, own).days[0]?.eur : undefined;
    return revenueFile({ now, store, features: own, tolls, today: eur === undefined ? null : { date: today, eur, throughUtc } });
  };
  const a2Part = (f: RevenueFile): RevenueFile["a2"] => ({ date: f.date, eur: f.days.at(-1)?.eur ?? 0, km: f.days.at(-1)?.km ?? 0, tollKm: f.tollKm, today: f.today && { eur: f.today.eur, throughUtc: f.today.throughUtc } });
  await putJson(pub, "revenue.json", { ...file(hac), a2: a2Part(file(a2)) } satisfies RevenueFile);

  // One file per day, for the date picker.
  const save = async (date: string, day: RevenueStore["days"][string], live: boolean) => {
    const { version, segments, roads, days } = oneDay(date, day, hac);
    await putJson(pub, `revenue/${date}.json`, { version, date, segments, roads, a2: a2Part(oneDay(date, day, a2)), ...(live && days[0] ? { soFar: { ...days[0], throughUtc } } : {}) } satisfies RevenueDayFile);
  };
  for (const date of Object.keys(store.days)) if (date >= addDays(today, -REVENUE_REDO_DAYS)) await save(date, store.days[date]!, false);
  if (Object.keys(running).length) await save(today, running, true);
}

async function publishMeteo(raw: Store, pub: Store, now: Date, features: SegmentFeature[], extraSites: readonly MeasurementSite[]): Promise<void> {
  const sites = [...((await getJsonGz<{ items: MeasurementSite[] }>(raw, "reference/sites.json.gz"))?.items ?? []), ...extraSites];
  const pos = new Map(sites.filter((s) => s.position).map((s) => [s.id, s]));
  const rows = await loadDays<WeatherHour>(raw, "meteo", now.getTime() - DAY_MS, now.getTime());
  const latest = new Map<string, WeatherHour>();
  for (const r of rows) if (!latest.has(r.stationId) || r.hourUtc > latest.get(r.stationId)!.hourUtc) latest.set(r.stationId, r);
  const file: MeteoFile = { version: 1, generatedAtUtc: now.toISOString(), stations: [] };
  for (const [id, r] of latest) {
    const site = pos.get(id) ?? pos.get(`WEATHER:${id}`) ?? null;
    if (!site?.position) continue;
    file.stations.push({
      id,
      name: site.name,
      position: site.position,
      hourUtc: r.hourUtc,
      windSpeedKmh: r.windSpeedKmh,
      windGustKmh: r.windGustKmh,
      airTemperatureC: r.airTemperatureC,
      roadSurfaceTemperatureC: r.roadSurfaceTemperatureC,
      visibilityM: r.visibilityM,
      nearestSegmentId: nearestSegment(site.position, features, 2000),
    });
  }
  file.stations.sort((a, b) => a.id.localeCompare(b.id));
  await putJson(pub, "meteo.json", file);
}

async function publishRestAreas(raw: Store, pub: Store, now: Date, features: SegmentFeature[]): Promise<void> {
  const parking = (await getJsonGz<{ items: ParkingSite[] }>(raw, "reference/parking.json.gz"))?.items ?? [];
  const locations = (await getJsonGz<{ items: PredefinedLocation[] }>(raw, "reference/locations.json.gz"))?.items ?? [];
  const locById = new Map(locations.map((l) => [l.id, l]));
  const file: RestAreasFile = { version: 1, generatedAtUtc: now.toISOString(), areas: [] };
  for (const p of parking) {
    if (typeof p !== "object" || !p || !("id" in p)) continue; // older reference stored raw XML
    const loc = p.locationId ? locById.get(p.locationId) : undefined;
    if (!loc?.position) continue;
    file.areas.push({ id: p.id, name: p.name, position: loc.position, road: loc.road && /^A\d+$/.test(loc.road) ? loc.road : null, spaces: p.spaces, facilities: p.facilities, updatedAtUtc: p.updatedAtUtc ?? null, nearestSegmentId: nearestSegment(loc.position, features, 1000) });
  }
  await putJson(pub, "rest-areas.json", file);
}

/** Signs group into gantries by road, chainage and direction; the browser joins them with live/signs.xml. */
export function signSites(places: SignPlace[], features: SegmentFeature[]): SignSite[] {
  const groups = new Map<string, SignPlace[]>();
  for (const p of places) {
    const key = p.road && p.distanceAlongM !== null && p.direction ? `${p.road}|${Math.round(p.distanceAlongM)}|${p.direction}` : p.position ? `${p.position.lat}|${p.position.lon}` : null;
    if (!key) continue;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(p);
  }
  const out: SignSite[] = [];
  for (const g of groups.values()) {
    const { road, distanceAlongM: m, direction } = g[0]!;
    const position = g.find((p) => p.position)?.position ?? null;
    const want = direction === "aligned" ? "increasing" : direction === "opposite" ? "decreasing" : null;
    const onRoad = road && m !== null && want ? features.find(({ properties: p }) => p.road === road && p.direction === want && m >= Math.min(p.fromM, p.toM) && m <= Math.max(p.fromM, p.toM)) : undefined;
    const segment = onRoad?.id ?? (position ? nearestSegment(position, features, SIGN_MAX_OFFSET_M) : null);
    if (!segment) continue;
    out.push([segment, position && round5(position.lon), position && round5(position.lat), g.map((p) => p.id.replace(/^VMS:/, ""))]);
  }
  return out;
}
const SIGN_MAX_OFFSET_M = 60;
const round5 = (v: number) => Math.round(v * 1e5) / 1e5;

async function publishSigns(raw: Store, pub: Store, now: Date, features: SegmentFeature[]): Promise<void> {
  const table = async (source: string) => (await getJsonGz<{ items: SignPlace[] }>(raw, `reference/${source}.json.gz`))?.items ?? [];
  // Bina-Istra's signs are in HAC's table, but their states stopped changing in May 2025.
  const places = [...(await table("signTable")).filter((p) => !p.id.startsWith("VMS:BINA")), ...(await table("a2SignTable"))];
  if (places.length === 0) return;
  await putJson(pub, "signs.json", { version: 1, generatedAtUtc: now.toISOString(), sites: signSites(places, features) } satisfies SignsFile);
}

const CAMERA_CHECK_MS = 3 * HOUR_MS;

/** Every camera is asked for the age of its picture, so not on every run. */
async function publishCameras(raw: Store, pub: Store, now: Date, features: SegmentFeature[], time?: PictureTime, views?: CameraViews): Promise<void> {
  const last = await getJson<CamerasFile>(pub, "cameras.json");
  if (last?.version === 2 && now.getTime() - Date.parse(last.checkedAtUtc) < CAMERA_CHECK_MS) return;
  const table = async (source: string) => (await getJsonGz<{ items: CameraPlace[] }>(raw, `reference/${source}.json.gz`))?.items ?? [];
  const operators = await table("cameras");
  if (operators.length === 0) return;
  await putJson(pub, "cameras.json", await selectCameras({ operators, hak: await table("hakCameras"), features, now, time, views }));
}

const TWIN_M = 1500;
/** The Auto Club repeats the operators' events: keep its version only where the operator has none. */
export function withoutTwins(events: readonly RoadEvent[]): RoadEvent[] {
  const own = events.filter((e) => !e.id.startsWith("HAK:"));
  const overlaps = (a: RoadEvent, b: RoadEvent) => (a.endedAtUtc === null || a.endedAtUtc >= b.startedAtUtc) && (b.endedAtUtc === null || b.endedAtUtc >= a.startedAtUtc);
  const text = (e: RoadEvent) => (e.description.hr ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  return events.filter((e) => {
    if (!e.id.startsWith("HAK:")) return true;
    if (e.segmentIds.length === 0) return false;
    return !own.some((o) => o.road === e.road && overlaps(o, e) && ((text(o) !== "" && text(o) === text(e)) || (o.type === e.type && o.position && e.position && distanceM(o.position, e.position) <= TWIN_M)));
  });
}

export function nearestSegment(p: LatLon, features: SegmentFeature[], maxM: number): string | null {
  let best: { id: string; m: number } | null = null;
  for (const f of features) {
    const m = pointToLineM(p, f.geometry.coordinates);
    if (m <= maxM && (!best || m < best.m)) best = { id: f.id, m };
  }
  return best?.id ?? null;
}
