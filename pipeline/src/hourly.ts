import {
  aggregateLaneHour,
  combineLanes,
  combineSections,
  median,
  parseMeasurementSites,
  parseParkingSites,
  parsePredefinedLocations,
  parseSignTable,
  parseSituationData,
  parseTrafficData,
  parseTravelTimeData,
  parseWeatherData,
  parseA2SignTable,
  parseA2Weather,
  parseCameras,
  parseCounterBlocks,
  parseHakSituations,
  SOURCE_IDS,
  type CounterReading,
  localParts,
  parseRoadReports,
  siteTraffic,
  parseWeatherBlocks,
  type CameraPlace,
  type RoadReport,
  type StateDaysFile,
  type FerryFile, type StateNetworkFile,
  type OldRoadsFile,
  type SituationSnapshot,
  type HourlyTraffic,
  type Measurement,
  type MeasurementSite,
  type PredefinedLocation,
  type RoadEvent,
  type SectionHour,
  type SourceId,
  type Status,
  type TravelTimeReading,
  type WeatherReading,
} from "@puls/shared";
import { eventMonth, mergeEvents, type Snapshot } from "./events";
import { locateEvent } from "./locate";
import type { CameraViews, PictureTime } from "./cameras";
import { oldRoadsNow } from "./oldroads";
import { freeSpeeds, stateDays, stateHistory, stateCameras, stateHours, stateNow, stateReports, stateWeather, type StateHour } from "./stateroads";
import { publishStats } from "./publish";
import type { Network } from "./network";
import { getJsonGz, getText, putJson, putJsonGz, putJsonlGz, type Store } from "./store";

const HOUR_MS = 3_600_000;
/** Readings measured near the end of an hour arrive in snapshots fetched a little later. */
const LATE_ARRIVAL_MS = 10 * 60_000;
export const RAW_LIMIT_BYTES = 8 * 1024 ** 3;
export const DISABLE_FLAG_KEY = "control/collection-disabled";

export type HourlyOptions = {
  raw: Store;
  pub: Store;
  now: Date;
  /** Complete hours before `now` to (re)compute. 3 covers one or two missed runs. */
  hours?: number;
  rawLimitBytes?: number;
  /** Map segments (data/network/segments.geojson). Without it, no segment rows or event segments. */
  network?: Network;
  /** Counters and stations of the A2, which have no table of their own in the feeds (data/network/a2-sites.json). */
  extraSites?: readonly MeasurementSite[];
  cameraViews?: CameraViews;
  /** Graph of the state roads next to the motorways (data/network/old-roads.json). */
  oldRoads?: OldRoadsFile;
  /** All state roads and their counters (data/network/state-network.json). */
  stateNetwork?: StateNetworkFile;
  /** Ferry lines and ports (data/network/ferries.json). */
  ferries?: FerryFile;
  pictureTime?: PictureTime;
  log?: (msg: string) => void;
};

type SnapshotKey = { key: string; atUtc: string };

/** "xml/traffic/2026-12-21/1005.xml" → "2026-12-21T10:05:00.000Z" */
export function snapshotTime(key: string): string | null {
  const m = /\/(\d{4}-\d{2}-\d{2})\/(\d{2})(\d{2})\.xml$/.exec(key);
  return m ? `${m[1]}T${m[2]}:${m[3]}:00.000Z` : null;
}

const isoDate = (t: number) => new Date(t).toISOString().slice(0, 10);

async function listSnapshots(raw: Store, source: string, fromMs: number, toMs: number): Promise<SnapshotKey[]> {
  const out: SnapshotKey[] = [];
  for (let d = Date.parse(isoDate(fromMs)); d <= toMs; d += 24 * HOUR_MS) {
    for (const { key } of await raw.list(`xml/${source}/${isoDate(d)}/`)) {
      const atUtc = snapshotTime(key);
      if (atUtc && Date.parse(atUtc) >= fromMs && Date.parse(atUtc) < toMs) out.push({ key, atUtc });
    }
  }
  return out.sort((a, b) => a.atUtc.localeCompare(b.atUtc));
}

async function newestSnapshot(raw: Store, source: string): Promise<SnapshotKey | null> {
  const keys = (await raw.list(`xml/${source}/`)).map((o) => ({ key: o.key, atUtc: snapshotTime(o.key) }));
  const valid = keys.filter((k): k is SnapshotKey => k.atUtc !== null).sort((a, b) => a.atUtc.localeCompare(b.atUtc));
  return valid.at(-1) ?? null;
}

