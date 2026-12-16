import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
import { checkedTempDir } from "./lib/git-hygiene.mjs"; // temp folders only through the checked helper
// Starting a Task on a Mission (docs/superpowers/specs/2026-12-16-mission-start-task-design.md §4): POST /api/wruns with
// `mission` is the same start as without it, and the Task joins the Mission in the same request.
//   - a usable Mission (active or paused) takes the Task: it is in tasks[], never in Unfiled; `mission` never becomes a param
//   - a missing, done or malformed Mission is refused (409 mission_unavailable, typed) before any Task id is allocated
//   - a phone cannot start one (403 desktopOnly), as it cannot write a Mission
//   - without `mission` nothing changes; a link that fails (the Mission deleted meanwhile) keeps the Task: missionLinked false
//   - staffing: an own workflow with agent nodes asks staffing_confirmation_required first, exactly the plan it asks
//     without `mission`; only the confirmed start allocates the Task and links it (tests/crew-own-run.ts's fixture)
//   - the round sandbox: the Mission's agent round on a CLI provider is handed the very round sandbox the same start without
//     a Mission is (the engine's roundSandbox, src/runtime/engine.ts; the stub provider alone is sandboxFree)
//      bun tests/mission-start.ts
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { suite, until } from "./rt-harness";
import { MissionStore, missionStart, unfiled } from "../src/missions";
import { taskAlias } from "../src/tasks-api";
const { ok, end } = suite("mission-start");
const { createRuntime } = await import("../src/runtime");
const { Agents } = await import("../src/agent");
const { StudioLog } = await import("../src/rawlog");
const C = await import("../src/domain/crew");
const pin = (id: string) => ({ id, v: 1, sha256: createHash("sha256").update(readFileSync(join(import.meta.dir, "..", `packs/core/skills/${id}/SKILL.md`), "utf8")).digest("hex") });
const dir = checkedTempDir("mission-start-");
const store = new MissionStore(dir), hooks = missionStart(store);
// the Mission is deleted (or finished) between the check and the link when this is set (a second tab's Delete or Done)
let deleteBeforeLink = false, finishBeforeLink = false;
// every agent round's request to the agent runner is recorded and ends there: what matters is what the engine asks for
const agents: any = new Agents(dir, () => ""), rounds: any[] = [];
agents.run = async (o: any) => { rounds.push({ ref: o.ref, title: o.title, provider: o.provider?.id, sandboxFree: !!o.provider?.sandboxFree, sandbox: o.sandbox }); throw new Error("recorded, not run"); };
// a CLI provider as Studio's providers are (not the stub, which is sandboxFree): it never runs here
const cli = (id?: string, model?: string) => ({ id: id || "claude", model: model || "sonnet-5.5", sandboxNeeds: () => ({ reads: [], tmpEnv: [], hosts: [], home: () => ({}), login: () => ({ ok: true, env: {} }) }), start: () => { throw new Error("not run"); } });
const rt: any = createRuntime({ dataDir: dir, agents, provider: cli, defaultProvider: () => ({ provider: "stub", model: null }), log: new StudioLog(join(dir, "events")), send() {}, fmRoot: join(dir, "fm"), readiness: false,
  missions: { usable: hooks.usable, prOf: hooks.prOf, onStarted: (run: string, m: string, pr?: string | null) => { if (deleteBeforeLink) store.remove(m); if (finishBeforeLink) store.update(m, (x) => { x.status = "done"; }); hooks.onStarted(run, m, pr); } } } as any);
