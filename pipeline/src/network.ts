import type { MeasurementSite, PredefinedLocation } from "@puls/shared";
import { RoadGraph, carriageways, measure, pointToLineM, project, refsOf, routeSegment, simplify, substring, type Coord, type OsmWay } from "./geometry";
import { MATCH_TOLERANCE_M, buildSegments, matchSensors, type SegmentDef, type SensorOverrides } from "./segments";

/** Simplification tolerance for web lines. */
export const SIMPLIFY_M = 8;

export type SegmentFeature = {
  type: "Feature";
  id: string;
  geometry: { type: "LineString"; coordinates: Coord[] };
  properties: Omit<SegmentDef, "fromPosition" | "toPosition"> & {
    sensorIds: string[];
    /** The same counters grouped into measuring cross-sections (lanes that are summed). */
    sections: string[][];
    /** osm: cut from the calibrated carriageway; routed: junction to junction; straight: no road found. */
    geometrySource: "osm" | "routed" | "straight";
    /** Drawn length divided by HAC's chainage length. */
    lengthRatio: number | null;
    /** How many of the two HAC junction points were trusted as anchors (0–2). */
    anchors: number;
  };
};

export type Network = {
  type: "FeatureCollection";
  /** Attribution for the line geometry. */
  attribution: string;
  generatedAtUtc: string;
  features: SegmentFeature[];
};

export type NetworkReport = {
  segments: number;
  composite: number;
  osm: number;
  routed: string[];
  straight: string[];
  /** Segments where HAC's junction points were off the road or inconsistent (placed by chainage). */
  weakAnchors: { id: string; anchors: number }[];
  suspicious: { id: string; lengthRatio: number }[];
  countersMatched: number;
  countersUnmatched: number;
  /** Every counter left without a segment, with the reason. */
  unmatched: { sensorId: string; reason: string }[];
  segmentsWithoutCounters: string[];
  /** Counters closer to the opposite carriageway's line than to their own (direction check). */
  wrongSide: { sensorId: string; segmentId: string; ownM: number; otherM: number }[];
};

/** A HAC junction point counts as an anchor only this close to the carriageway. */
export const ANCHOR_MAX_OFFSET_M = 400;
/** Allowed ratio between distance along OSM and HAC chainage between neighbouring anchors. */
export const ANCHOR_SLOPE: [number, number] = [0.4, 3];

type Placement = { coords: Coord[]; source: "osm" | "routed" | "straight"; lengthRatio: number | null; anchors: number };

/**
 * Place one road direction's segments on its OSM carriageway.
 * HAC junction points are anchors that tie chainage to distance along the line; points off the road or
 * out of order (wrong coordinates in the feed) are dropped, and those junctions follow from chainage instead.
 */
