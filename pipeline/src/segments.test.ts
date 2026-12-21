import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseMeasurementSites, parsePredefinedLocations, type MeasurementSite, type PredefinedLocation } from "@puls/shared";
import { buildSegments, matchSensors, slug } from "./segments";

const loc = (id: string, from: string, to: string, fromM: number, toM: number, direction: "aligned" | "opposite" = "aligned"): PredefinedLocation => ({
  id,
  name: `TT:A9:X:${id}`,
  road: "A9",
  direction,
  from: { name: from, position: { lat: 45, lon: 15 } },
  to: { name: to, position: { lat: 45.1, lon: 15.1 } },
  lengthM: Math.abs(toM - fromM),
  fromM,
  toM,
  position: null,
});
const site = (id: string, km: number | null, direction: "aligned" | "opposite" | null, road: string | null = "A9"): MeasurementSite => ({
  id,
  kind: "counter",
  name: id,
  road,
  distanceAlongM: km,
  direction,
  position: null,
  sectionId: id,
});

describe("buildSegments", () => {
  it("takes direction from chainage, not HAC's aligned flag", () => {
    const { segments } = buildSegments([loc("1", "Ždralovi", "Đakovo", 0, 5000, "opposite"), loc("2", "Đakovo", "Ždralovi", 5000, 0, "opposite")]);
    expect(segments.map((s) => [s.id, s.direction, s.lengthKm])).toEqual([
      ["a9-zdralovi-dakovo", "increasing", 5],
      ["a9-dakovo-zdralovi", "decreasing", 5],
    ]);
  });

  it("marks a section covered by shorter ones as composite", () => {
    const { segments } = buildSegments([loc("1", "A", "B", 0, 3000), loc("2", "B", "C", 3000, 7000), loc("3", "A", "C", 0, 7000), loc("4", "C", "D", 7000, 9000)]);
    expect(segments.filter((s) => s.composite).map((s) => s.id)).toEqual(["a9-a-c"]);
  });

  it("skips sections without chainage and ignores points", () => {
    const point: PredefinedLocation = { ...loc("9", "X", "Y", 0, 1), from: null, to: null };
    const { segments, skipped } = buildSegments([{ ...loc("1", "A", "B", 0, 1000), toM: null }, point]);
    expect(segments).toEqual([]);
    expect(skipped).toEqual(["1"]);
  });

  it("slugs Croatian names", () => {
    expect(slug("ŽUTA LOKVA")).toBe("zuta-lokva");
    expect(slug("Đakovo - Čepin")).toBe("dakovo-cepin");
  });
});

describe("matchSensors", () => {
  const { segments } = buildSegments([
    loc("1", "A", "B", 0, 3000),
    loc("2", "B", "C", 3000, 7000),
    loc("3", "A", "C", 0, 7000),
    loc("4", "B", "A", 3000, 0),
  ]);

  it("matches by road, direction and chainage, skipping composites", () => {
    const { matches, unmatched } = matchSensors(
      [site("s1", 1000, "aligned"), site("s2", 5000, "aligned"), site("s3", 1000, "opposite"), site("s4", 7600, "aligned"), site("s5", 9000, "aligned")],
      segments,
    );
    expect(Object.fromEntries([...matches].map(([k, v]) => [k, `${v.segmentId}/${v.how}`]))).toEqual({
      s1: "a9-a-b/chainage",
      s2: "a9-b-c/chainage",
      s3: "a9-b-a/chainage",
      s4: "a9-b-c/nearest",
    });
    expect(unmatched.map((s) => s.id)).toEqual(["s5"]);
  });

  it("leaves counters without location unmatched and applies overrides", () => {
    const { matches, unmatched } = matchSensors([site("s1", null, null, null), site("s2", 1000, "aligned"), site("s3", 1000, "aligned")], segments, {
      sensors: { s2: "a9-b-c", s3: null },
    });
    expect(matches.get("s2")).toEqual({ segmentId: "a9-b-c", how: "override" });
    expect(matches.has("s3")).toBe(false);
    expect(unmatched.map((s) => s.id)).toEqual(["s1"]);
  });
});

describe("fixtures", () => {
  it("builds segments and matches counters from the HAC samples", () => {
    const locations = parsePredefinedLocations(readFileSync(new URL("../../fixtures/hac/predefinedLocationData.xml", import.meta.url), "utf8"));
    const sites = parseMeasurementSites(readFileSync(new URL("../../fixtures/hac/measurementSiteTableData.xml", import.meta.url), "utf8"));
    const { segments } = buildSegments(locations);
    expect(segments.length).toBeGreaterThan(0);
    const s = segments.find((x) => x.hacLocationId === "15108");
    expect(s).toMatchObject({ id: "a1-bosiljevo-1-bosiljevo-2", fromM: 63270, toM: 66000, direction: "increasing", lengthKm: 2.73 });
    matchSensors(sites, segments); // must not throw on real data
  });
});
