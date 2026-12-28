import type { CameraViews } from "./cameras";
import { STREET_AREAS, streetsKey, streetsQuery } from "./streets";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parseMeasurementSites, parsePredefinedLocations, type MeasurementSite, type OldRoadsFile, type PredefinedLocation, type FerryFile, type StateNetworkFile } from "@puls/shared";
import { OLD_ROADS_QUERY, OVERPASS_QUERY, STATE_ROADS_QUERY, type OsmWay } from "./geometry";
import { runHourly } from "./hourly";
import { lateness } from "./check";
import { transit } from "./transit";
import { updateTolls } from "./tolls";
import { buildNetwork, type Network } from "./network";
import { CONCESSION_ROADS, buildConcessions, type BareSensor, type OsmNode } from "./concessions";
import { buildOldRoads } from "./oldroads";
import { buildStateNetwork, type OsmPlace } from "./stateroads";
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
    old: { type: "string" },
    state: { type: "string" },
    out: { type: "string" },
    dir: { type: "string" },
  },
});

const usage = `Usage:
  tsx src/cli.ts hourly [--now ISO] [--hours N] [--local DIR]
  tsx src/cli.ts network [--xml DIR] [--local DIR] [--osm FILE] [--out DIR]
  tsx src/cli.ts osm [--local DIR]
  tsx src/cli.ts check [--now ISO] [--local DIR]
  tsx src/cli.ts site [--dir DIR] [--local DIR]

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
  --old     Overpass JSON with the state roads (default: reference/osm-old-roads.json.gz)
  --state   Overpass JSON with all state roads and places (default: reference/osm-state-roads.json.gz)
  --out     output directory (default data/network)

osm: download the motorways, the state roads next to them and all state roads from Overpass into reference/osm-*.json.gz

streets: download the streets and rails that public transport lines are drawn along into reference/osm-streets-*.json.gz

check: exit 1 when counter data or the published statistics are more than 2 hours old

site: upload the web app's static export (default apps/web/out) to site/ in the public bucket`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

type OsmData = { osm3s?: { timestamp_osm_base?: string }; elements: (OsmWay | OsmNode)[] };
const OSM_KEY = "reference/osm-motorways.json.gz";
const OLD_ROADS_KEY = "reference/osm-old-roads.json.gz";
const STATE_ROADS_KEY = "reference/osm-state-roads.json.gz";

function rawStore(): Store {
  return values.local ? new FsStore(`${values.local}/raw`) : R2Store.fromEnv(process.env.RAW_BUCKET ?? "puls-raw");
}

