import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseA2Signs, parseA2SignTable, parseA2Weather, cameraWay, parseCameras, parseCounterBlocks, parseHakSituations } from "./index";

const fixture = (name: string) => readFileSync(new URL(`../../../../fixtures/${name}`, import.meta.url), "utf8");

describe("A2 (AZM) feeds", () => {
  it("joins flow and speed of a lane and keeps empty lanes without a speed", () => {
    const rows = parseCounterBlocks(fixture("azm/counters.xml"), "AZM:");
    expect(rows.map((r) => r.siteId).sort()).toEqual(["AZM:MQ21", "AZM:MQ5", "AZM:MQ6"]);
    expect(rows.find((r) => r.siteId === "AZM:MQ5")).toMatchObject({ vehicleFlowPerHour: 240, averageSpeedKmh: 141, flowPeriodSeconds: 60, measuredAtUtc: "2026-12-24T18:23:28.000Z", position: { lat: 45.8237038, lon: 15.8206234 } });
  });

  it("reads a weather station; wind is already in km/h", () => {
    const [s, ...rest] = parseA2Weather(fixture("azm/weather.xml"));
    expect(rest).toEqual([]);
    expect(s).toMatchObject({ stationId: "AZM:MS5-1", windSpeedKmh: 2.52, windGustKmh: 3.96, airTemperatureC: 1.5, roadSurfaceTemperatureC: 0.5, roadCondition: "wet", precipitation: "none", visibilityM: 1000 });
  });

  it("reads signs by their Croatian names and skips switched-off ones", () => {
    expect(parseA2SignTable(fixture("azm/vmsTable.xml")).map((p) => [p.id, p.distanceAlongM])).toEqual([["AZM:Portal3_16", 47050], ["AZM:Portalent_0", 44199], ["AZM:Portalspz_88", 58534]]);
    const { signs } = parseA2Signs(fixture("azm/vmsStatus.xml"));
    expect(signs.map((s) => [s.id, s.limitKmh, s.kinds])).toEqual([["AZM:Portal3_16", 60, ["laneClosed", "warning"]], ["AZM:Portalspz_88", 60, []]]);
  });
});

it("takes the specific text of a HAK roadworks record and ignores its rolling end time", () => {
  const { records } = parseHakSituations(fixture("hak/roadworks.xml"));
  const d1 = records.find((r) => r.id.startsWith("HAK:045dbabd"))!;
  expect(d1).toMatchObject({ road: "D1-15", type: "roadworks", endedAtUtc: null });
  expect(d1.description.hr).toContain("dionica Otrić-Zrmanja");
});

it("names Bina-Istra cameras after their file and refuses pictures from other hosts", () => {
  const xml = fixture("hac/cameras.xml");
  expect(parseCameras(xml).map((c) => c.title)).toEqual(["Čvor Novigrad", "Čvor Vodnjan jug"]);
  expect(parseCameras(xml.replace("https://cro3-tmp.hac.hr", "https://example.com"))).toHaveLength(1);
});

it("reads the direction of a HAC camera from its name", () => {
  expect(parseCameras(fixture("hac/cameras.xml")).map((c) => c.way?.to ?? null)).toEqual(["Dubrovnik", null]);
  expect(cameraWay("A4 7 ZG 046+900 Čvor Novi Marof VK01", "A4", "aligned")).toEqual({ to: "Zagreb", from: "Goričan", increasing: true, spot: "A4 ZG 046+900 Čvor Novi Marof VK01" });
  expect(cameraWay("A1 15 Zg 229+631 Tunel Ledenik VK02", "A1", "opposite")).toMatchObject({ to: "Zagreb", from: "Dubrovnik", increasing: false });
  // Name and direction field disagree.
  expect(cameraWay("A1 31 DU 414+700 Čvor Šestanovac VK01", "A1", "opposite")).toBeNull();
});
