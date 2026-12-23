import type {
  ForecastAccuracyFile,
  MeteoFile,
  NetworkFile,
  NowFile,
  RankingsFile,
  RestAreasFile,
  RevenueFile,
  SeasonFile,
  SegmentFile,
  Status,
  DayFile,
} from "@puls/shared";

/** Public data is served by the web Worker from the puls-public bucket. */
export const DATA_URL = (process.env.NEXT_PUBLIC_DATA_URL ?? "/data").replace(/\/$/, "");

const cache = new Map<string, Promise<unknown>>();

/** Fetch a public JSON file; null when it does not exist yet. Cached per page load (bust with fresh). */
export function getData<T>(path: string, fresh = false): Promise<T | null> {
  if (!fresh && cache.has(path)) return cache.get(path) as Promise<T | null>;
  const p = fetch(`${DATA_URL}/${path}`, { cache: fresh ? "no-store" : "default" })
    .then(async (r) => (r.ok ? ((await r.json()) as T) : null))
    .catch(() => null);
  cache.set(path, p);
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

export const load = {
  network: () => getData<NetworkFile>("network/segments.geojson"),
  now: (fresh = false) => getData<NowFile>("now.json", fresh),
  status: (fresh = false) => getData<Status>("status.json", fresh),
  segment: (id: string) => getData<SegmentFile>(`segments/${id}.json`),
  rankings: () => getData<RankingsFile>("rankings.json"),
  season: () => getData<SeasonFile>("season.json"),
  revenue: () => getData<RevenueFile>("revenue.json"),
  accuracy: () => getData<ForecastAccuracyFile>("forecast-accuracy.json"),
  meteo: () => getData<MeteoFile>("meteo.json"),
  restAreas: () => getData<RestAreasFile>("rest-areas.json"),
  day: (date: string) => getData<DayFile>(`network/day/${date}.json`),
};

export type Segment = NetworkFile["features"][number];
