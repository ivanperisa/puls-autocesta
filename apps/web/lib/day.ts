import type { DayFile } from "@puls/shared";

export type DayLike = Pick<DayFile, "date" | "hoursUtc" | "vph" | "speed">;
export type Weighed = { id: string; properties: { lengthKm: number } };
export type DaySummary = { hours: { h: string; vph: number }[]; km: number; speed: number | null; peak: { h: string; vph: number } | null };

/** One day of the network or a motorway. Long segments count more than short ones. */
export function daySummary(day: DayLike, segments: readonly Weighed[]): DaySummary | null {
  let km = 0;
  let fast = 0;
  let slowable = 0;
  const hours = day.hoursUtc.flatMap((h, i) => {
    let driven = 0;
    let counted = 0;
    for (const s of segments) {
      const vph = day.vph[s.id]?.[i] ?? null;
      if (vph === null) continue;
      const d = vph * s.properties.lengthKm;
      driven += d;
      counted += s.properties.lengthKm;
      const v = day.speed[s.id]?.[i] ?? null;
      if (v === null) continue;
      fast += v * d;
      slowable += d;
    }
    km += driven;
    return counted ? [{ h, vph: driven / counted }] : [];
  });
  if (hours.length === 0) return null;
  return { hours, km, speed: slowable ? fast / slowable : null, peak: hours.reduce((a, b) => (b.vph > a.vph ? b : a)) };
}
