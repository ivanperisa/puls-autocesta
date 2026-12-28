import type { TransitNetwork, TransitTimes } from "@puls/shared";
import { expect, it } from "vitest";
import { clock, lineRef, nextDepartures, readChoice } from "./transit";

const net = { lines: [{ id: 0, no: "6", name: "Črnomerec - Sopot", mode: "tram", line: [] }], stops: [], days: { "2026-12-27": [1], "2026-12-28": [0], "2026-12-29": [0] } } as unknown as TransitNetwork;
const times: TransitTimes = { version: 1, stops: { a: [{ l: 0, h: "Sopot", s: 0, t: [300, 600, 1430] }, { l: 0, h: "Sopot", s: 1, t: [1445, 1450] }] } };

it("counts yesterday's runs after midnight and goes on into tomorrow", () => {
  expect(nextDepartures(net, times, "a", "2026-12-28", 6)[0]!.next).toEqual([10, 300, 600]);
  expect(nextDepartures(net, times, "a", "2026-12-28", 700)[0]!.next).toEqual([1430, 1740, 2040]);
  expect(nextDepartures(net, times, "b", "2026-12-28", 6)).toEqual([]);
  expect(clock(1740)).toBe("05:00");
});

it("reads links", () => {
  expect(readChoice("zet.s.i-o979")).toEqual({ op: "zet", stop: "i-o979", line: null });
  expect(readChoice("zet")).toEqual({ op: "zet", stop: null, line: null });
  expect(readChoice(null).op).toBeNull();
  expect(lineRef("hz", { no: "", name: "Banova Jaruga - Daruvar" })).toBe("hz.l.banova-jaruga-daruvar");
});
