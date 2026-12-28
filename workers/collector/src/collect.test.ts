import { describe, expect, it } from "vitest";
import { collectAll, collectSource, DISABLE_FLAG_KEY, looksLikeXml, rawKey, shouldRun, SOURCES, DAILY, type BucketLike, type CollectEnv } from "./collect";

const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

function bucket(existing: string[] = []) {
  const store = new Map<string, ArrayBuffer>(existing.map((k) => [k, new ArrayBuffer(1)]));
  const b: BucketLike & { store: typeof store } = {
    store,
    async put(key, value) { store.set(key, value); },
    async head(key) { return store.has(key) ? {} : null; },
  };
  return b;
}

function env(over: Partial<CollectEnv> = {}) {
  return { RAW: bucket(), PUBLIC: bucket(), BASE_URL: "https://example.test/dc/", ...over } as CollectEnv & {
    RAW: ReturnType<typeof bucket>;
    PUBLIC: ReturnType<typeof bucket>;
  };
}

const at = new Date("2026-12-18T05:05:00Z");
const xml = '<?xml version="1.0"?><d2LogicalModel/>';
const respond = (body: string, status = 200): typeof fetch => async () => new Response(body, { status });

describe("helpers", () => {
  it("builds UTC raw keys", () => {
    expect(rawKey("traffic", at)).toBe("xml/traffic/2026-12-18/0505.xml");
  });

  it("sniffs XML", () => {
    expect(looksLikeXml(enc(xml))).toBe(true);
    expect(looksLikeXml(enc("\uFEFF  \n<root/>"))).toBe(true);
    expect(looksLikeXml(enc('{"error":1}'))).toBe(false);
    expect(looksLikeXml(enc("<!DOCTYPE html><html>login</html>"))).toBe(false);
  });
});

describe("collectSource", () => {
  const src = { id: "traffic", dataset: "b2b.hac.trafficData" };

  it("stores valid XML in RAW only while live publishing is off", async () => {
    const e = env();
    const r = await collectSource(src, e, at, respond(xml));
    expect(r).toMatchObject({ ok: true, key: "xml/traffic/2026-12-18/0505.xml" });
    expect(e.RAW.store.has("xml/traffic/2026-12-18/0505.xml")).toBe(true);
    expect(e.PUBLIC.store.size).toBe(0);
  });

  it("also writes live/ when PUBLISH_LIVE is true", async () => {
    const e = env({ PUBLISH_LIVE: "true" });
    await collectSource(src, e, at, respond(xml));
    expect(e.PUBLIC.store.has("live/traffic.xml")).toBe(true);
  });

  it("sends basic auth and requests the dataset URL", async () => {
    let seen: Request | undefined;
    const f: typeof fetch = async (input, init) => { seen = new Request(input, init); return new Response(xml); };
    await collectSource(src, env({ PROMET_USERNAME: "u", PROMET_PASSWORD: "p" }), at, f);
    expect(seen?.url).toBe("https://example.test/dc/b2b.hac.trafficData");
    expect(seen?.headers.get("authorization")).toBe(`Basic ${btoa("u:p")}`);
  });

  it.each([
    ["HTTP error", respond(xml, 503), "HTTP 503"],
    ["empty body", respond(""), "empty body"],
    ["non-XML body", respond("<html>nope</html>"), "not XML"],
  ])("rejects %s", async (_, f, reason) => {
    const e = env();
    expect(await collectSource(src, e, at, f)).toMatchObject({ ok: false, reason });
    expect(e.RAW.store.size).toBe(0);
  });

  it("skips sources without a dataset", async () => {
    expect(await collectSource({ id: "meteo", dataset: null }, env(), at)).toMatchObject({ ok: false, skipped: true });
  });
});

describe("live-only sources", () => {
  it("are published but not kept in the raw bucket", async () => {
    const e = env();
    const r = await collectSource({ id: "signs", dataset: "b2b.hac.vmsData", liveOnly: true }, { ...e, PUBLISH_LIVE: "true" }, at, async () => new Response(xml));
    expect(r).toMatchObject({ ok: true, key: "live/signs.xml" });
    expect(await e.RAW.head(rawKey("signs", at))).toBeNull();
    expect(await collectSource({ id: "signs", dataset: "x", liveOnly: true }, { ...e, PUBLISH_LIVE: "false" }, at, async () => new Response(xml))).toMatchObject({ ok: false, skipped: true });
  });
});

