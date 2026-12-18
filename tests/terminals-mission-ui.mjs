import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// Mission-based terminals in a real browser (public/terminals.js, public/missions.js; docs/units/web-terminal.md "Missions"):
//   the session list: Waiting on you first, then a group per Mission (its mark, title, count and a link to its page; its
//   terminals the latest first), then Unfiled (each row with "File under a Mission…"), then Ended folded; no project
//   grouping anywhere; each row's folder and branch as small metadata;
//   filing an Unfiled terminal under a Mission moves it to that Mission's group (PATCH), and the server keeps it;
//   the launcher: a Mission select (no project select), the Mission's folders and repositories, the warning naming the
//   folder; ?mission= presets it to the Mission the captain came from; a launch runs in that folder under that Mission, and
//   its pane's header shows the Mission chip, then folder · branch; a folder the Mission does not know is refused;
//   search: mission:, folder: and repo: (project: is no filter any more);
//   the Mission page: a Terminals dock (its running terminals, each a state mark, label and folder; a pane's open button
//   opens it on the Terminals page) and Open a terminal, which opens the launcher preset to that Mission; a done Mission
//   offers none; the dock's tabs each have an × (Close: the terminal stops and leaves the list, the page stays), a
//   right-click menu (tab, pane), + starts a shell in the lead's folder on the dock itself, and closing the last terminal
//   leaves the dock's empty state.
// Stub server, temporary data, plain commands and login shells only.
//   TERMINALS_MISSION_SHOTS=<dir>  also write screenshots there
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { freePort, waitUp, withSession } from "./boot.mjs";
import { checkedTempDir } from "./lib/git-hygiene.mjs";
import { seedMission } from "./lib/terminal-mission.mjs";

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, ".."), tmp = realpathSync(mkdtempSync(join(tmpdir(), "crew-terminals-mission-ui-")));
const home = join(tmp, "home"), state = join(tmp, "state"), data = join(tmp, "data"), runtime = join(tmp, "runtime"), bin = join(tmp, "bin");
for (const d of [home, state, data, bin, join(home, ".codex")]) mkdirSync(d, { recursive: true });
writeFileSync(join(home, ".profile"), "PS1='\\W$ '\n");
let pass = 0, fail = 0, browser, app; const errors = [], shots = process.env.TERMINALS_MISSION_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const ok = (v, n, extra = "") => { if (v) { pass++; console.log("ok " + n); } else { fail++; console.log(("FAIL " + n + " " + extra).trimEnd()); } };
const seen = async (loc, timeout = 8000) => { try { await loc.first().waitFor({ timeout }); return true; } catch { return false; } };
const until = async (f, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 80)); } return null; };
const shot = async (p, name) => { if (shots) await p.screenshot({ path: join(shots, name) }); };
// a repository with a github.com origin (a PR of the Mission is in it), a plain folder, and a project no Mission names
const ck = checkedTempDir("crew-terminals-mission-ui-repo-"), G = ["-c", "user.name=T", "-c", "user.email=t@example.invalid"];
const repo = (name, remote, branch = "main") => { const r = join(ck, name); mkdirSync(r, { recursive: true }); execFileSync("git", ["init", "-q", "-b", "main", r]); writeFileSync(join(r, "README.md"), `${name}\n`);
  execFileSync("git", [...G, "add", "README.md"], { cwd: r }); execFileSync("git", [...G, "commit", "-q", "-m", "init"], { cwd: r });
  if (remote) execFileSync("git", ["remote", "add", "origin", remote], { cwd: r }); if (branch !== "main") execFileSync("git", ["checkout", "-q", "-b", branch], { cwd: r }); return r; };
