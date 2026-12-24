import type { CameraPlace, CamerasFile } from "@puls/shared";
import { distanceM, measure, pointToLineM, project, substring } from "./geometry";
import type { SegmentFeature } from "./network";

/** Cameras farther from the motorway show something else (city streets, border crossings). */
const MAX_OFFSET_M = 250;
/** The Auto Club shows the same roads as the operators: only its cameras where they have none. */
const SAME_PLACE_M = 1500;
const STALE_MS = 3_600_000;
const PARALLEL = 8;

/** Time of the picture; null when the server does not say. */
export type PictureTime = (url: string) => Promise<string | null>;

export const pictureTime: PictureTime = async (url) => {
  const r = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const t = Date.parse(r.headers.get("last-modified") ?? "");
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};

/** data/network/camera-views.json: cameras whose view was checked by eye, by id. */
export type CameraViews = { along: string[]; against: string[] };

/** Working cameras along the motorways. Some pictures stopped months or years ago; those are left out. */
export async function selectCameras(o: { operators: readonly CameraPlace[]; hak: readonly CameraPlace[]; features: readonly SegmentFeature[]; now: Date; time?: PictureTime; views?: CameraViews }): Promise<CamerasFile> {
  const time = o.time ?? pictureTime;
  const place = (c: CameraPlace) => {
    let best: { id: string; m: number } | null = null;
    for (const f of o.features) {
      // Both carriageways are near: take the one the camera belongs to.
      if (c.way && f.properties.road === c.road && (f.properties.direction === "increasing") !== c.way.increasing) continue;
      const [x, y] = f.geometry.coordinates[0]!;
      if (Math.abs(x - c.position.lon) > 0.6 || Math.abs(y - c.position.lat) > 0.5) continue;
      const m = pointToLineM(c.position, f.geometry.coordinates);
      if (m <= MAX_OFFSET_M && (!best || m < best.m)) best = { id: f.id, m };
    }
    return best?.id ?? null;
  };
  const placed = o.operators.flatMap((c) => {
    const segmentId = place(c);
    return segmentId ? [{ c, segmentId }] : [];
  });
  const fresh: typeof placed = [];
  let unreachable = 0;
  for (let i = 0; i < placed.length; i += PARALLEL) {
    const ok = await Promise.all(
      placed.slice(i, i + PARALLEL).map(async ({ c }) => {
        try {
          const at = await time(c.url);
          return at === null || o.now.getTime() - Date.parse(at) <= STALE_MS;
        } catch {
          unreachable++;
          return false;
        }
      }),
    );
    fresh.push(...placed.slice(i, i + PARALLEL).filter((_, k) => ok[k]));
  }
  // A blocked or broken server must not empty the map.
  const kept = placed.length > 0 && unreachable > placed.length / 2 ? placed : fresh;
  const once = kept.filter(({ c }, i) => !c.way || kept.findIndex((k) => k.c.way?.spot === c.way!.spot) === i);
  const extra = o.hak.flatMap((c) => {
    if (kept.some((k) => distanceM(k.c.position, c.position) < SAME_PLACE_M)) return [];
    const segmentId = place(c);
    return segmentId ? [{ c, segmentId }] : [];
  });
  const byId = new Map(o.features.map((f) => [f.id, f]));
  const direction = (c: CameraPlace, segmentId: string) => {
    const f = byId.get(segmentId)!;
    if (!c.way || f.properties.road !== c.road) return {};
    const view = o.views?.along.includes(c.id) ? 0 : o.views?.against.includes(c.id) ? 180 : null;
    return { towards: c.way.to, ...(view === null ? {} : { looks: { to: view ? c.way.from : c.way.to, bearing: (bearingAlong(c.position, f.geometry.coordinates) + view) % 360 } }) };
  };
  return {
    version: 2,
    checkedAtUtc: o.now.toISOString(),
    cameras: [...once, ...extra].map(({ c, segmentId }) => ({ id: c.id, url: c.url, title: c.title ?? "", segmentId, lon: round5(c.position.lon), lat: round5(c.position.lat), ...direction(c, segmentId) })),
  };
}
/** Compass direction of the road over the next 150 m. */
function bearingAlong(p: CameraPlace["position"], coords: SegmentFeature["geometry"]["coordinates"]): number {
  const cum = measure(coords);
  const at = Math.min(project(p, coords, cum).along, cum.at(-1)! - 150);
  const part = substring(coords, cum, at, at + 150);
  const [ax, ay] = part[0]!;
  const [bx, by] = part.at(-1)!;
  return Math.round((Math.atan2((bx - ax) * Math.cos((ay * Math.PI) / 180), by - ay) * 180) / Math.PI + 360) % 360;
}
const round5 = (v: number) => Math.round(v * 1e5) / 1e5;
