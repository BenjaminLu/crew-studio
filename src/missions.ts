// Missions: a goal the captain is driving, with the runs, PRs, materials and asks that serve it.
// One JSON file per mission at <dir>/missions/<id>.json; the pure views below are what the pages read.
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { allocate, withLock } from "./ids";
import { ROOM_ID } from "./domain/review-room";
import { asksCaptain } from "./pr-watch-missed";

export type MissionStatus = "active" | "paused" | "done";
export type DoneItem = { id: string; text: string; checked: boolean; evidence: { kind: "pr-live"; pr: string } | { kind: "link"; url: string } | null };
export type MaterialKind = "link" | "pr" | "file" | "folder" | "artifact" | "room" | "note";
export type Material = { id: string; kind: MaterialKind; title: string; ref: string; source: "manual" | "here" | "task" | "suggested"; addedAt: string;
  room?: string | null; understood?: { at: string; head: string | null } | null };
export type AskStatus = "open" | "asked" | "answered" | "confirmed";
export type Ask = { id: string; who: string; what: string; status: AskStatus; answer: string | null; at: string };
export type Mission = { schema: 1; id: string; title: string; goal: string; status: MissionStatus; emoji: string | null;
  done: DoneItem[]; materials: Material[]; tasks: string[]; prs: string[]; asks: Ask[]; createdAt: string; updatedAt: string;
  roomDefault?: { skill: string; prompt: string } | null;
  /** when each linked PR was first seen live (PR watch's live time), kept after PR watch drops the row 14 days later */
  prLive?: Record<string, string>;
  /** the highest material number given (m<N>): a removed material's id is never given again, so a room opened for it
   *  (a note's room goes by its id) never passes to a later material. Absent in older files: their ids are read instead */
  materialSeq?: number;
  /** a Task handed a pull request of this Mission ("Hand to a workflow" on a PR's row): Task id → owner/repo#N */
  taskPr?: Record<string, string>;
  /** how each linked PR came in (src/mission-autolink.ts): linked PR → its source. Kept only for a linked PR; unlinking drops
   *  it. A PR linked before sources were kept has none and reads as "manual" */
  prSource?: Record<string, PrSource>;
  /** the PRs the captain unlinked: Studio never links one of these by itself again (the captain still may) */
  prUnlinked?: string[];
  /** the Mission's lead agent and its Claude Code conversation (src/terminals.ts, docs/units/web-terminal.md "Coming back
   *  after Studio restarts"): set when Studio starts a lead, read when it starts one again */
  lead?: MissionLead };
/** A Mission's lead conversation. `session`: the Claude Code session id Studio gave it (`--session-id`), which 開工, Restart
 *  and Studio's own start resume (`--resume`); null once Claude Code could not resume it (the next 開工 starts a new one).
 *  `cwd`: the folder it runs in. `firstStartedAt`: the Mission's first lead start. `startedAt`: the latest start. `alive`:
 *  when each lead terminal of the Mission ran (`to` null while it runs; the newest LEAD_ALIVE_MAX): the autolink takes the
 *  Mission's PRs, and the branch activity they are on, only inside these intervals. */
export type MissionLead = { session: string | null; model: string; cwd: string; firstStartedAt: string; startedAt: string; alive: LeadAlive[] };
export type LeadAlive = { terminal: string; from: string; to: string | null };
export const LEAD_ALIVE_MAX = 200;
const isTime = (x: unknown) => typeof x === "string" && x.length <= 40 && Number.isFinite(Date.parse(x));
const aliveOf = (v: unknown): LeadAlive[] | null => v === undefined ? [] : Array.isArray(v) && v.every((a) => a && typeof a === "object" && typeof a.terminal === "string" && a.terminal.length <= 80 && isTime(a.from) && (a.to === null || isTime(a.to)))
  ? v.slice(-LEAD_ALIVE_MAX).map((a: any) => ({ terminal: a.terminal, from: a.from, to: a.to })) : null;
