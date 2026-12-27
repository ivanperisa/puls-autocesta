import { beforeEach, describe, expect, it } from "vitest";
import { localParts, type ForecastAccuracyFile, type MeteoFile, type NowFile, type RankingsFile, type RestAreasFile, type RevenueDayFile, RevenueFile, type RoadEvent, type SegmentFile } from "@puls/shared";
import type { Network } from "./network";
import { publishStats } from "./publish";
import { getJson, MemoryStore, putJson, putJsonGz } from "./store";

const feature = (id: string, loc: string, direction: "increasing" | "decreasing", lat: number) => ({
  type: "Feature" as const,
  id,
  geometry: { type: "LineString" as const, coordinates: [[15, lat], [15.1, lat]] as [number, number][] },
  properties: {
    id,
    hacLocationId: loc,
    road: "A1",
    fromJunction: "X",
    toJunction: "Y",
    direction,
    fromM: 0,
    toM: 8000,
    lengthKm: 8,
    composite: false,
    sensorIds: ["s"],
    sections: [["s"]],
    geometrySource: "osm" as const,
    lengthRatio: 1,
    anchors: 2,
  },
});
const network: Network = {
  type: "FeatureCollection",
  attribution: "test",
  generatedAtUtc: "2026-01-01T00:00:00.000Z",
  features: [feature("a1-x-y", "L1", "increasing", 45.0002), feature("a1-y-x", "L2", "decreasing", 45)],
};

/** Traffic depends only on the local hour; travel time is 10 min, 15 at 08 local. */
const vphAt = (h: string, id: string) => 1000 + localParts(h).hour * 10 + (id === "a1-y-x" ? -500 : 0);
const travelAt = (h: string) => (localParts(h).hour === 8 ? 900 : 600);

async function seed(raw: MemoryStore, fromDate: string, toIso: string) {
  const byDate = new Map<string, { seg: unknown[]; tt: unknown[] }>();
  for (let t = Date.parse(`${fromDate}T00:00:00Z`); t < Date.parse(toIso); t += 3_600_000) {
    const h = new Date(t).toISOString();
    const d = h.slice(0, 10);
    const day = byDate.get(d) ?? byDate.set(d, { seg: [], tt: [] }).get(d)!;
    for (const f of network.features) {
      day.seg.push({ segmentId: f.id, hourUtc: h, vehiclesPerHour: vphAt(h, f.id), averageSpeedKmh: 110, heavyVehicleShare: 0.2, sampleCount: 12, sections: 1 });
      day.tt.push({ locationId: f.properties.hacLocationId, hourUtc: h, travelTimeS: travelAt(h), freeFlowS: 300, normallyExpectedS: 320, sampleCount: 12 });
    }
  }
  for (const [d, v] of byDate) {
    await putJsonGz(raw, `hourly/segments/${d}.json.gz`, { version: 1, date: d, rows: v.seg });
    await putJsonGz(raw, `hourly/travelTimes/${d}.json.gz`, { version: 1, date: d, rows: v.tt });
  }
}

let raw: MemoryStore;
let pub: MemoryStore;
const NOW = new Date("2026-03-10T12:30:00Z"); // Tuesday; 13:30 in Zagreb

beforeEach(async () => {
  raw = new MemoryStore();
  pub = new MemoryStore();
  await seed(raw, "2026-02-15", "2026-03-10T12:00:00Z");
});

