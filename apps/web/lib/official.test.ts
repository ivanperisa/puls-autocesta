import { expect, it } from "vitest";
import { MONTHS, ROADS_2025, YEARS } from "./official";

const total = (y: number) => YEARS.find((x) => x.year === y)!.eur;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

it("adds up to HAC's yearly totals", () => {
  for (const y of [2024, 2025]) expect(sum(MONTHS[y]!)).toBeCloseTo(total(y), 1);
  expect(sum(ROADS_2025.map((r) => r.eur))).toBeCloseTo(total(2025), 1);
});
