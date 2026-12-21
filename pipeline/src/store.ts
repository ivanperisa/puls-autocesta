import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

export type Listed = { key: string; size: number };

/** The few object-store operations the pipeline needs. R2 (S3 API), local disk and memory implement it. */
export interface Store {
  list(prefix: string): Promise<Listed[]>;
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, body: Uint8Array, contentType?: string): Promise<void>;
}

export class MemoryStore implements Store {
  readonly objects = new Map<string, Uint8Array>();

  async list(prefix: string): Promise<Listed[]> {
    return [...this.objects]
      .filter(([k]) => k.startsWith(prefix))
      .map(([key, v]) => ({ key, size: v.byteLength }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }
  async get(key: string) {
    return this.objects.get(key) ?? null;
  }
  async put(key: string, body: Uint8Array) {
    this.objects.set(key, body);
  }
}

/** Mirrors the bucket layout in a local directory, for development runs. */
export class FsStore implements Store {
  constructor(private readonly root: string) {}

  async list(prefix: string): Promise<Listed[]> {
    const out: Listed[] = [];
    const walk = async (dir: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const p = join(dir, e.name);
        if (e.isDirectory()) await walk(p);
        else {
          const key = relative(this.root, p).split(sep).join("/");
          if (key.startsWith(prefix)) out.push({ key, size: (await stat(p)).size });
        }
      }
    };
    // Start from the deepest directory the prefix names.
    const dirPart = prefix.includes("/") ? prefix.slice(0, prefix.lastIndexOf("/")) : "";
    await walk(join(this.root, dirPart));
    return out.sort((a, b) => a.key.localeCompare(b.key));
  }
  async get(key: string) {
    try {
      return new Uint8Array(await readFile(join(this.root, key)));
    } catch {
      return null;
    }
  }
  async put(key: string, body: Uint8Array) {
    const p = join(this.root, key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
  }
}

const utf8 = new TextDecoder();

export async function getText(store: Store, key: string): Promise<string | null> {
  const b = await store.get(key);
  return b === null ? null : utf8.decode(b);
}

export async function getJsonGz<T>(store: Store, key: string): Promise<T | null> {
  const b = await store.get(key);
  return b === null ? null : (JSON.parse(utf8.decode(gunzipSync(b))) as T);
}

export async function putJsonGz(store: Store, key: string, value: unknown): Promise<void> {
  await store.put(key, gzipSync(JSON.stringify(value)), "application/gzip");
}

export async function getJson<T>(store: Store, key: string): Promise<T | null> {
  const t = await getText(store, key);
  return t === null ? null : (JSON.parse(t) as T);
}

export async function putJson(store: Store, key: string, value: unknown): Promise<void> {
  await store.put(key, new TextEncoder().encode(JSON.stringify(value, null, 1)), "application/json");
}

export async function putJsonlGz(store: Store, key: string, rows: readonly unknown[]): Promise<void> {
  await store.put(key, gzipSync(rows.map((r) => JSON.stringify(r)).join("\n") + "\n"), "application/gzip");
}

export async function getJsonlGz<T>(store: Store, key: string): Promise<T[] | null> {
  const b = await store.get(key);
  if (b === null) return null;
  return utf8
    .decode(gunzipSync(b))
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as T);
}
