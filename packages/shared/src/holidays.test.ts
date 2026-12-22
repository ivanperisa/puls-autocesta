import { describe, expect, it } from "vitest";
import { easter, holidaysOn, isCroatianHoliday } from "./holidays";

describe("holidays", () => {
  it("computes Easter", () => {
    expect(easter(2026)).toBe("2026-04-05");
    expect(easter(2027)).toBe("2027-03-28");
    expect(easter(2024)).toBe("2024-03-31");
  });

  it("knows Croatian holidays, including moving ones", () => {
    expect(isCroatianHoliday("2026-12-25")).toBe(true);
    expect(isCroatianHoliday("2026-06-04")).toBe(true); // Tijelovo = Easter + 60
    expect(isCroatianHoliday("2026-12-24")).toBe(false);
    expect(isCroatianHoliday("2026-12-22")).toBe(false);
  });

  it("lists neighbouring countries' holidays", () => {
    expect(holidaysOn("2026-10-03").map((h) => h.country)).toEqual(["DE"]);
    expect(holidaysOn("2026-08-15").map((h) => h.country)).toEqual(["AT", "HR", "IT", "PL", "SI"]);
  });
});