/** Download the motorways from Overpass into the raw bucket. Runs in GitHub Actions: Overpass refuses this repo's cloud sandbox. */
async function osmDownload(query: string, key: string) {
  const servers = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
  let res: Response | null = null;
  for (let attempt = 0; attempt < 6 && !res; attempt++) {
    const url = servers[attempt % servers.length]!;
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "puls-autocesta (github.com/ivanperisa/puls-autocesta)" },
        body: new URLSearchParams({ data: query }),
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
  await putJsonGz(rawStore(), key, data);
  console.log(`osm: ${ways} ways, OSM data as of ${data.osm3s?.timestamp_osm_base ?? "?"} → ${key}`);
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

  let osm: (OsmWay | OsmNode)[];
  if (values.osm) {
    osm = (JSON.parse(readFileSync(resolve(values.osm), "utf8")) as OsmData).elements;
  } else {
    const data = await getJsonGz<OsmData>(rawStore(), OSM_KEY);
    if (!data) throw new Error(`${OSM_KEY} missing: run the osm command (or the osm workflow) first, or pass --osm`);
    osm = data.elements;
  }
  const old = values.old ? (JSON.parse(readFileSync(resolve(values.old), "utf8")) as OsmData) : await getJsonGz<OsmData>(rawStore(), OLD_ROADS_KEY);
  if (!old) throw new Error(`${OLD_ROADS_KEY} missing: run the osm command (or the osm workflow) first, or pass --old`);

  const outDir = resolve(values.out ?? resolve(ROOT, "data/network"));
  const overridesPath = resolve(outDir, "sensor-overrides.json");
  const overrides: SensorOverrides = existsSync(overridesPath) ? JSON.parse(readFileSync(overridesPath, "utf8")) : {};

  // Positions of the A2 sensors and of the state road counters, copied from the feeds.
  const known = <T>(file: string) => JSON.parse(readFileSync(resolve(outDir, file), "utf8")) as T;
  const extra = buildConcessions(osm, known<BareSensor[]>("a2-sensors.json"));
  const { network: net, report } = buildNetwork({
    locations: [...locations.filter((l) => !CONCESSION_ROADS.includes(l.road ?? "")), ...extra.locations],
    sites: [...sites, ...extra.sites],
    osm: osm.filter((e): e is OsmWay => e.type === "way"),
    overrides,
    lines: extra.lines,
  });
  const state = values.state ? (JSON.parse(readFileSync(resolve(values.state), "utf8")) as OsmData) : await getJsonGz<OsmData>(rawStore(), STATE_ROADS_KEY);
  if (!state) throw new Error(`${STATE_ROADS_KEY} missing: run the osm command (or the osm workflow) first, or pass --state`);
  mkdirSync(outDir, { recursive: true });
  const lanes = known<[string, number, number][]>("state-lanes.json").map(([id, lon, lat]) => ({ id, position: { lat, lon } }));
  const stateNet = buildStateNetwork(state.elements.filter((e): e is OsmWay => e.type === "way"), state.elements.filter((e) => e.type === "node") as OsmPlace[], lanes);
  writeFileSync(resolve(outDir, "state-network.json"), JSON.stringify(stateNet));
  console.log(`state roads: ${Object.keys(stateNet.roads).length} roads, ${Object.keys(stateNet.sites).length} counters`);
  writeFileSync(resolve(outDir, "a2-sites.json"), JSON.stringify(extra.sites) + "\n");
  const counters = known<[string, number, number][]>("state-counters.json").map(([id, lon, lat]) => ({ id, position: { lat, lon } }));
  const oldRoads = buildOldRoads(old.elements.filter((e): e is OsmWay => e.type === "way"), counters);
  writeFileSync(resolve(outDir, "old-roads.json"), JSON.stringify(oldRoads));
  console.log(`old roads: ${oldRoads.edges.length} edges, ${oldRoads.edges.flatMap((e) => e.sites).length} counters`);
  writeFileSync(resolve(outDir, "segments.geojson"), JSON.stringify(net));
  writeFileSync(resolve(outDir, "report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(
    `segments ${report.segments} (composite ${report.composite}), osm ${report.osm}, routed ${report.routed.length}, straight ${report.straight.length}, weak anchors ${report.weakAnchors.length}, ` +
      `suspicious ${report.suspicious.length}, counters ${report.countersMatched} matched / ${report.countersUnmatched} unmatched, ` +
      `wrong side ${report.wrongSide.length} → ${outDir}`,
  );
}

function loadRepoFile<T>(name: string): T | undefined {
  const path = resolve(ROOT, "data/network", name);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : undefined;
}

function loadNetwork(): Network | undefined {
  const path = resolve(ROOT, "data/network/segments.geojson");
  if (!existsSync(path)) {
    console.log(`no ${path}: skipping segments`);
    return undefined;
  }
  return JSON.parse(readFileSync(path, "utf8")) as Network;
}

/** Upload the static site (about 50 small files; old hashed chunks stay, which is harmless). */
async function uploadSite() {
  const dir = resolve(values.dir ?? `${ROOT}/apps/web/out`);
  if (!existsSync(`${dir}/index.html`)) throw new Error(`${dir}/index.html missing: build the web app first`);
  const pub: Store = values.local ? new FsStore(`${values.local}/public`) : R2Store.fromEnv(process.env.PUBLIC_BUCKET ?? "puls-public");
  const files = listFiles(dir);
  let uploaded = 0;
  for (const rel of files) {
    const body = readFileSync(`${dir}/${rel}`);
    await pub.put(`site/${rel}`, new Uint8Array(body), siteType(rel));
    uploaded++;
  }
  console.log(`site: ${uploaded} files uploaded from ${dir}`);
}

function listFiles(dir: string, base = ""): string[] {
  return readdirSync(join(dir, base), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(dir, join(base, e.name)) : [join(base, e.name).split(sep).join("/")],
  );
}

function siteType(path: string): string {
  const ext = path.slice(path.lastIndexOf(".") + 1);
  return (
    { html: "text/html; charset=utf-8", js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png", ico: "image/x-icon", txt: "text/plain", woff2: "font/woff2" }[ext] ??
    "application/octet-stream"
  );
}

async function main() {
  const [command] = positionals;
  if (command === "network") return network();
  if (command === "osm") {
    await osmDownload(OVERPASS_QUERY, OSM_KEY);
    await osmDownload(OLD_ROADS_QUERY, OLD_ROADS_KEY);
    return osmDownload(STATE_ROADS_QUERY, STATE_ROADS_KEY);
  }
  if (command === "streets") {
    for (const id of Object.keys(STREET_AREAS)) await osmDownload(streetsQuery(id), streetsKey(id));
    return;
  }
  if (command === "site") return uploadSite();
  if (command !== "hourly" && command !== "check" && command !== "transit") {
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
  if (command === "transit") {
    for (const line of await transit(raw, pub, loadRepoFile<FerryFile>("ferries.json")!, now)) console.log(line);
    return;
  }
  const net = loadNetwork();
  const status = await runHourly({
    raw,
    pub,
    now,
    hours: values.hours ? Number(values.hours) : undefined,
    network: net,
    cameraViews: loadRepoFile<CameraViews>("camera-views.json"),
    extraSites: loadRepoFile<MeasurementSite[]>("a2-sites.json"),
    oldRoads: loadRepoFile<OldRoadsFile>("old-roads.json"),
    stateNetwork: loadRepoFile<StateNetworkFile>("state-network.json"),
    ferries: loadRepoFile<FerryFile>("ferries.json"),
    log: (m) => console.log(m),
  });
  // Prices change a few times a year; a failed check must not fail the traffic run.
  try {
    console.log(`tolls: ${await updateTolls({ pub, now, network: net ?? null })}`);
  } catch (err) {
    console.error(`tolls: ${err instanceof Error ? err.message : err}`);
  }
  const failed = Object.entries(status.sources).filter(([, s]) => s.lastError);
  for (const [id, s] of failed) console.error(`${id}: ${s.lastError}`);
  // Fail the workflow only when the core feed fails, so one flaky source does not hide the rest.
  if (status.sources.traffic?.lastError) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
