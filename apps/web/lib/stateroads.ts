import { alongRoad, siteTraffic, type Camera, type PublicEvent, type StateNetworkFile, type StateNow, type StateNowFile, type StateReport, type StateSite, type StateWeather } from "@puls/shared";
import { distanceKm, type Weather } from "./conditions";
import { getData, load } from "./data";
import { NO_DATA } from "./scale";

/** The map shows the state roads when the chosen road is "D" (all of them) or one of them ("D8"). */
export const isState = (road: string | null) => road !== null && road.startsWith("D");
export const ALL_STATE = "D";

export type StateMetric = "speed" | "vph";
export type SiteValue = { id: string; site: StateSite; vph: number | null; speed: number | null; free: number | null; /** Speed as a share of the speed on a clear road. */ ratio: number | null };
export type StateData = { network: StateNetworkFile; now: StateNowFile | null; sites: SiteValue[]; measuredAtUtc: string | null; live: boolean };

const LIVE_MAX_AGE_MS = 25 * 60_000;
/** One slow lorry is not a jam: with fewer vehicles the mean of the last hour decides. */
const STEADY_VPH = 60;
/** Below this not even the hour says anything. */
const MIN_VPH = 24;
/** The counters send 255 when they do not measure speed. */
const MAX_KMH = 200;

export const STATE_SCALES: Record<StateMetric, { stops: number[]; colors: string[]; format: (v: number) => string }> = {
  speed: { stops: [0.5, 0.65, 0.8, 0.9], colors: ["#8c1c13", "#cf3f2b", "#ea8a2e", "#ecc53f", "#1a8558"], format: (v) => `${Math.round(v * 100)} %` },
  vph: { stops: [50, 100, 250, 500, 1000, 1500], colors: ["#d7e8f0", "#a9cfe0", "#6fb0cf", "#3d88b8", "#2a5f9e", "#253b7a", "#1d1a4f"], format: (v) => `${v}` },
};

export function stateColour(metric: StateMetric, v: SiteValue): string {
  const x = metric === "speed" ? v.ratio : v.vph;
  if (x === null) return NO_DATA;
  const { stops, colors } = STATE_SCALES[metric];
  return colors[stops.filter((s) => x >= s).length]!;
}

type LiveFile = { features: { properties: { ID: string; FlowVehiclesPerHour?: number | null; SpeedAvgKMPerHour?: number | null; UpdatedTS?: string | null } }[] };

/** Joins the last five minutes (live) with the last hour (pipeline). */
export function siteValues(network: StateNetworkFile, now: StateNowFile | null, live: LiveFile | null, at: number): { sites: SiteValue[]; measuredAtUtc: string | null; live: boolean } {
  // Some counters stamp a reading with the end of a period that is still running.
  let newest = 0;
  const readings = (live?.features ?? []).flatMap(({ properties: p }) => {
    const t = Date.parse(p.UpdatedTS ?? "");
    if (!(at - t <= LIVE_MAX_AGE_MS)) return [];
    newest = Math.max(newest, t);
    const v = p.SpeedAvgKMPerHour;
    return [{ siteId: p.ID, vehicleFlowPerHour: p.FlowVehiclesPerHour ?? null, averageSpeedKmh: v && v < MAX_KMH ? v : null }];
  });
  const fresh = siteTraffic(network, readings);
  const sites = Object.entries(network.sites).map(([id, site]): SiteValue => {
    const [hourVph, hourSpeed, free] = now?.sites[id] ?? ([null, null, null] as StateNow);
    const l = fresh.get(id);
    const vph = l?.vph ?? hourVph;
    const steady = l?.speed != null && (l.vph ?? 0) >= STEADY_VPH ? l.speed : (hourVph ?? 0) >= MIN_VPH ? hourSpeed : null;
    return { id, site, vph, speed: l?.speed ?? hourSpeed, free, ratio: steady !== null && free ? steady / free : null };
  });
  return { sites, measuredAtUtc: newest ? new Date(Math.min(newest, at)).toISOString() : (now?.measuredAtUtc ?? null), live: newest > 0 };
}

