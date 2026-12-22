import { combineSections, parseTrafficData } from "@puls/shared";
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
  const xml = await getText("live/traffic.xml");
  if (!xml) return null;
  let parsed;
  try {
    parsed = parseTrafficData(xml);
  } catch {
    return null;
  }
  const byId = new Map(parsed.readings.map((r) => [r.siteId, r]));
  const newest = parsed.readings.reduce((m, r) => (r.measuredAtUtc > m ? r.measuredAtUtc : m), "");
  if (!newest) return null;
  const fresh = (iso: string) => Date.parse(newest) - Date.parse(iso) <= MAX_AGE_MS;
  const out = new Map<string, LiveValue>();
  for (const f of segments) {
    const sections: Parameters<typeof combineSections>[0][number][] = [];
    for (const lanes of f.properties.sections) {
      let sum = 0;
      let w = 0;
      let ws = 0;
      let ok = true;
      for (const id of lanes) {
        const r = byId.get(id);
        if (!r || !fresh(r.measuredAtUtc) || r.vehicleFlowPerHour === null) {
          ok = false;
          break;
        }
        sum += r.vehicleFlowPerHour;
        if (r.averageSpeedKmh !== null && r.vehicleFlowPerHour > 0) {
          ws += r.averageSpeedKmh * r.vehicleFlowPerHour;
          w += r.vehicleFlowPerHour;
        }
      }
      if (!ok) continue;
      sections.push({ vehiclesPerHour: sum, averageSpeedKmh: w > 0 ? ws / w : null, heavyVehicleShare: null, lanes: lanes.length });
    }
    if (sections.length) {
      const { vehiclesPerHour: v, averageSpeedKmh: s } = combineSections(sections);
      out.set(f.id, { vph: v === null ? null : Math.round(v), speed: s === null ? null : Math.round(s), atUtc: newest });
    }
  }
  return { atUtc: newest, segments: out };
}
