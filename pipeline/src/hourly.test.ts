import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { beforeEach, describe, expect, it } from "vitest";
import type { HourlyTraffic, RoadEvent, SectionHour } from "@puls/shared";
import { DISABLE_FLAG_KEY, runHourly, snapshotTime, type TravelTimeHour, type WeatherHour } from "./hourly";
import { getJson, getJsonGz, getJsonlGz, MemoryStore } from "./store";

const fixture = (name: string) => readFileSync(new URL(`../../fixtures/hac/${name}`, import.meta.url), "utf8");
const enc = (s: string) => new TextEncoder().encode(s);

const TRAFFIC = fixture("trafficData.xml");
const TRAVEL = fixture("travelTimeData.xml");
const WEATHER = fixture("weatherStationsData.xml");
const SITUATIONS = fixture("situationData.xml");

/** Every reading in the snapshot is stamped with the snapshot time, and flows are set per counter. */
function trafficAt(iso: string, flows: Record<string, number> = {}): string {
  let xml = TRAFFIC.replace(/<measurementTimeDefault>[^<]+</g, `<measurementTimeDefault>${iso}<`).replace(/<publicationTime>[^<]+</, `<publicationTime>${iso}<`);
  for (const [site, flow] of Object.entries(flows)) {
    const re = new RegExp(`(id="${site}"[\\s\\S]*?<vehicleFlowRate>)\\d+(<)`);
    xml = xml.replace(re, `$1${flow}$2`);
  }
  return xml;
}
const stamp = (xml: string, tag: string, iso: string) => xml.replace(new RegExp(`<${tag}>[^<]+<`, "g"), `<${tag}>${iso}<`);

/** Minimal site table: 41045 + 41046 form one two-lane section; 41001 has a second lane that never reports. */
function siteTable(): string {
  const rec = (id: string, km: number) => `
    <measurementSiteRecord id="${id}" version="1">
      <measurementSiteName><values><value lang="hr">${id}</value></values></measurementSiteName>
      <measurementSiteIdentification>${id}</measurementSiteIdentification>
      <measurementSiteLocation xsi:type="Point">
        <locationForDisplay><latitude>45.8</latitude><longitude>15.7</longitude></locationForDisplay>
        <pointAlongLinearElement>
          <directionRelativeAtPoint>aligned</directionRelativeAtPoint>
          <linearElement xsi:type="LinearElementByCode"><linearElementIdentifier>A3</linearElementIdentifier></linearElement>
          <distanceAlongLinearElement xsi:type="DistanceFromLinearElementStart"><distanceAlong>${km}</distanceAlong></distanceAlongLinearElement>
        </pointAlongLinearElement>
      </measurementSiteLocation>
    </measurementSiteRecord>`;
  return `<?xml version="1.0" encoding="utf-8"?>
<d2LogicalModel modelBaseVersion="2" xmlns="http://datex2.eu/schema/2/2_0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <payloadPublication xsi:type="MeasurementSiteTablePublication" lang="hr">
    <publicationTime>2026-12-21T03:00:00Z</publicationTime>
    <measurementSiteTable id="1" version="1">
      ${rec("COUNTER:A3:IVR:41045", 5000)}${rec("COUNTER:A3:IVR:41046", 5000)}
      ${rec("COUNTER:A3:IVR:41001", 1624)}${rec("COUNTER:A3:IVR:49999", 1624)}
    </measurementSiteTable>
  </payloadPublication>
</d2LogicalModel>`;
}

const key = (source: string, iso: string) => `xml/${source}/${iso.slice(0, 10)}/${iso.slice(11, 13)}${iso.slice(14, 16)}.xml`;

/** Snapshots every 5 minutes from `from` (inclusive) to `to` (exclusive). */
function times(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(from); t < Date.parse(to); t += 5 * 60_000) out.push(new Date(t).toISOString());
  return out;
}

let raw: MemoryStore;
let pub: MemoryStore;

function seed(from = "2026-12-21T09:00:00.000Z", to = "2026-12-21T12:10:00.000Z") {
  raw.objects.set("xml/sites/2026-12-21/0300.xml", enc(siteTable()));
  raw.objects.set("xml/locations/2026-12-21/0300.xml", enc(fixture("predefinedLocationData.xml")));
  for (const t of times(from, to)) {
    const minute = new Date(t).getUTCMinutes();
    // Lane flows rise through each hour, so the end-of-hour reading is distinguishable.
    raw.objects.set(key("traffic", t), enc(trafficAt(t, { "COUNTER:A3:IVR:41045": 600 + minute, "COUNTER:A3:IVR:41046": 400 + minute })));
    raw.objects.set(key("travelTimes", t), enc(stamp(TRAVEL, "measurementOrCalculationTime", t)));
    raw.objects.set(key("meteo", t), enc(stamp(WEATHER, "measurementTimeDefault", t)));
    raw.objects.set(key("situations", t), enc(SITUATIONS));
  }
}

const NOW = new Date("2026-12-21T12:17:00Z");

beforeEach(() => {
  raw = new MemoryStore();
  pub = new MemoryStore();
});

