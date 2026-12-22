export interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  PUBLIC: R2Bucket;
  SITE_PUBLIC: string;
  SITE_PASSWORD?: string;
}

/** How long browsers and the edge may reuse each kind of public file. */
export function cacheSeconds(key: string): number {
  if (key === "status.json" || key === "now.json" || key.startsWith("live/")) return 60;
  if (key.startsWith("network/day/")) return 300;
  if (key === "network/segments.geojson") return 3600;
  return 600;
}

export function contentType(key: string): string {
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
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://tiles.openfreemap.org",
    "font-src 'self' https://tiles.openfreemap.org",
    "connect-src 'self' https://tiles.openfreemap.org",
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

async function serveData(req: Request, env: Env, key: string): Promise<Response> {
  if (!key || key.includes("..") || key.startsWith("/")) return new Response("Not found", { status: 404 });
  const obj = await env.PUBLIC.get(key, { onlyIf: req.headers });
  if (!obj) return new Response("Not found", { status: 404, headers: { "cache-control": "public, max-age=60" } });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("content-type", contentType(key));
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", `public, max-age=${cacheSeconds(key)}`);
  headers.set("access-control-allow-origin", "*");
  if (!("body" in obj) || !obj.body) return new Response(null, { status: 304, headers });
  return new Response(req.method === "HEAD" ? null : obj.body, { headers });
}

export async function handle(req: Request, env: Env): Promise<Response> {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
  const url = new URL(req.url);
  if (url.pathname === "/robots.txt" && env.SITE_PUBLIC !== "true") return new Response("User-agent: *\nDisallow: /\n", { headers: { "content-type": "text/plain" } });
  if (!allowed(req, env)) {
    return withHeaders(new Response("Puls autocesta is not public yet.", { status: 401, headers: { "www-authenticate": 'Basic realm="Puls autocesta", charset="UTF-8"', "content-type": "text/plain; charset=utf-8" } }));
  }
  const privateExtra: Record<string, string> = env.SITE_PUBLIC === "true" ? {} : { "x-robots-tag": "noindex, nofollow" };
  if (url.pathname.startsWith("/data/")) {
    const res = await serveData(req, env, decodeURIComponent(url.pathname.slice("/data/".length)));
    // A locked site must not be cached by shared caches.
    return withHeaders(res, env.SITE_PUBLIC === "true" ? {} : { ...privateExtra, "cache-control": res.headers.get("cache-control")?.replace("public", "private") ?? "private" });
  }
  const res = await env.ASSETS.fetch(req);
  const immutable = url.pathname.startsWith("/_next/static/");
  return withHeaders(res, { ...privateExtra, ...(immutable ? { "cache-control": "public, max-age=31536000, immutable" } : {}) });
}
