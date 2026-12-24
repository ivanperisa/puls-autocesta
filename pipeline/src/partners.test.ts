import { describe, expect, it } from "vitest";
import type { RoadEvent } from "@puls/shared";
import { selectCameras } from "./cameras";
import { sideOffset } from "./concessions";
import { measure, type OsmWay } from "./geometry";
import type { SegmentFeature } from "./network";
import { buildOldRoads, oldRoadsNow } from "./oldroads";
import { withoutTwins } from "./publish";

const seg = (id: string, lat: number) => ({ type: "Feature", id, geometry: { type: "LineString", coordinates: [[15, lat], [15.1, lat]] }, properties: { road: "A1" } }) as unknown as SegmentFeature;

it("tells the side of the road in driving direction", () => {
  const east: [number, number][] = [[15, 45], [15.1, 45]];
  expect(sideOffset({ lat: 44.9999, lon: 15.05 }, east, measure(east))).toBeGreaterThan(0);
  expect(sideOffset({ lat: 45.0001, lon: 15.05 }, east, measure(east))).toBeLessThan(0);
});

describe("cameras", () => {
  const now = new Date("2026-12-24T18:30:00Z");
  const cam = (id: string, lon: number, lat = 45) => ({ id, url: `https://x/${id}.jpg`, title: id, road: "A1", position: { lat, lon } });
  const operators = [cam("fresh", 15.01), cam("frozen", 15.05), cam("city", 15.05, 45.1)];

  it("drops frozen pictures and cameras off the motorway; HAK fills the gap", async () => {
    const f = await selectCameras({ operators, hak: [cam("near-fresh", 15.011), cam("fills", 15.05)], features: [seg("a", 45)], now, time: async (u) => (u.includes("frozen") ? "2026-08-09T13:18:01.000Z" : "2026-12-24T18:29:00.000Z") });
    expect(f.cameras.map((c) => c.id)).toEqual(["fresh", "fills"]);
  });

  it("puts a camera on its own carriageway and gives the view only when it was checked", async () => {
    const line = (id: string, direction: string, coordinates: number[][]) => ({ type: "Feature", id, geometry: { type: "LineString", coordinates }, properties: { road: "A1", direction } }) as unknown as SegmentFeature;
    const features = [line("east", "increasing", [[15, 45], [15.1, 45]]), line("west", "decreasing", [[15.1, 45.0001], [15, 45.0001]])];
    const way = (spot: string) => ({ to: "Zagreb", from: "Dubrovnik", increasing: false, spot });
    const operators = ["along", "along", "against", "unchecked"].map((id, i) => ({ ...cam(i === 1 ? "twin" : id, 15.02 + i / 100), way: way(id) }));
    const f = await selectCameras({ operators, hak: [], features, now, time: async () => null, views: { along: ["along"], against: ["against"] } });
    expect(f.cameras.map((c) => [c.id, c.segmentId, c.towards, c.looks])).toEqual([
      ["along", "west", "Zagreb", { to: "Zagreb", bearing: 270 }],
      ["against", "west", "Zagreb", { to: "Dubrovnik", bearing: 90 }],
      ["unchecked", "west", "Zagreb", undefined],
    ]);
  });

  it("keeps the list when the picture server does not answer", async () => {
    const f = await selectCameras({ operators, hak: [], features: [seg("a", 45)], now, time: async () => Promise.reject(new Error("blocked")) });
    expect(f.cameras).toHaveLength(2);
  });
});

describe("old roads", () => {
  const way = (id: number, ref: string, pts: [number, number, number][], maxspeed = "90"): OsmWay => ({ type: "way", id, nodes: pts.map((p) => p[0]), geometry: pts.map(([, lon, lat]) => ({ lat, lon })), tags: { ref, highway: "primary", maxspeed } });
  // D1 with a 780 m gap in the middle, D8 joining at its end.
  const roads = buildOldRoads(
    [way(1, "D1", [[1, 15, 45], [2, 15.02, 45]]), way(2, "D1", [[3, 15.03, 45], [4, 15.05, 45]]), way(3, "D8", [[4, 15.05, 45], [5, 15.05, 45.02]], "50")],
    [{ id: "COUNTER:KARL:77-11", position: { lat: 45, lon: 15.01 } }, { id: "COUNTER:KARL:78-11", position: { lat: 45.5, lon: 15.01 } }],
  );

  it("connects the pieces, with time from the speed limits and counters on their edge", () => {
    expect(roads.edges.map((e) => e.road).sort()).toEqual(["D1", "D8"]); // plain runs are merged
    const d1 = roads.edges.find((e) => e.road === "D1")!;
    expect(d1.sites).toEqual(["77"]);
    expect(d1.m).toBeGreaterThan(3900);
    // 3.15 km at 90 km/h and the 0.79 km gap at 50 km/h.
    expect(d1.s).toBeGreaterThan(175);
    expect(d1.s).toBeLessThan(190);
    expect(roads.edges.find((e) => e.road === "D8")!.s).toBeCloseTo(2224 / (50 / 3.6), -1);
  });

  it("adds up the lanes of both directions and leaves out counters with a silent lane", () => {
    const at = "2026-12-24T18:15:00.000Z";
    const r = (siteId: string, flow: number | null, speed: number | null, measuredAtUtc = at) => ({ siteId, measuredAtUtc, vehicleFlowPerHour: flow, flowPeriodSeconds: 300, heavyVehicleShare: null, averageSpeedKmh: speed });
    const now = new Date("2026-12-24T18:30:00Z");
    expect(oldRoadsNow({ now, roads, events: [], readings: [r("COUNTER:KARL:77-11", 100, 60), r("COUNTER:KARL:77-11", 200, 60, "2026-12-24T18:00:00.000Z"), r("COUNTER:KARL:77-21", 50, 90)] }).sites).toEqual({ "77": [200, 64] });
    expect(oldRoadsNow({ now, roads, events: [], readings: [r("COUNTER:KARL:77-11", 100, 60), r("COUNTER:KARL:77-21", null, 90)] }).sites).toEqual({});
  });
});

it("shows a HAK event only where the operator has none", () => {
  const e = (id: string, over: Partial<RoadEvent> = {}) => ({ id, type: "other", road: "A1", segmentIds: ["a"], startedAtUtc: "2026-12-24T10:00:00.000Z", endedAtUtc: null, position: { lat: 45, lon: 15 }, description: { hr: "Vozilo u kvaru na 144. km", en: null }, ...over }) as RoadEvent;
  const far = { lat: 46, lon: 15 };
  const ids = (es: RoadEvent[]) => withoutTwins(es).map((x) => x.id);
  expect(ids([e("SIT:1"), e("HAK:E:same", { position: far })])).toEqual(["SIT:1"]);
  expect(ids([e("SIT:1"), e("HAK:E:close", { description: { hr: "Kvar", en: null } })])).toEqual(["SIT:1"]);
  expect(ids([e("SIT:1"), e("HAK:E:other", { road: "A2" }), e("HAK:E:off", { road: "A2", segmentIds: [] })])).toEqual(["SIT:1", "HAK:E:other"]);
});