type Reference<T> = { sourceKey: string; parser?: number; items: T[] };
/** Raise when a table parser changes, so stored tables are parsed again. */
const PARSER_VERSION = 3;

/** Keep the newest static table (sites, locations, parking) beyond the 48-hour XML lifetime. */
async function refreshReference<T>(raw: Store, source: string, parse: (xml: string) => T[]): Promise<Reference<T> | null> {
  const refKey = `reference/${source}.json.gz`;
  const current = await getJsonGz<Reference<T>>(raw, refKey);
  const newest = await newestSnapshot(raw, source);
  const stale = !current || newest?.key !== current.sourceKey || current.parser !== PARSER_VERSION;
  if (newest && stale) {
    const xml = await getText(raw, newest.key);
    if (xml) {
      const ref = { sourceKey: newest.key, parser: PARSER_VERSION, items: parse(xml) };
      await putJsonGz(raw, refKey, ref);
      return ref;
    }
  }
  return current;
}

function hourOf(iso: string): string {
  return new Date(Math.floor(Date.parse(iso) / HOUR_MS) * HOUR_MS).toISOString();
}

function groupBy<T>(rows: readonly T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
}

/** Replace the rows of the given hours in a per-day file, keeping other hours. */
async function upsertHourly<T extends { hourUtc: string }>(
  raw: Store,
  source: string,
  hours: readonly string[],
  rows: readonly T[],
  idOf: (r: T) => string,
): Promise<void> {
  const byDate = groupBy(hours, (h) => h.slice(0, 10));
  for (const [date, dateHours] of byDate) {
    const key = `hourly/${source}/${date}.json.gz`;
    const replaced = new Set(dateHours);
    const existing = (await getJsonGz<{ rows: T[] }>(raw, key))?.rows ?? [];
    const merged = [...existing.filter((r) => !replaced.has(r.hourUtc)), ...rows.filter((r) => r.hourUtc.startsWith(date))];
    merged.sort((a, b) => a.hourUtc.localeCompare(b.hourUtc) || idOf(a).localeCompare(idOf(b)));
    await putJsonGz(raw, key, { version: 1, date, rows: merged });
  }
}

async function writeMeasurements<T extends { measuredAtUtc: string }>(
  raw: Store,
  source: string,
  hours: readonly string[],
  rows: readonly T[],
  idOf: (r: T) => string,
): Promise<Map<string, T[]>> {
  const byHour = groupBy(rows, (r) => hourOf(r.measuredAtUtc));
  for (const h of hours) {
    const list = (byHour.get(h) ?? []).sort(
      (a, b) => idOf(a).localeCompare(idOf(b)) || a.measuredAtUtc.localeCompare(b.measuredAtUtc),
    );
    byHour.set(h, list);
    await putJsonlGz(raw, `measurements/${source}/${h.slice(0, 10)}/${h.slice(11, 13)}.jsonl.gz`, list);
  }
  return byHour;
}

/** Parse every snapshot in the window, dedupe by id + time, keep readings measured inside the window. */
async function collectReadings<T extends { measuredAtUtc: string }>(
  raw: Store,
  source: string,
  fromMs: number,
  toMs: number,
  parse: (xml: string) => T[],
  idOf: (r: T) => string,
): Promise<{ rows: T[]; snapshots: number }> {
  const snaps = await listSnapshots(raw, source, fromMs, toMs + LATE_ARRIVAL_MS);
  const seen = new Map<string, T>();
  for (const s of snaps) {
    const xml = await getText(raw, s.key);
    if (!xml) continue;
    for (const r of parse(xml)) {
      const t = Date.parse(r.measuredAtUtc);
      if (t < fromMs || t >= toMs) continue; // stale or future readings
      const k = `${idOf(r)}|${r.measuredAtUtc}`;
      if (!seen.has(k)) seen.set(k, r);
    }
  }
  return { rows: [...seen.values()], snapshots: snaps.length };
}

export type TravelTimeHour = {
  locationId: string;
  hourUtc: string;
  travelTimeS: number | null;
  freeFlowS: number | null;
  normallyExpectedS: number | null;
  sampleCount: number;
};

