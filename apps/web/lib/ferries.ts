import type { FerryFile, FerryLine } from "@puls/shared";
import { distanceKm } from "./conditions";
import { ALL_STATE, isState, plain } from "./stateroads";
import { isTransit } from "./transit";

/** The third network on the map: `r=T`, with a port (`b=split`) or a line (`b=l.631`). */
export const FERRIES = "T";
export const isFerries = (road: string | null) => road === FERRIES;
/** Anything but the motorways. */
/** How far the sheet opens on phones: low where its first lines say the main thing, half where the list is the answer. */
export function snapFor(road: string | null, site: string | null): "peek" | "half" {
  if (isTransit(road)) return site?.includes(".") ? "half" : "peek";
  if (isFerries(road)) return site ? "half" : "peek";
  return !road || site || road === ALL_STATE ? "peek" : "half";
}
export const offMotorway = (road: string | null) => isState(road) || isFerries(road) || isTransit(road);
export const lineId = (no: string) => `l.${no}`;

export const abroad = (l: FerryLine) => l.no.length === 2;
export const OPERATOR_URL: Record<string, string> = { Jadrolinija: "https://www.jadrolinija.hr/", "Rapska plovidba": "https://www.rapska-plovidba.hr/" };

/** Both ends and what lies between; a round trip is named after its farthest stops. */
export function lineName(l: FerryLine, ports: FerryFile["ports"]): { name: string; via: string[] } {
  const names = l.stops.map((s) => ports[s]?.name ?? s);
  if (l.stops[0] === l.stops.at(-1)) return { name: `${names[0]} – ${names.at(-2)}`, via: names.slice(1, -2) };
  return { name: `${names[0]} – ${names.at(-1)}`, via: names.slice(1, -1) };
}

export const linesAt = (f: FerryFile, port: string) => f.lines.filter((l) => l.stops.includes(port));

const ISLANDS: Record<string, string[]> = {
  Brač: ["supetar", "bol", "sumartin"],
  Hvar: ["stari-grad", "jelsa", "sucuraj"],
  Korčula: ["vela-luka"],
  Šolta: ["rogac"],
  Mljet: ["sobra"],
  Pelješac: ["prapratno", "trpanj", "orebic"],
  Šipan: ["sudurad"],
  Krk: ["valbiska"],
  Cres: ["merag", "porozina", "martinscica"],
  Lošinj: ["mali-losinj"],
  Rab: ["lopar", "misnjak"],
  Pag: ["zigljen", "novalja"],
  Ugljan: ["preko"],
  Pašman: ["tkon"],
  "Dugi otok": ["brbinj", "bozava"],
  Iž: ["brsanj", "veli-iz", "mali-iz"],
  Molat: ["brgulje", "zapuntel"],
  Prvić: ["sepurine"],
};
const islandOf = new Map(Object.entries(ISLANDS).flatMap(([island, ports]) => ports.map((p) => [p, island] as const)));
/** The island (or Pelješac) of a port, where the name of the port does not say it. */
export const island = (port: string) => islandOf.get(port) ?? null;

/** Ports with the most domestic lines first. */
export function bigPorts(f: FerryFile, n: number): string[] {
  const count = (p: string) => linesAt(f, p).filter((l) => !abroad(l)).length;
  return Object.keys(f.ports).sort((a, b) => count(b) - count(a)).slice(0, n);
}

/** Lines whose number, port or any stop matches what was typed. */
export function findLines(f: FerryFile, query: string): FerryLine[] {
  const q = plain(query);
  if (!q) return f.lines;
  const says = (name: string | null | undefined) => !!name && (plain(name).startsWith(q) || plain(name).split(/[\s,]+/).some((w) => w.startsWith(q)));
  return f.lines.filter((l) => l.no.startsWith(q) || l.stops.some((s) => says(f.ports[s]?.name) || says(island(s))));
}

const CAMERA_KM = 1.6;
export const camerasAt = <T extends { lon: number; lat: number }>(cameras: readonly T[], port: { lon: number; lat: number } | undefined): T[] =>
  port ? cameras.filter((c) => distanceKm(c, port) <= CAMERA_KM) : [];
