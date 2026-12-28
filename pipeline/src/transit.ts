import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addDays, localParts, type CityPlaces, type FerryFile, type FerryTimes, type TransitIndex, type TransitMode, type TransitNetwork, type TransitOperator, type TransitTimes } from "@puls/shared";
import { distanceM, simplify, type OsmWay } from "./geometry";
import { eachRow, minutes, readCalendar, servicesOn } from "./gtfs";
import { getJson, getJsonGz, putJson, type Store } from "./store";
import { STREET_AREAS, Streets, streetsKey } from "./streets";

type XY = [number, number];
type Source = { id: string; name: string; city: string | null; center: XY; /** Names arrive in capitals. */ caps?: boolean };
export const OPERATORS: readonly Source[] = [
  { id: "zet", name: "ZET", city: "Zagreb", center: [15.978, 45.813] },
  { id: "at", name: "Autotrolej", city: "Rijeka", center: [14.442, 45.327] },
  { id: "osijekgpp", name: "GPP Osijek", city: "Osijek", center: [18.694, 45.555], caps: true },
  { id: "pulapromet", name: "Pulapromet", city: "Pula", center: [13.848, 44.867], caps: true },
  { id: "karlovac", name: "Autotransport Karlovac", city: "Karlovac", center: [15.555, 45.487] },
  { id: "hz", name: "HŽ Putnički prijevoz", city: null, center: [16.4, 45.6] },
];
/** Departures are published for this many days. */
const DAYS = 10;
const FERRY_DAYS = 21;
const STOPS_PER_FILE = 40;
const MODES: Record<string, TransitMode> = { "0": "tram", "2": "train", "3": "bus" };
const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => (m.get(k) ?? m.set(k, []).get(k)!).push(v);

