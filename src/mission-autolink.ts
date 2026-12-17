// A Mission's pull requests, picked up from what its lead agent does (docs/units/missions.md "PRs Studio links by itself",
// docs/units/web-terminal.md "The Mission's lead agent"): no plan form, no command the agent has to remember.
//   1. The hook, the fast path. A lead starts with a hook on its Bash tool, for PostToolUse and PostToolUseFailure
//      (src/terminals.ts writes it); the hook posts the call's JSON to POST /api/terminals/<id>/hook with that terminal's own
//      token. From a call whose command runs `gh pr create`, only github.com pull request addresses are taken from its output
//      or its failure text (hookPrs).
//   2. The branch backstop. The agent may push and open the PR some other way: once a minute at most, while a Mission has a
//      running lead (or one that ended within the last hour), Studio looks at the Mission's own folders only: its folder
//      materials, and each lead's folder with the worktrees under it; never a checkout that came in through a linked PR. Of
//      those, only branches created or checked out while a lead was alive count (their reflogs, read inside the leads' time).
//      The open or merged PRs of that checkout's GitHub repository whose head is one of them are found.
//   "The leads' time" is the union of the intervals the Mission's lead terminals ran (missions.ts MissionLead.alive), when
//   Studio recorded them: a lead that came back to its conversation after Studio restarted is a new terminal, and what its
//   earlier incarnations did still counts, while a PR the captain opened by hand while no lead ran (the Mission paused for
//   weeks, a shared clone) does not. With none recorded (a lead from before Studio recorded them), from the earliest start of
//   the leads looked at. The backstop still runs only while a lead runs or ended within the hour (its newest incarnation).
//   3. A Task the lead started (crew-studio run start, filed under the Mission by CREW_STUDIO_MISSION): its own PR.
// Every candidate is read again from GitHub (src/pr-watch.ts readGitHub, the captain's token) and linked only when it exists,
// was created inside the leads' time (or after the Task started), and its author is the captain's GitHub login. The hook's payload is
// untrusted: nothing of it but an owner, a repository name and a number (each checked) is kept, and the reference linked is
// the one GitHub answers. A PR the agent only read or mentioned never qualifies (no `gh pr create`, or not the captain's
// new PR). A PR the captain unlinked is never linked again (missions.ts prUnlinked), and a PR another Mission links already
// is never linked by Studio to a second one. Each link records how it was found (missions.ts prSource: {via, at, terminal,
// branch, run?}) and is announced as a "mission-pr-linked" event. PR watch follows a PR linked here, tagged with the Mission,
// apart from the captain's own list; sweep() takes the tag off once the PR is unlinked, the Mission done, or the PR live.
// GitHub is read sparingly: a PR's answer is kept (found: ten minutes; not found: two), a repository's pull list is read
// with its ETag (a 304 costs no rate limit) once a pass for every Mission, and a rate limit backs every read off.
import { realpathSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { isAbsolute, join, resolve, sep } from "node:path";
import { gitArgv, gitEnv } from "./git";
import { EtagCache, RateLimited, readGitHub } from "./pr-watch";
import { repoOk } from "./pr-watch-rules";
import { MissionStore, prSource, recordedLive, wasUnlinked, type PrSource } from "./missions";
import { githubRepoOf, type MissionFolder } from "./terminal-missions";

/** A PR may show a creation time a little before the lead's start (GitHub's clock, its whole seconds): this much is allowed. */
export const SKEW_MS = 60_000;
/** A lead that ended within this long still has its Mission scanned (the agent's last push may come after its end). */
export const RECENT_MS = 60 * 60_000;
/** The backstop's cadence: at most once a minute. */
export const POLL_MS = 60_000;
/** How long a PR's answer is kept: found (its author and creation time never change), not found (it may appear). */
export const PULL_KEEP_MS = 10 * 60_000, MISSING_KEEP_MS = 2 * 60_000;
/** A rate limit stops every read for this long, doubling on each one after (at most RATE_MAX_MS). */
export const RATE_MS = 2 * 60_000, RATE_MAX_MS = 30 * 60_000;
const MAX_URLS = 5, MAX_TEXT = 256 * 1024, MAX_REPOS = 10, MAX_REFS = 500, MAX_PAGES = 10, PER_PAGE = 30, LOG_TAIL = 256 * 1024;

/** A lead terminal as the backstop reads it (src/terminals.ts TermView): `cwd` is the folder it runs in. */
export type LeadRef = { id: string; mission: string | null; cwd?: string; startedAt: string; endedAt: string | null; running: boolean };
/** A workflow Task as the backstop reads it: when it started, its PR's address (ctx.pr.url), and the Task a proposal
 *  dispatched (ctx.childRun) */
export type RunRef = { id: string; createdAt: string | null; pr: string | null; child: string | null };
/** A pull request as GitHub answers it, reduced to what the checks need. */
export type Pull = { repo: string; number: number; author: string; createdAt: number; open: boolean; merged: boolean; head: string };
/** `pulls`: a repository's pull requests, newest first, PER_PAGE a page (a page stays under the 1 MB Studio reads), read
 *  until they are older than `since` (or MAX_PAGES pages). */
export type GitHubPort = { me(): Promise<string>; pull(repo: string, n: number): Promise<Pull | null>; pulls(repo: string, since: number): Promise<Pull[]> };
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
/** What a hook payload offers: the PRs named in the output of a Bash call whose command runs `gh pr create`. A PostToolUse
 *  payload carries the output in tool_response (an object with stdout and stderr, or a string); a PostToolUseFailure one in
 *  `error` ("Exit code N", then the output: `gh pr create … && a command that fails`). Anything else (another tool, another
 *  command, a PR address the agent only read) offers none. */
export function hookPrs(payload: unknown): { repo: string; number: number }[] {
  const p: any = payload; if (!p || typeof p !== "object" || Array.isArray(p)) return [];
  if (p.hook_event_name !== undefined && p.hook_event_name !== "PostToolUse" && p.hook_event_name !== "PostToolUseFailure") return [];
  if (p.tool_name !== "Bash" || !runsGhPrCreate(p.tool_input?.command)) return [];
  const r = p.tool_response, parts = [typeof r === "string" ? r : "", ...(r && typeof r === "object" ? [r.stdout, r.stderr, r.output] : []), p.error];
  return prUrls(parts.filter((x) => typeof x === "string").join("\n"));
}

// ---------- GitHub ----------
const ME = new Map<string, { at: number; login: string }>(), ETAGS = new Map<string, EtagCache>();
/** GitHub as the checks read it, with the captain's token: the login (GET /user, kept ten minutes), one PR, and a
 *  repository's pull requests newest first, page by page (with their ETags: a 304 costs no rate limit) until they are older
 *  than `since`. */
export function githubPort(token: string, signal?: AbortSignal): GitHubPort {
  if (!ETAGS.has(token)) { ETAGS.clear(); ETAGS.set(token, new EtagCache(8 * 1024 * 1024, 1024 * 1024)); }
  const etags = ETAGS.get(token)!, get = (path: string, tagged = false) => readGitHub(token, path, signal, tagged ? etags : undefined);
  const pull = (p: any): Pull | null => {
    const repo = String(p?.base?.repo?.full_name ?? ""), number = Number(p?.number), at = Date.parse(String(p?.created_at ?? ""));
    if (!repoOk(repo) || !Number.isInteger(number) || number < 1 || !Number.isFinite(at)) return null;
    return { repo, number, author: String(p?.user?.login ?? ""), createdAt: at, open: p?.state === "open", merged: !!p?.merged_at, head: String(p?.head?.ref ?? "") };
  };
  return {
    async me() { const hit = ME.get(token); if (hit && Date.now() - hit.at < 600_000) return hit.login;
      const login = String((await get("/user"))?.login ?? ""); if (login) ME.set(token, { at: Date.now(), login }); return login; },
    async pull(repo, n) { if (!repoOk(repo)) return null; try { return pull(await get(`/repos/${repo}/pulls/${n}`)); } catch (e: any) { if (e?.status === 404) return null; throw e; } },
    async pulls(repo, since) {
      if (!repoOk(repo)) return [];
      const out: Pull[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const l = await get(`/repos/${repo}/pulls?state=all&sort=created&direction=desc&per_page=${PER_PAGE}&page=${page}`, true), list = Array.isArray(l) ? l : [];
        for (const p of list) { const x = pull(p); if (x) out.push(x); }
        const last = out.at(-1); if (list.length < PER_PAGE || !last || last.createdAt < since - SKEW_MS) break;
      }
      return out;
    },
  };
}

// ---------- the Mission's own checkouts ----------
/** git, without blocking Studio (the backstop's reads run every minute): Studio's own git (no hooks, no user config). */
async function gitA(cwd: string, args: string[]): Promise<{ ok: boolean; out: string }> {
  try {
    const p = Bun.spawn(gitArgv(args), { cwd, env: gitEnv(), stdin: "ignore", stdout: "pipe", stderr: "ignore" });
    const t = setTimeout(() => { try { p.kill(); } catch {} }, 10_000);
    const [out, code] = await Promise.all([new Response(p.stdout).text(), p.exited]); clearTimeout(t);
    return { ok: code === 0, out: out.trim() };
  } catch { return { ok: false, out: "" }; }
}
const realOr = (p: string) => { try { return realpathSync(p); } catch { return null; } };
const within = (root: string, p: string) => p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);
/** The newest part of a reflog file: its entries' times (seconds) and messages. */
async function reflog(file: string): Promise<{ at: number; msg: string }[]> {
  try {
    const f = Bun.file(file); if (!(await f.exists())) return [];
    const text = await f.slice(Math.max(0, f.size - LOG_TAIL)).text();
    return text.split("\n").flatMap((l) => { const [head, msg = ""] = l.split("\t"); const m = /> (\d{1,12}) [+-]\d{4}$/.exec(head ?? ""); return m ? [{ at: Number(m[1]) * 1000, msg }] : []; });
  } catch { return []; }
}
/** Times a lead was alive: intervals [from, to] (to Infinity while it runs). */
export type Windows = [number, number][];
/** `t` falls inside one of the intervals, `skew` allowed at each end */
export const inside = (w: Windows, t: number, skew: number) => w.some(([f, e]) => t >= f - skew && t <= e + skew);
/** The branches of one working tree a lead could have made its own: checked out there inside the leads' time (its HEAD
 *  reflog), and the branch it is on when its HEAD moved then (a commit, a reset). A reflog keeps whole seconds. */
