export interface Env {
  PUBLIC: R2Bucket;
  /** puls-push: subscriptions to trip alerts. */
  PUSH?: { fetch(req: Request): Promise<Response> };
  SITE_PUBLIC: string;
  SITE_PASSWORD?: string;
}

/** How long browsers and the edge may reuse each kind of public file. */
export function cacheSeconds(key: string): number {
  if (key === "status.json" || key === "now.json" || key.startsWith("live/")) return 60;
  if (key.startsWith("network/day/") || key.startsWith("state/")) return 300;
  // Built once a day.
  if (key.startsWith("transit/") || key === "ferry-times.json") return 3600;
  if (key === "network/segments.geojson") return 3600;
  return 600;
}

/** The static export of apps/web lives in the public bucket under this prefix (see the deploy-site workflow). */
export const SITE_PREFIX = "site/";

export function contentType(key: string): string {
  if (key.endsWith(".html")) return "text/html; charset=utf-8";
  if (key.endsWith(".js") || key.endsWith(".mjs")) return "text/javascript; charset=utf-8";
  if (key.endsWith(".css")) return "text/css; charset=utf-8";
  if (key.endsWith(".svg")) return "image/svg+xml";
  if (key.endsWith(".png")) return "image/png";
  if (key.endsWith(".ico")) return "image/x-icon";
  if (key.endsWith(".woff2")) return "font/woff2";
  if (key.endsWith(".txt")) return "text/plain; charset=utf-8";
  if (key.endsWith(".geojson")) return "application/geo+json";
  if (key.endsWith(".json")) return "application/json; charset=utf-8";
  if (key.endsWith(".xml")) return "application/xml; charset=utf-8";
  if (key.endsWith(".csv")) return "text/csv; charset=utf-8";
  return "application/octet-stream";
}

const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "geolocation=(self), camera=(), microphone=()",
  "content-security-policy": [
    "default-src 'self'",
    // Cloudflare counts visits without cookies; it adds its script to the pages itself.
    "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
    "style-src 'self' 'unsafe-inline'",
    // The last three serve the pictures of the roadside cameras.
    "img-src 'self' data: blob: https://tiles.openfreemap.org https://cro3-tmp.hac.hr https://kamere.binaistra.com https://www.hak.hr",
    "font-src 'self' https://tiles.openfreemap.org",
    "connect-src 'self' https://tiles.openfreemap.org https://cloudflareinsights.com",
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
  ].join("; "),
};

function withHeaders(res: Response, extra: Record<string, string> = {}): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...extra })) out.headers.set(k, v);
  return out;
}

/** Constant-time comparison of two strings. */
function same(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export function allowed(req: Request, env: Env): boolean {
  if (env.SITE_PUBLIC === "true") return true;
  if (!env.SITE_PASSWORD) return false;
  const h = req.headers.get("authorization") ?? "";
  if (!h.startsWith("Basic ")) return false;
  let decoded: string;
  try {
    decoded = atob(h.slice(6));
  } catch {
    return false;
  }
  const password = decoded.slice(decoded.indexOf(":") + 1);
  return same(password, env.SITE_PASSWORD);
}

function objectResponse(req: Request, key: string, obj: R2Object | R2ObjectBody, cacheControl: string, status = 200): Response {
  const headers = new Headers();
  headers.set("content-type", contentType(key));
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", cacheControl);
  if (!("body" in obj) || !obj.body) return new Response(null, { status: 304, headers });
  return new Response(req.method === "HEAD" ? null : obj.body, { status, headers });
}

async function serveData(req: Request, env: Env, key: string): Promise<Response> {
  if (!key || key.includes("..") || key.startsWith("/") || key.startsWith(SITE_PREFIX)) return new Response("Not found", { status: 404 });
  const obj = await env.PUBLIC.get(key, { onlyIf: req.headers });
  if (!obj) return new Response("Not found", { status: 404, headers: { "cache-control": "public, max-age=60" } });
  const res = objectResponse(req, key, obj, `public, max-age=${cacheSeconds(key)}`);
  res.headers.set("access-control-allow-origin", "*");
  return res;
}

/** "/" → index.html, "/statistika/" → statistika/index.html, "/statistika" → redirect, assets as they are. */
async function serveSite(req: Request, env: Env, url: URL): Promise<Response> {
  let path = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  if (path.includes("..")) return new Response("Not found", { status: 404 });
  const lastPart = path.split("/").pop() ?? "";
  if (path !== "" && !path.endsWith("/") && !lastPart.includes(".")) {
    if (await env.PUBLIC.head(`${SITE_PREFIX}${path}/index.html`)) return Response.redirect(`${url.origin}/${path}/${url.search}`, 308);
  }
  if (path === "" || path.endsWith("/")) path += "index.html";
  const key = `${SITE_PREFIX}${path}`;
  const immutable = path.startsWith("_next/static/");
  const obj = await env.PUBLIC.get(key, { onlyIf: req.headers });
  if (obj) return objectResponse(req, key, obj, immutable ? "public, max-age=31536000, immutable" : "public, max-age=0, must-revalidate");
  const notFound = await env.PUBLIC.get(`${SITE_PREFIX}404.html`);
  if (notFound && "body" in notFound) return new Response(req.method === "HEAD" ? null : notFound.body, { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
  return new Response("Not found", { status: 404 });
}

export async function handle(req: Request, env: Env): Promise<Response> {
  if (env.PUSH && env.SITE_PUBLIC === "true" && new URL(req.url).pathname.startsWith("/push/")) return withHeaders(await env.PUSH.fetch(req));
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
  const url = new URL(req.url);
  if (url.pathname === "/robots.txt" && env.SITE_PUBLIC !== "true") return new Response("User-agent: *\nDisallow: /\n", { headers: { "content-type": "text/plain" } });
  if (!allowed(req, env)) {
    return withHeaders(new Response("Puls prometa is not public yet.", { status: 401, headers: { "www-authenticate": 'Basic realm="Puls prometa", charset="UTF-8"', "content-type": "text/plain; charset=utf-8" } }));
  }
  const privateExtra: Record<string, string> = env.SITE_PUBLIC === "true" ? {} : { "x-robots-tag": "noindex, nofollow" };
  if (url.pathname.startsWith("/data/")) {
    const res = await serveData(req, env, decodeURIComponent(url.pathname.slice("/data/".length)));
    // A locked site must not be cached by shared caches.
    return withHeaders(res, env.SITE_PUBLIC === "true" ? {} : { ...privateExtra, "cache-control": res.headers.get("cache-control")?.replace("public", "private") ?? "private" });
  }
  const res = await serveSite(req, env, url);
  return withHeaders(res, env.SITE_PUBLIC === "true" ? {} : { ...privateExtra, "cache-control": "private, max-age=0, must-revalidate" });
}
