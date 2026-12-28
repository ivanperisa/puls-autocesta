import type { PublicEvent } from "@puls/shared/public";
import { describe, expect, it } from "vitest";
import { news, quiet, readSubscription, readTravel, type Subscription } from "./alerts";
import { handle, run, type Env } from "./index";
import { encrypt, toB64, vapidHeader } from "./webpush";

const UA = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const AUTH = "BTBZMqHH6r4Tts7J_aSIgg";
const ENDPOINT = "https://web.push.apple.com/abc";
const legs: [string, string | null][] = [["a1-x-y", "1"], ["a1-y-z", "2"]];
const sub = (told: Subscription["told"] = { events: [], late: {} }): Subscription => ({ endpoint: ENDPOINT, p256dh: UA, auth: AUTH, lang: "hr", trips: [{ name: "X – Z", url: "/?od=X&do=Z", legs }], told });
const accident = (id: string, segmentIds = ["a1-y-z"]) => ({ id, type: "accident", road: "A1", segmentIds, startedAtUtc: "2026-12-28T10:00:00Z", endedAtUtc: null, description: { hr: "Vozi se jednim trakom.", en: null } }) as unknown as PublicEvent;
const at = new Date("2026-12-28T11:00:00Z");

it("encrypts like the example of RFC 8291", async () => {
  const out = await encrypt("When I grow up, I want to be a watermelon", { endpoint: ENDPOINT, p256dh: UA, auth: AUTH }, {
    salt: "DGv6ra1nlYgDCS1FRnbzlw",
    publicKey: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
    privateKey: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  });
  expect(toB64(out)).toBe("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});

it("signs a token the push service can check", async () => {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const publicKey = toB64((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const { d } = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  const h = await vapidHeader(ENDPOINT, { publicKey, privateKey: d!, subject: "https://example.com" }, 0);
  const [, head, body, sign] = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=/.exec(h)!;
  const raw = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  expect(JSON.parse(new TextDecoder().decode(raw(body!)))).toEqual({ aud: "https://web.push.apple.com", exp: 43200, sub: "https://example.com" });
  expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey, raw(sign!), new TextEncoder().encode(`${head}.${body}`))).toBe(true);
});

describe("what is told", () => {
  it("tells a new accident once, and nothing on the first look", () => {
    const first = news(sub(null), [accident("1")], new Map(), at);
    expect(first.messages).toEqual([]);
    const second = news(sub(first.told), [accident("1"), accident("2"), accident("3", ["a3-other"])], new Map(), at);
    expect(second.messages).toEqual([{ title: "Nesreća na A1", body: "X – Z: Vozi se jednim trakom.", url: "/?od=X&do=Z", tag: "2" }]);
    expect(news(sub(second.told), [accident("1"), accident("2")], new Map(), at).messages).toEqual([]);
  });

  it("tells a delay again only after it was over", () => {
    const delay = (s: number) => new Map([["1", { s: 600 + s, expected: 600 }], ["2", { s: 300, expected: 400 }]]);
    const a = news(sub(), [], delay(700), at);
    expect(a.messages.map((m) => m.title)).toEqual(["Zastoj: 12 min dulje nego inače"]);
    const b = news(sub(a.told), [], delay(900), new Date(at.getTime() + 300_000));
    expect(b.messages).toEqual([]);
    const c = news(sub(b.told), [], delay(60), new Date(at.getTime() + 600_000));
    expect(news(sub(c.told), [], delay(900), new Date(at.getTime() + 900_000)).messages).toHaveLength(1);
  });

  it("sleeps at night, by Croatian time", () => {
    expect(quiet(new Date("2026-12-28T21:00:00Z"))).toBe(true);
    expect(quiet(new Date("2026-12-28T20:59:00Z"))).toBe(false);
    expect(quiet(new Date("2026-12-28T05:00:00Z"))).toBe(false);
  });
});

it("reads travel times", () => {
  const xml = '<x><elaboratedData><basicData><measurementOrCalculationTime>2026-12-28T11:55:00.000+01:00</measurementOrCalculationTime><predefinedLocationReference targetClass="PredefinedLocation" id="15108" version="1" /><travelTime><duration>124.0</duration></travelTime><freeFlowTravelTime><duration>1.0</duration></freeFlowTravelTime><normallyExpectedTravelTime><duration>122.0</duration></normallyExpectedTravelTime></basicData></elaboratedData></x>';
  expect([...readTravel(xml, at.getTime())]).toEqual([["15108", { s: 124, expected: 122 }]]);
  expect(readTravel(xml, at.getTime() + 3600_000).size).toBe(0);
});

it("takes only the browsers' own push services", () => {
  const { told: _, ...good } = sub();
  expect(readSubscription(good)).toEqual(good);
  for (const endpoint of ["https://example.com/x", "http://web.push.apple.com/x", "https://web.push.apple.com.evil.com/x", "https://web.push.apple.com:8443/x", "nope"]) expect(readSubscription({ ...good, endpoint })).toBeNull();
  expect(readSubscription({ ...good, trips: [{ name: "x", url: "https://evil.com", legs }] })).toBeNull();
  expect(readSubscription({ ...good, auth: "short" })).toBeNull();
});

it("keeps, serves and drops a subscription", async () => {
  const store = new Map<string, string>();
  const get = (m: Map<string, string>) => async (k: string) => (m.has(k) ? { etag: "e", json: async () => JSON.parse(m.get(k)!) as unknown, text: async () => m.get(k)! } : null);
  const pub = new Map([["now.json", JSON.stringify({ events: [accident("1")] })]]);
  const env = {
    SITE: "https://s.hr",
    LIMIT: { limit: async () => ({ success: true }) },
    RAW: { put: async (k: string, v: string) => void store.set(k, v), delete: async (k: string) => void store.delete(k), get: get(store), list: async () => ({ objects: [...store.keys()].map((key) => ({ key })) }) },
    PUBLIC: { get: get(pub) },
  } as unknown as Env;
  const { told: _, ...body } = sub();
  const post = (b: unknown, origin = "https://s.hr") => handle(new Request("https://s.hr/push/trips", { method: "POST", headers: { origin }, body: JSON.stringify(b) }), env);
  expect((await post(body, "https://other.hr")).status).toBe(403);
  expect((await post({ ...body, endpoint: "https://example.com" })).status).toBe(400);
  expect((await post(body)).status).toBe(200);
  const sent: string[] = [];
  const sender = async (_: unknown, m: object) => (sent.push((m as { tag: string }).tag), sent.length < 2);
  await run(env, at, sender);
  expect(sent).toEqual([]);
  pub.set("now.json", JSON.stringify({ events: [accident("1"), accident("2")] }));
  await run(env, at, sender);
  await run(env, at, sender);
  expect(sent).toEqual(["2"]);
  pub.set("now.json", JSON.stringify({ events: [accident("3")] }));
  await run(env, at, sender);
  expect(store.size).toBe(0);
});
