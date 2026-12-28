/** Web Push without a library: RFC 8291 (encryption) and RFC 8292 (VAPID). */

export type Target = { endpoint: string; p256dh: string; auth: string };
export type Vapid = { publicKey: string; privateKey: string; subject: string };

export const toB64 = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...(b instanceof Uint8Array ? b : new Uint8Array(b))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
export const fromB64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const utf8 = (s: string) => new TextEncoder().encode(s);
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) out.set(p, at), (at += p.length);
  return out;
};

/** The key pair as stored: public point (65 bytes) and private number, both base64url. */
function jwk(publicKey: string, privateKey: string): JsonWebKey {
  const p = fromB64(publicKey);
  return { kty: "EC", crv: "P-256", x: toB64(p.slice(1, 33)), y: toB64(p.slice(33, 65)), d: privateKey, ext: true };
}

async function hkdf(salt: Uint8Array, secret: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

/** One aes128gcm record. The fixed keys are for the test vector of the RFC only. */
export async function encrypt(text: string, to: Target, fixed?: { salt: string; publicKey: string; privateKey: string }): Promise<Uint8Array> {
  const receiver = fromB64(to.p256dh);
  const ecdh = { name: "ECDH", namedCurve: "P-256" } as const;
  let own: CryptoKey;
  let ownPublic: Uint8Array;
  if (fixed) {
    own = await crypto.subtle.importKey("jwk", jwk(fixed.publicKey, fixed.privateKey), ecdh, false, ["deriveBits"]);
    ownPublic = fromB64(fixed.publicKey);
  } else {
    const pair = (await crypto.subtle.generateKey(ecdh, true, ["deriveBits"])) as CryptoKeyPair;
    own = pair.privateKey;
    ownPublic = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  }
  const theirs = await crypto.subtle.importKey("raw", receiver, ecdh, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirs } as unknown as SubtleCryptoDeriveKeyAlgorithm, own, 256));
  const secret = await hkdf(fromB64(to.auth), shared, join(utf8("WebPush: info\0"), receiver, ownPublic), 32);
  const salt = fixed ? fromB64(fixed.salt) : crypto.getRandomValues(new Uint8Array(16));
  const [key, nonce] = await Promise.all([hkdf(salt, secret, utf8("Content-Encoding: aes128gcm\0"), 16), hkdf(salt, secret, utf8("Content-Encoding: nonce\0"), 12)]);
  const aes = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, join(utf8(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ownPublic.length]), ownPublic, sealed);
}

export async function vapidHeader(endpoint: string, v: Vapid, now = Date.now()): Promise<string> {
  const part = (o: object) => toB64(utf8(JSON.stringify(o)));
  const body = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: v.subject })}`;
  const key = await crypto.subtle.importKey("jwk", jwk(v.publicKey, v.privateKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return `vapid t=${body}.${toB64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(body)))}, k=${v.publicKey}`;
}

/** Sends one message; false when the subscription no longer exists. */
export async function send(to: Target, message: object, v: Vapid, fetcher: typeof fetch = fetch): Promise<boolean> {
  const res = await fetcher(to.endpoint, {
    method: "POST",
    headers: { authorization: await vapidHeader(to.endpoint, v), "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: "3600", urgency: "high" },
    body: await encrypt(JSON.stringify(message), to),
    redirect: "manual",
  });
  if (res.status === 404 || res.status === 410) return false;
  if (!res.ok) throw new Error(`push ${res.status}`);
  return true;
}
