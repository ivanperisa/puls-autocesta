import { type CounterReading, type LatLon, type OldRoadsFile, type OldRoadsNowFile, type RoadEvent } from "@puls/shared";
import { distanceM, pointToLineM, refsOf, simplify, type Coord, type OsmWay } from "./geometry";

/** State roads people take instead of a motorway (OLD_ROADS_QUERY), cut into short edges the browser can route over. */
const EDGE_MAX_M = 5000;
const SIMPLIFY_M = 40;
/** Roundabouts and town streets without the road's number leave gaps; the drive goes on across them. */
const GAP_MAX_M = 6000;
const DEAD_END_GAP_M = 3000;
/** Through Zagreb the old roads have no number (D1 from Zaprešić and D3 from Popovec to D1 in the south); in Split D1 ends short of D8. */
const CITY_LINKS: [LatLon, LatLon][] = [
  [{ lat: 45.85324, lon: 15.82764 }, { lat: 45.75905, lon: 15.90313 }],
  [{ lat: 45.85229, lon: 16.1477 }, { lat: 45.75905, lon: 15.90313 }],
  [{ lat: 43.52822, lon: 16.49443 }, { lat: 43.5191, lon: 16.48155 }],
];
const CITY_KMH = 40;
const CITY_DETOUR = 1.25;
const COUNTER_MAX_OFFSET_M = 30;
const DEFAULT_LIMIT_KMH = 80;

/** Lanes of one counter share the number: "COUNTER:KARL:4003-21" → "4003". */
export const counterSite = (id: string) => /:(\w+)-\d+$/.exec(id)?.[1] ?? id;

const round5 = (v: number) => Math.round(v * 1e5) / 1e5;

function limitOf(w: OsmWay): number {
  const v = Number(/^\d+$/.exec(w.tags?.maxspeed ?? "")?.[0] ?? NaN);
  return v >= 20 && v <= 130 ? v : DEFAULT_LIMIT_KMH;
}

export function buildOldRoads(ways: readonly OsmWay[], counters: readonly { id: string; position: LatLon }[]): OldRoadsFile {
  const pos = new Map<number, LatLon>();
  type Hop = { to: number; m: number; s: number; road: string };
  const next = new Map<number, Hop[]>();
  const link = (a: number, b: number, m: number, s: number, road: string) => {
    if ((next.get(a) ?? []).some((h) => h.to === b)) return;
    (next.get(a) ?? next.set(a, []).get(a)!).push({ to: b, m, s, road });
    (next.get(b) ?? next.set(b, []).get(b)!).push({ to: a, m, s, road });
  };
  for (const w of ways) {
    const road = refsOf(w).find((r) => /^D\d+$/.test(r)) ?? "";
    const limit = limitOf(w);
    w.nodes.forEach((n, i) => pos.set(n, w.geometry[i]!));
    for (let i = 1; i < w.nodes.length; i++) {
      const m = distanceM(w.geometry[i - 1]!, w.geometry[i]!);
      link(w.nodes[i - 1]!, w.nodes[i]!, m, m / (limit / 3.6), road);
    }
  }
  for (const [p, q] of CITY_LINKS) {
    const near = (x: LatLon) => [...next.keys()].reduce((a, b) => (distanceM(pos.get(b)!, x) < distanceM(pos.get(a)!, x) ? b : a), next.keys().next().value!);
    const [a, b] = [near(p), near(q)];
    if (a === undefined || a === b || distanceM(pos.get(a)!, p) > 1000 || distanceM(pos.get(b)!, q) > 1000) continue;
    const m = distanceM(p, q) * CITY_DETOUR;
    link(a, b, m, m / (CITY_KMH / 3.6), "");
  }
  // A road that stops and goes on a little farther: towns where another street carries it.
  const ends = [...next].filter(([, hops]) => hops.length === 1).map(([n]) => n);
  const pairs = ends
    .flatMap((a, i) => ends.slice(i + 1).map((b) => ({ a, b, m: distanceM(pos.get(a)!, pos.get(b)!) })))
    .filter(({ a, b, m }) => m <= DEAD_END_GAP_M && next.get(a)![0]!.road === next.get(b)![0]!.road && next.get(a)![0]!.to !== b)
    .sort((x, y) => x.m - y.m);
  /** Whether a short drive already connects the two ends. */
  const connected = (from: number, to: number, maxM: number) => {
    const best = new Map([[from, 0]]);
    const queue = [from];
    while (queue.length) {
      const n = queue.shift()!;
      if (n === to) return true;
      for (const h of next.get(n)!) {
        const d = best.get(n)! + h.m;
        if (d <= maxM && d < (best.get(h.to) ?? Infinity)) (best.set(h.to, d), queue.push(h.to));
      }
    }
    return false;
  };
  for (const { a, b, m } of pairs) if (!connected(a, b, 3 * m + 300)) link(a, b, m, m / (50 / 3.6), next.get(a)![0]!.road);
  bridgeGaps(pos, next, link);

  // Merge plain runs of nodes into edges.
  const keep = (n: number) => {
    const hops = next.get(n)!;
    return hops.length !== 2 || hops[0]!.road !== hops[1]!.road;
  };
  const nodes: number[] = [];
  const index = new Map<number, number>();
  const at = (n: number) => index.get(n) ?? (index.set(n, nodes.length), nodes.push(n) - 1);
  const edges: OldRoadsFile["edges"] = [];
  const used = new Set<string>();
  const walk = (start: number, first: Hop) => {
    let from = start;
    let prev = start;
    let hop = first;
    let m = 0;
    let s = 0;
    let line: Coord[] = [coord(pos.get(start)!)];
    for (;;) {
      const key = prev < hop.to ? `${prev}|${hop.to}` : `${hop.to}|${prev}`;
      if (used.has(key)) return;
      used.add(key);
      m += hop.m;
      s += hop.s;
      line.push(coord(pos.get(hop.to)!));
      const here = hop.to;
      const stop = keep(here);
      if (stop || m >= EDGE_MAX_M) {
        edges.push({ a: at(from), b: at(here), road: hop.road, m: Math.round(m), s: Math.round(s), line: simplify(line, SIMPLIFY_M).map(([x, y]) => [round5(x), round5(y)]), sites: [] });
        if (stop) return;
        from = here;
        m = 0;
        s = 0;
        line = [coord(pos.get(here)!)];
      }
      const onward = next.get(here)!.find((h) => h.to !== prev);
      if (!onward) return;
      prev = here;
      hop = onward;
    }
  };
  for (const n of next.keys()) if (keep(n)) for (const h of next.get(n)!) walk(n, h);

  const sites = new Map<string, LatLon>();
  for (const c of counters) if (!sites.has(counterSite(c.id))) sites.set(counterSite(c.id), c.position);
  for (const [id, p] of sites) {
    let best: { e: OldRoadsFile["edges"][number]; m: number } | null = null;
    for (const e of edges) {
      const [x, y] = e.line[0]!;
      if (Math.abs(x - p.lon) > 0.12 || Math.abs(y - p.lat) > 0.09) continue;
      const m = pointToLineM(p, e.line);
      if (m <= COUNTER_MAX_OFFSET_M + SIMPLIFY_M && (!best || m < best.m)) best = { e, m };
    }
    best?.e.sites.push(id);
  }
  return { version: 1, nodes: nodes.map((n) => coord(pos.get(n)!).map(round5) as [number, number]), edges };
}

