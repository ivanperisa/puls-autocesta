import { collectAll, type CollectEnv } from "./collect";
import { maybeDispatchHourly, type DispatchEnv } from "./dispatch";

type Env = CollectEnv & DispatchEnv & { RAW: R2Bucket; PUBLIC: R2Bucket };

export default {
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    // Use the scheduled time, not "now", so keys line up on the 5-minute grid.
    const at = new Date(controller.scheduledTime);
    const results = await collectAll(env, at);
    for (const r of results) {
      if (r.ok) console.log(`ok ${r.source} ${r.bytes}B ${r.key}`);
      else if (r.skipped) console.log(`skip ${r.source}: ${r.reason}`);
      else console.error(`fail ${r.source}: ${r.reason}`);
    }
    try {
      const d = await maybeDispatchHourly(env, at);
      if (d !== "not this minute") console.log(`hourly dispatch: ${d}`);
    } catch (err) {
      console.error(`hourly dispatch: ${err}`);
    }
  },
} satisfies ExportedHandler<Env>;
