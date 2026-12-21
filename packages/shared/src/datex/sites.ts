import { at, direction, lang, latLon, list, num, payload, text, type Direction, type LatLon, type Node } from "./xml";

/** A counter (one lane) or a weather station from b2b.hac.measurementSiteTableData. */
export type MeasurementSite = {
  id: string;
  kind: "counter" | "weather" | "other";
  name: string | null;
  road: string | null;
  /** Metres from the start of the road. */
  distanceAlongM: number | null;
  direction: Direction | null;
  position: LatLon | null;
  /**
   * Lanes of one measuring cross-section share road, distance and direction.
   * Sites without those fall back to their own id.
   */
  sectionId: string;
};

export function sectionIdOf(site: Pick<MeasurementSite, "id" | "road" | "distanceAlongM" | "direction">): string {
  if (site.road && site.distanceAlongM !== null && site.direction) {
    return `${site.road}:${Math.round(site.distanceAlongM)}:${site.direction}`;
  }
  return site.id;
}

export function parseMeasurementSites(xml: string): MeasurementSite[] {
  const pub = payload(xml, "MeasurementSiteTablePublication");
  const out: MeasurementSite[] = [];
  for (const table of list<Node>(pub.measurementSiteTable)) {
    for (const rec of list<Node>(table.measurementSiteRecord)) {
      const id = text(rec["@id"]);
      if (!id) continue;
      const loc = rec.measurementSiteLocation as Node | undefined;
      const along = at(loc, "pointAlongLinearElement") as Node | undefined;
      const site = {
        id,
        kind: id.startsWith("COUNTER:") ? "counter" : id.startsWith("WEATHER:") ? "weather" : "other",
        name: lang(rec.measurementSiteName, "hr"),
        road: text(at(along, "linearElement", "linearElementIdentifier")),
        distanceAlongM: num(at(along, "distanceAlongLinearElement", "distanceAlong")),
        direction: direction(at(along, "directionRelativeAtPoint")),
        position: latLon(at(loc, "pointByCoordinates", "pointCoordinates")) ?? latLon(at(loc, "locationForDisplay")),
      } satisfies Omit<MeasurementSite, "sectionId">;
      out.push({ ...site, sectionId: sectionIdOf(site) });
    }
  }
  return out;
}