async function worktreeBranches(gitDir: string, w: Windows, out: Set<string>) {
  const log = await reflog(join(gitDir, "logs", "HEAD"));
  for (const e of log) { if (!inside(w, e.at, 1000)) continue; const m = /^checkout: moving from .+ to (.+)$/.exec(e.msg); if (m) out.add(m[1].trim()); }
  if (log.some((e) => inside(w, e.at, 1000))) { try { const h = (await Bun.file(join(gitDir, "HEAD")).text()).trim(); const m = /^ref: refs\/heads\/(.+)$/.exec(h); if (m) out.add(m[1]); } catch {} }
}
/** Branches created inside the leads' time (the first entry of their reflog, in the repository's shared logs). */
async function createdBranches(commonDir: string, w: Windows, out: Set<string>) {
  const root = join(commonDir, "logs", "refs", "heads"); let files: string[] = [];
  try { files = (await readdir(root, { recursive: true, withFileTypes: true })).filter((d) => d.isFile()).map((d) => join((d as any).parentPath ?? (d as any).path ?? root, d.name)).slice(0, MAX_REFS); } catch { return; }
  for (const f of files) { const first = (await reflog(f))[0]; if (first && inside(w, first.at, 1000) && /^branch: Created/.test(first.msg)) out.add(f.slice(root.length + 1).split(sep).join("/")); }
}

