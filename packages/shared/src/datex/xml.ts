import { XMLParser } from "fast-xml-parser";

/**
 * Thin layer over fast-xml-parser for HAC DATEX II v2 feeds.
 * Namespace prefixes are dropped, so xsi:type becomes "@type".
 * Values stay strings; callers convert with num()/text().
 */

// Elements that can repeat. Listing them makes single occurrences arrays too.
const ARRAYS = new Set([
  "siteMeasurements",
  "measuredValue",
  "situation",
  "situationRecord",
  "value",
  "elaboratedData",
  "predefinedLocationContainer",
  "measurementSiteRecord",
  "measurementSpecificCharacteristics",
  "parkingRecord",
  "vmsUnitRecord",
  "weatherRelatedRoadConditionType",
]);

const parser = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  parseTagValue: false,
  parseAttributeValue: false,
  htmlEntities: true,
  trimValues: true,
  isArray: (name) => ARRAYS.has(name),
});

export type Node = Record<string, unknown>;

export function parseXml(xml: string): Node {
  return parser.parse(xml) as Node;
}

/** The payloadPublication of a d2LogicalModel, with its xsi:type checked. */
export function payload(xml: string, expectedType: string): Node {
  const root = parseXml(xml).d2LogicalModel as Node | undefined;
  const pub = root?.payloadPublication as Node | undefined;
  if (!pub) throw new Error("Not a DATEX II d2LogicalModel");
  if (pub["@type"] !== expectedType) {
    throw new Error(`Expected ${expectedType}, got ${String(pub["@type"])}`);
  }
  return pub;
}

/** Follow a path of keys; returns undefined if any step is missing. */
export function at(node: unknown, ...path: string[]): unknown {
  let cur = node;
  for (const key of path) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Node)[key];
  }
  return cur;
}

export function list<T = Node>(v: unknown): T[] {
  if (v === undefined || v === null || v === "") return [];
  return (Array.isArray(v) ? v : [v]) as T[];
}

export function text(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v === "object") {
    const t = (v as Node)["#text"];
    return t === undefined ? null : String(t);
  }
  const s = String(v);
  return s === "" ? null : s;
}

export function num(v: unknown): number | null {
  const s = text(v);
  if (s === null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** "2026-12-21T11:39:52.355+01:00" → "2026-12-21T10:39:52.355Z" */
export function utc(v: unknown): string | null {
  const s = text(v);
  if (s === null) return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** Multilingual string: <values><value lang="hr">…</value></values>. */
export function multilingual(node: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const v of list<unknown>(at(node, "values", "value"))) {
    const s = text(v);
    if (s === null) continue;
    const lang = typeof v === "object" && v ? String((v as Node)["@lang"] ?? "") : "";
    out[lang || "und"] = s;
  }
  return out;
}

export function lang(node: unknown, preferred: string): string | null {
  const m = multilingual(node);
  return m[preferred] ?? Object.values(m)[0] ?? null;
}

export type LatLon = { lat: number; lon: number };

export function latLon(node: unknown): LatLon | null {
  const lat = num(at(node, "latitude"));
  const lon = num(at(node, "longitude"));
  return lat === null || lon === null ? null : { lat, lon };
}

export type Direction = "aligned" | "opposite";

export function direction(v: unknown): Direction | null {
  const s = text(v);
  return s === "aligned" || s === "opposite" ? s : null;
}
