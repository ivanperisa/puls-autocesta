import { isFreeRoad, parseTravelTimeData, type SegmentNow, type TollFile } from "@puls/shared";
import { getText, type Segment } from "./data";
import { distanceKm } from "./conditions";
import { plain } from "./roads";

/** Something a person types: a junction, or a town with the junctions that serve it. */
export type Place = { name: string; nodes: string[]; roads: string[]; /** The town is off the motorway: the trip ends at an exit. */ off: boolean };

/** Towns whose name is not a junction. Dubrovnik, Istria etc. use the last HAC exit on the usual way there. */
const TOWNS: [name: string, nodes: string[], off?: boolean][] = [
  ["Zagreb", ["ZAGREB ZAPAD", "LUČKO", "BUZIN", "JAKUŠEVEC", "KOSNICA", "ZAGREB ISTOK"]],
  ["Macelj", ["TRAKOŠĆAN"]],
  ["Rijeka", ["RIJEKA ZAPAD", "RUJEVICA", "ŠKURINJE", "OREHOVICA", "RIJEKA ISTOK"]],
  ["Split", ["SPLIT"]],
  ["Zadar", ["ZADAR CENTAR", "ZADAR ISTOK"]],
  ["Slavonski Brod", ["SL.BROD ZAPAD", "SL.BROD ISTOK"]],
  ["Dubrovnik", ["PLOČE"], true],
  ["Makarska", ["ZAGVOZD"], true],
  ["Omiš", ["BLATO NA CETINI"], true],
  ["Trogir", ["PRGOMET"], true],
  ["Senj", ["ŽUTA LOKVA"], true],
  ["Krk", ["OŠTROVICA", "KRIŽIŠĆE"], true],
  ["Crikvenica", ["KRIŽIŠĆE"], true],
  ["Opatija", ["MATULJI"], true],
  ["Poreč", ["BADERNA"], true],
  ["Rovinj", ["MEDAKI", "KANFANAR"], true],
  ["Pazin", ["ROGOVIĆI", "IVOLI"], true],
  ["Labin", ["VRANJA"], true],
  ["Maribor", ["TRAKOŠĆAN"], true],
  ["Trst", ["RUPA", "UMAG"], true],
  ["Plitvička jezera", ["KARLOVAC", "OTOČAC"], true],
  ["Sisak", ["LEKENIK"], true],
  ["Požega", ["NOVA GRADIŠKA", "LUŽANI"], true],
  ["Vinkovci", ["ŽUPANJA"], true],
  ["Vukovar", ["ŽUPANJA"], true],
  ["Ljubljana", ["BREGANA"], true],
  ["Budimpešta", ["GORIČAN"], true],
  ["Beograd", ["LIPOVAC"], true],
];

export function buildPlaces(network: Segment[], titleCase: (s: string) => string): Place[] {
  const roads = new Map<string, Set<string>>();
  for (const { properties: p } of network)
    for (const j of [p.fromJunction, p.toJunction]) (roads.get(j) ?? roads.set(j, new Set()).get(j)!).add(p.road);
  const towns = TOWNS.flatMap(([name, all, off = false]) => {
    const nodes = all.filter((n) => roads.has(n));
    return nodes.length ? [{ name, nodes, roads: [...new Set(nodes.flatMap((n) => [...roads.get(n)!]))], off }] : [];
  });
  const taken = new Set(towns.map((p) => plain(p.name)));
  const junctions = [...roads].map(([j, r]) => ({ name: titleCase(j), nodes: [j], roads: [...r], off: false })).filter((p) => !taken.has(plain(p.name)));
  return [...towns, ...junctions.sort((a, b) => a.name.localeCompare(b.name, "hr"))];
}

export function searchPlaces(places: Place[], query: string): Place[] {
  const q = plain(query).trim();
  if (!q) return [];
  const rank = (p: Place) => {
    const n = plain(p.name);
    return n === q ? 0 : n.startsWith(q) ? 1 : n.split(/[\s.\-]+/).some((w) => w.startsWith(q)) ? 2 : 3;
  };
  return places
    .map((p) => ({ p, r: rank(p) }))
    .filter((x) => x.r < 3)
    .sort((a, b) => a.r - b.r)
    .map((x) => x.p);
}

/** What a typed text means without asking: the exact name, or the only match. */
export function surePlace<P extends Place>(places: P[], query: string): P | null {
  const found = searchPlaces(places, query) as P[];
  return found.length === 1 || (found[0] && plain(found[0].name) === plain(query).trim()) ? found[0]! : null;
}

export const placeNamed = (places: Place[], name: string | null) => (name ? (places.find((p) => plain(p.name) === plain(name)) ?? null) : null);

