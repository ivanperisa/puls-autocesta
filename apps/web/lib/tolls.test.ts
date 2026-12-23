import type { TollFile } from "@puls/shared";
import { expect, it } from "vitest";
import { buildFares, exitsBetween } from "./tolls";

const p = (eur: number) => [0, eur, 0, 0, 0] as const;
const rows: [string, string, number, number | null][] = [
  ["Zagreb", "Bosiljevo", 4.3, 63], ["Zagreb", "Split", 26.4, 379], ["Zagreb", "Zadar", 17, 250], ["Zagreb", "Rijeka", 10.1, null], ["Zagreb", "Delnice", 7.4, 109],
  ["Bosiljevo", "Split", 22.1, 316], ["Zadar", "Split", 9.4, 129], ["Delnice", "Split", 25.2, 362], ["Bosiljevo", "Rijeka", 5.8, null], ["Delnice", "Rijeka", 2.7, null], ["Zadar", "Rijeka", 18, null],
];
const stations = [...new Set(rows.flatMap((r) => [r[0], r[1]]))];
const fares = buildFares({ stations, rows: rows.map(([a, b, e, km]) => [stations.indexOf(a), stations.indexOf(b), p(e), km]) } as unknown as TollFile);

it("lists exits on the way in driving order, without the other branch", () => {
  expect(exitsBetween(fares, "Zagreb", "Split").map((x) => x.name)).toEqual(["Bosiljevo", "Zadar"]);
});

it("works where the list has no distance", () => {
  expect(exitsBetween(fares, "Zagreb", "Rijeka").map((x) => x.name)).toEqual(["Bosiljevo", "Delnice"]);
});
