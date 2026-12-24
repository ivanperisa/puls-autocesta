import type { OldRoadsFile, OldRoadsNowFile } from "@puls/shared";
import { distanceKm } from "./conditions";
import { getData, type Segment } from "./data";

export type OldTrip = {
  km: number;
  /** At the speed limits, without stops. */
  s: number;
  roads: string[];
  lines: [number, number][][];
  busiest: { vph: number; speed: number | null; road: string } | null;
  works: { road: string; hr: string | null }[];
};

/** Farther than this from both ends there is no old road beside the motorway. */
const ACCESS_MAX_KM = 10;
const ACCESS_KMH = 50;
/** Roads to the junction are not straight. */
const ACCESS_DETOUR = 1.3;
/** A way round through another region is no alternative. */
const LENGTH_MAX = 1.8;

type At = [number, number];

export function findOldRoad(file: OldRoadsFile, now: OldRoadsNowFile | null, from: At, to: At, motorwayKm: number): OldTrip | null {
  const km = (p: At, q: At) => distanceKm({ lon: p[0], lat: p[1] }, { lon: q[0], lat: q[1] });
  const nearest = (p: At) => file.nodes.reduce<{ i: number; km: number }>((best, n, i) => (km(n, p) < best.km ? { i, km: km(n, p) } : best), { i: -1, km: Infinity });
  const [a, b] = [nearest(from), nearest(to)];
  if (a.km > ACCESS_MAX_KM || b.km > ACCESS_MAX_KM || a.i === b.i) return null;

  const next = new Map<number, number[]>();
  file.edges.forEach((e, i) => {
    for (const n of [e.a, e.b]) (next.get(n) ?? next.set(n, []).get(n)!).push(i);
  });
  const time = new Map([[a.i, 0]]);
  const via = new Map<number, { edge: number; from: number }>();
  const open = new Set([a.i]);
  while (open.size) {
    let node = -1;
    for (const n of open) if (node < 0 || time.get(n)! < time.get(node)!) node = n;
    if (node === b.i) break;
    open.delete(node);
    for (const i of next.get(node) ?? []) {
      const e = file.edges[i]!;
      const other = e.a === node ? e.b : e.a;
      const s = time.get(node)! + e.s;
      if (s >= (time.get(other) ?? Infinity)) continue;
      time.set(other, s);
      via.set(other, { edge: i, from: node });
      open.add(other);
    }
  }
  if (!via.has(b.i)) return null;
  const path: number[] = [];
  for (let n = b.i; n !== a.i; n = via.get(n)!.from) path.unshift(via.get(n)!.edge);

  const accessKm = (a.km + b.km) * ACCESS_DETOUR;
  const edges = path.map((i) => file.edges[i]!);
  const total = edges.reduce((s, e) => s + e.m, 0) / 1000 + accessKm;
  if (total > motorwayKm * LENGTH_MAX) return null;
  const counted = edges.flatMap((e) =>
    e.sites.flatMap((id) => {
      const v = now?.sites[id];
      return v ? [{ vph: v[0], speed: v[1], road: e.road }] : [];
    }),
  );
  return {
    km: total,
    s: edges.reduce((s, e) => s + e.s, 0) + (accessKm / ACCESS_KMH) * 3600,
    roads: [...new Set(edges.map((e) => e.road).filter(Boolean))],
    lines: edges.map((e) => e.line),
    busiest: counted.sort((x, y) => y.vph - x.vph)[0] ?? null,
    works: (now?.events ?? []).filter((e) => path.includes(e.edge)).map((e) => ({ road: file.edges[e.edge]!.road, hr: e.hr })),
  };
}

/** The state road beside a motorway trip; null when there is none. */
export async function loadOldRoad(legs: Segment[]): Promise<OldTrip | null> {
  const [file, now] = await Promise.all([getData<OldRoadsFile>("old-roads.json"), getData<OldRoadsNowFile>("old-roads-now.json")]);
  if (!file || legs.length === 0) return null;
  const ends = [legs[0]!.geometry.coordinates[0]!, legs.at(-1)!.geometry.coordinates.at(-1)!] as [At, At];
  return findOldRoad(file, now, ends[0], ends[1], legs.reduce((s, l) => s + l.properties.lengthKm, 0));
}
