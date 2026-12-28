import { distanceM, type Coord, type OsmWay } from "./geometry";

/** Operators that publish stops but no shapes; their lines are routed along OpenStreetMap. South, west, north, east. */
export const STREET_AREAS: Record<string, [number, number, number, number] | "rail"> = {
  osijekgpp: [45.45, 18.5, 45.62, 18.92],
  karlovac: [45.34, 15.44, 45.6, 15.84],
  at: [45.13, 14.13, 45.52, 14.72],
  hz: "rail",
};
export const streetsKey = (id: string) => `reference/osm-streets-${id}.json.gz`;
export function streetsQuery(id: string): string {
  const area = STREET_AREAS[id]!;
  if (area === "rail") return `[out:json][timeout:180];\narea["ISO3166-1"="HR"][admin_level=2]->.hr;\nway["railway"="rail"]["service"!~"yard|spur|siding"](area.hr);\nout body geom;`;
  const box = area.join(",");
  return `[out:json][timeout:180];
(way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|pedestrian|busway|road)(_link)?$"]["service"!~"parking_aisle|driveway"]["access"!="private"](${box});
way["railway"="tram"](${box}););
out body geom;`;
}

type XY = Coord;
const at = ([lon, lat]: XY) => ({ lon, lat });
/** Points on a way at most this far apart, so a stop finds the road beside it and not the next junction. */
const STEP_M = 25;
const SNAP_M = 120;
const CANDIDATES = 8;
const COST: Record<string, number> = { service: 1.6, pedestrian: 2, living_street: 1.4, residential: 1.15 };
const WRONG_WAY = 4;
/** A turn into a side street and back that is shorter than this comes from a stop placed beside the road. */
const SPUR_M = 90;

/** Draws a line through its stops along streets or rails. */
export class Streets {
  private pos: XY[] = [];
  private out: { to: number; m: number }[][] = [];
  private grid = new Map<string, number[]>();
  private legs = new Map<string, Map<string, { cost: number; path: number[] }>>();

  constructor(ways: readonly OsmWay[]) {
    const ids = new Map<number, number>();
    const add = (p: XY) => {
      const i = this.pos.push(p) - 1;
      this.out.push([]);
      const k = this.cell(p);
      (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(i);
      return i;
    };
    for (const w of ways) {
      const tags = w.tags ?? {};
      const oneway = tags["oneway:bus"] === "no" || tags["oneway:psv"] === "no" ? "no" : (tags.oneway ?? (tags.junction === "roundabout" || tags.highway === "motorway" ? "yes" : "no"));
      const cost = COST[tags.highway ?? ""] ?? 1;
      const nodes = w.geometry.slice(0, w.nodes.length).map((g, i) => ids.get(w.nodes[i]!) ?? (ids.set(w.nodes[i]!, add([g.lon, g.lat])), ids.get(w.nodes[i]!)!));
      for (let i = 1; i < nodes.length; i++) {
        const [a, b] = [this.pos[nodes[i - 1]!]!, this.pos[nodes[i]!]!];
        const parts = Math.max(1, Math.ceil(distanceM(at(a), at(b)) / STEP_M));
        let from = nodes[i - 1]!;
        for (let k = 1; k <= parts; k++) {
          const to = k === parts ? nodes[i]! : add([a[0] + ((b[0] - a[0]) * k) / parts, a[1] + ((b[1] - a[1]) * k) / parts]);
          const m = distanceM(at(this.pos[from]!), at(this.pos[to]!)) * cost;
          this.out[from]!.push({ to, m: oneway === "-1" ? m * WRONG_WAY : m });
          this.out[to]!.push({ to: from, m: oneway === "yes" ? m * WRONG_WAY : m });
          from = to;
        }
      }
    }
  }

  private cell(p: XY, dx = 0, dy = 0) {
    return `${Math.floor(p[0] * 500) + dx},${Math.floor(p[1] * 500) + dy}`;
  }

  private near(p: XY): { id: number; m: number }[] {
    const found: { id: number; m: number }[] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const id of this.grid.get(this.cell(p, dx, dy)) ?? []) {
      const m = distanceM(at(p), at(this.pos[id]!));
      if (m <= SNAP_M) found.push({ id, m });
    }
    return found.sort((a, b) => a.m - b.m).slice(0, CANDIDATES);
  }

