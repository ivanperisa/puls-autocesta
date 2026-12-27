import { quantile, type DayFile } from "@puls/shared";
import type { Segment } from "./data";

/** Used where a stretch had no speed all day. */
const ASSUMED_KMH = 110;
/** On an empty road trucks set the mean speed, which says nothing about a jam. */
const QUIET_VPH = 500;
/** Fewer days say little about a usual day. */
export const MIN_DAYS = 3;
export const DAYS = 7;

/** Seconds for the trip when leaving at the start of `hour`, stretch after stretch as the day goes on. Null when most of the way had no speeds. */
export function driveOn(day: DayFile, legs: readonly Segment[], hour: number): number | null {
  const last = day.hoursUtc.length - 1;
  let s = 0;
  let known = 0;
  let km = 0;
  for (const { id, properties: p } of legs) {
    const row = day.speed[id] ?? [];
    const at = Math.min(last, Math.floor(hour + s / 3600));
    const usual = quantile(row.flatMap((x) => x ?? []), 0.5);
    const quiet = (day.vph[id]?.[at] ?? Infinity) < QUIET_VPH;
    const v = quiet && usual !== null ? Math.max(usual, row[at] ?? 0) : (row[at] ?? usual);
    if (v) known += p.lengthKm;
    km += p.lengthKm;
    s += (p.lengthKm / (v || ASSUMED_KMH)) * 3600;
  }
  return known >= km / 2 ? s : null;
}

export type Departures = { days: number; hours: number[]; best: number; worst: number };

/** Middle trip time for each hour of leaving over the given days. */
export function departures(days: readonly DayFile[], legs: readonly Segment[]): Departures | null {
  // Days when the clocks change have 23 or 25 hours and would shift the rest.
  const full = days.filter((d) => d.hoursUtc.length === 24 && driveOn(d, legs, 12) !== null);
  if (full.length < MIN_DAYS) return null;
  const hours = Array.from({ length: 24 }, (_, h) => quantile(full.flatMap((d) => driveOn(d, legs, h) ?? []), 0.5)!);
  return { days: full.length, hours, best: hours.indexOf(Math.min(...hours)), worst: hours.indexOf(Math.max(...hours)) };
}
