import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  parseMeasurementSites,
  parsePredefinedLocations,
  parseSituationData,
  parseTrafficData,
  parseTravelTimeData,
  parseWeatherData,
} from ".";

const fixture = (name: string) => readFileSync(new URL(`../../../../fixtures/hac/${name}`, import.meta.url), "utf8");

describe("parseTrafficData", () => {
  const { publishedAtUtc, readings } = parseTrafficData(fixture("trafficData.xml"));
  const byId = (id: string) => readings.filter((r) => r.siteId === id);

  it("reads publication time in UTC", () => {
    expect(publishedAtUtc).toBe("2026-12-21T10:39:52.355Z");
  });

  it("reads flow, heavy share and speed of a normal counter", () => {
    const [r] = byId("COUNTER:A3:IVR:41001");
    expect(r).toEqual({
      siteId: "COUNTER:A3:IVR:41001",
      measuredAtUtc: "2026-12-21T09:05:00.000Z",
      vehicleFlowPerHour: 343,
      flowPeriodSeconds: 3600,
      heavyVehicleShare: 0.329,
      averageSpeedKmh: null, // speed 0 = no vehicle in the last minute
    });
  });

  it("drops impossible flows and error-code speeds", () => {
    expect(byId("COUNTER:A3:IVR:41055")[0]!.vehicleFlowPerHour).toBeNull(); // 18 210 veh/h on one lane
    const speeds = readings.map((r) => r.averageSpeedKmh).filter((s) => s !== null);
    expect(Math.max(...(speeds as number[]))).toBeLessThanOrEqual(200);
    expect(Math.min(...(speeds as number[]))).toBeGreaterThanOrEqual(2); // 1 km/h is an error code
  });

  it("removes duplicate site+time entries", () => {
    expect(byId("COUNTER:BINA-ISTRA:25110108028495")).toHaveLength(1);
  });

  it("keeps flow-only counters", () => {
    const [r] = byId("COUNTER:A1:MAS:71104");
    expect(r!.vehicleFlowPerHour).toBe(0);
    expect(r!.measuredAtUtc).toBe("2023-06-07T06:00:00.000Z"); // stale: left to the time window to drop
    expect(r!.averageSpeedKmh).toBeNull();
  });
});

describe("parseMeasurementSites", () => {
  const sites = parseMeasurementSites(fixture("measurementSiteTableData.xml"));
  const site = (id: string) => sites.find((s) => s.id === id)!;

  it("reads road, distance, direction, position and decoded names", () => {
    expect(site("COUNTER:A3:IVR:41001")).toEqual({
      id: "COUNTER:A3:IVR:41001",
      kind: "counter",
      name: "MQ129_IVR:4001:Bregana - Lučko:Ivanja Reka",
      road: "A3",
      distanceAlongM: 1624,
      direction: "aligned",
      position: { lat: 45.836006, lon: 15.711076 },
      sectionId: "A3:1624:aligned",
    });
  });

  it("groups lanes of one cross-section", () => {
    const ids = ["COUNTER:A1:SVR:111001", "COUNTER:A1:SVR:111002", "COUNTER:A1:SVR:111003"];
    expect(new Set(ids.map((id) => site(id).sectionId))).toEqual(new Set(["A1:234691:opposite"]));
  });

  it("falls back to the site id without road position", () => {
    const s = site("COUNTER:A3:IVR:41029");
    expect(s.direction).toBeNull();
    expect(s.sectionId).toBe(s.id);
  });

  it("marks weather stations", () => {
    expect(sites.some((s) => s.kind === "weather")).toBe(true);
  });
});

describe("parseSituationData", () => {
  const { records } = parseSituationData(fixture("situationData.xml"));

  it("classifies records", () => {
    const types = Object.fromEntries(records.map((r) => [r.recordType, r.type]));
    expect(types.Accident).toBe("accident");
    expect(types.MaintenanceWorks).toBe("roadworks");
    expect(types.WeatherRelatedRoadConditions).toBe("weather");
    expect(types.VehicleObstruction).toBe("other");
  });

  it("reads times, text in both languages, road and position", () => {
    const acc = records.find((r) => r.recordType === "Accident")!;
    expect(acc.startedAtUtc).toMatch(/Z$/);
    expect(acc.description.hr).toMatch(/nesreća/);
    expect(acc.description.en).toMatch(/accident/i);
    expect(acc.road).toMatch(/^A\d+/);
    expect(acc.position).not.toBeNull();
  });

  it("keeps ongoing events without an end", () => {
    expect(records.some((r) => r.endedAtUtc === null)).toBe(true);
  });
});

describe("travel times and locations", () => {
  const { readings } = parseTravelTimeData(fixture("travelTimeData.xml"));
  const locations = parsePredefinedLocations(fixture("predefinedLocationData.xml"));

  it("reads durations", () => {
    const r = readings.find((x) => x.locationId === "15108")!;
    expect(r).toMatchObject({ travelTimeS: 124, freeFlowS: 122, normallyExpectedS: 122, freeFlowSpeedKmh: 130 });
  });

  it("reads junction-to-junction sections", () => {
    const l = locations.find((x) => x.id === "15108")!;
    expect(l).toMatchObject({ name: "TT:A1:BOS:15108", road: "A1", direction: "aligned", lengthM: 2730 });
    expect(l.from?.name).toBe("BOSILJEVO 1");
    expect(l.to?.name).toBe("BOSILJEVO 2");
  });

  it("finds a section for every travel-time reading", () => {
    const ids = new Set(locations.map((l) => l.id));
    expect(readings.every((r) => ids.has(r.locationId))).toBe(true);
  });
});

describe("parseWeatherData", () => {
  const { readings } = parseWeatherData(fixture("weatherStationsData.xml"));

  it("drops the 65535 error code", () => {
    expect(readings.length).toBeGreaterThan(0);
    for (const r of readings) {
      if (r.windSpeedKmh !== null) expect(r.windSpeedKmh).toBeLessThan(250);
      if (r.windGustKmh !== null) expect(r.windGustKmh).toBeLessThan(300);
    }
  });

  it("reads at least one wind speed", () => {
    expect(readings.some((r) => r.windSpeedKmh !== null)).toBe(true);
  });
});

it("rejects the wrong publication type", () => {
  expect(() => parseTrafficData(fixture("situationData.xml"))).toThrow(/Expected MeasuredDataPublication/);
});

it("drops counters whose clock runs ahead of the publication", () => {
  const site = (id: string, at: string) => `<siteMeasurements><measurementSiteReference id="${id}"/><measurementTimeDefault>${at}</measurementTimeDefault></siteMeasurements>`;
  const xml = `<d2LogicalModel><payloadPublication xmlns:xsi="x" xsi:type="MeasuredDataPublication"><publicationTime>2026-12-23T01:00:18+01:00</publicationTime>${site("ok", "2026-12-23T00:59:00+01:00")}${site("ahead", "2026-12-23T05:48:00+01:00")}</payloadPublication></d2LogicalModel>`;
  expect(parseTrafficData(xml).readings.map((r) => r.siteId)).toEqual(["ok"]);
});
