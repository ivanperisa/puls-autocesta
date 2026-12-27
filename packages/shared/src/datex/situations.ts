import { at, direction, latLon, list, multilingual, parseXml, payload, text, utc, type Direction, type LatLon, type Node } from "./xml";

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
      const comment = multilingual(at(list(rec.generalPublicComment)[0], "comment"));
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

/**
 * Events and roadworks from the Croatian Auto Club (b2b.hak.events.datex, b2b.hak.roadworks.datex).
 * The end time is always "one day after the last edit", so it only counts once it has passed.
 */
export function parseHakSituations(xml: string): SituationSnapshot {
  const snap = parseSituationData(xml);
  const own = new Map<string, string>();
  for (const sit of list<Node>(payload(xml, "SituationPublication").situation)) {
    for (const rec of list<Node>(sit.situationRecord)) {
      const other = list<Node>(rec.generalPublicComment).find((c) => text(c.commentType) === "other");
      const hr = other && multilingual(other.comment).hr;
      if (hr) own.set(text(rec["@id"]) ?? "", hr);
    }
  }
  const now = snap.publishedAtUtc ?? "";
  return {
    publishedAtUtc: snap.publishedAtUtc,
    records: snap.records.map((r) => ({
      ...r,
      id: `HAK:${r.id}`,
      road: r.road?.split(";")[0] ?? null,
      endedAtUtc: r.endedAtUtc && r.endedAtUtc <= now ? r.endedAtUtc : null,
      description: { hr: own.get(r.id) ?? r.description.hr, en: r.description.en },
    })),
  };
}

/** A notice about a road other than a motorway, as the driver would read it. */
export type RoadReport = {
  id: string;
  type: EventType;
  /** "D8", "ŽC5119"; null when the source does not say. */
  road: string | null;
  position: LatLon;
  line: [lon: number, lat: number][] | null;
  /** What is going on in a few words, in both languages. */
  title: { hr: string | null; en: string | null };
  /** The whole notice, Croatian only. */
  text: string | null;
  startedAtUtc: string | null;
};

const CLOSED = /zatvorena cesta|cesta zatvorena|zatvorena (za|dionica|je)|zatvara se|zatvaranje|zabrana prometa za sva vozila|zatvoreno za sv/i;
const ROADWORKS = new Set(["MaintenanceWorks", "ConstructionWorks"]);

/** Closed only to some, or not the road itself. */
const PARTLY = /teretn|otežan|odmorišt/i;

/** "D60-3;D60-3" → "D60" */
const reportRoad = (v: string | null) => /^(D|ŽC|LC|A)\d+/.exec(v?.replace(/^DC/, "D") ?? "")?.[0] ?? null;

function lonLatLine(posList: string | null): [number, number][] | null {
  const n = (posList ?? "").split(/\s+/).map(Number);
  const line: [number, number][] = [];
  for (let i = 1; i < n.length; i += 2) if (Number.isFinite(n[i - 1]) && Number.isFinite(n[i])) line.push([n[i]!, n[i - 1]!]);
  return line.length > 1 ? line : null;
}

/** Hrvatske ceste (b2b.hc.*.datex3, DATEX II v3, with the stretch as a line) and the Auto Club (b2b.hak.*.datex, v2). */
export function parseRoadReports(xml: string): RoadReport[] {
  const root = parseXml(xml);
  const pub = (root.SituationPublication ?? at(root, "messageContainer", "payload") ?? at(root, "d2LogicalModel", "payloadPublication")) as Node | undefined;
  if (!pub) throw new Error("Not a DATEX II situation publication");
  const out: RoadReport[] = [];
  for (const sit of list<Node>(pub.situation)) {
    for (const rec of list<Node>(sit.situationRecord)) {
      const id = text(rec["@id"]);
      const loc = (rec.locationReference ?? rec.groupOfLocations) as Node | undefined;
      const position = latLon(at(loc, "coordinatesForDisplay")) ?? latLon(at(loc, "locationForDisplay"));
      if (!id || !position) continue;
      const comment = (kind: string) => multilingual(at(list<Node>(rec.generalPublicComment).find((c) => text(c.commentType) === kind), "comment"));
      const title = comment("description");
      const own = comment("other").hr?.replace(/\s+/g, " ").trim() || null;
      const recordType = text(rec["@type"]) ?? "Unknown";
      const said = `${title.hr ?? ""} ${/odmorišt/i.test(own ?? "") ? own : ""}`;
      const closed = !PARTLY.test(said) && (CLOSED.test(title.hr ?? "") || (!ROADWORKS.has(recordType) && CLOSED.test(own ?? "")));
      const linear = at(loc, "linearWithinLinearElement") ?? at(loc, "pointAlongLinearElement");
      const where = multilingual(at(loc, "supplementaryPositionalDescription", "locationDescription")).hr ?? null;
      out.push({
        id,
        type: closed ? "closure" : classify(recordType, rec),
        road: reportRoad(text(at(linear, "linearElement", "linearElementIdentifier"))) ?? reportRoad(where) ?? reportRoad(/(?<!\p{L})(DC?|ŽC|LC)\d+/u.exec(own ?? "")?.[0] ?? null),
        position,
        line: lonLatLine(text(at(loc, "gmlLineString", "posList"))),
        title: { hr: title.hr ?? null, en: title.en ?? null },
        text: own,
        startedAtUtc: utc(at(rec, "validity", "validityTimeSpecification", "overallStartTime")),
      });
    }
  }
  return out;
}
