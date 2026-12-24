import type { OldRoadsFile, OldRoadsNowFile } from "@puls/shared";
import { describe, expect, it } from "vitest";
import { findOldRoad } from "./oldroad";

const edge = (a: number, b: number, road: string, m: number, s: number, sites: string[] = []) => ({ a, b, road, m, s, line: [] as [number, number][], sites });
const file: OldRoadsFile = {
  version: 1,
  nodes: [[15, 45], [15.5, 45], [16, 45], [18, 45]],
  edges: [edge(0, 1, "D1", 40_000, 2000, ["7"]), edge(1, 2, "D3", 40_000, 2000, ["8"]), edge(0, 2, "D9", 200_000, 9000)],
};
const now: OldRoadsNowFile = { version: 1, generatedAtUtc: "", measuredAtUtc: null, sites: { "7": [300, 62], "8": [500, 58] }, events: [{ edge: 1, type: "roadworks", hr: "Radovi" }, { edge: 2, type: "roadworks", hr: "Drugdje" }] };

describe("old road", () => {
  it("takes the quickest way, with traffic and roadworks on it", () => {
    const trip = findOldRoad(file, now, [15, 45], [16, 45], 79)!;
    expect(trip).toMatchObject({ km: 80, s: 4000, roads: ["D1", "D3"], busiest: { vph: 500, road: "D3" }, works: [{ road: "D3", hr: "Radovi" }] });
  });

  it("counts the drive to the old road", () => {
    const trip = findOldRoad(file, now, [15, 45.03], [16, 45], 79)!;
    expect(trip.km).toBeCloseTo(80 + 3.336 * 1.3, 1);
  });

  it("has nothing where no old road runs beside the motorway", () => {
    expect(findOldRoad(file, now, [15, 45.5], [16, 45], 79)).toBeNull(); // too far away
    expect(findOldRoad(file, now, [15, 45], [18, 45], 240)).toBeNull(); // not connected
    expect(findOldRoad(file, now, [15, 45], [16, 45], 40)).toBeNull(); // a long way round
  });
});