const coord = (p: LatLon): Coord => [p.lon, p.lat];

type Link = (a: number, b: number, m: number, s: number, road: string) => void;

/** Join separate pieces of the network at their closest points, nearest pair first. */
function bridgeGaps(pos: Map<number, LatLon>, next: Map<number, { to: number }[]>, link: Link): void {
  for (;;) {
    const group = new Map<number, number>();
    let count = 0;
    for (const n of next.keys()) {
      if (group.has(n)) continue;
      const stack = [n];
      group.set(n, count);
      while (stack.length) for (const { to } of next.get(stack.pop()!)!) if (!group.has(to)) (group.set(to, count), stack.push(to));
      count++;
    }
    if (count < 2) return;
    const cells = new Map<string, number[]>();
    const cell = (p: LatLon) => [Math.floor(p.lon / 0.08), Math.floor(p.lat / 0.06)] as const;
    for (const n of group.keys()) {
      const k = cell(pos.get(n)!).join();
      (cells.get(k) ?? cells.set(k, []).get(k)!).push(n);
    }
    const sizes = new Map<number, number>();
    for (const g of group.values()) sizes.set(g, (sizes.get(g) ?? 0) + 1);
    const largest = [...sizes].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    let best: { a: number; b: number; m: number } | null = null;
    for (const [a, g] of group) {
      if (g === largest) continue;
      const p = pos.get(a)!;
      const [cx, cy] = cell(p);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (const b of cells.get(`${cx + dx},${cy + dy}`) ?? []) {
            if (group.get(b) === g) continue;
            const m = distanceM(p, pos.get(b)!);
            if (m <= GAP_MAX_M && (!best || m < best.m)) best = { a, b, m };
          }
    }
    if (!best) return;
    link(best.a, best.b, best.m, best.m / (50 / 3.6), "");
  }
}

/** Traffic at every counter next to the old roads: mean flow over the last snapshots, both directions together. */
export function oldRoadsNow(o: { now: Date; roads: OldRoadsFile; readings: readonly CounterReading[]; events: readonly RoadEvent[] }): OldRoadsNowFile {
  const wanted = new Set(o.roads.edges.flatMap((e) => e.sites));
  const lanes = new Map<string, Map<string, CounterReading[]>>();
  let newest = "";
  for (const r of o.readings) {
    const site = counterSite(r.siteId);
    if (!wanted.has(site)) continue;
    if (r.measuredAtUtc > newest) newest = r.measuredAtUtc;
    const m = lanes.get(site) ?? lanes.set(site, new Map()).get(site)!;
    (m.get(r.siteId) ?? m.set(r.siteId, []).get(r.siteId)!).push(r);
  }
  const sites: OldRoadsNowFile["sites"] = {};
  for (const [site, byLane] of lanes) {
    let vph = 0;
    let weight = 0;
    let speed = 0;
    let complete = true;
    for (const rs of byLane.values()) {
      const flows = rs.flatMap((r) => r.vehicleFlowPerHour ?? []);
      if (flows.length === 0) {
        complete = false;
        break;
      }
      vph += flows.reduce((a, b) => a + b, 0) / flows.length;
      for (const r of rs) {
        if (r.averageSpeedKmh === null || !r.vehicleFlowPerHour) continue;
        speed += r.averageSpeedKmh * r.vehicleFlowPerHour;
        weight += r.vehicleFlowPerHour;
      }
    }
    if (complete) sites[site] = [Math.round(vph), weight ? Math.round(speed / weight) : null];
  }
  const events = o.events.flatMap((e) => {
    const road = /^D(\d+)/.exec(e.road ?? "")?.[0];
    if (!road || !e.position || e.endedAtUtc !== null) return [];
    const on = o.roads.edges.findIndex((x) => x.road === road && pointToLineM(e.position!, x.line) <= 300);
    return on < 0 ? [] : [{ edge: on, type: e.type, hr: e.description.hr }];
  });
  return { version: 1, generatedAtUtc: o.now.toISOString(), measuredAtUtc: newest || null, sites, events };
}