it("copies JSON for the browser and refuses anything else", async () => {
  const e = env({ PUBLISH_LIVE: "true" });
  const src = { id: "stateRoads", dataset: "x", liveOnly: true, json: true };
  expect(await collectSource(src, e, at, respond('{"features":[]}'))).toMatchObject({ ok: true, key: "live/stateRoads.json" });
  expect(await collectSource(src, e, at, respond("<html>login</html>"))).toMatchObject({ ok: false, reason: "not JSON" });
});

it("keeps pipeline-only sources out of the public bucket", async () => {
  const e = env({ PUBLISH_LIVE: "true" });
  await collectSource({ id: "stateRoads", dataset: "x", rawOnly: true }, e, at, respond(xml));
  expect(e.RAW.store.size).toBe(1);
  expect(e.PUBLIC.store.size).toBe(0);
});

describe("collectAll", () => {
  it("keeps going when one source throws", async () => {
    const f: typeof fetch = async (input) => {
      if (String(input).includes("situation")) throw new Error("boom");
      return new Response(xml);
    };
    const results = await collectAll(env(), at, f, [
      { id: "traffic", dataset: "b2b.hac.trafficData" },
      { id: "situations", dataset: "b2b.hac.situationData" },
    ]);
    expect(results.map((r) => r.ok)).toEqual([true, false]);
  });

  it("does nothing when the kill switch is set", async () => {
    const e = env({ RAW: bucket([DISABLE_FLAG_KEY]) });
    let called = false;
    const results = await collectAll(e, at, async () => { called = true; return new Response(xml); });
    expect(called).toBe(false);
    expect(results.every((r) => !r.ok && r.skipped)).toBe(true);
  });
});

describe("shouldRun", () => {
  const live = { id: "traffic", dataset: "x" };
  const daily = { id: "parking", dataset: "x", everyMinutes: DAILY };

  it("runs live sources on every 5-minute run", () => {
    expect(shouldRun(live, new Date("2026-12-21T10:05:00Z"))).toBe(true);
  });

  it("runs daily tables only at 03:00 UTC", () => {
    expect(shouldRun(daily, new Date("2026-12-21T03:00:00Z"))).toBe(true);
    expect(shouldRun(daily, new Date("2026-12-21T03:05:00Z"))).toBe(false);
    expect(shouldRun(daily, new Date("2026-12-21T00:00:00Z"))).toBe(false);
  });

  it("fetches only the live feeds on an ordinary run", async () => {
    const urls: string[] = [];
    const f: typeof fetch = async (input) => { urls.push(String(input)); return new Response(xml); };
    await collectAll(env(), new Date("2026-12-21T10:05:00Z"), f, SOURCES);
    expect(urls.map((u) => u.split("/").pop()).sort()).toEqual([
      "b2b.hac.situationData", "b2b.hac.trafficData", "b2b.hac.travelTimeData", "b2b.hac.vmsData", "b2b.hac.weatherStationsData",
    ]);
  });
});

it("fetches every configured source once the night runs are over, a few at a time", async () => {
  const perRun: string[][] = [];
  for (let minute = 0; minute < 55; minute++) {
    if (minute % 5 !== 0 && minute % 5 !== 2) continue; // the two crons
    const urls: string[] = [];
    await collectAll(env(), new Date(Date.UTC(2026, 11, 21, 3, minute)), async (input) => { urls.push(String(input)); return new Response(xml); }, SOURCES);
    perRun.push(urls);
  }
  expect(new Set(perRun.flat()).size).toBe(SOURCES.filter((s) => s.dataset).length);
  expect(Math.max(...perRun.map((r) => r.length))).toBeLessThanOrEqual(9);
});

it("keeps one copy of a timetable and refuses anything that is not an archive", async () => {
  const zet = SOURCES.find((s) => s.id === "zet")!;
  const e = env();
  const at = new Date("2026-12-28T03:20:00Z");
  expect(await collectSource(zet, e, at, async () => new Response(new Uint8Array([0x50, 0x4b, 3, 4])))).toMatchObject({ ok: true, key: "gtfs/zet.zip" });
  expect(await collectSource(zet, e, at, async () => new Response("<html>"))).toMatchObject({ ok: false, reason: "not zip" });
});
