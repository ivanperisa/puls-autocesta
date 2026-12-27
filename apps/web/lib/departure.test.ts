import { describe, expect, it } from "vitest";
import type { DayFile } from "@puls/shared";
import type { Segment } from "./data";
import { departures, driveOn } from "./departure";
import { parseTrips } from "./trips";

const leg = (id: string, km: number) => ({ id, properties: { lengthKm: km } }) as unknown as Segment;
const day = (speed: Record<string, (number | null)[]>): DayFile => ({ version: 1, date: "2026-01-01", hoursUtc: Array(24).fill("x"), vph: {}, speed });
const row = (v: number, at: Record<number, number | null> = {}) => Array.from({ length: 24 }, (_, i) => (i in at ? at[i]! : v));

describe("driveOn", () => {
  const legs = [leg("a", 100), leg("b", 100)];
  it("meets each stretch at the hour it gets there", () => {
    const d = day({ a: row(100), b: row(100, { 9: 50 }) });
    expect(driveOn(d, legs, 8)).toBeCloseTo(3 * 3600); // reaches b at nine
    expect(driveOn(d, legs, 9)).toBeCloseTo(2 * 3600);
  });
  it("does not take slow trucks at night for a jam", () => {
    const d = { ...day({ a: row(100, { 3: 80, 17: 80 }) }), vph: { a: row(1000, { 3: 40 }) } };
    expect(driveOn(d, [leg("a", 100)], 3)).toBeCloseTo(3600);
    expect(driveOn(d, [leg("a", 100)], 17)).toBeCloseTo(4500);
  });
  it("fills one silent hour from the day, but not a silent road", () => {
    expect(driveOn(day({ a: row(100, { 8: null }), b: row(100) }), legs, 8)).toBeCloseTo(2 * 3600);
    expect(driveOn(day({}), legs, 8)).toBeNull();
  });
});

describe("departures", () => {
  it("names the best and the worst hour once there are enough days", () => {
    const d = day({ a: row(100, { 3: 125, 17: 40 }) });
    expect(departures([d, d], [leg("a", 100)])).toBeNull();
    expect(departures([d, d, d], [leg("a", 100)])).toMatchObject({ days: 3, best: 3, worst: 17 });
  });
});

describe("parseTrips", () => {
  it("survives anything in storage", () => {
    expect(parseTrips(null)).toEqual([]);
    expect(parseTrips("{oops")).toEqual([]);
    expect(parseTrips('[{"od":"Zagreb","do":"Split"},{"od":1},null]')).toEqual([{ od: "Zagreb", do: "Split" }]);
  });
});
