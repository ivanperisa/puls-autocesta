import { expect, it } from "vitest";
import type { OsmWay } from "./geometry";
import { Streets, unspur } from "./streets";
import { covering } from "./transit";

const way = (id: number, nodes: number[], pts: [number, number][], tags: Record<string, string>): OsmWay => ({ type: "way", id, nodes, geometry: pts.map(([lon, lat]) => ({ lon, lat })), tags });

it("follows the street around the corner and stays straight where there is none", () => {
  const s = new Streets([way(1, [1, 2, 3], [[16, 45], [16.01, 45], [16.01, 45.01]], { highway: "secondary" })]);
  const line = s.route([[16.001, 45.0002], [16.0102, 45.009], [16.05, 45.05]]);
  expect(line.some(([x, y]) => x === 16.01 && y === 45)).toBe(true);
  expect(line.at(-1)).toEqual([16.05, 45.05]);
});

it("drops short spurs only", () => {
  const pos: [number, number][] = [[16, 45], [16.001, 45], [16.001, 45.0004], [16.002, 45], [16.001, 45.01]];
  expect(unspur([0, 1, 2, 1, 3], pos)).toEqual([0, 1, 3]);
  expect(unspur([0, 1, 4, 1, 3], pos)).toEqual([0, 1, 4, 1, 3]);
});

it("keeps the variants that add a stretch", () => {
  expect(covering([["a", "b", "c"], ["a", "b"], ["c", "b", "a"]])).toEqual([["a", "b", "c"], ["c", "b", "a"]]);
});
