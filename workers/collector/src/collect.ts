/**
 * Pure collection logic, kept free of Worker globals so it can be tested in Node.
 * The Worker only copies bytes: it never parses XML (10 ms CPU on the free plan).
 */

export type SourceConfig = {
  id: string;
  /** Dataset name appended to BASE_URL. null = not known yet (phase 0). */
  dataset: string | null;
  /**
   * Fetch only on runs whose UTC minute-of-day is a multiple of this (default 5 = every run).
   * Static tables are fetched once a day at 03:00 UTC (1440 would hit only 00:00; see shouldRun).
   */
  everyMinutes?: number;
  /** Minutes after the usual time. The CPU limit is per run, so other operators' feeds get runs of their own. */
  delay?: number;
  /** Only for the hourly pipeline: no copy for the browser. */
  rawOnly?: boolean;
  /** Only the latest copy for the map; no 48-hour history in the raw bucket (signs would add 1.2 GB a day). */
  liveOnly?: boolean;
  /** One file that replaces the last one, in the raw bucket under gtfs/: timetables and city places for the daily job. */
  file?: "zip" | "json";
  /** The body is JSON, not XML. */
  json?: boolean;
};

export const DAILY = 1440;

// Dataset names checked against b2b.promet-info.hr on 2026-12-21.
export const SOURCES: readonly SourceConfig[] = [
  { id: "traffic", dataset: "b2b.hac.trafficData" },
  { id: "situations", dataset: "b2b.hac.situationData" },
  { id: "travelTimes", dataset: "b2b.hac.travelTimeData" },
  // Travel-time sections (junction to junction, per direction) and parking/rest-area points.
  { id: "locations", dataset: "b2b.hac.predefinedLocationData", everyMinutes: DAILY },
  // Static table of rest areas: names, spaces, facilities.
  // (b2b.hac.parkingStatusData exists but holds 2 sites last updated in 2024/2026: not collected.)
  { id: "parking", dataset: "b2b.hac.parkingData", everyMinutes: DAILY },
  // Counter and weather station locations: road, km, direction, coordinates.
  { id: "sites", dataset: "b2b.hac.measurementSiteTableData", everyMinutes: DAILY },
  { id: "meteo", dataset: "b2b.hac.weatherStationsData" },
  // Variable message signs: what they show now, and once a day where they stand.
  { id: "signs", dataset: "b2b.hac.vmsData", liveOnly: true },
  { id: "signTable", dataset: "b2b.hac.vmsTablePublicationData", everyMinutes: DAILY },
  // A2 Zagreb–Macelj (AZM): own counters, stations and signs. Values cover the last minute.
  { id: "a2Traffic", dataset: "b2b.azm.counters.datex", delay: 2 },
  { id: "a2Meteo", dataset: "b2b.azm.weather.datex", delay: 2 },
  { id: "a2Events", dataset: "b2b.azm.events.datex", everyMinutes: 15, rawOnly: true, delay: 7 },
  { id: "a2Roadworks", dataset: "b2b.azm.roadworks.datex", everyMinutes: 15, rawOnly: true, delay: 7 },
  { id: "a2Signs", dataset: "b2b.azm.vms.status.datex", liveOnly: true, delay: 2 },
  { id: "a2SignTable", dataset: "b2b.azm.vms.table.datex", everyMinutes: DAILY, rawOnly: true, delay: 2 },
  // Croatian Auto Club: covers A2, A8, A9 and the state roads next to the motorways.
  { id: "hakEvents", dataset: "b2b.hak.events.datex", everyMinutes: 15, rawOnly: true, delay: 7 },
  { id: "hakRoadworks", dataset: "b2b.hak.roadworks.datex", everyMinutes: 15, rawOnly: true, delay: 7 },
  { id: "cameras", dataset: "b2b.hac.cameras", everyMinutes: DAILY, rawOnly: true, delay: 2 },
  { id: "hakCameras", dataset: "b2b.hak.cameras.datex", everyMinutes: DAILY, rawOnly: true, delay: 2 },
  // 2.7 MB each: four an hour are enough for the comparison with the old roads.
  { id: "stateRoads", dataset: "b2b.counters.datex", everyMinutes: 15, rawOnly: true, delay: 12 },
  // The same counters for the browser; this version is smaller and has the time of each reading.
  { id: "stateRoads", dataset: "b2b.counters.geojson.full.hr_HR", liveOnly: true, json: true, delay: 2 },
  { id: "hcEvents", dataset: "b2b.hc.events.datex3", everyMinutes: 15, rawOnly: true, delay: 2 },
  // The older format of this dataset answers 401.
  { id: "hcRoadworks", dataset: "b2b.hc.roadworks.datex3", everyMinutes: 15, rawOnly: true, delay: 12 },
  { id: "stateMeteo", dataset: "b2b.weather.datex", everyMinutes: 15, rawOnly: true, delay: 12 },
  // Timetables (GTFS). Each run holds a few files: ZET's alone has 13 MB.
  { id: "zet", dataset: "b2b.gtfs.zet", everyMinutes: DAILY, file: "zip", delay: 17 },
  { id: "hz", dataset: "b2b.gtfs.hz", everyMinutes: DAILY, file: "zip", delay: 22 },
  { id: "jl", dataset: "b2b.gtfs.jl", everyMinutes: DAILY, file: "zip", delay: 22 },
  { id: "at", dataset: "b2b.gtfs.at", everyMinutes: DAILY, file: "zip", delay: 22 },
  { id: "osijekgpp", dataset: "b2b.gtfs.osijekgpp", everyMinutes: DAILY, file: "zip", delay: 27 },
  { id: "pulapromet", dataset: "b2b.gtfs.pulapromet", everyMinutes: DAILY, file: "zip", delay: 27 },
  { id: "karlovac", dataset: "b2b.gtfs.karlovac", everyMinutes: DAILY, file: "zip", delay: 27 },
  { id: "garages", dataset: "b2b.zagreb.javne-garaze.json", everyMinutes: DAILY, file: "json", delay: 27 },
  { id: "bikeParking", dataset: "b2b.zagreb.javna-parkiralista-za-bicikle.json", everyMinutes: DAILY, file: "json", delay: 27 },
  { id: "bikeLanes", dataset: "b2b.zagreb.biciklisticke-staze.json", everyMinutes: DAILY, file: "json", delay: 27 },
];

