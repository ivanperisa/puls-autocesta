import { expect, it } from "vitest";
import { offeredStations, stationOptions } from "./tolls";

const places = [
  { name: "Zagreb", nodes: ["LUČKO"], roads: ["A1"], off: false },
  { name: "Dubrovnik", nodes: ["PLOČE"], roads: ["A1"], off: true },
  { name: "Ploče", nodes: ["PLOČE"], roads: ["A1"], off: false },
];
const options = stationOptions(["Karamatići", "Split", "Zagreb", "Zadar"], places, (s) => s[0] + s.slice(1).toLowerCase());

it("offers the usual towns first and a few matches while typing", () => {
  expect(offeredStations(options, null).map((o) => o.name)).toEqual(["Zagreb", "Split", "Zadar", "Dubrovnik"]);
  expect(offeredStations(options, "za").map((o) => o.name)).toEqual(["Zagreb", "Zadar"]);
  expect(offeredStations(options, "dubr")[0]).toMatchObject({ station: "Karamatići", off: true });
  expect(options.find((o) => o.name === "Zagreb")!.roads).toEqual(["A1"]);
});
