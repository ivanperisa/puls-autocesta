import { expect, it } from "vitest";
import { minutes, servicesOn, splitCsv, type Service } from "./gtfs";
import { dashed, lineNumber, softCase, toLonLat } from "./transit";

it("splits quoted fields", () => {
  expect(splitCsv('1,"Trg, sjever","a ""b""",')).toEqual(["1", "Trg, sjever", 'a "b"', ""]);
});

it("keeps times after midnight on the day the trip began", () => {
  expect(minutes("25:10:00")).toBe(1510);
  expect(minutes("")).toBeNull();
});

it("follows weekdays, the period and exceptions", () => {
  const workdays: Service = { days: [true, true, true, true, true, false, false], from: "20261201", to: "20261231" };
  const calendar = new Map([["wd", workdays]]);
  const exceptions = new Map([["20261225", new Map([["wd", false], ["holiday", true]])]]);
  const on = (d: string) => [...servicesOn(d, calendar, exceptions)];
  expect(on("2026-12-28")).toEqual(["wd"]);
  expect(on("2026-12-27")).toEqual([]);
  expect(on("2026-12-25")).toEqual(["holiday"]);
  expect(on("2027-01-04")).toEqual([]);
});

it("turns the national grid into degrees", () => {
  // Garage Gorica stands south of Zagreb's ring of Vukovarska street.
  const [lon, lat] = toLonLat([460941.52, 5074934.15], 3765);
  expect(lon).toBeCloseTo(15.996, 2);
  expect(lat).toBeCloseTo(45.814, 2);
});

it("softens names in capitals", () => {
  expect(softCase("BUS KOL.-MONTE MAGNO")).toBe("Bus Kol.-Monte Magno");
  expect(softCase("ŠIJANA")).toBe("Šijana");
});

it("reads line numbers and names", () => {
  expect(lineNumber("4 Rožen Breg VIA D.Rečica")).toBe("4");
  expect(lineNumber("268")).toBeNull();
  expect(dashed("Prečko-Park Maksimir")).toBe("Prečko – Park Maksimir");
  expect(dashed("Korzo -Turanj - Kamensko")).toBe("Korzo – Turanj – Kamensko");
  expect(dashed("Mio - Čepin 3-4")).toBe("Mio – Čepin 3-4");
});
