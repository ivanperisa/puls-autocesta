import { parseArgs } from "node:util";
import { runHourly } from "./hourly";
import { R2Store } from "./s3";
import { FsStore, type Store } from "./store";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    now: { type: "string" },
    hours: { type: "string" },
    local: { type: "string" },
  },
});

const usage = `Usage: tsx src/cli.ts hourly [--now ISO] [--hours N] [--local DIR]

  --now     pretend the current time is this (default: now)
  --hours   complete hours before --now to recompute (default 3, max 47)
  --local   use DIR/raw and DIR/public instead of R2

R2 needs R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
(and optionally RAW_BUCKET, PUBLIC_BUCKET; defaults puls-raw, puls-public).`;

async function main() {
  const [command] = positionals;
  if (command !== "hourly") {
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
  const status = await runHourly({
    raw,
    pub,
    now,
    hours: values.hours ? Number(values.hours) : undefined,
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
