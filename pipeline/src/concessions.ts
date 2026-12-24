import type { LatLon, MeasurementSite, PredefinedLocation } from "@puls/shared";
import { RoadGraph, distanceM, measure, project, refsOf, type Coord, type OsmWay } from "./geometry";
import type { SegmentDef } from "./segments";

/**
 * Motorways run by others: A2 (Autocesta Zagreb–Macelj) and A8/A9 (Bina-Istra). HAC's section table leaves them
 * out, so their sections are made here: junctions from OpenStreetMap, chainage measured along the carriageway.
 */
export type OsmNode = { type: "node"; id: number; lat: number; lon: number; tags?: Record<string, string> };

type Direction = SegmentDef["direction"];
type Concession = {
  road: string;
  /** Where the increasing carriageway starts and ends. */
  start: LatLon;
  end: LatLon;
  /** Junctions in order of chainage: name on the map → name in OpenStreetMap (or a position). */
  junctions: [name: string, osm: string | LatLon][];
};

export const CONCESSIONS: Concession[] = [
  {
    road: "A2", // km 0 at Zagreb, as on the A2 signs (their table gives the same km within 300 m)
    start: { lat: 45.7890829, lon: 15.8494432 },
    end: { lat: 46.2706422, lon: 15.8672135 },
    junctions: [
      ["ZAGREB ZAPAD", "Zagreb zapad"],
      ["ZAPREŠIĆ", "Zaprešić"],
      ["ZABOK", "Zabok-Oroslavje"],
      ["SVETI KRIŽ ZAČRETJE", "Sv. Križ Začretje"],
      ["KRAPINA", "Krapina"],
      ["ĐURMANEC", "Đurmanec"],
      ["TRAKOŠĆAN", "Trakošćan"],
    ],
  },
  {
    road: "A8",
    start: { lat: 45.111676, lon: 13.8127301 },
    end: { lat: 45.3622, lon: 14.3322 },
    junctions: [
      ["KANFANAR", "Kanfanar"],
      ["ŽMINJ", "Žminj"],
      ["ROGOVIĆI", "Pazin-zapad Rogovići"],
      ["IVOLI", "Pazin-istok Ivoli"],
      ["CEROVLJE", "Cerovlje"],
      ["LUPOGLAV", "Lupoglav"],
      ["VRANJA", "Vranja"],
      ["VEPRINAC", "Veprinac"],
      ["MATULJI", "Matulji-Opatija"],
    ],
  },
  {
    road: "A9",
    start: { lat: 45.4532066, lon: 13.6204083 },
    end: { lat: 44.8866126, lon: 13.8920322 },
    junctions: [
      ["UMAG", "Umag"],
      ["BUJE", "Buje"],
      ["NOVIGRAD (ISTRA)", "Novigrad"],
      ["VIŠNJAN", "Višnjan"],
      ["BADERNA", "Baderna"],
      ["MEDAKI", "Medaki"],
      ["KANFANAR", "Kanfanar"],
      ["VODNJAN SJEVER", "Vodnjan sjever"],
      ["VODNJAN JUG", "Vodnjan jug"],
      ["PULA", "Pula"],
    ],
  },
];
export const CONCESSION_ROADS = CONCESSIONS.map((c) => c.road);

/** A sensor with nothing but a position (the A2 feeds). */
export type BareSensor = { id: string; kind: "counter" | "weather"; position: LatLon };

const END_RADIUS_M = 600;
const JUNCTION_MAX_OFFSET_M = 60;
/** Two A2 counters stand 26 m from the carriageway, on the slip roads at Zabok. */
const SENSOR_MAX_OFFSET_M = 24;
/** Lane positions of one cross-section differ by a few metres. */
const SAME_SECTION_M = 60;

/** The drivable line from one end of a road to the other. Ends snap to the nearest nodes that connect. */
export function driveLine(graph: RoadGraph, from: LatLon, to: LatLon): Coord[] {
  const ends = graph.near(to, END_RADIUS_M, 20);
  let best: { coords: Coord[]; score: number } | null = null;
  for (const s of graph.near(from, END_RADIUS_M, 20)) {
    const { dist, prev } = graph.shortest(s.id, 2.5 * distanceM(from, to) + 5000);
    for (const e of ends) {
      const d = dist.get(e.id);
      if (!d) continue;
      const score = s.m + e.m;
      if (!best || score < best.score) best = { coords: graph.path(prev, s.id, e.id), score };
    }
  }
  return best?.coords ?? [];
}

const mean = (ps: LatLon[]): LatLon => ({ lat: ps.reduce((a, p) => a + p.lat, 0) / ps.length, lon: ps.reduce((a, p) => a + p.lon, 0) / ps.length });