const ledger = repo("ledger", "https://github.com/acme/ledger.git", "crew/reconcile"), orbit = repo("orbit-app"), notes = join(tmp, "notes"), search = join(tmp, "search"), stranger = join(tmp, "stranger");
for (const d of [notes, search, stranger]) mkdirSync(d, { recursive: true });
// a stand-in Claude Code for a Mission's lead (the dock's lead): a prompt that reads lines; HOME is a temporary folder
writeFileSync(join(bin, "claude"), "#!/bin/sh\nprintf '> '\nwhile read line; do printf '> '; done\n"); chmodSync(join(bin, "claude"), 0o755);
const P = (id, path) => ({ id, name: id, path, base: "main", sensitive: [], proposed: null, proposedAt: null, approvedAt: null, enabled: true });
writeFileSync(join(data, "projects.json"), JSON.stringify([P("ledger", ledger), P("orbit", orbit)]));
seedMission(data, { id: "M-01", title: "Payments migration", folders: [notes], prs: ["acme/ledger#212"] });
seedMission(data, { id: "M-02", title: "Search revamp", folders: [search, orbit] });
seedMission(data, { id: "M-03", title: "Old launch", status: "done", folders: [notes] });
const BUN = process.versions.bun ? process.execPath : execFileSync("which", ["bun"], { encoding: "utf8" }).trim();
const TOKEN = "terminals-mission-ui-session";
const env = { ...process.env }; for (const k of ["GITHUB_TOKEN", "GH_TOKEN", "CREW_GITHUB_TOKEN", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR", "CREW_BROWSER", "CREW_APP_WINDOW"]) delete env[k];
try {
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  app = spawn(BUN, ["src/server.ts"], { cwd: root, stdio: ["ignore", "pipe", "pipe"], env: { ...env, HOME: home, CODEX_HOME: join(home, ".codex"), PATH: `${bin}:${dirname(BUN)}:/usr/bin:/bin:/usr/sbin:/sbin`, SHELL: "/bin/sh",
    CREW_SESSION_TOKEN: TOKEN, CREW_PORT: String(port), CREW_DATA: data, CREW_FM_STATE: state, CREW_MAIN_PROJECT: ledger, CREW_GH: "0", CREW_GH_NO_CLI: "1", CREW_CHAT_PROVIDER: "stub",
    CREW_INSTALL_RUNNER: "mock", CREW_NO_REAL_INSTALL: "1", CREW_SANDBOX: "0", CREW_TERMINAL_IDLE_MS: "400", CREW_TERMINAL_MAX: "30", CREW_RUNTIME_DIR: runtime, CREW_OPEN_TOOL: "/usr/bin/true", CREW_DEFAULTS_TOOL: "/nonexistent/defaults",
    CREW_HOST_CODEX_BIN: join(here, "stub-host-codex.mjs"), CREW_HOST_CLAUDE_BIN: join(here, "stub-host-claude.mjs"), CREW_HOST_CLAUDE_PROJECTS: join(home, ".claude/projects") } });
  app.stdout.resume(); await waitUp(base, app);
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
  browser = withSession(await chromium.launch({ headless: true }), base, TOKEN);
  const context = async ({ width = 1440, height = 900, lang = "en" } = {}) => { const ctx = await browser.newContext({ viewport: { width, height } });
    await ctx.addInitScript((lang) => { Object.defineProperty(Navigator.prototype, "platform", { get: () => "MacIntel" }); try { localStorage.setItem("crew.lang", lang); localStorage.setItem("crew.onboarding.journey.dismissed.v1", "1"); } catch {} }, lang);
    return ctx; };
  const ctx = await context(), p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(`mac: ${e}`));
  await p.goto(`${base}/?window=studio#/terminals`); await seen(p.locator("[data-term-void]"), 20000);
  const post = (b) => p.evaluate(async (b) => { const r = await fetch("/api/terminals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cols: 100, rows: 30, ...b }) }); return { status: r.status, j: await r.json() }; }, b);
  const list = () => p.evaluate(() => fetch("/api/terminals").then((r) => r.json()));
  // the terminals: an older one of no Mission (a project), two on Payments migration (the newer one asks), one on Search
  // revamp, and one on Payments migration that ended
  const older = (await post({ project: "orbit", command: "sleep 60" })).j.terminal.id; await p.waitForTimeout(40);
  const a1 = (await post({ mission: "M-01", cwd: notes, command: "sleep 60" })).j.terminal.id; await p.waitForTimeout(40);
  const s1 = (await post({ mission: "M-02", cwd: search, command: "sleep 60" })).j.terminal.id; await p.waitForTimeout(40);
  const gone = (await post({ mission: "M-01", cwd: ledger, command: "exit 3" })).j.terminal.id; await p.waitForTimeout(40);
  const a2 = (await post({ mission: "M-01", cwd: ledger, command: "printf 'Proceed with the cut-over? [y/N] '; read a; sleep 60" })).j.terminal.id;
  ok([older, a1, s1, gone, a2].every(Boolean), "five terminals start: one by project, four on Missions");
  // a folder the Mission does not know: refused, nothing starts
  const bad = await post({ mission: "M-01", cwd: stranger, command: "true" }), bad2 = await post({ mission: "M-03", cwd: notes, command: "true" });
  ok(bad.status === 403 && bad.j.code === "folderNotInMission" && bad2.status === 409 && (await list()).terminals.length === 5, "a folder the Mission does not know (403) and a done Mission (409) are refused", JSON.stringify([bad, bad2]));
  await until(async () => (await list()).terminals.find((t) => t.id === a2)?.state === "waiting", 8000);
  await p.goto(`${base}/?window=studio#/terminals`); await seen(p.locator(".wt-sl [data-sl-mission]"), 20000); await p.waitForTimeout(600);

  // ---------- the session list ----------
  const sl = () => p.evaluate(() => { const body = document.querySelector(".wt-sl-body");
    return { order: [...body.children].map((c) => c.dataset.slNeeds !== undefined ? "needs" : c.dataset.slMission ? `mission:${c.dataset.slMission}` : c.dataset.slUnfiled !== undefined ? "unfiled" : c.dataset.slEndedGroup !== undefined ? "ended" : c.className),
      groups: [...document.querySelectorAll(".wt-sl [data-sl-mission]")].map((g) => ({ id: g.dataset.slMission, title: g.querySelector(".wt-mt")?.textContent, n: g.querySelector(".wt-mn")?.textContent, mark: !!g.querySelector(".wt-mh .ms-mark"),
        link: g.querySelector("[data-sl-mission-link]")?.getAttribute("href"), rows: [...g.querySelectorAll("[data-sl-row]")].map((r) => r.dataset.slRow) })),
      unfiled: [...document.querySelectorAll(".wt-sl [data-sl-unfiled] [data-sl-row]")].map((r) => ({ id: r.dataset.slRow, assign: !!r.querySelector("[data-sl-assign]") })),
      asks: [...document.querySelectorAll(".wt-sl [data-sl-ask]")].map((r) => [r.dataset.slAsk, r.textContent]),
      ended: document.querySelector("[data-sl-ended]")?.getAttribute("aria-expanded"), endedN: document.querySelector("[data-sl-ended-group]")?.dataset.slEndedGroup,
      projects: document.querySelectorAll(".wt-sl [data-sl-project], .wt-sl .wt-pj").length,
      meta: Object.fromEntries([...document.querySelectorAll(".wt-sl [data-sl-mission] [data-sl-row], .wt-sl [data-sl-unfiled] [data-sl-row]")].map((r) => [r.dataset.slRow, { folder: r.querySelector("[data-sl-folder]")?.dataset.slFolder, branch: r.querySelector("[data-sl-branch]")?.dataset.slBranch }])) }; });
  const s0 = await sl();
  ok(JSON.stringify(s0.order) === JSON.stringify(["needs", "mission:M-01", "mission:M-02", "unfiled", "ended"]) || JSON.stringify(s0.order) === JSON.stringify(["needs", "mission:M-02", "mission:M-01", "unfiled", "ended"]),
    "the list: Waiting on you, a group per Mission, Unfiled, Ended", JSON.stringify(s0.order));
  ok(s0.asks.length === 1 && s0.asks[0][0] === a2 && /Payments migration/.test(s0.asks[0][1]), "Waiting on you names the Mission of the terminal that asks", JSON.stringify(s0.asks));
  const g1 = s0.groups.find((g) => g.id === "M-01"), g2 = s0.groups.find((g) => g.id === "M-02");
  ok(g1?.title === "Payments migration" && /2/.test(g1.n) && g1.mark && g1.link === "#/mission/M-01" && JSON.stringify(g1.rows) === JSON.stringify([a2, a1]),
    "a Mission's group: its mark, title, count and a link to its page; its terminals the latest first (the ended one folded)", JSON.stringify(g1));
  ok(g2?.title === "Search revamp" && JSON.stringify(g2.rows) === JSON.stringify([s1]) && !s0.groups.some((g) => g.id === "M-03"), "each Mission with terminals has its group; one without none", JSON.stringify(s0.groups));
  ok(JSON.stringify(s0.unfiled) === JSON.stringify([{ id: older, assign: true }]), "a terminal of no Mission is Unfiled, with File under a Mission…", JSON.stringify(s0.unfiled));
  ok(s0.ended === "false" && s0.endedN === "1" && s0.projects === 0, "the ended one is folded in Ended · 1; no project grouping anywhere", JSON.stringify(s0));
  ok(s0.meta[a2]?.folder === "acme/ledger" && s0.meta[a2]?.branch === "crew/reconcile" && s0.meta[a1]?.folder === "notes" && s0.meta[older]?.folder === "orbit-app",
    "each row: the folder or repository and the branch as small metadata", JSON.stringify(s0.meta));
  await shot(p, "mission-list-1440.png");

  // ---------- filing an Unfiled terminal under a Mission ----------
  await p.locator(`[data-sl-assign="${older}"]`).click();
  ok(await seen(p.locator(`[data-sl-assign-pop="${older}"] [data-sl-assign-to]`), 3000), "File under a Mission… lists the Missions that take terminals");
  const offered = await p.$$eval(`[data-sl-assign-pop="${older}"] [data-sl-assign-to]`, (es) => es.map((e) => e.dataset.slAssignTo).sort());
  ok(JSON.stringify(offered) === JSON.stringify(["M-01", "M-02"]), "active and paused ones only: a done Mission is not offered", JSON.stringify(offered));
  const takes = await p.$$eval(`[data-sl-assign-pop="${older}"] [data-sl-assign-to]`, (es) => Object.fromEntries(es.map((e) => [e.dataset.slAssignTo, { off: e.disabled, says: e.textContent }])));
  ok(takes["M-01"]?.off === true && /not its folder/.test(takes["M-01"].says) && takes["M-02"]?.off === false, "only a Mission that knows the terminal's folder can take it; the other says it is not its folder", JSON.stringify(takes));
  ok(await p.evaluate(() => document.activeElement?.dataset?.slAssignTo === "M-02"), "the first Mission that can take it has the keyboard");
  await p.keyboard.press("Escape");
  ok(await until(async () => (await p.locator("[data-sl-assign-pop]").count()) === 0), "Esc closes it, filing nothing");
  await p.locator(`[data-sl-assign="${older}"]`).click(); await p.locator(`[data-sl-assign-pop="${older}"] [data-sl-assign-to="M-02"]`).click();
  ok(await until(async () => (await sl()).groups.find((g) => g.id === "M-02")?.rows.includes(older)), "filed: it moves to that Mission's group");
  ok((await list()).terminals.find((t) => t.id === older)?.mission === "M-02" && !(await sl()).order.includes("unfiled"), "the server keeps it; Unfiled is gone with nothing in it");
  ok((await list()).terminals.find((t) => t.id === older)?.running === true, "it keeps running");

  // ---------- search ----------
  const q = p.locator("[data-sl-q]"), shown = () => p.$$eval(".wt-sl [data-sl-row]", (es) => es.map((e) => e.dataset.slRow).sort());
  ok(/mission:/.test(await q.getAttribute("placeholder")) && !/project:/.test(await q.getAttribute("placeholder")), "the search box's help names mission:, not project:", await q.getAttribute("placeholder"));
  await q.fill("mission:pay"); await p.waitForTimeout(200);
  ok(JSON.stringify(await shown()) === JSON.stringify([a1, a2, gone].sort()), "mission:pay lists Payments migration's terminals (the ended one too)", JSON.stringify(await shown()));
  await q.fill("mission:M-02"); await p.waitForTimeout(200);
  ok(JSON.stringify(await shown()) === JSON.stringify([older, s1].sort()), "mission:<id> works too");
  // the server refuses a Mission that does not know the folder, whatever the page sends
  const pr = await p.evaluate(async (id) => { const r = await fetch(`/api/terminals/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ mission: "M-01" }) }); return { status: r.status, j: await r.json() }; }, s1);
  ok(pr.status === 403 && pr.j.code === "folderNotInMission" && (await list()).terminals.find((t) => t.id === s1)?.mission === "M-02", "PATCH to a Mission that does not know the folder: 403, nothing moves", JSON.stringify(pr));
  await q.fill("repo:acme/led"); await p.waitForTimeout(200);
  ok(JSON.stringify(await shown()) === JSON.stringify([a2, gone].sort()), "repo: filters by the repository");
  await q.fill("folder:notes"); await p.waitForTimeout(200);
  ok(JSON.stringify(await shown()) === JSON.stringify([a1]), "folder: filters by the folder");
  await q.fill("project:orbit"); await p.waitForTimeout(200);
  ok((await shown()).length === 0, "project: is no filter any more (read as words, it matches nothing)");
  await q.fill(""); await q.press("Escape");

  // ---------- a pane's header ----------
  await p.locator(`[data-sl-row="${a2}"] .wt-st`).click();
  ok(await seen(p.locator(`.wt-pane[data-term-pane="${a2}"] .wt-ph`), 8000), "a row opens its terminal in a pane");
  const head = await p.evaluate((id) => { const ph = document.querySelector(`.wt-pane[data-term-pane="${id}"] .wt-ph`), kids = [...ph.children].map((c) => c.className.split(" ")[0]);
    return { mission: ph.querySelector("[data-pane-mission]")?.dataset.paneMission, href: ph.querySelector("[data-pane-mission]")?.getAttribute("href"), chip: ph.querySelector("[data-pane-mission]")?.textContent,
      folder: ph.querySelector(".wt-pw")?.textContent, branch: ph.querySelector(".wt-pb")?.textContent, order: kids }; }, a2);
  ok(head.mission === "M-01" && head.href === "#/mission/M-01" && /Payments migration/.test(head.chip) && head.folder === "acme/ledger" && /crew\/reconcile/.test(head.branch),
    "its header: the Mission chip (a link to the Mission), then folder · branch", JSON.stringify(head));
  ok(head.order.indexOf("wt-pm") > head.order.indexOf("wt-pn") && head.order.indexOf("wt-pw") === head.order.indexOf("wt-pm") + 1 && head.order.indexOf("wt-pb") === head.order.indexOf("wt-pw") + 1, "in that order, after its name", JSON.stringify(head.order));
  await shot(p, "mission-pane-1440.png");

  // ---------- the launcher: from a Mission (?mission=), its folders ----------
  await p.evaluate(() => { location.hash = "#/terminals?mission=M-02"; });
  ok(await seen(p.locator("[data-term-launchpop] #termMission"), 5000), "#/terminals?mission= opens the launcher over the panes");
  const L = () => p.evaluate(() => ({ mission: document.querySelector("#termMission")?.value, folders: [...document.querySelectorAll("#termFolder option")].map((o) => o.value), folder: document.querySelector("#termFolder")?.value,
    project: !!document.querySelector("#termProject"), warn: document.querySelector("[data-term-warning]")?.textContent, hash: location.hash, missions: [...document.querySelectorAll("#termMission option")].map((o) => o.value) }));
  const l1 = await L();
  ok(l1.mission === "M-02" && JSON.stringify(l1.folders) === JSON.stringify([search, orbit]) && l1.warn?.includes(search) && !l1.project, "preset to that Mission: its folder, the warning naming it; no project select", JSON.stringify(l1));
  ok(!l1.hash.includes("mission=") && !l1.missions.includes("M-03"), "the address drops ?mission= (a reload does not open it again); a done Mission is not offered", JSON.stringify(l1));
  await p.locator("#termMission").selectOption("M-01");
  const l2 = await L();
  ok(l2.mission === "M-01" && l2.folders.includes(notes) && l2.folders.includes(ledger) && l2.folders.length === 2 && l2.warn?.includes(l2.folder), "another Mission: its folders and its PR's repository checkout", JSON.stringify(l2));
  await p.locator("#termFolder").selectOption(ledger);
  ok((await L()).warn?.includes(ledger), "the warning follows the folder");
  await shot(p, "mission-launcher-1440.png");
  await p.locator("#termCmd").fill("echo launched-here; pwd; sleep 30"); await p.locator("[data-term-run]").click();
  const started = await until(async () => (await list()).terminals.find((t) => t.command.includes("launched-here")));
  ok(started?.mission === "M-01" && started.cwd === ledger, "Run starts it under that Mission, in that folder", JSON.stringify(started && { m: started.mission, cwd: started.cwd }));
  ok(await until(async () => (await p.locator(`.wt-pane[data-term-pane="${started?.id}"] [data-pane-mission="M-01"]`).count()) === 1), "its pane shows the Mission chip");
  // the launcher remembers the last Mission used
  ok(/^"?M-01"?$/.test(await p.evaluate(() => localStorage.getItem("crew.term.mission") || "")), "the last Mission used is kept for the next launch");

  // ---------- the Mission page ----------
  await p.evaluate(() => { location.hash = "#/mission/M-01"; });
  ok(await seen(p.locator('[data-sec="terminals"] [data-mission-term]'), 15000), "the Mission page has a Terminals section");
  // phase 2: the section is the dock of the Mission's live terminals (each a tab with its state mark, label and folder, and
  // its pane); an ended terminal stays on the Terminals page (tests/mission-lead-ui.mjs covers the dock itself)
  const sec = await p.evaluate(() => [...document.querySelectorAll('[data-sec="terminals"] [data-mission-term]')].map((r) => ({ id: r.dataset.missionTerm, mark: !!r.querySelector(".wt-dot"), label: r.querySelector(".ms-row-t")?.textContent, folder: r.querySelector(".ms-term-f")?.textContent })));
  const liveOnM1 = (await list()).terminals.filter((t) => t.mission === "M-01" && t.running).map((t) => t.id);
  ok(sec.length === liveOnM1.length && sec.every((r) => r.mark && r.label && r.folder && liveOnM1.includes(r.id)) && !sec.some((r) => r.id === gone || r.id === s1 || r.id === older),
    "its running terminals only: each a state mark, its label and folder", JSON.stringify({ sec, liveOnM1 }));
  // the rule changed with the dock (docs/units/missions.md, UI): an ended terminal leaves the Mission page (a lead excepted:
  // the latest stays) and stays on the Terminals page, in its Mission's group or the Ended fold
  ok(sec.length === 3 && !sec.some((r) => r.id === gone) && (await list()).terminals.some((t) => t.id === gone && !t.running && t.mission === "M-01"),
    "an ended terminal of the Mission (exit 3) is not on the Mission page any more: it stays listed for the Terminals page", JSON.stringify(sec.map((r) => r.id)));
  ok(sec[0].id === started?.id, "the latest first", JSON.stringify(sec.map((r) => r.id)));
  await shot(p, "mission-page-1440.png");
  await p.locator(`[data-dock-tab="${a1}"]`).click(); await p.locator(`[data-dock-open="${a1}"]`).click(); // Single (the default): its tab shows its pane
  ok(await until(async () => p.url().includes(`#/terminals/${a1}`) && (await p.locator(`.wt-pane.focus[data-term-pane="${a1}"]`).count()) === 1, 10000), "a pane's open button opens the Terminals page focused on it", p.url());
  // with no terminal on it, ⋯ has Open a terminal (the dock's + is in its tab row once it has one)
  await p.evaluate(() => { location.hash = "#/mission/M-02"; }); await seen(p.locator('[data-sec="terminals"]'), 15000);
  await p.locator("[data-mission-menu]").click(); await p.locator(".rm-menu [data-mission-term-open]").click();
  ok(await until(async () => (await p.locator("[data-term-launchpop] #termMission").count()) === 1 && (await L()).mission === "M-02", 10000), "Open a terminal opens the launcher preset to this Mission", JSON.stringify(await L()));
  await p.keyboard.press("Escape");
  // a Mission made after the page loaded (and its folder): its Open a terminal opens the launcher on it, with that folder
  const fresh4 = join(tmp, "fresh-mission"); mkdirSync(fresh4, { recursive: true });
  const made = await p.evaluate(async (dir) => { const r = await fetch("/api/missions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Made later", materials: [{ kind: "folder", ref: dir }] }) }); return (await r.json()).id; }, fresh4);
  await p.evaluate((id) => { location.hash = `#/mission/${id}`; }, made); await seen(p.locator("[data-mission-menu]"), 15000);
  await p.locator("[data-mission-menu]").click(); await p.locator(".rm-menu [data-mission-term-open]").click();
  ok(await until(async () => { const l = await L(); return l.mission === made && JSON.stringify(l.folders) === JSON.stringify([fresh4]); }, 10000), "a Mission made after the page loaded: Open a terminal presets the launcher to it, with its folder", JSON.stringify({ made, l: await L() }));
  await p.keyboard.press("Escape");
  await p.evaluate(() => { location.hash = "#/mission/M-03"; }); await seen(p.locator('[data-sec="terminals"]'), 15000);
  await p.locator("[data-mission-menu]").click();
  ok(await p.locator("[data-mission-term-open]").count() === 0 && await p.locator("[data-mission-term-none]").count() === 1, "a done Mission: no Open a terminal, and it says it has none");
  await p.keyboard.press("Escape");

  // ---------- the dock: × and Close, the right-click menu, + (a shell here), the empty state ----------
  { const J = { "content-type": "application/json" };
    const api = (path, b) => p.evaluate(async ([path, b, J]) => { const r = await fetch(path, { method: "POST", headers: J, body: JSON.stringify(b ?? {}) }); return { status: r.status, j: await r.json() }; }, [path, b, J]);
    // Search revamp, with only its lead (a stand-in Claude Code) and one shell running
    for (const t of (await list()).terminals.filter((t) => t.mission === "M-02" && t.running)) await api(`/api/terminals/${t.id}/kill`);
    await until(async () => !(await list()).terminals.some((t) => t.mission === "M-02" && t.running), 8000);
    const led = await api("/api/terminals/lead", { mission: "M-02", cols: 100, rows: 30 }), leadId = led.j?.terminal?.id;
    const sh1 = (await post({ mission: "M-02", cwd: orbit, preset: "shell" })).j.terminal.id;
    ok(led.status === 200 && leadId && sh1, "a lead and a shell run on Search revamp", JSON.stringify(led).slice(0, 300));
    await until(async () => (await list()).terminals.filter((t) => [leadId, sh1].includes(t.id) && t.running && t.state !== "working").length === 2, 10000);
    await p.evaluate(() => { location.hash = "#/mission/M-02"; }); await seen(p.locator(`[data-dock-tab="${sh1}"]`), 15000); await p.waitForTimeout(300);
    const hash0 = await p.evaluate(() => location.hash), dockTabs = () => p.$$eval("[data-mission-dock] [data-dock-tab]", (es) => es.map((e) => e.dataset.dockTab));
    const listed = async (id) => (await list()).terminals.some((t) => t.id === id);
    const cmenu = async (sel) => { await p.locator(sel).first().click({ button: "right" }); await seen(p.locator("[data-term-ctx]"), 3000);
      return p.$$eval("[data-term-ctx] [data-term-ctx-mi]", (es) => es.map((e) => ({ act: e.dataset.termCtxMi, off: e.disabled, href: e.getAttribute("href") }))); };
    const tabsWithX = await p.$$eval("[data-mission-dock] [data-dock-tab-w]", (es) => es.map((e) => [e.dataset.dockTabW, !!e.querySelector("[data-dock-tab-close]")]));
    ok(tabsWithX.length === 2 && tabsWithX.every(([, x]) => x), "each of the dock's tabs has its × (Close)", JSON.stringify(tabsWithX));
    // a dock tab's menu: Rename…, Copy folder path, Open on the Terminals page, Restart, Close (Close the ended ones: some ended)
    const tabItems = await cmenu(`[data-dock-tab="${sh1}"]`);
    ok(JSON.stringify(tabItems.map((x) => x.act)) === JSON.stringify(["renameTab", "copyPath", "openPage", "restart", "close", "closeEnded"]) && tabItems[2].href === `#/terminals/${sh1}`,
      "right-click a dock tab: Rename…, Copy folder path, Open on the Terminals page, Restart, Close (and Close the ended ones, with some ended)", JSON.stringify(tabItems));
    const kbds = await p.$$eval("[data-term-ctx] [data-term-ctx-mi]", (es) => es.filter((e) => e.querySelector("kbd")).map((e) => e.dataset.termCtxMi));
    ok(JSON.stringify(kbds) === JSON.stringify(["close"]), "in the dock's tab menu only Close shows its chord (the dock's two keys are New tab and Close)", JSON.stringify(kbds));
    await p.locator('[data-term-ctx] [data-term-ctx-mi="renameTab"]').click(); await seen(p.locator(`[data-dock-naming="${sh1}"] input`), 3000);
    await p.locator(`[data-dock-naming="${sh1}"] input`).fill("logs"); await p.keyboard.press("Enter");
    ok(await until(async () => (await p.locator(`[data-dock-tab="${sh1}"] .ms-row-t`).innerText()) === "logs"), "Rename… names the dock tab");
    // the pane's own menu: the Terminals page's, without the splits
    await p.locator(`[data-dock-tab="${sh1}"]`).click(); await seen(p.locator(`[data-dock-pane="${sh1}"] .xterm-screen`), 8000); await p.waitForTimeout(300);
    const bodyItems = await cmenu(`[data-dock-pane="${sh1}"] .xterm-screen`);
    ok(JSON.stringify(bodyItems.map((x) => x.act)) === JSON.stringify(["copy", "paste", "selectAll", "clear", "newTab", "close"]) && bodyItems[0].off, "right-click the dock's terminal: Copy, Paste, Select all, Clear, New tab in this folder, Close (no splits)", JSON.stringify(bodyItems));
    await p.keyboard.press("Escape");
    ok(await until(async () => !(await p.locator("[data-term-ctx]").count()) && await p.evaluate((id) => !!document.activeElement?.closest(`[data-dock-pane="${id}"] .xterm`), sh1)), "Esc gives the keys back to the dock's terminal");
    // +: a button, a shell in the lead's folder on this Mission, on the dock with the keys; no jump
    const plus = p.locator("[data-mission-dock] [data-mission-term-open]");
    ok(await plus.evaluate((e) => e.tagName) === "BUTTON", "the dock's + is a button now, no link to the Terminals page");
    const before = (await list()).terminals.map((t) => t.id); await plus.click();
    const sh2 = await until(async () => (await list()).terminals.find((t) => !before.includes(t.id))?.id);
    const t2 = (await list()).terminals.find((t) => t.id === sh2), leadT = (await list()).terminals.find((t) => t.id === leadId);
    ok(t2 && t2.mission === "M-02" && t2.cwd === leadT?.cwd && t2.kind === "shell", "+ starts a shell on this Mission in the lead's folder", JSON.stringify({ t2: t2 && [t2.mission, t2.cwd, t2.kind], lead: leadT?.cwd }));
    ok(await until(async () => (await p.locator(`[data-dock-tab="${sh2}"][aria-selected="true"]`).count()) === 1 && await p.evaluate((id) => !!document.activeElement?.closest(`[data-dock-pane="${id}"] .xterm`), sh2), 10000)
      && await p.evaluate(() => location.hash) === hash0, "its tab is chosen and its terminal has the keys, on the same page", await p.evaluate(() => location.hash));
    // ×: an idle shell closes at once, here
    await until(async () => (await list()).terminals.some((t) => t.id === sh2 && t.state !== "working"), 8000);
    await p.locator(`[data-dock-tab-close="${sh2}"]`).click();
    ok(await until(async () => !(await listed(sh2)) && !(await dockTabs()).includes(sh2)) && await p.evaluate(() => location.hash) === hash0, "a dock tab's × closes its terminal (it leaves the list), without leaving the page");
    ok(await until(async () => (await p.locator("[data-mission-dock] [data-dock-tab][aria-selected=true]").count()) === 1), "another tab is chosen in its place");
    // ⌘T from anywhere on the Mission page: a shell here, as +; ⌘W with the focus in the dock: Close on the terminal it shows
    await p.evaluate(() => document.activeElement?.blur()); await p.locator("body").click({ position: { x: 5, y: 5 } });
    const before3 = (await list()).terminals.map((t) => t.id); await p.keyboard.press("Meta+KeyT");
    const sh3 = await until(async () => (await list()).terminals.find((t) => !before3.includes(t.id))?.id);
    const t3 = (await list()).terminals.find((t) => t.id === sh3);
    ok(t3 && t3.mission === "M-02" && t3.kind === "shell" && await until(async () => (await p.locator(`[data-dock-tab="${sh3}"][aria-selected="true"]`).count()) === 1 && await p.evaluate((id) => !!document.activeElement?.closest(`[data-dock-pane="${id}"] .xterm`), sh3), 10000)
      && await p.evaluate(() => location.hash) === hash0, "⌘T on the Mission page opens a shell on the dock with the keys, as +; the page stays", JSON.stringify(t3 && [t3.mission, t3.kind]));
    await until(async () => (await list()).terminals.some((t) => t.id === sh3 && t.state !== "working"), 8000);
    await p.evaluate(() => { window.__w = null; addEventListener("keydown", (e) => { if (e.code === "KeyW") window.__w = e.defaultPrevented; }, true); });
    await p.keyboard.press("Meta+KeyW");
    ok(!!sh3 && await until(async () => !(await listed(sh3)) && !(await dockTabs()).includes(sh3)) && await p.evaluate(() => window.__w) === true && await p.evaluate(() => location.hash) === hash0,
      "⌘W in the dock's terminal closes it, as its ×; the key never reaches the browser", JSON.stringify(await p.evaluate(() => window.__w)));
    // ⌘W with the focus off the dock closes nothing (and still never the window)
    await p.locator("body").click({ position: { x: 5, y: 5 } }); const n4 = (await dockTabs()).length; await p.keyboard.press("Meta+KeyW"); await p.waitForTimeout(500);
    ok((await dockTabs()).length === n4, "⌘W with the focus off the dock closes nothing");
    // Grid: a pane's × is Close too (it used to only hide the pane)
    await p.evaluate(() => crewTerminals.dockLayout("grid")); await seen(p.locator(`[data-dock-close="${sh1}"]`), 5000);
    await p.locator(`[data-dock-close="${sh1}"]`).click();
    ok(await until(async () => !(await listed(sh1))), "Grid: a pane's × closes its terminal, not only the pane");
    await p.evaluate(() => crewTerminals.dockLayout("one"));
    // the last one (the lead): the dock shows its empty state, with 開工 (Start), not a blank pane
    await until(async () => (await list()).terminals.some((t) => t.id === leadId && t.state !== "working"), 8000);
    await p.locator(`[data-dock-tab-close="${leadId}"]`).click();
    ok(await until(async () => !(await listed(leadId)) && (await p.locator("[data-mission-dock] [data-mission-term-none]").count()) === 1 && (await p.locator('[data-mission-start-lead="dock"]').count()) === 1, 10000),
      "closing the last terminal leaves the dock's empty state, with Start", await p.evaluate(() => document.querySelector("[data-mission-dock]")?.outerHTML.slice(0, 300)));
    ok(await p.evaluate(() => location.hash) === hash0, "and the page never moved"); }

  // ---------- 390 px: the launcher fits ----------
  { const m = await context({ width: 390, height: 844 }), q2 = await m.newPage(); q2.on("pageerror", (e) => errors.push(`phone-size: ${e}`));
    await q2.goto(`${base}/?window=studio#/terminals?mission=M-01`); await seen(q2.locator("#termMission"), 20000); await q2.waitForTimeout(400);
    const fit = await q2.evaluate(() => { const w = document.documentElement.clientWidth, el = document.querySelector("[data-term-launchpop] .wt-new, [data-term-void] .wt-new"), r = el?.getBoundingClientRect();
      return { w, scroll: document.documentElement.scrollWidth, left: r?.left, right: r?.right, mission: document.querySelector("#termMission")?.value }; });
    ok(fit.mission === "M-01" && fit.scroll <= fit.w && fit.left >= 0 && fit.right <= fit.w + 0.5, "at 390 px the launcher fits the width, preset to the Mission", JSON.stringify(fit));
    await shot(q2, "mission-launcher-390.png"); await m.close(); }
  ok(!errors.length, "no page errors", errors.join(" | "));
} catch (e) { fail++; console.log("FAIL the run threw", e?.stack || e); }
finally { try { await browser?.close(); } catch {} try { app?.kill("SIGTERM"); } catch {} }
console.log(`terminals-mission-ui: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
