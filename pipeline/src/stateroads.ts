import {
  alongRoad,
  localParts,
  meanSpeed,
  utcHoursOfLocalDate,
  vehiclesOf,
  type StateDayFile,
  type StateDaysFile,
  siteTraffic,
  type CameraPlace,
  type CounterReading,
  type LatLon,
  type RoadReport,
  type StateHoursFile,
  type StateNetworkFile,
  type StateNow,
  type StateNowFile,
  type StateReport,
  type StateSite,
  type StateWeather,
  type WeatherReading,
} from "@puls/shared";
import { distanceM, pointToLineM, refsOf, simplify, type Coord, type OsmWay } from "./geometry";
import type { SegmentFeature } from "./network";

const ROAD_MAX_M = 60;
const SAME_SITE_M = 40;
/** A town a little farther says more than the hamlet next to the counter. */
const TOWN_BONUS_M = 2500;
const DRAW_TOLERANCE_M = 60;
/** Closer to a motorway than this, a camera belongs to the motorway screens. */
const MOTORWAY_M = 250;
const SAME_STATION_M = 2500;

export type OsmPlace = { type: "node"; id: number; lat: number; lon: number; tags?: Record<string, string> };

const stateRefs = (w: OsmWay) => refsOf(w).map((r) => r.replace(/^DC/, "D")).filter((r) => /^D\d+$/.test(r));
const at = (c: LatLon): Coord => [c.lon, c.lat];
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
const roundLine = (line: readonly Coord[]) => line.map(([x, y]): [number, number] => [round(x, 4), round(y, 4)]);

/** Joins ways that meet end to end, so that a road is a few long lines instead of thousands of short ones. */
function chain(ways: readonly OsmWay[]): Coord[][] {
  const ends = new Map<number, OsmWay[]>();
  const add = (n: number, w: OsmWay) => (ends.get(n) ?? ends.set(n, []).get(n)!).push(w);
  for (const w of ways) (add(w.nodes[0]!, w), add(w.nodes.at(-1)!, w));
  const used = new Set<number>();
  const out: Coord[][] = [];
  for (const start of ways) {
    if (used.has(start.id)) continue;
    used.add(start.id);
    let line = start.geometry.map(at);
    for (const side of [1, 0]) {
      let node = side ? start.nodes.at(-1)! : start.nodes[0]!;
      for (;;) {
        const w = ends.get(node)?.find((x) => !used.has(x.id));
        if (!w) break;
        used.add(w.id);
        const forward = w.nodes[0] === node;
        const part = (forward ? w.geometry : [...w.geometry].reverse()).map(at);
        node = forward ? w.nodes.at(-1)! : w.nodes[0]!;
        line = side ? [...line, ...part.slice(1)] : [...part.reverse(), ...line.slice(1)];
      }
    }
    out.push(line);
  }
  return out;
}

export function buildStateNetwork(ways: readonly OsmWay[], places: readonly OsmPlace[], lanes: readonly { id: string; position: LatLon }[]): StateNetworkFile {
  const byRoad = new Map<string, OsmWay[]>();
  for (const w of ways) for (const r of stateRefs(w)) (byRoad.get(r) ?? byRoad.set(r, []).get(r)!).push(w);
  const roads: StateNetworkFile["roads"] = {};
  for (const r of [...byRoad.keys()].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))) roads[r] = chain(byRoad.get(r)!).map((l) => roundLine(simplify(l, DRAW_TOLERANCE_M)));

  // The number in the id joins the lanes of most counters; the rest stand in the same place.
  const groups: { p: LatLon; key: string | null; lanes: string[] }[] = [];
  for (const { id, position } of lanes) {
    const key = /^COUNTER:KARL:(\w+)-\d+$/.exec(id)?.[1] ?? null;
    const g = groups.find((x) => (key !== null && x.key === key) || (distanceM(x.p, position) <= SAME_SITE_M && (key === null || x.key === null)));
    if (g) g.lanes.push(id);
    else groups.push({ p: position, key, lanes: [id] });
  }
  const sites: Record<string, StateSite> = {};
  for (const g of groups) {
    const id = g.key ?? g.lanes[0]!.replace(/\W+/g, "-");
    sites[id] = { lon: round(g.p.lon, 5), lat: round(g.p.lat, 5), road: roadAt(g.p, ways), near: nearestPlace(g.p, places), lanes: g.lanes };
  }
  const listed = Object.values(sites).map((site) => ({ site }));
  for (const road of new Set(listed.flatMap((s) => s.site.road ?? []))) {
    const on = alongRoad(listed, road);
    for (const { site } of on) {
      const same = on.filter((o) => o.site.near === site.near);
      if (same.length > 1) site.no = same.findIndex((o) => o.site === site) + 1;
    }
  }
  return { version: 1, roads, sites };
}

