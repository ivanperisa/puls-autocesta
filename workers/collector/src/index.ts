import { collectAll, type CollectEnv } from "./collect";

type Env = CollectEnv & { RAW: R2Bucket; PUBLIC: R2Bucket };

export default {
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    // Use the scheduled time, not "now", so keys line up on the 5-minute grid.
    const results = await collectAll(env, new Date(controller.scheduledTime));
    for (const r of results) {
      if (r.ok) console.log(`ok ${r.source} ${r.bytes}B ${r.key}`);
      else if (r.skipped) console.log(`skip ${r.source}: ${r.reason}`);
      else console.error(`fail ${r.source}: ${r.reason}`);
    }
  },
} satisfies ExportedHandler<Env>;