describe("snapshotTime", () => {
  it("reads the UTC time from the key", () => {
    expect(snapshotTime("xml/traffic/2026-12-21/1005.xml")).toBe("2026-12-21T10:05:00.000Z");
    expect(snapshotTime("xml/traffic/latest.xml")).toBeNull();
  });
});

describe("runHourly", () => {
  it("aggregates the last three complete hours into section-hours", async () => {
    seed();
    const status = await runHourly({ raw, pub, now: NOW });
    expect(status.hoursProcessed).toEqual(["2026-12-21T09:00:00.000Z", "2026-12-21T10:00:00.000Z", "2026-12-21T11:00:00.000Z"]);

    const rows = (await getJsonGz<{ rows: SectionHour[] }>(raw, "hourly/traffic/2026-12-21.json.gz"))!.rows;
    const two = rows.filter((r) => r.sectionId === "A3:5000:aligned");
    expect(two).toHaveLength(3);
    // End-of-hour reading at :55 → 655 + 455
    expect(two[0]).toMatchObject({ vehiclesPerHour: 1110, lanes: 2, lanesExpected: 2, sampleCount: 12 });
    expect(two[0]!.averageSpeedKmh).toBeGreaterThan(64);
    expect(two[0]!.averageSpeedKmh).toBeLessThan(83);
  });

  it("gives no flow for a section with a silent lane", async () => {
    seed();
    await runHourly({ raw, pub, now: NOW });
    const rows = (await getJsonGz<{ rows: SectionHour[] }>(raw, "hourly/traffic/2026-12-21.json.gz"))!.rows;
    const r = rows.find((x) => x.sectionId === "A3:1624:aligned")!;
    expect(r).toMatchObject({ vehiclesPerHour: null, lanes: 1, lanesExpected: 2 });
  });

  it("writes normalized measurements per hour", async () => {
    seed();
    await runHourly({ raw, pub, now: NOW });
    const m = await getJsonlGz<{ sensorId: string; measuredAtUtc: string }>(raw, "measurements/traffic/2026-12-21/10.jsonl.gz");
    expect(m!.length).toBeGreaterThan(0);
    expect(m!.every((r) => r.measuredAtUtc.startsWith("2026-12-21T10:"))).toBe(true);
  });

  it("is idempotent: a second run writes identical files", async () => {
    seed();
    await runHourly({ raw, pub, now: NOW });
    const snapshot = new Map([...raw.objects].filter(([k]) => !k.startsWith("xml/")).map(([k, v]) => [k, gunzipOrText(v)]));
    await runHourly({ raw, pub, now: NOW });
    for (const [k, v] of snapshot) expect(gunzipOrText(raw.objects.get(k)!), k).toBe(v);
  });

  it("catches up a missed hour on the next run and keeps earlier hours", async () => {
    seed("2026-12-21T08:00:00.000Z", "2026-12-21T13:10:00.000Z");
    await runHourly({ raw, pub, now: new Date("2026-12-21T11:17:00Z") }); // 08, 09, 10
    // The 12:17 run was missed; 13:17 recomputes 10, 11, 12.
    await runHourly({ raw, pub, now: new Date("2026-12-21T13:17:00Z") });
    const rows = (await getJsonGz<{ rows: SectionHour[] }>(raw, "hourly/traffic/2026-12-21.json.gz"))!.rows;
    const hours = [...new Set(rows.filter((r) => r.sectionId === "A3:5000:aligned").map((r) => r.hourUtc.slice(11, 13)))];
    expect(hours).toEqual(["08", "09", "10", "11", "12"]);
  });

  it("counts a reading taken at :55 but fetched after the hour", async () => {
    seed("2026-12-21T11:00:00.000Z", "2026-12-21T11:55:00.000Z");
    // The 11:55 reading only arrives in the 12:00 snapshot.
    raw.objects.set(key("traffic", "2026-12-21T12:00:00.000Z"), enc(trafficAt("2026-12-21T11:55:00.000Z", { "COUNTER:A3:IVR:41045": 700, "COUNTER:A3:IVR:41046": 500 })));
    await runHourly({ raw, pub, now: NOW, hours: 1 });
    const rows = (await getJsonGz<{ rows: SectionHour[] }>(raw, "hourly/traffic/2026-12-21.json.gz"))!.rows;
    expect(rows.find((r) => r.sectionId === "A3:5000:aligned")!.vehiclesPerHour).toBe(1200);
  });

  it("aggregates travel times and weather", async () => {
    seed();
    await runHourly({ raw, pub, now: NOW });
    const tt = (await getJsonGz<{ rows: TravelTimeHour[] }>(raw, "hourly/travelTimes/2026-12-21.json.gz"))!.rows;
    expect(tt.find((r) => r.locationId === "15108" && r.hourUtc.startsWith("2026-12-21T10"))).toMatchObject({
      travelTimeS: 124,
      freeFlowS: 122,
      sampleCount: 12,
    });
    const w = (await getJsonGz<{ rows: WeatherHour[] }>(raw, "hourly/meteo/2026-12-21.json.gz"))!.rows;
    expect(w.length).toBeGreaterThan(0);
    expect(w.some((r) => r.windSpeedKmh !== null)).toBe(true);
  });

  it("tracks events and closes those that leave the feed", async () => {
    seed();
    // In the last snapshot every record is gone.
    const empty = SITUATIONS.replace(/<situation [\s\S]*<\/situation>/, "");
    raw.objects.set(key("situations", "2026-12-21T12:15:00.000Z"), enc(empty));
    await runHourly({ raw, pub, now: NOW });
    const events = (await raw.list("events/")).length;
    expect(events).toBeGreaterThan(0);
    const all: RoadEvent[] = [];
    for (const { key: k } of await raw.list("events/")) all.push(...(await getJsonGz<{ events: RoadEvent[] }>(raw, k))!.events);
    const open = all.filter((e) => e.endedAtUtc === null);
    expect(open).toHaveLength(0);
    const gone = all.filter((e) => e.endReason === "disappeared");
    expect(gone.length).toBeGreaterThan(0);
    expect(gone.every((e) => e.endedAtUtc === "2026-12-21T12:05:00.000Z")).toBe(true);
    expect(all.some((e) => e.endReason === "feed")).toBe(true);
  });

  it("keeps the site table after its XML expires", async () => {
    seed();
    await runHourly({ raw, pub, now: NOW });
    raw.objects.delete("xml/sites/2026-12-21/0300.xml");
    await runHourly({ raw, pub, now: NOW });
    const status = await getJson<{ sources: Record<string, { lastError: string | null }> }>(pub, "status.json");
    expect(status!.sources.sites!.lastError).toBeNull();
  });

  it("reports missing sources in status.json without failing the others", async () => {
    seed();
    for (const k of [...raw.objects.keys()]) if (k.startsWith("xml/meteo/")) raw.objects.delete(k);
    const status = await runHourly({ raw, pub, now: NOW });
    expect(status.sources.meteo!.lastError).toMatch(/no snapshots/);
    expect(status.sources.traffic!.lastError).toBeNull();
    expect(status.sources.traffic!.lastSnapshotUtc).toBe("2026-12-21T12:05:00.000Z");
  });

  it("disables collection when the raw bucket passes the limit", async () => {
    seed();
    const status = await runHourly({ raw, pub, now: NOW, rawLimitBytes: 1000 });
    expect(status.collectionDisabled).toBe(true);
    expect(raw.objects.has(DISABLE_FLAG_KEY)).toBe(true);
  });
});

