import { describe, expect, it } from "vitest";
import { RoadGraph, distanceM, pointToLineM, refsOf, routeSegment, simplify, type OsmWay } from "./geometry";

// A straight east-west road: northbound carriageway... here "east" runs on lat 45.0010, "west" on 45.0000.
const xs = Array.from({ length: 21 }, (_, i) => 15 + i * 0.005); // ~0.39 km steps, ~7.9 km in total
const way = (id: number, lat: number, reverse: boolean, tags: Record<string, string> = {}): OsmWay => {
  const pts = xs.map((lon, i) => ({ id: id * 1000 + i, lat, lon }));
  if (reverse) pts.reverse();
  return { type: "way", id, nodes: pts.map((p) => p.id), geometry: pts.map(({ lat, lon }) => ({ lat, lon })), tags: { highway: "motorway", ref: "A9", ...tags } };
};
const east = way(1, 45.001, false);
const west = way(2, 45.0, true);
const length = distanceM({ lat: 45, lon: 15 }, { lat: 45, lon: 15.1 });

describe("routeSegment", () => {
  const g = new RoadGraph([east, west]);

  it("follows the carriageway of the driving direction", () => {
    const r = routeSegment(g, { lat: 45.0005, lon: 15 }, { lat: 45.0005, lon: 15.1 }, length);
    expect(r.source).toBe("osm");
    expect(r.coords.every(([, lat]) => lat === 45.001)).toBe(true);
    expect(r.lengthRatio).toBeCloseTo(1, 2);
  });

  it("uses the other carriageway for the other direction", () => {
    const r = routeSegment(g, { lat: 45.0005, lon: 15.1 }, { lat: 45.0005, lon: 15 }, length);
    expect(r.coords.every(([, lat]) => lat === 45.0)).toBe(true);
    expect(r.coords[0]![0]).toBeGreaterThan(r.coords.at(-1)![0]);
  });

  it("stops at the junctions, not the ends of the road", () => {
    const r = routeSegment(g, { lat: 45.001, lon: 15.02 }, { lat: 45.001, lon: 15.06 }, length * 0.4);
    expect(r.coords[0]![0]).toBeCloseTo(15.02, 5);
    expect(r.coords.at(-1)![0]).toBeCloseTo(15.06, 5);
  });

  it("falls back to a straight line when the road is missing", () => {
    const r = routeSegment(new RoadGraph([]), { lat: 45, lon: 15 }, { lat: 45, lon: 15.1 }, length);
    expect(r).toMatchObject({ source: "straight", lengthRatio: null });
    expect(r.coords).toHaveLength(2);
  });

  it("drives both ways on a carriageway tagged oneway=no", () => {
    const r = routeSegment(new RoadGraph([way(3, 45, false, { oneway: "no" })]), { lat: 45, lon: 15.1 }, { lat: 45, lon: 15 }, length);
    expect(r.source).toBe("osm");
  });
});

describe("helpers", () => {
  it("splits multi-road refs", () => {
    expect(refsOf({ ...east, tags: { ref: "A1;E65" } })).toEqual(["A1", "E65"]);
    expect(refsOf({ ...east, tags: { ref: "A 6" } })).toEqual(["A6"]);
  });

  it("simplifies a straight line to its ends", () => {
    const line = xs.map((x) => [x, 45] as [number, number]);
    expect(simplify(line, 5)).toEqual([[15, 45], [15.1, 45]]);
  });

  it("keeps a real bend", () => {
    const line: [number, number][] = [[15, 45], [15.01, 45.01], [15.02, 45]];
    expect(simplify(line, 5)).toHaveLength(3);
  });

  it("measures distance to a line", () => {
    const d = pointToLineM({ lat: 45.001, lon: 15.05 }, [[15, 45], [15.1, 45]]);
    expect(d).toBeGreaterThan(105);
    expect(d).toBeLessThan(117);
  });
});
