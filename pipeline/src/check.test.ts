import { describe, expect, it } from "vitest";
import { lateness } from "./check";
import { MemoryStore, putJson } from "./store";

const NOW = new Date("2026-12-22T10:30:00Z");

async function stores(snapshot: string | null, generatedAtUtc: string | null) {
  const raw = new MemoryStore();
  const pub = new MemoryStore();
  if (snapshot) await raw.put(snapshot, new Uint8Array([1]));
  if (generatedAtUtc) await putJson(pub, "now.json", { generatedAtUtc });
  return { raw, pub };
}

describe("lateness", () => {
  it("is quiet when data is fresh", async () => {
    const { raw, pub } = await stores("xml/traffic/2026-12-22/1025.xml", "2026-12-22T10:18:00Z");
    expect(await lateness(raw, pub, NOW)).toEqual([]);
  });

  it("finds yesterday's snapshot just after midnight", async () => {
    const { raw, pub } = await stores("xml/traffic/2026-12-21/2355.xml", "2026-12-21T23:18:00Z");
    expect(await lateness(raw, pub, new Date("2026-12-22T00:05:00Z"))).toEqual([]);
  });

  it("reports stopped collection and publishing", async () => {
    const { raw, pub } = await stores("xml/traffic/2026-12-22/0805.xml", "2026-12-22T07:18:00Z");
    const p = await lateness(raw, pub, NOW);
    expect(p).toHaveLength(2);
    expect(p[0]).toContain("2026-12-22T08:05:00.000Z");
    expect(await lateness(new MemoryStore(), new MemoryStore(), NOW)).toHaveLength(2);
  });
});
