import { at, direction, latLon, list, num, payload, text, type Direction, type LatLon, type Node } from "./xml";

/** One variable message sign (VMS) from b2b.hac.vmsTablePublicationData. */
export type SignPlace = {
  id: string;
  road: string | null;
  distanceAlongM: number | null;
  direction: Direction | null;
  position: LatLon | null;
};

export function parseSignTable(xml: string): SignPlace[] {
  const pub = payload(xml, "VmsTablePublication");
  const out: SignPlace[] = [];
  for (const table of list<Node>(pub.vmsUnitTable)) {
    for (const unit of list<Node>(table.vmsUnitRecord)) {
      const id = text(unit.vmsUnitIdentifier);
      if (!id) continue;
      const outer = list<Node>(unit.vmsRecord)[0];
      const loc = at(outer?.vmsRecord ?? outer, "vmsLocation");
      const along = at(loc, "pointAlongLinearElement");
      out.push({
        id,
        road: text(at(along, "linearElement", "linearElementIdentifier")),
        distanceAlongM: num(at(along, "distanceAlongLinearElement", "distanceAlong")),
        direction: direction(at(along, "directionRelativeAtPoint")),
        position: latLon(at(loc, "pointByCoordinates", "pointCoordinates")) ?? latLon(at(loc, "locationForDisplay")),
      });
    }
  }
  return out;
}

export const SIGN_KINDS = ["laneClosed", "queue", "roadworks", "slippery", "fog", "warning", "trucksBanned", "trucksNoOvertaking"] as const;
export type SignKind = (typeof SIGN_KINDS)[number];

export type SignState = {
  id: string;
  /** Last change of the message, not a measurement time. */
  setAtUtc: string | null;
  limitKmh: number | null;
  kinds: SignKind[];
  /** Specific message in Croatian; general advice ("keep your distance", "112") is left out. */
  message: string | null;
};

/** Lane signals stay on "closed" for months around tunnels, in both directions, so only recent ones count. */
const LANE_CLOSED_MAX_AGE_MS = 3 * 86_400_000;

/** Some signs were left on for years (roadworks since 2023). */
const KIND_MAX_AGE_MS = 60 * 86_400_000;

const KIND_OF_PICTOGRAM: [RegExp, SignKind][] = [
  [/^Zatvorena_traka/, "laneClosed"],
  [/^Kolona_vozila/, "queue"],
  [/^Radovi_na_cesti/, "roadworks"],
  [/^Klizava_cesta/, "slippery"],
  [/^Upozorenje/, "warning"],
  [/^Zabrana_za_kamione/, "trucksBanned"],
  [/^Zabrana_preticanja_kamionima/, "trucksNoOvertaking"],
];
const SPECIFIC = /RADOV|NESRE|KOLON|VJETAR|BURA|MOKAR|SKLIZAK|POLEDIC|SNIJEG|OŠTEĆEN|PREUSMJER|ZATVOREN|ZASTOJ/;

const decode = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/**
 * Current state of the signs in b2b.hac.vmsData that show something a driver should know.
 * The file is 4 MB and phones read it every 5 minutes, so it is scanned as text, not parsed into a tree.
 */
export function parseSigns(xml: string): { publishedAtUtc: string | null; signs: SignState[] } {
  const published = /<publicationTime>([^<]+)</.exec(xml)?.[1];
  const nowMs = published ? Date.parse(published) : NaN;
  const signs: SignState[] = [];
  for (const unit of xml.split("<vmsUnit>").slice(1)) {
    if (unit.includes("<vmsWorking>false<")) continue;
    const id = /<vmsUnitReference[^>]*\bid="([^"]+)"/.exec(unit)?.[1];
    if (!id) continue;
    const setMs = Date.parse(/<timeLastSet>([^<]+)</.exec(unit)?.[1] ?? "");
    const pictograms = [...unit.matchAll(/<value\b[^>]*>([^<]+)</g)].map((m) => m[1]!);
    const lines = [...unit.matchAll(/<vmsTextLine>([^<]+)</g)].map((m) => decode(m[1]!));

    const limits = pictograms.flatMap((p) => /^Ogranicenje_brzine_(\d+)/.exec(p)?.[1] ?? []).map(Number).filter((v) => v >= 20 && v <= 130);
    const kinds = new Set<SignKind>();
    for (const p of pictograms) for (const [re, kind] of KIND_OF_PICTOGRAM) if (re.test(p)) kinds.add(kind);
    if (kinds.has("laneClosed") && !(nowMs - setMs <= LANE_CLOSED_MAX_AGE_MS)) kinds.delete("laneClosed");
    if (nowMs - setMs > KIND_MAX_AGE_MS) kinds.clear();
    const full = lines.join(" ").replace(/[~^]/g, " ").replace(/\s+/g, " ").trim();
    if (/\bMAGLA\b/.test(full)) kinds.add("fog");
    // U+FFFD: characters HAC lost before publishing.
    const message = SPECIFIC.test(full) && !full.includes("\ufffd") ? full : null;

    if (limits.length === 0 && kinds.size === 0 && !message) continue;
    signs.push({
      id,
      setAtUtc: Number.isNaN(setMs) ? null : new Date(setMs).toISOString(),
      limitKmh: limits.length ? Math.min(...limits) : null,
      kinds: SIGN_KINDS.filter((k) => kinds.has(k)),
      message,
    });
  }
  return { publishedAtUtc: Number.isNaN(nowMs) ? null : new Date(nowMs).toISOString(), signs };
}

