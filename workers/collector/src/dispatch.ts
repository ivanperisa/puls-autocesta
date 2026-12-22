/** GitHub's own schedule often skips runs, so the collector also starts the hourly processing. */
export const DISPATCH_MINUTE = 20;
export const HOURLY_WORKFLOW_URL = "https://api.github.com/repos/ivanperisa/puls-autocesta/actions/workflows/hourly.yml/dispatches";

export type DispatchEnv = { GITHUB_DISPATCH_TOKEN?: string };

/** Starts hourly.yml once an hour (at :20 UTC) when a token is configured. Returns what happened. */
export async function maybeDispatchHourly(env: DispatchEnv, at: Date, fetchFn: typeof fetch = fetch): Promise<string> {
  if (at.getUTCMinutes() !== DISPATCH_MINUTE) return "not this minute";
  if (!env.GITHUB_DISPATCH_TOKEN) return "no token";
  const res = await fetchFn(HOURLY_WORKFLOW_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
      accept: "application/vnd.github+json",
      "user-agent": "puls-collector",
      "x-github-api-version": "2022-11-28",
    },
    body: JSON.stringify({ ref: "main" }),
  });
  return res.status === 204 ? "dispatched" : `failed ${res.status}`;
}
