import { describe, expect, it } from "vitest";
import { HOURLY_WORKFLOW_URL, maybeDispatchHourly } from "./dispatch";

describe("hourly dispatch", () => {
  it("dispatches at :20 with a token only", async () => {
    const calls: [string, RequestInit][] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    expect(await maybeDispatchHourly({ GITHUB_DISPATCH_TOKEN: "t" }, new Date("2026-12-22T05:15:00Z"), f)).toBe("not this minute");
    expect(await maybeDispatchHourly({}, new Date("2026-12-22T05:20:00Z"), f)).toBe("no token");
    expect(await maybeDispatchHourly({ GITHUB_DISPATCH_TOKEN: "t" }, new Date("2026-12-22T05:20:00Z"), f)).toBe("dispatched");
    expect(calls).toHaveLength(1);
    expect(calls[0]![0]).toBe(HOURLY_WORKFLOW_URL);
    expect(JSON.parse(String(calls[0]![1].body))).toEqual({ ref: "main" });
  });
});