  /** Cheapest ways from every place near `a` to every place near `b`. */
  private leg(a: XY, b: XY): Map<string, { cost: number; path: number[] }> {
    const key = `${a}|${b}`;
    const known = this.legs.get(key);
    if (known) return known;
    const result = new Map<string, { cost: number; path: number[] }>();
    const ends = new Set(this.near(b).map((x) => x.id));
    const max = distanceM(at(a), at(b)) * 3 + 1500;
    for (const start of ends.size ? this.near(a) : []) {
      const dist = new Map([[start.id, 0]]);
      const prev = new Map<number, number>();
      const heap = new Heap();
      heap.push(0, start.id);
      const left = new Set(ends);
      const done = new Set<number>();
      for (let top = heap.pop(); top && left.size; top = heap.pop()) {
        const [d, u] = top;
        if (d > max) break;
        if (done.has(u)) continue;
        done.add(u);
        if (left.delete(u)) {
          const path = [u];
          for (let p = prev.get(u); p !== undefined; p = prev.get(p)) path.push(p);
          result.set(`${start.id},${u}`, { cost: d, path: path.reverse() });
        }
        for (const { to, m } of this.out[u]!) {
          if (d + m < (dist.get(to) ?? Infinity)) {
            dist.set(to, d + m);
            prev.set(to, u);
            heap.push(d + m, to);
          }
        }
      }
    }
    this.legs.set(key, result);
    return result;
  }

  /** The line through the stops; a stretch without a way stays straight. */
  route(stops: readonly XY[]): XY[] {
    type State = { cost: number; way: number[][] };
    let states = new Map<number, State>();
    const line: XY[] = [];
    const flush = () => {
      const best = [...states.values()].sort((a, b) => a.cost - b.cost)[0];
      if (best?.way.length) line.push(...unspur(best.way.flatMap((p, i) => (i ? p.slice(1) : p)), this.pos).map((id) => this.pos[id]!));
    };
    const begin = (p: XY) => (states = new Map(this.near(p).map((c) => [c.id, { cost: c.m * 3, way: [] }])));
    begin(stops[0]!);
    for (let i = 1; i < stops.length; i++) {
      const [a, b] = [stops[i - 1]!, stops[i]!];
      const legs = this.leg(a, b);
      const next = new Map<number, State>();
      for (const c of this.near(b)) for (const [id, s] of states) {
        const l = legs.get(`${id},${c.id}`);
        if (!l) continue;
        const cost = s.cost + l.cost + c.m * 3;
        if (cost < (next.get(c.id)?.cost ?? Infinity)) next.set(c.id, { cost, way: [...s.way, l.path] });
      }
      if (next.size) states = next;
      else {
        flush();
        line.push(a, b);
        begin(b);
      }
    }
    flush();
    return line;
  }
}

/** Removes short detours that go in and come back the same way. */
export function unspur(path: readonly number[], pos: readonly XY[]): number[] {
  const out = [...path].filter((v, i) => v !== path[i - 1]);
  for (let i = 1; i < out.length - 1; i++) {
    if (out[i - 1] !== out[i + 1]) continue;
    let k = 1;
    let m = 0;
    while (i - k >= 0 && i + k < out.length && out[i - k] === out[i + k]) {
      m += distanceM(at(pos[out[i - k]!]!), at(pos[out[i - k + 1]!]!));
      k++;
    }
    k--;
    if (m > SPUR_M) continue;
    out.splice(i - k + 1, 2 * k);
    i = Math.max(0, i - k - 1);
  }
  return out;
}

class Heap {
  private a: [number, number][] = [];
  push(k: number, v: number) {
    const a = this.a;
    let i = a.push([k, v]) - 1;
    while (i > 0 && a[(i - 1) >> 1]![0] > a[i]![0]) {
      const p = (i - 1) >> 1;
      [a[p], a[i]] = [a[i]!, a[p]!];
      i = p;
    }
  }
  pop(): [number, number] | undefined {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length && last) {
      a[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        let m = i;
        if (l < a.length && a[l]![0] < a[m]![0]) m = l;
        if (l + 1 < a.length && a[l + 1]![0] < a[m]![0]) m = l + 1;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return top;
  }
}
