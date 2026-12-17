// A Mission's pull requests, picked up from what its lead agent does (docs/units/missions.md "PRs Studio links by itself",
// docs/units/web-terminal.md "The Mission's lead agent"): no plan form, no command the agent has to remember.
//   1. The hook, the fast path. A lead starts with a PostToolUse hook on its Bash tool (src/terminals.ts writes it); the
//      hook posts the call's JSON to POST /api/terminals/<id>/hook with that terminal's own token. From a call whose command
//      runs `gh pr create`, only github.com pull request addresses are taken from its output (hookPrs).
//   2. The branch backstop. The agent may push and open the PR some other way: once a minute at most, while a Mission has a
//      running lead (or one that ended within the last hour), each of its folders that is a git checkout gives its local
//      branch names, and the open or merged PRs of that checkout's GitHub repository whose head is one of them are found.
//   3. A Task the lead started (crew-studio run start, filed under the Mission by CREW_STUDIO_MISSION): its own PR.
// Every candidate is read again from GitHub (src/pr-watch.ts readGitHub, the captain's token) and linked only when it exists,
// was created after the lead (or the Task) started, and its author is the captain's GitHub login. The hook's payload is
// untrusted: nothing of it but an owner, a repository name and a number (each checked) is kept, and the reference linked is
// the one GitHub answers. A PR the agent only read or mentioned never qualifies (no `gh pr create`, or not the captain's
// new PR). A PR the captain unlinked is never linked again (missions.ts prUnlinked). Each link records how it was found
// (missions.ts prSource: {via, at, terminal, branch, run?}) and is announced as a "mission-pr-linked" event.
import { git } from "./git";
import { readGitHub } from "./pr-watch";
import { repoOk } from "./pr-watch-rules";
import { MissionStore, wasUnlinked, type PrSource } from "./missions";
import { githubRepoOf, type MissionFolder } from "./terminal-missions";

/** A PR may show a creation time a little before the lead's start (GitHub's clock, its whole seconds): this much is allowed. */
export const SKEW_MS = 60_000;
/** A lead that ended within this long still has its Mission scanned (the agent's last push may come after its end). */
export const RECENT_MS = 60 * 60_000;
/** The backstop's cadence: at most once a minute. */
export const POLL_MS = 60_000;
const MAX_URLS = 5, MAX_TEXT = 256 * 1024, MAX_REPOS = 10, MAX_BRANCHES = 500;

/** A lead terminal as the backstop reads it (src/terminals.ts TermView). */
export type LeadRef = { id: string; mission: string | null; startedAt: string; endedAt: string | null; running: boolean };
/** A workflow Task as the backstop reads it: when it started, its PR's address (ctx.pr.url), and the Task a proposal
 *  dispatched (ctx.childRun) */
export type RunRef = { id: string; createdAt: string | null; pr: string | null; child: string | null };
/** A pull request as GitHub answers it, reduced to what the checks need. */
export type Pull = { repo: string; number: number; author: string; createdAt: number; open: boolean; merged: boolean; head: string };
export type GitHubPort = { me(): Promise<string>; pull(repo: string, n: number): Promise<Pull | null>; pulls(repo: string): Promise<Pull[]> };
/** The "mission-pr-linked" event: the Mission, the PR, and its source as GET /api/missions/<id> shows it. */
export type AutolinkEvent = { mission: string; pr: string; source: { via: PrSource["via"]; at: string; terminal: string | null; branch: string | null } };

