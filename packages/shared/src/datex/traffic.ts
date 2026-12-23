import { at, list, num, payload, text, utc, type Node } from "./xml";

/**
 * One reading of one counter (one lane) from b2b.hac.trafficData.
 * Flow and long-vehicle share are rolling one-hour values; speed covers the last minute.
 */
export type CounterReading = {
  siteId: string;
  measuredAtUtc: string;
  vehicleFlowPerHour: number | null;
  flowPeriodSeconds: number | null;
  heavyVehicleShare: number | null;
  averageSpeedKmh: number | null;
};

/** Values that cannot be real, seen in the feed (phase 0 findings). */
export const LIMITS = {
  minSpeedKmh: 2, // 0 = no vehicle in the last minute; exactly 1 = the counter does not measure speed (sent all day at 500+ veh/h)
  maxSpeedKmh: 200, // 255 is an error code; anything above 200 is treated as invalid
  maxLaneFlowPerHour: 2600, // a lane carries about 2 400 at most; faulty ones reported 3 000 at night and 16 000–18 000
} as const;

/** A counter with a wrong clock would otherwise be the "newest" and make all the others look stale. */
const MAX_AHEAD_MS = 5 * 60_000;

export type TrafficSnapshot = { publishedAtUtc: string | null; readings: CounterReading[] };

export function parseTrafficData(xml: string): TrafficSnapshot {
  const pub = payload(xml, "MeasuredDataPublication");
  const publishedAtUtc = utc(pub.publicationTime);
  const latest = publishedAtUtc ? Date.parse(publishedAtUtc) + MAX_AHEAD_MS : Infinity;
  const readings: CounterReading[] = [];
  const seen = new Set<string>();

  for (const sm of list<Node>(pub.siteMeasurements)) {
    const siteId = text(at(sm, "measurementSiteReference", "@id"));
    const measuredAtUtc = utc(sm.measurementTimeDefault);
    if (!siteId || !measuredAtUtc || Date.parse(measuredAtUtc) > latest) continue;
    const key = `${siteId}|${measuredAtUtc}`;
    if (seen.has(key)) continue; // the feed repeats some sites within one file
    seen.add(key);

    const r: CounterReading = {
      siteId,
      measuredAtUtc,
      vehicleFlowPerHour: null,
      flowPeriodSeconds: null,
      heavyVehicleShare: null,
      averageSpeedKmh: null,
    };

    for (const mv of list<Node>(sm.measuredValue)) {
      const data = at(list(mv.measuredValue)[0], "basicData") as Node | undefined;
      if (!data) continue;
      // Per-vehicle-type values (rare) are skipped; we only use totals.
      if (data.forVehiclesWithCharacteristicsOf !== undefined) continue;
      switch (data["@type"]) {
        case "TrafficFlow": {
          const flow = num(at(data, "vehicleFlow", "vehicleFlowRate"));
          r.vehicleFlowPerHour = flow !== null && flow >= 0 && flow <= LIMITS.maxLaneFlowPerHour ? flow : null;
          r.flowPeriodSeconds = num(data.measurementOrCalculationPeriod);
          const pct = num(at(data, "percentageLongVehicles", "percentage"));
          r.heavyVehicleShare = pct !== null && pct >= 0 && pct <= 100 && r.vehicleFlowPerHour ? Math.round(pct * 100) / 10000 : null;
          break;
        }
        case "TrafficSpeed": {
          const speed = num(at(data, "averageVehicleSpeed", "speed"));
          r.averageSpeedKmh = speed !== null && speed >= LIMITS.minSpeedKmh && speed <= LIMITS.maxSpeedKmh ? speed : null;
          break;
        }
      }
    }
    readings.push(r);
  }

  return { publishedAtUtc, readings };
}
