import type {
  Camera,
  CamerasFile,
  ForecastAccuracyFile,
  MeteoFile,
  NetworkFile,
  NowFile,
  RankingsFile,
  RestAreasFile,
  RevenueDayFile,
  RevenueFile,
  SeasonFile,
  SegmentFile,
  StateDayFile,
  StateDaysFile,
  StateHoursFile,
  FerryFile, FerryTimes, StateNetworkFile,
  StateNowFile,
  Status,
  DayFile,
} from "@puls/shared";

/** Public data is served by the web Worker from the puls-public bucket. */
export const DATA_URL = (process.env.NEXT_PUBLIC_DATA_URL ?? "/data").replace(/\/$/, "");

/** Screens stay open for long, so what they read again is renewed after this. */
const KEEP_MS = 5 * 60_000;
const cache = new Map<string, { at: number; data: Promise<unknown> }>();

/** Fetch a public JSON file; null when it does not exist yet. Kept for a few minutes (bust with fresh). */
export function getData<T>(path: string, fresh = false): Promise<T | null> {
  const known = cache.get(path);
  // Two parts of the screen asking at the same moment share one answer.
  if (known && Date.now() - known.at < (fresh ? 5000 : KEEP_MS)) return known.data as Promise<T | null>;
  const p = fetch(`${DATA_URL}/${path}`, { cache: fresh ? "no-store" : "default" })
    .then(async (r) => (r.ok ? ((await r.json()) as T) : null))
    .catch(() => null);
  cache.set(path, { at: Date.now(), data: p });
  return p;
}

export async function getText(path: string): Promise<string | null> {
  try {
    const r = await fetch(`${DATA_URL}/${path}`, { cache: "no-store" });
    return r.ok ? await r.text() : null;
  } catch {
    return null;
  }
}

/** Static lists from the site itself: truck parking (HAC, 2017) and toll stations. */
export type TruckPark = { name: string; segmentId: string; lon: number; lat: number; spaces: number; has: string[] };
export type TollStation = { name: string; road: string; lon: number; lat: number; /** Name in the price list. */ station: string | null };
export type Places = { trucks: TruckPark[]; tolls: TollStation[] };

let places: Promise<Places> | null = null;
const loadPlaces = () =>
  (places ??= fetch("/places.json")
    .then(async (r) => (r.ok ? ((await r.json()) as Places) : { trucks: [], tolls: [] }))
    .catch(() => ({ trucks: [], tolls: [] })));

/** Cameras along the given segments, in driving order. */
export function camerasOn(cameras: readonly Camera[], legs: readonly (Segment | null)[]): Camera[] {
  return legs.flatMap((s) => {
    if (!s) return [];
    const along = (c: Camera) => s.geometry.coordinates.reduce((best, [x, y], i) => ((d) => (d < best.d ? { d, i } : best))(Math.hypot((x! - c.lon) * 0.7, y! - c.lat)), { d: Infinity, i: 0 }).i;
    return cameras.filter((c) => c.segmentId === s.id).sort((a, b) => along(a) - along(b));
  });
}

export const load = {
  places: loadPlaces,
  cameras: () => getData<CamerasFile>("cameras.json"),
  network: () => getData<NetworkFile>("network/segments.geojson"),
  now: (fresh = false) => getData<NowFile>("now.json", fresh),
  status: (fresh = false) => getData<Status>("status.json", fresh),
  segment: (id: string) => getData<SegmentFile>(`segments/${id}.json`),
  rankings: () => getData<RankingsFile>("rankings.json"),
  season: () => getData<SeasonFile>("season.json"),
  revenue: () => getData<RevenueFile>("revenue.json"),
  revenueDay: (date: string) => getData<RevenueDayFile>(`revenue/${date}.json`),
  accuracy: () => getData<ForecastAccuracyFile>("forecast-accuracy.json"),
  meteo: () => getData<MeteoFile>("meteo.json"),
  restAreas: () => getData<RestAreasFile>("rest-areas.json"),
  ferries: () => getData<FerryFile>("ferries.json"),
  ferryTimes: () => getData<FerryTimes>("ferry-times.json"),
  stateNetwork: () => getData<StateNetworkFile>("state-network.json"),
  stateNow: () => getData<StateNowFile>("state-now.json"),
  stateDays: () => getData<StateDaysFile>("state/days.json"),
  stateDay: (date: string) => getData<StateDayFile>(`state/day/${date}.json`),
  stateHours: () => getData<StateHoursFile>("state-hours.json"),
  day: (date: string) => getData<DayFile>(`network/day/${date}.json`),
};

export type Segment = NetworkFile["features"][number];
