import { meanSpeed, vehiclesOf, type StateDayFile, type StateSite } from "@puls/shared";
import type { DayLike } from "./day";

export type SiteRow = { id: string; site: StateSite };
export type SiteDay = SiteRow & { vehicles: number | null; speed: number | null };

/** The shape the motorway charts read. */
export const asDay = (d: StateDayFile): DayLike => ({
  date: d.date,
  hoursUtc: d.hoursUtc,
  vph: Object.fromEntries(Object.entries(d.sites).map(([id, s]) => [id, s.vph])),
  speed: Object.fromEntries(Object.entries(d.sites).map(([id, s]) => [id, s.speed])),
});

/** Hours of the day up to the last one with any count. */
export const hoursCounted = (d: StateDayFile) => Object.values(d.sites).reduce((n, s) => Math.max(n, s.vph.reduce<number>((last, v, i) => (v === null ? last : i + 1), 0)), 0);

export function siteDays(d: StateDayFile, sites: readonly SiteRow[]): SiteDay[] {
  const n = hoursCounted(d);
  return sites.map((s) => {
    const row = d.sites[s.id];
    return { ...s, vehicles: row ? vehiclesOf(row.vph.slice(0, n)) : null, speed: row ? meanSpeed(row.vph, row.speed) : null };
  });
}

/** Fewer vehicles than this in the hour can be one tractor. */
const SLOW_MIN_VPH = 100;
export type Slowdown = { id: string; ratio: number; speed: number; h: string };
/** The worst hour of the day at every counter, compared with a clear road. */
export function slowdowns(d: StateDayFile, sites: readonly SiteRow[], free: Record<string, number>): Slowdown[] {
  return sites
    .flatMap(({ id }) => {
      const row = d.sites[id];
      const clear = free[id];
      if (!row || !clear) return [];
      const worst = row.speed.reduce<Slowdown | null>((best, speed, i) => {
        if (speed === null || (row.vph[i] ?? 0) < SLOW_MIN_VPH || (best && speed >= best.speed)) return best;
        return { id, speed, ratio: speed / clear, h: d.hoursUtc[i]! };
      }, null);
      return worst && worst.ratio < 0.9 ? [worst] : [];
    })
    .sort((a, b) => a.ratio - b.ratio);
}

const CHANGE_MIN_VEHICLES = 1000;
/** Change of traffic since another day, over the hours that both days have. */
export function changes(d: StateDayFile, before: StateDayFile, sites: readonly SiteRow[]): { id: string; value: number }[] {
  const n = hoursCounted(d);
  // Both days with 24 hours match hour by hour; a day of the clock change does not.
  if (d.hoursUtc.length !== before.hoursUtc.length) return [];
  return sites
    .flatMap(({ id }) => {
      const now = vehiclesOf(d.sites[id]?.vph.slice(0, n) ?? []);
      const then = vehiclesOf(before.sites[id]?.vph.slice(0, n) ?? []);
      return now !== null && then !== null && then >= CHANGE_MIN_VEHICLES ? [{ id, value: now / then - 1 }] : [];
    })
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
}

/** Change of all traffic since another day: the same counters over the same hours. */
export function totalChange(d: StateDayFile, before: StateDayFile, sites: readonly SiteRow[]): number | null {
  if (d.hoursUtc.length !== before.hoursUtc.length) return null;
  let now = 0;
  let then = 0;
  for (const { id } of sites)
    d.sites[id]?.vph.forEach((v, i) => {
      const w = before.sites[id]?.vph[i] ?? null;
      if (v !== null && w !== null) (now += v), (then += w);
    });
  return then ? now / then - 1 : null;
}

/** Roads by their busiest place: a real count that can be pictured, unlike a mean over all counters. */
export function busiestRoads(rows: readonly SiteDay[]): { road: string; site: SiteRow["site"]; value: number }[] {
  const by = new Map<string, { road: string; site: SiteRow["site"]; value: number }>();
  for (const { site, vehicles } of rows) if (site.road && vehicles !== null && vehicles > (by.get(site.road)?.value ?? -1)) by.set(site.road, { road: site.road, site, value: vehicles });
  return [...by.values()].sort((a, b) => b.value - a.value);
}
