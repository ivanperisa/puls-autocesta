import type { MeasurementSite, PredefinedLocation } from "@puls/shared";
import { RoadGraph, refsOf, routeSegment, simplify, pointToLineM, type Coord, type OsmWay } from "./geometry";
import { buildSegments, matchSensors, type SegmentDef, type SensorOverrides } from "./segments";

/** Simplification tolerance for web lines. */
export const SIMPLIFY_M = 8;

export type SegmentFeature = {
  type: "Feature";
  id: string;
  geometry: { type: "LineString"; coordinates: Coord[] };
  properties: Omit<SegmentDef, "fromPosition" | "toPosition"> & {
    sensorIds: string[];
    geometrySource: "osm" | "straight";
    lengthRatio: number | null;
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
  straight: string[];
  suspicious: { id: string; lengthRatio: number }[];
  countersMatched: number;
  countersUnmatched: number;
  segmentsWithoutCounters: string[];
  /** Counters closer to the opposite carriageway's line than to their own (direction check). */
  wrongSide: { sensorId: string; segmentId: string; ownM: number; otherM: number }[];
};

export function buildNetwork(input: {
  locations: PredefinedLocation[];
  sites: MeasurementSite[];
  osm: OsmWay[];
  overrides?: SensorOverrides;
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
    straight: [],
    suspicious: [],
    countersMatched: matches.size,
    countersUnmatched: unmatched.filter((s) => s.kind === "counter").length,
    segmentsWithoutCounters: [],
    wrongSide: [],
  };
  for (const seg of segments) {
    const expected = Math.abs(seg.toM - seg.fromM);
    const r = routeSegment(graphOf(seg.road), seg.fromPosition, seg.toPosition, expected);
    const coords = r.source === "osm" ? simplify(r.coords, SIMPLIFY_M) : r.coords;
    const { fromPosition: _f, toPosition: _t, ...props } = seg;
    const sensorIds = (sensorsOf.get(seg.id) ?? []).sort();
    features.push({
      type: "Feature",
      id: seg.id,
      geometry: { type: "LineString", coordinates: coords },
      properties: { ...props, sensorIds, geometrySource: r.source, lengthRatio: r.lengthRatio },
    });
    if (seg.composite) report.composite++;
    if (r.source === "osm") report.osm++;
    else report.straight.push(seg.id);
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
      attribution: "Geometrija © OpenStreetMap contributors (ODbL); dionice i mjerači: HAC / promet-info.hr",
      generatedAtUtc: (input.now ?? new Date()).toISOString(),
      features,
    },
    report,
  };
}

