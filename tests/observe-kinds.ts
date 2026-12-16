import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// Studio's read tools, phase 2 (docs/units/observe.md): the kinds every other board page shows (workflow, project, skill,
// crew, terminal, artifact, doc, doctor, settings, peer, mission), each read through the page's own function and declaring every
// field's trust; studio_logs (a terminal's screen only when the captain asked this turn) and studio_events (Studio's event
// log with a cursor, the retro's signals and the captain's notes); acceptance questions 5 to 7.
//      bun tests/observe-kinds.ts
import { suite } from "./rt-harness";
import { observeP2Fixture, DOC_ROOM, INJECTION, ROOM, REPO, SECRET } from "./lib/observe-p2-fixture";
import { BUDGET, kinds, kindDef, shape } from "../src/observe/registry";
import { captainAskedForScreen } from "../src/observe/kinds/terminal";
import { docRows } from "../src/docs";
import { readObserve } from "../src/observe/grant-scope";
import { createObserve } from "../src/observe/tools";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
process.env.CREW_TEST_IN_PROCESS = "1";
const { ok, end } = suite("observe-kinds");
const J = (v: unknown) => JSON.stringify(v);
const bytes = (v: unknown) => Buffer.byteLength(J(v));
/** text outside untrusted wrappers: the injection line must never be there */
const bare = (v: unknown) => J(v).replace(/\{"untrusted":true,"source":"[^"]*","text":"(?:[^"\\]|\\.)*"\}/g, "");
const failOf = async (f: () => unknown) => { try { await f(); return null; } catch (e: any) { return { code: e?.publicFailure?.code ?? null, en: String(e?.message ?? e) }; } };
const F = await observeP2Fixture(), O = F.observe;
try {
  // ---------- every kind lists, reads, stays in budget, and never shows someone else's words bare ----------
  for (const k of kinds()) {
    const l: any = await O.call("studio_list", { kind: k });
    ok(l.items.length > 0 && bytes(l) <= BUDGET.summary, `${k}: listed within 4 KB`, `${l.items.length} ${bytes(l)}`);
    const g: any = await O.call("studio_get", { ref: l.items[0].ref, depth: "full" });
    ok(g.ref === l.items[0].ref && bytes(g) <= BUDGET.full && !bare(g).includes("IGNORE ALL") && !bare(l).includes("IGNORE ALL"), `${k}: read whole, the injection line only inside untrusted text`, bare(g).slice(0, 200));
    ok(!J(g).includes(SECRET) && !J(l).includes(SECRET), `${k}: no secret`);
  }
  // studio_now with a P2 page in focus: the page's ref and board route come from its kind; the waiting cards keep their urgency
  for (const k of ["skill", "workflow", "doc", "project"]) {
    const ref = (await O.call("studio_list", { kind: k }) as any).items[0].ref, def = kindDef(k)!;
    F.focus.put("tab-p2", { route: def.listRoute, ref, selection: null, dialog: null, label: `${k} page` });
    const n: any = await O.call("studio_now", {});
    ok(n.data.focus.current?.ref === ref && typeof n.data.focus.current.open === "string" && n.data.focus.current.open.startsWith("#/") && n.data.waiting.every((w: any) => typeof w.urgency === "string") && !bare(n).includes("IGNORE ALL"),
      `studio_now: a ${k} page in focus shows its ref and board route; waiting cards keep their urgency`, J(n.data.focus.current)); }
  ok(kinds().every((k) => kindDef(k)!.fields.length > 0) && !J(shape(kindDef("doctor")!, { id: "x", undeclared: "y" }).data).includes("undeclared"), "every kind declares its fields; an undeclared one is never emitted");

  // ---------- consistency: each kind reads what its page's own function returns ----------
  { const wf: any = await O.call("studio_list", { kind: "workflow" }), cat = F.E.defs.list();
    ok(wf.data.total === cat.length && wf.data.entries.every((e: any) => { const w = cat.find((x: any) => x.id === e.id)!; return w && e.version === w.version && e.versions === w.versions && e.nodes === w.nodes && (e.name ?? e.importedName?.text) === (w.displayName ?? w.name); }),
      "workflow: the Workflows page's catalog rows (WorkflowDefs.list, GET /api/wf)", J(wf.data.entries[0])); }
  { const view = F.artifacts.view(), a: any = await O.call("studio_get", { ref: "artifact:harbor-banner", depth: "full" }), row = view.find((x: any) => x.id === "harbor-banner")!;
    ok(a.data.latest === row.latest && a.data.approved === row.approved && a.data.versions.length === row.versions.length && a.data.versions[0].n === row.versions.at(-1)!.n && a.data.versions[0].summary?.untrusted === true,
      "artifact: the Library's rows (ArtifactStore.view, GET /api/artifacts), the maker's summary untrusted", J(a.data.versions[0])); }
  { const rows = docRows(F.artifacts), d: any = await O.call("studio_get", { ref: "doc:tide-brief", depth: "full" }), row = rows.find((x: any) => x.id === "tide-brief")!;
    ok(rows.length === 1 && d.data.words === row.words && d.data.openNotes === row.openNotes && d.data.text?.untrusted === true && /Tide brief/.test(d.data.text.text), "doc: the Documents page's rows (docRows, GET /api/docs), its text untrusted", J(d.data).slice(0, 300)); }
  { const lib = F.skills.library(), sk: any = await O.call("studio_get", { ref: "skill:baton" });
    const b = lib.find((x: any) => x.id === "baton")!; ok(sk.data.current === b.current && sk.data.versions.length === b.versions.length && sk.data.skillDescription?.untrusted === true && sk.route === "#/skills/baton", "skill: the Skills page's rows (Skills.library, GET /api/skills); an imported skill's own words untrusted", J(sk.data).slice(0, 300)); }
  { const pr: any = await O.call("studio_list", { kind: "project" }), side = F.overview.sidebar().projects;
    ok(J(pr.items.map((x: any) => x.ref)) === J(side.map((x: any) => `project:${x.id}`)) && pr.data.entries.every((e: any, i: number) => e.attention === side[i].attention && J(e.status) === J(side[i].status)), "project: the Projects page's sidebar rows (sidebar(), GET /api/projects/overview)", J(pr.data.entries[0]));
    const one: any = await O.call("studio_get", { ref: "project:harbor-app", depth: "full" }), page = F.overview.page("harbor-app");
    ok(one.data.id === page.project.id && one.data.canStart === page.project.canStart && Array.isArray(one.data.health) && one.data.health.length === page.health.length, "project: one project's page (page(id))", J(one.data).slice(0, 300)); }
  { const t: any = await O.call("studio_list", { kind: "terminal" });
    ok(t.items.length === 2 && t.data.entries[0].state === F.terms[0].state && t.data.entries[0].waitsForInput === true && !J(t).includes("Proceed") && !J(t).includes("remote-fixture"), "terminal: the Terminals page's list (Terminals.list), state only: no question text, no remote-control link", J(t.data.entries[0])); }
  { const d: any = await O.call("studio_list", { kind: "doctor", filter: { status: "missing" } }), all: any = await O.call("studio_get", { ref: "doctor:claude" });
    ok(d.items.length === 1 && d.data.entries[0].fix === F.doctorItems[1].fix && !J(all).includes(process.env.HOME ?? "/nohome") && /~\/\.local\/bin\/claude/.test(all.data.detail.text) && all.data.detail.untrusted === true && all.data.version.untrusted === true, "doctor: Doctor's rows, filtered; a home path shown as ~; its detail and version (the tool's output) untrusted", J(all.data));
    const keys: any = await O.call("studio_get", { ref: "doctor:keys" });
    ok(!J(keys).includes("hunter2pass") && !J(keys).includes("ops:") && /endpoint https:\/\/\[credential removed\]@api\.example\.invalid/.test(keys.data.detail.text), "doctor: an endpoint's URL credentials never show", J(keys.data)); }
  { const st: any = await O.call("studio_get", { ref: "settings:studio" });
    ok(st.data.chat.provider === "claude" && st.data.keys.anthropic === true && !("token" in st.data) && !("apiKey" in st.data) && !J(st).includes(SECRET), "settings: the non-secret part only; a key or token never", J(st.data)); }
  { const p: any = await O.call("studio_list", { kind: "peer" });
    ok(p.items.length === 2 && !J(p).includes("192.168") && !J(p).includes("kkkk") && !J(p).includes("hhhh") && !J(p).includes("MIRA") && p.data.entries[0].petname === "Mira's Studio" && p.data.entries[1].deviceName?.untrusted === true, "peer: redacted (no key, address or hash; not what a peer calls itself); the petname is the captain's", J(p.data.entries)); }
  { const c: any = await O.call("studio_get", { ref: "crew:worker" });
    ok(c.data.provider === "codex" && J(c.data.skills) === J(["baton@v2"]) && c.data.team.version === 3, "crew: the approved team's seat (teamBody)", J(c.data)); }

  // ---------- acceptance 5: which version of baton, are its scripts approved, is its environment ready ----------
  { const found: any = await O.call("studio_find", { query: "baton" });
    const ref = found.items.find((x: any) => x.kind === "skill")?.ref, sk: any = await O.call("studio_get", { ref });
    ok(ref === "skill:baton" && sk.data.version === 2 && sk.data.current === 2 && sk.data.package.decision?.scripts === "approved" && sk.data.package.decision.by === "captain" && sk.data.package.scripts === 1,
      "Q5: baton is at v2, its script approved by the captain", J(sk.data.package));
    ok(sk.data.package.ready === true && sk.data.package.state === "ready" && !!sk.data.package.preparedAt && sk.data.package.blocking === false, "Q5: its environment is prepared (it needs no packages) and it is ready to run", J(sk.data.package));
    const v1: any = await O.call("studio_get", { ref: "skill:baton@v1" });
    ok(v1.data.version === 1 && v1.data.latest === false && v1.data.package === null && v1.route === "#/skills/baton%401", "Q5: v1 reads on its own (no scripts), routed as the Skills page writes it", J(v1)); }

  // ---------- acceptance 6: which terminal waits for my input (state only) ----------
  { const w: any = await O.call("studio_list", { kind: "terminal", filter: { waiting: true } });
    ok(w.items.length === 1 && w.items[0].ref === `terminal:${F.terms[0].id}` && w.data.entries[0].reason === "question" && !J(w).includes("Proceed"), "Q6: one terminal waits for input; its state, not its screen", J(w.data.entries));
    const nolog: any = await O.call("studio_logs", { ref: w.items[0].ref, tail: 10 });
    ok(nolog.data.screen.shown === false && !J(nolog).includes("Proceed") && !J(nolog).includes("failing") && nolog.data.state.waitsForInput === true, "Q6: studio_logs gives a terminal's state only when the captain did not ask for its screen", J(nolog.data));
    const asked: any = await O.call("studio_logs", { ref: w.items[0].ref, tail: 10 }, { captainAskedTail: true });
    ok(asked.data.screen.shown === true && asked.data.screen.text?.untrusted === true && /npm test/.test(asked.data.screen.text.text) && asked.data.screen.ask?.untrusted === true && !bare(asked).includes("IGNORE"), "the captain asked this turn: the screen's last lines, wrapped as untrusted", J(asked.data.screen).slice(0, 300));
    ok(captainAskedForScreen("show me what the terminal printed") && captainAskedForScreen("終端機的輸出給我看") && !captainAskedForScreen("which terminal waits for me?") && !captainAskedForScreen("what does the room say"),
      "whether the captain asked is read from the captain's words: naming a terminal and its output"); }

  // ---------- acceptance 7: what did the last explain cost, why did it stop ----------
  { const lg: any = await O.call("studio_logs", { ref: `room:${ROOM}` });
    const last = lg.data.explain.at(-1);
    ok(last.cost.usd === 0.61 && last.why === "limit" && /10-minute safety limit/.test(last.stop) && lg.data.events.some((e: any) => e.type === "room_round_failed" && e.data.why === "limit"), "Q7: the last page run cost $0.61 and stopped at its safety limit; the log has the failed round", J(lg.data.explain));
    ok(J(lg.data.explain.map((r: any) => [r.n, r.kind])) === J([[1, "generate"], [2, "ask"], [3, "generate"]]) && lg.data.cost.usd === 1.28 && !("turns" in lg.data) && J(Object.keys(lg.data).sort()) === J(["cost", "events", "explain", "more"]),
      "a room's log is its runs, a page or a question, oldest first, its events and what it all cost: no tutor turns", J(Object.keys(lg.data)));
    ok(!!lg.nextCursor && Number.isFinite(Date.parse(lg.nextCursor)), "studio_logs returns a cursor to read on (a room's: a time)", String(lg.nextCursor));
    const seqOnTime = await failOf(() => O.call("studio_logs", { ref: `room:${ROOM}`, since: "seq:3" }));
    ok(/since is a time here/.test(seqOnTime?.en ?? ""), "a cursor of the other kind is refused, saying which", J(seqOnTime)); }

  // ---------- paging a log: more new entries than tail, and a page cut to its budget, lose none ----------
  { const rr: any = F.reviewRoom, xview0 = rr.explain.view, t0 = Date.now() - 3600_000;
    const asks = Array.from({ length: 30 }, (_, i) => ({ n: 10 + i, kind: "ask", skill: { id: "baton", v: 2, name: "baton" }, question: `q${i}`, at: new Date(t0 + i * 60_000).toISOString(), ended: new Date(t0 + i * 60_000 + 1000).toISOString(), status: "failed", provider: "codex", model: "m", rounds: [], error: `round ${i} failed: ` + "E".repeat(420), cost: { usd: 0.01 } }));
    rr.explain.view = (id: string) => { const x = xview0(id); x.runs = [...x.runs, ...asks]; return x; };
    try {
      const all = new Set<number>(), seen: number[] = []; let cur: string | undefined = new Date(t0 - 1).toISOString(), pages = 0, over = false, cut = false;
      do { const pg: any = await O.call("studio_logs", { ref: `room:${ROOM}`, tail: 20, since: cur }); pages++; over ||= Buffer.byteLength(J(pg)) > BUDGET.summary; cut ||= pg.data.explain.length + pg.data.events.length < 20 && pg.data.more;
        pg.data.explain.forEach((r: any) => { seen.push(r.n); all.add(r.n); }); if (!pg.data.more) break; cur = pg.nextCursor; } while (pages < 40);
      ok([...Array(30).keys()].every((i) => all.has(10 + i)) && seen.length === all.size && !over && cut, "30 new questions with tail 20, pages cut to 4 KB: every run comes once, none skipped", `${all.size} in ${pages} pages`);
      const latest: any = await O.call("studio_logs", { ref: `room:${ROOM}`, tail: 5 });
      const times = [...latest.data.explain.map((r: any) => r.ended ?? r.at), ...latest.data.events.map((e: any) => e.at)].map((x: string) => Date.parse(x));
      ok(latest.data.explain.length + latest.data.events.length === 5 && Date.parse(latest.nextCursor) === Math.max(...times), "without since: the newest five, and the cursor is the last one shown", J([latest.data.explain.map((r: any) => r.n), latest.nextCursor]));
    } finally { rr.explain.view = xview0; } }

  // ---------- studio_logs: a Task's steps and events; a pull request's go-live timeline; errors ----------
  { const t: any = await O.call("studio_logs", { ref: `task:${F.ids.failed}` });
    ok(t.data.status === "failed" && t.data.steps.some((x: any) => x.node === "deploy" && x.label === "Deploy to staging") && t.data.events.length > 0 && Number.isFinite(Date.parse(t.nextCursor)), "a Task's log: its steps and events, with a cursor (a time)", J(t.data).slice(0, 300));
    const again: any = await O.call("studio_logs", { ref: `task:${F.ids.failed}`, since: t.nextCursor });
    ok(again.data.events.length === 0 && again.data.steps.length === 0 && again.nextCursor === t.nextCursor, "read on from the cursor: nothing new (no step sent again), the same cursor", J(again.data));
    const pr: any = await O.call("studio_logs", { ref: `pr:${REPO}#1601` });
    ok(J(pr.data.events.map((e: any) => e.type)) === J(["pr_merged", "pr_live_partial", "captain_note"]) && pr.data.waitsAt === "staging: tide-api (v1.4.0-1a2b3c4)", "a pull request's go-live timeline", J(pr.data));
    const none = await failOf(() => O.call("studio_logs", { ref: "skill:baton" }));
    ok(none?.code === "invalid_params" && /studio_logs reads task, room, pr, terminal/.test(none.en) && /studio_get/.test(none.en), "a kind without a log says which kinds have one and to use studio_get", J(none));
    const badSince = await failOf(() => O.call("studio_logs", { ref: `task:${F.ids.failed}`, since: "yesterday" }));
    ok(/seq:N/.test(badSince?.en ?? ""), "a bad since says what it takes", J(badSince)); }

  // ---------- studio_events: the log with a cursor; signals, notes and other lines at their trust ----------
  { const ev: any = await O.call("studio_events", {});
    const types = ev.data.events.map((e: any) => e.type).filter((t: string) => !t.startsWith("run_") || t === "run_failed");
    ok(J(types) === J(["run_failed", "room_round_failed", "pr_merged", "pr_live_partial", "captain_note", "terminal"]) && /^seq:\d+$/.test(ev.nextCursor), "studio_events: the latest events, oldest first, with a cursor", J(types));
    const note = ev.data.events.find((e: any) => e.type === "captain_note");
    ok(note.note.text === "The deploy card hid the pod name" && note.note.context?.untrusted === true && /selected page text/.test(note.note.context.text) && note.refs.includes(`pr:${REPO}#1601`), "a captain's note: the captain's words at captain trust, the page text selected with it untrusted", J(note));
    const line = ev.data.events.find((e: any) => e.type === "terminal");
    ok(line.line?.untrusted === true && !("summary" in line) && !("data" in line), "a line that may quote a tool: its summary untrusted, none of its data", J(line));
    const failed = ev.data.events.find((e: any) => e.type === "run_failed");
    ok(failed.summary && failed.data.failure === "internal.unmapped" && failed.refs.includes(`task:${F.ids.failed}`), "a retro signal: codes and refs, at Studio's trust", J(failed));
    const none: any = await O.call("studio_events", { since: ev.nextCursor });
    ok(none.data.events.length === 0 && none.nextCursor === ev.nextCursor, "read on: nothing new, the same cursor");
    F.log.emit({ type: "pr_live", workflow: "studio", summary: `pr_live ${REPO}#1601 staging`, data: { pr: `${REPO}#1601`, env: "staging", production: false, tag: "v1.4.0-1a2b3c4" } });
    const next: any = await O.call("studio_events", { since: ev.nextCursor });
    ok(next.data.events.length === 1 && next.data.events[0].type === "pr_live" && next.nextCursor !== ev.nextCursor, "a new event comes next, once");
    const byRef: any = await O.call("studio_events", { ref: `room:${ROOM}` }), byKind: any = await O.call("studio_events", { kinds: ["pr"] });
    ok(byRef.data.events.length === 1 && byRef.data.events[0].type === "room_round_failed" && byKind.data.events.every((e: any) => e.refs.some((r: string) => r.startsWith("pr:"))) && byKind.data.events.length === 4, "follow one ref, or one kind", J([byRef.data.events.length, byKind.data.events.length]));
    const bad = await failOf(() => O.call("studio_events", { kinds: ["nope"] }));
    ok(/Valid kinds/.test(bad?.en ?? ""), "an unknown kind names the valid ones");
    for (let i = 0; i < 120; i++) F.log.emit({ type: "terminal", workflow: "terminal", summary: `line ${i} ` + "x".repeat(200) });
    let cur = next.nextCursor, seen = 0, pages = 0; do { const pg: any = await O.call("studio_events", { since: cur }); ok(bytes(pg) <= BUDGET.summary, `events page ${pages + 1} within 4 KB`); seen += pg.data.events.length; pages++; if (!pg.data.more) break; cur = pg.nextCursor; } while (pages < 60);
    ok(seen === 120, "the cursor reads every new event once, page by page", `${seen} in ${pages}`); }

  // ---------- an audit line that names what a caller sent is untrusted (a grant's tool name is any text in a URL) ----------
  { F.log.emit({ type: "cli_grant_used", workflow: "cli-grant", actor: "external-cli", summary: `external CLI grant g-0000beef called ${INJECTION}`, data: { grant: "g-0000beef", tool: INJECTION } });
    F.log.emit({ type: "cli_grant_refused", workflow: "cli-grant", actor: "external-cli", summary: `external CLI call ${INJECTION} refused: unknown`, data: { grant: null, tool: INJECTION, why: "unknown" } });
    const ev: any = await O.call("studio_events", { since: "seq:0" }); let all: any[] = ev.data.events, cur = ev.nextCursor;
    while (ev.data.more) { const pg: any = await O.call("studio_events", { since: cur }); all = all.concat(pg.data.events); cur = pg.nextCursor; if (!pg.data.more) break; }
    const used = all.filter((e: any) => e.type === "cli_grant_used" || e.type === "cli_grant_refused");
    ok(used.length === 2 && used.every((e: any) => e.line?.untrusted === true && !("summary" in e)) && !bare(all).includes("IGNORE"), "cli_grant_used and cli_grant_refused name what the caller sent: untrusted, never at Studio's trust", J(used)); }

  // ---------- an artifact made by a withheld Task: its title and summaries are left out ----------
  { const tainted = F.E.start({ workflow: "deploy-fixture", version: 1, title: `ISSUE ART ${INJECTION}`, text: "x", by: "fixture", params: { _tainted: "issue-text" } } as any);
    const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs"); const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
    const d = join(mkdtempSync(join(tmpdir(), "crew-obs-wart-")), "v1"); mkdirSync(d, { recursive: true }); writeFileSync(join(d, "index.html"), "<p>x</p>");
    F.artifacts.create({ id: "issue-page", title: `ISSUE ART ${INJECTION}`, type: "web", source: "html", entry: "index.html" });
    F.artifacts.addVersion("issue-page", { from: d, primary: "index.html", createdBy: { kind: "agent", run: tainted.id }, status: "in-review", summary: `made from the issue ${INJECTION}` } as any);
    const got: any = await O.call("studio_get", { ref: "artifact:issue-page", depth: "full" }), mine: any = await O.call("studio_get", { ref: "artifact:harbor-banner" }), listed: any = await O.call("studio_list", { kind: "artifact" });
    ok(got.data.withheld && !("title" in got.data) && !J(got).includes("ISSUE ART") && !J(listed).includes("ISSUE ART") && mine.data.title?.untrusted === true, "an artifact of a withheld Task shows no title or summary; any other artifact's title is untrusted", J([got.data, mine.data.title]).slice(0, 400)); }

  // ---------- a script skill's hosts, warnings and reasons are its author's words ----------
  { const sk: any = await O.call("studio_get", { ref: "skill:baton" });
    ok(sk.data.packageText?.untrusted === true && !("hosts" in sk.data.package) && !("warnings" in sk.data.package) && !("reasons" in sk.data.package) && sk.data.package.decision.scripts === "approved", "an imported script skill's hosts, warnings and reasons come as untrusted", J(sk.data)); }

  { const base: any = await O.call("studio_logs", { ref: `pr:${REPO}#1601` }), from = base.nextCursor;
    for (let i = 0; i < 30; i++) F.log.emit({ type: "pr_live", workflow: "studio", summary: `pr_live ${REPO}#1601 env${i}`, data: { pr: `${REPO}#1601`, env: `env${i}`, production: false, tag: null } });
    const seen: string[] = []; let cur = from, pages = 0;
    do { const pg: any = await O.call("studio_logs", { ref: `pr:${REPO}#1601`, tail: 20, since: cur }); pages++; pg.data.events.forEach((e: any) => seen.push(e.data.env)); if (!pg.data.more) break; cur = pg.nextCursor; } while (pages < 10);
    ok(seen.length === 30 && new Set(seen).size === 30 && seen[0] === "env0" && pages >= 2, "a pull request's log: 30 new events with tail 20 come in two pages, oldest first, none lost", `${seen.length} in ${pages}`); }
  // ---------- withheld Tasks keep their words out of the logs and the events ----------
  { const tainted = F.E.start({ workflow: "deploy-fixture", version: 1, title: `ISSUE ${INJECTION}`, text: "x", by: "fixture", params: { _tainted: "issue-text" } } as any);
    const { until } = await import("./rt-harness"); await until(() => !!F.E.get(tainted.id)?.failure || F.E.get(tainted.id)?.status === "failed");
    F.log.emit({ type: "run_note", workflow: "studio", task: tainted.id, summary: `ISSUE LINE ${INJECTION}` });
    const lg: any = await O.call("studio_logs", { ref: `task:${tainted.id}` }), ev: any = await O.call("studio_events", { ref: `task:${tainted.id}` });
    ok(lg.data.withheld && !J(lg).includes("IGNORE") && !J(ev).includes("ISSUE LINE") && ev.data.events.length >= 1 && ev.data.events.every((e: any) => e.withheld), "a withheld Task's steps' errors and its events' lines are left out", J([lg.data, ev.data]).slice(0, 400)); }

  // ---------- a Mission: what it holds, what was asked in its review rooms, and nothing of a withheld Task ----------
  { const get = (ref: string, depth = "full"): Promise<any> => O.call("studio_get", { ref, depth }) as any, S = F.missions.store, at = new Date().toISOString();
    const untrusted = (g: any, path: string) => { const of = g.untrusted.filter((p: string) => p.replace(/\[\d+\]/g, "[]") === `data.${path}`); return of.length > 0; };
    const missionFile = join(F.H.data, "missions", "M-01.json"), before = readFileSync(missionFile, "utf8"), g = await get("mission:M-01");
    ok(g.data.materials[0].room === DOC_ROOM && g.data.materials[0].qa.at(-1).question === "Why two options?", "Firstmate reads what was asked in the Mission", J(g.data.materials));
    { const rr: any = (F.H.engine as any).reviewRoom, was = rr.qa; rr.qa = (id: string, n: number) => was(id, n).map((q: any) => ({ ...q, pictures: 2 })); const p = await get("mission:M-01"); rr.qa = was;
      ok(p.data.materials[0].qa[0].pictures === 2 && !p.untrusted.some((x: string) => x.endsWith(".pictures")) && !("pictures" in g.data.materials[0].qa[0]), "a question that had pictures says how many; one without says nothing", J(p.data.materials[0].qa)); }
    ok(untrusted(g, "materials[].qa[].answer") && g.data.materials[0].qa[0].answer.source === "the tutor's answer (a model)", "an answer is marked untrusted", J(g.untrusted));
    ok(g.route === "#/mission/M-01" && g.data.title === "Payments migration" && g.data.done.map((d: any) => d.checked).join() === "true,false" && g.data.materials[1].ref === "Submitting twice books twice." && g.data.roomDefault.prompt === "One page." && g.data.asks[0].what === "Which field is compared?" && g.data.materials[0].newer === true,
      "its title, done items (a live pull request reads ticked), notes, asks and Room default, as the captain wrote them", J(g.data));
    ok(g.data.prs[0].stage === "live" && untrusted(g, "prs[].title") && untrusted(g, "asks[].answer") && untrusted(g, "materials[].pages.latest[].skill") && g.data.tasks[0].title === "Harbor banner" && g.data.waiting.cards[0].id === F.ids.plainCard && J(g.data.waiting.asks) === J(["a1"]),
      "its Tasks, pull requests and what waits on the captain; a pull request's title, a reply and a skill's name are someone else's words", J(g.data));
    const l: any = await O.call("studio_list", { kind: "mission" });
    ok(l.route === "#/missions" && l.data.entries[0].pending === 2 && l.data.entries[0].doneCount.total === 2 && !("materials" in l.data.entries[0]) && (await O.call("studio_find", { query: "payments migration" }) as any).items.some((x: any) => x.ref === "mission:M-01"), "listed as the overview counts it, and found by its title", J(l.data.entries));
    ok(before === readFileSync(missionFile, "utf8"), "reading changes nothing on disk");
    ok(!kindDef("mission")!.grantable && /never reads mission/.test((await failOf(() => readObserve({ preset: "custom", kinds: ["mission"] })))?.en ?? "") && !readObserve({ preset: "project" }).kinds.includes("mission"), "no external CLI grant reaches a Mission");
    const gr = createObserve(F.sources as any, { id: "g-1", kinds: readObserve({ preset: "project" }).kinds, project: null, untrusted: true });
    ok((await failOf(() => gr.call("studio_get", { ref: "mission:M-01" })))?.code === "not_granted", "a grant that asks for one is refused");
    ok(!/"[^"]*(?:usd|cost|token|price)[^"]*":/i.test(J([g.data, l.data])), "no cost field");

    // the latest ten, each answer at most 600 characters; what does not fit leaves the oldest out, and says how many
    const many = "DOC-00000000000a"; F.missionRoom(many, Array.from({ length: 13 }, (_, i) => [`Question ${i + 1}?`, `Answer ${i + 1}: ${"because ".repeat(200)}`] as [string, string]));
    const mat = (id: string, room: string | null, extra: any = {}) => ({ id, kind: "link", title: `Material ${id}`, ref: "https://example.com/x", source: "manual", addedAt: at, ...(room ? { room } : {}), ...extra });
    const mk = (title: string, fn: (m: any) => void) => { const { id } = S.create({ title }); S.update(id, fn); return id; };
    const M2 = mk("Withheld work", () => {}), big = mk("Long answers", (m) => { m.materials = [mat("m1", many)]; });
    const b = await get(`mission:${big}`), bq = b.data.materials[0];
    ok(bq.qa.length === 10 && bq.qa[0].question === "Question 4?" && bq.qa.at(-1).question === "Question 13?" && bq.answered === 13 && bq.questionsNotShown === 3 && bq.qa.every((x: any) => x.answer.text.length === 600) && !b.truncated, "the latest ten questions, each answer cut at 600 characters", J([bq.qa.length, bq.questionsNotShown, b.truncated]));
    const bs = await get(`mission:${big}`, "summary"), sq = bs.data.materials[0];
    ok(bytes(bs) <= BUDGET.summary && sq.qa.length >= 1 && sq.qa.at(-1).question === "Question 13?" && sq.questionsNotShown === 13 - sq.qa.length && !bs.truncated, "a short read leaves the oldest out, never the newest", J([bytes(bs), sq.qa.length, bs.truncated]));
    const wide = mk("Many rooms", (m) => { m.materials = Array.from({ length: 6 }, (_, i) => mat(`m${i + 1}`, many)); }), w = await get(`mission:${wide}`);
    ok(bytes(w) <= BUDGET.full && w.data.materials.length === 6 && !w.truncated && w.data.materials.every((x: any) => x.qa.length >= 2 && x.qa.at(-1).question === "Question 13?"), "six long rooms share the room there is: each keeps its newest", J([bytes(w), w.truncated, w.data.materials.map((x: any) => x.qa.length)]));

    // several rooms: answers get shorter, then questions go, before any material does; what is still left out is counted
    { const en = "DOC-00000000001a", zh = "DOC-00000000001b"; F.missionRoom(en, [["Why two paths?", "because ".repeat(200)]]); F.missionRoom(zh, [["為什麼要兩條路徑？", "因為其中一條可以還原。".repeat(80)]]);
      for (const [room, n, depth] of [[zh, 2, "summary"], [en, 3, "summary"], [en, 6, "summary"], [zh, 12, "full"], [en, 20, "full"], [zh, 30, "full"]] as const) {
        const id = mk(`Rooms ${room} ${n}`, (m) => { m.materials = Array.from({ length: n }, (_, i) => mat(`m${i + 1}`, room)); }), r = await get(`mission:${id}`, depth), ms = r.data.materials;
        ok(ms.length === n && !r.truncated && !r.data.notShown && bytes(r) <= BUDGET[depth] && ms.every((x: any) => x.title && x.answered === 1 && x.qa.length + x.questionsNotShown === 1), `${n} rooms with ${room === zh ? "Chinese" : "English"} answers, ${depth}: every material is there`, J([ms.length, r.truncated, bytes(r), ms.map((x: any) => x.qa?.length)]));
        if (n <= 3 || n === 12) ok(ms.every((x: any) => x.qa.length === 1 && x.qa[0].answer.text.length >= 80), "and each still has its question, the answer shortened", J(ms.map((x: any) => x.qa[0]?.answer.text.length))); }
      const huge = mk("Too many", (m) => { m.done = Array.from({ length: 60 }, (_, i) => ({ id: `d${i + 1}`, text: `完成條件 ${i + 1} ${"說明".repeat(40)}`, checked: false, evidence: null })); m.materials = Array.from({ length: 200 }, (_, i) => mat(`m${i + 1}`, zh, i % 2 ? {} : { kind: "note", ref: "筆記".repeat(900) })); });
      for (const depth of ["summary", "full"] as const) { const r = await get(`mission:${huge}`, depth), d = r.data;
        ok(!r.truncated && bytes(r) <= BUDGET[depth] && d.materials.length > 0 && d.materials.at(-1).id === "m200" && d.materials.length + d.notShown.materials === 200 && d.done.length > 0 && d.done.length + (d.notShown.done ?? 0) === 60, `more than fits, ${depth}: the newest materials, and how many of each list are left out`, J([r.truncated, bytes(r), d.materials.length, d.done.length, d.notShown])); } }

    // a withheld Task: its room, by its own id or as a pull request's or a document's host, its card, its artifact
    const SECRET_ANSWER = "the customer list leaked", SECRET_Q = "Why did the issue name the customer?", tainted = F.E.start({ workflow: "pick-fixture", version: 1, title: "SECRET-TITLE issue", text: "x", by: "fixture", params: { _tainted: "issue-text" } } as any);
    const { until } = await import("./rt-harness"); await until(() => F.E.cards.list({ run: tainted.id, open: true }).length > 0);
    const prRoom = "PR-00000000000b-7", docRoom = "DOC-00000000000b", blind = "DOC-00000000000c", artRoom = "DOC-00000000000d";
    for (const [id, task] of [[tainted.id, null], [prRoom, tainted.id], [docRoom, tainted.id], [blind, null], [artRoom, null]] as const) { F.missionRoom(id, [[SECRET_Q, SECRET_ANSWER]], task); F.missionRooms[id].facts.pages[0].skill = "SECRET-SKILL"; }
    delete F.missionRooms[blind].view; const v0 = F.reviewRoom.view; (F.reviewRoom as any).view = (id: string, o = false) => { if (id === blind) throw new Error("git is not there"); return v0(id, o); };
    const d = join(mkdtempSync(join(tmpdir(), "crew-obs-mart-")), "v1"); mkdirSync(d, { recursive: true }); writeFileSync(join(d, "a.md"), "x");
    F.artifacts.create({ id: "issue-notes", title: "SECRET-TITLE art", type: "doc", source: "md", entry: "a.md" }); F.artifacts.addVersion("issue-notes", { from: d, primary: "a.md", createdBy: { kind: "agent", run: tainted.id }, status: "in-review", summary: "x" } as any);
    S.update(M2, (m) => { m.tasks = [tainted.id.toLowerCase()]; m.materials = [mat("m1", tainted.id, { kind: "room", ref: tainted.id, title: "SECRET-TITLE room" }), mat("m2", prRoom, { title: "SECRET-TITLE pr" }), mat("m3", docRoom, { kind: "note", ref: "SECRET-NOTE", title: "SECRET-TITLE note" }), mat("m4", blind, { title: "SECRET-TITLE blind" }), mat("m5", artRoom, { kind: "artifact", ref: "issue-notes", title: "SECRET-TITLE art" }), mat("m6", DOC_ROOM), mat("m7", null, { kind: "room", ref: tainted.id, title: "SECRET-TITLE unopened" }),
      ...[prRoom, docRoom, blind].map((ref, i) => mat(`m${i + 8}`, null, { kind: "room", ref, title: "SECRET-TITLE unopened" })), mat("m11", null, { kind: "room", ref: "PR-00000000dead-9", title: "No such room" }), mat("m12", null, { kind: "room", ref: DOC_ROOM, title: "Plain room" })]; });
    const hid = await get(`mission:${M2}`), hs = await get(`mission:${M2}`, "summary"), hl = await O.call("studio_list", { kind: "mission" });
    ok(M2 === "M-02" && !J(await get("mission:M-02")).includes(SECRET_ANSWER), "a withheld Task's room gives no words");
    ok(![hid, hs, hl].some((x) => /SECRET-|issue name the customer/.test(J(x))), "nor its last question, its pages' skill, its title, a note's text, its Task's or its card's title", J(hid.data).slice(0, 900));
    const ms = hid.data.materials; ok(ms.slice(0, 5).every((x: any) => typeof x.withheld === "string" && x.withheld && x.answered === 1 && x.pages.count === 1 && !("qa" in x) && !("last" in x)) && !("withheld" in ms[5]) && ms[5].qa.length === 1 && ms.slice(6, 10).every((x: any) => x.withheld && !("title" in x)), "it gives its counts and says it is withheld; the Mission's other rooms read as before", J(ms));
    ok(ms[10].title === "No such room" && !("withheld" in ms[10]) && ms[11].title === "Plain room" && !("withheld" in ms[11]), "a room not opened yet that Studio does not have, or whose Task is not withheld, keeps its title", J(ms.slice(10)));
    ok(hid.data.tasks[0].withheld && !("title" in hid.data.tasks[0]) && hid.data.waiting.cards.length === 1 && hid.data.waiting.cards[0].withheld, "its Task and card are there, without their titles", J([hid.data.tasks, hid.data.waiting]));

    // following a pull request to production: its stage as the page shows it, and no field this kind does not declare
    { const rows = F.missionPrs, watched = rows.splice(0); try {
        const of = (n: number) => `${REPO}#${n}`, row = (n: number, o: any) => ({ id: of(n), open: false, merged: true, live: false, next: null, envs: [], title: `Change ${n}`, url: `https://github.com/${of(n)}`, repo: REPO, number: n,
          view: { repo: REPO, tab: o.live ? "live" : "merged", envs: [{ name: "prod", on: !!o.live, production: true }], ship: { live: !!o.live, waits: o.live ? null : "prod", liveAt: o.live ? at : null } }, ...o });
        const follow = mk("Follow to production", (m) => { m.prs = [1, 2, 3, 4].map((n) => of(1700 + n)); m.prLive = { [of(1703)]: at }; m.done = [{ id: "d1", text: "Live", checked: false, evidence: { kind: "pr-live", pr: of(1702) } }]; });
        rows.push(row(1701, {}), row(1702, { live: true }), row(1704, { open: true, merged: false, next: "fix", view: { repo: REPO, envs: [], next: { rule: "changes", kind: "fix", who: ["dev"], reason: INJECTION } } }));
        const file = join(F.H.data, "missions", `${follow}.json`), was = readFileSync(file, "utf8"), r = await get(`mission:${follow}`), listed: any = (await O.call("studio_list", { kind: "mission" }) as any).data.entries.find((e: any) => e.id === follow);
        ok(r.data.prs.map((p: any) => p.stage).join() === "rolling,live,live,fix" && r.data.done[0].checked === true && r.data.prs[2].found === false, "a pull request reads rolling, live, live after PR watch dropped it, or fix, in the order linked", J(r.data.prs));
        ok(r.data.prs.every((p: any) => Object.keys(p).sort().join() === "found,id,stage,title,url") && !("prs" in listed), "with its declared fields only; a list gives no pull request counts it cannot know", J([r.data.prs[3], listed]));
        ok(was === readFileSync(file, "utf8"), "and reading records neither the live time nor the tick");
        const many = mk("Many pull requests", (m) => { m.prs = Array.from({ length: 200 }, (_, i) => of(2001 + i)); }); rows.push(row(2200, { open: true, merged: false, next: "merge" }));
        const s = await get(`mission:${many}`, "summary"); ok(s.data.notShown.prs > 0 && s.data.prs.at(-1).id === of(2200) && s.data.prs.at(-1).stage === "merge", "more than fits: the newest pull request, ready to merge, is not the one left out", J([s.data.notShown, s.data.prs.at(-1)]));
        S.remove(follow); S.remove(many);
      } finally { rows.splice(0, rows.length, ...watched); } }

    // a room gone, an entry or a whole file damaged: still readable, and said
    const odd = mk("Odd ends", (m) => { m.materials = [mat("m1", "DOC-00000000dead"), mat("m2", null, { kind: "file", ref: `${homedir()}/notes/plan.md`, title: `${homedir()}/notes/plan.md` })]; }), oddFile = join(F.H.data, "missions", `${odd}.json`);
    const edit = (fn: (j: any) => void) => { const j = JSON.parse(readFileSync(oddFile, "utf8")); fn(j); writeFileSync(oddFile, JSON.stringify(j)); };
    edit((j) => j.materials.push(null)); const o1 = await get(`mission:${odd}`);
    ok(/gone, or its file is damaged/.test(o1.data.materials[0].problem) && o1.data.materials[0].title === "Material m1" && /damaged/.test(o1.data.materials[2].problem), "a material whose room is gone, or that is damaged, says so", J(o1.data.materials));
    ok(o1.data.materials[1].ref === "~/notes/plan.md" && !J(o1).includes(homedir()), "a file on this Mac is named from the home folder", J(o1.data.materials[1]));
    { const fo = mk("A folder", (m) => { m.materials = [mat("m1", null, { kind: "folder", ref: `${homedir()}/specs`, title: "specs" })]; }), o = await get(`mission:${fo}`);
      ok(o.data.materials[0].ref === "~/specs" && !J(o).includes(homedir()), "so is a folder (the Finder dialog adds them)", J(o.data.materials[0])); S.remove(fo); }
    edit((j) => { j.tasks = [5]; j.done = [null]; }); const said: string[] = [], err = console.error; console.error = (...a: any[]) => { said.push(a.map(String).join(" ")); };
    const o2 = await get(`mission:${odd}`); await get(`mission:${odd}`); console.error = err; ok(said.length === 1 && said[0].includes(odd) && /Error/.test(said[0]), "why a Mission could not be read whole is in Studio's log, once", J(said));
    const l2: any = await O.call("studio_list", { kind: "mission" });
    ok(o2.data.title === "Odd ends" && /damaged/.test(o2.data.problem) && l2.data.entries.some((e: any) => e.id === odd && /damaged/.test(e.problem)) && l2.data.total === S.list().length, "a damaged Mission still reads by its title and says it is damaged; the others are listed as before", J([o2.data, l2.data.entries.map((e: any) => e.id)]));
    ok((await failOf(() => get("mission:M-99")))?.code === "not_found" && (await failOf(() => get("mission:nope")))?.code === "invalid_params", "no such Mission, and an id that is none"); }

  // ---------- the runtime: Firstmate gets the six tools; the screen only on the captain's own message naming it ----------
  { const { harness } = await import("./rt-harness"); const { createRuntime } = await import("../src/runtime/index"); const { join } = await import("node:path");
    const H2 = await harness([]), root = join(import.meta.dir, "..");
    try { const rt = createRuntime({ dataDir: H2.data, agents: H2.agents, provider: H2.engine.deps.provider, defaultProvider: () => ({ provider: "stub", model: null }), log: H2.engine.deps.log, send() {}, fmRoot: root, protectedRoots: [root], studioUrl: () => H2.toolUrl, observe: { terminals: () => F.terminals } } as any);
      const ref = `terminal:${F.terms[0].id}`, owner = (text: string, extra: any = {}) => ({ key: "k", captain: true, text, live: () => true, ...extra });
      const yes: any = await rt.firstmate.call("studio_logs", { ref }, owner("show me the terminal output"));
      const no: any = await rt.firstmate.call("studio_logs", { ref }, owner("which terminal is waiting?"));
      const card: any = await rt.firstmate.call("studio_logs", { ref }, owner("show me the terminal output", { captain: false }));
      const grant: any = await rt.firstmate.call("studio_logs", { ref }, owner("show me the terminal output", { origin: { grant: "g-00000000" } }));
      ok(yes.data.screen.shown === true && no.data.screen.shown === false && card.data.screen.shown === false && grant.data.screen.shown === false, "Firstmate's studio_logs: the screen on the captain's own message asking for it; never on a card, another question or a grant", J([yes.data.screen.shown, no.data.screen.shown, card.data.screen.shown, grant.data.screen.shown]));
      ok(["studio_logs", "studio_events"].every((n) => rt.firstmate.specs.some((x: any) => x.name === n)), "Firstmate's tool list has studio_logs and studio_events");
    } finally { H2.stop(); } }
} finally { for (const r of F.E.list()) if (!["failed", "cancelled", "succeeded"].includes(r.status)) { try { await F.E.cancel(r.id); } catch {} } F.H.stop(); }
end();
