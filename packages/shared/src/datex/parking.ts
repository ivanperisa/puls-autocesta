import { at, lang, list, num, text, payload, utc, type Node } from "./xml";

/** A rest area or parking site from b2b.hac.parkingData (static table). */
export type ParkingSite = {
  id: string;
  name: string | null;
  /** predefinedLocation id with the site's position. */
  locationId: string | null;
  spaces: number | null;
  freeOfCharge: boolean | null;
  /** Available equipment and services, e.g. "toilet", "petrolStation", "cafe". */
  facilities: string[];
  /** When HAC last edited the record; most are from 2023. */
  updatedAtUtc: string | null;
};

export function parseParkingSites(xml: string): ParkingSite[] {
  const pub = payload(xml, "GenericPublication");
  const table = at(pub, "genericPublicationExtension", "parkingTablePublication", "parkingTable") ?? findTable(pub);
  const out: ParkingSite[] = [];
  for (const r of list<Node>(at(table, "parkingRecord"))) {
    const id = text(r["@id"]);
    if (!id) continue;
    const facilities = new Set<string>();
    for (const outer of list<Node>(r.parkingEquipmentOrServiceFacility)) {
      for (const f of list<Node>(outer.parkingEquipmentOrServiceFacility ?? outer)) {
        if (text(f.availability) !== "available") continue;
        const kind = text(f.equipmentType) ?? text(f.serviceFacilityType);
        if (kind) facilities.add(kind);
      }
    }
    const free = text(at(r, "tariffsAndPayment", "freeOfCharge"));
    out.push({
      id,
      name: lang(r.parkingName, "hr"),
      locationId: text(at(r, "parkingLocation", "predefinedLocationReference", "@id")),
      spaces: num(r.parkingNumberOfSpaces),
      freeOfCharge: free === null ? null : free === "true",
      facilities: [...facilities].sort(),
      updatedAtUtc: utc(r.parkingRecordVersionTime),
    });
  }
  return out;
}

/** The parking table sits at different depths depending on the publication wrapper. */
function findTable(node: unknown): unknown {
  if (!node || typeof node !== "object") return null;
  const n = node as Node;
  if ("parkingRecord" in n) return n;
  for (const v of Object.values(n)) {
    const found = findTable(v);
    if (found) return found;
  }
  return null;
}
