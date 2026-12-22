import { describe, expect, it } from "vitest";
import type { MeasurementSite, PredefinedLocation } from "@puls/shared";
import { RoadGraph, distanceM, type OsmWay } from "./geometry";
import { buildNetwork, placeDirection } from "./network";
import { buildSegments } from "./segments";

// A9: a dual carriageway running east from lon 15.0 to 15.5 (≈39 km), chainage 0 at 15.0.
const xs = Array.from({ length: 101 }, (_, i) => 15 + i * 0.005);
const way = (id: number, lat: number, reverse: boolean): OsmWay => {
  const pts = xs.map((lon, i) => ({ id: id * 1000 + i, lat, lon }));
  if (reverse) pts.reverse();
  return { type: "way", id, nodes: pts.map((p) => p.id), geometry: pts.map(({ lat, lon }) => ({ lat, lon })), tags: { highway: "motorway", ref: "A9" } };
};
const osm = [way(1, 45.0002, false), way(2, 45.0, true)];
const kmPerDeg = distanceM({ lat: 45, lon: 15 }, { lat: 45, lon: 16 });
const lonAt = (m: number) => 15 + m / kmPerDeg;

const loc = (id: string, fromM: number, toM: number, fromLon = lonAt(fromM), toLon = lonAt(toM)): PredefinedLocation => ({
  id,
  name: `TT:A9:X:${id}`,
  road: "A9",
  direction: "aligned",
  from: { name: `J${fromM}`, position: { lat: 45.0001, lon: fromLon } },
  to: { name: `J${toM}`, position: { lat: 45.0001, lon: toLon } },
  lengthM: Math.abs(toM - fromM),
  fromM,
  toM,
  position: null,
});

describe("placeDirection", () => {
  const graph = new RoadGraph(osm);

  it("cuts consecutive segments from one carriageway, end to end", () => {
    const { segments } = buildSegments([loc("1", 1000, 9000), loc("2", 9000, 20000), loc("3", 20000, 30000)]);
    const p = placeDirection(graph, segments);
    const a = p.get("a9-j1000-j9000")!;
    const b = p.get("a9-j9000-j20000")!;
    expect(a.source).toBe("osm");
    expect(a.anchors).toBe(2);
    expect(a.lengthRatio).toBeCloseTo(1, 1);
    expect(a.coords.at(-1)![0]).toBeCloseTo(b.coords[0]![0], 4);
    expect(a.coords.every(([, lat]) => lat === 45.0002)).toBe(true); // increasing carriageway
  });

  it("drops a junction point that the feed put in the wrong place and uses chainage instead", () => {
    // The 20 km junction is placed at 10.5 km (like Velika Gorica on the A11).
    const { segments } = buildSegments([loc("1", 1000, 9000), loc("2", 9000, 20000, undefined, lonAt(10500)), loc("3", 20000, 30000, lonAt(10500))]);
    const p = placeDirection(graph, segments);
    const b = p.get("a9-j9000-j20000")!;
    expect(b.anchors).toBe(1);
    expect(b.coords.at(-1)![0]).toBeCloseTo(lonAt(20000), 2);
    expect(b.lengthRatio).toBeCloseTo(1, 1);
  });

  it("uses the other carriageway for the other direction", () => {
    const { segments } = buildSegments([loc("1", 9000, 1000), loc("2", 20000, 9000)]);
    const p = placeDirection(graph, segments);
    const a = p.get("a9-j9000-j1000")!;
    expect(a.coords.every(([, lat]) => lat === 45.0)).toBe(true);
    expect(a.coords[0]![0]).toBeGreaterThan(a.coords.at(-1)![0]);
  });

  it("falls back to a straight line when the road is not in OSM", () => {
    const { segments } = buildSegments([loc("1", 1000, 9000)]);
    expect(placeDirection(new RoadGraph([]), segments).get("a9-j1000-j9000")!.source).toBe("straight");
  });
});

describe("buildNetwork", () => {
  it("builds features with counters and reports wrong-side counters", () => {
    const site = (id: string, km: number, direction: "aligned" | "opposite", lat: number): MeasurementSite => ({
      id,
      kind: "counter",
      name: id,
      road: "A9",
      distanceAlongM: km,
      direction,
      position: { lat, lon: lonAt(km) },
      sectionId: `A9:${km}:${direction}`,
    });
    const { network, report } = buildNetwork({
      locations: [loc("1", 1000, 9000), loc("2", 9000, 1000)],
      sites: [site("up", 5000, "aligned", 45.0002), site("down", 5000, "opposite", 45.0002)],
      osm,
      now: new Date("2026-12-21T00:00:00Z"),
    });
    expect(network.features.map((f) => [f.id, f.properties.sensorIds])).toEqual([
      ["a9-j1000-j9000", ["up"]],
      ["a9-j9000-j1000", ["down"]],
    ]);
    expect(report).toMatchObject({ segments: 2, osm: 2, countersMatched: 2, countersUnmatched: 0 });
    // "down" sits on the increasing carriageway's line.
    expect(report.wrongSide.map((w) => w.sensorId)).toEqual(["down"]);
  });
});
