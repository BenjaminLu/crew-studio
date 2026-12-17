// What the web terminals know of Missions (docs/units/web-terminal.md, "Missions"): a terminal belongs to a Mission and
// runs in a folder that Mission knows. The folders a Mission knows are
//   - its folder materials (a path, or ~/ for the home folder), while they are folders on this Mac;
//   - the checkout of each repository its pull requests are in (linked PRs and PR materials, owner/repo#N), when a
//     registered project is that repository (its GitHub grant's repository, else its origin remote on github.com).
// A folder the captain picks in Finder for a terminal (the launcher's "Choose folder…") is added to the Mission's
// materials first, so it is one of the above from then on. Nothing here starts a terminal: src/terminals.ts checks a
// launch's folder against this list.
// Phase 2 (docs/units/web-terminal.md, "The Mission's lead agent" and "Workflow rounds"): the lead's brief (src/mission-lead.ts,
// from the Mission's page object), and the Mission's workflow Tasks as read-only sandbox panes: each Task with an agent
// round, its latest agent round (node and round number) and its Task worktree, where "Take over in Terminal" opens a
// terminal. A Task worktree is a folder the Mission knows only for that: never for any other launch.
import { existsSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { git } from "./git";
import type { FolderPicker } from "./folder-picker";
import { MissionStore, nextMaterialId, type Mission, type MissionLead } from "./missions";
import type { MissionPage } from "./mission-routes";
import { leadBrief } from "./mission-lead";
import { roundsOf } from "./task-round";
import { taskTitle } from "./task-title";
import type { Run } from "./runtime/engine";

export type MissionFolder = { path: string; label: string; kind: "folder" | "repo"; repo: string | null; project: string | null };
export type MissionInfo = { id: string; title: string; emoji: string | null; status: string; folders: MissionFolder[] };
/** What src/terminals.ts asks of Missions: the list (each with its folders), and adding a folder the captain picked. */
export type MissionPort = {
  list(): MissionInfo[];
  addFolders(id: string, paths: string[]): MissionInfo;
  picker?: Pick<FolderPicker, "supported" | "pickMany">;
  /** the lead's brief for a Mission (null: no such Mission, or no page reader here) */
  brief?(id: string): string | null;
  /** every Mission's workflow Tasks that ran an agent round, as read-only sandbox panes */
  sandboxes?(): Sandbox[];
  /** the Task worktree of a Mission's Task, for "Take over in Terminal": null when the Task is not the Mission's or has none */
  worktree?(mission: string, run: string): string | null;
  /** the Mission's lead conversation (missions.ts MissionLead), null when it never had a lead with one */
  lead?(id: string): MissionLead | null;
  /** change it, in one write under the Mission's lock: `fn` gets what is recorded now (null: nothing) and answers the record */
  setLead?(id: string, fn: (cur: MissionLead | null) => MissionLead | null): void;
};
/** A workflow Task as Studio's engine keeps it, reduced to what a sandbox pane needs (runInfoOf). */
export type RunInfo = { id: string; title: string; status: string; /** its agent rounds in all (rounds: the last eight) */ count: number; worktree: string | null; branch: string | null;
  rounds: { node: string; label: string; round: number; startedAt: string | null; endedAt: string | null; outcome: string }[] };
/** A Mission's workflow Task, shown as a read-only pane: its latest agent round streams there (GET /api/node-runs/<run>/<node>/<round>/transcript). */
export type Sandbox = { id: string; run: string; mission: string; pr: string | null; title: string; status: string; live: boolean;
  node: string; nodeLabel: string; round: number; rounds: number; worktree: string | null; branch: string | null; startedAt: string | null; endedAt: string | null;
  /** its agent rounds so far, the last eight, as the PR plan's chain shows them (spec ✓ → build ✓ → build 2 …) */
  chain: { label: string; round: number; outcome: string }[] };
const LIVE_RUN = new Set(["queued", "running", "waiting", "paused"]);
const SB_PER_MISSION = 6, SB_MAX = 24;
/** The engine's run, as a sandbox pane reads it: its agent rounds (src/task-round.ts roundsOf) and its Task worktree (ctx.worktree). */
export function runInfoOf(r: Run | null | undefined): RunInfo | null {
  if (!r) return null;
  const wt = typeof (r as any).ctx?.worktree === "string" ? (r as any).ctx.worktree as string : null;
  const all = roundsOf(r).filter((x) => x.actor.kind === "agent");
  const rounds = all.slice(-8).map((x) => ({ node: x.node, label: x.actor.label ?? x.node, round: x.number, startedAt: x.startedAt, endedAt: x.endedAt, outcome: x.outcome }));
  return { id: r.id, title: taskTitle(r), status: String(r.status ?? ""), count: all.length, worktree: wt && isDir(wt) ? wt : null, branch: typeof (r as any).ctx?.branch === "string" ? (r as any).ctx.branch : null, rounds };
}
export type TermProjectRef = { id: string; name: string; path: string; base?: string; repo?: string | null };

/** the longest a git read of a Mission's folder may take on a request (a slow or hung disk gives no repository) */
const GIT_MS = 2000;
const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };
export const realOf = (p: string) => { try { return realpathSync(p); } catch { return null; } };
const trim = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") || "/" : p);
const base = (p: string) => trim(p).split("/").pop() || p;
/** a material's path on this Mac: absolute, or ~/ under the home folder; anything else is no folder */
export function expandPath(ref: string, home: string): string | null {
  if (typeof ref !== "string" || !ref || ref.includes("\0")) return null;
  if (ref === "~" || ref.startsWith("~/")) return trim(join(home, ref.slice(1)));
  return ref.startsWith("/") && !ref.startsWith("//") ? trim(ref) : null;
}
/** owner/repo of a pull request reference (owner/repo#N), lower case */
const repoOfPr = (ref: string) => { const m = /^([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)#\d+$/.exec(String(ref || "")); return m ? m[1] : null; };
/** a github.com remote's owner/repo (https, ssh or scp form), else null */
export function githubRepoOf(url: string): string | null {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/i.exec(String(url || "").trim());
  return m ? m[1] : null;
}

export function missionPort(o: { store: MissionStore; projects: () => TermProjectRef[]; home: string; picker?: Pick<FolderPicker, "supported" | "pickMany">;
  /** the Mission as its page reads it, nothing saved (src/mission-routes.ts read): the lead's brief */
  page?: (id: string) => MissionPage | null;
  /** a workflow Task as the engine keeps it (runInfoOf of runtime.engine.get) */
  run?: (id: string) => RunInfo | null }): MissionPort {
  // a project's repository from its origin remote, read once a minute at most per folder (Studio's own git)
  const remotes = new Map<string, { at: number; repo: string | null }>();
  const repoOf = (p: TermProjectRef): string | null => {
    if (p.repo) return p.repo;
    const hit = remotes.get(p.path); if (hit && Date.now() - hit.at < 60_000) return hit.repo;
    let repo: string | null = null;
    if (isDir(p.path)) { const r = git(p.path, ["remote", "get-url", "origin"], undefined, GIT_MS); if (r.ok) repo = githubRepoOf(r.out); }
    remotes.set(p.path, { at: Date.now(), repo }); return repo;
  };
  // a folder material is a repository only when it is a checkout's own top folder (a folder inside one, ~/notes in a
  // home kept in git, is not), read once a minute at most per folder, each git given GIT_MS
  const tops = new Map<string, { at: number; repo: string | null }>();
  const checkoutRepoOf = (path: string): string | null => {
    const hit = tops.get(path); if (hit && Date.now() - hit.at < 60_000) return hit.repo;
    let repo: string | null = null;
    if (isDir(path)) { const t = git(path, ["rev-parse", "--show-toplevel"], undefined, GIT_MS);
      if (t.ok && t.out && realOf(t.out) === realOf(path)) { const r = git(path, ["remote", "get-url", "origin"], undefined, GIT_MS); if (r.ok) repo = githubRepoOf(r.out); } }
    tops.set(path, { at: Date.now(), repo }); return repo;
  };
  function foldersOf(m: Mission): MissionFolder[] {
    const out: MissionFolder[] = [], seen = new Set<string>(), projects = o.projects();
    const projectAt = (real: string | null) => (real ? projects.find((p) => realOf(p.path) === real) ?? null : null);
    const add = (f: Omit<MissionFolder, "project">) => { const real = realOf(f.path); if (!real || seen.has(real) || !isDir(f.path)) return; seen.add(real); out.push({ ...f, project: projectAt(real)?.id ?? null }); };
    for (const x of m.materials) {
      if (x?.kind !== "folder") continue;
      const p = expandPath(x.ref, o.home); if (!p) continue;
      // a folder that is a git checkout of a GitHub repository names it (its origin, as a project's is read): the Mission spans it
      add({ path: p, label: x.title && x.title !== x.ref ? x.title : base(p), kind: "folder", repo: checkoutRepoOf(p) });
    }
    const repos: string[] = [];
    for (const r of [...m.prs, ...m.materials.filter((x) => x?.kind === "pr").map((x) => x.ref)]) { const k = repoOfPr(r); if (k && !repos.some((y) => y.toLowerCase() === k.toLowerCase())) repos.push(k); }
    for (const repo of repos) {
      const p = projects.find((x) => repoOf(x)?.toLowerCase() === repo.toLowerCase()); if (!p) continue;
      const name = repoOf(p) ?? repo; // the repository's own spelling, whatever the case a PR reference used
      add({ path: trim(p.path), label: name, kind: "repo", repo: name });
    }
    return out;
  }
  const info = (m: Mission): MissionInfo => ({ id: m.id, title: m.title, emoji: m.emoji, status: m.status, folders: m.status === "done" ? [] : foldersOf(m) });
  const runOf = (id: string) => { try { return o.run?.(id) ?? null; } catch { return null; } };
  return {
    picker: o.picker,
    list: () => o.store.list().map(info),
    brief(id) {
      const m = o.store.get(id), page = m && o.page ? o.page(id) : null; if (!m || !page) return null;
      return leadBrief(page, m.status === "done" ? [] : foldersOf(m));
    },
    // the active and paused Missions only, each Mission's latest Tasks first (at most SB_PER_MISSION with an agent round),
    // at most SB_MAX in all: a GET /api/terminals never walks every Task Studio ever ran
    sandboxes() {
      const out: Sandbox[] = [];
      for (const m of o.store.list()) {
        if (m.status === "done") continue;
        const pr = (m as any).taskPr && typeof (m as any).taskPr === "object" ? (m as any).taskPr as Record<string, string> : {};
        let n = 0;
        for (const id of [...m.tasks].reverse()) {
          if (n >= SB_PER_MISSION || out.length >= SB_MAX) break;
          const r = runOf(id); const last = r?.rounds.at(-1); if (!r || !last) continue; n++;
          out.push({ id: `S-${r.id}`, run: r.id, mission: m.id, pr: typeof pr[r.id] === "string" ? pr[r.id] : null, title: r.title, status: r.status, live: LIVE_RUN.has(r.status),
            node: last.node, nodeLabel: last.label, round: last.round, rounds: r.count, chain: r.rounds.slice(-8).map((x) => ({ label: x.label, round: x.round, outcome: x.outcome })),
            worktree: r.worktree, branch: r.branch, startedAt: r.rounds[0]?.startedAt ?? null, endedAt: LIVE_RUN.has(r.status) ? null : last.endedAt });
        }
      }
      return out;
    },
    worktree(mission, run) {
      const m = o.store.get(mission); if (!m || !m.tasks.some((t) => t.toLowerCase() === String(run).toLowerCase())) return null;
      const wt = runOf(run)?.worktree ?? null; return wt && existsSync(wt) && isDir(wt) ? wt : null;
    },
    lead: (id) => o.store.get(id)?.lead ?? null,
    setLead(id, fn) { o.store.update(id, (m) => { const next = fn(m.lead ?? null); if (next) m.lead = next; else delete m.lead; }); },
    addFolders(id, paths) {
      const now = new Date().toISOString();
      const m = o.store.update(id, (m) => {
        if (m.status === "done") throw new Error(`mission ${id} is done`);
        const have = new Set(m.materials.filter((x) => x?.kind === "folder").map((x) => realOf(expandPath(x.ref, o.home) ?? "") ?? expandPath(x.ref, o.home)));
        for (const p of paths) {
          const real = realOf(p); if (have.has(real ?? p)) continue; have.add(real ?? p);
          m.materials.push({ id: nextMaterialId(m), kind: "folder", title: base(p), ref: trim(p), source: "manual", addedAt: now });
        }
      });
      return info(m);
    },
  };
}
