import { expect, it } from "vitest";
import type { DayFile } from "@puls/shared";
import type { Segment } from "./data";
import { daySummary } from "./day";

const seg = (id: string, lengthKm: number) => ({ id, properties: { lengthKm } }) as unknown as Segment;
const day: DayFile = { version: 1, date: "2026-12-23", hoursUtc: ["a", "b", "c"], vph: { x: [100, 200, null], y: [null, 100, null] }, speed: { x: [100, 120, null], y: [null, null, null] } };

it("weighs segments by length and skips hours nobody counted", () => {
  const s = daySummary(day, [seg("x", 10), seg("y", 30)])!;
  expect(s.hours).toEqual([{ h: "a", vph: 100 }, { h: "b", vph: 125 }]);
  expect(s.km).toBe(1000 + 2000 + 3000);
  expect(s.speed).toBeCloseTo((100 * 1000 + 120 * 2000) / 3000);
  expect(s.peak!.h).toBe("b");
  expect(daySummary(day, [seg("z", 1)])).toBeNull();
});