const DAILY_AT_UTC_MINUTE = 3 * 60;

export function shouldRun(source: SourceConfig, at: Date): boolean {
  const every = source.everyMinutes ?? 5;
  const minuteOfDay = (at.getUTCHours() * 60 + at.getUTCMinutes() - (source.delay ?? 0) + DAILY) % DAILY;
  if (every >= DAILY) return minuteOfDay === DAILY_AT_UTC_MINUTE;
  return minuteOfDay % every === 0;
}

/** Minimal surface of an R2 bucket we use; R2Bucket satisfies it. */
export interface BucketLike {
  put(key: string, value: ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  head(key: string): Promise<unknown | null>;
}

export type CollectEnv = {
  RAW: BucketLike;
  PUBLIC: BucketLike;
  BASE_URL: string;
  PROMET_USERNAME?: string;
  PROMET_PASSWORD?: string;
  PUBLISH_LIVE?: string;
};

export type SourceResult =
  | { source: string; ok: true; key: string; bytes: number }
  | { source: string; ok: false; skipped?: true; reason: string };

/** Kill switch: the pipeline writes this object when R2 storage nears the free limit. */
export const DISABLE_FLAG_KEY = "control/collection-disabled";

export function rawKey(source: string, at: Date): string {
  const iso = at.toISOString();
  return `xml/${source}/${iso.slice(0, 10)}/${iso.slice(11, 13)}${iso.slice(14, 16)}.xml`;
}

/** Cheap XML sniff: first non-whitespace byte (after an optional UTF-8 BOM) must be "<". */
export function looksLikeXml(body: ArrayBuffer): boolean {
  const bytes = new Uint8Array(body, 0, Math.min(body.byteLength, 512));
  let i = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;
  while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) i++;
  if (bytes[i] !== 0x3c) return false;
  // Reject HTML error/login pages served with 200.
  const head = new TextDecoder().decode(bytes.subarray(i, i + 64)).toLowerCase();
  return !head.startsWith("<!doctype html") && !head.startsWith("<html");
}

