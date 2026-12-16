import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// The Mission's lead agent and its workflow Tasks as sandbox panes (src/terminals.ts, src/terminal-missions.ts,
// src/mission-lead.ts; docs/units/web-terminal.md "The Mission's lead agent" and "Workflow rounds"), on temporary data
// with a stand-in `claude` (a shell script: it records its arguments and prints Task(...) lines; no model is called, and
// HOME is a temporary folder, so nothing reaches the real ~/.claude or ~/.codex):
//   POST /api/terminals/lead {mission}: one terminal, no confirmation step: Claude Code with --model opus and the brief,
//   under the Mission, role "lead", in the first folder the Mission knows; a second start answers the running lead
//   (existing) and starts nothing; once it ended, the next start is a new lead; the model asked for (Settings) is used,
//   one that is no model name is refused; a Mission with no folder is refused; a phone and a script are refused;
//   the brief: goal, Done when, repositories, folders, pull requests, materials by reference (ids, titles the captain gave,
//   paths, links), never a note's text; every `crew-studio` command it names is a command of src/cli.ts;
//   a lead is never filed under another Mission; its record keeps the role, and Restart starts it the same way;
//   the Mission's workflow Tasks: GET /api/terminals lists each Task with an agent round as a sandbox (run, node, round,
//   its pull request, live), a phone without the worktree path; "Take over in Terminal" ({mission, round}) opens a shell in
//   that Task's worktree, under the Mission; a Task of another Mission, or one with no worktree, is refused.
//      bun tests/mission-lead.ts
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Terminals, terminalRoutes } from "../src/terminals";
import { missionPort, runInfoOf } from "../src/terminal-missions";
import { MissionStore, missionStart } from "../src/missions";
import { createMissionRoutes } from "../src/mission-routes";
import { BRIEF_COMMANDS, leadBrief, modelLabel } from "../src/mission-lead";
import { LOCAL, verbs } from "../src/cli";
import { checkedTempDir } from "./lib/git-hygiene.mjs";

let pass = 0, fail = 0;
const ok = (v: unknown, n: string, extra = "") => { if (v) { pass++; console.log("  ok    " + n); } else { fail++; console.log(("  FAIL  " + n + " " + extra).trimEnd()); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => any, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await sleep(50); } return null; };

const root = realpathSync(mkdtempSync(join(tmpdir(), "crew-mission-lead-"))), home = join(root, "home"), data = join(root, "data"), bin = join(root, "bin");
for (const d of [home, data, bin, join(home, ".claude"), join(home, ".codex")]) mkdirSync(d, { recursive: true });
const ledger = join(root, "ledger"), notes = join(root, "notes"), wt = join(root, "wt-R-1");
for (const d of [ledger, notes, wt]) mkdirSync(d, { recursive: true });
// the stand-in Claude Code: its arguments into a file, then output shaped as the CLI draws a lead with its subagents
const argsOut = join(root, "claude-args.json");
writeFileSync(join(bin, "claude"), `#!/bin/sh\n: > "${argsOut}"\nfor a in "$@"; do printf '%s\\000' "$a" >> "${argsOut}"; done\n` +
  `printf '\\342\\234\\273 Lead agent ready\\n'\nprintf '\\342\\227\\217 Task(PR-1 Ledger schema \\302\\267 acme/ledger)\\n  \\342\\216\\277  Read(src/schema.sql)\\n'\nprintf '> '\nsleep 30\n`);
/** the stand-in's arguments, as it last received them */
const argsOf = () => { try { const t = readFileSync(argsOut, "utf8"); return t ? t.split("\0").slice(0, -1) : null; } catch { return null; } };
chmodSync(join(bin, "claude"), 0o755);
const before = { claude: JSON.stringify(require("node:fs").readdirSync(join(home, ".claude"))) };

