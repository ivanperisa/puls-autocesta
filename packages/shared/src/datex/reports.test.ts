import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRoadReports } from "./situations";

const file = (n: string) => readFileSync(new URL(`../../../../fixtures/${n}`, import.meta.url), "utf8");

describe("notices of Hrvatske ceste (DATEX II v3)", () => {
  it("tells a closed road from a ban for some vehicles, and names the road from the text when the code is missing", () => {
    const r = parseRoadReports(file("hc/events.xml"));
    expect(r.map((x) => [x.type, x.road])).toEqual([["closure", "D546"], ["weather", "D8"], ["other", "D42"]]);
    expect(r[1]!.title.hr).toMatch(/^zabrana za autobuse na kat/);
    expect(r[1]!.text).toMatch(/Senj i Karlobag/);
    expect(r[0]!.line!.length).toBeGreaterThan(1);
    const [lon, lat] = r[0]!.line![0]!;
    expect(lon).toBeLessThan(20);
    expect(lat).toBeGreaterThan(42);
  });

  it("counts roadworks that close the road as closures, but not a closed rest stop", () => {
    expect(parseRoadReports(file("hc/roadworks.xml")).map((x) => [x.type, x.road])).toEqual([["roadworks", "D5"], ["roadworks", "D10"], ["closure", "D66"]]);
  });
});

it("reads the Auto Club's notices with the same parser", () => {
  const r = parseRoadReports(file("hak/roadworks.xml"));
  expect(r.length).toBeGreaterThan(0);
  expect(r.every((x) => x.position && x.title.hr)).toBe(true);
});
