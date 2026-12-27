import { describe, expect, it } from "vitest";
import { siteTraffic, utcHoursOfLocalDate, vehiclesOf, type CounterReading, type RoadReport } from "@puls/shared";
import type { OsmWay } from "./geometry";
import { buildStateNetwork, freeSpeeds, stateDays, stateHistory, stateHours, stateReports, stateWeather } from "./stateroads";

const way = (id: number, ref: string, nodes: number[], lons: number[]): OsmWay => ({ type: "way", id, nodes, geometry: lons.map((lon) => ({ lat: 45, lon })), tags: { ref } });
const net = buildStateNetwork(
  [way(1, "DC8", [1, 2], [15, 15.05]), way(2, "D8;D66", [3, 2], [15.1, 15.05]), way(3, "Ž5", [9, 10], [15, 15.1])],
  [
    { type: "node", id: 1, lat: 45.001, lon: 15.02, tags: { name: "Selo", place: "village" } },
    { type: "node", id: 2, lat: 45.01, lon: 15.02, tags: { name: "Grad", place: "town" } },
  ],
  [["COUNTER:KARL:4003-11", 15.02, 45], ["COUNTER:KARL:4003-21", 15.021, 45], ["PELJ:1", 15.08, 45.0001], ["PELJ:2", 15.0801, 45.0002]].map(([id, lon, lat]) => ({ id: id as string, position: { lon: lon as number, lat: lat as number } })),
);
const r = (siteId: string, vehicleFlowPerHour: number | null, averageSpeedKmh: number | null): CounterReading => ({ siteId, measuredAtUtc: "2026-12-27T21:00:00.000Z", vehicleFlowPerHour, averageSpeedKmh, flowPeriodSeconds: 300, heavyVehicleShare: null });

describe("network", () => {
  it("joins the pieces of a road and the lanes of a counter", () => {
    expect(net.roads.D8).toHaveLength(1);
    expect(net.roads.D8![0]!.map((c) => c[0]).sort()).toEqual([15, 15.1]);
    expect(Object.values(net.sites).map((s) => s.lanes.length)).toEqual([2, 2]);
    expect(net.sites["4003"]).toMatchObject({ road: "D8", near: "Grad" });
  });
});

describe("traffic", () => {
  it("adds the directions and weighs the speed by flow; a silent lane leaves no number of vehicles", () => {
    expect(siteTraffic(net, [r("COUNTER:KARL:4003-11", 300, 80), r("COUNTER:KARL:4003-21", 100, 40)]).get("4003")).toEqual({ vph: 400, speed: 70 });
    expect(siteTraffic(net, [r("COUNTER:KARL:4003-11", 300, 80)]).get("4003")).toEqual({ vph: null, speed: 80 });
    expect(siteTraffic(net, [r("COUNTER:KARL:4003-11", 0, null), r("COUNTER:KARL:4003-21", 0, null)]).get("4003")).toEqual({ vph: 0, speed: null });
  });

  it("needs half a day with traffic before it knows the speed of a clear road", () => {
    const hours = (n: number) => Array.from({ length: n }, (_, i) => ({ siteId: "a", hourUtc: `h${i}`, vph: 50, speed: 60 + i }));
    expect(freeSpeeds(hours(11)).size).toBe(0);
    expect(freeSpeeds(hours(20)).get("a")).toBe(77);
  });

  it("leaves gaps where an hour is missing", () => {
    expect(stateHours([{ siteId: "a", hourUtc: "h2", vph: 5, speed: 50 }], ["h1", "h2"]).sites.a).toEqual({ vph: [null, 5], speed: [null, 50] });
  });
});

it("shows a notice once and leaves motorways out", () => {
  const n = (id: string, road: string | null, text: string): RoadReport => ({ id, type: "other", road, position: { lat: 45, lon: 15 }, line: null, title: { hr: "x", en: null }, text, startedAtUtc: null });
  expect(stateReports([n("hc", "D8", "Zbog radova na DC8 vozi se sporije.")], [n("hak", "D8", "Zbog radova na DC8 vozi se  sporije"), n("a", "A1", "Zbog radova na A1 vozi se sporije."), n("b", null, "Izvanredni događaj na autocesti A1 kod Zadra."), n("c", "ŽC1", "ŽC1 Kneževo (DC7 - DC7) (1+264 km)")]).map((x) => x.id)).toEqual(["hc"]);
});

it("merges neighbouring sensors and converts the bridge's metres per second", () => {
  const w = (stationId: string, windGustKmh: number | null, airTemperatureC: number | null) => ({ stationId, measuredAtUtc: "2026-12-27T21:00:00.000Z", windSpeedKmh: 1, windGustKmh, windDirectionDeg: null, airTemperatureC, roadSurfaceTemperatureC: null, relativeHumidityPct: null, visibilityM: null, roadCondition: null, precipitation: null, precipitationMmH: null, snowDepthM: null, position: { lat: 45, lon: 15 } });
  const out = stateWeather([w("PELJESAC:1", 10, null), w("PELJESAC:2", 5, 8)], net, new Date("2026-12-27T21:10:00Z"));
  expect(out).toHaveLength(1);
  expect(out[0]).toMatchObject({ windGustKmh: 36, airTemperatureC: 8, near: "Grad" });
});

describe("days", () => {
  const day = (date: string, vph: number, n = 24) => utcHoursOfLocalDate(date).slice(0, n).map((hourUtc) => ({ siteId: "a", hourUtc, vph, speed: 60 }));

  it("fills one or two lost hours from their neighbours, not more", () => {
    expect(vehiclesOf([10, null, 30])).toBe(60);
    expect(vehiclesOf([null, 10, 10])).toBe(30);
    expect(vehiclesOf([null, null, null, 10])).toBeNull();
  });

  it("writes today as it runs, but only whole days into the history", () => {
    const days = stateDays([...day("2026-12-25", 5, 3), ...day("2026-12-26", 10), ...day("2026-12-27", 20, 8)], "2026-12-27");
    expect(days.map((d) => d.date)).toEqual(["2026-12-26", "2026-12-27"]);
    expect(days[1]!.sites.a!.vph.filter((v) => v !== null)).toHaveLength(8);
    const old = { version: 1 as const, dates: ["2026-12-24"], free: {}, sites: { b: { vehicles: [7], speed: [50] } } };
    expect(stateHistory(old, days, "2026-12-27", new Map([["a", 70]]))).toEqual({ version: 1, dates: ["2026-12-24", "2026-12-26"], free: { a: 70 }, sites: { a: { vehicles: [null, 240], speed: [null, 60] }, b: { vehicles: [7, null], speed: [50, null] } } });
  });
});
