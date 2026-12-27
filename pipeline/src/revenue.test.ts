import { describe, expect, it } from "vitest";
import type { TollFile, TollPrices } from "@puls/shared";
import type { SegmentFeature } from "./network";
import { badLengthCounters, revenueDay, revenueFile, segmentRevenue, segmentTolls, type SegmentRevenue } from "./revenue";

const seg = (from: string, to: string, fromM: number, km: number, road = "A1") =>
  ({
    type: "Feature",
    id: `${from}-${to}`,
    geometry: { type: "LineString", coordinates: [] },
    properties: { id: `${from}-${to}`, road, fromJunction: from, toJunction: to, direction: "increasing", fromM, toM: fromM + km * 1000, lengthKm: km, composite: false },
  }) as unknown as SegmentFeature;

const prices = (light: number): TollPrices => [light / 2, light, light * 1.5, light * 2, light * 3];
/** Stations P, Q, S, T; the junction "FORK" between Q and S has none; "Z" is before the first toll plaza. */
const STATIONS = ["P", "Q", "S", "T", "Rupa"];
const at = [0, 1, 3, 4];
const tolls: TollFile = {
  version: 1,
  checkedAtUtc: "",
  changedAtUtc: "",
  stations: STATIONS,
  rows: [...at.flatMap((a, i) => at.flatMap((b, j) => (i === j ? [] : [[i, j, prices(Math.abs(a - b)), null] as TollFile["rows"][number]]))), [4, 4, prices(1), null]],
};
const road = [seg("Z", "P", 0, 5), seg("P", "Q", 5000, 10), seg("Q", "FORK", 15000, 15), seg("FORK", "S", 30000, 5), seg("S", "T", 35000, 10)];
const features = [...road, seg("SLOVENIJA", "RUPA", 0, 2, "A7")];

describe("segmentTolls", () => {
  const t = segmentTolls(features, tolls);
  it("gives each stretch its part of the price", () => {
    expect(t.get("P-Q")).toEqual({ light: 1, heavy: 2.5 });
    expect(t.get("S-T")!.light).toBeCloseTo(1);
  });
  it("splits by length where a junction has no station", () => {
    expect(t.get("Q-FORK")!.light).toBeCloseTo(1.5);
    expect(t.get("FORK-S")!.light).toBeCloseTo(0.5);
  });
  it("counts the A11 only once its toll is back", () => {
    const a11 = [seg("P", "Q", 0, 10, "A11")];
    expect(segmentTolls(a11, tolls, new Date("2027-06-30T12:00:00Z")).size).toBe(0);
    expect(segmentTolls(a11, tolls, new Date("2027-07-01T12:00:00Z")).size).toBe(1);
  });
  it("leaves out free stretches and puts barrier prices on their stretch", () => {
    expect(t.has("Z-P")).toBe(false);
    expect(t.get("SLOVENIJA-RUPA")!.light).toBe(1);
  });
});

describe("segmentRevenue", () => {
  it("prices long vehicles separately, without VAT", () => {
    const hours = [
      { vehiclesPerHour: 100, heavyVehicleShare: 0.2 },
      { vehiclesPerHour: 100, heavyVehicleShare: null },
      { vehiclesPerHour: null, heavyVehicleShare: null },
    ];
    const [eur, heavy, vehicles] = segmentRevenue(hours, { light: 1.25, heavy: 2.5 }, 0.1);
    expect(vehicles).toBe(200);
    expect(heavy).toBeCloseTo(60);
    expect(eur).toBeCloseTo(170 + 60);
  });
});

describe("revenueDay", () => {
  const t = segmentTolls(features, tolls);
  const c = (eur: number): SegmentRevenue => [eur, eur / 2, 100];
  it("fills a gap from both neighbours in proportion to the price", () => {
    const { day, segments } = revenueDay("2026-01-01", { "P-Q": c(100), "S-T": c(200) }, features, t);
    expect(segments.find((s) => s.id === "Q-FORK")).toMatchObject({ filled: true, vehicles: null });
    expect(day.eur).toBe(300 + 300); // 150 per euro of price × 2 euros
    expect(day.filledEur).toBe(300);
    expect(day.heavyEur).toBe(300);
    expect(day.km).toBe(40);
  });
  it("does not stretch one counter over a long silent end", () => {
    const { segments } = revenueDay("2026-01-01", { "P-Q": c(100) }, features, t);
    expect(segments.map((s) => s.id)).toEqual(["P-Q", "Q-FORK"]);
  });
  it("reports the last day by road, with uncovered km", () => {
    const f = revenueFile({ now: new Date(0), store: { version: 1, days: { "2026-01-01": { "P-Q": c(1) }, "2026-01-02": { "P-Q": c(100), "S-T": c(200) } } }, features, tolls: t, today: null });
    expect(f.date).toBe("2026-01-02");
    expect(f.days).toHaveLength(2);
    expect(f.roads).toEqual([{ road: "A1", eur: 600, km: 40, tollKm: 40 }, { road: "A7", eur: 0, km: 0, tollKm: 2 }]);
  });
});

describe("badLengthCounters", () => {
  const chain = ["A", "B", "C", "D"].map((id, i) => ({ id, properties: { road: "A1", direction: "increasing", fromM: i * 1000, toM: (i + 1) * 1000 } })) as unknown as SegmentFeature[];
  const find = (shares: (number | null)[]) => badLengthCounters(chain, (id) => [{ vehiclesPerHour: 100, heavyVehicleShare: shares["ABCD".indexOf(id)]! }]);
  it("names a counter far above both sides", () => expect(find([0.1, 0.7, 0.1, 0.12])).toEqual(["B"]));
  it("leaves a truck road and ordinary differences alone", () => {
    expect(find([0.3, 0.35, 0.4, 0.3])).toEqual([]);
    expect(find([0.01, 0.1, 0.01, 0.01])).toEqual([]);
  });
  it("needs two neighbours", () => expect(find([0.1, 0.7, null, null])).toEqual([]));
});