function roadAt(p: LatLon, ways: readonly OsmWay[]): string | null {
  let best: { road: string; m: number } | null = null;
  for (const w of ways) {
    const road = stateRefs(w)[0];
    if (!road || !w.geometry.some((q) => Math.abs(q.lat - p.lat) < 0.03 && Math.abs(q.lon - p.lon) < 0.04)) continue;
    const m = pointToLineM(p, w.geometry.map(at));
    if (m <= ROAD_MAX_M && (!best || m < best.m)) best = { road, m };
  }
  return best?.road ?? null;
}

function nearestPlace(p: LatLon, places: readonly OsmPlace[]): string {
  let best: { name: string; m: number } | null = null;
  for (const c of places) {
    if (Math.abs(c.lat - p.lat) > 0.2 || Math.abs(c.lon - p.lon) > 0.3) continue;
    const m = distanceM(p, c) - (c.tags?.place === "village" ? 0 : TOWN_BONUS_M);
    if (!best || m < best.m) best = { name: c.tags?.name ?? "", m };
  }
  return best?.name ?? "";
}

export type StateHour = { siteId: string; hourUtc: string; vph: number | null; speed: number | null };

const FREE_MIN_HOURS = 12;
const FREE_MIN_VPH = 10;
/** Speed when the road is clear: the 85th percentile of the hourly means. */
export function freeSpeeds(hours: readonly StateHour[]): Map<string, number> {
  const by = new Map<string, number[]>();
  for (const h of hours) if (h.speed !== null && (h.vph ?? 0) >= FREE_MIN_VPH) (by.get(h.siteId) ?? by.set(h.siteId, []).get(h.siteId)!).push(h.speed);
  const out = new Map<string, number>();
  for (const [id, v] of by) if (v.length >= FREE_MIN_HOURS) out.set(id, v.sort((a, b) => a - b)[Math.floor(v.length * 0.85)]!);
  return out;
}

const plain = (s: string | null) => (s ?? "").toLowerCase().replace(/[^\p{L}\d]/gu, "");
/** Some Auto Club notices hold only the name of the road and its length. */
const empty = (s: string | null) => s === null || /\(\d+\+\d+ km\)$/.test(s) || !/\s\S+\s\S+\s/.test(s);

/** Notices away from the motorways. The Auto Club repeats those of Hrvatske ceste, word for word. */
export function stateReports(own: readonly RoadReport[], hak: readonly RoadReport[]): StateReport[] {
  const seen = new Set<string>();
  const out: StateReport[] = [];
  for (const r of [...own, ...hak]) {
    if (r.road?.startsWith("A") || (hak.includes(r) && empty(r.text))) continue;
    const key = plain(r.text ?? r.title.hr);
    if (seen.has(key)) continue;
    seen.add(key);
    // Without a number of a road, a notice that names a motorway belongs to it.
    if (!r.road && /autocest[ieau] A\d/i.test(r.text ?? r.title.hr ?? "")) continue;
    const line = r.line && roundLine(simplify(r.line, 15));
    out.push({ id: r.id, type: r.type, road: r.road, lon: round(r.position.lon, 5), lat: round(r.position.lat, 5), ...(line && line.length > 1 ? { line } : {}), title: r.title, text: r.text, since: r.startedAtUtc });
  }
  return out;
}

const nearestSite = (p: LatLon, network: StateNetworkFile) =>
  Object.values(network.sites).reduce<{ s: StateSite; m: number } | null>((best, s) => ((m) => (!best || m < best.m ? { s, m } : best))(distanceM(p, s)), null);

/** The Pelješac bridge sends metres per second, all others kilometres per hour. */
const kmh = (id: string, v: number | null) => (v === null ? null : round(id.startsWith("PELJESAC") ? v * 3.6 : v, 1));

/** Latest reading per place; neighbouring sensors count as one station. */
export function stateWeather(readings: readonly (WeatherReading & { position: LatLon | null })[], network: StateNetworkFile, now: Date): StateWeather[] {
  const out: StateWeather[] = [];
  for (const r of [...readings].sort((a, b) => b.measuredAtUtc.localeCompare(a.measuredAtUtc))) {
    if (!r.position || now.getTime() - Date.parse(r.measuredAtUtc) > 2 * 3_600_000) continue;
    const p = r.position;
    const v = { windSpeedKmh: kmh(r.stationId, r.windSpeedKmh), windGustKmh: kmh(r.stationId, r.windGustKmh), airTemperatureC: r.airTemperatureC, roadSurfaceTemperatureC: r.roadSurfaceTemperatureC };
    const known = out.find((w) => distanceM(p, w) <= SAME_STATION_M);
    if (known) {
      known.airTemperatureC ??= v.airTemperatureC;
      known.roadSurfaceTemperatureC ??= v.roadSurfaceTemperatureC;
      if ((v.windGustKmh ?? -1) > (known.windGustKmh ?? -1)) (known.windGustKmh = v.windGustKmh), (known.windSpeedKmh = v.windSpeedKmh);
      continue;
    }
    const near = nearestSite(p, network);
    out.push({ id: r.stationId, lon: round(p.lon, 5), lat: round(p.lat, 5), road: near && near.m < 10_000 ? near.s.road : null, near: near?.s.near ?? "", measuredAtUtc: r.measuredAtUtc, ...v });
  }
  return out;
}

