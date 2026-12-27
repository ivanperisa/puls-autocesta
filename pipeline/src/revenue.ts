import { isFreeRoad, quantile, type RevenueDay, type RevenueFile, type TollFile } from "@puls/shared";
import type { SegmentFeature } from "./network";

/** Prices include 25 % VAT, which is not HAC's income. */
export const VAT = 1.25;
/** A day needs this many counted hours per stretch; the rest is scaled up. */
export const MIN_HOURS = 20;

/** Price list names of junctions that are called something else on the map. */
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
};
/** Barriers with one price for everyone who passes, and the stretch they stand on. */
const BARRIERS: Record<string, string> = { "BREGANA|SAMOBOR": "Bregana", "SLOVENIJA|RUPA": "Rupa" };

/** EUR with VAT for one light and one long vehicle driving the stretch. */
export type SegmentToll = { light: number; heavy: number };

const key = (s: string) =>
  s
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[^a-z0-9]/g, "");

/**
 * Share of the toll that belongs to each stretch. HAC's prices add up along the road, so a stretch is worth
 * what a trip gets dearer by including it. Stretches without a toll are left out.
 */
export function segmentTolls(features: readonly SegmentFeature[], tolls: TollFile, now: Date = new Date()): Map<string, SegmentToll> {
  const stationIndex = new Map(tolls.stations.map((s, i) => [key(s), i]));
  const station = (junction: string) => stationIndex.get(key(STATIONS[junction] ?? junction));
  const price = new Map<number, Map<number, SegmentToll>>();
  for (const [a, b, p] of tolls.rows) {
    // Counters only tell long vehicles apart: long = mean of classes III and IV, the rest class I.
    (price.get(a) ?? price.set(a, new Map()).get(a)!).set(b, { light: p[1], heavy: (p[3] + p[4]) / 2 });
  }

  /** Mean price difference over many trips, so rounding to 10 cents cancels out. */
  const between = (a: number, b: number): SegmentToll | null => {
    const direct = price.get(a)?.get(b);
    if (!direct) return null;
    const sum = { light: direct.light, heavy: direct.heavy };
    let n = 1;
    for (const [x, viaA] of price.get(a)!) {
      const viaB = price.get(b)?.get(x);
      if (x === b || x === a || !viaB) continue;
      const d = viaA.light - viaB.light;
      if (Math.abs(d - direct.light) > 0.25) continue; // x is not beyond b
      sum.light += d;
      sum.heavy += viaA.heavy - viaB.heavy;
      n++;
    }
    return { light: sum.light / n, heavy: sum.heavy / n };
  };

  const list = features.filter((f) => !f.properties.composite);
  const out = new Map<string, SegmentFeature[]>();
  const into = new Map<string, SegmentFeature[]>();
  for (const f of list) {
    const { fromJunction: a, toJunction: b } = f.properties;
    (out.get(a) ?? out.set(a, []).get(a)!).push(f);
    (into.get(b) ?? into.set(b, []).get(b)!).push(f);
  }
  /** Nearest junction with a toll station, going on from `start` (not back to `avoid`). */
  const nearest = (start: string, avoid: string, forward: boolean): { station: number; km: number } | null => {
    const km = new Map([[start, 0]]);
    const open = new Set([start]);
    while (open.size) {
      const u = [...open].reduce((x, y) => (km.get(y)! < km.get(x)! ? y : x));
      open.delete(u);
      const s = station(u);
      if (s !== undefined) return { station: s, km: km.get(u)! };
      for (const f of (forward ? out : into).get(u) ?? []) {
        const v = forward ? f.properties.toJunction : f.properties.fromJunction;
        const d = km.get(u)! + f.properties.lengthKm;
        if (v !== avoid && d < (km.get(v) ?? Infinity)) {
          km.set(v, d);
          open.add(v);
        }
      }
    }
    return null;
  };

  const result = new Map<string, SegmentToll>();
  for (const f of list) {
    const { fromJunction: from, toJunction: to, lengthKm } = f.properties;
    if (isFreeRoad(f.properties.road, now)) continue;
    const barrier = BARRIERS[`${from}|${to}`] ?? BARRIERS[`${to}|${from}`];
    if (barrier) {
      const i = stationIndex.get(key(barrier));
      const p = i === undefined ? undefined : price.get(i)?.get(i);
      if (p) result.set(f.id, p);
      continue;
    }
    const a = nearest(from, to, false);
    const b = nearest(to, from, true);
    if (!a || !b || a.station === b.station) continue;
    const p = between(a.station, b.station);
    if (!p) continue;
    const share = lengthKm / (a.km + lengthKm + b.km);
    result.set(f.id, { light: p.light * share, heavy: p.heavy * share });
  }
  return result;
}

