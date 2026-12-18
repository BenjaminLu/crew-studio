import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// The Mission cockpit in a real browser (public/missions.js, public/terminals.js; docs/units/web-terminal.md "The Mission's
// lead agent" and "Workflow rounds"), against a stub Studio on temporary data with a stand-in `claude` (a shell script that
// prints what Claude Code draws for a lead with its subagents, Task(...) lines, and echoes what is typed; no model is called;
// HOME is a temporary folder, so nothing reaches the real ~/.claude or ~/.codex):
//   the header's fold: the Mission's repositories (one with no checkout here marked); ⋯ offers 開工 (not sandboxed, it
//   says); the PR popover: who carries each PR, its workflow Task's rounds, 交給 workflow; the dock, empty, offers 開工;
//   開工: no dialog and no confirmation, one toast 「用預設 crew 開工：Claude Code · Opus（可在設定改）」, exactly one lead
//   terminal (role lead, on the Mission), its pane first in the dock with the real xterm showing its Task(...) output; the
//   captain types into it and it answers; with a live lead ⋯ offers no second 開工 (still one); the model chosen in Settings is
//   the one started; once the lead ended, 開工 comes back to its conversation (--resume, 「主 agent 已接回，等你說繼續」 in the
//   amber line) and ⋯ 開新對話 starts a new one; a real Studio restart (SIGTERM, start again) brings the lead back the same
//   way, its untrusted folder's trust prompt said first (「主 agent 在等你確認信任這個資料夾」); a Mission that knows no folder says so and starts nothing;
//   the dock: lead first, then the sandbox pane, then other terminals; Grid and Single (⋯); 看沙盒窗格 brings a pane forward;
//   a workflow Task of the Mission (its round's output: the transcript route, fed a fixture here, as the Task page reads
//   it): a read-only pane labelled R-<n> · <node> · 沙盒 · 唯讀 (no input element: typing reaches nothing), and 在 Terminal
//   接手 sends {mission, round} and the new terminal shows in the dock; 交給 workflow opens the same Start panel with the
//   PR and sends mission and missionPr;
//   the Terminals page: in the Mission's group the lead (主 agent) first, then the sandbox, then other terminals;
//   a phone gets no 開工; 390 px has no sideways scroll; light and dark; no page errors; no cost words.
//   MISSION_LEAD_SHOTS=<dir>  also write screenshots there
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { freePort, waitUp, withSession } from "./boot.mjs";
import { checkedTempDir } from "./lib/git-hygiene.mjs";

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, ".."), tmp = realpathSync(mkdtempSync(join(tmpdir(), "crew-mission-lead-ui-")));
const home = join(tmp, "home"), state = join(tmp, "state"), data = join(tmp, "data"), runtime = join(tmp, "runtime"), bin = join(tmp, "bin");
for (const d of [home, state, data, bin, join(home, ".codex"), join(home, ".claude")]) mkdirSync(d, { recursive: true });
writeFileSync(join(home, ".profile"), "PS1='\\W$ '\n");
let pass = 0, fail = 0, browser, app; const errors = [], shots = process.env.MISSION_LEAD_SHOTS, dialogs = [];
if (shots) mkdirSync(shots, { recursive: true });
const ok = (v, n, extra = "") => { if (v) { pass++; console.log("ok " + n); } else { fail++; console.log(("FAIL " + n + " " + extra).trimEnd()); } };
const seen = async (loc, timeout = 8000) => { try { await loc.first().waitFor({ timeout }); return true; } catch { return false; } };
const until = async (f, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 80)); } return null; };
const shot = async (p, name) => { if (shots) await p.screenshot({ path: join(shots, name) }); };
const COST = /\$\s?\d|\bcost\b|\bUSD\b|\bprice\b|\btokens?\b|成本|費用|花費|付費|計費|價格/i;

// the stand-in Claude Code: what the CLI draws for a lead dispatching two subagents, then its prompt; it echoes a line typed
const E = "\\033";
writeFileSync(join(bin, "claude"), [
  "#!/bin/sh",
  // a folder marked .trust-once: Claude Code 2.1.351's trust prompt first (its bytes as recorded, tests/fixtures), answered by
  // a line (the mark goes)
  `if [ -e .trust-once ]; then rm -f .trust-once; cat '${join(here, "fixtures", "claude-2.1.351-trust-prompt.bin")}'; read ans; fi`,
  `printf '${E}[38;5;173m✻${E}[0m ${E}[1mWelcome to Claude Code${E}[0m (stand-in)\\n\\n'`,
  `printf '${E}[2m> You are the lead agent of a Crew Studio Mission…${E}[0m\\n\\n'`,
  `printf '${E}[38;5;173m●${E}[0m I will carry Payments migration: 2 pull requests in acme/ledger and acme/app.\\n\\n'`,
  `printf '${E}[32m●${E}[0m ${E}[1mTask${E}[0m(PR-1 Ledger schema · acme/ledger)\\n  ⎿  Read(src/schema.sql)\\n     Bash(git -C ledger switch -c crew/M-01-1-ledger-schema)\\n     ${E}[2m+3 more tool uses${E}[0m\\n'`,
  `printf '${E}[32m●${E}[0m ${E}[1mTask${E}[0m(PR-2 App checkout v2 · acme/app)\\n  ⎿  Search(pattern: \"/v1/charge\", path: \"src\")\\n     ${E}[2m讀 charge 路徑… (2s)${E}[0m\\n\\n'`,
  `printf '${E}[38;5;173m✻${E}[0m 2 Tasks running… ${E}[2m(7s · esc to interrupt)${E}[0m\\n\\n'`,
  `printf '> '`,
  "while read line; do printf 'You said: %s\\n> ' \"$line\"; done",
].join("\n") + "\n");
chmodSync(join(bin, "claude"), 0o755);

