import type { TollFile } from "@puls/shared";
import { describe, expect, it } from "vitest";
import type { Segment } from "./data";
import { buildPlaces, findRoute, placeAt, placeNamed, tripToll, routeTime, routeTolls, searchPlaces, surePlace } from "./route";

const both = (road: string, a: string, b: string, km: number): Segment[] =>
  [[a, b], [b, a]].map(([f, t]) => ({ id: `${road}-${f}-${t}`, geometry: { coordinates: [[16, 45], [16, 45]] }, properties: { road, fromJunction: f, toJunction: t, lengthKm: km } }) as unknown as Segment);
const net = [
  ...both("A3", "LUČKO", "BUZIN", 7),
  ...both("A3", "BUZIN", "ZAGREB ISTOK", 9),
  ...both("A4", "ZAGREB ISTOK", "SVETA HELENA", 20),
  ...both("A4", "SVETA HELENA", "VARAŽDIN", 40),
  ...both("A1", "LUČKO", "BOSILJEVO 2", 60),
  ...both("A1", "BOSILJEVO 2", "SPLIT", 310),
  ...both("A6", "BOSILJEVO 2", "ČAVLE", 75),
  ...both("A6", "ČAVLE", "OREHOVICA", 5),
];
const places = buildPlaces(net, (s) => s[0] + s.slice(1).toLowerCase());
const at = (n: string) => placeNamed(places, n)!;
const ids = (a: string, b: string) => findRoute(net, at(a), at(b))?.map((s) => s.id);

describe("route", () => {
  it("leaves a town at the junction nearest to the goal and changes motorways", () => {
    expect(ids("Zagreb", "Split")).toEqual(["A1-LUČKO-BOSILJEVO 2", "A1-BOSILJEVO 2-SPLIT"]);
    expect(ids("Zagreb", "Varaždin")?.[0]).toBe("A4-ZAGREB ISTOK-SVETA HELENA");
    expect(ids("Split", "Rijeka")).toEqual(["A1-SPLIT-BOSILJEVO 2", "A6-BOSILJEVO 2-ČAVLE", "A6-ČAVLE-OREHOVICA"]);
  });

  it("has no route within one place", () => {
    expect(findRoute(net, at("Zagreb"), at("Buzin"))).toBeNull();
  });

  it("finds places without diacritics, towns before junctions", () => {
    expect(searchPlaces(places, "varazdin")[0]?.name).toBe("Varaždin");
    expect(searchPlaces(places, "zag").map((p) => p.name)).toEqual(["Zagreb", "Zagreb istok"]);
  });

  it("adds up time, delay and segments without a measurement", () => {
    const legs = findRoute(net, at("Zagreb"), at("Split"))!;
    const r = routeTime(legs, new Map([[legs[0]!.id, { s: 2400, expectedS: 1800 }]]), {});
    expect(r).toMatchObject({ km: 370, delayS: 600, assumed: 1 });
    expect(Math.round(r.totalS)).toBe(2400 + Math.round((310 / 110) * 3600));
  });

  it("adds the tolls of separate systems", () => {
    const file = {
      stations: ["Zagreb", "Split", "Rijeka (Grobnik)", "Sveta Helena", "Varaždin"],
      rows: [[4, 3, [0, 5, 0, 0, 0], null], [0, 1, [0, 26, 0, 0, 0], null], [1, 2, [0, 25, 0, 0, 0], null]],
    } as unknown as TollFile;
    expect(routeTolls(findRoute(net, at("Varaždin"), at("Split"))!, file, 1)).toEqual([
      { from: "Varaždin", to: "Sveta Helena", eur: 5 },
      { from: "Zagreb", to: "Split", eur: 26 },
    ]);
    expect(routeTolls(findRoute(net, at("Split"), at("Rijeka"))!, file, 1)).toEqual([{ from: "Split", to: "Rijeka (Grobnik)", eur: 25 }]);
  });
});

describe("a tap on the map", () => {
  const seg = (a: string, b: string, x: number, x2: number) => ({ id: a + b, geometry: { coordinates: [[x, 45], [x2, 45]] }, properties: { road: "A3", fromJunction: a, toJunction: b, lengthKm: 5 } }) as unknown as Segment;
  const line = [seg("LUČKO", "BUZIN", 15.9, 16), seg("BUZIN", "BOSILJEVO 2", 16, 16.5), seg("BOSILJEVO 2", "SPLIT", 16.5, 17)];
  const all = buildPlaces(line, (s) => s[0] + s.slice(1).toLowerCase());
  const tap = (lon: number, kmPerPx: number) => placeAt(all, line, { lon, lat: 45 }, kmPerPx)?.place.name;

  it("means the town from afar and the junction up close", () => {
    expect(tap(15.99, 1)).toBe("Zagreb");
    expect(tap(15.99, 0.05)).toBe("Buzin");
  });
  it("skips crossings without an exit", () => {
    expect(tap(16.45, 0.05)).toBe("Buzin");
    expect(tap(16.55, 0.05)).toBe("Split");
  });
});

describe("toll of a trip", () => {
  const file = { stations: ["Zagreb", "Split"], rows: [[0, 1, [16, 26.4]]] } as unknown as TollFile;
  const toll = (a: string, b: string) => tripToll(findRoute(net, at(a), at(b))!, file, 1);
  it("tells a free trip from one without a price", () => {
    expect(toll("Zagreb", "Split")).toMatchObject({ eur: 26.4, state: "exact" });
    expect(toll("Buzin", "Zagreb istok").state).toBe("free");
    expect(toll("Bosiljevo 2", "Split").state).toBe("unknown");
  });
});

it("takes a typed name only when it is clear", () => {
  const p = (name: string) => ({ name, nodes: [name], roads: [], off: false });
  const some = [p("Zagreb"), p("Zagreb Istok"), p("Zadar"), p("Split")];
  expect(surePlace(some, "zagreb ")?.name).toBe("Zagreb");
  expect(surePlace(some, "spl")?.name).toBe("Split");
  expect(surePlace(some, "za")).toBeNull();
  expect(surePlace(some, "")).toBeNull();
});