/** How far right of the line, seen in driving direction, a point lies (negative: left). */
export function sideOffset(p: LatLon, line: readonly Coord[], cum: readonly number[]): number {
  const { along, offset } = project(p, line, cum);
  let i = 1;
  while (i < cum.length - 1 && cum[i]! < along) i++;
  const [ax, ay] = line[i - 1]!;
  const [bx, by] = line[i]!;
  const k = Math.cos((p.lat * Math.PI) / 180);
  const cross = (bx - ax) * k * (p.lat - ay) - (by - ay) * (p.lon - ax) * k;
  return cross > 0 ? -offset : offset;
}

export function buildConcessions(osm: readonly (OsmWay | OsmNode)[], sensors: readonly BareSensor[]) {
  const ways = osm.filter((e): e is OsmWay => e.type === "way");
  const nodes = osm.filter((e): e is OsmNode => e.type === "node" && !!e.tags?.name);
  const locations: PredefinedLocation[] = [];
  const sites: MeasurementSite[] = [];
  const lines = new Map<string, Coord[]>();

  for (const c of CONCESSIONS) {
    const graph = new RoadGraph(ways.filter((w) => refsOf(w).includes(c.road)));
    const up = driveLine(graph, c.start, c.end);
    const down = driveLine(graph, c.end, c.start);
    if (up.length < 2 || down.length < 2) throw new Error(`${c.road}: no drivable line in OpenStreetMap`);
    const cumUp = measure(up);
    const cumDown = measure(down);
    lines.set(`${c.road}|increasing`, up);
    lines.set(`${c.road}|decreasing`, down);

    const junctions = c.junctions.map(([name, ref]) => {
      if (typeof ref !== "string") return { name, m: project(ref, up, cumUp).along, position: ref };
      // A junction has a node per slip road: take the middle of those on either carriageway.
      const on = nodes.filter((n) => n.tags!.name === ref && Math.min(project(n, up, cumUp).offset, project(n, down, cumDown).offset) <= JUNCTION_MAX_OFFSET_M);
      if (on.length === 0) throw new Error(`${c.road}: junction ${ref} not found in OpenStreetMap`);
      const position = mean(on);
      return { name, m: Math.round(project(position, up, cumUp).along), position };
    });
    for (let i = 1; i < junctions.length; i++) {
      const a = junctions[i - 1]!;
      const b = junctions[i]!;
      if (b.m <= a.m) throw new Error(`${c.road}: ${b.name} does not come after ${a.name}`);
      for (const [from, to, suffix] of [[a, b, "u"], [b, a, "d"]] as const) {
        locations.push({
          id: `${c.road}:${i}${suffix}`,
          name: null,
          road: c.road,
          direction: suffix === "u" ? "aligned" : "opposite",
          from: { name: from.name, position: from.position },
          to: { name: to.name, position: to.position },
          lengthM: Math.abs(b.m - a.m),
          fromM: from.m,
          toM: to.m,
          position: null,
        });
      }
    }

    const found: { s: BareSensor; m: number; dir: Direction }[] = [];
    for (const s of sensors) {
      const u = project(s.position, up, cumUp);
      const d = project(s.position, down, cumDown);
      if (Math.min(u.offset, d.offset) > SENSOR_MAX_OFFSET_M) continue; // on a slip road
      // Own carriageway is the nearer one; where both run on one line, traffic keeps right.
      const dir: Direction = Math.abs(u.offset - d.offset) > 1 ? (u.offset < d.offset ? "increasing" : "decreasing") : sideOffset(s.position, up, cumUp) >= 0 ? "increasing" : "decreasing";
      found.push({ s, m: u.along, dir });
    }
    found.sort((a, b) => a.s.kind.localeCompare(b.s.kind) || a.dir.localeCompare(b.dir) || a.m - b.m);
    let section: { key: string; m: number } | null = null;
    for (const { s, m, dir } of found) {
      const key = `${s.kind}|${dir}`;
      if (!section || section.key !== key || m - section.m > SAME_SECTION_M) section = { key, m };
      const km = Math.round(section.m);
      const direction = dir === "increasing" ? "aligned" : "opposite";
      sites.push({ id: s.id, kind: s.kind, name: s.kind === "counter" ? null : `${c.road}, ${Math.round(km / 1000)}. km`, road: c.road, distanceAlongM: km, direction, position: s.position, sectionId: s.kind === "counter" ? `${c.road}:${km}:${direction}` : s.id });
    }
  }
  return { locations, sites, lines };
}
