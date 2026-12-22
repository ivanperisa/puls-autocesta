import { describe, expect, it } from "vitest";
import { allowed, cacheSeconds, contentType, handle, type Env } from "./handler";

function env(over: Partial<Env> = {}, files: Record<string, string> = {}): Env {
  return {
    SITE_PUBLIC: "false",
    SITE_PASSWORD: "tajna",
    ASSETS: { fetch: async () => new Response("<html></html>", { headers: { "content-type": "text/html" } }) },
    PUBLIC: {
      get: async (key: string) =>
        key in files
          ? {
              body: new Response(files[key]).body,
              httpEtag: '"e1"',
              writeHttpMetadata: () => {},
            }
          : null,
    } as unknown as R2Bucket,
    ...over,
  };
}

const auth = (pw: string) => ({ authorization: `Basic ${btoa(`x:${pw}`)}` });

describe("web worker", () => {
  it("locks the site until it is public", async () => {
    expect((await handle(new Request("https://s/"), env())).status).toBe(401);
    expect((await handle(new Request("https://s/", { headers: auth("krivo") }), env())).status).toBe(401);
    const ok = await handle(new Request("https://s/", { headers: auth("tajna") }), env());
    expect(ok.status).toBe(200);
    expect(ok.headers.get("x-robots-tag")).toContain("noindex");
    // No password configured: nobody gets in.
    expect(allowed(new Request("https://s/", { headers: auth("") }), env({ SITE_PASSWORD: undefined }))).toBe(false);
  });

  it("opens when public", async () => {
    const r = await handle(new Request("https://s/"), env({ SITE_PUBLIC: "true" }));
    expect(r.status).toBe(200);
    expect(r.headers.get("x-robots-tag")).toBeNull();
    expect(r.headers.get("content-security-policy")).toContain("tiles.openfreemap.org");
  });

  it("serves data from the public bucket with types and caching", async () => {
    const e = env({ SITE_PUBLIC: "true" }, { "now.json": '{"a":1}', "network/segments.geojson": "{}" });
    const r = await handle(new Request("https://s/data/now.json"), e);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ a: 1 });
    expect(r.headers.get("content-type")).toContain("application/json");
    expect(r.headers.get("cache-control")).toBe("public, max-age=60");
    expect((await handle(new Request("https://s/data/missing.json"), e)).status).toBe(404);
    expect((await handle(new Request("https://s/data/a/..%2Fnow.json"), e)).status).toBe(404);
    expect((await handle(new Request("https://s/data/now.json", { method: "POST" }), e)).status).toBe(405);
    const locked = await handle(new Request("https://s/data/now.json", { headers: auth("tajna") }), env({}, { "now.json": "{}" }));
    expect(locked.headers.get("cache-control")).toBe("private, max-age=60");
  });

  it("knows content types and cache times", () => {
    expect(contentType("network/segments.geojson")).toBe("application/geo+json");
    expect(cacheSeconds("segments/a.json")).toBe(600);
    expect(cacheSeconds("network/day/2026-12-22.json")).toBe(300);
  });
});