/** `line`: the carriageway, when it is already known. */
export function placeDirection(graph: RoadGraph, segs: SegmentDef[], line?: Coord[]): Map<string, Placement> {
  const out = new Map<string, Placement>();
  const sign = segs[0]?.direction === "decreasing" ? -1 : 1;
  const fallback = () => {
    for (const seg of segs) {
      const exp = Math.abs(seg.toM - seg.fromM);
      const r = routeSegment(graph, seg.fromPosition, seg.toPosition, exp);
      out.set(seg.id, { coords: r.coords, source: r.source === "osm" ? "routed" : "straight", lengthRatio: r.lengthRatio, anchors: 0 });
    }
    return out;
  };

  // Pick the carriageway on which most segments run forwards.
  let best: { coords: Coord[]; cum: number[]; score: number } | null = null;
  for (const coords of line ? [line] : carriageways(graph)) {
    const cum = measure(coords);
    let score = 0;
    for (const seg of segs) {
      const a = project(seg.fromPosition, coords, cum);
      const b = project(seg.toPosition, coords, cum);
      if (a.offset < ANCHOR_MAX_OFFSET_M && b.offset < ANCHOR_MAX_OFFSET_M && b.along > a.along) score++;
    }
    if (!best || score > best.score) best = { coords, cum, score };
  }
  if (!best || best.score === 0) return fallback();
  const { coords, cum } = best;

  // Anchors: (chainage in driving order, distance along the line).
  type Anchor = { k: number; along: number; offset: number; key: string };
  const anchors: Anchor[] = [];
  for (const seg of segs) {
    for (const [m, p, end] of [[seg.fromM, seg.fromPosition, "from"], [seg.toM, seg.toPosition, "to"]] as const) {
      const pr = project(p, coords, cum);
      if (pr.offset < ANCHOR_MAX_OFFSET_M) anchors.push({ k: sign * m, along: pr.along, offset: pr.offset, key: `${seg.id}:${end}` });
    }
  }
  anchors.sort((a, b) => a.k - b.k || a.offset - b.offset);
  // Longest chain of mutually consistent anchors (dynamic programming over sorted anchors).
  const n = anchors.length;
  const len = new Array<number>(n).fill(1);
  const cost = anchors.map((a) => a.offset);
  const prev = new Array<number>(n).fill(-1);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < j; i++) {
      const dk = anchors[j]!.k - anchors[i]!.k;
      const da = anchors[j]!.along - anchors[i]!.along;
      const ok = dk === 0 ? Math.abs(da) < 1500 : da > 0 && da / dk >= ANCHOR_SLOPE[0] && da / dk <= ANCHOR_SLOPE[1];
      if (!ok) continue;
      const l = len[i]! + 1;
      const c = cost[i]! + anchors[j]!.offset;
      if (l > len[j]! || (l === len[j]! && c < cost[j]!)) {
        len[j] = l;
        cost[j] = c;
        prev[j] = i;
      }
    }
  }
  let end = -1;
  for (let j = 0; j < n; j++) if (end < 0 || len[j]! > len[end]! || (len[j] === len[end] && cost[j]! < cost[end]!)) end = j;
  const chain: Anchor[] = [];
  for (let j = end; j >= 0; j = prev[j]!) chain.unshift(anchors[j]!);
  // Collapse anchors with equal chainage.
  const pts: { k: number; along: number }[] = [];
  for (const a of chain) {
    const last = pts[pts.length - 1];
    if (last && last.k === a.k) last.along = (last.along + a.along) / 2;
    else pts.push({ k: a.k, along: a.along });
  }
  const trusted = new Set(chain.map((a) => a.key));
  if (pts.length === 0) return fallback();

  const alongOf = (k: number): number => {
    if (k <= pts[0]!.k) return pts[0]!.along - (pts[0]!.k - k);
    const last = pts[pts.length - 1]!;
    if (k >= last.k) return last.along + (k - last.k);
    let i = 1;
    while (pts[i]!.k < k) i++;
    const a = pts[i - 1]!;
    const b = pts[i]!;
    return a.along + ((k - a.k) / (b.k - a.k)) * (b.along - a.along);
  };

  for (const seg of segs) {
    const s0 = alongOf(sign * seg.fromM);
    const s1 = alongOf(sign * seg.toM);
    const total = cum[cum.length - 1]!;
    const exp = Math.abs(seg.toM - seg.fromM);
    if (s1 - s0 < 50 || s1 <= 0 || s0 >= total) {
      const r = routeSegment(graph, seg.fromPosition, seg.toPosition, exp);
      out.set(seg.id, { coords: r.coords, source: r.source === "osm" ? "routed" : "straight", lengthRatio: r.lengthRatio, anchors: 0 });
      continue;
    }
    const piece = substring(coords, cum, s0, s1);
    const drawn = Math.min(s1, total) - Math.max(s0, 0);
    out.set(seg.id, {
      coords: piece,
      source: "osm",
      lengthRatio: Math.round((drawn / exp) * 1000) / 1000,
      anchors: Number(trusted.has(`${seg.id}:from`)) + Number(trusted.has(`${seg.id}:to`)),
    });
  }
  return out;
}

function groupSections(sensorIds: string[], sectionOf: Map<string, string>): string[][] {
  const groups = new Map<string, string[]>();
  for (const id of sensorIds) {
    const k = sectionOf.get(id) ?? id;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(id);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, ids]) => ids.sort());
}

function unmatchedReason(site: MeasurementSite, segments: SegmentDef[]): string {
  if (!site.road || site.distanceAlongM === null || !site.direction) return "no road, km or direction in the site table";
  if (!segments.some((s) => s.road === site.road)) return `${site.road} has no HAC travel-time sections (not run by HAC)`;
  const km = (site.distanceAlongM / 1000).toFixed(1);
  return `${site.road} km ${km} is more than ${MATCH_TOLERANCE_M / 1000} km outside every section (no section there yet)`;
}

