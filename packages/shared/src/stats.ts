import type { Measurement, SectionHour } from "./schemas";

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

const HOUR_MS = 3_600_000;

export type LaneHour = {
  sensorId: string;
  sectionId: string;
  vehiclesPerHour: number | null;
  averageSpeedKmh: number | null;
  heavyVehicleShare: number | null;
  sampleCount: number;
};

/**
 * Aggregate one lane's readings for the hour starting at hourUtc.
 * - Rolling one-hour flow (period ≥ 3600 s): the last reading in the final 10 minutes of the hour,
 *   which already covers that hour. The same reading gives the long-vehicle share.
 * - Shorter flow periods: mean of the readings; long-vehicle share weighted by flow.
 * - Speed: mean weighted by flow.
 * Below the sample threshold every measure is null, but sampleCount is still reported.
 */
export function aggregateLaneHour(
  readings: readonly Measurement[],
  hourUtc: string,
  rules: Pick<typeof RULES, "minSamplesPerHour"> = RULES,
): LaneHour {
  const start = Date.parse(hourUtc);
  const inHour = dedupeMeasurements(readings)
    .filter((r) => {
      const t = Date.parse(r.measuredAtUtc);
      return t >= start && t < start + HOUR_MS;
    })
    .sort((a, b) => Date.parse(a.measuredAtUtc) - Date.parse(b.measuredAtUtc));
  const first = readings[0];
  if (!first) throw new Error("aggregateLaneHour needs at least one reading");
  const base = { sensorId: first.sensorId, sectionId: first.sectionId, sampleCount: inHour.length };
  const empty = { ...base, vehiclesPerHour: null, averageSpeedKmh: null, heavyVehicleShare: null };
  if (inHour.length < rules.minSamplesPerHour) return empty;

  let vehiclesPerHour: number | null = null;
  let heavyVehicleShare: number | null = null;
  const rolling = inHour.filter((r) => (r.flowPeriodSeconds ?? 0) >= 3600 && present(r.vehicleFlowPerHour));
  if (rolling.length > 0) {
    const last = rolling[rolling.length - 1]!;
    if (Date.parse(last.measuredAtUtc) >= start + HOUR_MS - 10 * 60_000) {
      vehiclesPerHour = last.vehicleFlowPerHour;
      heavyVehicleShare = last.heavyVehicleShare;
    }
  } else {
    const flows = inHour.map((r) => r.vehicleFlowPerHour).filter(present);
    if (flows.length >= rules.minSamplesPerHour) vehiclesPerHour = mean(flows);
    // A minute without vehicles has no share, so it is weighted by flow rather than counted.
    const shares = inHour.filter((r) => present(r.heavyVehicleShare) && (r.vehicleFlowPerHour ?? 0) > 0);
    const weight = shares.reduce((s, r) => s + r.vehicleFlowPerHour!, 0);
    if (vehiclesPerHour !== null && weight > 0) heavyVehicleShare = shares.reduce((s, r) => s + r.heavyVehicleShare! * r.vehicleFlowPerHour!, 0) / weight;
  }

  const withSpeed = inHour.filter((r) => present(r.averageSpeedKmh));
  let averageSpeedKmh: number | null = null;
  if (withSpeed.length > 0) {
    const w = withSpeed.reduce((s, r) => s + (r.vehicleFlowPerHour ?? 0), 0);
    averageSpeedKmh =
      w === 0
        ? mean(withSpeed.map((r) => r.averageSpeedKmh!))
        : withSpeed.reduce((s, r) => s + r.averageSpeedKmh! * (r.vehicleFlowPerHour ?? 0), 0) / w;
  }

  return { ...base, vehiclesPerHour, averageSpeedKmh, heavyVehicleShare };
}

/**
 * Combine the lanes of one cross-section: flows are summed, speed and heavy share are
 * weighted by flow. The flow is only reported if every lane has one, since a missing lane
 * would undercount. Speed counts only from lanes with vehicles, and only when they carry at
 * least half of the known flow and are at least half of the lanes: frozen counters keep sending a speed with no traffic.
 */
export function combineLanes(
  lanes: readonly LaneHour[],
): Pick<LaneHour, "vehiclesPerHour" | "averageSpeedKmh" | "heavyVehicleShare" | "sampleCount"> & { lanes: number } {
  const complete = lanes.length > 0 && lanes.every((l) => present(l.vehiclesPerHour));
  const flowOf = (l: LaneHour) => l.vehiclesPerHour ?? 0;
  const known = lanes.reduce((s, l) => s + flowOf(l), 0);
  const withSpeed = lanes.filter((l) => present(l.averageSpeedKmh) && l.vehiclesPerHour !== 0);
  const speedCovers = withSpeed.length >= lanes.length / 2 && withSpeed.reduce((s, l) => s + flowOf(l), 0) >= known / 2;
  const wavg = (pick: (l: LaneHour) => number | null) => {
    const ls = lanes.filter((l) => present(pick(l)));
    if (ls.length === 0) return null;
    const w = ls.reduce((s, l) => s + flowOf(l), 0);
    return w === 0 ? mean(ls.map((l) => pick(l)!)) : ls.reduce((s, l) => s + pick(l)! * flowOf(l), 0) / w;
  };
  return {
    vehiclesPerHour: complete ? lanes.reduce((s, l) => s + flowOf(l), 0) : null,
    averageSpeedKmh: speedCovers ? wavg((l) => (l.vehiclesPerHour === 0 ? null : l.averageSpeedKmh)) : null,
    heavyVehicleShare: complete ? wavg((l) => l.heavyVehicleShare) : null,
    sampleCount: lanes.length === 0 ? 0 : Math.min(...lanes.map((l) => l.sampleCount)),
    lanes: lanes.length,
  };
}

/** Two cross-sections of one segment see the same traffic; past this one of them is broken. */
export const DISAGREE = { ratio: 2, minVehiclesPerHour: 200 } as const;

/**
 * A segment with several cross-sections takes the median of each measure across them.
 * - HAC lists only one lane for some cross-sections. Those undercount, so they are left out
 *   when the segment has a cross-section with more lanes.
 * - When only two are left and their flows contradict each other, nothing tells which one is
 *   broken, so the segment has no counter values.
 */
export function combineSections(
  sections: readonly (Pick<SectionHour, "vehiclesPerHour" | "averageSpeedKmh" | "heavyVehicleShare"> & { lanes?: number })[],
): Pick<SectionHour, "vehiclesPerHour" | "averageSpeedKmh" | "heavyVehicleShare"> {
  const full = sections.filter((s) => (s.lanes ?? 1) > 1);
  const used = full.length > 0 ? full : sections;
  const flows = used.map((s) => s.vehiclesPerHour).filter(present);
  if (flows.length === 2) {
    const [lo, hi] = [Math.min(...flows), Math.max(...flows)];
    if (hi > DISAGREE.minVehiclesPerHour && hi > lo * DISAGREE.ratio) return { vehiclesPerHour: null, averageSpeedKmh: null, heavyVehicleShare: null };
  }
  const m = (pick: (s: (typeof sections)[number]) => number | null) => median(used.map(pick).filter(present));
  return {
    vehiclesPerHour: m((s) => s.vehiclesPerHour),
    averageSpeedKmh: m((s) => s.averageSpeedKmh),
    heavyVehicleShare: m((s) => s.heavyVehicleShare),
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