/** One stretch on one day: [EUR without VAT, part from long vehicles, vehicles]. Null hours are scaled up. */
export type SegmentRevenue = [eur: number, heavyEur: number, vehicles: number];

export type HourCount = { vehiclesPerHour: number | null; heavyVehicleShare: number | null };

/** `usualHeavy` stands in where the counter does not measure vehicle length. */
export function segmentRevenue(hours: readonly HourCount[], toll: SegmentToll, usualHeavy: number): SegmentRevenue {
  let light = 0;
  let heavy = 0;
  for (const h of hours) {
    if (h.vehiclesPerHour === null) continue;
    const share = h.heavyVehicleShare ?? usualHeavy;
    light += h.vehiclesPerHour * (1 - share);
    heavy += h.vehiclesPerHour * share;
  }
  const heavyEur = (heavy * toll.heavy) / VAT;
  return [(light * toll.light) / VAT + heavyEur, heavyEur, light + heavy];
}

/** A counter that sees this many times more long vehicles than those around it measures length wrong. */
const LENGTH_OFF = { share: 0.15, ratio: 2.5, around: 2 };

/**
 * Stretches whose share of long vehicles cannot be right: trucks do not appear on one stretch and vanish on the next.
 * Compared over all loaded days with up to two stretches on each side, same road and direction.
 */
export function badLengthCounters(features: readonly SegmentFeature[], rows: (id: string) => Iterable<HourCount>): string[] {
  const chains = new Map<string, { id: string; at: number; share: number }[]>();
  for (const f of features) {
    let heavy = 0;
    let all = 0;
    for (const r of rows(f.id)) {
      if (r.vehiclesPerHour === null || r.heavyVehicleShare === null) continue;
      heavy += r.vehiclesPerHour * r.heavyVehicleShare;
      all += r.vehiclesPerHour;
    }
    if (all === 0) continue;
    const { road, direction, fromM, toM } = f.properties;
    const k = `${road}|${direction}`;
    (chains.get(k) ?? chains.set(k, []).get(k)!).push({ id: f.id, at: Math.min(fromM, toM), share: heavy / all });
  }
  return [...chains.values()].flatMap((chain) => {
    chain.sort((a, b) => a.at - b.at);
    return chain
      .filter((s, i) => {
        const near = [...chain.slice(Math.max(0, i - LENGTH_OFF.around), i), ...chain.slice(i + 1, i + 1 + LENGTH_OFF.around)].map((x) => x.share);
        return near.length >= 2 && s.share >= LENGTH_OFF.share && s.share > LENGTH_OFF.ratio * quantile(near, 0.5)!;
      })
      .map((s) => s.id);
  });
}

/** Kept in raw, so past days keep the prices and the counts of their time. */
export type RevenueStore = { version: 1; days: Record<string, Record<string, SegmentRevenue>> };

type DayResult = { day: RevenueDay; segments: { id: string; road: string; km: number; eur: number; vehicles: number | null; filled: boolean }[] };

/**
 * Adds the stretches without counts: between two counted ones on the same road and direction, or right next to one.
 * Traffic there is taken from those neighbours. Longer gaps at the end of a road stay out.
 */