const SECRET = "SECRET-NOTE-BODY the cut-over key is hunter2";
const store = new MissionStore(data), hooks = missionStart(store);
const m1 = store.create({ title: "Payments migration", goal: "Every payment writes to the new ledger", done: ["New ledger live", { text: "Old path removable", checked: true }] as any,
  prs: ["acme/ledger#212"], materials: [{ kind: "folder", ref: ledger, title: "ledger" }, { kind: "folder", ref: notes, title: "Cut-over notes" }, { kind: "note", ref: SECRET, title: "Cut-over finding" },
    { kind: "note", ref: "ANOTHER-NOTE-TEXT nobody titled this one" }, { kind: "link", ref: "https://example.com/spec", title: "Spec" }, { kind: "pr", ref: "acme/app#1408", title: "app#1408" }] as any });
const m2 = store.create({ title: "Search revamp" }); // knows no folder
const m3 = store.create({ title: "Docs site", materials: [{ kind: "folder", ref: notes, title: "notes" }] as any });
const routes = createMissionRoutes({ dataDir: data, session: "s", runs: () => [], openCards: () => [], prRows: () => [], rooms: () => null, skills: () => [], artifactDoc: () => null } as any);

// a real engine's Task, as a workflow started on the Mission keeps it (an own workflow with an agent round; the round is
// recorded and ends at the runner: no agent runs). runInfoOf reads it as the server does (src/server.ts)
const { createRuntime } = await import("../src/runtime");
const { Agents } = await import("../src/agent");
const { StudioLog } = await import("../src/rawlog");
const C = await import("../src/domain/crew");
const rdir = checkedTempDir("mission-lead-rt-");
const agents: any = new Agents(rdir, () => ""); agents.run = async () => { throw new Error("recorded, not run"); };
const cli = (id?: string, model?: string) => ({ id: id || "claude", model: model || "sonnet-5.5", sandboxNeeds: () => ({ reads: [], tmpEnv: [], hosts: [], home: () => ({}), login: () => ({ ok: true, env: {} }) }), start: () => { throw new Error("not run"); } });
const rt: any = createRuntime({ dataDir: rdir, agents, provider: cli, defaultProvider: () => ({ provider: "stub", model: null }), log: new StudioLog(join(rdir, "events")), send() {}, fmRoot: join(rdir, "fm"), readiness: false,
  missions: { usable: hooks.usable, prOf: hooks.prOf, onStarted: hooks.onStarted } } as any);
rt.engine.modes.deliver ??= { tools: () => [], system: () => "test", prompt: () => "test", after: () => "ok" };
const pin = (id: string) => ({ id, v: 1, sha256: createHash("sha256").update(readFileSync(join(import.meta.dir, "..", `packs/core/skills/${id}/SKILL.md`), "utf8")).digest("hex") });
const writer = "bundled:workflows/skills/v2/writer.md";
const own = rt.defs.createDrafted("own-cutover", { id: "draft", name: "Own cut-over", version: 1, roles: [{ id: "writer", label: "Writer", skill: writer, seat: "maker" }],
  nodes: [{ id: "build", kind: "agent", label: "Build", role: "writer", mode: "deliver", args: { format: "document" }, provider: "claude", model: "sonnet-5.5", x: 0, y: 0 }, { id: "done", kind: "hook", label: "Done", x: 1, y: 0 }],
  edges: [{ from: "build", to: "done" }] }, "captain", { schema: 1, source: "firstmate-draft", draft: "d-000000000003", revision: 1, definition: "z" });
new C.CrewStore(rdir).write({ schema: 1, members: { maker: { provider: "codex", model: "gpt-6.1-sol", effort: "high", skills: [pin("plain-writing")] } }, seats: {}, workflows: {} } as any, null, { by: "captain", via: "page" });
const wruns = async (body: any) => { const r = await rt.handle(new Request("http://x/api/wruns", { method: "POST", body: JSON.stringify(body) }), new URL("http://x/api/wruns"), { kind: "desktop" }, true); return { status: r.status, j: await r.json() }; };