/** a session id as Claude Code takes it for --session-id: a UUID */
export const LEAD_SESSION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** a lead record of the right shape, else null (a hand-edited file) */
export const leadOf = (v: any): MissionLead | null => v && typeof v === "object" && !Array.isArray(v) && (v.session === null || (typeof v.session === "string" && LEAD_SESSION.test(v.session)))
  && typeof v.model === "string" && v.model.length <= 80 && typeof v.cwd === "string" && v.cwd.startsWith("/") && v.cwd.length <= 4096
  && [v.firstStartedAt, v.startedAt].every(isTime) && aliveOf(v.alive)
  ? { session: v.session, model: v.model, cwd: v.cwd, firstStartedAt: v.firstStartedAt, startedAt: v.startedAt, alive: aliveOf(v.alive)! } : null;
/** A Mission as a page or a write's answer shows it: its lead conversation reduced to whether 開工 resumes one (and since when
 *  the Mission has had a lead), never its session id, folder or intervals (src/terminals.ts keeps those for the server). */
export function missionView(m: Mission): Mission {
  const { lead, ...rest } = m;
  return (lead ? { ...rest, lead: { resumable: !!lead.session, model: lead.model, firstStartedAt: lead.firstStartedAt, startedAt: lead.startedAt } } : rest) as Mission;
}
/** How a PR came into a Mission: the lead's `gh pr create` (its PostToolUse hook), a local branch of one of the Mission's
 *  checkouts, a workflow Task of the Mission that opened it, or the captain's own link. `terminal`: the lead whose start the
 *  PR came after (null otherwise); `branch`: its head branch when found on one (null otherwise); `run`: the Task (via run). */
export type PrSource = { via: "lead-hook" | "branch" | "run" | "manual"; at: string; terminal: string | null; branch: string | null; run?: string };
const VIA = new Set(["lead-hook", "branch", "run", "manual"]);
/** a source record of the right shape, else null (a hand-edited file) */
export const sourceOf = (v: any): PrSource | null => v && typeof v === "object" && !Array.isArray(v) && VIA.has(v.via) && typeof v.at === "string" && v.at.length <= 40
  && (v.terminal === null || (typeof v.terminal === "string" && v.terminal.length <= 80)) && (v.branch === null || v.branch === undefined || (typeof v.branch === "string" && v.branch.length <= 255)) && (v.run === undefined || (typeof v.run === "string" && v.run.length <= 40))
  ? { via: v.via, at: v.at, terminal: v.terminal, branch: v.branch ?? null, ...(v.run !== undefined ? { run: v.run } : {}) } : null;
/** How a linked PR came in, as GET /api/missions/<id> shows it next to the PR's row: {via, at, terminal, branch}. A PR with no
 *  record (linked before sources were kept) is "manual" with at null. */
export function prSource(m: Pick<Mission, "prSource">, id: string): { via: PrSource["via"]; at: string | null; terminal: string | null; branch: string | null } {
  const k = Object.keys(m.prSource ?? {}).find((x) => x.toLowerCase() === id.toLowerCase()), s = k ? sourceOf(m.prSource![k]) : null;
  return s ? { via: s.via, at: s.at, terminal: s.terminal, branch: s.branch } : { via: "manual", at: null, terminal: null, branch: null };
}
/** the captain unlinked this PR from the Mission once: Studio never links it again by itself */
export const wasUnlinked = (m: Pick<Mission, "prUnlinked">, id: string) => (m.prUnlinked ?? []).some((x) => x.toLowerCase() === id.toLowerCase());

const STATUSES: MissionStatus[] = ["active", "paused", "done"];
const ID = /^[A-Za-z0-9_-]+$/;
const SKILL_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const SEQ = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 1_000_000;
const cap = (s: unknown, n: number) => String(s ?? "").slice(0, n);

