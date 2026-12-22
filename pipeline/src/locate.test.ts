import { describe, expect, it } from "vitest";
import { locateEvent } from "./locate";

const f = (id: string, road: string, direction: "increasing" | "decreasing", lat: number, composite = false) => ({
  type: "Feature" as const,
  id,
  geometry: { type: "LineString" as const, coordinates: [[15, lat], [15.1, lat]] as [number, number][] },
  properties: { road, direction, composite } as never,
});
const net = {
  features: [
    f("a1-up", "A1", "increasing", 45.0002),
    f("a1-down", "A1", "decreasing", 45.0),
    f("a1-long", "A1", "increasing", 45.0001, true),
    f("a3-up", "A3", "increasing", 45.0001),
  ],
};

describe("locateEvent", () => {
  it("uses the event's road and direction", () => {
    expect(locateEvent({ road: "A1", direction: "aligned", position: { lat: 45.0003, lon: 15.05 } }, net)).toEqual(["a1-up"]);
    expect(locateEvent({ road: "A1", direction: "opposite", position: { lat: 45.0003, lon: 15.05 } }, net)).toEqual(["a1-down"]);
  });

  it("takes both directions when the direction is unknown, never composites", () => {
    expect(locateEvent({ road: "A1", direction: null, position: { lat: 45.0001, lon: 15.05 } }, net)).toEqual(["a1-down", "a1-up"]);
  });

  it("ignores events far from the road or without a position", () => {
    expect(locateEvent({ road: "A1", direction: null, position: { lat: 45.01, lon: 15.05 } }, net)).toEqual([]);
    expect(locateEvent({ road: "A1", direction: null, position: null }, net)).toEqual([]);
  });
});
