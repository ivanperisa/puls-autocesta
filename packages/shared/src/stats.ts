import type { Measurement } from "./schemas";

/** Rules from the plan, "Izračun statistika". */
export const RULES = {
  expectedSamplesPerHour: 12,
  minSamplesPerHour: 9,
  minDaysForTypical: 3,
  minDaysForRange: 5,
  typicalWindowWeeks: 8,
  minDaysForFreeFlow: 14,
  freeFlowPercentile: 0.15,
} as const;

/** Linear-interpolated quantile (R type 7). Returns null for an empty input. */
export function quantile(values: readonly number[], q: number): number | null {
  if (values.length === 0) return null;
  if (q < 0 || q > 1) throw new RangeError(`q out of range: ${q}`);
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = sorted[lo]!;
  const b = sorted[hi]!;
  return a + (b - a) * (pos - lo);
}

export const median = (values: readonly number[]) => quantile(values, 0.5);

function mean(values: readonly number[]): number | null {
  return values.length === 0 ? null : values.reduce((s, v) => s + v, 0) / values.length;
}

const present = <T>(v: T | null | undefined): v is T => v !== null && v !== undefined;

/** Keep the first reading per sensor and measurement time (sources repeat unchanged data). */
export function dedupeMeasurements<T extends Pick<Measurement, "sensorId" | "measuredAtUtc">>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of rows) {
    const key = `${r.sensorId}\u0000${new Date(r.measuredAtUtc).toISOString()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

export type SensorHour = {
  sensorId: string;
  sectionId: string;
  vehiclesPerHour: number | null;
  averageSpeedKmh: number | null;
  heavyVehicleShare: number | null;
  sampleCount: number;
};

/**
 * Aggregate one sensor's readings within one hour.
 * - flow (veh/h): mean of the readings
 * - count (vehicles per reading): sum, scaled up to a full hour when readings are missing
 * - speed: mean weighted by the number of vehicles
 * Below the sample threshold every measure is null, but sampleCount is still reported.
 */
export function aggregateSensorHour(
  readings: readonly Measurement[],
  rules: Pick<typeof RULES, "expectedSamplesPerHour" | "minSamplesPerHour"> = RULES,
): SensorHour {
  const first = readings[0];
  if (!first) throw new Error("aggregateSensorHour needs at least one reading");
  const n = readings.length;
  const base = { sensorId: first.sensorId, sectionId: first.sectionId, sampleCount: n };
  if (n < rules.minSamplesPerHour) {
    return { ...base, vehiclesPerHour: null, averageSpeedKmh: null, heavyVehicleShare: null };
  }

  const flows = readings.map((r) => r.vehicleFlowPerHour).filter(present);
  const counts = readings.map((r) => r.vehicleCount).filter(present);
  let vehiclesPerHour: number | null = null;
  if (flows.length >= rules.minSamplesPerHour) {
    vehiclesPerHour = mean(flows);
  } else if (counts.length >= rules.minSamplesPerHour) {
    const sum = counts.reduce((s, v) => s + v, 0);
    vehiclesPerHour = (sum * rules.expectedSamplesPerHour) / Math.min(counts.length, rules.expectedSamplesPerHour);
  }

  const weightOf = (r: Measurement) => r.vehicleFlowPerHour ?? r.vehicleCount ?? null;
  const weighted = (pick: (r: Measurement) => number | null) => {
    const rows = readings.filter((r) => present(pick(r)));
    if (rows.length < rules.minSamplesPerHour) return null;
    const totalWeight = rows.reduce((s, r) => s + (weightOf(r) ?? 0), 0);
    if (totalWeight === 0) return mean(rows.map((r) => pick(r)!));
    return rows.reduce((s, r) => s + pick(r)! * (weightOf(r) ?? 0), 0) / totalWeight;
  };

  return {
    ...base,
    vehiclesPerHour,
    averageSpeedKmh: weighted((r) => r.averageSpeedKmh),
    heavyVehicleShare: weighted((r) => r.heavyVehicleShare),
  };
}

/**
 * Combine sensor-hours of one segment.
 * Lanes of the same measuring section are summed first (speed weighted by flow),
 * then the segment takes the median across sections.
 */
export function combineSegmentHour(sensorHours: readonly SensorHour[]): Omit<SensorHour, "sensorId" | "sectionId"> {
  const bySection = new Map<string, SensorHour[]>();
  for (const h of sensorHours) {
    const list = bySection.get(h.sectionId) ?? [];
    list.push(h);
    bySection.set(h.sectionId, list);
  }

  const sectionFlows: number[] = [];
  const sectionSpeeds: number[] = [];
  const sectionHeavy: number[] = [];
  for (const lanes of bySection.values()) {
    // A section is only usable if every lane has a flow; otherwise the sum is an undercount.
    if (lanes.every((l) => present(l.vehiclesPerHour))) {
      const flow = lanes.reduce((s, l) => s + l.vehiclesPerHour!, 0);
      sectionFlows.push(flow);
      const wavg = (pick: (l: SensorHour) => number | null) => {
        const ls = lanes.filter((l) => present(pick(l)));
        const w = ls.reduce((s, l) => s + l.vehiclesPerHour!, 0);
        if (ls.length === 0) return null;
        return w === 0 ? mean(ls.map((l) => pick(l)!)) : ls.reduce((s, l) => s + pick(l)! * l.vehiclesPerHour!, 0) / w;
      };
      const sp = wavg((l) => l.averageSpeedKmh);
      const hv = wavg((l) => l.heavyVehicleShare);
      if (present(sp)) sectionSpeeds.push(sp);
      if (present(hv)) sectionHeavy.push(hv);
    }
  }

  return {
    vehiclesPerHour: median(sectionFlows),
    averageSpeedKmh: median(sectionSpeeds),
    heavyVehicleShare: median(sectionHeavy),
    sampleCount: sensorHours.length === 0 ? 0 : Math.min(...sensorHours.map((h) => h.sampleCount)),
  };
}

export type Typical = { median: number | null; p25: number | null; p75: number | null; days: number };

/**
 * Typical value for one weekday + local hour, from that slot's values over the last
 * 8 weeks (holidays already excluded by the caller).
 */
export function typicalValue(values: readonly number[], rules = RULES): Typical {
  const days = values.length;
  return {
    median: days >= rules.minDaysForTypical ? median(values) : null,
    p25: days >= rules.minDaysForRange ? quantile(values, 0.25) : null,
    p75: days >= rules.minDaysForRange ? quantile(values, 0.75) : null,
    days,
  };
}

/** (current − typical) / typical, or null when either is missing or typical is 0. */
export function deviation(current: number | null, typical: number | null): number | null {
  if (!present(current) || !present(typical) || typical === 0) return null;
  return (current - typical) / typical;
}

/** Free-flow travel time: 15th percentile, given at least 14 days of observations. */
export function freeFlowSeconds(travelTimes: readonly number[], distinctDays: number, rules = RULES): number | null {
  if (distinctDays < rules.minDaysForFreeFlow) return null;
  return quantile(travelTimes, rules.freeFlowPercentile);
}

export function delaySeconds(current: number | null, freeFlow: number | null): number | null {
  if (!present(current) || !present(freeFlow)) return null;
  return Math.max(0, current - freeFlow);
}
