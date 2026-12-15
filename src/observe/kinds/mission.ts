// Missions (mission:M-01): one Mission as its page reads it (src/mission-routes.ts read(id): nothing is saved, not even a done
// tick), with what was asked in each material's review room (reviewRoom.qa) and whether the captain "got it". Reading never
// opens a room, starts a page, asks a question or marks anything: those are the captain's clicks.
// A room, Task, card or artifact whose text is withheld from Firstmate gives its counts and `withheld`, none of its words.
import { homedir } from "node:os";
import { scrubUrlUserinfo } from "../../secure";
import type { MissionPage } from "../../mission-routes";
import { missionSummary, type Mission } from "../../missions";
import { BUDGET, kindDef, registerKind, shape, type Entity, type KindDef, type Sources } from "../registry";
import { withheldOf } from "./task";
import { roomWithheld } from "./room";

const QUESTIONS = 10, ANSWER_MAX = 600, PAGES = 5;
const GONE = "Studio has no readable record of this room: it is gone, or its file is damaged";
const DAMAGED = "This entry in the Mission's file is damaged";
const DAMAGED_MISSION = "Part of this Mission's file is damaged, so Studio cannot read the rest of it";

const HOME = homedir();
/** what a material points at, as shown: a file from the home folder (~), a link without the credentials in it */
const place = (kind: string, v: unknown) => { const t = String(v ?? "");
  return kind === "file" && HOME.length > 1 && (t === HOME || t.startsWith(HOME + "/")) ? `~${t.slice(HOME.length)}` : kind === "link" ? scrubUrlUserinfo(t) : t; };
const cut = (t: string) => (t.length > ANSWER_MAX ? `${t.slice(0, ANSWER_MAX - 1)}…` : t);
const runOf = (s: Sources, id: unknown) => s.engine.get(String(id)) ?? s.engine.get(String(id).toUpperCase());

/** Why a material's words are withheld: its room's Task (the room kind's own decision, with the Task that hosts the room), or the
 *  Task that made its artifact. A room whose Task cannot be told is withheld too. */
function materialWithheld(s: Sources, x: any): string | null {
  const art = x.kind === "artifact" ? kindDef("artifact")?.get(s, String(x.ref))?.withheld : null; if (art) return art;
  const room = x.room ?? (x.kind === "room" ? String(x.ref) : null); if (!room) return null; // a room material not opened yet names its room
  const own = roomWithheld(s, room); if (own || /^(SC|R)-/.test(room) || !x.facts) return own;
  try { return roomWithheld(s, room, (s.engine as any).reviewRoom.view(room, false)); } catch { return "Studio cannot tell which Task this room belongs to: its text is withheld"; }
}
function materialData(s: Sources, x: any): Record<string, unknown> {
  if (!x?.id) return { problem: DAMAGED };
  const f = x.facts, withheld = materialWithheld(s, x), qa: any[] = f && !withheld ? (s.engine as any).reviewRoom?.qa(x.room, QUESTIONS) ?? [] : [];
  return { id: x.id, kind: x.kind, source: x.source, addedAt: x.addedAt, room: x.room ?? null, understood: x.understood ?? null,
    ...(withheld ? { withheld } : { title: place(x.kind, x.title), ref: place(x.kind, x.ref) }),
    ...(x.room && !f ? { problem: GONE } : {}),
    ...(f ? { newer: x.newer, open: f.open, running: f.running, archived: f.archived, answered: f.answered, pages: { count: f.pages.length, ...(withheld ? {} : { latest: f.pages.slice(-PAGES) }) } } : {}),
    ...(f && !withheld ? { last: f.last, questionsNotShown: Math.max(0, f.answered - qa.length), qa: qa.map((q) => ({ n: q.n, version: q.version, at: q.at, question: q.question, answer: cut(q.answer) })) } : {}) };
}
/** a linked Task as the task kind names it: an external CLI's title is that CLI's words, a withheld one has none */
function taskData(s: Sources, t: MissionPage["tasks"][number]): Record<string, unknown> {
  const r = runOf(s, t.id), e = r ? kindDef("task")!.get(s, r.id) : null;
  return { id: t.id, status: t.status, found: t.found, ...(e?.withheld ? { withheld: e.withheld } : e?.data.externalTitle !== undefined ? { externalTitle: e.data.externalTitle } : e ? { title: e.data.title } : {}) };
}

