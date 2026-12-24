import { combineLanes, combineSections, parseCounterBlocks, parseTrafficData, type CounterReading } from "@puls/shared";
import type { Segment } from "./data";
import { getText } from "./data";

export type LiveValue = { vph: number | null; speed: number | null; atUtc: string };
export type Live = { atUtc: string; segments: Map<string, LiveValue> };

/** Readings older than this (vs. the newest in the file) count as missing. */
const MAX_AGE_MS = 15 * 60_000;

/**
 * Live state from the latest counter XML (only published when HAC allows it). Mirrors the hourly rules:
 * lanes of a cross-section are summed (all must report), speed is weighted by flow, a segment takes
 * the median of its complete cross-sections (combineSections).
 */
export async function loadLive(segments: Segment[]): Promise<Live | null> {
  const [xml, a2] = await Promise.all([getText("live/traffic.xml"), getText("live/a2Traffic.xml")]);
  if (!xml) return null;
  let readings: CounterReading[];
  try {
    readings = parseTrafficData(xml).readings;
  } catch {
    return null;
  }
  const newest = readings.reduce((m, r) => (r.measuredAtUtc > m ? r.measuredAtUtc : m), "");
  if (!newest) return null;
  const fresh = (iso: string) => Date.parse(newest) - Date.parse(iso) <= MAX_AGE_MS;
  // The A2 counts single minutes: good for speed, too jumpy for vehicles per hour (the last full hour stays).
  let minute: CounterReading[] = [];
  try {
    minute = a2 ? parseCounterBlocks(a2, "AZM:") : [];
  } catch {
    // The hourly values stay.
  }
  const byId = new Map([...readings, ...minute].map((r) => [r.siteId, r]));
  const out = new Map<string, LiveValue>();
  for (const f of segments) {
    const sections: Parameters<typeof combineSections>[0][number][] = [];
    for (const lanes of f.properties.sections) {
      const rs = lanes.map((id) => byId.get(id));
      if (!rs.every((r) => r && fresh(r.measuredAtUtc) && r.vehicleFlowPerHour !== null)) continue;
      sections.push(
        combineLanes(rs.map((r) => ({ sensorId: r!.siteId, sectionId: "", vehiclesPerHour: r!.vehicleFlowPerHour, averageSpeedKmh: r!.averageSpeedKmh, heavyVehicleShare: null, sampleCount: 1 }))),
      );
    }
    if (sections.length) {
      const { vehiclesPerHour: v, averageSpeedKmh: s } = combineSections(sections);
      out.set(f.id, { vph: v === null || f.properties.road === "A2" ? null : Math.round(v), speed: s === null ? null : Math.round(s), atUtc: newest });
    }
  }
  return { atUtc: newest, segments: out };
}