// ---------- the links ----------
export type AutolinkDeps = {
  store: MissionStore;
  /** GitHub with the captain's token; null: not connected (nothing is linked) */
  github: () => GitHubPort | null;
  /** every lead terminal Studio lists (running, ended, restored) */
  leads: () => LeadRef[];
  /** the folders a Mission knows (src/terminal-missions.ts): only its folder materials are scanned */
  folders: (mission: string) => MissionFolder[];
  /** a workflow Task by id (the engine's), else null */
  run?: (id: string) => RunRef | null;
  /** PR watch follows a PR linked here, tagged with the Mission (src/pr-watch.ts followPr), so its stage shows until
   *  production; unfollow takes the tag off; followed lists every auto-follow with its tags; live: the PRs PR watch shows live (read once a sweep) */
  follow?: (id: string, mission: string) => void;
  unfollow?: (id: string, mission: string) => void;
  followed?: () => Record<string, string[]>;
  live?: () => Set<string>;
  emit?: (e: AutolinkEvent) => void;
  log?: (summary: string, data: Record<string, unknown>) => void;
  now?: () => number;
};
const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const iso = (n: number) => new Date(n).toISOString();

export function createAutolink(d: AutolinkDeps) {
  const now = d.now ?? (() => Date.now());
  /** each PR's answer, shared by every Mission: kept PULL_KEEP_MS when found, MISSING_KEEP_MS when not */
  const pulls = new Map<string, { at: number; p: Pull | null }>();
  let polling: Promise<string[]> | null = null, lastPoll = 0, rateUntil = 0, rateMs = RATE_MS;

  /** GitHub, unless a rate limit holds every read back */
  const gh = () => (now() < rateUntil ? null : d.github());
  /** a read that hit the rate limit: none for RATE_MS, doubling each time after (RATE_MAX_MS at most) */
  const limited = (e: unknown) => { if (e instanceof RateLimited) { rateUntil = now() + rateMs; rateMs = Math.min(RATE_MAX_MS, rateMs * 2); return true; } return false; };
  /** A PR's answer, or null: not found, or a read that failed (a 5xx, a 403 from an organisation's SAML): that PR is
   *  skipped this time, never the pass. Only a rate limit throws, which stops every read. */
  async function pullOf(g: GitHubPort, repo: string, n: number): Promise<Pull | null> {
    try { return await pullRead(g, repo, n); } catch (e) { if (e instanceof RateLimited) throw e; return null; }
  }
  async function pullRead(g: GitHubPort, repo: string, n: number): Promise<Pull | null> {
    const k = `${repo}#${n}`.toLowerCase(), hit = pulls.get(k);
    if (hit && now() - hit.at < (hit.p ? PULL_KEEP_MS : MISSING_KEEP_MS)) return hit.p;
    const p = await g.pull(repo, n); rateMs = RATE_MS;
    if (pulls.size > 2000) pulls.clear(); pulls.set(k, { at: now(), p }); return p;
  }

  /** Link `ref` (GitHub's own spelling) to the Mission with its source, unless it is linked already (here or to another
   *  Mission), the captain unlinked it, or the Mission is done. True when it was linked now. */
  function link(mission: string, ref: string, found: PrSource): boolean {
    const m0 = d.store.get(mission);
    if (!m0 || m0.status === "done" || wasUnlinked(m0, ref) || m0.prs.some((x) => eq(x, ref)) || m0.prs.length >= 200) return false;
    if (d.store.list().some((o) => o.id !== mission && o.prs.some((x) => eq(x, ref)))) return false;
    let added = false;
    try { d.store.update(mission, (m) => {
      if (m.status === "done" || wasUnlinked(m, ref) || m.prs.some((x) => eq(x, ref)) || m.prs.length >= 200) return;
      m.prs.push(ref); m.prSource = { ...(m.prSource ?? {}), [ref]: found }; added = true;
    }); } catch { return false; }
    if (!added) return false;
    try { d.follow?.(ref, mission); } catch {}
    try { d.emit?.({ mission, pr: ref, source: { via: found.via, at: found.at, terminal: found.terminal, branch: found.branch } }); } catch {}
    try { d.log?.(`${ref} linked to ${mission} (${found.via === "lead-hook" ? "the lead's gh pr create" : found.via === "branch" ? `branch ${found.branch}` : `Task ${found.run}`})`, { mission, pr: ref, ...found }); } catch {}
    return true;
  }
  /** The lead whose start a PR came after: the latest one that started before it (with the skew). */
  const leadFor = (leads: LeadRef[], created: number) => leads.filter((l) => Date.parse(l.startedAt) - SKEW_MS <= created).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null;
  /** The leads' time: the intervals the Mission's lead terminals ran (MissionLead.alive; one still open runs on), or, with
   *  none recorded, from `fallback` (a lead's own start) on. */
  const windowsOf = (mission: string, fallback: number): Windows => {
    const w: Windows = (d.store.get(mission)?.lead?.alive ?? []).map((a) => [Date.parse(a.from), a.to === null ? Infinity : Date.parse(a.to)] as [number, number]).filter(([f, e]) => Number.isFinite(f) && !Number.isNaN(e));
    return w.length ? w : [[fallback, Infinity]];
  };
  /** A PR the checks accept: the captain's, created inside `w` (GitHub's clock allowed SKEW_MS). */
  const accept = (p: Pull, me: string, w: Windows) => !!me && eq(p.author, me) && inside(w, p.createdAt, SKEW_MS);

  /** The hook: a lead's Bash call, as Claude Code posted it. Answers the references linked. */
  async function hook(lead: LeadRef, payload: unknown): Promise<string[]> {
    if (!lead.mission) return [];
    const cands = hookPrs(payload); if (!cands.length) return [];
    const g = gh(); if (!g) return [];
    const own = Date.parse(lead.startedAt); if (!Number.isFinite(own)) return [];
    const w = windowsOf(lead.mission, own), out: string[] = [];
    try {
      const me = await g.me();
      for (const c of cands) {
        const m = d.store.get(lead.mission); if (!m || m.prs.some((x) => eq(x, `${c.repo}#${c.number}`)) || wasUnlinked(m, `${c.repo}#${c.number}`)) continue;
        const p = await pullOf(g, c.repo, c.number);
        if (!p || !accept(p, me, w)) continue;
        const ref = `${p.repo}#${p.number}`;
        if (link(lead.mission, ref, { via: "lead-hook", at: iso(now()), terminal: lead.id, branch: null })) out.push(ref);
      }
    } catch (e) { limited(e); }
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
  /** The Mission's own checkouts and the branches a lead could have made its own there, by GitHub repository. Scanned: its
   *  folder materials, and each lead's folder with the git worktrees inside it. A checkout that is the Mission's only
   *  because one of its linked PRs is of that repository is not (it may be shared with any other work). A branch counts when
   *  a working tree scanned checked it out inside the leads' time `w`, or is on it and moved then, or when it was created
   *  then. */
  async function branchesOf(mission: string, leads: LeadRef[], w: Windows): Promise<Map<string, { repo: string; branches: Set<string> }>> {
    const out = new Map<string, { repo: string; branches: Set<string> }>();
    let folders: MissionFolder[] = []; try { folders = d.folders(mission); } catch {}
    const roots: { path: string; repo: string | null; lead: boolean }[] = [
      ...folders.filter((f) => f.kind === "folder").map((f) => ({ path: f.path, repo: null, lead: false })),
      ...leads.filter((l) => typeof l.cwd === "string" && l.cwd).map((l) => ({ path: l.cwd!, repo: null, lead: true }))];
    const seen = new Set<string>();
    for (const r of roots) {
      const real = realOr(r.path); if (!real) continue;
      const inside = await gitA(real, ["rev-parse", "--is-inside-work-tree"]); if (!inside.ok || inside.out !== "true") continue;
      const common0 = (await gitA(real, ["rev-parse", "--git-common-dir"])).out; if (!common0) continue;
      const common = isAbsolute(common0) ? common0 : resolve(real, common0);
      const url = await gitA(real, ["remote", "get-url", "origin"]), repo = url.ok ? githubRepoOf(url.out) : null;
      if (!repo || !repoOk(repo)) continue;
      // the working trees scanned: this one, and (a lead's folder) the worktrees inside it
      const trees = [real];
      if (r.lead) { const wl = await gitA(real, ["worktree", "list", "--porcelain"]);
        for (const l of wl.out.split("\n")) { const m = /^worktree (.+)$/.exec(l); const p = m ? realOr(m[1]) : null; if (p && p !== real && within(real, p)) trees.push(p); } }
      const k = repo.toLowerCase(), e = out.get(k) ?? { repo, branches: new Set<string>() };
      for (const t of trees) {
        if (seen.has(t)) continue; seen.add(t);
        const gd = await gitA(t, ["rev-parse", "--absolute-git-dir"]); if (gd.ok && gd.out) await worktreeBranches(gd.out, w, e.branches);
      }
      if (!seen.has(`common:${common}`)) { seen.add(`common:${common}`); await createdBranches(common, w, e.branches); }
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
  /** PR watch's follows for the Missions: a tag goes once its Mission is gone or done, the PR is no longer linked there by
   *  Studio (the captain unlinked it, or linked it by hand), or the PR is live in production (its live time is recorded on
   *  the Mission first, so the Mission still shows it live once PR watch drops it). */
  function sweep() {
    if (!d.followed || !d.unfollow) return;
    let all: Record<string, string[]> = {}; try { all = d.followed(); } catch { return; }
    // PR watch's live PRs, read once a sweep, and only when something followed is still linked (lower case)
    let liveNow: Set<string> | null = null;
    const isLive = (id: string) => { if (!liveNow) { try { liveNow = new Set([...(d.live?.() ?? [])].map((x) => x.toLowerCase())); } catch { liveNow = new Set(); } } return liveNow.has(id.toLowerCase()); };
    for (const [id, missions] of Object.entries(all)) for (const mid of missions) {
      const m = d.store.get(mid);
      let drop = !m || m.status === "done" || !m.prs.some((x) => eq(x, id)) || prSource(m, id).via === "manual";
      if (!drop && m) {
        const live = !!recordedLive(m, id) || isLive(id);
        if (live) { if (!recordedLive(m, id)) try { d.store.update(mid, (x) => { if (!recordedLive(x, id)) x.prLive = { ...(x.prLive ?? {}), [x.prs.find((p) => eq(p, id)) ?? id]: iso(now()) }; }); } catch {} drop = true; }
      }
      if (drop) try { d.unfollow(id, mid); } catch {}
    }
  }

  /** The backstop, once: Tasks dispatched from a Mission's proposals join it; then, for each busy Mission, PRs on the
   *  branches its leads made their own, and its Tasks' own PRs. Answers the references linked. */
  async function pollOnce(): Promise<string[]> {
    lastPoll = now(); children(); sweep();
    const busyNow = busy(); if (!busyNow.size) return [];
    const g = gh(); if (!g) return [];
    const out: string[] = [], lists = new Map<string, Pull[]>(); // a repository's pull list, read once a pass for every Mission
    try {
      const me = await g.me(); if (!me) return [];
      for (const [mission, leads] of busyNow) {
        const m = d.store.get(mission); if (!m || m.status === "done") continue;
        const own = Math.min(...leads.map((l) => Date.parse(l.startedAt)).filter(Number.isFinite)); if (!Number.isFinite(own)) continue;
        const w = windowsOf(mission, own), since = Math.min(...w.map(([f]) => f));
        let n = 0;
        for (const { repo, branches } of (await branchesOf(mission, leads, w)).values()) {
          if (n++ >= MAX_REPOS || !branches.size) continue;
          const k = repo.toLowerCase();
          if (!lists.has(k)) { try { lists.set(k, await g.pulls(repo, since)); rateMs = RATE_MS; } catch (e) { if (e instanceof RateLimited) throw e; lists.set(k, []); } }
          for (const p of lists.get(k)!) {
            if (!branches.has(p.head) || !(p.open || p.merged) || !accept(p, me, w)) continue;
            // a PR from an earlier incarnation of the conversation (before every lead listed now): the oldest lead listed carries it
            const lead = leadFor(leads, p.createdAt) ?? [...leads].sort((a, b) => a.startedAt.localeCompare(b.startedAt))[0] ?? null, ref = `${p.repo}#${p.number}`;
            if (link(mission, ref, { via: "branch", at: iso(now()), terminal: lead?.id ?? null, branch: p.head })) out.push(ref);
          }
        }
        // the Mission's Tasks: the PR each one opened (a proposal's dispatched Task too)
        for (const t of d.store.get(mission)?.tasks ?? []) {
          const r = d.run?.(t); if (!r?.pr) continue;
          const c = prUrls(r.pr)[0]; if (!c) continue;
          const cur = d.store.get(mission); if (!cur || cur.prs.some((x) => eq(x, `${c.repo}#${c.number}`)) || wasUnlinked(cur, `${c.repo}#${c.number}`)) continue;
          const p = await pullOf(g, c.repo, c.number); if (!p) continue;
          const started = r.createdAt ? Date.parse(r.createdAt) : NaN;
          if (!Number.isFinite(started) || !accept(p, me, [[started, Infinity]])) continue;
          const ref = `${p.repo}#${p.number}`;
          if (link(mission, ref, { via: "run", at: iso(now()), terminal: null, branch: null, run: r.id })) out.push(ref);
        }
      }
    } catch (e) { limited(e); }
    return out;
  }
  /** One backstop pass at a time; a pass asked meanwhile joins the running one. */
  function poll(): Promise<string[]> {
    if (polling) return polling;
    polling = pollOnce().catch(() => [] as string[]).finally(() => { polling = null; });
    return polling;
  }
  /** The timer's tick: the follows swept; a pass when the last one is at least POLL_MS old. */
  function tick() { if (now() - lastPoll >= POLL_MS - 1000) void poll(); else sweep(); }
  return { hook, poll, tick, link, sweep, get rateLimitedUntil() { return rateUntil; } };
}
export type Autolink = ReturnType<typeof createAutolink>;
