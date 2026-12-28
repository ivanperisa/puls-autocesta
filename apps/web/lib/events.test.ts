import { expect, it } from "vitest";
import { eventKind } from "./events";
import { encOff, parsePrefs, DEFAULTS } from "./prefs";

const kind = (hr: string) => eventKind({ type: "closure", description: { hr } });

it("tells a closed road from a closed exit and a partial ban", () => {
  expect(kind("Zabrana prometa za sva vozila zbog olujnog vjetra na autocesti A1")).toBe("closure");
  expect(kind("Zabrana prometa za sva vozila osim osobnih zbog olujnog vjetra na autocesti A1. Preporuka za obilazak 1.skupine vozila")).toBe("partial");
  expect(kind("Zbog dogradnje čvora Split privremeno je zatvoren izlazni krak čvora Split")).toBe("exit");
  expect(kind("")).toBe("closure");
});

it("reads what was kept and survives nonsense", () => {
  expect(parsePrefs(null)).toEqual(DEFAULTS);
  expect(parsePrefs("null")).toEqual(DEFAULTS);
  expect(parsePrefs('{"cls":"XX","people":0,"fuel":"a","enc":"season"}')).toEqual({ ...DEFAULTS, enc: "season" });
});

it("gives the seasonal discount only from November to March", () => {
  expect(encOff("season", 12)).toBe(0.3348);
  expect(encOff("season", 7)).toBe(0.2174);
  expect(encOff("none", 1)).toBe(0);
});