export type WeatherHour = {
  stationId: string;
  hourUtc: string;
  windSpeedKmh: number | null;
  windGustKmh: number | null;
  airTemperatureC: number | null;
  roadSurfaceTemperatureC: number | null;
  visibilityM: number | null;
  sampleCount: number;
};

const round = (v: number | null, digits = 2) => (v === null ? null : Math.round(v * 10 ** digits) / 10 ** digits);
const vals = <T>(rows: readonly T[], pick: (r: T) => number | null) =>
  rows.map(pick).filter((v): v is number => v !== null);
const meanOf = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export async function runHourly(opts: HourlyOptions): Promise<Status> {
  const { raw, pub, now } = opts;
  const log = opts.log ?? (() => {});
  const n = Math.max(1, Math.min(opts.hours ?? 3, 47));
  const currentHour = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  const fromMs = currentHour - n * HOUR_MS;
  const toMs = currentHour;
  const hours = Array.from({ length: n }, (_, i) => new Date(fromMs + i * HOUR_MS).toISOString());
  const errors: Partial<Record<SourceId, string>> = {};
  const guard = async (source: SourceId, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      errors[source] = (err as Error).message;
      log(`error ${source}: ${(err as Error).stack ?? err}`);
    }
  };

  // Reference tables
  let sites: MeasurementSite[] = [];
  await guard("sites", async () => {
    sites = (await refreshReference(raw, "sites", parseMeasurementSites))?.items ?? [];
    if (sites.length === 0) throw new Error("no site table yet: lanes are not grouped into sections");
  });
  await guard("locations", async () => {
    await refreshReference<PredefinedLocation>(raw, "locations", parsePredefinedLocations);
  });
  await guard("parking", async () => {
    await refreshReference(raw, "parking", parseParkingSites);
  });
  await guard("signTable", async () => {
    await refreshReference(raw, "signTable", parseSignTable);
  });
  await guard("a2SignTable", async () => {
    await refreshReference(raw, "a2SignTable", parseA2SignTable);
  });
  await guard("cameras", async () => {
    await refreshReference(raw, "cameras", parseCameras);
  });
  await guard("hakCameras", async () => {
    await refreshReference(raw, "hakCameras", parseCameras);
  });
  sites = [...sites, ...(opts.extraSites ?? [])];
  const sectionOf = new Map(sites.map((s) => [s.id, s.sectionId]));
  // Lanes each cross-section should have, so a silent lane is noticed instead of undercounting.
  const lanesOf = groupBy(
    sites.filter((s) => s.kind === "counter"),
    (s) => s.sectionId,
  );

  const a2 = { traffic: [] as CounterReading[], meteo: [] as WeatherReading[] };
  await guard("a2Traffic", async () => {
    const r = await collectReadings(raw, "a2Traffic", fromMs, toMs, (xml) => parseCounterBlocks(xml, "AZM:"), (x) => x.siteId);
    a2.traffic = r.rows.filter((x) => sectionOf.has(x.siteId));
    if (r.snapshots === 0) throw new Error("no snapshots in window");
  });
  await guard("a2Meteo", async () => {
    const r = await collectReadings(raw, "a2Meteo", fromMs, toMs, parseA2Weather, (x) => x.stationId);
    a2.meteo = r.rows;
    if (r.snapshots === 0) throw new Error("no snapshots in window");
  });

  await guard("traffic", async () => {
    const { rows, snapshots } = await collectReadings(
      raw,
      "traffic",
      fromMs,
      toMs,
      (xml) => parseTrafficData(xml).readings,
      (r) => r.siteId,
    );
    const measurements: Measurement[] = [...rows, ...a2.traffic].map((r) => ({
      sensorId: r.siteId,
      sectionId: sectionOf.get(r.siteId) ?? r.siteId,
      measuredAtUtc: r.measuredAtUtc,
      vehicleFlowPerHour: r.vehicleFlowPerHour,
      flowPeriodSeconds: r.flowPeriodSeconds,
      averageSpeedKmh: r.averageSpeedKmh,
      heavyVehicleShare: r.heavyVehicleShare,
    }));
    const byHour = await writeMeasurements(raw, "traffic", hours, measurements, (m) => m.sensorId);
    const out: SectionHour[] = [];
    for (const h of hours) {
      const lanes = [...groupBy(byHour.get(h) ?? [], (m) => m.sensorId).values()].map((rs) => aggregateLaneHour(rs, h));
      for (const [sectionId, ls] of groupBy(lanes, (l) => l.sectionId)) {
        const reporting = new Set(ls.map((l) => l.sensorId));
        const silent = (lanesOf.get(sectionId) ?? [])
          .filter((site) => !reporting.has(site.id))
          .map((site) => ({ sensorId: site.id, sectionId, vehiclesPerHour: null, averageSpeedKmh: null, heavyVehicleShare: null, sampleCount: 0 }));
        const c = combineLanes([...ls, ...silent]);
        out.push({
          sectionId,
          hourUtc: h,
          vehiclesPerHour: round(c.vehiclesPerHour, 0),
          averageSpeedKmh: round(c.averageSpeedKmh, 1),
          heavyVehicleShare: round(c.heavyVehicleShare, 3),
          sampleCount: c.sampleCount,
          lanes: ls.length,
          lanesExpected: c.lanes,
        });
      }
    }
    await upsertHourly(raw, "traffic", hours, out, (r) => r.sectionId);
    log(`traffic: ${snapshots} snapshots, ${measurements.length} readings, ${out.length} section-hours`);
    if (opts.network) {
      const rows = segmentHours(opts.network, sectionOf, hours, out);
      await upsertHourly(raw, "segments", hours, rows, (r) => r.segmentId);
      log(`segments: ${rows.filter((r) => r.vehiclesPerHour !== null).length} of ${rows.length} segment-hours with traffic`);
    }
    if (snapshots === 0) throw new Error("no snapshots in window");
  });

  await guard("travelTimes", async () => {
    const { rows, snapshots } = await collectReadings<TravelTimeReading>(
      raw,
      "travelTimes",
      fromMs,
      toMs,
      (xml) => parseTravelTimeData(xml).readings,
      (r) => r.locationId,
    );
    const byHour = await writeMeasurements(raw, "travelTimes", hours, rows, (r) => r.locationId);
    const out: TravelTimeHour[] = [];
    for (const h of hours) {
      for (const [locationId, rs] of groupBy(byHour.get(h) ?? [], (r) => r.locationId)) {
        out.push({
          locationId,
          hourUtc: h,
          travelTimeS: round(median(vals(rs, (r) => r.travelTimeS)), 1),
          freeFlowS: round(median(vals(rs, (r) => r.freeFlowS)), 1),
          normallyExpectedS: round(median(vals(rs, (r) => r.normallyExpectedS)), 1),
          sampleCount: rs.length,
        });
      }
    }
    await upsertHourly(raw, "travelTimes", hours, out, (r) => r.locationId);
    log(`travelTimes: ${snapshots} snapshots, ${out.length} location-hours`);
    if (snapshots === 0) throw new Error("no snapshots in window");
  });

  await guard("meteo", async () => {
    const { rows, snapshots } = await collectReadings<WeatherReading>(
      raw,
      "meteo",
      fromMs,
      toMs,
      (xml) => parseWeatherData(xml).readings,
      (r) => r.stationId,
    );
    const byHour = await writeMeasurements(raw, "meteo", hours, [...rows, ...a2.meteo], (r) => r.stationId);
    const out: WeatherHour[] = [];
    for (const h of hours) {
      for (const [stationId, rs] of groupBy(byHour.get(h) ?? [], (r) => r.stationId)) {
        const gusts = vals(rs, (r) => r.windGustKmh);
        const vis = vals(rs, (r) => r.visibilityM);
        out.push({
          stationId,
          hourUtc: h,
          windSpeedKmh: round(meanOf(vals(rs, (r) => r.windSpeedKmh)), 1),
          windGustKmh: gusts.length ? Math.max(...gusts) : null,
          airTemperatureC: round(meanOf(vals(rs, (r) => r.airTemperatureC)), 1),
          roadSurfaceTemperatureC: round(meanOf(vals(rs, (r) => r.roadSurfaceTemperatureC)), 1),
          visibilityM: vis.length ? Math.min(...vis) : null,
          sampleCount: rs.length,
        });
      }
    }
    await upsertHourly(raw, "meteo", hours, out, (r) => r.stationId);
    log(`meteo: ${snapshots} snapshots, ${out.length} station-hours`);
    if (snapshots === 0) throw new Error("no snapshots in window");
  });

  // Each feed is merged on its own: an event missing from one of them has ended only there.
  const feeds: { source: SourceId; prefix: string | null; parse: (xml: string) => SituationSnapshot }[] = [
    { source: "situations", prefix: null, parse: parseSituationData },
    { source: "a2Events", prefix: "AZM:E:", parse: (xml) => prefixed(parseSituationData(xml), "AZM:E:") },
    { source: "a2Roadworks", prefix: "AZM:R:", parse: (xml) => prefixed(parseSituationData(xml), "AZM:R:") },
    { source: "hakEvents", prefix: "HAK:E:", parse: (xml) => prefixed(parseHakSituations(xml), "HAK:E:") },
    { source: "hakRoadworks", prefix: "HAK:R:", parse: (xml) => prefixed(parseHakSituations(xml), "HAK:R:") },
  ];
  const stateRoadEvents: RoadEvent[] = [];
  for (const feed of feeds) {
    await guard(feed.source, async () => {
      // Up to now, not just the complete hours: event ends should show up as soon as possible.
      const keys = await listSnapshots(raw, feed.source, fromMs, now.getTime() + 1);
      const snapshots: Snapshot[] = [];
      for (const k of keys) {
        const xml = await getText(raw, k.key);
        if (xml) snapshots.push({ atUtc: k.atUtc, records: feed.parse(xml).records });
      }
      if (snapshots.length === 0) throw new Error("no snapshots in window");
      if (feed.prefix?.startsWith("HAK")) {
        stateRoadEvents.push(...mergeEvents([], snapshots).filter((e) => e.endedAtUtc === null));
        for (const s of snapshots) s.records = s.records.filter((r) => /^A\d+$/.test(r.road ?? ""));
      }
      const months = new Set<string>([now.toISOString().slice(0, 7)]);
      for (const s of snapshots) {
        months.add(s.atUtc.slice(0, 7));
        for (const r of s.records) if (r.startedAtUtc) months.add(r.startedAtUtc.slice(0, 7));
      }
      const stored: RoadEvent[] = [];
      for (const m of months) stored.push(...((await getJsonGz<{ events: RoadEvent[] }>(raw, `events/${m}.json.gz`))?.events ?? []));
      const mine = (e: RoadEvent) => (feed.prefix ? e.id.startsWith(feed.prefix) : !/^(HAK|AZM):/.test(e.id));
      const merged = mergeEvents(stored.filter(mine), snapshots);
      if (opts.network) for (const e of merged) e.segmentIds = locateEvent(e, opts.network);
      const byMonth = groupBy([...stored.filter((e) => !mine(e)), ...merged], eventMonth);
      for (const [m, events] of byMonth) {
        events.sort((a, b) => a.startedAtUtc.localeCompare(b.startedAtUtc) || a.id.localeCompare(b.id));
        await putJsonGz(raw, `events/${m}.json.gz`, { version: 1, month: m, events });
      }
      log(`${feed.source}: ${snapshots.length} snapshots, ${merged.length} events in ${months.size} month(s)`);
    });
  }

  if (opts.oldRoads) {
    await guard("stateRoads", async () => {
      const keys = (await listSnapshots(raw, "stateRoads", now.getTime() - HOUR_MS, now.getTime() + 1)).slice(-4);
      if (keys.length === 0) throw new Error("no snapshots in window");
      const readings = new Map<string, CounterReading>();
      for (const k of keys) {
        const xml = await getText(raw, k.key);
        // Some counters repeat one reading for months.
        for (const r of xml ? parseCounterBlocks(xml) : []) if (now.getTime() - Date.parse(r.measuredAtUtc) <= 2 * HOUR_MS) readings.set(`${r.siteId}|${r.measuredAtUtc}`, r);
      }
      const file = oldRoadsNow({ now, roads: opts.oldRoads!, readings: [...readings.values()], events: stateRoadEvents });
      await putJson(pub, "old-roads-now.json", file);
      log(`stateRoads: ${keys.length} snapshots, ${Object.keys(file.sites).length} counters on the old roads`);
    });
  }

  if (opts.stateNetwork) {
    const state = opts.stateNetwork;
    const newestXml = async (source: SourceId) => {
      const key = await newestSnapshot(raw, source);
      if (!key || now.getTime() - Date.parse(key.atUtc) > 3 * HOUR_MS) throw new Error("no recent snapshot");
      return (await getText(raw, key.key))!;
    };
    const reports: Partial<Record<SourceId, RoadReport[]>> = {};
    for (const source of ["hcEvents", "hcRoadworks", "hakEvents", "hakRoadworks"] as const) await guard(source, async () => void (reports[source] = parseRoadReports(await newestXml(source))));
    let weather: ReturnType<typeof stateWeather> = [];
    await guard("stateMeteo", async () => void (weather = stateWeather(parseWeatherBlocks(await newestXml("stateMeteo")), state, now)));
    await guard("stateRoads", async () => {
      const since = now.getTime() - STATE_DAYS * 24 * HOUR_MS;
      const rows: StateHour[] = [];
      for (let d = Date.parse(isoDate(since)); d <= now.getTime(); d += 24 * HOUR_MS) rows.push(...((await getJsonGz<{ rows: StateHour[] }>(raw, `hourly/stateRoads/${isoDate(d)}.json.gz`))?.rows ?? []));
      // Each snapshot is 2.7 MB, so hours that are already done stay as they are.
      const done = new Set(rows.map((r) => r.hourUtc));
      const missing = hours.filter((h) => !done.has(h)).sort().slice(-STATE_HOURS_PER_RUN);
      const readings = async (keys: SnapshotKey[]) => (await Promise.all(keys.map(async (k) => parseCounterBlocks((await getText(raw, k.key)) ?? "")))).flat();
      const added: StateHour[] = [];
      for (const h of missing) {
        const start = Date.parse(h);
        const keys = await listSnapshots(raw, "stateRoads", start, start + HOUR_MS);
        if (keys.length === 0) continue;
        // Some counters repeat one reading for months.
        const rs = (await readings(keys)).filter((r) => start - Date.parse(r.measuredAtUtc) <= HOUR_MS / 2);
        for (const [siteId, v] of siteTraffic(state, rs)) added.push({ siteId, hourUtc: h, ...v });
      }
      const fresh = [...new Set(added.map((r) => r.hourUtc))];
      if (fresh.length) await upsertHourly(raw, "stateRoads", fresh, added, (r) => r.siteId);
      const all = [...rows, ...added];
      const last = (await readings((await listSnapshots(raw, "stateRoads", now.getTime() - HOUR_MS, now.getTime() + 1)).slice(-4))).filter((r) => now.getTime() - Date.parse(r.measuredAtUtc) <= 1.5 * HOUR_MS);
      const cameras = (await getJsonGz<Reference<CameraPlace>>(raw, "reference/hakCameras.json.gz"))?.items ?? [];
      const free = freeSpeeds(all);
      const file = stateNow({
        now,
        network: state,
        readings: last,
        free,
        reports: stateReports([...(reports.hcEvents ?? []), ...(reports.hcRoadworks ?? [])], [...(reports.hakEvents ?? []), ...(reports.hakRoadworks ?? [])]),
        cameras: stateCameras(cameras, opts.network?.features ?? []),
        weather,
      });
      await putJson(pub, "state-now.json", file);
      await putJson(pub, "state-hours.json", stateHours(all, Array.from({ length: 48 }, (_, i) => new Date(currentHour - (48 - i) * HOUR_MS).toISOString())));
      const history = await getJsonGz<StateDaysFile>(raw, STATE_HISTORY_KEY);
      const today = localParts(now).date;
      const touched = new Set(fresh.map((h) => localParts(h).date));
      // The oldest loaded day may be cut in half by the window.
      const cut = localParts(new Date(since + 24 * HOUR_MS)).date;
      const days = stateDays(all, today).filter((d) => d.date > cut && (d.date === today || touched.has(d.date) || (d.date !== today && !history?.dates.includes(d.date))));
      for (const d of days) await putJson(pub, `state/day/${d.date}.json`, d);
      const next = stateHistory(history, days, today, free);
      await putJsonGz(raw, STATE_HISTORY_KEY, next);
      await putJson(pub, "state/days.json", next);
      log(`state roads: ${days.length} days written, ${next.dates.length} in the history`);
      log(`state roads: ${added.length} new site-hours, ${Object.keys(file.sites).length} counters, ${file.reports.length} notices, ${file.cameras.length} cameras, ${weather.length} stations`);
    });
  }

  // Storage guard: stop collection before R2 leaves the free tier.
  let rawBytes: number | null = null;
  let collectionDisabled = false;
  try {
    rawBytes = (await raw.list("")).reduce((s, o) => s + o.size, 0);
    collectionDisabled = (await raw.get(DISABLE_FLAG_KEY)) !== null;
    if (rawBytes > (opts.rawLimitBytes ?? RAW_LIMIT_BYTES) && !collectionDisabled) {
      await raw.put(DISABLE_FLAG_KEY, new TextEncoder().encode(`raw bucket at ${rawBytes} bytes on ${now.toISOString()}\n`));
      collectionDisabled = true;
      log(`raw bucket over limit (${rawBytes} bytes): collection disabled`);
    }
  } catch (err) {
    log(`storage check failed: ${(err as Error).message}`);
  }

  const sources = {} as Status["sources"];
  for (const id of SOURCE_IDS) {
    sources[id] = { lastSnapshotUtc: (await newestSnapshot(raw, id))?.atUtc ?? null, lastError: errors[id] ?? null };
  }
  const status: Status = {
    generatedAtUtc: now.toISOString(),
    sources,
    hoursProcessed: hours,
    rawBytes,
    collectionDisabled,
  };
  await putJson(pub, "status.json", status);
  if (opts.network) {
    try {
      await publishFixed(pub, NETWORK_KEY, opts.network);
      if (opts.oldRoads) await publishFixed(pub, "old-roads.json", opts.oldRoads);
      if (opts.stateNetwork) await publishFixed(pub, "state-network.json", opts.stateNetwork);
      if (opts.ferries) await publishFixed(pub, "ferries.json", opts.ferries);
      await publishStats({ raw, pub, now, network: opts.network, extraSites: opts.extraSites, cameraViews: opts.cameraViews, pictureTime: opts.pictureTime, log });
    } catch (err) {
      log(`publish failed: ${(err as Error).stack ?? err}`);
    }
  }
  return status;
}