/** Junction closest to a position, for "my location". */
export function nearestPlace(places: Place[], network: Segment[], at: { lat: number; lon: number }): Place | null {
  let best: { name: string; km: number } | null = null;
  for (const s of network) {
    const [lon, lat] = s.geometry.coordinates[0]! as [number, number];
    const km = distanceKm(at, { lat, lon });
    if (!best || km < best.km) best = { name: s.properties.fromJunction, km };
  }
  const name = best?.name;
  return name ? (places.find((p) => p.nodes.length === 1 && p.nodes[0] === name && !p.off) ?? places.find((p) => p.nodes.includes(name)) ?? null) : null;
}

/** Motorways cross here, but nobody can leave or join them. */
const NO_EXIT = new Set(["BOSILJEVO 2", "SREDANCI"]);
/** A town with several junctions counts as one point while they stand this close on the screen. */
const TOWN_PX = 55;

export type Spot = { place: Place; km: number; lon: number; lat: number };

/** What a tap on the map means: the closest junction, or the whole town when the map is far out. */
export function placeAt(places: Place[], network: Segment[], at: { lat: number; lon: number }, kmPerPx: number): Spot | null {
  const where = new Map<string, { lon: number; lat: number }>();
  for (const s of network) {
    const [lon, lat] = s.geometry.coordinates[0]! as [number, number];
    const [lon2, lat2] = s.geometry.coordinates.at(-1)! as [number, number];
    if (!where.has(s.properties.fromJunction)) where.set(s.properties.fromJunction, { lon, lat });
    if (!where.has(s.properties.toJunction)) where.set(s.properties.toJunction, { lon: lon2, lat: lat2 });
  }
  let best: { name: string; km: number; lon: number; lat: number } | null = null;
  for (const [name, p] of where) {
    const km = distanceKm(at, p);
    if (!NO_EXIT.has(name) && (!best || km < best.km)) best = { name, km, ...p };
  }
  if (!best) return null;
  const { name, ...spot } = best;
  const town = places.find((p) => !p.off && p.nodes.length > 1 && p.nodes.includes(name));
  if (town) {
    const all = town.nodes.flatMap((n) => where.get(n) ?? []);
    const spread = Math.max(...all.flatMap((a) => all.map((b) => distanceKm(a, b))));
    if (spread / kmPerPx < TOWN_PX) return { place: town, ...spot };
  }
  const place = places.find((p) => !p.off && p.nodes.length === 1 && p.nodes[0] === name);
  return place ? { place, ...spot } : null;
}

/** One interchange with two names: Matulji on the A8 is Učka on the A7. */
const SAME: Record<string, string> = { MATULJI: "UČKA" };
const hub = (junction: string) => SAME[junction] ?? junction;

/** Shortest way along the motorways. Roads meet where a junction has the same name on both. */
export function findRoute(network: Segment[], from: Place, to: Place): Segment[] | null {
  const out = new Map<string, Segment[]>();
  for (const s of network) (out.get(hub(s.properties.fromJunction)) ?? out.set(hub(s.properties.fromJunction), []).get(hub(s.properties.fromJunction))!).push(s);
  const goal = new Set(to.nodes.map(hub));
  const starts = from.nodes.map(hub);
  if (starts.some((n) => goal.has(n))) return null;
  const km = new Map<string, number>(starts.map((n) => [n, 0]));
  const via = new Map<string, Segment>();
  const open = new Set(starts);
  while (open.size) {
    let node = "";
    for (const n of open) if (node === "" || km.get(n)! < km.get(node)!) node = n;
    open.delete(node);
    if (goal.has(node)) {
      const legs: Segment[] = [];
      for (let s = via.get(node); s; s = via.get(hub(s.properties.fromJunction))) legs.unshift(s);
      return legs;
    }
    for (const s of out.get(node) ?? []) {
      const next = hub(s.properties.toJunction);
      const d = km.get(node)! + s.properties.lengthKm;
      if (d < (km.get(next) ?? Infinity)) {
        km.set(next, d);
        via.set(next, s);
        open.add(next);
      }
    }
  }
  return null;
}

export type Travel = { s: number; expectedS: number | null };

const MAX_AGE_MS = 30 * 60_000;

/** HAC's current travel time per segment. */
export async function loadTravel(network: Segment[]): Promise<Map<string, Travel>> {
  const out = new Map<string, Travel>();
  const xml = await getText("live/travelTimes.xml");
  if (!xml) return out;
  try {
    const byLocation = new Map(parseTravelTimeData(xml).readings.map((r) => [r.locationId, r]));
    for (const s of network) {
      const r = byLocation.get(s.properties.hacLocationId);
      if (r?.travelTimeS && Date.now() - Date.parse(r.measuredAtUtc) <= MAX_AGE_MS) out.set(s.id, { s: r.travelTimeS, expectedS: r.normallyExpectedS });
    }
  } catch {
    // The hourly values take over.
  }
  return out;
}

/** Used where HAC sends no travel time. */
const ASSUMED_KMH = 110;

