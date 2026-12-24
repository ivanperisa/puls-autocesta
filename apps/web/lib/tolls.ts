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
