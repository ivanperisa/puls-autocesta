import type { LatLon } from "@puls/shared";

/** A way as returned by Overpass `out body geom`. */
export type OsmWay = {
  type: "way";
  id: number;
  nodes: number[];
  geometry: { lat: number; lon: number }[];
  tags?: Record<string, string>;
};

export type Coord = [lon: number, lat: number];

const R = 6_371_008.8;
const rad = Math.PI / 180;

export function distanceM(a: LatLon, b: LatLon): number {
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function lineLengthM(coords: readonly Coord[]): number {
  let sum = 0;
  for (let i = 1; i < coords.length; i++) {
    const [ax, ay] = coords[i - 1]!;
    const [bx, by] = coords[i]!;
    sum += distanceM({ lat: ay, lon: ax }, { lat: by, lon: bx });
  }
  return sum;
}

/** Road numbers a way carries, from `ref` ("A1;E65" → ["A1", "E65"]). */
export function refsOf(way: OsmWay): string[] {
  return (way.tags?.ref ?? "")
    .split(/[;,]/)
    .map((r) => r.trim().replace(/\s+/g, ""))
    .filter(Boolean);
}

/** One road's carriageways as a directed graph. Motorways are one-way unless tagged otherwise. */
export class RoadGraph {
  readonly pos = new Map<number, LatLon>();
  readonly out = new Map<number, { to: number; m: number }[]>();

  constructor(ways: readonly OsmWay[]) {
    for (const w of ways) {
      const ow = w.tags?.oneway;
      const implied = w.tags?.highway === "motorway" ? "yes" : "no";
      const oneway = ow ?? implied;
      const n = Math.min(w.nodes.length, w.geometry.length);
      for (let i = 0; i < n; i++) this.pos.set(w.nodes[i]!, w.geometry[i]!);
      for (let i = 1; i < n; i++) {
        const a = w.nodes[i - 1]!;
        const b = w.nodes[i]!;
        const m = distanceM(w.geometry[i - 1]!, w.geometry[i]!);
        if (oneway !== "-1") this.edge(a, b, m);
        if (oneway === "-1" || oneway === "no") this.edge(b, a, m);
      }
    }
  }

  private edge(a: number, b: number, m: number) {
    const list = this.out.get(a);
    if (list) list.push({ to: b, m });
    else this.out.set(a, [{ to: b, m }]);
  }

  /** Nodes within `radiusM`, nearest first. */
  near(p: LatLon, radiusM: number, limit: number): { id: number; m: number }[] {
    const found: { id: number; m: number }[] = [];
    const dLat = radiusM / 111_000;
    const dLon = dLat / Math.cos(p.lat * rad);
    for (const [id, q] of this.pos) {
      if (Math.abs(q.lat - p.lat) > dLat || Math.abs(q.lon - p.lon) > dLon) continue;
      const m = distanceM(p, q);
      if (m <= radiusM) found.push({ id, m });
    }
    return found.sort((a, b) => a.m - b.m).slice(0, limit);
  }

  /** Dijkstra from one node, stopping after `maxM`. Returns distances and predecessors. */
  shortest(from: number, maxM: number): { dist: Map<number, number>; prev: Map<number, number> } {
    const dist = new Map<number, number>([[from, 0]]);
    const prev = new Map<number, number>();
    const heap = new MinHeap();
    heap.push(0, from);
    while (heap.size > 0) {
      const [d, u] = heap.pop()!;
      if (d > (dist.get(u) ?? Infinity) || d > maxM) continue;
      for (const { to, m } of this.out.get(u) ?? []) {
        const nd = d + m;
        if (nd < (dist.get(to) ?? Infinity)) {
          dist.set(to, nd);
          prev.set(to, u);
          heap.push(nd, to);
        }
      }
    }
    return { dist, prev };
  }

  path(prev: Map<number, number>, from: number, to: number): Coord[] {
    const ids = [to];
    while (ids[ids.length - 1] !== from) {
      const p = prev.get(ids[ids.length - 1]!);
      if (p === undefined) return [];
      ids.push(p);
    }
    return ids.reverse().map((id) => {
      const q = this.pos.get(id)!;
      return [q.lon, q.lat];
    });
  }
}

class MinHeap {
  private a: [number, number][] = [];
  get size() {
    return this.a.length;
  }
  push(k: number, v: number) {
    const a = this.a;
    a.push([k, v]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p]![0] <= a[i]![0]) break;
      [a[p], a[i]] = [a[i]!, a[p]!];
      i = p;
    }
  }
  pop(): [number, number] | undefined {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length > 0 && last) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l]![0] < a[m]![0]) m = l;
        if (r < a.length && a[r]![0] < a[m]![0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return top;
  }
}