/** Signs on the A2 (b2b.azm.vms.table.datex): only a position, no direction. */
export function parseA2SignTable(xml: string): SignPlace[] {
  const out: SignPlace[] = [];
  for (const unit of xml.split(/<vmsUnitRecord\b/).slice(1)) {
    const id = /<vmsUnitIdentifier>([^<]+)/.exec(unit)?.[1];
    const lat = Number(/<latitude>([^<]+)/.exec(unit)?.[1] ?? NaN);
    const lon = Number(/<longitude>([^<]+)/.exec(unit)?.[1] ?? NaN);
    if (!id || Number.isNaN(lat) || Number.isNaN(lon)) continue;
    const m = Number(/<distanceAlong>([^<]+)/.exec(unit)?.[1] ?? NaN);
    out.push({ id: `AZM:${id}`, road: "A2", distanceAlongM: Number.isNaN(m) ? null : m, direction: null, position: { lat, lon } });
  }
  return out;
}

const A2_KINDS: [RegExp, SignKind][] = [
  [/^Zabrana prometa/, "laneClosed"],
  [/^Klizav/, "slippery"],
  [/^Opasnost/, "warning"],
  [/^Radov/, "roadworks"],
  [/^(Kolona|Zastoj)/, "queue"],
  [/^Magla/, "fog"],
];

/** What the A2 signs show (b2b.azm.vms.status.datex). Pictograms are named in plain Croatian. */
export function parseA2Signs(xml: string): { publishedAtUtc: string | null; signs: SignState[] } {
  const nowMs = Date.parse(/<publicationTime>([^<]+)</.exec(xml)?.[1] ?? "");
  const signs: SignState[] = [];
  for (const unit of xml.split("<vmsUnit>").slice(1)) {
    const id = /<vmsUnitReference[^>]*\bid="([^"]+)"/.exec(unit)?.[1];
    if (!id) continue;
    let setAtUtc: string | null = null;
    let limitKmh: number | null = null;
    const kinds = new Set<SignKind>();
    for (const panel of unit.split(/<vms vmsIndex=/).slice(1)) {
      if (panel.includes("<vmsWorking>false<")) continue;
      const shows = [...panel.matchAll(/<additionalPictogramDescription>\s*<values>\s*<value lang="hr">([^<]+)</g)].map((m) => decode(m[1]!));
      const setMs = Date.parse(/<timeLastSet>([^<]+)</.exec(panel)?.[1] ?? "");
      let used = false;
      for (const s of shows) {
        const limit = Number(/^Ograničenje brzine (\d+)/.exec(s)?.[1] ?? NaN);
        if (limit >= 20 && limit <= 130) {
          limitKmh = Math.min(limitKmh ?? 130, limit);
          used = true;
        }
        const kind = A2_KINDS.find(([re]) => re.test(s))?.[1];
        if (kind && nowMs - setMs <= (kind === "laneClosed" ? LANE_CLOSED_MAX_AGE_MS : KIND_MAX_AGE_MS)) {
          kinds.add(kind);
          used = true;
        }
      }
      const at = Number.isNaN(setMs) ? null : new Date(setMs).toISOString();
      if (used && at && (!setAtUtc || at > setAtUtc)) setAtUtc = at;
    }
    if (limitKmh === null && kinds.size === 0) continue;
    signs.push({ id: `AZM:${id}`, setAtUtc, limitKmh, kinds: SIGN_KINDS.filter((k) => kinds.has(k)), message: null });
  }
  return { publishedAtUtc: Number.isNaN(nowMs) ? null : new Date(nowMs).toISOString(), signs };
}