/** Days behind the "clear road" speed of the state roads. */
const STATE_DAYS = 14;
const STATE_HISTORY_KEY = "stats/stateDays.json.gz";
/** Older gaps wait for the next run, so that a backfill stays within the time limit. */
const STATE_HOURS_PER_RUN = 24;
export const NETWORK_KEY = "network/segments.geojson";

const prefixed = (s: SituationSnapshot, prefix: string): SituationSnapshot => ({ ...s, records: s.records.map((r) => ({ ...r, id: prefix + r.id.replace(/^HAK:/, "") })) });

/** Upload a file that lives in the repo and changes rarely, but only when it changed. */
async function publishFixed(pub: Store, key: string, value: unknown): Promise<void> {
  const body = new TextEncoder().encode(JSON.stringify(value));
  const current = await pub.get(key);
  if (current && current.length === body.length && current.every((b, i) => b === body[i])) return;
  await pub.put(key, body, key.endsWith(".geojson") ? "application/geo+json" : "application/json");
}

/**
 * Segment-hours from section-hours: the median over the segment's measuring sections, as for
 * the plan's HourlyTraffic. sampleCount is the smallest count among the sections used.
 */
export function segmentHours(
  network: Network,
  sectionOf: ReadonlyMap<string, string>,
  hours: readonly string[],
  sectionRows: readonly SectionHour[],
): (HourlyTraffic & { sections: number })[] {
  const byKey = new Map(sectionRows.map((r) => [`${r.sectionId}|${r.hourUtc}`, r]));
  const out: (HourlyTraffic & { sections: number })[] = [];
  for (const f of network.features) {
    if (f.properties.composite || f.properties.sensorIds.length === 0) continue;
    const sections = [...new Set(f.properties.sensorIds.map((id) => sectionOf.get(id) ?? id))];
    for (const h of hours) {
      const rows = sections.map((s) => byKey.get(`${s}|${h}`)).filter((r): r is SectionHour => r !== undefined);
      const used = rows.filter((r) => r.vehiclesPerHour !== null || r.averageSpeedKmh !== null);
      const c = combineSections(used);
      out.push({
        segmentId: f.id,
        hourUtc: h,
        vehiclesPerHour: round(c.vehiclesPerHour, 0),
        averageSpeedKmh: round(c.averageSpeedKmh, 1),
        heavyVehicleShare: round(c.heavyVehicleShare, 3),
        sampleCount: used.length ? Math.min(...used.map((r) => r.sampleCount)) : 0,
        sections: used.length,
      });
    }
  }
  return out;
}