export function buildNetwork(input: {
  locations: PredefinedLocation[];
  sites: MeasurementSite[];
  osm: OsmWay[];
  overrides?: SensorOverrides;
  /** Known carriageways: "A2|increasing" → line. */
  lines?: Map<string, Coord[]>;
  now?: Date;
}): { network: Network; report: NetworkReport } {
  const { segments } = buildSegments(input.locations);
  const { matches, unmatched } = matchSensors(input.sites, segments, input.overrides);

  const waysByRoad = new Map<string, OsmWay[]>();
  for (const w of input.osm) {
    for (const ref of refsOf(w)) {
      const list = waysByRoad.get(ref);
      if (list) list.push(w);
      else waysByRoad.set(ref, [w]);
    }
  }
  const graphs = new Map<string, RoadGraph>();
  const graphOf = (road: string) => {
    let g = graphs.get(road);
    if (!g) graphs.set(road, (g = new RoadGraph(waysByRoad.get(road) ?? [])));
    return g;
  };

  const sectionOf = new Map(input.sites.map((s) => [s.id, s.sectionId]));
  const sensorsOf = new Map<string, string[]>();
  for (const [sensorId, m] of matches) {
    const list = sensorsOf.get(m.segmentId);
    if (list) list.push(sensorId);
    else sensorsOf.set(m.segmentId, [sensorId]);
  }

  const features: SegmentFeature[] = [];
  const report: NetworkReport = {
    segments: segments.length,
    composite: 0,
    osm: 0,
    routed: [],
    straight: [],
    weakAnchors: [],
    suspicious: [],
    countersMatched: matches.size,
    countersUnmatched: unmatched.filter((s) => s.kind === "counter").length,
    unmatched: unmatched
      .filter((s) => s.kind === "counter")
      .map((s) => ({ sensorId: s.id, reason: unmatchedReason(s, segments) }))
      .sort((a, b) => a.sensorId.localeCompare(b.sensorId)),
    segmentsWithoutCounters: [],
    wrongSide: [],
  };
  const placed = new Map<string, Placement>();
  const groups = new Map<string, SegmentDef[]>();
  for (const seg of segments) {
    const k = `${seg.road}|${seg.direction}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(seg);
  }
  for (const segs of groups.values()) {
    for (const [id, p] of placeDirection(graphOf(segs[0]!.road), segs, input.lines?.get(`${segs[0]!.road}|${segs[0]!.direction}`))) placed.set(id, p);
  }

  for (const seg of segments) {
    const r = placed.get(seg.id)!;
    const coords = r.source === "straight" ? r.coords : simplify(r.coords, SIMPLIFY_M);
    const { fromPosition: _f, toPosition: _t, ...props } = seg;
    const sensorIds = (sensorsOf.get(seg.id) ?? []).sort();
    features.push({
      type: "Feature",
      id: seg.id,
      geometry: { type: "LineString", coordinates: coords },
      properties: { ...props, sensorIds, sections: groupSections(sensorIds, sectionOf), geometrySource: r.source, lengthRatio: r.lengthRatio, anchors: r.anchors },
    });
    if (seg.composite) report.composite++;
    if (r.source === "osm") report.osm++;
    else if (r.source === "routed") report.routed.push(seg.id);
    else report.straight.push(seg.id);
    if (r.anchors < 2) report.weakAnchors.push({ id: seg.id, anchors: r.anchors });
    if (r.lengthRatio !== null && (r.lengthRatio < 0.85 || r.lengthRatio > 1.2)) {
      report.suspicious.push({ id: seg.id, lengthRatio: r.lengthRatio });
    }
    if (!seg.composite && sensorIds.length === 0) report.segmentsWithoutCounters.push(seg.id);
  }

  // Direction check: a counter should lie nearer its own carriageway than the opposite one.
  const byId = new Map(features.map((f) => [f.id, f]));
  const siteById = new Map(input.sites.map((s) => [s.id, s]));
  const twinOf = (f: SegmentFeature) =>
    features.find(
      (o) =>
        o.properties.road === f.properties.road &&
        o.properties.direction !== f.properties.direction &&
        !o.properties.composite &&
        Math.min(o.properties.fromM, o.properties.toM) === Math.min(f.properties.fromM, f.properties.toM) &&
        Math.max(o.properties.fromM, o.properties.toM) === Math.max(f.properties.fromM, f.properties.toM),
    );
  for (const [sensorId, m] of matches) {
    const site = siteById.get(sensorId);
    const own = byId.get(m.segmentId);
    if (!site?.position || !own || own.properties.geometrySource !== "osm") continue;
    const twin = twinOf(own);
    if (!twin || twin.properties.geometrySource !== "osm") continue;
    const ownM = pointToLineM(site.position, own.geometry.coordinates);
    const otherM = pointToLineM(site.position, twin.geometry.coordinates);
    if (otherM + 2 < ownM) report.wrongSide.push({ sensorId, segmentId: m.segmentId, ownM: Math.round(ownM), otherM: Math.round(otherM) });
  }

  return {
    network: {
      type: "FeatureCollection",
      attribution: "Geometrija © OpenStreetMap contributors (ODbL); dionice i mjerači: HAC, AZM / promet-info.hr",
      generatedAtUtc: (input.now ?? new Date()).toISOString(),
      features,
    },
    report,
  };
}