const port = missionPort({ store, projects: () => [], home, page: (id) => routes.read(id), run: (id) => runInfoOf(rt.engine.get(id)) });
const mk = () => new Terminals({ dataDir: data, projects: () => [], missions: port, transcripts: false, shell: "/bin/sh", env: { PATH: `${bin}:/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin`, HOME: home, SHELL: "/bin/sh" } });
let svc = mk();
const base = "http://127.0.0.1:4317", desk = { kind: "desktop" }, phone = { kind: "phone", device: { id: "d1" } };
const req = (method: string, path: string, body?: unknown, h: Record<string, string> = { origin: base, "sec-fetch-site": "same-origin" }) =>
  new Request(base + path, { method, headers: { "content-type": "application/json", ...h }, body: body === undefined ? undefined : JSON.stringify(body) });
const call = async (r: Request, who: any = desk, cookie = true) => { const res = (await terminalRoutes(svc, r, new URL(r.url), who, r.method !== "GET", cookie))!; return { status: res.status, j: await res.json().catch(() => null) as any }; };
const leads = (mid: string) => svc.list().filter((t) => t.role === "lead" && t.mission === mid);
try {
  // ---------- the brief ----------
  {
    const b = port.brief!(m1.id)!;
    ok(b.includes(`Mission ${m1.id}: Payments migration`) && b.includes("Goal: Every payment writes to the new ledger"), "the brief names the Mission and its goal", b.slice(0, 400));
    ok(b.includes("- [ ] New ledger live") && b.includes("- [x] Old path removable"), "and its Done when, ticked or not");
    ok(/Repositories: acme\/ledger, acme\/app/.test(b), "its repositories: the linked PR's and the PR material's", b.match(/Repositories:.*/)?.[0]);
    ok(b.includes(`- ${ledger}`) && b.includes(`- ${notes} (“Cut-over notes”)`), "its folders on this Mac, the first first", b.match(/Folders[\s\S]*?\n\n/)?.[0]);
    ok(/PR-1 acme\/ledger#212 · stage unknown/.test(b), "its pull requests, as a plan (PR-1 …) with each one's stage", b.match(/Pull requests[\s\S]*?\n\n/)?.[0]);
    ok(!b.includes("SECRET-NOTE-BODY") && !b.includes("hunter2") && !b.includes("ANOTHER-NOTE-TEXT"), "the brief carries no note's text", b);
    ok(/m3 note “Cut-over finding”: its text is not given here/.test(b) && /m4 note: its text is not given here/.test(b), "a note is named by its id (and the title the captain gave), never quoted");
    ok(b.includes("m5 link “Spec”: https://example.com/spec") && b.includes(`m1 folder “ledger”: ${ledger}`.replace("“ledger”", "“ledger”")) || b.includes(`m1 folder: ${ledger}`), "a link and a folder by reference: id, title, where it is");
    const named = [...b.matchAll(/`crew-studio(?: --grant <name>)? (\w+)/g)].map((x) => x[1]), cmds = new Set([...verbs(), ...LOCAL].map((v: any) => v.verb));
    ok(named.length >= 3 && named.every((c) => cmds.has(c)) && BRIEF_COMMANDS.every((c) => cmds.has(c)), "every crew-studio command the brief names is a command of src/cli.ts", JSON.stringify(named));
    ok(!/studio_get|studio_now|`crew (?!studio)/.test(b) && /not readable through a grant/.test(b), "it names no tool the lead cannot reach (a Mission is never grantable)");
    ok(modelLabel("opus") === "Opus" && modelLabel("claude-sonnet-5-5") === "Sonnet 5.5", "the start toast's model words: opus is Opus");
  }

  // ---------- 開工: one lead, no confirmation ----------
  const r1 = await call(req("POST", "/api/terminals/lead", { mission: m1.id, cols: 100, rows: 30 }));
  ok(r1.status === 200 && r1.j.existing === false && r1.j.terminal?.role === "lead" && r1.j.terminal?.mission === m1.id && r1.j.model === "opus" && r1.j.label === "Opus",
    "開工 answers the new lead at once (no confirmation step): role lead, on the Mission, Opus", JSON.stringify(r1.j).slice(0, 300));
  const lead = r1.j.terminal;
  ok(lead.cwd === ledger && lead.preset === "claude" && lead.kind === "claude" && lead.label === "Lead agent", "it is Claude Code, in the first folder the Mission knows", JSON.stringify({ cwd: lead.cwd, preset: lead.preset, label: lead.label }));
  const argv = await until(() => argsOf()?.length === 3 && argsOf());
  ok(Array.isArray(argv) && argv[0] === "--model" && argv[1] === "opus" && argv.length === 3 && argv[2] === port.brief!(m1.id), "claude runs with --model opus and the brief as its first message", JSON.stringify(argv)?.slice(0, 200));
  ok(!lead.command.includes("SECRET") && lead.command.startsWith("claude --model opus"), "the command line shown names the brief, not its text", lead.command);
  ok(await until(() => (svc.get(lead.id) as any)?.tail?.includes("Task(PR-1 Ledger schema")), "the lead's output (its subagents' Task(...) lines) is in its terminal");
  const rec = JSON.parse(readFileSync(join(data, "terminals", `${lead.id}.json`), "utf8"));
  ok(rec.role === "lead" && rec.mission === m1.id, "its record keeps the role and the Mission");
  const r2 = await call(req("POST", "/api/terminals/lead", { mission: m1.id }));
  ok(r2.status === 200 && r2.j.existing === true && r2.j.terminal.id === lead.id && leads(m1.id).length === 1, "a second 開工 answers the running lead: still one", JSON.stringify(r2.j).slice(0, 200));
  const r3 = await Promise.all([call(req("POST", "/api/terminals/lead", { mission: m3.id })), call(req("POST", "/api/terminals/lead", { mission: m3.id }))]);
  ok(leads(m3.id).length === 1 && r3.every((x) => x.status === 200) && r3[0].j.terminal.id === r3[1].j.terminal.id, "two clicks at once start one lead", JSON.stringify(r3.map((x) => [x.status, x.j?.terminal?.id, x.j?.existing])));
  ok((await call(req("PATCH", `/api/terminals/${lead.id}`, { mission: m3.id }))).j?.code === "lead" && svc.get(lead.id)?.mission === m1.id, "a lead is never filed under another Mission");
  // refusals
  const noF = await call(req("POST", "/api/terminals/lead", { mission: m2.id }));
  ok(noF.status === 409 && noF.j.code === "noFolder" && leads(m2.id).length === 0, "a Mission that knows no folder is refused (409 noFolder), nothing starts", JSON.stringify(noF.j));
  const badM = await call(req("POST", "/api/terminals/lead", { mission: m3.id, model: "--dangerously-skip-permissions" }));
  ok(badM.status === 400 && badM.j.code === "model", "a model that is no model name (an option) is refused", JSON.stringify(badM.j));
  ok((await call(req("POST", "/api/terminals/lead", { mission: m1.id }), phone)).j?.code === "desktopOnly", "a phone cannot start a lead");
  ok((await call(req("POST", "/api/terminals/lead", { mission: m1.id }), desk, false)).j?.code === "pageOnly", "nor a script without the page's cookie");
  ok((await call(req("POST", "/api/terminals/lead", { mission: "M-99" }))).status === 404, "a missing Mission is refused");
  // the model from Settings; once the lead ended, the next 開工 starts a new one
  svc.kill(lead.id); await until(() => svc.get(lead.id)?.running === false, 6000);
  const r4 = await call(req("POST", "/api/terminals/lead", { mission: m1.id, model: "sonnet" }));
  ok(r4.j.existing === false && r4.j.terminal.id !== lead.id && r4.j.label === "Sonnet" && (await until(() => argsOf()?.[1] === "sonnet")), "after it ended, 開工 starts a new lead, with the model Settings names", JSON.stringify(r4.j).slice(0, 200));
  const re = await svc.restart(r4.j.terminal.id);
  ok(re.role === "lead" && re.mission === m1.id && (await until(() => { const a = argsOf(); return a?.[1] === "sonnet" && a?.[2] === port.brief!(m1.id); })), "Restart starts the lead the same way (role, model, brief)");
  ok(JSON.stringify(require("node:fs").readdirSync(join(home, ".claude"))) === before.claude, "nothing was written to the (temporary) ~/.claude");

  // ---------- the Mission's workflow Tasks: sandbox panes ----------
  const q = await wruns({ workflow: own.id, text: "Cut over acme/ledger#212", mission: m1.id, missionPr: "ACME/ledger#212" });
  const s = await wruns({ workflow: own.id, text: "Cut over acme/ledger#212", mission: m1.id, missionPr: "ACME/ledger#212", staffingConfirm: q.j.staffing?.hash, claudeVerification: q.j.staffing?.claudeVerification });
  ok(s.status === 200 && s.j.missionLinked === true && s.j.missionPr === "acme/ledger#212", "a workflow handed one of the Mission's PRs starts on the Mission, filed under that PR", JSON.stringify(s.j).slice(0, 300));
  const run = s.j.id;
  await until(() => runInfoOf(rt.engine.get(run))?.rounds.length);
  rt.engine.get(run).ctx.worktree = wt; rt.engine.get(run).ctx.branch = "crew/R-1-cutover"; // what the code workflow sets (src/domain/code.ts)
  const lst = await call(req("GET", "/api/terminals"));
  const sb = lst.j.sandboxes?.find((x: any) => x.run === run);
  ok(!!sb && sb.id === `S-${run}` && sb.mission === m1.id && sb.pr === "acme/ledger#212" && sb.node === "build" && sb.nodeLabel === "Build" && sb.round === 1 && sb.worktree === wt && sb.branch === "crew/R-1-cutover",
    "GET /api/terminals lists the Task as a sandbox: run, node, round, its PR, its worktree", JSON.stringify(lst.j.sandboxes));
  ok(Array.isArray(sb?.chain) && sb.chain.at(-1)?.label === "Build" && sb.chain.at(-1)?.round === 1, "with its agent rounds so far, for the PR plan's chain", JSON.stringify(sb?.chain));
  ok(!lst.j.terminals.some((t: any) => t.id === sb?.id), "a sandbox is no terminal: nothing runs in a PTY for it");
  const lp = await call(req("GET", "/api/terminals"), phone);
  ok(lp.j.sandboxes?.find((x: any) => x.run === run)?.worktree === null, "a phone gets the sandbox without the worktree's path");
  const tk = await call(req("POST", "/api/terminals", { mission: m1.id, round: run, preset: "shell", cols: 80, rows: 24 }));
  ok(tk.status === 200 && tk.j.terminal?.cwd === wt && tk.j.terminal?.mission === m1.id && tk.j.terminal?.role === null && tk.j.terminal?.kind === "shell", "Take over in Terminal opens a shell in the Task's worktree, under the Mission", JSON.stringify(tk.j).slice(0, 300));
  const other = await call(req("POST", "/api/terminals", { mission: m3.id, round: run, preset: "shell" }));
  ok(other.status === 409 && other.j.code === "noWorktree", "a Task of another Mission is refused (409 noWorktree)", JSON.stringify(other.j));
  rt.engine.get(run).ctx.worktree = join(root, "gone");
  const gone = await call(req("POST", "/api/terminals", { mission: m1.id, round: run, preset: "shell" }));
  ok(gone.status === 409 && gone.j.code === "noWorktree", "a Task whose worktree is gone is refused", JSON.stringify(gone.j));
  ok((await call(req("POST", "/api/terminals", { mission: m1.id, round: "../etc", preset: "shell" }))).j?.code === "round", "a round that is no Task id is refused");
  try { rt.engine.cancel(run, "test", "done"); } catch {}

  // a restart lists the lead from its record with its role
  for (const t of svc.list()) if (t.running) svc.kill(t.id);
  await until(() => svc.list().every((t) => !t.running), 6000); svc.shutdown();
  svc = mk();
  ok(svc.list().some((t) => t.role === "lead" && t.mission === m1.id && t.restored), "after a restart the ended lead is listed with its role");
} catch (e: any) { ok(false, "mission-lead threw", e?.stack ?? String(e)); }
finally { try { for (const t of svc.list()) if (t.running) svc.kill(t.id); svc.shutdown(); } catch {} }
console.log(`\nmission-lead: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