/** Cameras that no motorway screen shows. */
export function stateCameras(cameras: readonly CameraPlace[], segments: readonly SegmentFeature[]): StateNowFile["cameras"] {
  const seen = new Set<string>();
  return cameras.flatMap((c) => {
    if (seen.has(c.url)) return [];
    seen.add(c.url);
    const onMotorway = segments.some((f) => {
      const [x, y] = f.geometry.coordinates[0]!;
      return Math.abs(x - c.position.lon) < 0.6 && Math.abs(y - c.position.lat) < 0.5 && pointToLineM(c.position, f.geometry.coordinates) <= MOTORWAY_M;
    });
    return onMotorway ? [] : [{ id: c.id, url: c.url, title: c.title ?? "", lon: round(c.position.lon, 5), lat: round(c.position.lat, 5) }];
  });
}

export function stateNow(o: Omit<StateNowFile, "version" | "generatedAtUtc" | "measuredAtUtc" | "sites"> & { now: Date; network: StateNetworkFile; readings: readonly CounterReading[]; free: ReadonlyMap<string, number> }): StateNowFile {
  const sites: Record<string, StateNow> = {};
  for (const [id, v] of siteTraffic(o.network, o.readings)) sites[id] = [v.vph, v.speed, o.free.get(id) ?? null];
  const measuredAtUtc = o.readings.reduce((a, r) => (r.measuredAtUtc > a ? r.measuredAtUtc : a), "") || null;
  return { version: 1, generatedAtUtc: o.now.toISOString(), measuredAtUtc, sites, reports: o.reports, cameras: o.cameras, weather: o.weather };
}

export function stateHours(rows: readonly StateHour[], hoursUtc: string[]): StateHoursFile {
  const index = new Map(hoursUtc.map((h, i) => [h, i]));
  const sites: StateHoursFile["sites"] = {};
  for (const r of rows) {
    const i = index.get(r.hourUtc);
    if (i === undefined) continue;
    const s = (sites[r.siteId] ??= { vph: hoursUtc.map(() => null), speed: hoursUtc.map(() => null) });
    s.vph[i] = r.vph;
    s.speed[i] = r.speed;
  }
  return { version: 1, hoursUtc, sites };
}

/** A first day of which only the last hours were collected says nothing. */
const MIN_DAY_HOURS = 12;
const KEEP_DAYS = 90;

/** One file for every local day the rows touch, up to the last finished hour. */
export function stateDays(rows: readonly StateHour[], today: string): StateDayFile[] {
  const known = new Set(rows.map((r) => r.hourUtc));
  return [...new Set([...known].map((h) => localParts(h).date))].sort().flatMap((date) => {
    const hoursUtc = utcHoursOfLocalDate(date);
    if (date !== today && hoursUtc.filter((h) => known.has(h)).length < MIN_DAY_HOURS) return [];
    return [{ ...stateHours(rows, hoursUtc), date }];
  });
}

/** Adds finished days to the history. */
export function stateHistory(old: StateDaysFile | null, days: readonly StateDayFile[], today: string, free: ReadonlyMap<string, number>): StateDaysFile {
  const done = new Map(days.filter((d) => d.date !== today).map((d) => [d.date, d]));
  const dates = [...new Set([...(old?.dates ?? []), ...done.keys()])].sort().slice(-KEEP_DAYS);
  const ids = [...new Set([...Object.keys(old?.sites ?? {}), ...[...done.values()].flatMap((d) => Object.keys(d.sites))])].sort();
  const sites: StateDaysFile["sites"] = {};
  for (const id of ids) {
    const before = old?.sites[id];
    const at = (date: string) => {
      const day = done.get(date);
      const i = old?.dates.indexOf(date) ?? -1;
      const s = day?.sites[id];
      if (day) return s ? { vehicles: vehiclesOf(s.vph), speed: meanSpeed(s.vph, s.speed) } : { vehicles: null, speed: null };
      return { vehicles: before?.vehicles[i] ?? null, speed: before?.speed[i] ?? null };
    };
    const all = dates.map(at);
    if (all.some((x) => x.vehicles !== null)) sites[id] = { vehicles: all.map((x) => x.vehicles), speed: all.map((x) => x.speed) };
  }
  return { version: 1, dates, free: Object.fromEntries(free), sites };
}
