import { parseA2Signs, parseA2Weather, parseSigns, parseWeatherData, SIGN_KINDS, type MeteoStation, type SignKind, type SignsFile, type WeatherReading } from "@puls/shared";
import { getData, getText, type Segment } from "./data";

const MAX_AGE_MS = 45 * 60_000;

export type SignSpot = { segmentId: string; lon: number | null; lat: number | null; limitKmh: number | null; kinds: SignKind[]; message: string | null; setAtUtc: string | null };
export type SegmentSigns = { limits: number[]; kinds: SignKind[]; messages: string[] };
export type Signs = { atUtc: string; spots: SignSpot[]; bySegment: Map<string, SegmentSigns> };

/** What the signs above the road show now, one entry per gantry. Null when the feed is missing or stale. */
export async function loadSigns(): Promise<Signs | null> {
  const [file, xml, a2] = await Promise.all([getData<SignsFile>("signs.json"), getText("live/signs.xml"), getText("live/a2Signs.xml")]);
  if (!file || !xml) return null;
  const { publishedAtUtc, signs } = parseSigns(xml);
  if (!publishedAtUtc || Date.now() - Date.parse(publishedAtUtc) > MAX_AGE_MS) return null;
  let other: typeof signs = [];
  try {
    const f = a2 ? parseA2Signs(a2) : null;
    if (f?.publishedAtUtc && Date.now() - Date.parse(f.publishedAtUtc) <= MAX_AGE_MS) other = f.signs;
  } catch {
    // HAC's signs do not depend on the A2.
  }
  const state = new Map([...signs, ...other].map((s) => [s.id.replace(/^VMS:/, ""), s]));
  const spots: SignSpot[] = [];
  const bySegment = new Map<string, SegmentSigns>();
  for (const [segmentId, lon, lat, ids] of file.sites) {
    const on = ids.flatMap((id) => state.get(id) ?? []);
    if (on.length === 0) continue;
    const limits = on.flatMap((s) => s.limitKmh ?? []);
    const kinds = SIGN_KINDS.filter((k) => on.some((s) => s.kinds.includes(k)));
    const message = on.find((s) => s.message)?.message ?? null;
    const setAtUtc = on.map((s) => s.setAtUtc ?? "").sort().at(-1) || null;
    spots.push({ segmentId, lon, lat, limitKmh: limits.length ? Math.min(...limits) : null, kinds, message, setAtUtc });
    const seg = bySegment.get(segmentId) ?? bySegment.set(segmentId, { limits: [], kinds: [], messages: [] }).get(segmentId)!;
    seg.limits = [...new Set([...seg.limits, ...limits])].sort((a, b) => a - b);
    seg.kinds = SIGN_KINDS.filter((k) => seg.kinds.includes(k) || kinds.includes(k));
    if (message && !seg.messages.includes(message)) seg.messages.push(message);
  }
  return { atUtc: publishedAtUtc, spots, bySegment };
}

export type Weather = Omit<WeatherReading, "stationId"> & Pick<MeteoStation, "id" | "name" | "position" | "nearestSegmentId">;

/** Latest reading of every station that is still reporting. */
export async function loadWeather(stations: MeteoStation[]): Promise<Weather[]> {
  const [xml, a2] = await Promise.all([getText("live/meteo.xml"), getText("live/a2Meteo.xml")]);
  const readings = [...(xml ? parseWeatherData(xml).readings : []), ...(a2 ? parseA2Weather(a2) : [])];
  const place = new Map(stations.map((s) => [s.id, s]));
  const latest = new Map<string, Weather>();
  for (const { stationId, ...r } of readings) {
    const s = place.get(stationId);
    if (!s || Date.now() - Date.parse(r.measuredAtUtc) > MAX_AGE_MS) continue;
    const old = latest.get(s.id);
    if (!old || r.measuredAtUtc > old.measuredAtUtc) latest.set(s.id, { ...r, id: s.id, name: s.name, position: s.position, nearestSegmentId: s.nearestSegmentId });
  }
  return [...latest.values()];
}

const filled = (w: Weather) => [w.airTemperatureC, w.roadSurfaceTemperatureC, w.windGustKmh, w.visibilityM, w.roadCondition, w.precipitation].filter((v) => v !== null).length;

export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const x = (a.lon - b.lon) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot(x, a.lat - b.lat) * 111.2;
}

/** A station usually serves both directions: take one on this stretch, else the nearest within 15 km. */
export function weatherFor(all: Weather[], segment: Segment, other: Segment | null): { station: Weather; km: number; gust: number } | null {
  const line = segment.geometry.coordinates;
  const mid = line[Math.floor(line.length / 2)]!;
  const here = { lon: mid[0], lat: mid[1] };
  const on = all.filter((w) => w.nearestSegmentId === segment.id || (other && w.nearestSegmentId === other.id));
  const pool = on.length ? on.sort((a, b) => filled(b) - filled(a)) : all.filter((w) => distanceKm(w.position, here) <= 15 && filled(w) >= 3).sort((a, b) => distanceKm(a.position, here) - distanceKm(b.position, here));
  const station = pool[0];
  if (!station) return null;
  return { station, km: on.length ? 0 : distanceKm(station.position, here), gust: Math.max(0, ...(on.length ? on : [station]).map((w) => w.windGustKmh ?? 0)) };
}

/** Wet and close to freezing: our own hint, HAC does not send one. */
export const icy = (w: Pick<Weather, "roadCondition" | "roadSurfaceTemperatureC">) => w.roadCondition === "wet" && w.roadSurfaceTemperatureC !== null && w.roadSurfaceTemperatureC <= 1;
