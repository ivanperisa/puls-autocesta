import { describe, expect, it } from "vitest";
import type { Measurement } from "./schemas";
import {
  aggregateLaneHour,
  combineLanes,
  combineSections,
  dedupeMeasurements,
  delaySeconds,
  deviation,
  freeFlowSeconds,
  median,
  quantile,
  typicalValue,
  type LaneHour,
} from "./stats";

const HOUR = "2026-12-18T10:00:00.000Z";

/** n readings every 5 minutes starting at :00 (rolling one-hour flow, like HAC). */
function readings(n: number, over: Partial<Measurement> = {}, startMinute = 0): Measurement[] {
  return Array.from({ length: n }, (_, i) => ({
    sensorId: "s1",
    sectionId: "x1",
    measuredAtUtc: new Date(Date.UTC(2026, 11, 18, 10, startMinute + i * 5)).toISOString(),
    vehicleFlowPerHour: null,
    flowPeriodSeconds: 3600,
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

describe("aggregateLaneHour", () => {
  it("returns nulls below 9 samples but keeps the count", () => {
    const h = aggregateLaneHour(readings(8, { vehicleFlowPerHour: 1000 }), HOUR);
    expect(h.vehiclesPerHour).toBeNull();
    expect(h.sampleCount).toBe(8);
  });

  it("ignores readings outside the hour and duplicates", () => {
    const rs = [...readings(12, { vehicleFlowPerHour: 1000 }), ...readings(3, { vehicleFlowPerHour: 1 }, 60)];
    expect(aggregateLaneHour([...rs, ...rs], HOUR).sampleCount).toBe(12);
  });

  it("takes the rolling flow and heavy share from the last reading of the hour", () => {
    const rs = readings(12, { vehicleFlowPerHour: 500, heavyVehicleShare: 0.1 });
    rs[11]!.vehicleFlowPerHour = 900; // 10:55, covers 9:55–10:55
    rs[11]!.heavyVehicleShare = 0.3;
    const h = aggregateLaneHour(rs, HOUR);
    expect(h.vehiclesPerHour).toBe(900);
    expect(h.heavyVehicleShare).toBe(0.3);
  });

  it("gives no flow when the last 10 minutes are missing", () => {
    const h = aggregateLaneHour(readings(10, { vehicleFlowPerHour: 500 }), HOUR); // last at 10:45
    expect(h.sampleCount).toBe(10);
    expect(h.vehiclesPerHour).toBeNull();
  });

  it("averages flows with shorter periods", () => {
    const rs = readings(12, { vehicleFlowPerHour: 1000, flowPeriodSeconds: 60 });
    rs[0]!.vehicleFlowPerHour = 2200;
    expect(aggregateLaneHour(rs, HOUR).vehiclesPerHour).toBe(1100);
  });

  it("weights speed by flow and skips missing speeds", () => {
    const rs = readings(10, { vehicleFlowPerHour: 100, averageSpeedKmh: 120 }, 10);
    rs[0]!.vehicleFlowPerHour = 900;
    rs[0]!.averageSpeedKmh = 60;
    rs[1]!.averageSpeedKmh = null;
    // (900*60 + 8*100*120) / (900 + 800) = 88.235…
    expect(aggregateLaneHour(rs, HOUR).averageSpeedKmh).toBeCloseTo(88.235, 3);
  });
});

describe("combineLanes / combineSections", () => {
  const lane = (vph: number | null, speed: number | null, heavy: number | null = null): LaneHour => ({
    sensorId: Math.random().toString(),
    sectionId: "A",
    vehiclesPerHour: vph,
    averageSpeedKmh: speed,
    heavyVehicleShare: heavy,
    sampleCount: 12,
  });

  it("sums lane flows and weights speed and heavy share by flow", () => {
    expect(combineLanes([lane(600, 100, 0.2), lane(400, 130, 0.05)])).toEqual({
      vehiclesPerHour: 1000,
      averageSpeedKmh: 112,
      heavyVehicleShare: 0.14,
      sampleCount: 12,
      lanes: 2,
    });
  });

  it("ignores speeds without traffic behind them", () => {
    expect(combineLanes([lane(0, 28), lane(202, null), lane(93, null)]).averageSpeedKmh).toBeNull();
    expect(combineLanes([lane(0, 51), lane(340, null), lane(32, 12)]).averageSpeedKmh).toBeNull();
    expect(combineLanes([lane(0, 51), lane(null, null), lane(32, 12)]).averageSpeedKmh).toBeNull();
    expect(combineLanes([lane(0, 51), lane(340, 110)]).averageSpeedKmh).toBe(110);
  });

  it("reports no flow when a lane is missing", () => {
    const out = combineLanes([lane(600, 100), lane(null, null)]);
    expect(out.vehiclesPerHour).toBeNull();
    expect(out.averageSpeedKmh).toBe(100);
  });

  it("takes the median across sections", () => {
    const s = (v: number | null, sp: number | null) => ({ vehiclesPerHour: v, averageSpeedKmh: sp, heavyVehicleShare: null });
    expect(combineSections([s(1000, 112), s(1200, 110), s(900, 90), s(null, null)])).toEqual({
      vehiclesPerHour: 1000,
      averageSpeedKmh: 110,
      heavyVehicleShare: null,
    });
  });
});

describe("combineSections with faulty or partial counters", () => {
  const s = (vph: number | null, speed: number | null, lanes: number) => ({ vehiclesPerHour: vph, averageSpeedKmh: speed, heavyVehicleShare: null, lanes });

  it("leaves out cross-sections with one listed lane when others have more", () => {
    expect(combineSections([s(11, 60, 1), s(55, 60, 1), s(313, 118, 2), s(19, 60, 1)])).toMatchObject({ vehiclesPerHour: 313, averageSpeedKmh: 118 });
    expect(combineSections([s(300, 60, 1)]).vehiclesPerHour).toBe(300);
  });

  it("reports nothing when two cross-sections contradict each other", () => {
    expect(combineSections([s(4429, 20, 2), s(16, 97, 2)])).toEqual({ vehiclesPerHour: null, averageSpeedKmh: null, heavyVehicleShare: null });
    expect(combineSections([s(10, 100, 2), s(60, 110, 2)]).vehiclesPerHour).toBe(35);
    expect(combineSections([s(4429, 20, 2), s(300, 97, 2), s(310, 99, 2)]).vehiclesPerHour).toBe(310);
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
