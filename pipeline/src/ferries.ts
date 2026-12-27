import type { FerryFile, FerryLine, FerryPort, LatLon } from "@puls/shared";
import { distanceM, simplify } from "./geometry";

type XY = [number, number];
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
const NODE_M = 60;
const PORT_M = 2500;
const at = ([lon, lat]: XY): LatLon => ({ lon, lat });
const lengthM = (l: readonly XY[]) => l.reduce((m, p, i) => (i ? m + distanceM(at(l[i - 1]!), at(p)) : 0), 0);

/** Sea routes as a graph, to follow the real way of a ship from one port to the next. */
export function seaGraph(lines: readonly XY[][]) {
  const nodes: XY[] = [];
  const edges: { to: number; m: number }[][] = [];
  const cells = new Map<string, number[]>();
  const cell = (p: XY) => [Math.floor(p[0] * 500), Math.floor(p[1] * 500)] as const;
  const node = (p: XY) => {
    const [x, y] = cell(p);
    for (let i = x - 1; i <= x + 1; i++) for (let j = y - 1; j <= y + 1; j++) for (const n of cells.get(`${i},${j}`) ?? []) if (distanceM(at(nodes[n]!), at(p)) <= NODE_M) return n;
    nodes.push(p);
    edges.push([]);
    const k = `${x},${y}`;
    cells.set(k, [...(cells.get(k) ?? []), nodes.length - 1]);
    return nodes.length - 1;
  };
  for (const l of lines) {
    let prev: number | null = null;
    let from: XY | null = null;
    for (const p of l) {
      // Long straight legs get points on the way, so that crossing routes meet.
      const parts: number = from ? Math.max(1, Math.ceil(distanceM(at(from), at(p)) / 150)) : 1;
      for (let i = from ? 1 : parts; i <= parts; i++) {
        const q: XY = from ? [from[0] + ((p[0] - from[0]) * i) / parts, from[1] + ((p[1] - from[1]) * i) / parts] : p;
        const n = node(q);
        if (prev !== null && prev !== n) {
          const m = distanceM(at(nodes[prev]!), at(nodes[n]!));
          edges[prev]!.push({ to: n, m });
          edges[n]!.push({ to: prev, m });
        }
        prev = n;
      }
      from = p;
    }
  }
  const near = (p: XY) => nodes.map((q, n) => ({ n, m: distanceM(at(p), at(q)) })).filter((x) => x.m <= PORT_M);
  /** The shortest way over the routes; leaving a port off the route costs more than sailing on it. */
  return (a: XY, b: XY): XY[] | null => {
    const cost = nodes.map(() => Infinity);
    const prev = nodes.map(() => -1);
    const done = nodes.map(() => false);
    const goal = new Map(near(b).map((x) => [x.n, x.m * 3]));
    const open = near(a).map((x) => ((cost[x.n] = x.m * 3), x.n));
    let best = { n: -1, m: Infinity };
    while (open.length) {
      let k = 0;
      for (let i = 1; i < open.length; i++) if (cost[open[i]!]! < cost[open[k]!]!) k = i;
      const n = open.splice(k, 1)[0]!;
      if (done[n]) continue;
      done[n] = true;
      if (cost[n]! >= best.m) break;
      const end = goal.get(n);
      if (end !== undefined && cost[n]! + end < best.m) best = { n, m: cost[n]! + end };
      for (const e of edges[n]!) if (cost[n]! + e.m < cost[e.to]!) (cost[e.to] = cost[n]! + e.m), (prev[e.to] = n), open.push(e.to);
    }
    if (best.n < 0) return null;
    const way: XY[] = [];
    for (let n = best.n; n >= 0; n = prev[n]!) way.push(nodes[n]!);
    return [a, ...way.reverse(), b];
  };
}

export type FerryRow = { no: string; operator: string; kind: FerryLine["kind"]; stops: string[] };

/** Ports and lines with the way at sea. Legs without a mapped route are returned, not invented. */
export function buildFerries(rows: readonly FerryRow[], ports: Record<string, FerryPort>, sea: readonly XY[][]): { file: FerryFile; missing: string[] } {
  const way = seaGraph(sea);
  const missing: string[] = [];
  const lines = rows.map((r) => {
    const known = r.stops.filter((s) => !ports[s]!.approx);
    const parts = known.slice(1).flatMap((to, i) => {
      const a = ports[known[i]!]!;
      const b = ports[to]!;
      const w = way([a.lon, a.lat], [b.lon, b.lat]);
      const direct = distanceM(a, b);
      if (!w || lengthM(w) > direct * 2.5 + 3000) {
        missing.push(`${r.no} ${a.name} – ${b.name} (${Math.round(direct / 1000)} km${w ? `, ${Math.round(lengthM(w) / 1000)} km by sea` : ""})`);
        return [];
      }
      return [w];
    });
    const km = parts.length === known.length - 1 && known.length === r.stops.length ? round(parts.reduce((m, p) => m + lengthM(p), 0) / 1000, 1) : null;
    return { ...r, km, line: parts.map((p) => simplify(p, 40).map(([x, y]) => [round(x, 4), round(y, 4)] as XY)) };
  });
  const used = new Set(rows.flatMap((r) => r.stops));
  return { file: { version: 1, ports: Object.fromEntries(Object.entries(ports).filter(([id]) => used.has(id))), lines }, missing };
}
