import { expect, it } from "vitest";
import { parseParts } from "./parts";

it("shows everything until something is switched off", () => {
  expect(Object.values(parseParts(null)).every(Boolean)).toBe(true);
  expect(parseParts("transit,old-part")).toEqual({ state: true, ferries: true, transit: false, stats: true, tolls: true });
});
