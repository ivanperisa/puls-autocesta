import type { Segment } from "./data";

/** One stretch between two junctions with its two directions. */
export type Stretch = { key: string; from: string; to: string; down: Segment | null; up: Segment | null };
export type Road = { road: string; start: string; end: string; stretches: Stretch[] };

const lowM = (s: Segment) => Math.min(s.properties.fromM, s.properties.toM);
const highM = (s: Segment) => Math.max(s.properties.fromM, s.properties.toM);

/** 205 directed segments are hard to choose from; people know the road and the junctions, so group by those. */
export function buildRoads(network: Segment[]): Road[] {
  const byRoad = new Map<string, Map<string, Stretch & { m: number; end: number }>>();
  for (const s of network) {
    const p = s.properties;
    const down = p.direction === "increasing";
    const [from, to] = down ? [p.fromJunction, p.toJunction] : [p.toJunction, p.fromJunction];
    const key = `${p.road}|${from}|${to}`;
    const road = byRoad.get(p.road) ?? byRoad.set(p.road, new Map()).get(p.road)!;
    const st = road.get(key) ?? road.set(key, { key, from, to, down: null, up: null, m: lowM(s), end: highM(s) }).get(key)!;
    if (down) st.down = s;
    else st.up = s;
  }
  return [...byRoad]
    .map(([road, map]) => {
      const stretches = [...map.values()].sort((a, b) => a.m - b.m || b.end - a.end);
      const last = stretches.reduce((a, b) => (b.end >= a.end ? b : a));
      return { road, start: stretches[0]!.from, end: last.to, stretches };
    })
    .sort((a, b) => Number(a.road.slice(1)) - Number(b.road.slice(1)));
}

export function opposite(roads: Road[], s: Segment): Segment | null {
  for (const st of roads.find((r) => r.road === s.properties.road)?.stretches ?? []) {
    if (st.down?.id === s.id) return st.up;
    if (st.up?.id === s.id) return st.down;
  }
  return null;
}

export const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");

/** Stretches matching every word of the query; junctions that start with it come first. Works without diacritics. */
export function searchStretches(roads: Road[], query: string): { road: string; stretch: Stretch }[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const hits = roads.flatMap(({ road, stretches }) =>
    stretches.flatMap((stretch) => {
      const text = `${road} ${stretch.from} ${stretch.to}`;
      const tokens = plain(text).split(/[\s.\-]+/);
      if (!words.every((w) => plain(text).includes(w))) return [];
      return [{ road, stretch, score: words.filter((w) => tokens.some((x) => x.startsWith(w))).length }];
    }),
  );
  return hits.sort((a, b) => b.score - a.score);
}
