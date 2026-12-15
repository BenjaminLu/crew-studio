// Missions: a goal the captain is driving, with the runs, PRs, materials and asks that serve it.
// One JSON file per mission at <dir>/missions/<id>.json; the pure views below are what the pages read.
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { allocate, withLock } from "./ids";
import { ROOM_ID } from "./domain/review-room";

export type MissionStatus = "active" | "paused" | "done";
export type DoneItem = { id: string; text: string; checked: boolean; evidence: { kind: "pr-live"; pr: string } | { kind: "link"; url: string } | null };
export type MaterialKind = "link" | "pr" | "file" | "artifact" | "room" | "note";
export type Material = { id: string; kind: MaterialKind; title: string; ref: string; source: "manual" | "here" | "task" | "suggested"; addedAt: string;
  room?: string | null; understood?: { at: string; head: string | null } | null };
export type AskStatus = "open" | "asked" | "answered" | "confirmed";
export type Ask = { id: string; who: string; what: string; status: AskStatus; answer: string | null; at: string };
export type Mission = { schema: 1; id: string; title: string; goal: string; status: MissionStatus; emoji: string | null;
  done: DoneItem[]; materials: Material[]; tasks: string[]; prs: string[]; asks: Ask[]; createdAt: string; updatedAt: string;
  roomDefault?: { skill: string; prompt: string } | null };

const STATUSES: MissionStatus[] = ["active", "paused", "done"];
const ID = /^[A-Za-z0-9_-]+$/;
const SKILL_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const cap = (s: unknown, n: number) => String(s ?? "").slice(0, n);

/** An optional field of the wrong shape (a hand-edited file) reads as absent: the rest stays, and reading rewrites no file */
function clean(m: Mission): Mission {
  const d: any = m.roomDefault; if (d != null && !(SKILL_ID.test(typeof d.skill === "string" ? d.skill : "") && typeof d.prompt === "string")) delete m.roomDefault;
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
  for (const a of m.asks) { a.who = cap(a.who, 80); a.what = cap(a.what, 400); a.answer = a.answer == null ? null : cap(a.answer, 2000); }
  for (const x of m.materials) { x.title = cap(x.title, 200); x.ref = cap(x.ref, 2000); }
  if (m.roomDefault != null) {
    if (typeof m.roomDefault.skill !== "string" || !SKILL_ID.test(m.roomDefault.skill)) throw new Error("unknown skill id");
    m.roomDefault.prompt = cap(m.roomDefault.prompt, 2000);
  }
  for (const x of m.materials) if (x.room != null && (typeof x.room !== "string" || x.room.length > 120)) throw new Error("a room id is longer than 120 characters");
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

  create(a: { title: string; goal?: string; done?: string[]; emoji?: string }): Mission {
    if (!cap(a.title, 120).trim()) throw new Error("title is required");
    mkdirSync(this.root, { recursive: true });
    const id = allocate(this.dir, "M", { width: 2, existing: () => readdirSync(this.root).map((n) => n.replace(/\.json$/, "")) });
    const now = new Date().toISOString();
    const m = validate({ schema: 1, id, title: a.title, goal: a.goal ?? "", status: "active", emoji: a.emoji ?? null,
      done: (a.done ?? []).map((text, i) => ({ id: `d${i + 1}`, text, checked: false, evidence: null })),
      materials: [], tasks: [], prs: [], asks: [], createdAt: now, updatedAt: now });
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

  remove(id: string): boolean {
    if (!ID.test(id)) return false;
    return withLock(this.dir, `mission-${id}`, () => {
      if (!this.get(id)) return false;
      rmSync(this.file(id), { force: true });
      return true;
    });
  }
}

export type PrRow = { id: string; open: boolean; merged: boolean; live?: boolean; next: string | null; envs: { name: string; on: boolean | null; production: boolean }[] };
export type PrStage = "review" | "fix" | "merge" | "rolling" | "live" | "closed" | "unknown";

export function prStage(row: PrRow | null): PrStage {
  if (!row) return "unknown";
  if (row.open) return row.next === "fix" ? "fix" : row.next === "merge" ? "merge" : "review";
  if (row.merged) { if (row.live === true) return "live"; const prod = row.envs.filter((e) => e.production); return prod.length > 0 && prod.every((e) => e.on === true) ? "live" : "rolling"; }
  return "closed";
}

export type CardRef = { id: string; run: string; kind: string; title: { en: string; "zh-TW": string } };

/** Task and PR references match whatever their case, as the link route and the page match them */
const ids = (refs: string[]) => new Set(refs.map((r) => r.toLowerCase()));
const has = (set: Set<string>, id: string) => set.has(id.toLowerCase());

export function missionPending(m: Mission, openCards: CardRef[]): { cards: CardRef[]; answers: Ask[] } {
  const tasks = ids(m.tasks);
  return { cards: openCards.filter((c) => has(tasks, c.run)), answers: m.asks.filter((a) => a.status === "answered") };
}

export function missionSummary(m: Mission, openCards: CardRef[], runs: { id: string; status: string }[]) {
  const p = missionPending(m, openCards);
  return { id: m.id, title: m.title, goal: m.goal, status: m.status, emoji: m.emoji,
    done: { checked: m.done.filter((d) => d.checked).length, total: m.done.length },
    pending: p.cards.length + p.answers.length,
    running: runs.filter((r) => has(ids(m.tasks), r.id) && r.status === "running").length };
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