/** An optional field of the wrong shape (a hand-edited file) reads as absent: the rest stays, and reading rewrites no file */
function clean(m: Mission): Mission {
  const d: any = m.roomDefault; if (d != null && !(SKILL_ID.test(typeof d.skill === "string" ? d.skill : "") && typeof d.prompt === "string")) delete m.roomDefault;
  if (m.materialSeq !== undefined && !SEQ(m.materialSeq)) delete m.materialSeq;
  const l: any = m.prLive; if (l !== undefined && !(l && typeof l === "object" && !Array.isArray(l))) delete m.prLive;
  for (const [id, at] of Object.entries(m.prLive ?? {})) if (typeof at !== "string") delete m.prLive![id];
  const tp: any = m.taskPr; if (tp !== undefined && !(tp && typeof tp === "object" && !Array.isArray(tp))) delete m.taskPr;
  for (const [id, pr] of Object.entries(m.taskPr ?? {})) if (typeof pr !== "string" || pr.length > 200) delete m.taskPr![id];
  const pa: any = m.prSource; if (pa !== undefined && !(pa && typeof pa === "object" && !Array.isArray(pa))) delete m.prSource;
  for (const [id, f] of Object.entries(m.prSource ?? {})) { const ok = sourceOf(f); if (ok) m.prSource![id] = ok; else delete m.prSource![id]; }
  if (m.prUnlinked !== undefined && !(Array.isArray(m.prUnlinked) && m.prUnlinked.every((x) => typeof x === "string" && x.length <= 200))) delete m.prUnlinked;
  if (m.lead !== undefined) { const l = leadOf(m.lead); if (l) m.lead = l; else delete m.lead; }
  for (const x of m.materials) {
    const u: any = x?.understood;
    if (x?.room != null && !(typeof x.room === "string" && ROOM_ID.test(x.room))) delete x.room;
    if (u != null && !(typeof u.at === "string" && (u.head === null || typeof u.head === "string"))) delete x.understood;
  }
  return m;
}

/** Re-apply the caps and refuse what is not a Mission; returns the cleaned mission. */
function validate(m: Mission): Mission {
  if (!STATUSES.includes(m.status)) throw new Error(`unknown status: ${String(m.status)}`);
  const title = cap(m.title, 120).trim();
  if (!title) throw new Error("title is required");
  m.title = title;
  m.goal = cap(m.goal, 400);
  m.emoji = m.emoji == null ? null : cap(m.emoji, 16);
  const lim = (what: string, n: number, max: number) => { if (n > max) throw new Error(`too many ${what} (max ${max})`); };
  lim("done items", m.done.length, 100); lim("tasks", m.tasks.length, 200); lim("prs", m.prs.length, 200); lim("materials", m.materials.length, 500); lim("asks", m.asks.length, 500);
  for (const r of [...m.tasks, ...m.prs, ...m.done.flatMap((d) => d.evidence?.kind === "pr-live" ? [d.evidence.pr] : [])])
    if (typeof r !== "string" || r.length > 200) throw new Error("a task or PR reference is longer than 200 characters");
  for (const d of m.done) d.text = cap(d.text, 200);
  // a Task's pull request goes with the Task: one unlinked from the Mission leaves no entry behind
  if (m.taskPr) { for (const id of Object.keys(m.taskPr)) if (!m.tasks.some((t) => t.toLowerCase() === id.toLowerCase())) delete m.taskPr[id]; if (!Object.keys(m.taskPr).length) delete m.taskPr; }
  for (const a of m.asks) { a.who = cap(a.who, 80); a.what = cap(a.what, 400); a.answer = a.answer == null ? null : cap(a.answer, 2000); }
  for (const x of m.materials) { x.title = cap(x.title, 200); x.ref = cap(x.ref, 2000); }
  if (m.roomDefault != null) {
    if (typeof m.roomDefault.skill !== "string" || !SKILL_ID.test(m.roomDefault.skill)) throw new Error("unknown skill id");
    m.roomDefault.prompt = cap(m.roomDefault.prompt, 2000);
  }
  if (m.materialSeq !== undefined && !SEQ(m.materialSeq)) throw new Error("materialSeq is a whole number");
  for (const x of m.materials) if (x.room != null && (typeof x.room !== "string" || x.room.length > 120)) throw new Error("a room id is longer than 120 characters");
  // a live record is kept only for a PR the Mission links, as a time
  const linked = new Set(m.prs.map((r) => r.toLowerCase())), rec = m.prLive && typeof m.prLive === "object" && !Array.isArray(m.prLive) ? m.prLive : {};
  m.prLive = Object.fromEntries(Object.entries(rec).filter(([k, v]) => linked.has(k.toLowerCase()) && typeof v === "string" && v.length <= 40));
  // a source is kept only for a linked PR; the unlinked list is a short memory (the newest 200)
  if (m.prSource !== undefined) { const kept = Object.fromEntries(Object.entries(m.prSource ?? {}).filter(([k, v]) => linked.has(k.toLowerCase()) && sourceOf(v)));
    if (Object.keys(kept).length) m.prSource = kept; else delete m.prSource; }
  if (m.prUnlinked !== undefined) { const u = (Array.isArray(m.prUnlinked) ? m.prUnlinked : []).filter((x) => typeof x === "string" && x.length <= 200 && !linked.has(x.toLowerCase())).slice(-200);
    if (u.length) m.prUnlinked = u; else delete m.prUnlinked; }
  if (m.lead != null) { const l = leadOf(m.lead); if (!l) throw new Error("the lead record is not of its shape"); m.lead = l; } else delete m.lead;
  return m;
}

