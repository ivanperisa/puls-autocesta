import { describe, expect, it } from "vitest";
import { localParts, utcHourStart, utcHoursOfLocalDate, utcKeyParts } from "./time";

describe("localParts", () => {
  it("uses UTC+1 in winter", () => {
    expect(localParts("2026-12-18T23:30:00Z")).toEqual({ date: "2026-12-19", hour: 0, weekday: 5 });
  });

  it("uses UTC+2 in summer", () => {
    expect(localParts("2026-07-01T22:00:00Z")).toEqual({ date: "2026-07-02", hour: 0, weekday: 3 });
  });

  it("rejects invalid input", () => {
    expect(() => localParts("nonsense")).toThrow();
  });
});

describe("utcHoursOfLocalDate", () => {
  it("has 24 hours on a normal day", () => {
    const hours = utcHoursOfLocalDate("2026-12-18");
    expect(hours).toHaveLength(24);
    expect(hours[0]).toBe("2026-12-17T23:00:00.000Z");
    expect(hours.at(-1)).toBe("2026-12-18T22:00:00.000Z");
  });

  it("has 23 hours on the spring-forward day", () => {
    const hours = utcHoursOfLocalDate("2026-03-29");
    expect(hours).toHaveLength(23);
    expect(hours[0]).toBe("2026-03-28T23:00:00.000Z");
    expect(hours.at(-1)).toBe("2026-03-29T21:00:00.000Z");
  });

  it("has 25 hours on the fall-back day, with local hour 2 twice", () => {
    const hours = utcHoursOfLocalDate("2026-10-25");
    expect(hours).toHaveLength(25);
    expect(hours[0]).toBe("2026-10-24T22:00:00.000Z");
    expect(hours.at(-1)).toBe("2026-10-25T22:00:00.000Z");
    expect(hours.map((h) => localParts(h).hour).filter((h) => h === 2)).toHaveLength(2);
  });
});

describe("utcHourStart / utcKeyParts", () => {
  it("truncates to the hour", () => {
    expect(utcHourStart("2026-12-18T15:42:10.123Z")).toBe("2026-12-18T15:00:00.000Z");
  });

  it("builds key parts in UTC", () => {
    expect(utcKeyParts(new Date("2026-12-18T05:05:00Z"))).toEqual({ date: "2026-12-18", time: "0505" });
  });
});