function authHeader(env: CollectEnv): Record<string, string> {
  // b2b.promet-info.hr answers 401 with WWW-Authenticate: Basic (checked 2026-12-18).
  if (!env.PROMET_USERNAME || !env.PROMET_PASSWORD) return {};
  return { Authorization: `Basic ${btoa(`${env.PROMET_USERNAME}:${env.PROMET_PASSWORD}`)}` };
}

export async function collectSource(
  source: SourceConfig,
  env: CollectEnv,
  at: Date,
  fetchFn: typeof fetch = fetch,
): Promise<SourceResult> {
  if (!source.dataset) return { source: source.id, ok: false, skipped: true, reason: "dataset not configured" };

  let res: Response;
  try {
    res = await fetchFn(new URL(source.dataset, env.BASE_URL).toString(), {
      headers: { Accept: source.file === "zip" ? "application/zip, */*" : source.json || source.file ? "application/json" : "application/xml, text/xml", ...authHeader(env) },
      signal: AbortSignal.timeout(source.file ? 90_000 : 20_000),
    });
  } catch (err) {
    return { source: source.id, ok: false, reason: `fetch failed: ${(err as Error).message}` };
  }
  if (!res.ok) return { source: source.id, ok: false, reason: `HTTP ${res.status}` };

  const body = await res.arrayBuffer();
  if (body.byteLength === 0) return { source: source.id, ok: false, reason: "empty body" };
  if (source.file) {
    const head = new Uint8Array(body, 0, Math.min(2, body.byteLength));
    const good = source.file === "zip" ? head[0] === 0x50 && head[1] === 0x4b : head[0] === 0x7b;
    if (!good) return { source: source.id, ok: false, reason: `not ${source.file}` };
    const key = `gtfs/${source.id}.${source.file}`;
    await env.RAW.put(key, body, { httpMetadata: { contentType: source.file === "zip" ? "application/zip" : "application/json" } });
    return { source: source.id, ok: true, key, bytes: body.byteLength };
  }
  if (source.json) {
    if (new Uint8Array(body, 0, 1)[0] !== 0x7b) return { source: source.id, ok: false, reason: "not JSON" };
  } else if (!looksLikeXml(body)) return { source: source.id, ok: false, reason: "not XML" };

  const key = rawKey(source.id, at);
  const meta = { httpMetadata: { contentType: source.json ? "application/json" : "application/xml" } };
  const liveKey = `live/${source.id}.${source.json ? "json" : "xml"}`;
  if (source.liveOnly) {
    if (env.PUBLISH_LIVE !== "true") return { source: source.id, ok: false, skipped: true, reason: "live publishing is off" };
    await env.PUBLIC.put(liveKey, body, meta);
    return { source: source.id, ok: true, key: liveKey, bytes: body.byteLength };
  }
  await env.RAW.put(key, body, meta);
  if (env.PUBLISH_LIVE === "true" && !source.rawOnly) await env.PUBLIC.put(liveKey, body, meta);
  return { source: source.id, ok: true, key, bytes: body.byteLength };
}

export async function collectAll(
  env: CollectEnv,
  at: Date,
  fetchFn: typeof fetch = fetch,
  sources: readonly SourceConfig[] = SOURCES,
): Promise<SourceResult[]> {
  if (await env.RAW.head(DISABLE_FLAG_KEY)) {
    return sources.map((s) => ({ source: s.id, ok: false, skipped: true, reason: "collection disabled" }) as const);
  }
  const due = sources.filter((s) => shouldRun(s, at));
  // Sources are independent: one failing must not stop the others.
  const settled = await Promise.allSettled(due.map((s) => collectSource(s, env, at, fetchFn)));
  return settled.map((r, i) =>
    r.status === "fulfilled" ? r.value : { source: due[i]!.id, ok: false, reason: `error: ${String(r.reason)}` },
  );
}