export class MissionStore {
  private readonly root: string;
  constructor(private readonly dir: string) { this.root = join(dir, "missions"); }
  private file(id: string) { return join(this.root, `${id}.json`); }
  private save(m: Mission) { const f = this.file(m.id); mkdirSync(this.root, { recursive: true }); writeFileSync(f + ".tmp", JSON.stringify(m, null, 1)); renameSync(f + ".tmp", f); }

  get(id: string): Mission | null {
    if (!ID.test(id)) return null;
    try {
      const m = JSON.parse(readFileSync(this.file(id), "utf8"));
      // a hand-edited file of the wrong shape counts as corrupt, so no route ever trips over it
      const shaped = m && typeof m === "object" && m.id === id && typeof m.title === "string"
        && ["done", "materials", "tasks", "prs", "asks"].every((k) => Array.isArray(m[k]));
      return shaped ? clean(m as Mission) : null;
    } catch { return null; }
  }

  list(): Mission[] {
    let names: string[] = [];
    try { names = readdirSync(this.root); } catch {}
    const out: Mission[] = [];
    for (const n of names) { if (!n.endsWith(".json")) continue; const m = this.get(n.slice(0, -5)); if (m) out.push(m); }
    const rank = (s: MissionStatus) => STATUSES.indexOf(s);
    return out.sort((a, b) => rank(a.status) - rank(b.status) || (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
  }

  /** one write: a done item is text or {text, checked}; materials and PRs come already checked (src/mission-routes.ts) */
  create(a: { title: string; goal?: string; done?: (string | { text: string; checked?: boolean })[]; emoji?: string;
    materials?: { kind: string; ref: string; title: string }[]; prs?: string[] }): Mission {
    if (!cap(a.title, 120).trim()) throw new Error("title is required");
    mkdirSync(this.root, { recursive: true });
    const id = allocate(this.dir, "M", { width: 2, existing: () => readdirSync(this.root).map((n) => n.replace(/\.json$/, "")) });
    const now = new Date().toISOString();
    const m = validate({ schema: 1, id, title: a.title, goal: a.goal ?? "", status: "active", emoji: a.emoji ?? null,
      done: (a.done ?? []).map((x, i) => ({ id: `d${i + 1}`, text: typeof x === "string" ? x : x.text, checked: typeof x === "string" ? false : x.checked === true, evidence: null })),
      materials: (a.materials ?? []).map((x, i) => ({ id: `m${i + 1}`, kind: x.kind as MaterialKind, title: x.title, ref: x.ref, source: "manual" as const, addedAt: now })),
      tasks: [], prs: [...(a.prs ?? [])], asks: [], createdAt: now, updatedAt: now, materialSeq: (a.materials ?? []).length,
      // the PRs a Mission is created with are the captain's own links
      ...((a.prs ?? []).length ? { prSource: Object.fromEntries((a.prs ?? []).map((r) => [r, { via: "manual" as const, at: now, terminal: null, branch: null }])) } : {}) });
    this.save(m);
    return m;
  }

  update(id: string, fn: (m: Mission) => void): Mission {
    if (!ID.test(id)) throw new Error(`no such mission: ${id}`);
    return withLock(this.dir, `mission-${id}`, () => {
      const m = this.get(id); // read inside the lock: another writer's change is never lost
      if (!m) throw new Error(`no such mission: ${id}`);
      fn(m);
      m.id = id;
      validate(m);
      const prev = Date.parse(m.updatedAt) || 0;
      m.updatedAt = new Date(Math.max(Date.now(), prev + 1)).toISOString();
      this.save(m);
      return m;
    });
  }

  /** deleting moves the file to <dir>/missions/.trash/<id>-<time>.json: gone from every page, still on disk to restore by hand */
  remove(id: string): boolean {
    if (!ID.test(id)) return false;
    return withLock(this.dir, `mission-${id}`, () => {
      if (!this.get(id)) return false;
      const trash = join(this.root, ".trash"); mkdirSync(trash, { recursive: true });
      renameSync(this.file(id), join(trash, `${id}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`));
      return true;
    });
  }
}

/** What POST /api/wruns asks of Missions when a Task is started on one (src/runtime/index.ts RuntimeDeps.missions): an
 *  active or paused Mission takes new Tasks, a done or missing one does not; once the Task exists it joins tasks[] under the
 *  Mission's lock (once, whatever the case of its id). A Mission deleted or finished in between makes onStarted throw. */
export function missionStart(store: MissionStore) {
  return {
    usable: (id: string) => { const m = store.get(id); return !!m && m.status !== "done"; },
    /** a pull request of the Mission (linked, or a PR material), as "Hand to a workflow" names it: its own spelling, else null */
    prOf: (id: string, pr: string) => { const m = store.get(id); if (!m || typeof pr !== "string") return null;
      return [...m.prs, ...m.materials.filter((x) => x?.kind === "pr").map((x) => x.ref)].find((x) => x.toLowerCase() === pr.toLowerCase()) ?? null; },
    // re-checked under the lock: a Mission finished since the start was checked takes no Task (it would read as Unfiled)
    onStarted: (runId: string, missionId: string, pr?: string | null) => { store.update(missionId, (m) => { if (m.status === "done") throw new Error(`mission ${missionId} is done`);
      if (!m.tasks.some((t) => t.toLowerCase() === runId.toLowerCase())) m.tasks.push(runId);
      if (pr) m.taskPr = { ...(m.taskPr ?? {}), [runId]: pr }; }); },
  };
}

/** A PR as PR watch's view() shows it (src/pr-watch.ts viewRows / mergedRows), adapted in src/server.ts. `live` is PR
 *  watch's own verdict (R.shipState of the environments, or the captain's mark by hand); `view` is the row itself, read
 *  only through prWatchOf and prMissed, which never trust its shape. */
export type PrRow = { id: string; open: boolean; merged: boolean; live?: boolean; next: string | null; envs: { name: string; on: boolean | null; production: boolean }[]; view?: unknown };
export type PrStage = "review" | "fix" | "merge" | "rolling" | "live" | "closed" | "unknown";

export function prStage(row: PrRow | null): PrStage {
  if (!row) return "unknown";
  if (row.open) return row.next === "fix" ? "fix" : row.next === "merge" ? "merge" : "review";
  if (row.merged) {
    // PR watch's verdict decides: some environments on and production not yet is rolling out, never live
    if (typeof row.live === "boolean") return row.live ? "live" : "rolling";
    const prod = (row.envs ?? []).filter((e) => e?.production); return prod.length > 0 && prod.every((e) => e.on === true) ? "live" : "rolling";
  }
  return "closed";
}
/** a stage that is not in production yet (unknown counts: Studio cannot say it is live) */
export const notLive = (s: PrStage) => s !== "live" && s !== "closed";
/** a stage the captain moves: a fix to ask for, a merge to make */
const forYou = (s: PrStage) => s === "fix" || s === "merge";

const obj = (v: unknown): Record<string, any> | null => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, any> : null);
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const txt = (v: unknown) => (typeof v === "string" ? v : null);
const strs = (v: unknown) => arr(v).filter((x): x is string => typeof x === "string");
const cand = (c: any) => { const o = obj(c); if (!o || typeof o.service !== "string") return null;
  const v = obj(o.verdict), verdict = v && ["needs_update", "not_needed", "cannot_tell"].includes(v.verdict) ? { verdict: v.verdict as string, failed: v.failed === true } : null;
  return { env: txt(o.env) ?? "", service: o.service as string, verdict, ok: obj(o.ok) ? { at: txt(o.ok!.at) } : null }; };
const cands = (v: unknown) => arr(v).map(cand).filter((x): x is NonNullable<ReturnType<typeof cand>> => x !== null);

/** What the Mission page shows of PR watch's row: the same fields the Pull requests page draws its next step, "waits on",
 *  environment chips, hand mark and "may be missed" lines from (public/prs.js crewPrView), copied defensively. The page
 *  draws them with PR watch's own words; nothing here re-derives a step, a wait or a verdict. */
export function prWatchOf(row: PrRow | null) {
  const v = obj(row?.view); if (!row || !v) return null;
  const envs = arr(v.envs).map(obj).filter(Boolean).map((e) => ({ name: String(e!.name ?? ""), on: e!.on === true ? true : e!.on === false ? false : null, production: e!.production === true, auto: e!.auto === true,
    pods: Array.isArray(e!.pods) ? e!.pods.map(obj).filter(Boolean).map((x) => ({ service: String(x!.service ?? ""), path: String(x!.path ?? ""), tag: txt(x!.tag), on: x!.on === true ? true : x!.on === false ? false : null })) : null }));
  const base = { id: row.id, repo: txt(v.repo) ?? "", envs };
  if (row.open) {
    const n = obj(v.next), a = obj(v.approvals);
    return { ...base, kind: "open" as const, ci: typeof v.ci === "string" ? v.ci : null,
      next: n && typeof n.rule === "string" ? { rule: n.rule as string, kind: String(n.kind ?? ""), who: strs(n.who), reason: txt(n.reason), since: txt(n.since) } : null,
      approvals: a ? { readable: a.readable === true, missing: arr(a.missing).map(obj).filter(Boolean) } : null };
  }
  const sh = obj(v.ship), m = obj(v.missed);
  return { ...base, kind: "merged" as const, tab: v.tab === "live" ? "live" : "merged", mergedAt: txt(v.mergedAt),
    ship: sh ? { live: sh.live === true, waits: txt(sh.waits), noProduction: sh.noProduction === true, liveAt: txt(sh.liveAt), dropAt: txt(sh.dropAt), manual: obj(sh.manual) ? { at: txt(sh.manual.at) } : null } : null,
    lags: v.lags === true,
    missed: m ? { envs: arr(m.envs).map(obj).filter(Boolean).map((e) => ({ env: String(e!.env ?? ""), candidates: cands(e!.candidates) })),
      deploys: arr(m.deploys).map(obj).filter(Boolean).map((x) => ({ pr: String(x!.pr ?? ""), env: String(x!.env ?? ""), candidates: cands(x!.candidates) })) } : null };
}
export type PrWatchView = NonNullable<ReturnType<typeof prWatchOf>>;

/** The services PR watch says a release may have missed for this PR and that still ask for the captain: PR watch's own
 *  rule (asksCaptain: judged to need the update, not marked not needed, as its "a service still lags" and the release
 *  brief), over a partial release and an open deploy PR that leaves a service behind. */
export function prMissed(w: PrWatchView | null): string[] {
  if (!w || w.kind !== "merged" || !w.missed) return [];
  const all = [...w.missed.envs.flatMap((e) => e.candidates), ...w.missed.deploys.flatMap((x) => x.candidates)];
  return [...new Set(all.filter(asksCaptain).map((c) => c.service))];
}

/** One linked PR as the Mission page and Unfiled show it. `you`: it waits on the captain (a fix, a merge, a service a
 *  release may have missed). */
export function prEntry(id: string, row: (PrRow & { title?: string; url?: string }) | null, liveAt: string | null = null) {
  // a PR seen live that PR watch no longer lists (it drops a live row 14 days later): still live, no longer followed
  const gone = !row && !!liveAt, stage: PrStage = gone ? "live" : prStage(row), watch = prWatchOf(row), missed = prMissed(watch);
  const at = gone ? liveAt : stage === "live" ? watch?.kind === "merged" ? watch.ship?.liveAt ?? null : null : null;
  return { id, title: row?.title ?? id, url: row?.url ?? null, stage, found: !!row, gone, liveAt: at, watch, missed, you: forYou(stage) || missed.length > 0 };
}
/** the recorded live time of a linked PR, whatever the case of its id */
export const recordedLive = (m: Pick<Mission, "prLive">, id: string) => { const k = Object.keys(m.prLive ?? {}).find((x) => x.toLowerCase() === id.toLowerCase()); return k ? m.prLive![k] : null; };

/** What a read learns for good: each linked PR PR watch shows live gets its live time recorded; one PR watch shows not
 *  live any more (a hand mark undone) loses its record; a pr-live done item whose PR is live is ticked. null: nothing. */
export function liveChanges(m: Mission, rowOf: (id: string) => PrRow | null) {
  const record: Record<string, string> = {}, clear: string[] = [];
  for (const id of m.prs) {
    const r = rowOf(id), had = recordedLive(m, id); if (!r) continue;
    const e = prEntry(id, r);
    if (e.stage === "live" && !had) record[id] = e.liveAt ?? new Date().toISOString();
    else if (e.stage !== "live" && had) clear.push(id);
  }
  const liveNow = (id: string) => { const r = rowOf(id); return r ? prStage(r) === "live" : !!recordedLive(m, id) && !clear.some((c) => c.toLowerCase() === id.toLowerCase()); };
  const tick = m.done.filter((x) => !x.checked && x.evidence?.kind === "pr-live" && liveNow(x.evidence.pr)).map((x) => x.id);
  return Object.keys(record).length || clear.length || tick.length ? { record, clear, tick } : null;
}
/** apply liveChanges to a Mission (inside the store's lock: re-read, so another writer's change is kept) */
export function applyLive(m: Mission, ch: NonNullable<ReturnType<typeof liveChanges>>) {
  const rec = { ...(m.prLive ?? {}) };
  for (const id of ch.clear) for (const k of Object.keys(rec)) if (k.toLowerCase() === id.toLowerCase()) delete rec[k];
  for (const [id, at] of Object.entries(ch.record)) if (!Object.keys(rec).some((k) => k.toLowerCase() === id.toLowerCase())) rec[id] = at;
  m.prLive = rec;
  for (const it of m.done) if (ch.tick.includes(it.id)) it.checked = true;
}
/** the captain's PRs first (stable otherwise), then the rest in the order given */
export const byYouFirst = <T extends { you: boolean }>(xs: T[]) => [...xs.filter((x) => x.you), ...xs.filter((x) => !x.you)];

export type PrCounts = { total: number; fix: number; merge: number; review: number; rolling: number; live: number; closed: number; unknown: number; missed: number };
/** A Mission's PRs by stage, and how many carry a service a release may have missed (the overview's PR line). */
export function prCounts(refs: string[], rowOf: (id: string) => PrRow | null, live: Pick<Mission, "prLive"> = {}): PrCounts {
  const c: PrCounts = { total: refs.length, fix: 0, merge: 0, review: 0, rolling: 0, live: 0, closed: 0, unknown: 0, missed: 0 };
  for (const id of refs) { const e = prEntry(id, rowOf(id), recordedLive(live, id)); c[e.stage]++; if (e.missed.length) c.missed++; }
  return c;
}

export type CardRef = { id: string; run: string; kind: string; title: { en: string; "zh-TW": string } };

/** Task and PR references match whatever their case, as the link route and the page match them */
const ids = (refs: string[]) => new Set(refs.map((r) => r.toLowerCase()));
const has = (set: Set<string>, id: string) => set.has(id.toLowerCase());

export function missionPending(m: Mission, openCards: CardRef[]): { cards: CardRef[]; answers: Ask[] } {
  const tasks = ids(m.tasks);
  return { cards: openCards.filter((c) => has(tasks, c.run)), answers: m.asks.filter((a) => a.status === "answered") };
}

export function missionSummary(m: Mission, openCards: CardRef[], runs: { id: string; status: string }[], rowOf: (id: string) => PrRow | null = () => null) {
  const p = missionPending(m, openCards);
  return { id: m.id, title: m.title, goal: m.goal, status: m.status, emoji: m.emoji,
    done: { checked: m.done.filter((d) => d.checked).length, total: m.done.length },
    pending: p.cards.length + p.answers.length,
    running: runs.filter((r) => has(ids(m.tasks), r.id) && r.status === "running").length,
    prs: prCounts(m.prs, rowOf, m) };
}

/** Work that belongs to no active or paused Mission (a done Mission no longer claims its work). */
export function unfiled(missions: Mission[], runs: { id: string }[], prIds: string[], openCards: CardRef[]): { tasks: string[]; prs: string[]; cards: string[] } {
  const live = missions.filter((m) => m.status !== "done");
  const tasks = ids(live.flatMap((m) => m.tasks)), prs = ids(live.flatMap((m) => m.prs));
  return { tasks: runs.map((r) => r.id).filter((id) => !has(tasks, id)), prs: prIds.filter((id) => !has(prs, id)),
    cards: openCards.filter((c) => !has(tasks, c.run)).map((c) => c.id) };
}

/** Every material that opens the review room `room`, with its Mission; room ids are compared exactly. */
export function materialsOfRoom(missions: Mission[], room: string): { mission: Mission; material: Material }[] {
  return missions.flatMap((mission) => mission.materials.filter((material) => material?.room === room).map((material) => ({ mission, material })));
}

/** The next material id of a Mission: past every id it has given (materialSeq) or holds, and past any `taken` (a room still
 *  there for an older file's removed note). Records it, so it is never given again. */
export function nextMaterialId(m: Mission, taken: (id: string) => boolean = () => false): string {
  let n = Math.max(m.materialSeq ?? 0, ...m.materials.map((y) => Number(/^m(\d+)$/.exec(String(y?.id ?? ""))?.[1] ?? 0))) + 1;
  while (m.materials.some((y) => y?.id === `m${n}`) || taken(`m${n}`)) n++;
  m.materialSeq = n; return `m${n}`;
}
