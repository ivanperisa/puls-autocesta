import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parseMeasurementSites, parsePredefinedLocations, type MeasurementSite, type PredefinedLocation } from "@puls/shared";
import { OVERPASS_QUERY, type OsmWay } from "./geometry";
import { runHourly } from "./hourly";
import { lateness } from "./check";
import { buildNetwork, type Network } from "./network";
import type { SensorOverrides } from "./segments";
import { R2Store } from "./s3";
import { FsStore, getJsonGz, putJsonGz, type Store } from "./store";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    now: { type: "string" },
    hours: { type: "string" },
    local: { type: "string" },
    xml: { type: "string" },
    osm: { type: "string" },
    out: { type: "string" },
  },
});

const usage = `Usage:
  tsx src/cli.ts hourly [--now ISO] [--hours N] [--local DIR]
  tsx src/cli.ts network [--xml DIR] [--local DIR] [--osm FILE] [--out DIR]
  tsx src/cli.ts osm [--local DIR]
  tsx src/cli.ts check [--now ISO] [--local DIR]

hourly:
  --now     pretend the current time is this (default: now)
  --hours   complete hours before --now to recompute (default 3, max 47)
  --local   use DIR/raw and DIR/public instead of R2

R2 needs R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
(and optionally RAW_BUCKET, PUBLIC_BUCKET; defaults puls-raw, puls-public).

network (map segments):
  --xml     read predefinedLocationData.xml and measurementSiteTableData.xml from DIR
            (default: the reference tables in R2, or in DIR/raw with --local)
  --osm     Overpass JSON with the motorways (default: reference/osm-motorways.json.gz
            in R2, or in DIR/raw with --local)
  --out     output directory (default data/network)

osm: download the motorways from Overpass into reference/osm-motorways.json.gz

check: exit 1 when counter data or the published statistics are more than 2 hours old`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

type OsmData = { osm3s?: { timestamp_osm_base?: string }; elements: OsmWay[] };
const OSM_KEY = "reference/osm-motorways.json.gz";

function rawStore(): Store {
  return values.local ? new FsStore(`${values.local}/raw`) : R2Store.fromEnv(process.env.RAW_BUCKET ?? "puls-raw");
}

/** Download the motorways from Overpass into the raw bucket. Runs in GitHub Actions: Overpass refuses this repo's cloud sandbox. */
async function osmDownload() {
  const servers = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
  let res: Response | null = null;
  for (let attempt = 0; attempt < 6 && !res; attempt++) {
    const url = servers[attempt % servers.length]!;
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "puls-autocesta (github.com/ivanperisa/puls-autocesta)" },
        body: new URLSearchParams({ data: OVERPASS_QUERY }),
        signal: AbortSignal.timeout(200_000),
      });
      if (r.ok) res = r;
      else console.log(`${url}: ${r.status}`);
    } catch (err) {
      console.log(`${url}: ${(err as Error).message}`);
    }
    if (!res) await new Promise((ok) => setTimeout(ok, 15_000));
  }
  if (!res) throw new Error("all Overpass servers failed");
  const data = (await res.json()) as OsmData;
  const ways = data.elements.filter((e) => e.type === "way").length;
  if (ways < 100) throw new Error(`Overpass returned only ${ways} ways; keeping the previous file`);
  await putJsonGz(rawStore(), OSM_KEY, data);
  console.log(`osm: ${ways} ways, OSM data as of ${data.osm3s?.timestamp_osm_base ?? "?"} → ${OSM_KEY}`);
}

async function network() {
  let locations: PredefinedLocation[];
  let sites: MeasurementSite[];
  if (values.xml) {
    locations = parsePredefinedLocations(readFileSync(resolve(values.xml, "predefinedLocationData.xml"), "utf8"));
    sites = parseMeasurementSites(readFileSync(resolve(values.xml, "measurementSiteTableData.xml"), "utf8"));
  } else {
    const raw = rawStore();
    locations = (await getJsonGz<{ items: PredefinedLocation[] }>(raw, "reference/locations.json.gz"))?.items ?? [];
    sites = (await getJsonGz<{ items: MeasurementSite[] }>(raw, "reference/sites.json.gz"))?.items ?? [];
    if (!locations.length || !sites.length) throw new Error("reference tables missing: run hourly first or pass --xml");
  }

  let osm: OsmWay[];
  if (values.osm) {
    osm = (JSON.parse(readFileSync(resolve(values.osm), "utf8")) as OsmData).elements;
  } else {
    const data = await getJsonGz<OsmData>(rawStore(), OSM_KEY);
    if (!data) throw new Error(`${OSM_KEY} missing: run the osm command (or the osm workflow) first, or pass --osm`);
    osm = data.elements;
  }
  osm = osm.filter((e) => e.type === "way");

  const outDir = resolve(values.out ?? resolve(ROOT, "data/network"));
  const overridesPath = resolve(outDir, "sensor-overrides.json");
  const overrides: SensorOverrides = existsSync(overridesPath) ? JSON.parse(readFileSync(overridesPath, "utf8")) : {};

  const { network: net, report } = buildNetwork({ locations, sites, osm, overrides });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, "segments.geojson"), JSON.stringify(net));
  writeFileSync(resolve(outDir, "report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(
    `segments ${report.segments} (composite ${report.composite}), osm ${report.osm}, routed ${report.routed.length}, straight ${report.straight.length}, weak anchors ${report.weakAnchors.length}, ` +
      `suspicious ${report.suspicious.length}, counters ${report.countersMatched} matched / ${report.countersUnmatched} unmatched, ` +
      `wrong side ${report.wrongSide.length} → ${outDir}`,
  );
}

function loadNetwork(): Network | undefined {
  const path = resolve(ROOT, "data/network/segments.geojson");
  if (!existsSync(path)) {
    console.log(`no ${path}: skipping segments`);
    return undefined;
  }
  return JSON.parse(readFileSync(path, "utf8")) as Network;
}

async function main() {
  const [command] = positionals;
  if (command === "network") return network();
  if (command === "osm") return osmDownload();
  if (command !== "hourly" && command !== "check") {
    console.error(usage);
    process.exit(2);
  }
  let raw: Store;
  let pub: Store;
  if (values.local) {
    raw = new FsStore(`${values.local}/raw`);
    pub = new FsStore(`${values.local}/public`);
  } else {
    raw = R2Store.fromEnv(process.env.RAW_BUCKET ?? "puls-raw");
    pub = R2Store.fromEnv(process.env.PUBLIC_BUCKET ?? "puls-public");
  }
  const now = values.now ? new Date(values.now) : new Date();
  if (Number.isNaN(now.getTime())) throw new Error(`Invalid --now: ${values.now}`);
  if (command === "check") {
    const problems = await lateness(raw, pub, now);
    for (const p of problems) console.error(`LATE ${p}`);
    if (problems.length) process.exit(1);
    console.log("on time");
    return;
  }
  const status = await runHourly({
    raw,
    pub,
    now,
    hours: values.hours ? Number(values.hours) : undefined,
    network: loadNetwork(),
    log: (m) => console.log(m),
  });
  const failed = Object.entries(status.sources).filter(([, s]) => s.lastError);
  for (const [id, s] of failed) console.error(`${id}: ${s.lastError}`);
  // Fail the workflow only when the core feed fails, so one flaky source does not hide the rest.
  if (status.sources.traffic?.lastError) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