export async function loadState(): Promise<StateData | null> {
  const [network, now, live] = await Promise.all([load.stateNetwork(), load.stateNow(), getData<LiveFile>("live/stateRoads.json", true)]);
  return network && { network, now, ...siteValues(network, now, live, Date.now()) };
}

export { alongRoad };
export const roadNumber = (road: string) => Number(road.slice(1));

export const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase().trim();

/** "8", "d8" and "dc8" all find the D8; other text finds counters by the settlement. */
export function searchState<T extends { site: StateSite }>(data: { network: StateNetworkFile; sites: readonly T[] }, query: string): { roads: string[]; sites: T[] } {
  const q = plain(query);
  const n = /^(?:dc?)?\s*(\d+)$/.exec(q)?.[1];
  if (n) return { roads: Object.keys(data.network.roads).filter((r) => r.slice(1).startsWith(n)), sites: [] };
  if (q.length < 2) return { roads: [], sites: [] };
  return { roads: [], sites: data.sites.filter((s) => plain(s.site.near).split(/[\s-]+/).some((w, i) => w.startsWith(q) || (i === 0 && plain(s.site.near).startsWith(q)))) };
}

export const nearest = <T extends { lon: number; lat: number }>(items: readonly T[], p: { lon: number; lat: number }, maxKm: number): T[] =>
  items.map((x) => ({ x, d: distanceKm(p, x) })).filter((y) => y.d <= maxKm).sort((a, b) => a.d - b.d).map((y) => y.x);

export const asEvent = (r: StateReport): PublicEvent => ({
  id: r.id,
  type: r.type,
  severity: null,
  road: r.road,
  direction: null,
  position: { lon: r.lon, lat: r.lat },
  segmentIds: [],
  startedAtUtc: r.since ?? "",
  endedAtUtc: null,
  plannedEndUtc: null,
  description: { hr: r.text ?? r.title.hr, en: r.title.en },
  impact: null,
});
export const asCamera = (c: StateNowFile["cameras"][number]): Camera => ({ ...c, segmentId: "" });
export const asWeather = (w: StateWeather): Weather =>
  ({
    id: w.id,
    name: [w.road, w.near].filter(Boolean).join(", "),
    position: { lon: w.lon, lat: w.lat },
    nearestSegmentId: null,
    measuredAtUtc: w.measuredAtUtc,
    windSpeedKmh: w.windSpeedKmh,
    windGustKmh: w.windGustKmh,
    windDirectionDeg: null,
    airTemperatureC: w.airTemperatureC,
    roadSurfaceTemperatureC: w.roadSurfaceTemperatureC,
    relativeHumidityPct: null,
    visibilityM: null,
    roadCondition: null,
    precipitation: null,
    precipitationMmH: null,
    snowDepthM: null,
  }) as Weather;

export type StateRoad = { road: string; from: string; to: string; counters: number };
/** Every road with counters by number, with the places it runs between, so that a number means something. */
export function stateRoadList(network: StateNetworkFile): StateRoad[] {
  const sites = Object.values(network.sites).map((site) => ({ site }));
  return [...new Set(sites.flatMap((s) => s.site.road ?? []))]
    .sort((a, b) => roadNumber(a) - roadNumber(b))
    .map((road) => {
      const on = alongRoad(sites, road);
      return { road, from: on[0]!.site.near, to: on.at(-1)!.site.near, counters: on.length };
    });
}
export const roadEnds = (r: StateRoad | undefined) => (!r ? null : r.from === r.to ? r.from : `${r.from} – ${r.to}`);
/** "Solin 3" where one settlement has several counters on the road. */
export const siteLabel = (s: StateSite, fallback: string) => (s.near ? [s.near, s.no].filter(Boolean).join(" ") : fallback);