// a repository with a github.com origin (a PR of the Mission is in it), and a plain folder
const ck = checkedTempDir("crew-mission-lead-ui-repo-"), G = ["-c", "user.name=T", "-c", "user.email=t@example.invalid"];
const ledger = join(ck, "ledger"); mkdirSync(ledger, { recursive: true }); execFileSync("git", ["init", "-q", "-b", "main", ledger]); writeFileSync(join(ledger, "README.md"), "ledger\n");
execFileSync("git", [...G, "add", "README.md"], { cwd: ledger }); execFileSync("git", [...G, "commit", "-q", "-m", "init"], { cwd: ledger }); execFileSync("git", ["remote", "add", "origin", "https://github.com/acme/ledger.git"], { cwd: ledger });
const notes = join(tmp, "notes"), wt = join(tmp, "wt-R-7"); for (const d of [notes, wt]) mkdirSync(d, { recursive: true });
const P = (id, path) => ({ id, name: id, path, base: "main", sensitive: [], proposed: null, proposedAt: null, approvedAt: null, enabled: true });
writeFileSync(join(data, "projects.json"), JSON.stringify([P("ledger", ledger)]));
const at = "2026-12-16T00:00:00.000Z";
const mission = (o) => { mkdirSync(join(data, "missions"), { recursive: true }); writeFileSync(join(data, "missions", `${o.id}.json`), JSON.stringify({ schema: 1, goal: "", status: "active", emoji: null, done: [], materials: [], tasks: [], prs: [], asks: [], createdAt: at, updatedAt: at, ...o })); };
mission({ id: "M-01", title: "付款系統遷移", goal: "所有付款寫入切到新 ledger，App 改走 /v2，對帳一週零差異。", tasks: ["R-7"], taskPr: { "R-7": "acme/app#1408" }, prs: ["acme/ledger#212", "acme/app#1408"],
  done: [{ id: "d1", text: "新 ledger 表上線", checked: false, evidence: null }, { id: "d2", text: "App 結帳走 /v2", checked: false, evidence: null }],
  materials: [{ id: "m1", kind: "link", title: "acme/ledger#88", ref: "https://github.com/acme/ledger/issues/88", source: "manual", addedAt: at }, { id: "m2", kind: "folder", title: "notes", ref: notes, source: "manual", addedAt: at },
    { id: "m3", kind: "note", title: "Cut-over finding", ref: "SECRET-NOTE-BODY the key is hunter2", source: "manual", addedAt: at }], materialSeq: 3 });
