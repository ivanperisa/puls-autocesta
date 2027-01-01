import { plain } from "./roads";
import { searchPlaces, type Place } from "./route";
import type { TollFile, TollPrices } from "@puls/shared";

export type Fare = { prices: TollPrices; km: number | null };
export type Fares = Map<string, Map<string, Fare>>;

export function buildFares(file: TollFile | null | undefined): Fares {
  const m: Fares = new Map();
  for (const [f, x, prices, km] of file?.rows ?? []) {
    const a = file!.stations[f]!;
    (m.get(a) ?? m.set(a, new Map()).get(a)!).set(file!.stations[x]!, { prices, km });
  }
  return m;
}

const CAR = 1;
/** Prices are rounded to 10 cents. On 22 Dec 2026 real exits were off by up to 0.2 €, side branches by 0.3 € or more. */
const EUR_SLACK = 0.25;

/** Exits passed between two stations, in driving order: those where both parts add up to the whole trip. */
export function exitsBetween(fares: Fares, from: string, to: string): { name: string; fare: Fare }[] {
  const whole = fares.get(from)?.get(to);
  if (!whole) return [];
  const out: { name: string; fare: Fare }[] = [];
  for (const [name, a] of fares.get(from)!) {
    const b = fares.get(name)?.get(to);
    if (name === from || name === to || !b) continue;
    if (Math.abs(a.prices[CAR] + b.prices[CAR] - whole.prices[CAR]) <= EUR_SLACK) out.push({ name, fare: a });
  }
  return out.sort((x, y) => x.fare.prices[CAR] - y.fare.prices[CAR] || (x.fare.km ?? 0) - (y.fare.km ?? 0));
}

const PLACES: Record<string, string> = {
  "Rijeka (Grobnik)": "Rijeka",
  Karamatići: "Ploče",
  Bosiljevo: "Bosiljevo 1",
  Zdenčina: "Donja Zdenčina",
  "Sl. Brod zapad": "Sl.Brod Zapad",
  "Sl. Brod istok": "Sl.Brod Istok",
  "ČCP Svilaj": "Svilaj",
  Mokrice: "Zabok",
  Začretje: "Sveti Križ Začretje",
  "Nova Vas": "Novigrad (Istra)",
  "Tunel Učka": "Veprinac",
};
/** Name of a toll station on the map screen. */
export const placeOfStation = (station: string) => PLACES[station] ?? station;

/** Everything one can type for a station: its name, its junction on the map and towns next to it. */
export function stationOptions(stations: readonly string[], places: readonly Place[], titleCase: (s: string) => string): (Place & { station: string })[] {
  const byPlace = new Map(stations.map((s) => [plain(placeOfStation(s)), s]));
  const onMap = new Map(places.map((p) => [plain(p.name), p]));
  const own = stations.map((s) => ({ name: s, nodes: [], roads: onMap.get(plain(placeOfStation(s)))?.roads ?? [], off: false, station: s })).sort((a, b) => a.name.localeCompare(b.name, "hr"));
  const names = new Set(stations.map(plain));
  const near = places.flatMap((p) => {
    const station = byPlace.get(plain(p.name)) ?? p.nodes.map((n) => byPlace.get(plain(titleCase(n)))).find(Boolean);
    return station && !names.has(plain(p.name)) ? [{ ...p, station }] : [];
  });
  return [...own, ...near];
}

/** Offered before anything is typed. */
const COMMON = ["Zagreb", "Split", "Rijeka", "Zadar", "Osijek", "Dubrovnik", "Pula", "Karlovac"];
/** What the list shows: matches for a typed text, one per station, else the places people ask for most. */
export function offeredStations<T extends Place & { station: string }>(options: T[], text: string | null, limit = 6): T[] {
  // Big towns before small junctions, but an exact name stays first.
  const weight = (o: T, i: number) => (i === 0 && plain(o.name) === plain(text!).trim() ? -1 : COMMON.includes(o.name) ? COMMON.indexOf(o.name) : COMMON.length);
  const all = text
    ? (searchPlaces(options, text) as T[])
        .map((o, i) => ({ o, w: weight(o, i) }))
        .sort((x, y) => x.w - y.w)
        .map((x) => x.o)
    : COMMON.flatMap((n) => options.find((o) => o.name === n) ?? []);
  const seen = new Set<string>();
  return all.filter((o) => !seen.has(o.station) && seen.add(o.station)).slice(0, limit);
}