/** "BUS KOL.-MONTE MAGNO" → "Bus Kol.-Monte Magno" */
export const softCase = (s: string) => s.toLowerCase().replace(/(^|[\s.\-(/"])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());

/** "Prečko-Park Maksimir" → "Prečko – Park Maksimir", but "Čepin 3-4" stays. */
export const dashed = (s: string) => s.replace(/\s+[-–]\s*|\s*[-–]\s+|(?<=\p{Ll})-(?=\p{Lu})/gu, " – ");
/** Karlovac writes the direction beside the number: "4 Rožen Breg VIA D.Rečica" is the line 4. */
export const lineNumber = (no: string) => /^(\d+)\s+\D/.exec(no)?.[1] ?? null;

/** Both directions and the variants of a line, as few as cover every stretch between two stops; at most five. */
export function covering(patterns: readonly string[][]): string[][] {
  const seen = new Set<string>();
  return patterns
    .filter((p) => {
      const fresh = p.slice(1).map((s, i) => `${p[i]}>${s}`).filter((k) => !seen.has(k));
      fresh.forEach((k) => seen.add(k));
      return fresh.length > 0;
    })
    .slice(0, 5);
}

export async function buildOperator(zip: string, source: Source, today: string, ways: readonly OsmWay[] = []): Promise<{ operator: TransitOperator; network: TransitNetwork; times: TransitTimes[] }> {
  const tidy = (s: string) => (source.caps ? softCase(s) : s).replace(/\s+/g, " ").trim();
  const { calendar, exceptions } = await readCalendar(zip);
  // Yesterday too: its last buses run after midnight.
  const dates = Array.from({ length: DAYS + 1 }, (_, i) => addDays(today, i - 1));
  const running = new Map(dates.map((d) => [d, servicesOn(d, calendar, exceptions)]));
  const services = [...new Set([...running.values()].flatMap((s) => [...s]))];
  // Services with the same days are one: the railway gives every train its own.
  const pattern = (s: string) => dates.map((d) => (running.get(d)!.has(s) ? "1" : "0")).join("");
  const patterns = [...new Set(services.map(pattern))];
  const serviceNo = new Map(services.map((s) => [s, patterns.indexOf(pattern(s))]));

  // Platforms of one place share the parent station.
  const place = new Map<string, string>();
  const at = new Map<string, { name: string; lon: number[]; lat: number[] }>();
  await eachRow(zip, "stops", ["stop_id", "stop_name", "stop_lat", "stop_lon", "location_type", "parent_station"], ([id, name, lat, lon, type, parent]) => {
    if (type === "1" || !Number(lat) || !Number(lon)) return;
    const key = parent || id!;
    place.set(id!, key);
    const p = at.get(key) ?? at.set(key, { name: tidy(name!), lon: [], lat: [] }).get(key)!;
    p.lon.push(Number(lon));
    p.lat.push(Number(lat));
  });
  const mean = (v: number[]) => r5(v.reduce((a, b) => a + b, 0) / v.length);

  const routes = new Map<string, { no: string; name: string; mode: TransitMode }>();
  await eachRow(zip, "routes", ["route_id", "route_short_name", "route_long_name", "route_type"], ([id, no, name, type]) => routes.set(id!, { no: tidy(no!), name: dashed(tidy(name!)), mode: MODES[type!] ?? "bus" }));
  // Directions and variants of one number are one line, named after the variant that runs most.
  const canon = new Map<string, string>();
  const byNumber = new Map<string, string>();
  for (const [id, r] of routes) {
    const no = lineNumber(r.no);
    if (no) canon.set(id, byNumber.get(no) ?? (byNumber.set(no, id), id));
  }
  const names = new Map([...routes].map(([id, r]) => [id, r.name]));
  const runs = new Map<string, number>();
  const trips = new Map<string, { route: string; service: number; head: string; shape: string }>();
  await eachRow(zip, "trips", ["trip_id", "route_id", "service_id", "trip_headsign", "shape_id"], ([id, route, service, head, shape]) => {
    runs.set(route!, (runs.get(route!) ?? 0) + 1);
    trips.set(id!, { route: canon.get(route!) ?? route!, service: serviceNo.get(service!) ?? -1, head: tidy(head!), shape: shape! });
  });
  for (const [no, id] of byNumber) {
    const main = [...canon].filter(([, c]) => c === id).map(([v]) => v).sort((a, b) => (runs.get(b) ?? 0) - (runs.get(a) ?? 0))[0]!;
    routes.set(id, { ...routes.get(id)!, no, name: names.get(main)! });
  }

  const linesAt = new Map<string, Set<string>>();
  const departures = new Map<string, Map<string, Set<number>>>();
  /** The stops of the runs of each line, for lines without a drawn shape. */
  const patternsOf = new Map<string, Map<string, { stops: string[]; runs: number }>>();
  let trip = "";
  let run: { stop: string; seq: number; minute: number | null }[] = [];
  const finish = () => {
    const x = trips.get(trip);
    if (!x || run.length < 2) return;
    run.sort((a, b) => a.seq - b.seq);
    const stops = run.flatMap((r) => place.get(r.stop) ?? []);
    const ways = patternsOf.get(x.route) ?? patternsOf.set(x.route, new Map()).get(x.route)!;
    const same = ways.get(stops.join()) ?? ways.set(stops.join(), { stops, runs: 0 }).get(stops.join())!;
    same.runs++;
    for (const s of stops) (linesAt.get(s) ?? linesAt.set(s, new Set()).get(s)!).add(x.route);
    if (x.service < 0) return;
    const head = x.head || at.get(stops.at(-1)!)?.name || "";
    for (const r of run.slice(0, -1)) {
      const s = place.get(r.stop);
      if (!s || r.minute === null) continue;
      const key = `${x.route}\t${head}\t${x.service}`;
      const by = departures.get(s) ?? departures.set(s, new Map()).get(s)!;
      (by.get(key) ?? by.set(key, new Set()).get(key)!).add(r.minute);
    }
  };
  await eachRow(zip, "stop_times", ["trip_id", "stop_id", "stop_sequence", "departure_time"], ([id, stop, seq, time]) => {
    if (id !== trip) {
      finish();
      trip = id!;
      run = [];
    }
    run.push({ stop: stop!, seq: Number(seq), minute: minutes(time!) });
  });
  finish();

  const shapesOf = new Map<string, Map<string, number>>();
  for (const x of trips.values()) if (x.shape) ((m) => m.set(x.shape, (m.get(x.shape) ?? 0) + 1))(shapesOf.get(x.route) ?? shapesOf.set(x.route, new Map()).get(x.route)!);
  const wanted = new Map<string, XY[]>();
  // The two shapes used most are the two directions.
  const chosen = new Map([...shapesOf].map(([route, m]) => [route, [...m].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([s]) => s)]));
  for (const list of chosen.values()) for (const s of list) wanted.set(s, []);
  if (wanted.size) await eachRow(zip, "shapes", ["shape_id", "shape_pt_lon", "shape_pt_lat"], ([id, lon, lat]) => void wanted.get(id!)?.push([Number(lon), Number(lat)]));

  const ids = [...routes.keys()].filter((id) => patternsOf.has(id)).sort((a, b) => routes.get(a)!.no.localeCompare(routes.get(b)!.no, "hr", { numeric: true }) || routes.get(a)!.name.localeCompare(routes.get(b)!.name, "hr"));
  const lineNo = new Map(ids.map((id, i) => [id, i]));
  const position = (s: string): XY => [mean(at.get(s)!.lon), mean(at.get(s)!.lat)];
  const rails = new Streets(ways.filter((w) => w.tags?.railway));
  const roads = new Streets(ways.filter((w) => w.tags?.highway));
  const lines = ids.map((id, i) => {
    const drawn = (chosen.get(id) ?? []).map((s) => wanted.get(s)!).filter((l) => l.length > 1);
    const patterns = [...patternsOf.get(id)!.values()].sort((a, b) => b.stops.length - a.stops.length || b.runs - a.runs);
    // Without a street map only the longest run, straight from stop to stop.
    const own = () => (ways.length ? covering(patterns.map((p) => p.stops)).map((p) => (routes.get(id)!.mode === "bus" ? roads : rails).route(p.map(position))) : [patterns[0]!.stops.map(position)]);
    return { id: i, ...routes.get(id)!, line: (drawn.length ? drawn : own()).map((l) => simplify(l, 12).map(([x, y]): XY => [r5(x), r5(y)])) };
  });

  const keys = [...linesAt.keys()].sort((a, b) => at.get(a)!.lon[0]! - at.get(b)!.lon[0]!);
  const short = (key: string) => key.replace(/^.*:([^:]+):?$/, "$1");
  const stops = keys.map((k, i) => ({ id: short(k), name: at.get(k)!.name, lon: mean(at.get(k)!.lon), lat: mean(at.get(k)!.lat), lines: [...linesAt.get(k)!].map((l) => lineNo.get(l)!).sort((a, b) => a - b), f: Math.floor(i / STOPS_PER_FILE) }));
  const times: TransitTimes[] = [];
  keys.forEach((k, i) => {
    const file = (times[Math.floor(i / STOPS_PER_FILE)] ??= { version: 1, stops: {} });
    const by = departures.get(k);
    if (by) file.stops[short(k)] = [...by].map(([key, t]) => (([l, h, s]) => ({ l: lineNo.get(l!)!, h: h!, s: Number(s), t: [...t].sort((a, b) => a - b) }))(key.split("\t"))).sort((a, b) => a.l - b.l);
  });

  const days = Object.fromEntries(dates.map((d) => [d, [...new Set([...running.get(d)!].map((s) => serviceNo.get(s)!))]]));
  const ends = [...calendar.values()].filter((s) => s.days.some(Boolean)).map((s) => s.to);
  const extra = [...exceptions].filter(([, m]) => [...m.values()].some(Boolean)).map(([d]) => d);
  const last = [...ends, ...extra].sort().at(-1);
  const operator: TransitOperator = { id: source.id, name: source.name, city: source.city, lon: source.center[0], lat: source.center[1], stops: stops.length, lines: lines.length, validTo: last ? `${last.slice(0, 4)}-${last.slice(4, 6)}-${last.slice(6)}` : null };
  return { operator, network: { version: 1, operator: source.id, lines, stops, days }, times };
}

const PORT_M = 6000;

/** Jadrolinija's sailings on the lines of the ferry map; a stop is the nearest port of its line. */
export async function buildFerryTimes(zip: string, file: FerryFile, today: string, nowUtc: string): Promise<FerryTimes> {
  const { calendar, exceptions } = await readCalendar(zip);
  const routes = new Map<string, string>();
  await eachRow(zip, "routes", ["route_id", "route_short_name"], ([id, no]) => routes.set(id!, no!));
  const stops = new Map<string, { lon: number; lat: number }>();
  await eachRow(zip, "stops", ["stop_id", "stop_lat", "stop_lon"], ([id, lat, lon]) => stops.set(id!, { lat: Number(lat), lon: Number(lon) }));
  const trips = new Map<string, { no: string; service: string }>();
  await eachRow(zip, "trips", ["trip_id", "route_id", "service_id"], ([id, route, service]) => trips.set(id!, { no: routes.get(route!) ?? "", service: service! }));
  const runs = new Map<string, { stop: string; seq: number; minute: number }[]>();
  await eachRow(zip, "stop_times", ["trip_id", "stop_id", "stop_sequence", "departure_time"], ([id, stop, seq, time]) => {
    const minute = minutes(time!);
    if (minute !== null) push(runs, id!, { stop: stop!, seq: Number(seq), minute });
  });
  const lines = new Map(file.lines.map((l) => [l.no, l]));
  const portOf = (no: string, stop: string): string | null => {
    const s = stops.get(stop);
    if (!s) return null;
    const near = [...new Set(lines.get(no)!.stops)].map((id) => ({ id, m: distanceM(s, file.ports[id]!) })).sort((a, b) => a.m - b.m)[0];
    return near && near.m <= PORT_M ? near.id : null;
  };
  const days: FerryTimes["days"] = {};
  let validTo: string | null = null;
  for (let i = 0; i < FERRY_DAYS; i++) {
    const date = addDays(today, i);
    const on = servicesOn(date, calendar, exceptions);
    const day: FerryTimes["days"][string] = {};
    for (const [id, trip] of trips) {
      if (!on.has(trip.service) || !lines.has(trip.no)) continue;
      const way = (runs.get(id) ?? []).sort((a, b) => a.seq - b.seq).flatMap((r): [string, number][] => ((p) => (p ? [[p, r.minute]] : []))(portOf(trip.no, r.stop)));
      if (way.length > 1) (day[trip.no] ??= []).push(way);
    }
    for (const list of Object.values(day)) list.sort((a, b) => a[0]![1] - b[0]![1]);
    if (Object.keys(day).length) (days[date] = day), (validTo = date);
  }
  return { version: 1, generatedAtUtc: nowUtc, validTo, days };
}

/** Zagreb's city files use the national grid (HTRS96/TM) or web Mercator. */
export function toLonLat([x, y]: readonly number[] | [number, number], wkid: number): XY {
  if (wkid === 4326) return [r5(x!), r5(y!)];
  if (wkid === 102100 || wkid === 3857) return [r5((x! / 20037508.342789244) * 180), r5((Math.atan(Math.sinh((y! / 20037508.342789244) * Math.PI)) * 180) / Math.PI)];
  const a = 6378137;
  const e2 = 0.00669438002290;
  const k0 = 0.9999;
  const M = y! / k0;
  const mu = M / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const f = mu + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) + ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu);
  const ep = e2 / (1 - e2);
  const C = ep * Math.cos(f) ** 2;
  const T = Math.tan(f) ** 2;
  const N = a / Math.sqrt(1 - e2 * Math.sin(f) ** 2);
  const R = (a * (1 - e2)) / (1 - e2 * Math.sin(f) ** 2) ** 1.5;
  const D = (x! - 500000) / (N * k0);
  const lat = f - ((N * Math.tan(f)) / R) * (D ** 2 / 2 - ((5 + 3 * T + 10 * C - 4 * C ** 2 - 9 * ep) * D ** 4) / 24);
  const lon = (D - ((1 + 2 * T + C) * D ** 3) / 6 + ((5 - 2 * C + 28 * T) * D ** 5) / 120) / Math.cos(f);
  return [r5(16.5 + (lon * 180) / Math.PI), r5((lat * 180) / Math.PI)];
}

type Esri = { spatialReference?: { wkid?: number; latestWkid?: number }; features?: { attributes: Record<string, unknown>; geometry?: { x?: number; y?: number; paths?: number[][][] } }[] };
export function buildCity(garages: Esri | null, bikeParking: Esri | null, bikeLanes: Esri | null): CityPlaces {
  const grid = (f: Esri | null) => f?.spatialReference?.latestWkid ?? f?.spatialReference?.wkid ?? 3765;
  const point = (f: Esri | null) => (f?.features ?? []).flatMap((x) => (typeof x.geometry?.x === "number" ? [{ at: toLonLat([x.geometry.x, x.geometry.y!], grid(f)), a: x.attributes }] : []));
  return {
    version: 1,
    garages: point(garages).map((g) => ({ name: String(g.a.naziv ?? "Garaža"), lon: g.at[0], lat: g.at[1] })),
    bikeParking: point(bikeParking).map((b) => b.at),
    bikeLanes: (bikeLanes?.features ?? []).flatMap((f) => (f.geometry?.paths ?? []).map((l) => simplify(l.map((p) => toLonLat(p, grid(bikeLanes))), 5)).filter((l) => l.length > 1)),
  };
}

/** Once a day: departures, lines and city places from the files the collector left in the raw bucket. */
export async function transit(raw: Store, pub: Store, ferries: FerryFile, now: Date): Promise<string[]> {
  const log: string[] = [];
  const today = localParts(now).date;
  const dir = await mkdtemp(join(tmpdir(), "gtfs-"));
  const unpack = async (id: string) => {
    const body = await raw.get(`gtfs/${id}.zip`);
    if (!body) return null;
    const path = join(dir, `${id}.zip`);
    await writeFile(path, body);
    return path;
  };
  try {
    const before = await getJson<TransitIndex>(pub, "transit/index.json");
    const operators: TransitOperator[] = [];
    for (const source of OPERATORS) {
      const old = before?.operators.find((o) => o.id === source.id);
      try {
        const zip = await unpack(source.id);
        if (!zip) throw new Error("no file yet");
        const x = await buildOperator(zip, source, today, STREET_AREAS[source.id] ? ((await getJsonGz<{ elements: OsmWay[] }>(raw, streetsKey(source.id)))?.elements ?? []) : []);
        if (!x.operator.stops) throw new Error("no stops");
        for (let i = 0; i < x.times.length; i += 20) await Promise.all(x.times.slice(i, i + 20).map((t, k) => putJson(pub, `transit/${source.id}/t${i + k}.json`, t)));
        await putJson(pub, `transit/${source.id}/network.json`, x.network);
        operators.push(x.operator);
        log.push(`${source.id}: ${x.operator.stops} stops, ${x.operator.lines} lines, to ${x.operator.validTo}`);
      } catch (err) {
        // The last good version stays.
        if (old) operators.push(old);
        log.push(`${source.id}: ${(err as Error).message}`);
      }
    }
    await putJson(pub, "transit/index.json", { version: 1, generatedAtUtc: now.toISOString(), operators } satisfies TransitIndex);
    const jl = await unpack("jl");
    if (jl) {
      const t = await buildFerryTimes(jl, ferries, today, now.toISOString());
      await putJson(pub, "ferry-times.json", t);
      log.push(`ferries: to ${t.validTo}`);
    }
    const [garages, bikeParking, bikeLanes] = await Promise.all(["garages", "bikeParking", "bikeLanes"].map((k) => getJson<Esri>(raw, `gtfs/${k}.json`)));
    if (garages || bikeParking || bikeLanes) {
      const c = buildCity(garages!, bikeParking!, bikeLanes!);
      await putJson(pub, "transit/zet/city.json", c);
      log.push(`zagreb: ${c.garages.length} garages, ${c.bikeParking.length} bike parkings, ${c.bikeLanes.length} lanes`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  return log;
}
