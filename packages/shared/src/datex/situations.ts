import { at, direction, latLon, list, multilingual, payload, text, utc, type Direction, type LatLon, type Node } from "./xml";

export type EventType = "accident" | "roadworks" | "closure" | "weather" | "other";

/** One situation record as it appears in one snapshot of b2b.hac.situationData. */
export type SituationRecord = {
  id: string;
  version: string | null;
  recordType: string;
  type: EventType;
  severity: string | null;
  /** active | suspended (ended) | definedByValidityTimeSpec */
  validityStatus: string | null;
  startedAtUtc: string | null;
  endedAtUtc: string | null;
  updatedAtUtc: string | null;
  description: { hr: string | null; en: string | null };
  road: string | null;
  direction: Direction | null;
  position: LatLon | null;
  operationalLanes: number | null;
};

const CLOSURE_MANAGEMENT = new Set(["roadClosed", "carriagewayClosures", "laneClosures", "closedPermanentlyForTheWinter"]);

export function classify(recordType: string, rec: Node): EventType {
  switch (recordType) {
    case "Accident":
      return "accident";
    case "MaintenanceWorks":
    case "ConstructionWorks":
      return "roadworks";
    case "WeatherRelatedRoadConditions":
    case "PoorEnvironmentConditions":
      return "weather";
    case "RoadOrCarriagewayOrLaneManagement": {
      const kind = text(rec.roadOrCarriagewayOrLaneManagementType);
      return kind && CLOSURE_MANAGEMENT.has(kind) ? "closure" : "other";
    }
    default:
      return "other";
  }
}

export type SituationSnapshot = { publishedAtUtc: string | null; records: SituationRecord[] };

export function parseSituationData(xml: string): SituationSnapshot {
  const pub = payload(xml, "SituationPublication");
  const records: SituationRecord[] = [];
  for (const sit of list<Node>(pub.situation)) {
    for (const rec of list<Node>(sit.situationRecord)) {
      const id = text(rec["@id"]);
      if (!id) continue;
      const recordType = text(rec["@type"]) ?? "Unknown";
      const spec = at(rec, "validity", "validityTimeSpecification");
      const loc = rec.groupOfLocations as Node | undefined;
      const linear = (at(loc, "linearWithinLinearElement") ?? at(loc, "pointAlongLinearElement")) as Node | undefined;
      const comment = multilingual(at(rec, "generalPublicComment", "comment"));
      const lanes = text(at(rec, "impact", "numberOfOperationalLanes"));
      records.push({
        id,
        version: text(rec["@version"]),
        recordType,
        type: classify(recordType, rec),
        severity: text(sit.overallSeverity),
        validityStatus: text(at(rec, "validity", "validityStatus")),
        startedAtUtc: utc(at(spec, "overallStartTime")),
        endedAtUtc: utc(at(spec, "overallEndTime")),
        updatedAtUtc: utc(rec.situationRecordVersionTime),
        description: { hr: comment.hr ?? null, en: comment.en ?? null },
        road: text(at(linear, "linearElement", "roadNumber")) ?? text(at(linear, "linearElement", "linearElementIdentifier")),
        direction: direction(at(linear, "directionRelativeOnLinearSection") ?? at(linear, "directionRelativeAtPoint")),
        position: latLon(at(loc, "locationForDisplay")),
        operationalLanes: lanes === null ? null : Number(lanes),
      });
    }
  }
  return { publishedAtUtc: utc(pub.publicationTime), records };
}