// the deliver mode (src/domain/deliver.ts) needs Studio's stores; a stand-in with the engine's default round folder will do here
rt.engine.modes.deliver ??= { tools: () => [], system: () => "test", prompt: () => "test", after: () => "ok" };
const post = async (body: any, who = "desktop") => { const r = await rt.handle(new Request("http://x/api/wruns", { method: "POST", body: JSON.stringify(body) }), new URL("http://x/api/wruns"), { kind: who }, true); return { status: r.status, j: await r.json() }; };
const ids = () => rt.engine.list().map((r: any) => r.id);
const num = (id: string) => Number(id.replace(/\D/g, ""));
try {
  const plainDef = rt.defs.createDrafted("plain-hooks", { id: "plain", name: "Plain", version: 1, roles: [], nodes: [{ id: "a", kind: "hook", do: "note", label: "Start", x: 0, y: 0 }, { id: "b", kind: "hook", do: "note", label: "Done", x: 1, y: 0 }], edges: [{ from: "a", to: "b" }] }, "captain", { schema: 1, source: "firstmate-draft", draft: "d-000000000002", revision: 1, definition: "y" });
  const wf = plainDef.id;
  const active = store.create({ title: "Ledger cutover", goal: "Both ledgers agree for a week" });
  const paused = store.create({ title: "Search v2" }); store.update(paused.id, (m) => { m.status = "paused"; });
  const done = store.create({ title: "Old launch" }); store.update(done.id, (m) => { m.status = "done"; });

  // ---- a usable Mission takes the Task, in the same request ----
  const a = await post({ workflow: wf, text: "Dry-run the cut-over", mission: active.id });
  ok(a.status === 200 && /^R-\d+$/.test(a.j.id) && a.j.mission === active.id && a.j.missionLinked === true, "a start with an active Mission answers the run, linked", JSON.stringify(a.j).slice(0, 300));
  ok(store.get(active.id)!.tasks.join() === a.j.id, "the Task is in the Mission's tasks[]", JSON.stringify(store.get(active.id)!.tasks));
  ok(!unfiled(store.list(), [{ id: a.j.id }], [], []).tasks.includes(a.j.id), "so it never lands in Unfiled");
  ok(!("mission" in (rt.engine.get(a.j.id)?.params ?? {})) && !Object.keys(rt.engine.get(a.j.id)?.params ?? {}).some((k) => /mission/i.test(k)), "mission never becomes a workflow param", JSON.stringify(rt.engine.get(a.j.id)?.params));
  const p = await post({ workflow: wf, text: "Index the catalogue", mission: paused.id });
  ok(p.status === 200 && p.j.missionLinked === true && store.get(paused.id)!.tasks.includes(p.j.id), "a paused Mission takes a Task too", JSON.stringify(p.j).slice(0, 200));

  // ---- refused before a Task exists ----
  const before = ids();
  for (const [why, mission] of [["a missing Mission", "M-99"], ["a done Mission", done.id], ["a malformed id", "../M-01"], ["a number", 7], ["an empty id", ""]] as const) {
    const r = await post({ workflow: wf, text: "Should not start", mission });
    ok(r.status === 409 && r.j.code === "mission_unavailable" && r.j.failure?.code === "invalid-input.params" && r.j.failure?.class === "invalid-input", `${why} is refused: 409 mission_unavailable with its typed failure`, JSON.stringify(r.j).slice(0, 300));
  }
  ok(JSON.stringify(ids()) === JSON.stringify(before), "no refused start created a Task", JSON.stringify(ids()));
  ok(store.get(done.id)!.tasks.length === 0, "the done Mission gained nothing");
  // a phone reads Missions but never writes one: the start is the Mac's (the run routes refuse a phone's write)
  const ph = await post({ workflow: wf, text: "From the phone", mission: active.id }, "phone");
  ok(ph.status === 403 && ph.j.code === "desktopOnly" && JSON.stringify(ids()) === JSON.stringify(before) && store.get(active.id)!.tasks.length === 1, "a phone's start on a Mission is refused (403 desktopOnly), no Task, no link", JSON.stringify(ph.j).slice(0, 200));
  // the next start takes the very next id: the refusals allocated none
  const n = await post({ workflow: wf, text: "Plain start, no Mission" });
  ok(n.status === 200 && num(n.j.id) === Math.max(...before.map(num)) + 1, "the refusals allocated no Task id (the next start takes the next id)", `${n.j.id} after ${before.join()}`);
  ok(!("missionLinked" in n.j) && !("mission" in n.j) && store.list().every((m) => !m.tasks.includes(n.j.id)), "without mission the answer and every Mission are as before");

  // ---- a link that fails keeps the Task ----
  deleteBeforeLink = true;
  const gone = store.create({ title: "Deleted meanwhile" });
  const g = await post({ workflow: wf, text: "Started as the Mission goes", mission: gone.id });
  deleteBeforeLink = false;
  ok(g.status === 200 && g.j.missionLinked === false && !!rt.engine.get(g.j.id), "the Mission deleted between check and link: the Task still runs, missionLinked false", JSON.stringify(g.j).slice(0, 200));
  finishBeforeLink = true;
  const fin = store.create({ title: "Finished meanwhile" });
  const f = await post({ workflow: wf, text: "Started as the Mission is finished", mission: fin.id });
  finishBeforeLink = false;
  ok(f.status === 200 && f.j.missionLinked === false && !!rt.engine.get(f.j.id) && store.get(fin.id)!.tasks.length === 0, "the Mission finished between check and link: a done Mission takes no Task, missionLinked false", JSON.stringify({ linked: f.j.missionLinked, tasks: store.get(fin.id)?.tasks }));
  ok(unfiled(store.list(), [{ id: f.j.id }], [], []).tasks.includes(f.j.id), "so the Task is Unfiled, as the page says, not hidden on a done Mission");
  await until(() => [a.j.id, p.j.id, n.j.id, g.j.id, f.j.id].every((id) => !rt.engine.busy(id)));

  // ---- the staffed start guard refuses before anything is linked ----
  { const before3 = ids();
    const code = await post({ workflow: "code-firstmate", text: "Fix the login form", mission: active.id });
    ok(code.status === 400 && code.j.code === "project_required" && JSON.stringify(ids()) === JSON.stringify(before3) && store.get(active.id)!.tasks.length === 1, "a code workflow with no project is refused by the staffed start guard: no Task, no link", JSON.stringify(code.j).slice(0, 200)); }

  // ---- /api/tasks is the same route ----
  ok(taskAlias("/api/tasks", true) === "/api/wruns", "POST /api/tasks is served by the same handler (src/tasks-api.ts alias)");

  // ---- staffing: the same confirmation, with or without mission ----
  const writer = "bundled:workflows/skills/v2/writer.md";
  const def: any = { id: "draft", name: "Own newsletter", version: 1, roles: [{ id: "writer", label: "Writer", skill: writer, seat: "maker" }, { id: "checker", label: "Checker", skill: writer, seat: "reviewer" }],
    nodes: [{ id: "make", kind: "agent", label: "Write it", role: "writer", mode: "deliver", args: { format: "document" }, provider: "claude", model: "sonnet-5.5", x: 0, y: 0 },
      { id: "check", kind: "agent", label: "Check it", role: "checker", mode: "deliver", args: { format: "document" }, provider: "claude", model: "sonnet-5.5", x: 1, y: 0 }, { id: "done", kind: "hook", label: "Done", x: 2, y: 0 }],
    edges: [{ from: "make", to: "check" }, { from: "check", to: "done" }] };
  const own = rt.defs.createDrafted("own-newsletter", def, "captain", { schema: 1, source: "firstmate-draft", draft: "d-000000000001", revision: 1, definition: "x" });
  const crew = new C.CrewStore(dir);
  const m = (provider: "codex" | "claude", model: string, effort: string | null, skills: any[] = []) => ({ provider, model, effort, skills });
  crew.write({ schema: 1, members: { maker: m("codex", "gpt-6.1-sol", "high", [pin("plain-writing")]), reviewer: m("claude", "opus-5.5", "high"), coordinator: m("codex", "gpt-6-astra", "medium") }, seats: {}, workflows: {} }, null, { by: "captain", via: "page" });
  const staffedMission = store.create({ title: "Newsletter" });
  const plain = await post({ workflow: own.id, text: "this week's issue" });
  const before2 = ids();
  const ask = await post({ workflow: own.id, text: "this week's issue", mission: staffedMission.id });
  ok(ask.status === 409 && ask.j.code === "staffing_confirmation_required" && ask.j.failure?.code === "env.staffing", "with mission, Run first asks for the staffing confirmation", JSON.stringify(ask.j).slice(0, 300));
  ok(plain.j.code === "staffing_confirmation_required" && ask.j.staffing.hash === plain.j.staffing.hash && JSON.stringify(ask.j.staffing.plan) === JSON.stringify(plain.j.staffing.plan), "it is the very plan the start without mission asks to confirm");
  ok(JSON.stringify(ids()) === JSON.stringify(before2) && store.get(staffedMission.id)!.tasks.length === 0, "asking allocates no Task and links nothing");
  const started = await post({ workflow: own.id, text: "this week's issue", mission: staffedMission.id, staffingConfirm: ask.j.staffing.hash, claudeVerification: ask.j.staffing.claudeVerification });
  ok(started.status === 200 && started.j.missionLinked === true && store.get(staffedMission.id)!.tasks.join() === started.j.id, "confirming starts the Task and links it to the Mission", JSON.stringify(started.j).slice(0, 300));
  const rec = rt.engine.trusted(started.j.id).entries.find((e: any) => e.record === "crew-resolved")?.data;
  ok(!!rec && ["make", "check"].every((id) => { const r = ask.j.staffing.plan.find((x: any) => x.node === id), n2 = rec.nodes[id]; return n2.provider === r.provider && n2.model === r.model && n2.effort === r.effort; }), "the Task records exactly the crew confirmed, as any start does", JSON.stringify(rec?.nodes));
  ok(rt.engine.get(started.j.id)?.params?._ownStaffing === ask.j.staffing.hash, "and carries the confirmed staffing pin");
  try { rt.engine.cancel(started.j.id, "test", "done"); } catch {}

  // ---- the round sandbox: a Task started on a Mission asks for exactly the round sandbox the same start without one does ----
  const startOwn = async (mission?: string) => { const q = await post({ workflow: own.id, text: "next week's issue", ...(mission ? { mission } : {}) });
    return post({ workflow: own.id, text: "next week's issue", ...(mission ? { mission } : {}), staffingConfirm: q.j.staffing.hash, claudeVerification: q.j.staffing.claudeVerification }); };
  const withM = await startOwn(staffedMission.id), without = await startOwn();
  ok(withM.status === 200 && without.status === 200 && withM.j.missionLinked === true && !("missionLinked" in without.j), "the same own workflow started with and without a Mission", `${withM.status} ${without.status}`);
  await until(() => [withM.j.id, without.j.id].every((id) => rounds.some((r) => r.ref === id)));
  const roundOf = (id: string) => rounds.find((r) => r.ref === id && / Write it/.test(r.title));
  const a1 = roundOf(withM.j.id), a2 = roundOf(without.j.id);
  // the round's own scratch folder is named after its Task: the same shape once the Task id is taken out
  const shape = (r: any, id: string) => JSON.parse(JSON.stringify({ provider: r?.provider, sandboxFree: r?.sandboxFree, sandbox: r?.sandbox }).split(id).join("<task>"));
  ok(!!a1?.sandbox && Array.isArray(a1.sandbox.writes) && a1.sandboxFree === false, "the Mission's agent round is handed a round sandbox, on a CLI provider (not the sandbox-free stub)", JSON.stringify(a1).slice(0, 300));
  ok(JSON.stringify(shape(a1, withM.j.id)) === JSON.stringify(shape(a2, without.j.id)), "and it is the very sandbox the same start without a Mission is handed", `${JSON.stringify(shape(a1, withM.j.id))} vs ${JSON.stringify(shape(a2, without.j.id))}`);
  for (const id of [withM.j.id, without.j.id]) try { rt.engine.cancel(id, "test", "done"); } catch {}

  // ---- Hand to a workflow (a PR row's 交給 workflow): the same start, filed under the Mission and that PR ----
  store.update(staffedMission.id, (m) => { m.prs.push("acme/infra#77"); });
  const hand = async (body: any) => { const q = await post({ workflow: own.id, text: "Cut over acme/infra#77", ...body });
    return q.status === 409 && q.j.code === "staffing_confirmation_required" ? post({ workflow: own.id, text: "Cut over acme/infra#77", ...body, staffingConfirm: q.j.staffing.hash, claudeVerification: q.j.staffing.claudeVerification }) : q; };
  { const before4 = ids();
    const notOurs = await hand({ mission: staffedMission.id, missionPr: "acme/other#1" }), alone = await hand({ missionPr: "acme/infra#77" }), odd = await hand({ mission: staffedMission.id, missionPr: 7 });
    ok(notOurs.status === 409 && notOurs.j.code === "mission_pr_unavailable" && notOurs.j.failure?.code === "invalid-input.params", "a PR that is not the Mission's is refused (409 mission_pr_unavailable, typed)", JSON.stringify(notOurs.j).slice(0, 200));
    ok(alone.status === 400 && alone.j.code === "mission_pr_unavailable" && odd.status === 409, "missionPr without mission, or not a reference, is refused", JSON.stringify([alone.j, odd.j]).slice(0, 300));
    ok(JSON.stringify(ids()) === JSON.stringify(before4), "and no refused hand-over allocated a Task"); }
  const handed = await hand({ mission: staffedMission.id, missionPr: "ACME/Infra#77" });
  ok(handed.status === 200 && handed.j.missionLinked === true && handed.j.missionPr === "acme/infra#77" && store.get(staffedMission.id)!.taskPr?.[handed.j.id] === "acme/infra#77",
    "交給 workflow starts the Task on the Mission and files it under that PR (the Mission's spelling)", JSON.stringify({ j: JSON.stringify(handed.j).slice(0, 200), taskPr: store.get(staffedMission.id)!.taskPr }));
  ok(!Object.keys(rt.engine.get(handed.j.id)?.params ?? {}).some((k) => /mission|pr$/i.test(k)), "missionPr never becomes a workflow param", JSON.stringify(rt.engine.get(handed.j.id)?.params));
  await until(() => rounds.some((r) => r.ref === handed.j.id));
  const a3 = roundOf(handed.j.id);
  ok(!!a3?.sandbox && a3.sandboxFree === false && JSON.stringify(shape(a3, handed.j.id)) === JSON.stringify(shape(a2, without.j.id)), "its round is handed the very sandbox a start without a Mission is (#198's assertion)", JSON.stringify(shape(a3, handed.j.id)));
  try { rt.engine.cancel(handed.j.id, "test", "done"); } catch {}
  store.update(staffedMission.id, (m) => { m.tasks = m.tasks.filter((t) => t !== handed.j.id); });
  ok(!store.get(staffedMission.id)!.taskPr?.[handed.j.id], "a Task taken off the Mission takes its PR entry with it");
} catch (e: any) { ok(false, "mission-start threw", e?.stack ?? String(e)); }
end();