/** The overview's counts (GET /api/missions); a Mission whose file is damaged says so and keeps its title. */
function summary(s: Sources, m: Mission): Record<string, unknown> {
  try { const { done, ...x } = missionSummary(m, s.engine.cards.list({ open: true }) as any, s.engine.list()); return { ...x, doneCount: done }; }
  catch { return { id: m.id, title: m.title, problem: DAMAGED_MISSION }; }
}
function missionData(s: Sources, p: MissionPage): Record<string, unknown> {
  const m = p.mission;
  return { ...summary(s, m), createdAt: m.createdAt, roomDefault: m.roomDefault ?? null,
    done: m.done.map((d) => ({ id: d.id, text: d.text, checked: d.checked, evidence: d.evidence })),
    waiting: { cards: p.pending.cards.map((c) => { const r = s.engine.get(c.run), withheld = r ? withheldOf(s.engine, r) : null; return { id: c.id, run: c.run, kind: c.kind, ...(withheld ? { withheld } : { title: c.title.en }) }; }), asks: p.pending.answers.map((a) => a.id) },
    tasks: p.tasks.map((t) => taskData(s, t)), prs: p.prs, asks: m.asks, materials: p.materials.map((x) => materialData(s, x)) };
}

const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v));
/** Leave the oldest questions out, from the room that shows the most, until the answer fits `budget`: the registry's own cut takes
 *  from the end of a list, where the newest are. Each room keeps its newest one; what is left out is counted. */
function fitQuestions(data: Record<string, unknown>, budget: number): Record<string, unknown> {
  // what the envelope adds: each untrusted path is listed twice, then its own fields and the trust note
  const s = shape(def, data), rooms = (data.materials as any[]).filter((x) => x.qa?.length);
  let size = bytes(s.data) + s.untrusted.reduce((n, p) => n + 2 * (p.length + 8), 0) + 700;
  while (size > budget) {
    const x = rooms.reduce((a, b) => (b.qa.length > (a?.qa.length ?? 1) ? b : a), null as any); if (!x) break;
    size -= bytes(x.qa.shift()) + 150; x.questionsNotShown++;
  }
  return data;
}

const source = (s: Sources) => s.missions?.() ?? null;
const entity = (m: Mission, data: Record<string, unknown>, full?: () => Record<string, unknown>): Entity => ({ id: m.id, title: m.title, updatedAt: m.updatedAt ?? null, project: null, data, ...(full ? { full } : {}) });
const under = (prefix: string, keys: string[]) => keys.map((k) => `${prefix}.${k}`);

const def: KindDef = registerKind({
  kind: "mission", route: "#/mission/:id", listRoute: "#/missions", idPattern: /^M-\d{2,9}$/, idExample: "M-01",
  about: "A Mission: a goal the captain drives, its done items, Tasks, pull requests, asks and materials, with what was asked in each material's review room and whether the captain got it.",
  scope: () => null, grantable: false, viewer: "desktop",
  fields: [
    ...["id", "status", "createdAt", "doneCount", "pending", "running", "problem", "roomDefault.skill",
      ...under("done[]", ["id", "checked"]), ...under("waiting.cards[]", ["id", "run", "kind", "withheld"]), "waiting.asks",
      ...under("tasks[]", ["id", "status", "found", "withheld"]), ...under("prs[]", ["id", "url", "stage", "found"]), ...under("asks[]", ["id", "status", "at"]),
      ...under("materials[]", ["id", "kind", "source", "addedAt", "room", "problem", "withheld", "open", "running", "archived", "answered", "questionsNotShown", "understood", "newer", "last.at", "last.status",
        "pages.count", "pages.latest[].n", "pages.latest[].at", "qa[].n", "qa[].version", "qa[].at"])].map((path) => ({ path, trust: "studio" as const })),
    ...["title", "goal", "emoji", "roomDefault.prompt", "done[].text", "done[].evidence", "tasks[].title", "asks[].who", "asks[].what",
      ...under("materials[]", ["title", "ref", "last.question", "qa[].question"])].map((path) => ({ path, trust: "captain" as const })),
    { path: "materials[].qa[].answer", trust: "untrusted", source: "the tutor's answer (a model)" },
    { path: "materials[].pages.latest[].skill", trust: "untrusted", source: "the skill's own name (its author)" },
    { path: "prs[].title", trust: "untrusted", source: "the pull request's title (GitHub)" },
    { path: "asks[].answer", trust: "untrusted", source: "what the person asked replied, as kept on the Mission" },
    { path: "tasks[].externalTitle", trust: "untrusted", source: "a Task title an external CLI wrote" },
    { path: "waiting.cards[].title", trust: "untrusted", source: "the card's title, written by its workflow or a Task's agents" },
  ],
  list: (s) => (source(s)?.list() ?? []).map((m) => entity(m, summary(s, m))),
  get: (s, id) => {
    const from = source(s); if (!from) return null;
    try { const p = from.read(id); return p ? entity(p.mission, fitQuestions(missionData(s, p), BUDGET.summary), () => fitQuestions(missionData(s, p), BUDGET.full)) : null; }
    catch { const m = from.list().find((x) => x.id === id); return m ? entity(m, { ...summary(s, m), problem: DAMAGED_MISSION }) : null; }
  },
});