export type RouteTime = { totalS: number; delayS: number; km: number; assumed: number };

export function routeTime(legs: Segment[], live: Map<string, Travel>, now: Record<string, SegmentNow>): RouteTime {
  const r: RouteTime = { totalS: 0, delayS: 0, km: 0, assumed: 0 };
  for (const { id, properties: p } of legs) {
    r.km += p.lengthKm;
    const l = live.get(id);
    const h = now[id];
    const s = l?.s ?? h?.travelS ?? null;
    const expected = l ? l.expectedS : (h?.hacExpectedS ?? null);
    if (s === null) r.assumed++;
    r.totalS += s ?? (p.lengthKm / ASSUMED_KMH) * 3600;
    if (s !== null && expected !== null) r.delayS += Math.max(0, s - expected);
  }
  return r;
}

/** Price list names that differ from the junction on the map. */
const STATIONS: Record<string, string> = {
  LUČKO: "Zagreb",
  "DONJA ZDENČINA": "Zdenčina",
  "BOSILJEVO 1": "Bosiljevo",
  KIKOVICA: "Rijeka (Grobnik)",
  ČAVLE: "Rijeka (Grobnik)",
  PLOČE: "Karamatići",
  RUGVICA: "Zagreb istok",
  "OTOK SVIBOVSKI": "Zagreb istok",
  SVILAJ: "ČCP Svilaj",
  "VELIKA GORICA": "Mraclin",
  ZABOK: "Mokrice",
  "SVETI KRIŽ ZAČRETJE": "Začretje",
  "NOVIGRAD (ISTRA)": "Nova Vas",
  VEPRINAC: "Tunel Učka",
};

export type Toll = { from: string; to: string; eur: number };

/** Tolls along the way for one class: each closed system from its first to its last station, plus the single plazas. */
export function routeTolls(all: Segment[], file: TollFile, classIndex: number): Toll[] {
  const legs = all.filter((l) => !isFreeRoad(l.properties.road));
  const key = (s: string) => plain(s).replace(/[^a-z0-9]/g, "");
  const index = new Map(file.stations.map((s, i) => [key(s), i]));
  const price = new Map(file.rows.map(([f, x, prices]) => [`${f}|${x}`, prices[classIndex]!]));
  const nodes = legs.length ? [legs[0]!.properties.fromJunction, ...legs.map((l) => l.properties.toJunction)] : [];
  const stops = nodes.flatMap((n) => index.get(key(STATIONS[n] ?? n)) ?? []).filter((s, i, all) => s !== all[i - 1]);
  const out: Toll[] = [];
  for (let i = 0; i < stops.length; i++) {
    const a = stops[i]!;
    const single = price.get(`${a}|${a}`);
    if (single !== undefined) {
      out.push({ from: file.stations[a]!, to: file.stations[a]!, eur: single });
      continue;
    }
    let j = stops.length - 1;
    while (j > i && !price.has(`${a}|${stops[j]}`)) j--;
    if (j === i) continue;
    out.push({ from: file.stations[a]!, to: file.stations[stops[j]!]!, eur: price.get(`${a}|${stops[j]}`)! });
    i = j;
  }
  return out;
}

/** Ends for which the price list has no station, so the sum may be too small. */
const NO_PRICE = new Set([...NO_EXIT, "GP BRANJIN VRH"]);

export type TripToll = { parts: Toll[]; eur: number; /** "least": a stretch without a listed price comes on top. */ state: "exact" | "least" | "free" | "unknown" };

export function tripToll(legs: Segment[], file: TollFile, classIndex: number): TripToll {
  const parts = routeTolls(legs, file, classIndex);
  const eur = parts.reduce((a, p) => a + p.eur, 0);
  const open = [legs[0]?.properties.fromJunction, legs.at(-1)?.properties.toJunction].some((n) => n !== undefined && NO_PRICE.has(n));
  if (parts.length) return { parts, eur, state: open ? "least" : "exact" };
  return { parts, eur, state: open || legs.every((l) => l.properties.road === "A10") ? "unknown" : "free" };
}

/** Concessions with their own ENC contracts: HAC's discount is not promised there. */
const OTHER_OPERATORS = new Set(["Zaprešić", "Mokrice", "Začretje", "Krapina", "Đurmanec", "Trakošćan", "Tunel Učka", "Vranja", "Lupoglav", "Cerovlje", "Ivoli", "Rogovići", "Žminj", "Kanfanar", "Medaki", "Baderna", "Višnjan", "Nova Vas", "Umag", "Buje", "Vodnjan sjever", "Vodnjan jug", "Pula"].map(plain));

/** What HAC's ENC discount takes off these tolls. */
export const discounted = (parts: readonly Toll[], off: number) => parts.filter((p) => !OTHER_OPERATORS.has(plain(p.from))).reduce((a, p) => a + p.eur * off, 0);