export type RouteResult = {
  coords: Coord[];
  source: "osm" | "straight";
  /** Routed length divided by HAC's length; far from 1 means a suspicious match. */
  lengthRatio: number | null;
};

/** How far (m) from a HAC junction point the carriageway may be. */
export const SNAP_RADIUS_M = 800;

/**
 * Route from one junction to the next along the road's carriageways, in driving direction.
 * One-way carriageways keep the two directions apart: starting on the wrong one cannot reach the end.
 * Among candidate start/end nodes, the route whose length best matches HAC's chainage wins.
 */
export function routeSegment(graph: RoadGraph, from: LatLon, to: LatLon, expectedM: number): RouteResult {
  const starts = graph.near(from, SNAP_RADIUS_M, 12);
  const ends = graph.near(to, SNAP_RADIUS_M, 12);
  let best: { coords: Coord[]; score: number; len: number } | null = null;
  const maxM = expectedM * 1.6 + 2 * SNAP_RADIUS_M;
  for (const s of starts) {
    const { dist, prev } = graph.shortest(s.id, maxM);
    for (const e of ends) {
      const d = dist.get(e.id);
      if (d === undefined || d === 0) continue;
      // Snap distance counts double: prefer a route that starts and ends at the junctions.
      const score = Math.abs(d - expectedM) + 2 * (s.m + e.m);
      if (!best || score < best.score) best = { coords: graph.path(prev, s.id, e.id), score, len: d };
    }
  }
  if (best && best.coords.length >= 2) {
    return { coords: best.coords, source: "osm", lengthRatio: Math.round((best.len / expectedM) * 1000) / 1000 };
  }
  return { coords: [[from.lon, from.lat], [to.lon, to.lat]], source: "straight", lengthRatio: null };
}

/** Douglas–Peucker in local metres; keeps the line's ends. */
export function simplify(coords: readonly Coord[], toleranceM: number): Coord[] {
  if (coords.length <= 2) return [...coords];
  const lat0 = coords[0]![1] * rad;
  const kx = R * rad * Math.cos(lat0);
  const ky = R * rad;
  const xy = coords.map(([x, y]) => [x * kx, y * ky] as const);
  const keep = new Uint8Array(coords.length);
  keep[0] = keep[coords.length - 1] = 1;
  const stack: [number, number][] = [[0, coords.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const [ax, ay] = xy[i]!;
    const [bx, by] = xy[j]!;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let worst = -1;
    let worstD = 0;
    for (let k = i + 1; k < j; k++) {
      const [px, py] = xy[k]!;
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > worstD) {
        worstD = d;
        worst = k;
      }
    }
    if (worst > 0 && worstD > toleranceM) {
      keep[worst] = 1;
      stack.push([i, worst], [worst, j]);
    }
  }
  return coords.filter((_, k) => keep[k]).map(([x, y]) => [round5(x), round5(y)]);
}

const round5 = (v: number) => Math.round(v * 1e5) / 1e5;

/** Distance (m) from a point to a line, for checking which carriageway a counter sits on. */
export function pointToLineM(p: LatLon, coords: readonly Coord[]): number {
  let best = Infinity;
  const kx = R * rad * Math.cos(p.lat * rad);
  const ky = R * rad;
  const px = p.lon * kx;
  const py = p.lat * ky;
  for (let i = 1; i < coords.length; i++) {
    const ax = coords[i - 1]![0] * kx;
    const ay = coords[i - 1]![1] * ky;
    const bx = coords[i]![0] * kx;
    const by = coords[i]![1] * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
    best = Math.min(best, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)));
  }
  return best;
}

/** Overpass query: Croatian motorways (and A-numbered trunk stretches) with node ids and geometry. */
export const OVERPASS_QUERY = `[out:json][timeout:180];
area["ISO3166-1"="HR"][admin_level=2]->.hr;
way["highway"~"^(motorway|trunk)$"]["ref"~"A[0-9]"](area.hr);
out body geom;`;
