import { expect, it } from "vitest";
import type { StateDayFile } from "@puls/shared";
import { busiestRoads, changes, siteDays, slowdowns, totalChange } from "./statestats";

const sites = ["a", "b", "c"].map((id) => ({ id, site: { lon: 15, lat: 45, near: id, road: id === "c" ? "D1" : "D8", lanes: [] } }));
const day = (k: number): StateDayFile => ({
  version: 1,
  date: "2026-12-27",
  hoursUtc: ["h0", "h1", "h2", "h3"],
  sites: { a: { vph: [1000 * k, 2000 * k, 3000 * k, null], speed: [80, 40, 60, null] }, b: { vph: [100, 10, 100, null], speed: [70, 10, 68, null] }, c: { vph: [null, null, null, null], speed: [null, null, null, null] } },
});

it("adds up a day that is still running", () => {
  const rows = siteDays(day(1), sites);
  expect(rows.map((r) => r.vehicles)).toEqual([6000, 210, null]);
  expect(busiestRoads(rows)).toEqual([{ road: "D8", site: sites[0]!.site, value: 6000 }]);
});

it("finds the slowest hour, but not on an empty road", () => {
  expect(slowdowns(day(1), sites, { a: 80, b: 72 })).toEqual([{ id: "a", speed: 40, ratio: 0.5, h: "h1" }]);
});

it("compares the same hours of two days", () => {
  expect(totalChange(day(2), day(1), sites)).toBeCloseTo(12210 / 6210 - 1);
  expect(changes(day(1.5), day(1), sites)).toEqual([{ id: "a", value: 0.5 }]);
});
