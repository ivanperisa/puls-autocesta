import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { FerryFile } from "@puls/shared";
import { bigPorts, findLines, island, lineName, snapFor } from "./ferries";

const f = JSON.parse(readFileSync(new URL("../../../data/network/ferries.json", import.meta.url), "utf8")) as FerryFile;
const line = (no: string) => f.lines.find((l) => l.no === no)!;

it("names lines by their ends", () => {
  expect(lineName(line("631"), f.ports)).toEqual({ name: "Split – Supetar", via: [] });
  expect(lineName(line("310"), f.ports)).toEqual({ name: "Mali Lošinj – Susak", via: ["Srakane Vele", "Unije"] });
});

it("finds lines by number and by any stop, without accents", () => {
  expect(findLines(f, "631").map((l) => l.no)).toEqual(["631"]);
  expect(findLines(f, "zizanj")).toEqual([]);
  expect(findLines(f, "gazenica").length).toBeGreaterThan(3);
  expect(findLines(f, "stari g").map((l) => l.no)).toEqual(["635"]);
});

it("finds an island by its ports", () => {
  expect(findLines(f, "hvar").map((l) => l.no).sort()).toEqual(["632", "635", "641", "9603"]);
  expect(Object.keys(f.ports).filter(island)).toHaveLength(32);
});

it("knows every stop and draws every line", () => {
  expect(f.lines.every((l) => l.line.length > 0 && l.stops.every((s) => f.ports[s]))).toBe(true);
  expect(bigPorts(f, 1)).toEqual(["split"]);
});

it("opens the sheet low where the main figures come first", () => {
  expect([snapFor(null, null), snapFor("D", null), snapFor("D", "123"), snapFor("J", "zet"), snapFor("T", null)]).toEqual(["peek", "peek", "peek", "peek", "peek"]);
  expect([snapFor("A1", null), snapFor("D8", null), snapFor("J", "zet.s.106"), snapFor("T", "split")]).toEqual(["half", "half", "half", "half"]);
});
