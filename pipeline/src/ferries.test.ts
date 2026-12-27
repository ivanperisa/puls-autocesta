import { expect, it } from "vitest";
import { buildFerries } from "./ferries";

const ports = { a: { name: "A", lon: 15, lat: 44 }, b: { name: "B", lon: 15.1, lat: 44 }, c: { name: "C", lon: 15.05, lat: 44.05 }, v: { name: "V", lon: 15.05, lat: 44.01, approx: true } };
const sea: [number, number][][] = [[[15, 44], [15.05, 43.99], [15.1, 44]]];
const row = (no: string, stops: string[]) => ({ no, operator: "X", kind: "car" as const, stops });

it("follows the mapped way between ports", () => {
  const { file, missing } = buildFerries([row("1", ["a", "b"])], ports, sea);
  expect(missing).toEqual([]);
  expect(file.lines[0]!.line[0]).toContainEqual([15.05, 43.99]);
  expect(file.lines[0]!.km).toBeGreaterThan(8);
  expect(Object.keys(file.ports)).toEqual(["a", "b"]);
});

it("reports a leg without a way and skips a stop known only by its village", () => {
  const { file, missing } = buildFerries([row("1", ["a", "c"]), row("2", ["a", "v", "b"])], ports, sea);
  expect(missing).toHaveLength(1);
  expect(file.lines[0]!.line).toEqual([]);
  expect(file.lines[1]!.line).toHaveLength(1);
  expect(file.lines[1]!.km).toBeNull();
});