describe("publishStats", () => {
  it("writes now.json with the latest hour and typical values", async () => {
    await publishStats({ raw, pub, now: NOW, network });
    const now = (await getJson<NowFile>(pub, "now.json"))!;
    expect(now.hourUtc).toBe("2026-03-10T11:00:00.000Z");
    expect(now.firstDataUtc).toBe("2026-02-15T00:00:00.000Z");
    const s = now.segments["a1-x-y"]!;
    expect(s.vph).toBe(1120); // 12 local
    expect(s.typVph).toBe(1120);
    expect(s.dev).toBe(0);
    expect(s).toMatchObject({ travelS: 600, freeFlowS: 600, delayS: 0, hacExpectedS: 320 });
  });

  it("writes a segment file: typical grid, best departure, daily totals, records, forecast", async () => {
    await publishStats({ raw, pub, now: NOW, network });
    const f = (await getJson<SegmentFile>(pub, "segments/a1-x-y.json"))!;
    expect(f.window.days).toBe(23);
    expect(f.typical.vph[1]![8]).toEqual({ m: 1080, lo: null, hi: null, n: 3 }); // range needs 5 days
    expect(f.typical.delayS[1]![8]!.m).toBe(300);
    expect(f.bestDeparture[0]!.hours.map((h) => h.hour)).toEqual([0, 1, 2]);
    expect(f.bestDeparture[0]!.hours.every((h) => h.delayS === 0)).toBe(true);
    const day = f.daily.find((d) => d.date === "2026-03-09")!;
    expect(day).toMatchObject({ vehicles: 24 * 1000 + 10 * (23 * 24) / 2, speed: 110, heavy: 0.2, hours: 24 });
    expect(f.records.busiestHour!.vph).toBe(1230);
    expect(f.forecast).toHaveLength(7);
    expect(f.forecast[0]!.hours[12]!.m).toBe(1120);
    expect(f.recent.length).toBe(48); // the last 48 complete hours
  });

  it("ranks segments and keeps network-wide records", async () => {
    await publishStats({ raw, pub, now: NOW, network });
    const r = (await getJson<RankingsFile>(pub, "rankings.json"))!;
    expect(r.date).toBe("2026-03-09");
    expect(r.busiest.map((x) => x.id)).toEqual(["a1-x-y", "a1-y-x"]);
    expect(r.records.busiestHour).toMatchObject({ id: "a1-x-y", vph: 1230 });
  });

  it("scores yesterday's forecast once the day is complete", async () => {
    await publishStats({ raw, pub, now: NOW, network });
    await seed(raw, "2026-03-10", "2026-03-12T01:00:00Z");
    await publishStats({ raw, pub, now: new Date("2026-03-12T01:30:00Z"), network });
    const acc = (await getJson<ForecastAccuracyFile>(pub, "forecast-accuracy.json"))!;
    expect(acc.days.find((d) => d.date === "2026-03-11")).toMatchObject({ mape: 0 });
  });

  it("publishes events with their traffic impact", async () => {
    const event: RoadEvent = {
      id: "E1",
      type: "accident",
      recordType: "Accident",
      severity: null,
      segmentIds: ["a1-x-y"],
      road: "A1",
      direction: "aligned",
      position: { lat: 45, lon: 15.05 },
      operationalLanes: null,
      startedAtUtc: "2026-03-10T08:10:00.000Z",
      endedAtUtc: null,
      endReason: null,
      plannedEndUtc: null,
      description: { hr: "Nesreća", en: "Accident" },
      version: "1",
      updatedAtUtc: null,
      firstSeenUtc: "2026-03-10T08:10:00.000Z",
      lastSeenUtc: "2026-03-10T12:00:00.000Z",
    };
    await putJsonGz(raw, "events/2026-03.json.gz", { version: 1, month: "2026-03", events: [event] });
    await publishStats({ raw, pub, now: NOW, network });
    const now = (await getJson<NowFile>(pub, "now.json"))!;
    expect(now.events).toHaveLength(1);
    expect(now.events[0]!.impact).toEqual({ dev: 0, hours: 3 });
  });

  it("publishes weather stations and rest areas from the reference tables", async () => {
    await putJsonGz(raw, "reference/sites.json.gz", {
      sourceKey: "x",
      items: [{ id: "WEATHER:A1:1", kind: "weather", name: "Meteo", road: "A1", distanceAlongM: 100, direction: null, position: { lat: 45.0001, lon: 15.05 }, sectionId: "x" }],
    });
    await putJsonGz(raw, "hourly/meteo/2026-03-10.json.gz", {
      rows: [{ stationId: "WEATHER:A1:1", hourUtc: "2026-03-10T11:00:00.000Z", windSpeedKmh: 40, windGustKmh: 70, airTemperatureC: 5, roadSurfaceTemperatureC: 3, visibilityM: null, sampleCount: 12 }],
    });
    await putJsonGz(raw, "reference/parking.json.gz", {
      sourceKey: "x",
      items: [{ id: "PARKING:A1:1", name: "Odmorište", locationId: "P1", spaces: 20, freeOfCharge: true, facilities: ["toilet"] }],
    });
    await putJsonGz(raw, "reference/locations.json.gz", {
      sourceKey: "x",
      items: [{ id: "P1", name: "PARKING:A1:1", road: "A1", direction: "aligned", from: null, to: null, lengthM: null, fromM: null, toM: null, position: { lat: 45.1, lon: 15.2 } }],
    });
    await publishStats({ raw, pub, now: NOW, network });
    const meteo = (await getJson<MeteoFile>(pub, "meteo.json"))!;
    expect(meteo.stations).toEqual([expect.objectContaining({ id: "WEATHER:A1:1", windGustKmh: 70, nearestSegmentId: "a1-x-y" })]);
    const rest = (await getJson<RestAreasFile>(pub, "rest-areas.json"))!;
    expect(rest.areas).toEqual([{ id: "PARKING:A1:1", name: "Odmorište", position: { lat: 45.1, lon: 15.2 }, road: "A1", spaces: 20, facilities: ["toilet"], updatedAtUtc: null, nearestSegmentId: expect.toSatisfy((v: unknown) => v === null || typeof v === "string") }]);
  });

  it("publishes toll revenue and keeps the prices of past days", async () => {
    const list = (eur: number) => ({ version: 1, checkedAtUtc: "", changedAtUtc: "", stations: ["X", "Y"], rows: [[0, 1, [eur, eur, eur, eur, eur], 8], [1, 0, [eur, eur, eur, eur, eur], 8]] });
    const named = { ...network, features: network.features.map((f, i) => (i ? { ...f, properties: { ...f.properties, fromJunction: "Y", toJunction: "X" } } : f)) };
    await putJson(pub, "tolls.json", list(1.25));
    await publishStats({ raw, pub, now: NOW, network: named });
    const a = (await getJson<RevenueFile>(pub, "revenue.json"))!;
    const day = (24 * 1000 + 10 * 276) * 2 - 24 * 500;
    expect(a.date).toBe("2026-03-09");
    expect(a.days.at(-1)).toMatchObject({ eur: day, heavyEur: Math.round(day * 0.2), filledEur: 0, km: 16 });
    expect(a.today).toMatchObject({ date: "2026-03-10", throughUtc: "2026-03-10T12:00:00.000Z" });
    const running = (await getJson<RevenueDayFile>(pub, "revenue/2026-03-10.json"))!;
    expect(running.soFar).toMatchObject({ date: "2026-03-10", eur: a.today!.eur, km: 16, throughUtc: "2026-03-10T12:00:00.000Z" });
    expect(Math.abs(running.segments.reduce((n, x) => n + x.eur, 0) - a.today!.eur)).toBeLessThanOrEqual(1);
    expect((await getJson<RevenueDayFile>(pub, "revenue/2026-03-09.json"))!.soFar).toBeUndefined();
    await putJson(pub, "tolls.json", list(2.5));
    await publishStats({ raw, pub, now: NOW, network: named });
    const b = (await getJson<RevenueFile>(pub, "revenue.json"))!;
    expect(b.days.at(-1)!.eur).toBe(2 * day);
    expect(b.days.find((d) => d.date === "2026-03-01")!.eur).toBe(day);
  });
});
