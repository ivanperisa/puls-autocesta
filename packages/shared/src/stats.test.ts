import { describe, expect, it } from "vitest";
import type { Measurement } from "./schemas";
import {
  aggregateSensorHour,
  combineSegmentHour,
  dedupeMeasurements,
  delaySeconds,
  deviation,
  freeFlowSeconds,
  median,
  quantile,
  typicalValue,
  type SensorHour,
} from "./stats";

function readings(n: number, over: Partial<Measurement> = {}): Measurement[] {
  return Array.from({ length: n }, (_, i) => ({
    sensorId: "s1",
    sectionId: "x1",
    measuredAtUtc: new Date(Date.UTC(2026, 11, 18, 10, i * 5)).toISOString(),
    periodSeconds: 300,
    vehicleFlowPerHour: null,
    vehicleCount: null,
    averageSpeedKmh: null,
    heavyVehicleShare: null,
    ...over,
  }));
}

describe("quantile", () => {
  it("interpolates like R type 7", () => {
    expect(quantile([1, 2, 3, 4], 0.25)).toBe(1.75);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([])).toBeNull();
  });
});

describe("dedupeMeasurements", () => {
  it("drops repeats of the same sensor and time, even with different ISO spellings", () => {
    const rows = [
      { sensorId: "a", measuredAtUtc: "2026-12-18T10:00:00Z" },
      { sensorId: "a", measuredAtUtc: "2026-12-18T10:00:00.000Z" },
      { sensorId: "b", measuredAtUtc: "2026-12-18T10:00:00Z" },
    ];
    expect(dedupeMeasurements(rows)).toHaveLength(2);
  });
});

describe("aggregateSensorHour", () => {
  it("returns nulls below 9 samples but keeps the count", () => {
    const h = aggregateSensorHour(readings(8, { vehicleFlowPerHour: 1000 }));
    expect(h.vehiclesPerHour).toBeNull();
    expect(h.sampleCount).toBe(8);
  });

  it("averages flow rates", () => {
    const rs = readings(12, { vehicleFlowPerHour: 1000 });
    rs[0]!.vehicleFlowPerHour = 2200;
    expect(aggregateSensorHour(rs).vehiclesPerHour).toBe(1100);
  });

  it("sums counts and scales missing readings to a full hour", () => {
    expect(aggregateSensorHour(readings(12, { vehicleCount: 50 })).vehiclesPerHour).toBe(600);
    expect(aggregateSensorHour(readings(10, { vehicleCount: 50 })).vehiclesPerHour).toBe(600);
  });

  it("weights speed by vehicles", () => {
    const rs = readings(10, { vehicleFlowPerHour: 100, averageSpeedKmh: 120 });
    rs[0]!.vehicleFlowPerHour = 900;
    rs[0]!.averageSpeedKmh = 60;
    // (900*60 + 9*100*120) / (900 + 900) = 90
    expect(aggregateSensorHour(rs).averageSpeedKmh).toBe(90);
  });
});

describe("combineSegmentHour", () => {
  const h = (sectionId: string, vph: number | null, speed: number | null): SensorHour => ({
    sensorId: `${sectionId}-${Math.random()}`,
    sectionId,
    vehiclesPerHour: vph,
    averageSpeedKmh: speed,
    heavyVehicleShare: null,
    sampleCount: 12,
  });

  it("sums lanes, then takes the median across sections", () => {
    const out = combineSegmentHour([
      h("A", 600, 100), h("A", 400, 130), // section A: 1000 veh/h, speed 112
      h("B", 1200, 110), // section B: 1200
      h("C", 900, 90), // section C: 900
    ]);
    expect(out.vehiclesPerHour).toBe(1000);
    expect(out.averageSpeedKmh).toBe(110);
  });

  it("skips a section with a missing lane", () => {
    const out = combineSegmentHour([h("A", 600, 100), h("A", null, null), h("B", 800, 120)]);
    expect(out.vehiclesPerHour).toBe(800);
  });
});

describe("typical, deviation, delay", () => {
  it("needs 3 days for a median and 5 for a range", () => {
    expect(typicalValue([1, 2])).toEqual({ median: null, p25: null, p75: null, days: 2 });
    expect(typicalValue([1, 2, 3]).median).toBe(2);
    expect(typicalValue([1, 2, 3]).p25).toBeNull();
    expect(typicalValue([1, 2, 3, 4, 5])).toEqual({ median: 3, p25: 2, p75: 4, days: 5 });
  });

  it("computes relative deviation", () => {
    expect(deviation(1500, 1000)).toBe(0.5);
    expect(deviation(1500, 0)).toBeNull();
    expect(deviation(null, 1000)).toBeNull();
  });

  it("needs 14 days for free flow and never reports negative delay", () => {
    expect(freeFlowSeconds([600, 700], 13)).toBeNull();
    expect(freeFlowSeconds([600, 700], 14)).toBe(615);
    expect(delaySeconds(590, 600)).toBe(0);
    expect(delaySeconds(900, 600)).toBe(300);
  });
});
