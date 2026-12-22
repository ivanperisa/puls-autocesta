import type { TollFile, TollHistoryFile, TollPrices } from "@puls/shared";
import type { Network } from "./network";
import { getJson, putJson, type Store } from "./store";

export const TOLL_URL = "https://www.hac.hr/api-tp/v1/toll-prices";
/** Not a secret: HAC prints this token for everyone in the API documentation on data.gov.hr ("Cjenik cestarine HAC"). */
const PUBLIC_TOKEN = "1183279aeafe60c1f54ad0a23fd945ddc9723072";
const CHECK_EVERY_MS = 20 * 3_600_000;
/** A list much shorter than this (or than the last one) is treated as broken. The real one has about 2500 pairs. */
const MIN_ROWS = 1000;
const MIN_SHARE_OF_PREVIOUS = 0.8;

/** Different spellings of one station in the HAC list. */
const STATION_ALIASES: Record<string, string> = {
  "Brez. Hum": "Breznički Hum",
  "Varaž. Toplice": "Varaždinske Toplice",
  "Vodnjan Sjever": "Vodnjan sjever",
  "Vodnjan Jug": "Vodnjan jug",
};

/** Toll stations whose map junction has another name. */
const JUNCTION_OF: Record<string, string> = {
  Zagreb: "LUČKO",
  Zdenčina: "DONJA ZDENČINA",
  Bosiljevo: "BOSILJEVO 1",
};

export type TollRow = { from: string; to: string; prices: TollPrices };

export function stationName(raw: string): string {
  const s = raw.replace(/\s+/g, " ").trim();
  return STATION_ALIASES[s] ?? s;
}

/** Parses the HAC response; throws when it does not look like a complete price list. */
export function parseTolls(json: unknown): TollRow[] {
  const results = (json as { results?: unknown })?.results;
  if (!Array.isArray(results)) throw new Error("tolls: no results array");
  const out = new Map<string, TollRow>();
  for (const r of results as { entry?: string; exit?: string; prices?: { EUR?: Record<string, unknown> } }[]) {
    const eur = r.prices?.EUR;
    if (!r.entry || !r.exit || !eur) continue;
    const prices = ["category_IA", "category_I", "category_II", "category_III", "category_IV"].map((k) => eur[k]);
    if (!prices.every((p) => typeof p === "number" && Number.isFinite(p) && p >= 0)) continue;
    const from = stationName(r.entry);
    const to = stationName(r.exit);
    out.set(`${from}|${to}`, { from, to, prices: prices as TollPrices });
  }
  return [...out.values()].sort((a, b) => a.from.localeCompare(b.from, "hr") || a.to.localeCompare(b.to, "hr"));
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[^a-z0-9]/g, "");

/** Shortest distance along the mapped motorways between two toll stations, or null when either is not on the map. */
export function distances(network: Network): (from: string, to: string) => number | null {
  const edges = new Map<string, Map<string, number>>();
  const add = (a: string, b: string, km: number) => {
    const m = edges.get(a) ?? edges.set(a, new Map()).get(a)!;
    m.set(b, Math.min(km, m.get(b) ?? Infinity));
  };
  for (const { properties: p } of network.features) {
    if (p.composite) continue;
    const a = fold(p.fromJunction);
    const b = fold(p.toJunction);
    add(a, b, p.lengthKm);
    add(b, a, p.lengthKm);
  }
  const cache = new Map<string, Map<string, number>>();
  const from1 = (start: string) => {
    const dist = new Map([[start, 0]]);
    const open = new Set([start]);
    while (open.size) {
      const u = [...open].reduce((x, y) => (dist.get(y)! < dist.get(x)! ? y : x));
      open.delete(u);
      for (const [v, km] of edges.get(u) ?? []) {
        const d = dist.get(u)! + km;
        if (d < (dist.get(v) ?? Infinity)) {
          dist.set(v, d);
          open.add(v);
        }
      }
    }
    return dist;
  };
  const key = (station: string) => fold(JUNCTION_OF[station] ?? station);
  return (from, to) => {
    const a = key(from);
    const b = key(to);
    if (a === b || !edges.has(a) || !edges.has(b)) return null;
    if (!cache.has(a)) cache.set(a, from1(a));
    const d = cache.get(a)!.get(b);
    return d === undefined ? null : Math.round(d * 10) / 10;
  };
}

export async function fetchTolls(fetchFn: typeof fetch = fetch): Promise<unknown> {
  const res = await fetchFn(TOLL_URL, {
    headers: { accept: "application/json", authorization: `Bearer ${PUBLIC_TOKEN}` },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`tolls: HTTP ${res.status}`);
  return res.json();
}

const samePrices = (a: TollPrices, b: TollPrices) => a.every((v, i) => v === b[i]);

/** Checks the price list about once a day. On any problem the last good list stays published. */
export async function updateTolls(o: { pub: Store; now: Date; network: Network | null; fetchJson?: () => Promise<unknown> }): Promise<string> {
  const { pub, now, network } = o;
  const prev = await getJson<TollFile>(pub, "tolls.json");
  if (prev && now.getTime() - Date.parse(prev.checkedAtUtc) < CHECK_EVERY_MS) return "checked recently";

  const rows = parseTolls(await (o.fetchJson ?? fetchTolls)());
  const min = Math.max(MIN_ROWS, prev ? prev.rows.length * MIN_SHARE_OF_PREVIOUS : 0);
  if (rows.length < min) throw new Error(`tolls: only ${rows.length} rows, keeping the previous list`);

  const nowUtc = now.toISOString();
  const changed: TollHistoryFile["changes"][number]["rows"] = [];
  if (prev) {
    const before = new Map(prev.rows.map(([f, t, p]) => [`${prev.stations[f]}|${prev.stations[t]}`, p]));
    for (const r of rows) {
      const k = `${r.from}|${r.to}`;
      const b = before.get(k) ?? null;
      if (!b || !samePrices(b, r.prices)) changed.push({ from: r.from, to: r.to, before: b, after: r.prices });
      before.delete(k);
    }
    for (const [k, b] of before) {
      const [from, to] = k.split("|") as [string, string];
      changed.push({ from, to, before: b, after: null });
    }
  }

  // History first: if the second write fails, the next run sees the same change again rather than losing it.
  const history = (await getJson<TollHistoryFile>(pub, "tolls-history.json")) ?? { version: 1, sinceUtc: nowUtc, changes: [] };
  if (changed.length) history.changes.unshift({ atUtc: nowUtc, rows: changed });
  if (changed.length || !prev) await putJson(pub, "tolls-history.json", history);

  const stations = [...new Set(rows.flatMap((r) => [r.from, r.to]))].sort((a, b) => a.localeCompare(b, "hr"));
  const index = new Map(stations.map((s, i) => [s, i]));
  const km = network ? distances(network) : () => null;
  const file: TollFile = {
    version: 1,
    checkedAtUtc: nowUtc,
    changedAtUtc: !prev || changed.length ? nowUtc : prev.changedAtUtc,
    stations,
    rows: rows.map((r) => [index.get(r.from)!, index.get(r.to)!, r.prices, km(r.from, r.to)]),
  };
  await putJson(pub, "tolls.json", file);
  return `${rows.length} pairs, ${stations.length} stations, ${changed.length} changed`;
}
