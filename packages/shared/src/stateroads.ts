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
