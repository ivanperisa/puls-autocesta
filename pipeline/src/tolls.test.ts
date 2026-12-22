import { describe, expect, it } from "vitest";
import type { TollFile, TollHistoryFile } from "@puls/shared";
import type { Network } from "./network";
import { getJson, MemoryStore } from "./store";
import { distances, parseTolls, updateTolls } from "./tolls";

const row = (entry: string, exit: string, base: number) => ({
  highway: "A1",
  entry,
  exit,
  prices: { EUR: { category_IA: base / 2, category_I: base, category_II: base * 2, category_III: base * 3, category_IV: base * 4 } },
});
const list = (first: number, n = 1200) => ({ results: [row("Zagreb", "Karlovac", first), ...Array.from({ length: n - 1 }, (_, i) => row(`S${i}`, "Kraj", 1))] });
const seg = (fromJunction: string, toJunction: string, lengthKm: number) => ({ properties: { fromJunction, toJunction, lengthKm, composite: false } });
const network = { features: [seg("LUČKO", "JASTREBARSKO", 20), seg("JASTREBARSKO", "KARLOVAC", 18.04), seg("ĐAKOVO", "OSIJEK", 30)] } as unknown as Network;

describe("tolls", () => {
  it("cleans station names and skips broken rows", () => {
    const rows = parseTolls({ results: [row("Čakovec", "Brez. Hum", 2), row(" Umag  ", "Sl. Brod  zapad", 3), { entry: "X", exit: "Y", prices: { EUR: { category_I: 1 } } }] });
    expect(rows.map((r) => [r.from, r.to])).toEqual([
      ["Čakovec", "Breznički Hum"],
      ["Umag", "Sl. Brod zapad"],
    ]);
    expect(rows[0]!.prices).toEqual([1, 2, 4, 6, 8]);
    expect(() => parseTolls({ error: "x" })).toThrow();
  });

  it("measures distance along the map, or says it does not know", () => {
    const km = distances(network);
    expect(km("Zagreb", "Karlovac")).toBe(38);
    expect(km("Osijek", "Đakovo")).toBe(30);
    expect(km("Zagreb", "Osijek")).toBeNull();
    expect(km("Zagreb", "Umag")).toBeNull();
  });

  it("checks daily, records changes and keeps the last good list", async () => {
    const pub = new MemoryStore();
    const run = (iso: string, data: unknown) => updateTolls({ pub, now: new Date(iso), network, fetchJson: async () => data });
    await run("2026-12-22T06:00:00.000Z", list(5));
    expect((await getJson<TollHistoryFile>(pub, "tolls-history.json"))!.changes).toEqual([]);
    expect(await run("2026-12-22T10:00:00Z", list(9))).toBe("checked recently");

    await run("2026-12-23T06:00:00.000Z", list(5));
    let f = (await getJson<TollFile>(pub, "tolls.json"))!;
    expect(f.changedAtUtc).toBe("2026-12-22T06:00:00.000Z");
    expect(f.checkedAtUtc).toBe("2026-12-23T06:00:00.000Z");

    await run("2026-12-24T06:00:00.000Z", list(6));
    const h = (await getJson<TollHistoryFile>(pub, "tolls-history.json"))!;
    expect(h.changes).toHaveLength(1);
    expect(h.changes[0]!.rows).toEqual([{ from: "Zagreb", to: "Karlovac", before: [2.5, 5, 10, 15, 20], after: [3, 6, 12, 18, 24] }]);

    await expect(run("2026-12-25T06:00:00.000Z", list(6, 1001 - 100))).rejects.toThrow("keeping");
    f = (await getJson<TollFile>(pub, "tolls.json"))!;
    expect(f.checkedAtUtc).toBe("2026-12-24T06:00:00.000Z");
    expect(f.rows).toHaveLength(1200);
  });
});
