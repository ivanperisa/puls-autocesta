import { expect, it } from "vitest";
import type { StateNetworkFile, StateNowFile } from "@puls/shared";
import { alongRoad, searchState, siteValues, stateColour } from "./stateroads";

const site = (lon: number, lat: number, near: string, lane: string) => ({ lon, lat, near, road: "D8", lanes: [lane] });
const network: StateNetworkFile = { version: 1, roads: { D8: [], D80: [], D1: [] }, sites: { s: site(18, 42.6, "Dubrovnik", "L1"), n: site(14.4, 45.3, "Rijeka", "L2"), m: site(16.7, 43.4, "Omiš", "L3") } };
const now = { sites: { s: [300, 50, 60], n: [10, 20, 60], m: [40, 58, 60] }, measuredAtUtc: null } as unknown as StateNowFile;
const at = Date.parse("2026-12-27T21:00:00Z");
const lane = (ID: string, FlowVehiclesPerHour: number, SpeedAvgKMPerHour: number, UpdatedTS = "2026-12-27T20:55:00+00:00") => ({ properties: { ID, FlowVehiclesPerHour, SpeedAvgKMPerHour, UpdatedTS } });

it("prefers fresh readings, but judges quiet roads by the hour", () => {
  const { sites, live } = siteValues(network, now, { features: [lane("L1", 600, 30), lane("L3", 12, 20), lane("L2", 900, 10, "2026-12-26T20:55:00+00:00")] }, at);
  const by = Object.fromEntries(sites.map((s) => [s.id, s]));
  expect(live).toBe(true);
  expect(by.s).toMatchObject({ vph: 600, speed: 30, ratio: 0.5 });
  expect(by.m).toMatchObject({ vph: 12, speed: 20, ratio: 58 / 60 });
  // Too few vehicles all hour: no colour. Yesterday's reading does not count.
  expect(by.n).toMatchObject({ vph: 10, ratio: null });
  expect(stateColour("speed", by.n!)).toBe("#9aa3ab");
});

it("ignores the error code 255", () => {
  expect(siteValues(network, null, { features: [lane("L1", 600, 255)] }, at).sites[0]).toMatchObject({ vph: 600, speed: null });
});

it("lists counters along the road from north to south", () => {
  expect(alongRoad(siteValues(network, now, null, at).sites, "D8").map((s) => s.site.near)).toEqual(["Rijeka", "Omiš", "Dubrovnik"]);
});

it("finds roads by number and counters by place, without accents", () => {
  const data = { network, sites: siteValues(network, now, null, at).sites };
  expect(searchState(data, "dc8").roads).toEqual(["D8", "D80"]);
  expect(searchState(data, "omis").sites.map((s) => s.id)).toEqual(["m"]);
});

it("never shows a time that has not come yet", () => {
  expect(siteValues(network, now, { features: [lane("L1", 600, 50, "2026-12-27T21:15:00+00:00")] }, at).measuredAtUtc).toBe("2026-12-27T21:00:00.000Z");
});
