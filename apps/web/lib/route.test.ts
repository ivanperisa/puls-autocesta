import type { TollFile } from "@puls/shared";
import { describe, expect, it } from "vitest";
import type { Segment } from "./data";
import { buildPlaces, findRoute, placeNamed, routeTime, routeTolls, searchPlaces } from "./route";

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