mission({ id: "M-02", title: "Search revamp" });
const BUN = process.versions.bun ? process.execPath : execFileSync("which", ["bun"], { encoding: "utf8" }).trim();
const TOKEN = "mission-lead-ui-session";
const env = { ...process.env }; for (const k of ["GITHUB_TOKEN", "GH_TOKEN", "CREW_GITHUB_TOKEN", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR", "CREW_BROWSER", "CREW_APP_WINDOW"]) delete env[k];
// the round the sandbox pane shows: what GET /api/node-runs/R-7/build/2/transcript answers (a fixture: no workflow runs here)
const SB = { id: "S-R-7", run: "R-7", mission: "M-01", pr: "acme/app#1408", title: "App checkout v2", status: "running", live: true, node: "build", nodeLabel: "Build", round: 2, rounds: 4, worktree: wt, branch: "crew/R-7-checkout-v2", startedAt: "2026-12-16T01:00:00.000Z", endedAt: null,
  chain: [{ label: "Spec", round: 1, outcome: "passed" }, { label: "Build", round: 1, outcome: "passed" }, { label: "Review", round: 1, outcome: "failed" }, { label: "Build", round: 2, outcome: "running" }] };
const ROUND = [{ kind: "text", t: null, text: "照 review 改：flag TTL 縮短、加切回演練" }, { kind: "tool", t: null, name: "Bash", args: { command: "bun test src/checkout" } },
  { kind: "toolResult", t: null, body: "✓ 42 pass\n0 fail", isError: false }, { kind: "text", t: null, text: "\u001b[2Jbuild round 2 done" }];
try {
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  const startApp = () => spawn(BUN, ["src/server.ts"], { cwd: root, stdio: ["ignore", "pipe", "pipe"], env: { ...env, HOME: home, CODEX_HOME: join(home, ".codex"), PATH: `${bin}:${dirname(BUN)}:/usr/bin:/bin:/usr/sbin:/sbin`, SHELL: "/bin/sh",
    CREW_SESSION_TOKEN: TOKEN, CREW_PORT: String(port), CREW_DATA: data, CREW_FM_STATE: state, CREW_MAIN_PROJECT: ledger, CREW_GH: "0", CREW_GH_NO_CLI: "1", CREW_CHAT_PROVIDER: "stub",
    CREW_INSTALL_RUNNER: "mock", CREW_NO_REAL_INSTALL: "1", CREW_SANDBOX: "0", CREW_TERMINAL_IDLE_MS: "400", CREW_TERMINAL_MAX: "30", CREW_RUNTIME_DIR: runtime, CREW_OPEN_TOOL: "/usr/bin/true", CREW_DEFAULTS_TOOL: "/nonexistent/defaults",
    CREW_HOST_CODEX_BIN: join(here, "stub-host-codex.mjs"), CREW_HOST_CLAUDE_BIN: join(here, "stub-host-claude.mjs"), CREW_HOST_CLAUDE_PROJECTS: join(home, ".claude/projects") } });
  app = startApp(); app.stdout.resume(); app.stderr.resume(); await waitUp(base, app);
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
  browser = withSession(await chromium.launch({ headless: true }), base, TOKEN);
  const context = async ({ width = 1440, height = 900, lang = "zh-TW", theme = "light", sandbox = false, phone = false } = {}) => {
    const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: theme });
    await ctx.addInitScript((lang) => { Object.defineProperty(Navigator.prototype, "platform", { get: () => "MacIntel" }); try { localStorage.setItem("crew.lang", lang); localStorage.setItem("crew.dock.layout", "grid"); localStorage.setItem("crew.onboarding.journey.dismissed.v1", "1"); localStorage.setItem("crew.chatOpen", "0"); } catch {} }, lang);
    if (sandbox) {
      // the Mission's workflow Task as the server lists it (tests/mission-lead.ts checks the server's list from a real engine)
      // a request the page dropped meanwhile (a navigation, a newer list read) is already handled: nothing to fulfil then
      await ctx.route(/\/api\/terminals$/, async (r) => { if (r.request().method() !== "GET") return r.continue().catch(() => {}); try { const res = await r.fetch(); const j = await res.json(); j.sandboxes = [SB]; await r.fulfill({ response: res, json: j }); } catch {} });
      await ctx.route(/\/api\/node-runs\/R-7\/build\/2\/transcript/, (r) => { const after = Number(new URL(r.request().url()).searchParams.get("after")) || 0; r.fulfill({ json: { entries: after ? [] : ROUND, next: ROUND.length, live: true, newest: "prompt.md" } }); });
    }
    if (phone) await ctx.route(/\/api\/remote\/me$/, (r) => r.fulfill({ json: { kind: "phone", device: { name: "test phone" }, allowDrive: false } }));
    return ctx; };
  // ⋯ on the Mission page: open it and press one of its items
  const menu = async (p, sel) => { if (!(await p.locator(".rm-menu [role=menu]").count())) await p.locator("[data-mission-menu]").click(); await p.locator(`.rm-menu ${sel}`).click(); };
  const popOpen = async (p) => { if (!(await p.locator(".rm-pop").count())) await p.locator("[data-pr-sum], [data-pr-chip]").first().click(); await p.waitForSelector(".rm-pop"); };
  const termText = (p, sel) => p.evaluate((sel) => { const el = document.querySelector(sel); return el ? [...el.querySelectorAll(".xterm-rows > div")].map((d) => d.textContent).join("\n") : null; }, sel);
  const list = (p) => p.evaluate(() => fetch("/api/terminals").then((r) => r.json()));
  const leads = async (p, m = "M-01") => (await list(p)).terminals.filter((t) => t.role === "lead" && t.mission === m);

  const ctx = await context({ sandbox: true }), p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(`mac: ${e}`)); p.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss(); });
  await p.goto(`${base}/?window=studio#/mission/M-01`); await seen(p.locator("[data-mission-dock]"), 20000); await p.waitForTimeout(400);
  // ---------- before 開工 ----------
  const repos = await p.locator("[data-repo]").evaluateAll((es) => es.map((e) => ({ name: e.dataset.repo, off: e.classList.contains("off") })));
  ok(repos.some((r) => r.name === "acme/ledger" && !r.off) && repos.some((r) => r.name === "acme/app" && r.off), "the hero lists the Mission's repositories; one with no checkout here is marked", JSON.stringify(repos));
  await popOpen(p);
  const plan = await p.locator(".rm-pop [data-pr-row]").evaluateAll((es) => es.map((e) => ({ id: e.dataset.prRow, hand: !!e.querySelector("[data-pr-hand]"), prov: e.querySelector(".rm-prov")?.textContent || "" })));
  ok(plan.length === 2 && plan.every((x) => x.hand), "the PR popover lists each PR and offers 交給 workflow on each", JSON.stringify(plan));
  ok(/交給 workflow R-7/.test(plan.find((x) => x.id === "acme/app#1408")?.prov || ""), "a PR handed to a workflow Task says so (交給 workflow R-7)", JSON.stringify(plan));
  const chain = await p.locator('.rm-pop [data-pr-chain="R-7"] .ms-chain-c').allInnerTexts();
  ok(chain.join(" → ") === "Spec ✓ → Build ✓ → Review ✗ → Build 2", "and shows its Task's rounds so far as a chain", JSON.stringify(chain));
  await p.keyboard.press("Escape");
  await p.locator("[data-mission-menu]").click();
  ok(await p.locator('[data-dock-pane="S-R-7"]').count() === 1 && await p.locator('.rm-menu [data-mission-start-lead="menu"]').count() === 1, "before 開工 the dock shows the workflow Task's pane, and ⋯ offers 開工");
  ok(await p.locator('.rm-menu [data-mission-start-lead="menu"]').getAttribute("title") === "不在沙箱內：以你的使用者完整權限執行", "開工 says the lead is not sandboxed");
  await p.keyboard.press("Escape");
  // a sandbox round is the workflow's: its dock tab has no × and its right-click menu no Close (nor Restart)
  ok(await p.locator('[data-dock-tab-w="S-R-7"]').count() === 1 && await p.locator('[data-dock-tab-w="S-R-7"] [data-dock-tab-close]').count() === 0, "a sandbox round's dock tab has no ×");
  await p.locator('[data-dock-tab="S-R-7"]').click({ button: "right" }); await p.locator("[data-term-ctx]").waitFor({ timeout: 3000 }).catch(() => {});
  const sbItems = await p.$$eval("[data-term-ctx] [data-term-ctx-mi]", (es) => es.map((e) => e.dataset.termCtxMi));
  ok(sbItems.includes("openPage") && !sbItems.includes("close") && !sbItems.includes("restart"), "and its right-click menu has no Close and no Restart", JSON.stringify(sbItems));
  await p.keyboard.press("Escape");
  // ⌘W on a sandbox pane on the Terminals page: no Close, but the key is the page's (never the browser's, which would close a
  // Studio window) and the pane leaves the layout, as Close pane
  await p.evaluate(() => { location.hash = "#/terminals/S-R-7"; }); await p.locator('.wt-pane[data-term-pane="S-R-7"] [data-sb-host]').waitFor({ timeout: 10000 });
  await p.locator('.wt-pane[data-term-pane="S-R-7"] [data-sb-host]').click();
  await p.evaluate(() => { window.__w = null; addEventListener("keydown", (e) => { if (e.code === "KeyW") window.__w = e.defaultPrevented; }, true); });
  await p.keyboard.press("Meta+KeyW");
  ok(await until(async () => (await p.locator('.wt-pane[data-term-pane="S-R-7"]').count()) === 0) && await p.evaluate(() => window.__w) === true && await p.evaluate(() => window.crewTerminals.sandboxes.some((x) => x.id === "S-R-7")),
    "⌘W on a sandbox pane: the key is the page's (default prevented), the pane leaves the layout, the round stays", JSON.stringify(await p.evaluate(() => window.__w)));
  await p.evaluate(() => { location.hash = "#/mission/M-01"; }); await p.locator('[data-dock-pane="S-R-7"]').waitFor({ timeout: 15000 });
  await shot(p, "mission-before-1440-light.png");

  // ---------- 開工 ----------
  await menu(p, '[data-mission-start-lead="menu"]');
  const toastT = await until(async () => { const t = await p.locator("[data-lead-toast-main]").allInnerTexts(); return t.find((x) => /開工/.test(x)); });
  ok(toastT === "用預設 crew 開工：Claude Code · Opus（可在設定改）", "開工 says it in one toast, with no dialog", JSON.stringify([toastT, dialogs]));
  ok(await p.locator("[data-lead-toast-unsandboxed]").first().innerText() === "不在沙箱內：以你的使用者完整權限執行", "and the toast says the lead is not sandboxed");
  ok(dialogs.length === 0 && await p.locator(".modal, [role=dialog][aria-modal=true]").count() === 0, "no confirmation of any kind");
  const ls = await until(async () => { const l = await leads(p); return l.length === 1 && l; });
  ok(ls && ls[0].kind === "claude" && ls[0].cwd === notes && /^claude --permission-mode auto --settings <Studio's PR hook> --model opus/.test(ls[0].command), "exactly one lead terminal: Claude Code on Opus, in the Mission's first folder, under the Mission", JSON.stringify(ls));
  const leadId = ls?.[0]?.id;
  const first = await until(() => p.evaluate(() => document.querySelector("[data-dock-pane]")?.dataset.dockPane));
  ok(first === leadId, "the lead is the dock's first pane", `${first} vs ${leadId}`);
  const out = await until(async () => { const t = await termText(p, `[data-dock-pane="${leadId}"]`); return t && /Task\(PR-1 Ledger schema/.test(t) && /Task\(PR-2/.test(t) && t; }, 10000);
  ok(!!out, "its xterm shows the lead's output, its subagents as Task(...) lines (no pane of their own)", String(await termText(p, `[data-dock-pane="${leadId}"]`)).slice(0, 300));
  ok(await p.locator('[data-dock-pane]').count() === 2 && !(await p.locator("[data-dock-pane]").evaluateAll((es) => es.some((e) => /Task\(/.test(e.querySelector(".wt-pn")?.textContent || "")))), "subagents get no pane or row: the dock holds the lead and the sandbox only");
  await p.locator(`[data-dock-pane="${leadId}"] .xterm`).click(); await p.keyboard.type("keep the old path\r", { delay: 10 });
  ok(await until(async () => /You said: keep the old path/.test(await termText(p, `[data-dock-pane="${leadId}"]`) || "")), "the captain answers it in its pane: the keys reach the lead");
  await shot(p, "mission-lead-1440-light.png");
  // with a live lead ⋯ offers no second 開工; its pane has the keys
  await p.locator("[data-mission-menu]").click();
  ok(await p.locator('.rm-menu [data-mission-start-lead]').count() === 0 && (await leads(p)).length === 1, "with a live lead, ⋯ offers no second 開工: still one lead", JSON.stringify(await leads(p)));
  await p.keyboard.press("Escape");
  ok(await until(() => p.evaluate((id) => document.querySelector(`[data-dock-pane="${id}"]`)?.classList.contains("focus") && document.querySelector(`[data-dock-tab="${id}"]`)?.getAttribute("aria-selected") === "true", leadId)), "and the lead's pane has the focus");

  // ---------- the sandbox pane ----------
  const sbPane = p.locator('[data-dock-pane="S-R-7"]');
  ok((await sbPane.locator(".wt-pn").innerText()) + (await sbPane.locator(".wt-rotag").innerText()) === "R-7 · Build沙盒 · 唯讀", "the workflow Task's pane is labelled R-7 · Build · 沙盒 · 唯讀", await sbPane.locator(".wt-ph").innerText());
  const sbt = await until(async () => { const t = await termText(p, '[data-dock-pane="S-R-7"]'); return t && /\[Build\] 照 review 改/.test(t) && /Bash\(bun test src\/checkout\)/.test(t) && /42 pass/.test(t) && t; });
  ok(!!sbt, "it streams the round's output as the Task page reads it", String(await termText(p, '[data-dock-pane="S-R-7"]')).slice(0, 400));
  ok(/build round 2 done/.test(sbt || "") && !/\u001b/.test(sbt || ""), "an escape in the round's text is not obeyed (no screen clear)");
  ok(await sbPane.locator("textarea, input").count() === 0, "read only: the pane has no input element");
  const before = await termText(p, '[data-dock-pane="S-R-7"]'); await sbPane.locator(".xterm").click(); await p.keyboard.type("rm -rf\r"); await p.waitForTimeout(300);
  const afterT = await termText(p, '[data-dock-pane="S-R-7"]');
  // (the rows below the text may change: the waiting line above the dock comes and goes, and the dock takes what is left)
  ok(String(afterT).trimEnd() === String(before).trimEnd() && (await list(p)).terminals.every((t) => t.id !== "S-R-7"), "typing in it reaches nothing", JSON.stringify([before, afterT]));
  ok(!/rm -rf/.test(await termText(p, `[data-dock-pane="${leadId}"]`) || ""), "nor the lead, which had the keys before: a press on the sandbox takes them away", await termText(p, `[data-dock-pane="${leadId}"]`));
  let taken = null; await p.route(/\/api\/terminals$/, async (r) => { if (r.request().method() !== "POST") return r.fallback(); const b = JSON.parse(r.request().postData() || "{}");
    if (b.round) { taken = b; return r.continue({ postData: JSON.stringify({ mission: b.mission, cwd: notes, preset: "shell", cols: b.cols, rows: b.rows }) }); } return r.continue(); });
  await sbPane.locator("[data-sb-takeover]").click();
  const newT = await until(async () => (await list(p)).terminals.find((t) => t.kind === "shell" && t.mission === "M-01"));
  ok(taken?.mission === "M-01" && taken?.round === "R-7" && taken?.preset === "shell" && !("cwd" in taken), "在 Terminal 接手 asks for a shell in the Task's worktree: {mission, round}, the server finds the folder", JSON.stringify(taken));
  ok(!!newT && await until(() => p.locator(`[data-dock-pane="${newT.id}"]`).count()), "the new terminal shows in the dock, focused", JSON.stringify(newT));
  await p.unroute(/\/api\/terminals$/);
  const order = await p.locator("[data-dock-pane]").evaluateAll((es) => es.map((e) => e.dataset.dockPane));
  ok(order[0] === leadId && order[1] === "S-R-7" && order[2] === newT?.id, "the dock's order: the lead, the sandbox, the other terminals", JSON.stringify(order));
  ok(await p.evaluate(() => getComputedStyle(document.querySelector(".ms-dock-panes")).gridTemplateColumns.split(" ").length === 2 && document.querySelector("[data-dock-pane]").style.gridColumn.includes("span 2")), "Grid: the lead across the top, the others two by two");
  await shot(p, "mission-dock-grid-1440-light.png");
  await menu(p, '[data-dock-layout="one"]'); await p.waitForTimeout(200);
  ok(await p.locator("[data-dock-pane]").count() === 1, "Single: one pane at a time");
  await p.locator('[data-dock-tab="S-R-7"]').click(); await p.waitForTimeout(200);
  ok(await p.locator('[data-dock-pane="S-R-7"]').count() === 1 && await p.locator("[data-dock-pane]").count() === 1, "its tabs choose the pane");
  ok(await p.locator('[data-dock-pane="S-R-7"] .wt-pn').count() === 0 && await p.locator('[data-dock-pane="S-R-7"] .wt-rotag').count() === 1, "Single: a thin pane header (the tab names it), a sandbox pane still says 沙盒 · 唯讀");
  await menu(p, '[data-dock-layout="grid"]'); await p.waitForTimeout(200);
  // the popover's 看沙盒窗格 brings the workflow Task's pane forward
  await p.evaluate(() => document.activeElement?.blur());
  await popOpen(p); await p.locator('.rm-pop [data-pr-sandbox="R-7"]').click();
  ok(await until(() => p.evaluate(() => document.querySelector('[data-dock-pane="S-R-7"]')?.classList.contains("focus") && !document.querySelector(".rm-pop"))), "看沙盒窗格 brings its workflow Task's pane forward");

  // ---------- 交給 workflow ----------
  let handBody = null; await p.route(/\/api\/wruns$/, async (r) => { if (r.request().method() !== "POST") return r.fallback(); handBody = JSON.parse(r.request().postData() || "{}"); await r.fulfill({ json: { id: "R-9", mission: "M-01", missionLinked: true, missionPr: "acme/app#1408" } }); });
  await popOpen(p); await p.locator('[data-pr-hand="acme/app#1408"]').click();
  ok(await seen(p.locator('[data-mission-start-pr="acme/app#1408"]')), "交給 workflow opens the Start panel for that PR");
  ok(/acme\/app#1408/.test(await p.locator("[data-mission-start-now]").inputValue()) && /Pull request：acme\/app#1408/.test(await p.locator("[data-mission-start-brief]").inputValue()) && !/SECRET-NOTE-BODY/.test(await p.locator("[data-mission-start-brief]").inputValue()), "its line and brief name the PR (a note by reference only)");
  await p.waitForSelector('[data-mission-start-wf] option[value="hello-crew-studio"]', { state: "attached", timeout: 15000 });
  const wfv = "hello-crew-studio"; await p.locator("[data-mission-start-wf]").selectOption(wfv); await p.waitForSelector("[data-mission-start] [data-run-param]", { timeout: 15000 }); await p.waitForTimeout(300);
  await shot(p, "mission-hand-1440-light.png");
  await p.locator("[data-mission-start-go]").click();
  ok(await until(() => handBody) && handBody.mission === "M-01" && handBody.missionPr === "acme/app#1408" && handBody.workflow === wfv, "Start sends the workflow start with mission and missionPr (POST /api/wruns, the sandbox as is)", JSON.stringify(handBody));
  await p.unroute(/\/api\/wruns$/);

  // ---------- Settings: the lead's model; 開工 comes back to the lead's conversation, 開新對話 starts a new one ----------
  await p.goto(`${base}/?window=studio#/settings`); await seen(p.locator('[data-lead-model="sonnet"]'), 15000);
  await p.locator('[data-lead-model="sonnet"]').click();
  const kill = async (id) => { await p.evaluate((id) => fetch(`/api/terminals/${id}/kill`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }), id);
    await until(async () => (await list(p)).terminals.find((t) => t.id === id)?.running === false, 8000); };
  await kill(leadId);
  await p.goto(`${base}/?window=studio#/mission/M-01`); await seen(p.locator("[data-mission-menu]"), 15000); await p.waitForTimeout(400);
  await p.locator("[data-mission-menu]").click();
  ok(await seen(p.locator('.rm-menu [data-mission-start-lead-fresh="menu"]')) && (await p.locator('.rm-menu [data-mission-start-lead-fresh="menu"]').innerText()).trim() === "開新對話（主 agent）", "with the lead ended, ⋯ offers 開新對話 beside 開工");
  await menu(p, '[data-mission-start-lead="menu"]');
  const back = await until(async () => { const t = await p.locator("[data-lead-toast-main]").allInnerTexts(); return t.find((x) => /接回/.test(x)); });
  const resumedLead = await until(async () => (await leads(p)).find((t) => t.running && /--model sonnet --resume </.test(t.command)));
  ok(back === "接回主 agent 上次的對話：Claude Code · Sonnet" && resumedLead?.resumed === true, "開工 comes back to the lead's last conversation, on the model chosen in Settings", JSON.stringify([back, resumedLead?.command]));
  ok(await seen(p.locator("[data-lead-resumed]")) && /主 agent 已接回，等你說繼續/.test(await p.locator("[data-lead-resumed]").innerText()), "the amber line says the lead is back and waits for the go", await p.locator("[data-rm=line]").innerText().catch(() => ""));
  await p.locator("[data-mission-menu]").click();
  ok(await p.locator(".rm-menu [data-mission-start-lead-fresh]").count() === 0, "no 開新對話 while the lead runs");
  await p.keyboard.press("Escape");
  await kill(resumedLead?.id);
  await p.goto(`${base}/?window=studio#/mission/M-01`); await seen(p.locator("[data-mission-menu]"), 15000); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
  await menu(p, '[data-mission-start-lead-fresh="menu"]');
  const sonnet = await until(async () => { const t = await p.locator("[data-lead-toast-main]").allInnerTexts(); return t.find((x) => /Sonnet/.test(x)); });
  ok(sonnet === "用預設 crew 開工：Claude Code · Sonnet（可在設定改）" && (await until(async () => (await leads(p)).find((t) => t.running && /--model sonnet --session-id <a new conversation>/.test(t.command)))), "開新對話 starts a new conversation with a new brief, on the model chosen in Settings", JSON.stringify(sonnet));

  // ---------- a Mission with no folder ----------
  await p.goto(`${base}/?window=studio#/mission/M-02`); await seen(p.locator('[data-mission-start-lead="dock"]'), 15000);
  ok(await seen(p.locator('[data-mission-term-none] [data-mission-start-lead="dock"]')) && /開工後，主 agent 的 terminal 在這裡/.test(await p.locator("[data-mission-term-none]").innerText()), "a Mission with no terminal: the dock says where the lead will be, with 開工");
  await p.locator('[data-mission-start-lead="dock"]').click();
  ok(await seen(p.locator("[data-mission-lead-err]")) && /還沒有資料夾/.test(await p.locator("[data-mission-lead-err]").innerText()) && (await leads(p, "M-02")).length === 0, "a Mission that knows no folder says so; nothing starts");

  // ---------- the Terminals page ----------
  await p.goto(`${base}/?window=studio#/terminals`); await seen(p.locator('[data-sl-mission="M-01"]'), 20000); await p.waitForTimeout(500);
  const grp = await p.evaluate(() => [...document.querySelectorAll('[data-sl-mission="M-01"] [data-sl-row]')].map((r) => ({ id: r.dataset.slRow, t: r.querySelector(".wt-st")?.textContent })));
  const live = (await list(p)).terminals.filter((t) => t.mission === "M-01" && t.running);
  const liveLead = live.find((t) => t.role === "lead");
  ok(grp[0]?.t === "主 agent" && grp[0]?.id === liveLead?.id, "in the Mission's group the lead comes first, labelled 主 agent", JSON.stringify(grp));
  ok(grp[1]?.id === "S-R-7" && grp[1]?.t === "R-7 · Build · 沙盒 · 唯讀", "then the sandbox pane, R-7 · Build · 沙盒 · 唯讀", JSON.stringify(grp));
  ok(grp.slice(2).some((r) => r.id === newT?.id) && grp.findIndex((r) => r.id === newT?.id) > 1, "then the other terminals", JSON.stringify(grp));
  await p.locator('[data-sl-row="S-R-7"] .wt-slink').click(); await p.waitForTimeout(400);
  ok(await seen(p.locator('.wt-pane.ro [data-sb-takeover="R-7"]')) && await p.locator('.wt-pane.ro textarea').count() === 0, "opened there, it is the same read-only pane with 在 Terminal 接手");
  await shot(p, "terminals-1440-light.png");
  ok(!COST.test(await p.locator(".wt-sl").innerText()), "no cost words on the Terminals page", (await p.locator(".wt-sl").innerText()).match(COST)?.[0]);
  // a done Mission's lead runs on: its group says Done; a lead is never offered File under
  await p.evaluate(() => fetch("/api/missions/M-01", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "done" }) }));
  await p.goto(`${base}/?window=studio#/terminals`); await seen(p.locator('[data-sl-mission-done="M-01"]'), 15000);
  ok(await p.locator('[data-sl-mission-done="M-01"]').count() === 1 && (await leads(p)).some((t) => t.running), "a Mission marked done: its lead runs on, and its group says Done");
  await p.evaluate(() => fetch("/api/missions/M-01", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "active" }) }));
  ok(await p.evaluate(() => [...document.querySelectorAll("[data-sl-assign]")].every((b) => !b.closest("[data-sl-row]")?.querySelector(".wt-st")?.textContent?.includes("主 agent"))), "no File under on a lead's row");
  await ctx.close();

  // ---------- widths, themes, a phone ----------
  for (const [width, theme, ph] of [[1440, "dark", false], [390, "light", false], [390, "dark", false], [390, "light", true]]) {
    const c = await context({ width, height: width === 390 ? 844 : 900, theme, sandbox: true, phone: ph }), q = await c.newPage(); q.on("pageerror", (e) => errors.push(`${width} ${theme}: ${e}`));
    await q.goto(`${base}/?window=studio#/mission/M-01`); await seen(q.locator("[data-mission-dock]"), 20000); await q.waitForTimeout(900);
    const tag = `${width} ${theme}${ph ? " phone" : ""}`;
    ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll on the Mission page at ${tag}`);
    ok(!COST.test(await q.locator("[data-mission-page]").innerText()), `no cost words at ${tag}`, (await q.locator("[data-mission-page]").innerText()).match(COST)?.[0]);
    if (width === 390 && !ph) { await q.locator('[data-dock-tab="S-R-7"]').click(); await q.waitForTimeout(300);
      ok(await q.locator('[data-dock-pane="S-R-7"] .wt-rotag').isVisible() && await q.locator('[data-dock-pane="S-R-7"] [data-sb-takeover]').isVisible(), `at ${tag} the sandbox pane still says 沙盒 · 唯讀 and offers 接手`); }
    if (ph) ok(await q.locator("[data-mission-start-lead]").count() === 0 && await q.locator("[data-pr-hand]").count() === 0 && await q.locator("[data-sb-takeover]").count() === 0, "a phone gets no 開工, no 交給 workflow, no 接手");
    await shot(q, `mission-${width}-${theme}${ph ? "-phone" : ""}.png`);
    if (!ph) { await q.goto(`${base}/?window=studio#/terminals`); await q.waitForTimeout(900); await shot(q, `terminals-${width}-${theme}.png`); }
    await c.close();
  }
  // ---------- Studio restarts: the lead comes back to its conversation and waits ----------
  { const c = await context(), q = await c.newPage(); q.on("pageerror", (e) => errors.push(`restart: ${e}`));
    await q.goto(`${base}/?window=studio#/mission/M-01`); await seen(q.locator("[data-mission-dock]"), 20000);
    const was = (await leads(q)).find((t) => t.running);
    writeFileSync(join(was?.cwd ?? notes, ".trust-once"), ""); // the folder is untrusted for the resume: the trust prompt comes first
    const gone = new Promise((r) => app.once("exit", r)); app.kill("SIGTERM"); await gone;
    app = startApp(); app.stdout.resume(); app.stderr.resume(); await waitUp(base, app);
    await q.goto(`${base}/?window=studio#/mission/M-01`); await seen(q.locator("[data-mission-dock]"), 20000);
    const back = await until(async () => (await leads(q)).find((t) => t.running && t.id !== was?.id), 15000);
    ok(!!was && back?.resumed === true && /--model sonnet --resume <the conversation of M-01>/.test(back.command) && back.cwd === was.cwd, "after Studio restarts, the Mission's lead comes back to its conversation (--resume), in the folder it ran in", JSON.stringify([was?.id, back]));
    ok(await seen(q.locator("[data-lead-trust]"), 10000) && /主 agent 在等你確認信任這個資料夾/.test(await q.locator("[data-lead-trust]").innerText()) && await q.locator("[data-lead-resumed]").count() === 0, "stopped at Claude Code's trust prompt, the amber line says it waits for the folder to be trusted, not 已接回");
    await shot(q, "mission-lead-trust-1440-light.png");
    await q.evaluate((id) => fetch(`/api/terminals/${id}/input`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: "\r" }) }), back?.id);
    ok(await seen(q.locator("[data-lead-resumed]"), 10000) && /主 agent 已接回，等你說繼續/.test(await q.locator("[data-lead-resumed]").innerText()), "once trusted, the page's amber line says it is back and waits for the go");
    await shot(q, "mission-lead-resumed-1440-light.png");
    await c.close(); }
  ok(!readdirSync(join(home, ".claude")).length, "the stand-in wrote nothing to the (temporary) ~/.claude");
  ok(errors.length === 0, "no page errors", errors.join("\n"));
} catch (e) { ok(false, "mission-lead-ui threw", e?.stack ?? String(e)); }
finally { try { await browser?.close(); } catch {} try { app?.kill("SIGTERM"); } catch {} }
console.log(`\nmission-lead-ui: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
