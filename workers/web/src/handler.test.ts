import { describe, expect, it } from "vitest";
import { allowed, cacheSeconds, contentType, handle, type Env } from "./handler";

const SITE: Record<string, string> = {
  "site/index.html": "<html>karta</html>",
  "site/statistika/index.html": "<html>statistika</html>",
  "site/404.html": "<html>nema</html>",
  "site/_next/static/chunks/a.js": "x",
};

function env(over: Partial<Env> = {}, data: Record<string, string> = {}): Env {
  const files = { ...SITE, ...data };
  return {
    SITE_PUBLIC: "false",
    SITE_PASSWORD: "tajna",
    PUBLIC: {
      head: async (key: string) => (key in files ? { httpEtag: '"e1"' } : null),
      get: async (key: string) => (key in files ? { body: new Response(files[key]).body, httpEtag: '"e1"' } : null),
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
    expect(ok.headers.get("cache-control")).toBe("private, max-age=0, must-revalidate");
    expect(ok.headers.get("x-robots-tag")).toContain("noindex");
    // No password configured: nobody gets in.
    expect(allowed(new Request("https://s/", { headers: auth("") }), env({ SITE_PASSWORD: undefined }))).toBe(false);
  });

  it("opens when public", async () => {
    const r = await handle(new Request("https://s/"), env({ SITE_PUBLIC: "true" }));
    expect(r.status).toBe(200);
    expect(r.headers.get("x-robots-tag")).toBeNull();
    expect(r.headers.get("content-security-policy")).toContain("tiles.openfreemap.org");
    expect(r.headers.get("content-security-policy")).toContain("script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com");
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

  it("serves the static site from the bucket", async () => {
    const e = env({ SITE_PUBLIC: "true" });
    const home = await handle(new Request("https://s/?s=a1"), e);
    expect(await home.text()).toBe("<html>karta</html>");
    expect(home.headers.get("content-type")).toContain("text/html");
    expect(home.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
    expect(await (await handle(new Request("https://s/statistika/"), e)).text()).toBe("<html>statistika</html>");
    const redirect = await handle(new Request("https://s/statistika?c=x"), e);
    expect(redirect.status).toBe(308);
    expect(redirect.headers.get("location")).toBe("https://s/statistika/?c=x");
    const chunk = await handle(new Request("https://s/_next/static/chunks/a.js"), e);
    expect(chunk.headers.get("cache-control")).toContain("immutable");
    expect(chunk.headers.get("content-type")).toContain("javascript");
    const missing = await handle(new Request("https://s/nema/"), e);
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe("<html>nema</html>");
    // Site files are not reachable through /data.
    expect((await handle(new Request("https://s/data/site/index.html"), e)).status).toBe(404);
  });

  it("knows content types and cache times", () => {
    expect(contentType("network/segments.geojson")).toBe("application/geo+json");
    expect(cacheSeconds("segments/a.json")).toBe(600);
    expect(cacheSeconds("network/day/2026-12-22.json")).toBe(300);
  });
});