// ---------- the hook's payload ----------
/** A Bash command that runs `gh pr create` (gh by its name or a path, anywhere in a command line). */
export function runsGhPrCreate(command: unknown): boolean {
  if (typeof command !== "string" || command.length > 65536) return false;
  return /(?:^|[\s;&|(){}`'"!]|\/)gh\s+pr\s+create(?=$|[\s;&|)}`'"])/.test(command);
}
const PR_URL = /https:\/\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})\/pull\/([1-9]\d{0,8})(?![\d])/g;
/** The github.com pull request addresses in a text: owner, repository and number, each checked; at most five, once each. */
export function prUrls(text: string): { repo: string; number: number }[] {
  const out: { repo: string; number: number }[] = [];
  for (const m of String(text).slice(0, MAX_TEXT).matchAll(PR_URL)) {
    const repo = `${m[1]}/${m[2]}`, number = Number(m[3]);
    if (!repoOk(repo) || /^\.+$/.test(m[2]) || out.some((x) => x.repo.toLowerCase() === repo.toLowerCase() && x.number === number)) continue;
    out.push({ repo, number }); if (out.length >= MAX_URLS) break;
  }
  return out;
}
/** What a PostToolUse payload offers: the PRs named in the output of a Bash call whose command runs `gh pr create`. Anything
 *  else (another tool, another command, a PR address the agent only read) offers none. */
export function hookPrs(payload: unknown): { repo: string; number: number }[] {
  const p: any = payload; if (!p || typeof p !== "object" || Array.isArray(p)) return [];
  if (p.hook_event_name !== undefined && p.hook_event_name !== "PostToolUse") return [];
  if (p.tool_name !== "Bash" || !runsGhPrCreate(p.tool_input?.command)) return [];
  const r = p.tool_response, text = typeof r === "string" ? r : r && typeof r === "object" ? [r.stdout, r.stderr, r.output].filter((x) => typeof x === "string").join("\n") : "";
  return prUrls(text);
}

// ---------- GitHub ----------
/** GitHub as the checks read it: the captain's login (GET /user, kept ten minutes) and pull requests, with the captain's token. */
export function githubPort(token: string, signal?: AbortSignal): GitHubPort {
  const get = (path: string) => readGitHub(token, path, signal);
  const pull = (p: any): Pull | null => {
    const repo = String(p?.base?.repo?.full_name ?? ""), number = Number(p?.number), at = Date.parse(String(p?.created_at ?? ""));
    if (!repoOk(repo) || !Number.isInteger(number) || number < 1 || !Number.isFinite(at)) return null;
    return { repo, number, author: String(p?.user?.login ?? ""), createdAt: at, open: p?.state === "open", merged: !!p?.merged_at, head: String(p?.head?.ref ?? "") };
  };
  return {
    async me() { const hit = ME.get(token); if (hit && Date.now() - hit.at < 600_000) return hit.login;
      const login = String((await get("/user"))?.login ?? ""); if (login) ME.set(token, { at: Date.now(), login }); return login; },
    async pull(repo, n) { if (!repoOk(repo)) return null; try { return pull(await get(`/repos/${repo}/pulls/${n}`)); } catch (e: any) { if (e?.status === 404) return null; throw e; } },
    async pulls(repo) { if (!repoOk(repo)) return []; const l = await get(`/repos/${repo}/pulls?state=all&sort=created&direction=desc&per_page=50`); return (Array.isArray(l) ? l : []).map(pull).filter((x): x is Pull => !!x); },
  };
}
const ME = new Map<string, { at: number; login: string }>();

// ---------- the links ----------
export type AutolinkDeps = {
  store: MissionStore;
  /** GitHub with the captain's token; null: not connected (nothing is linked) */
  github: () => GitHubPort | null;
  /** every lead terminal Studio lists (running, ended, restored) */
  leads: () => LeadRef[];
  /** the folders a Mission knows (src/terminal-missions.ts) */
  folders: (mission: string) => MissionFolder[];
  /** a workflow Task by id (the engine's), else null */
  run?: (id: string) => RunRef | null;
  /** PR watch follows a PR linked here (src/pr-watch.ts followPr), so its stage shows until production */
  follow?: (id: string) => void;
  emit?: (e: AutolinkEvent) => void;
  log?: (summary: string, data: Record<string, unknown>) => void;
  now?: () => number;
};
const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const iso = (n: number) => new Date(n).toISOString();

