import type { LatLon, MeasurementSite, PredefinedLocation } from "@puls/shared";

/**
 * A map segment: one HAC travel-time section, junction to junction, in one direction.
 * Chainage (`fromM`/`toM`) is HAC's own: metres from the start of the road.
 */
export type SegmentDef = {
  id: string;
  /** predefinedLocation id; also the travel-time location id. */
  hacLocationId: string;
  road: string;
  fromJunction: string;
  toJunction: string;
  direction: "increasing" | "decreasing";
  fromM: number;
  toM: number;
  lengthKm: number;
  fromPosition: LatLon;
  toPosition: LatLon;
  /**
   * True when shorter sections of the same road and direction already cover this one
   * (e.g. Zagreb Istok→Rugvica = Zagreb Istok→Otok Svibovski + Otok Svibovski→Rugvica).
   * Kept for travel times, not drawn on the map and not given counters.
   */
  composite: boolean;
};

export type SensorOverrides = {
  /** counter site id → segment id, or null to leave the counter out. */
  sensors?: Record<string, string | null>;
};

export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Sections become segments. Direction follows the chainage, since HAC's aligned/opposite flag is not reliable (A4). */
export function buildSegments(locations: PredefinedLocation[]): { segments: SegmentDef[]; skipped: string[] } {
  const segments: SegmentDef[] = [];
  const skipped: string[] = [];
  const used = new Set<string>();
  const sorted = [...locations].sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  for (const l of sorted) {
    if (!l.from && !l.to) continue; // point location (parking etc.)
    const fp = l.from?.position;
    const tp = l.to?.position;
    if (!l.road || !l.from?.name || !l.to?.name || !fp || !tp || l.fromM === null || l.toM === null || l.fromM === l.toM) {
      skipped.push(l.id);
      continue;
    }
    let id = `${l.road}-${slug(l.from.name)}-${slug(l.to.name)}`.toLowerCase();
    if (used.has(id)) id = `${id}-${l.id}`;
    used.add(id);
    segments.push({
      id,
      hacLocationId: l.id,
      road: l.road,
      fromJunction: l.from.name,
      toJunction: l.to.name,
      direction: l.toM > l.fromM ? "increasing" : "decreasing",
      fromM: l.fromM,
      toM: l.toM,
      lengthKm: Math.round(Math.abs(l.toM - l.fromM)) / 1000,
      fromPosition: fp,
      toPosition: tp,
      composite: false,
    });
  }
  markComposites(segments);
  return { segments, skipped };
}

const range = (s: SegmentDef): [number, number] => [Math.min(s.fromM, s.toM), Math.max(s.fromM, s.toM)];

/** Share of a section that shorter sections must cover for it to count as composite. */
export const COMPOSITE_COVERAGE = 0.9;

function markComposites(segments: SegmentDef[]): void {
  for (const s of segments) {
    const [lo, hi] = range(s);
    const inner = segments
      .filter((o) => o !== s && o.road === s.road && o.direction === s.direction)
      .map(range)
      .filter(([a, b]) => b - a < hi - lo && a >= lo - 50 && b <= hi + 50)
      .sort((x, y) => x[0] - y[0]);
    let covered = 0;
    let end = lo;
    for (const [a, b] of inner) {
      const from = Math.max(a, end);
      const to = Math.min(b, hi);
      if (to > from) covered += to - from;
      end = Math.max(end, to);
    }
    s.composite = covered >= COMPOSITE_COVERAGE * (hi - lo);
  }
}

/** Counter direction: "aligned" = increasing chainage. */
function counterDirection(site: MeasurementSite): SegmentDef["direction"] | null {
  if (site.direction === "aligned") return "increasing";
  if (site.direction === "opposite") return "decreasing";
  return null;
}

/** Metres a counter may sit outside a segment's chainage and still belong to it (junction areas). */
export const MATCH_TOLERANCE_M = 1000;

export type SensorMatch = { segmentId: string; how: "chainage" | "nearest" | "override" };

/**
 * Assign counter sites to segments: same road and direction, chainage inside the section.
 * If none contains it, the nearest section within MATCH_TOLERANCE_M. Overrides win.
 */
export function matchSensors(
  sites: MeasurementSite[],
  segments: SegmentDef[],
  overrides: SensorOverrides = {},
): { matches: Map<string, SensorMatch>; unmatched: MeasurementSite[] } {
  const byKey = new Map<string, SegmentDef[]>();
  for (const s of segments) {
    const k = `${s.road}|${s.direction}`;
    (byKey.get(k) ?? byKey.set(k, []).get(k)!).push(s);
  }
  const known = new Set(segments.map((s) => s.id));
  const matches = new Map<string, SensorMatch>();
  const unmatched: MeasurementSite[] = [];

  for (const site of sites) {
    if (site.kind !== "counter") continue;
    const ov = overrides.sensors?.[site.id];
    if (ov !== undefined) {
      if (ov !== null && known.has(ov)) matches.set(site.id, { segmentId: ov, how: "override" });
      continue;
    }
    const dir = counterDirection(site);
    const km = site.distanceAlongM;
    const candidates = site.road && dir ? byKey.get(`${site.road}|${dir}`) : undefined;
    if (!candidates || km === null) {
      unmatched.push(site);
      continue;
    }
    let best: SegmentDef | null = null;
    let bestGap = Infinity;
    let bestLen = Infinity;
    for (const seg of candidates) {
      if (seg.composite) continue;
      const [lo, hi] = range(seg);
      const gap = km < lo ? lo - km : km > hi ? km - hi : 0;
      const len = hi - lo;
      // Prefer containment, then the shorter section (overlapping alternatives near junctions).
      if (gap < bestGap || (gap === bestGap && len < bestLen)) {
        best = seg;
        bestGap = gap;
        bestLen = len;
      }
    }
    if (best && bestGap <= MATCH_TOLERANCE_M) {
      matches.set(site.id, { segmentId: best.id, how: bestGap === 0 ? "chainage" : "nearest" });
    } else {
      unmatched.push(site);
    }
  }
  return { matches, unmatched };
}
