import { at, direction, lang, latLon, list, num, payload, text, utc, type Direction, type LatLon, type Node } from "./xml";

/** One reading from b2b.hac.travelTimeData. Durations in seconds. */
export type TravelTimeReading = {
  locationId: string;
  measuredAtUtc: string;
  travelTimeS: number | null;
  freeFlowS: number | null;
  normallyExpectedS: number | null;
  freeFlowSpeedKmh: number | null;
  trend: string | null;
};

export function parseTravelTimeData(xml: string): { publishedAtUtc: string | null; readings: TravelTimeReading[] } {
  const pub = payload(xml, "ElaboratedDataPublication");
  const readings: TravelTimeReading[] = [];
  for (const ed of list<Node>(pub.elaboratedData)) {
    const data = ed.basicData as Node | undefined;
    if (!data || data["@type"] !== "TravelTimeData") continue;
    const locationId = text(at(data, "pertinentLocation", "predefinedLocationReference", "@id"));
    const measuredAtUtc = utc(data.measurementOrCalculationTime);
    if (!locationId || !measuredAtUtc) continue;
    const dur = (k: string) => {
      const v = num(at(data, k, "duration"));
      return v !== null && v > 0 ? v : null;
    };
    readings.push({
      locationId,
      measuredAtUtc,
      travelTimeS: dur("travelTime"),
      freeFlowS: dur("freeFlowTravelTime"),
      normallyExpectedS: dur("normallyExpectedTravelTime"),
      freeFlowSpeedKmh: num(at(data, "freeFlowSpeed", "speed")),
      trend: text(data.travelTimeTrendType),
    });
  }
  return { publishedAtUtc: utc(pub.publicationTime), readings };
}

/** A predefined location from b2b.hac.predefinedLocationData: a junction-to-junction section or a point. */
export type PredefinedLocation = {
  id: string;
  name: string | null;
  road: string | null;
  direction: Direction | null;
  /** Junction names, for linear sections. */
  from: { name: string | null; position: LatLon | null } | null;
  to: { name: string | null; position: LatLon | null } | null;
  lengthM: number | null;
  /** HAC chainage (metres from the road's start) at the section's start and end, as sent. */
  fromM: number | null;
  toM: number | null;
  position: LatLon | null;
};

export function parsePredefinedLocations(xml: string): PredefinedLocation[] {
  const pub = payload(xml, "PredefinedLocationsPublication");
  const out: PredefinedLocation[] = [];
  for (const c of list<Node>(pub.predefinedLocationContainer)) {
    const id = text(c["@id"]);
    if (!id) continue;
    const loc = c.location as Node | undefined;
    const lin = at(loc, "linearWithinLinearElement") as Node | undefined;
    const pt = at(loc, "pointAlongLinearElement") as Node | undefined;
    const end = (k: string) => {
      const p = at(lin, "linearElement", k);
      return p ? { name: text(at(p, "referentIdentifier")), position: latLon(at(p, "pointCoordinates")) } : null;
    };
    const fromM = num(at(lin, "fromPoint", "distanceAlong"));
    const toM = num(at(lin, "toPoint", "distanceAlong"));
    out.push({
      id,
      name: lang(c.predefinedLocationName, "hr"),
      road: text(at(lin ?? pt, "linearElement", "roadNumber")),
      direction: direction(at(lin, "directionRelativeOnLinearSection") ?? at(pt, "directionRelativeAtPoint")),
      from: lin ? end("startPointOfLinearElement") : null,
      to: lin ? end("endPointOfLinearElement") : null,
      lengthM: fromM !== null && toM !== null ? Math.abs(toM - fromM) : null,
      fromM,
      toM,
      position: latLon(at(loc, "locationForDisplay")),
    });
  }
  return out;
}