export function createAutolink(d: AutolinkDeps) {
  const now = d.now ?? (() => Date.now());
  /** refs a check refused for good (another author, created before), per Mission: never read again */
  const refused = new Set<string>();
  let polling: Promise<string[]> | null = null, lastPoll = 0;

  /** Link `ref` (GitHub's own spelling) to the Mission with its provenance, unless it is linked already, the captain unlinked
   *  it, or the Mission is done. True when it was linked now. */
  function link(mission: string, ref: string, found: PrSource): boolean {
    const m0 = d.store.get(mission);
    if (!m0 || m0.status === "done" || wasUnlinked(m0, ref) || m0.prs.some((x) => eq(x, ref)) || m0.prs.length >= 200) return false;
    let added = false;
    try { d.store.update(mission, (m) => {
      if (m.status === "done" || wasUnlinked(m, ref) || m.prs.some((x) => eq(x, ref)) || m.prs.length >= 200) return;
      m.prs.push(ref); m.prSource = { ...(m.prSource ?? {}), [ref]: found }; added = true;
    }); } catch { return false; }
    if (!added) return false;
    try { d.follow?.(ref); } catch {}
    try { d.emit?.({ mission, pr: ref, source: { via: found.via, at: found.at, terminal: found.terminal, branch: found.branch } }); } catch {}
    try { d.log?.(`${ref} linked to ${mission} (${found.via === "lead-hook" ? "the lead's gh pr create" : found.via === "branch" ? `branch ${found.branch}` : `Task ${found.run}`})`, { mission, pr: ref, ...found }); } catch {}
    return true;
  }
  /** The lead whose start a PR came after: the latest one that started before it (with the skew). */
  const leadFor = (leads: LeadRef[], created: number) => leads.filter((l) => Date.parse(l.startedAt) - SKEW_MS <= created).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null;
  /** A PR the checks accept: the captain's, created after `since`. */
  const accept = (p: Pull, me: string, since: number) => !!me && eq(p.author, me) && p.createdAt >= since - SKEW_MS;

  /** The hook: a lead's Bash call, as Claude Code posted it. Answers the references linked. */
  async function hook(lead: LeadRef, payload: unknown): Promise<string[]> {
    if (!lead.mission) return [];
    const cands = hookPrs(payload); if (!cands.length) return [];
    const gh = d.github(); if (!gh) return [];
    const since = Date.parse(lead.startedAt); if (!Number.isFinite(since)) return [];
    const me = await gh.me(), out: string[] = [];
    for (const c of cands) {
      const m = d.store.get(lead.mission); if (!m || m.prs.some((x) => eq(x, `${c.repo}#${c.number}`)) || wasUnlinked(m, `${c.repo}#${c.number}`)) continue;
      const p = await gh.pull(c.repo, c.number).catch(() => null);
      if (!p || !accept(p, me, since)) continue;
      const ref = `${p.repo}#${p.number}`;
      if (link(lead.mission, ref, { via: "lead-hook", at: iso(now()), terminal: lead.id, branch: null })) out.push(ref);
    }
    return out;
  }

  /** The Missions the backstop looks at: active or paused, with a running lead or one that ended within RECENT_MS. */
  function busy(): Map<string, LeadRef[]> {
    const by = new Map<string, LeadRef[]>(), t = now();
    for (const l of d.leads()) {
      if (!l.mission) continue;
      const end = l.endedAt ? Date.parse(l.endedAt) : NaN;
      if (!l.running && !(Number.isFinite(end) && t - end < RECENT_MS)) continue;
      by.set(l.mission, [...(by.get(l.mission) ?? []), l]);
    }
    return by;
  }
  /** Each folder of the Mission that is a git checkout of a GitHub repository: its repository and local branch names (shared
   *  by its worktrees), once per repository. */
  function branchesOf(mission: string): Map<string, { repo: string; branches: Set<string> }> {
    const out = new Map<string, { repo: string; branches: Set<string> }>();
    let folders: MissionFolder[] = []; try { folders = d.folders(mission); } catch {}
    for (const f of folders) {
      const inside = git(f.path, ["rev-parse", "--is-inside-work-tree"]); if (!inside.ok || inside.out !== "true") continue;
      let repo = f.repo; if (!repo) { const r = git(f.path, ["remote", "get-url", "origin"]); repo = r.ok ? githubRepoOf(r.out) : null; }
      if (!repo || !repoOk(repo)) continue;
      const refs = git(f.path, ["for-each-ref", "--format=%(refname:short)", `--count=${MAX_BRANCHES}`, "refs/heads"]); if (!refs.ok) continue;
      const k = repo.toLowerCase(), e = out.get(k) ?? { repo, branches: new Set<string>() };
      for (const b of refs.out.split("\n").map((x) => x.trim()).filter(Boolean)) e.branches.add(b);
      out.set(k, e);
    }
    return out;
  }

  /** A Task a proposal dispatched joins the Mission the proposal is filed under (crew-studio run start under a Mission). */
  function children() {
    if (!d.run) return;
    for (const m of d.store.list()) {
      if (m.status === "done") continue;
      const add = m.tasks.map((t) => d.run!(t)?.child ?? null).filter((c): c is string => !!c && !m.tasks.some((t) => eq(t, c)));
      if (add.length) try { d.store.update(m.id, (x) => { for (const c of add) if (!x.tasks.some((t) => eq(t, c))) x.tasks.push(c); }); } catch {}
    }
  }

  /** The backstop, once: Tasks dispatched from a Mission's proposals join it; then, for each busy Mission, PRs on its local
   *  branches and its Tasks' own PRs. Answers the references linked. */
  async function pollOnce(): Promise<string[]> {
    lastPoll = now(); children();
    const busyNow = busy(); if (!busyNow.size) return [];
    const gh = d.github(); if (!gh) return [];
    const me = await gh.me(); if (!me) return [];
    const out: string[] = [];
    for (const [mission, leads] of busyNow) {
      const m = d.store.get(mission); if (!m || m.status === "done") continue;
      const since = Math.min(...leads.map((l) => Date.parse(l.startedAt)).filter(Number.isFinite)); if (!Number.isFinite(since)) continue;
      let n = 0;
      for (const { repo, branches } of branchesOf(mission).values()) {
        if (n++ >= MAX_REPOS || !branches.size) continue;
        let list: Pull[] = []; try { list = await gh.pulls(repo); } catch { continue; }
        for (const p of list) {
          if (!branches.has(p.head) || !(p.open || p.merged) || !accept(p, me, since)) continue;
          const lead = leadFor(leads, p.createdAt), ref = `${p.repo}#${p.number}`;
          if (link(mission, ref, { via: "branch", at: iso(now()), terminal: lead?.id ?? null, branch: p.head })) out.push(ref);
        }
      }
      // the Mission's Tasks: the PR each one opened (a proposal's dispatched Task too)
      for (const t of d.store.get(mission)?.tasks ?? []) {
        const r = d.run?.(t); if (!r?.pr) continue;
        const c = prUrls(r.pr)[0]; if (!c) continue;
        const key = `${mission}|${c.repo}#${c.number}`.toLowerCase(), cur = d.store.get(mission);
        if (refused.has(key) || !cur || cur.prs.some((x) => eq(x, `${c.repo}#${c.number}`)) || wasUnlinked(cur, `${c.repo}#${c.number}`)) continue;
        const p = await gh.pull(c.repo, c.number).catch(() => null); if (!p) continue;
        const started = r.createdAt ? Date.parse(r.createdAt) : NaN;
        if (!Number.isFinite(started) || !accept(p, me, started)) { refused.add(key); continue; }
        const ref = `${p.repo}#${p.number}`;
        if (link(mission, ref, { via: "run", at: iso(now()), terminal: null, branch: null, run: r.id })) out.push(ref);
      }
    }
    return out;
  }
  /** One backstop pass at a time; a pass asked meanwhile joins the running one. */
  function poll(): Promise<string[]> {
    if (polling) return polling;
    polling = pollOnce().catch(() => [] as string[]).finally(() => { polling = null; });
    return polling;
  }
  /** The timer's tick: a pass when the last one is at least POLL_MS old. */
  function tick() { if (now() - lastPoll >= POLL_MS - 1000) void poll(); }
  return { hook, poll, tick, link };
}
export type Autolink = ReturnType<typeof createAutolink>;
