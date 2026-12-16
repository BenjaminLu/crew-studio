// The staffing facts' probes when a page waits for them: one vendor that fails, or is slower than the page can wait, leaves
// its own row unread and the others' rows stand.
import type { StaffingFacts } from "../firstmate-staffing";
export type Probed<T> = { value: T } | { unread: string };
/** within: at most this many ms. Without it the probe is awaited in full and its error is the caller's, as a run needs. */
export async function probeWithin<T>(probe: () => Promise<T>, within?: number): Promise<Probed<T>> {
  if (!within) return { value: await probe() };
  let t: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([Promise.resolve().then(probe).then((value) => ({ value }), () => ({ unread: "its check failed" })),
    new Promise<Probed<T>>((r) => { t = setTimeout(() => r({ unread: "it did not answer in time" }), within); })]); }
  finally { clearTimeout(t); }
}
/** the row of a vendor that could not be read this time; the runtime puts what it last read of it in its place */
export const unreadRow = (provider: string, reason: string): StaffingFacts => ({ provider, support: "supported", auth: "unverified", quota: "unknown", expires: Date.now() + 30_000, models: [], inventory: "unavailable", login: "unknown", reason: `${provider}: ${reason}`, unread: true });
