import type { PublicEvent } from "@puls/shared/public";
import { news, quiet, readSubscription, readTravel, type Subscription } from "./alerts";
import { send, type Vapid } from "./webpush";

export interface Env {
  RAW: R2Bucket;
  PUBLIC: R2Bucket;
  LIMIT: RateLimit;
  SITE: string;
  VAPID_PUBLIC: string;
  VAPID_PRIVATE: string;
}

const PREFIX = "push/";
const MAX_BODY = 64_000;
/** Messages per run; the rest waits for the next one. */
const MAX_SENDS = 40;
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function keyOf(endpoint: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)));
  return `${PREFIX}${[...d].map((b) => b.toString(16).padStart(2, "0")).join("")}.json`;
}

export async function handle(req: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(req.url);
  if (pathname === "/push/key" && req.method === "GET") return json({ key: env.VAPID_PUBLIC });
  if (pathname !== "/push/trips" || req.method !== "POST") return new Response("Not found", { status: 404 });
  if (req.headers.get("origin") !== env.SITE) return json({ ok: false }, 403);
  if (!(await env.LIMIT.limit({ key: req.headers.get("cf-connecting-ip") ?? "" })).success) return json({ ok: false }, 429);
  const text = await req.text();
  if (text.length > MAX_BODY) return json({ ok: false }, 413);
  let sub: ReturnType<typeof readSubscription> = null;
  try {
    sub = readSubscription(JSON.parse(text));
  } catch {
    // Answered below.
  }
  if (!sub) return json({ ok: false }, 400);
  const key = await keyOf(sub.endpoint);
  if (sub.trips.length === 0) await env.RAW.delete(key);
  else await env.RAW.put(key, JSON.stringify({ ...sub, told: null } satisfies Subscription));
  return json({ ok: true });
}

export async function run(env: Env, now: Date, sender: typeof send = send): Promise<string> {
  if (quiet(now)) return "quiet hours";
  const { objects } = await env.RAW.list({ prefix: PREFIX, limit: 500 });
  if (!objects.length) return "no subscriptions";
  const [nowFile, xml] = await Promise.all([env.PUBLIC.get("now.json"), env.PUBLIC.get("live/travelTimes.xml")]);
  const events = nowFile ? ((await nowFile.json()) as { events: PublicEvent[] }).events : [];
  const travel = xml ? readTravel(await xml.text(), now.getTime()) : new Map();
  const vapid: Vapid = { publicKey: env.VAPID_PUBLIC, privateKey: env.VAPID_PRIVATE, subject: env.SITE };
  let sent = 0;
  let gone = 0;
  let failed = 0;
  for (const { key } of objects) {
    if (sent >= MAX_SENDS) break;
    const obj = await env.RAW.get(key);
    if (!obj) continue;
    const sub = (await obj.json()) as Subscription;
    const { messages, told } = news(sub, events, travel, now);
    try {
      let alive = true;
      for (const m of messages.slice(0, 3)) {
        if (alive) alive = await sender(sub, m, vapid);
        sent++;
      }
      if (!alive) {
        await env.RAW.delete(key);
        gone++;
        continue;
      }
    } catch {
      // Told again next time.
      failed++;
      continue;
    }
    // Only if the browser has not changed its trips meanwhile.
    if (JSON.stringify(told) !== JSON.stringify(sub.told)) await env.RAW.put(key, JSON.stringify({ ...sub, told }), { onlyIf: { etagMatches: obj.etag } });
  }
  return `${objects.length} subscriptions, ${sent} sent, ${gone} gone, ${failed} failed`;
}

export default {
  fetch: (req: Request, env: Env) => handle(req, env),
  scheduled: async (c: ScheduledController, env: Env) => console.log(await run(env, new Date(c.scheduledTime))),
} satisfies ExportedHandler<Env>;
