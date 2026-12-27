import type { StateNetworkFile } from "./public";
import type { CounterReading } from "./datex/traffic";

type Reading = Pick<CounterReading, "siteId" | "vehicleFlowPerHour" | "averageSpeedKmh">;

/** Mean traffic per counter over the given readings. A counter with a silent lane has no number of vehicles. */
export function siteTraffic(network: StateNetworkFile, readings: readonly Reading[]): Map<string, { vph: number | null; speed: number | null }> {
  const siteOf = new Map(Object.entries(network.sites).flatMap(([id, s]) => s.lanes.map((l) => [l, id] as const)));
  const byLane = new Map<string, Reading[]>();
  for (const r of readings) if (siteOf.has(r.siteId)) (byLane.get(r.siteId) ?? byLane.set(r.siteId, []).get(r.siteId)!).push(r);
  const out = new Map<string, { vph: number | null; speed: number | null }>();
  for (const [id, s] of Object.entries(network.sites)) {
    let vph: number | null = 0;
    let weight = 0;
    let sum = 0;
    let any = false;
    for (const lane of s.lanes) {
      const rs = (byLane.get(lane) ?? []).filter((r) => r.vehicleFlowPerHour !== null);
      if (rs.length === 0) {
        vph = null;
        continue;
      }
      any = true;
      if (vph !== null) vph += rs.reduce((a, r) => a + r.vehicleFlowPerHour!, 0) / rs.length;
      for (const r of rs) {
        if (r.averageSpeedKmh === null || !r.vehicleFlowPerHour) continue;
        sum += r.averageSpeedKmh * r.vehicleFlowPerHour;
        weight += r.vehicleFlowPerHour;
      }
    }
    if (any) out.set(id, { vph: vph === null ? null : Math.round(vph), speed: weight ? Math.round(sum / weight) : null });
  }
  return out;
}

/** Hours that may be missing from a day before its total stops meaning anything. */
const MAX_GAP_HOURS = 2;
/** Vehicles over the given hours; a lost hour takes the mean of its neighbours. */
export function vehiclesOf(hours: readonly (number | null)[]): number | null {
  const gaps = hours.filter((v) => v === null).length;
  if (hours.length === 0 || gaps === hours.length || gaps > MAX_GAP_HOURS) return null;
  const known = (i: number, step: number): number | null => (i < 0 || i >= hours.length ? null : (hours[i] ?? known(i + step, step)));
  return Math.round(hours.reduce<number>((sum, v, i) => {
    if (v !== null) return sum + v;
    const around = [known(i, -1), known(i, 1)].filter((x) => x !== null);
    return sum + around.reduce((a, b) => a + b, 0) / around.length;
  }, 0));
}

/** Mean speed of the vehicles, not of the hours. */
export function meanSpeed(vph: readonly (number | null)[], speed: readonly (number | null)[]): number | null {
  let sum = 0;
  let n = 0;
  speed.forEach((s, i) => {
    const v = vph[i] ?? 0;
    if (s !== null && v > 0) (sum += s * v), (n += v);
  });
  return n ? Math.round(sum / n) : null;
}