export function revenueDay(date: string, counted: Record<string, SegmentRevenue>, features: readonly SegmentFeature[], tolls: Map<string, SegmentToll>): DayResult {
  const chains = new Map<string, SegmentFeature[]>();
  for (const f of features) {
    if (!tolls.has(f.id)) continue;
    const k = `${f.properties.road}|${f.properties.direction}`;
    (chains.get(k) ?? chains.set(k, []).get(k)!).push(f);
  }
  const segments: DayResult["segments"] = [];
  let heavyEur = 0;
  for (const chain of chains.values()) {
    chain.sort((a, b) => Math.min(a.properties.fromM, a.properties.toM) - Math.min(b.properties.fromM, b.properties.toM));
    chain.forEach((f, i) => {
      const { road, lengthKm: km } = f.properties;
      const own = counted[f.id];
      if (own) {
        heavyEur += own[1];
        segments.push({ id: f.id, road, km, eur: own[0], vehicles: own[2], filled: false });
        return;
      }
      let l = i - 1;
      while (l >= 0 && !counted[chain[l]!.id]) l--;
      let r = i + 1;
      while (r < chain.length && !counted[chain[r]!.id]) r++;
      const near = l >= 0 && r < chain.length ? [chain[l]!, chain[r]!] : l === i - 1 && l >= 0 ? [chain[l]!] : r === i + 1 && r < chain.length ? [chain[r]!] : [];
      if (near.length === 0) return;
      // Revenue in the neighbours per euro of light-vehicle price, applied to this stretch's price.
      const mean = (part: 0 | 1) => near.reduce((s, n) => s + counted[n.id]![part] / tolls.get(n.id)!.light, 0) / near.length;
      const price = tolls.get(f.id)!.light;
      heavyEur += mean(1) * price;
      segments.push({ id: f.id, road, km, eur: mean(0) * price, vehicles: null, filled: true });
    });
  }
  const sum = (xs: DayResult["segments"], pick: (s: DayResult["segments"][number]) => number) => xs.reduce((a, s) => a + pick(s), 0);
  return {
    day: {
      date,
      eur: Math.round(sum(segments, (s) => s.eur)),
      heavyEur: Math.round(heavyEur),
      filledEur: Math.round(sum(segments.filter((s) => s.filled), (s) => s.eur)),
      km: Math.round(sum(segments, (s) => s.km)),
    },
    segments,
  };
}

export function revenueFile(o: {
  now: Date;
  store: RevenueStore;
  features: readonly SegmentFeature[];
  tolls: Map<string, SegmentToll>;
  today: RevenueFile["today"];
}): RevenueFile {
  const { store, features, tolls } = o;
  const results = Object.keys(store.days)
    .sort()
    .map((d) => revenueDay(d, store.days[d]!, features, tolls))
    .filter((r) => r.segments.length > 0);
  const last = results.at(-1);
  const tolled = features.filter((f) => tolls.has(f.id));
  const kmOf = (fs: readonly SegmentFeature[]) => Math.round(fs.reduce((a, f) => a + f.properties.lengthKm, 0));
  const roads = [...new Set(tolled.map((f) => f.properties.road))].map((road) => {
    const s = last?.segments.filter((x) => x.road === road) ?? [];
    return {
      road,
      eur: Math.round(s.reduce((a, x) => a + x.eur, 0)),
      km: Math.round(s.reduce((a, x) => a + x.km, 0)),
      tollKm: kmOf(tolled.filter((f) => f.properties.road === road)),
    };
  });
  return {
    version: 1,
    generatedAtUtc: o.now.toISOString(),
    tollKm: kmOf(tolled),
    date: last?.day.date ?? null,
    segments: (last?.segments ?? [])
      .map((s) => ({ id: s.id, eur: Math.round(s.eur), vehicles: s.vehicles === null ? null : Math.round(s.vehicles), filled: s.filled }))
      .sort((a, b) => b.eur - a.eur),
    roads: roads.sort((a, b) => b.eur - a.eur || b.tollKm - a.tollKm),
    days: results.map((r) => r.day).slice(-400),
    today: o.today,
  };
}
