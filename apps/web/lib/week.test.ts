import type { DayFile } from "@puls/shared";
import { expect, it } from "vitest";
import type { Segment } from "./data";
import { weekOf } from "./week";

const seg = (id: string, road = "A1") => ({ id, properties: { road, lengthKm: 10 } }) as unknown as Segment;
const hours = (date: string) => Array.from({ length: 24 }, (_, i) => new Date(Date.parse(`${date}T00:00:00Z`) - 3600_000 + i * 3600_000).toISOString());
const day = (date: string, speed: Record<string, number[]>): DayFile => ({ version: 1, date, hoursUtc: hours(date), speed, vph: Object.fromEntries(Object.keys(speed).map((k) => [k, Array(24).fill(1000)])) });
const free = Array(24).fill(120) as number[];
const jam = free.map((v, h) => (h >= 15 && h < 18 ? 30 : v));

it("finds a jam, its hours and what it cost", () => {
  const w = weekOf([day("2026-12-26", { a: jam, b: jam }), day("2026-12-27", { a: free, b: free })], [seg("a"), seg("b")]);
  // The neighbour stands in the same queue.
  expect(w.jams).toEqual([{ id: "a", date: "2026-12-26", from: 15, to: 18, slowest: 30, lostH: expect.closeTo(3 * 1000 * 10 * (1 / 30 - 1 / 120), 6) }]);
  expect(w.days[0]).toEqual({ date: "2026-12-26", km: 480_000 });
});

it("does not call a slow town motorway a jam", () => {
  expect(weekOf([day("2026-12-26", { a: Array(24).fill(60) as number[] }), day("2026-12-27", { a: Array(24).fill(60) as number[] })], [seg("a")]).jams).toEqual([]);
});