function gunzipOrText(b: Uint8Array): string {
  try {
    return gunzipSync(b).toString("utf8");
  } catch {
    return new TextDecoder().decode(b);
  }
}

describe("runHourly with the segment map", () => {
  const segment = (id: string, sensorIds: string[], coords: [number, number][], direction: "increasing" | "decreasing" = "increasing") => ({
    type: "Feature" as const,
    id,
    geometry: { type: "LineString" as const, coordinates: coords },
    properties: {
      id,
      hacLocationId: id,
      road: "A3",
      fromJunction: "X",
      toJunction: "Y",
      direction,
      fromM: 0,
      toM: 6000,
      lengthKm: 6,
      composite: false,
      sensorIds,
      sections: [sensorIds],
      geometrySource: "osm" as const,
      lengthRatio: 1,
      anchors: 2,
    },
  });
  const network = {
    type: "FeatureCollection" as const,
    attribution: "test",
    generatedAtUtc: "2026-12-21T00:00:00.000Z",
    features: [
      segment("a3-x-y", ["COUNTER:A3:IVR:41045", "COUNTER:A3:IVR:41046", "COUNTER:A3:IVR:41001"], [[15.6, 45.8], [15.8, 45.8]]),
      segment("a3-y-x", [], [[15.8, 45.8001], [15.6, 45.8001]], "decreasing"),
    ],
  };

  it("writes segment-hours as the median over the segment's sections", async () => {
    seed();
    await runHourly({ raw, pub, now: NOW, network });
    const rows = (await getJsonGz<{ rows: (HourlyTraffic & { sections: number })[] }>(raw, "hourly/segments/2026-12-21.json.gz"))!.rows;
    expect(rows.map((r) => r.segmentId)).toEqual(["a3-x-y", "a3-x-y", "a3-x-y"]);
    // Section A3:5000 has 1110 vehicles/h; A3:1624 has a silent lane and no values, so it does not count.
    expect(rows[0]).toMatchObject({ vehiclesPerHour: 1110, sections: 1, sampleCount: 12 });
  });

  it("publishes the map once and leaves it alone while unchanged", async () => {
    seed();
    await runHourly({ raw, pub, now: NOW, network });
    const first = pub.objects.get("network/segments.geojson")!;
    expect(JSON.parse(new TextDecoder().decode(first)).features).toHaveLength(2);
    await runHourly({ raw, pub, now: NOW, network });
    expect(pub.objects.get("network/segments.geojson")).toBe(first);
  });

  it("skips segments without a map", async () => {
    seed();
    await runHourly({ raw, pub, now: NOW });
    expect(raw.objects.has("hourly/segments/2026-12-21.json.gz")).toBe(false);
    expect(pub.objects.has("network/segments.geojson")).toBe(false);
  });
});
