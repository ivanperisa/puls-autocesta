import type { LatLon, RoadEvent } from "@puls/shared";
import { pointToLineM } from "./geometry";
import type { Network, SegmentFeature } from "./network";

/** An event belongs to a segment when it lies this close to the segment's line. */
export const EVENT_MAX_OFFSET_M = 300;

/**
 * Segments an event is on: the nearest drawn segment per direction on the event's road, within
 * EVENT_MAX_OFFSET_M. With a known direction only that direction; otherwise both.
 */
export function locateEvent(
  e: Pick<RoadEvent, "road" | "direction" | "position">,
  network: Pick<Network, "features">,
): string[] {
  if (!e.position) return [];
  const road = e.road?.replace(/\s+/g, "") ?? null;
  const want = e.direction === "aligned" ? "increasing" : e.direction === "opposite" ? "decreasing" : null;
  const best = new Map<string, { id: string; m: number }>();
  for (const f of network.features) {
    const p = f.properties;
    if (p.composite || (road && p.road !== road) || (want && p.direction !== want)) continue;
    if (!near(e.position, f)) continue;
    const m = pointToLineM(e.position, f.geometry.coordinates);
    if (m > EVENT_MAX_OFFSET_M) continue;
    const cur = best.get(p.direction);
    if (!cur || m < cur.m) best.set(p.direction, { id: f.id, m });
  }
  return [...best.values()].map((b) => b.id).sort();
}

/** Cheap bounding-box test before the exact distance. */
function near(p: LatLon, f: SegmentFeature): boolean {
  const pad = 0.005;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of f.geometry.coordinates) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return p.lon >= minX - pad && p.lon <= maxX + pad && p.lat >= minY - pad && p.lat <= maxY + pad;
}
