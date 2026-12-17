import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// The roomy Mission page in a real browser (public/missions.js, public/terminals.js; docs/units/missions.md "UI"), against
// a stub Studio on temporary data with a stand-in `claude` (a shell script that prints a plan and waits at its prompt; no
// model is called; HOME is a temporary folder, so nothing reaches the real ~/.claude or ~/.codex). The Mission's PRs are
// fed from a fixture over the page's own read (GET /api/missions/<id>), each with the `source` Studio picked it up by:
//   no PR plan, no manual PR form in the header, no hero card, no back link, no dock title row or status bar;
//   the header: expanded before 開工 (the done chips and repositories), folded once a lead ran; ⋯ holds the Mission's actions;
//   the PR chips in the dock's tab row: the stage in words, the one waiting on the captain first and ringed, its aria-label
//   ("#21 可合併，等你 merge"); they fold into "PR 4 · 1 等你" when they do not fit, the tabs keep their labels;
//   the popover: each PR's labelled five-step track, how it was picked up (the lead's gh pr create, a branch, by hand with no
//   time for an older link), Enter opens it on its first control, arrows move, Esc closes it with the focus back on the chip,
//   a click elsewhere closes it;
//   the amber line only when something waits: the lead quiet at its prompt (「主 agent 在等你回覆它的計畫」, 回覆 gives its
//   terminal the keys), a PR to merge (合併 #21), and the sidebar counts it; a paused Mission's slate line with 繼續;
//   a `mission-pr-linked` event: a raised toast (.toast.x-toast) and the chip pulses, the keys stay in the terminal;
//   a redraw keeps the lead's xterm (the same element, the same size) and the focus in it; 390 px: no sideways scroll.
//   MISSION_ROOMY_SHOTS=<dir>  also write screenshots there
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { freePort, waitUp, withSession } from "./boot.mjs";
import { checkedTempDir } from "./lib/git-hygiene.mjs";

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, ".."), tmp = realpathSync(mkdtempSync(join(tmpdir(), "crew-mission-roomy-ui-")));
const home = join(tmp, "home"), state = join(tmp, "state"), data = join(tmp, "data"), runtime = join(tmp, "runtime"), bin = join(tmp, "bin");
for (const d of [home, state, data, bin, join(home, ".codex"), join(home, ".claude"), join(data, "missions")]) mkdirSync(d, { recursive: true });
let pass = 0, fail = 0, browser, app; const errors = [], shots = process.env.MISSION_ROOMY_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const ok = (v, n, extra = "") => { if (v) { pass++; console.log("ok " + n); } else { fail++; console.log(("FAIL " + n + " " + extra).trimEnd()); } };
const until = async (f, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 80)); } return null; };
const shot = async (p, name) => { if (shots) await p.screenshot({ path: join(shots, name) }); };
const COST = /\$\s?\d|\bcost\b|\bUSD\b|\bprice\b|\btokens?\b|成本|費用|花費|付費|計費|價格/i;

// the stand-in Claude Code: a plan, a question, then its prompt; it echoes what is typed
writeFileSync(join(bin, "claude"), ["#!/bin/sh", "printf '● 我打算這樣做：先開 README 的 PR，CI 交給 workflow。\\r\\n\\r\\n  這樣可以嗎？\\r\\n\\r\\n> '",
  "while read line; do printf 'You said: %s\\r\\n> ' \"$line\"; done"].join("\n") + "\n");
chmodSync(join(bin, "claude"), 0o755);
const notes = join(tmp, "notes"); mkdirSync(notes, { recursive: true });
// a folder material that is a git checkout of a GitHub repository: the header counts it as a repo, a plain folder as a folder
const ck = checkedTempDir("crew-mission-roomy-ui-repo-"), lab = join(ck, "lab"), G = ["-c", "user.name=T", "-c", "user.email=t@example.invalid"];
mkdirSync(lab, { recursive: true }); execFileSync("git", ["init", "-q", "-b", "main", lab]); writeFileSync(join(lab, "README.md"), "lab\n");
execFileSync("git", [...G, "add", "README.md"], { cwd: lab }); execFileSync("git", [...G, "commit", "-q", "-m", "init"], { cwd: lab }); execFileSync("git", ["remote", "add", "origin", "https://github.com/acme/lab.git"], { cwd: lab });
const at = "2026-12-16T00:00:00.000Z";
const mission = (o) => writeFileSync(join(data, "missions", `${o.id}.json`), JSON.stringify({ schema: 1, goal: "README 加一節「How to run the tests」，CI 跑同一個指令。", status: "active", emoji: "🧪",
  done: [{ id: "d1", text: "README 有這一節", checked: false, evidence: null }, { id: "d2", text: "CI 是綠的", checked: false, evidence: null }],
  materials: [{ id: "m1", kind: "folder", title: "notes", ref: notes, source: "manual", addedAt: at }], materialSeq: 1, tasks: [], prs: [], asks: [], createdAt: at, updatedAt: at, ...o }));
mission({ id: "M-01", title: "Before the start", materials: [{ id: "m1", kind: "folder", title: "notes", ref: notes, source: "manual", addedAt: at }, { id: "m2", kind: "folder", title: "lab", ref: lab, source: "manual", addedAt: at }], materialSeq: 2 });
mission({ id: "M-02", title: "Docs and CI" });
mission({ id: "M-03", title: "On hold", status: "paused" });
// what the backend answers for each PR (PR watch's stage, and how Studio picked it up)
const today = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };
const pr = (n, title, stage, you, source) => ({ id: `acme/lab#${n}`, title, url: `https://github.com/acme/lab/pull/${n}`, stage, found: true, gone: false, liveAt: null, watch: null, missed: [], you, ...(source ? { source } : {}) });
const PRS = [pr(21, "README: How to run the tests", "merge", true, { via: "lead-hook", at: today(12, 6), terminal: null, branch: "docs/how-to-run-tests" }),
  pr(22, "CI: run the tests", "review", false, { via: "branch", at: today(12, 9), terminal: null, branch: "ci/run-tests" }),
  pr(23, "CONTRIBUTING: link the tests", "review", false, { via: "manual", at: null, terminal: null, branch: null }),
  pr(24, "chore: align the test command", "fix", false, null)];
const BUN = process.versions.bun ? process.execPath : execFileSync("which", ["bun"], { encoding: "utf8" }).trim();
const TOKEN = "mission-roomy-ui-session";
const env = { ...process.env }; for (const k of ["GITHUB_TOKEN", "GH_TOKEN", "CREW_GITHUB_TOKEN", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR", "CREW_BROWSER", "CREW_APP_WINDOW"]) delete env[k];
try {
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  app = spawn(BUN, ["src/server.ts"], { cwd: root, stdio: ["ignore", "pipe", "pipe"], env: { ...env, HOME: home, CODEX_HOME: join(home, ".codex"), PATH: `${bin}:${dirname(BUN)}:/usr/bin:/bin:/usr/sbin:/sbin`, SHELL: "/bin/sh",
    CREW_SESSION_TOKEN: TOKEN, CREW_PORT: String(port), CREW_DATA: data, CREW_FM_STATE: state, CREW_GH: "0", CREW_GH_NO_CLI: "1", CREW_CHAT_PROVIDER: "stub",
    CREW_INSTALL_RUNNER: "mock", CREW_NO_REAL_INSTALL: "1", CREW_SANDBOX: "0", CREW_TERMINAL_IDLE_MS: "400", CREW_TERMINAL_MAX: "30", CREW_RUNTIME_DIR: runtime, CREW_OPEN_TOOL: "/usr/bin/true", CREW_DEFAULTS_TOOL: "/nonexistent/defaults",
    CREW_HOST_CODEX_BIN: join(here, "stub-host-codex.mjs"), CREW_HOST_CLAUDE_BIN: join(here, "stub-host-claude.mjs"), CREW_HOST_CLAUDE_PROJECTS: join(home, ".claude/projects") } });
  app.stdout.resume(); app.stderr.resume(); await waitUp(base, app);
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
  browser = withSession(await chromium.launch({ headless: true }), base, TOKEN);
  // feed: which of PRS the page's read of M-02 carries (the backend's PR tracking, stubbed)
  const feed = { prs: [] };
  const context = async ({ width = 1440, height = 900, chat = false, theme = "light" } = {}) => {
    const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: theme });
    await ctx.addInitScript((chat) => { Object.defineProperty(Navigator.prototype, "platform", { get: () => "MacIntel" }); try { localStorage.setItem("crew.lang", "zh-TW"); localStorage.setItem("crew.onboarding.journey.dismissed.v1", "1"); localStorage.setItem("crew.chatOpen", chat ? "1" : "0"); } catch {} }, chat);
    await ctx.route(/\/api\/missions\/M-02$/, async (r) => { if (r.request().method() !== "GET") return r.continue(); try { const res = await r.fetch(); const j = await res.json(); j.prs = feed.prs; j.mission.prs = feed.prs.map((p) => p.id); await r.fulfill({ response: res, json: j }); } catch {} });
    await ctx.route(/\/api\/missions$/, async (r) => { if (r.request().method() !== "GET") return r.continue(); try { const res = await r.fetch(); const j = await res.json(); for (const m of j.missions) if (m.id === "M-02") m.prs = { ...m.prs, total: feed.prs.length, merge: feed.prs.filter((p) => p.stage === "merge").length }; await r.fulfill({ response: res, json: j }); } catch {} });
    return ctx; };
  const ready = async (p, id) => { await p.goto(`${base}/?window=studio#/mission/${id}`); await p.waitForSelector(`[data-mission-page="${id}"]:not([data-loading]) [data-mission-dock]`, { timeout: 20000 }); await p.waitForTimeout(500); };
  const active = (p) => p.evaluate(() => { const a = document.activeElement; if (!a || a === document.body) return "BODY"; const d = [...a.attributes].find((x) => x.name.startsWith("data-")); return d ? `${d.name}=${d.value}` : a.className || a.tagName; });
  const removed = (p) => p.evaluate(() => ({ hero: !!document.querySelector(".ms-hero"), plan: !!document.querySelector(".ms-plan, [data-plan-pr], [data-pr-hand]"), back: !!document.querySelector(".ms-back"),
    dockTitle: !!document.querySelector(".ms-dock-h h2, .ms-dock-sbar"), calm: !!document.querySelector(".ms-calm"), headLink: !!document.querySelector(".rm-head [data-link-ref], .rm-screen [data-link-ref]"), status: !!document.querySelector("[data-mission-status]") }));

  // ---------- before 開工 ----------
  const ctx = await context(), p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(`1440: ${e}`));
  await ready(p, "M-01");
  const r1 = await removed(p);
  ok(Object.values(r1).every((v) => !v), "no hero card, no PR plan or manual PR form above the dock, no back link, no dock title row or status bar, no empty 等你處理 box", JSON.stringify(r1));
  ok(await p.locator('[data-mission-fold][aria-expanded="true"]').count() === 1 && await p.locator(".rm-detail [data-done-chip]").count() === 2 && await p.locator(".rm-detail [data-repo]").count() >= 1, "before 開工 the header is expanded: the goal, the done chips, the repositories");
  ok(await p.locator(".rm-wait").count() === 0, "nothing waits: no amber line");
  const repos = await p.locator(".rm-detail [data-repo]").evaluateAll((es) => es.map((e) => ({ name: e.dataset.repo, off: e.classList.contains("off") })));
  ok((await p.locator("[data-mission-fold]").innerText()).replace(/\s+/g, " ").trim() === "完成條件 0/2 · 1 個 repo · 1 個資料夾" && repos.some((r) => r.name === "acme/lab" && !r.off) && repos.some((r) => r.name === "notes"),
    "a folder that is a checkout of github.com/acme/lab counts and shows as that repo, a plain folder as a folder (「1 個 repo · 1 個資料夾」)", JSON.stringify([await p.locator("[data-mission-fold]").innerText(), repos]));
  const flat = async (q) => q.evaluate(() => { const m = document.getElementById("main"), s = document.querySelector(".rm-screen"), pg = document.querySelector("[data-mission-page]");
    return { scroll: m.scrollHeight - m.clientHeight, below: [...pg.children].filter((c) => c !== s && c.getBoundingClientRect().height > 0).length, bottom: Math.round(document.querySelector("[data-mission-dock]").getBoundingClientRect().bottom), h: innerHeight }; });
  const f1 = await flat(p);
  ok(f1.scroll <= 0 && f1.below === 0 && f1.bottom <= f1.h && f1.bottom > f1.h - 40, "1440: the page does not scroll; nothing is drawn below the dock, which ends at the window's foot", JSON.stringify(f1));
  // Tasks and links, Materials and Asks: ⋯ 資料與詢問 opens them in a sheet over the dock; Esc (or ×) closes it
  ok(await p.locator('[data-sec="materials"], [data-sec="asks"], [data-sec="running"]').count() === 0, "Tasks and links, Materials and Asks are not drawn until asked for");
  await p.locator("[data-mission-menu]").click(); await p.locator(".rm-menu [data-mission-more-open]").click();
  ok(await until(async () => (await p.locator('[data-mission-more] [data-sec="materials"], [data-mission-more] [data-sec="asks"], [data-mission-more] [data-sec="running"]').count()) === 3 && (await active(p)) === "data-more-close=1"), "⋯ 資料與詢問 opens them in a sheet, the focus on its close button", await active(p));
  const f2 = await flat(p), sheet = await p.evaluate(() => { const s = document.querySelector("[data-mission-more]").getBoundingClientRect(), d = document.querySelector("[data-mission-dock]").getBoundingClientRect(); return { inDock: s.top >= d.top - 1 && s.bottom <= d.bottom + 1, scrolls: getComputedStyle(document.querySelector("[data-mission-more]")).overflowY }; });
  ok(f2.scroll <= 0 && sheet.inDock && sheet.scrolls === "auto", "the sheet lies over the dock and scrolls inside itself; the page still does not scroll", JSON.stringify({ f2, sheet }));
  await p.keyboard.press("Escape");
  ok(await until(async () => !(await p.locator("[data-mission-more]").count()) && (await active(p)) === "data-mission-menu=1"), "Esc closes the sheet, the focus back on ⋯", await active(p));
  ok(/開工後，主 agent 的 terminal 在這裡/.test(await p.locator("[data-mission-term-none]").innerText()) && await p.locator('[data-mission-start-lead="dock"]').count() === 1, "the dock offers 開工");
  // ⋯: Enter opens it on its first item, arrows move, Esc closes it with the focus back on ⋯
  await p.focus("[data-mission-menu]"); await p.keyboard.press("Enter");
  ok(await until(async () => (await active(p)) === "data-mi=0"), "⋯ opens on its first item", await active(p));
  await p.keyboard.press("ArrowDown"); ok((await active(p)) === "data-mi=1", "ArrowDown moves in the menu", await active(p));
  const items = await p.locator('.rm-menu [role="menu"] [role="menuitem"]').allInnerTexts();
  ok(["暫停這個任務目標", "標記完成", "手動連結 Task 或 PR…", "從未歸檔加入", "刪除這個任務目標"].every((x) => items.includes(x)), "⋯ holds pause, mark done, link by hand, from Unfiled, delete", JSON.stringify(items));
  await p.keyboard.press("Escape");
  ok(await until(async () => (await active(p)) === "data-mission-menu=1" && !(await p.locator('.rm-menu [role="menu"]').count())), "Esc closes ⋯ and gives the focus back to it", await active(p));
  await shot(p, "A-1440-light.png");

  // ---------- 開工, the lead waits at its prompt ----------
  await p.goto(`${base}/?window=studio#/mission/M-02`); await p.waitForSelector('[data-mission-page="M-02"]:not([data-loading]) [data-mission-start-lead="dock"]', { timeout: 20000 });
  ok(await p.locator('[data-mission-fold][aria-expanded="true"]').count() === 1, "M-02 before 開工: expanded");
  await p.locator('[data-mission-start-lead="dock"]').click();
  const line = await until(async () => { const t = await p.locator(".rm-wait[data-pending-lead]").allInnerTexts(); return t[0]; }, 12000);
  ok(/主 agent 在等你回覆它的計畫/.test(line || "") && /回覆/.test(line || ""), "the lead quiet at its prompt: one amber line 「主 agent 在等你回覆它的計畫」 with 回覆", line);
  ok(await until(async () => (await p.locator('[data-mission-fold]').getAttribute("aria-expanded")) === "false"), "once a lead runs the header is folded");
  ok(await p.evaluate(() => document.querySelectorAll("[data-dock-pane]").length === 1 && !document.querySelector("[data-dock-pane] .wt-pn") && /merge|notes/.test(document.querySelector("[data-dock-pane] .wt-ph")?.textContent || "")), "the dock: Single by default, a thin pane header (state, folder, branch; the tab names it)");
  ok(await until(async () => (await p.locator('[data-mission-nav="M-02"] .count.attn').innerText().catch(() => "")) === "1"), "the sidebar counts the waiting lead");
  await p.evaluate(() => document.activeElement?.blur());
  await p.locator("[data-lead-reply]").click();
  ok(await until(() => p.evaluate(() => !!document.activeElement?.closest?.("[data-dock-pane] .xterm"))), "回覆 gives the lead's terminal the keys", await active(p));
  await p.keyboard.type("ok\r", { delay: 10 });
  ok(await until(() => p.evaluate(() => /You said: ok/.test([...document.querySelectorAll("[data-dock-pane] .xterm-rows > div")].map((d) => d.textContent).join("\n")))), "and what is typed reaches it");

  // ---------- the PRs: chips, the one waiting first, the amber line names its action ----------
  feed.prs = PRS.slice(0, 2); await p.reload(); await p.waitForSelector('[data-mission-page="M-02"]:not([data-loading]) [data-pr-chip]', { timeout: 20000 }); await p.waitForTimeout(400);
  const chips = await p.locator("[data-pr-chip]").evaluateAll((es) => es.map((e) => ({ id: e.dataset.prChip, text: e.textContent, label: e.getAttribute("aria-label"), you: e.classList.contains("you") })));
  ok(chips.length === 2 && chips[0].id === "acme/lab#21" && chips[0].you && /#21.*可合併/.test(chips[0].text) && /#22.*審查中/.test(chips[1].text), "a chip per PR from the Mission's prs, the stage in words, the one waiting on the captain first and ringed", JSON.stringify(chips));
  ok(chips[0].label === "#21 可合併，等你 merge" && chips[1].label === "#22 審查中", "each chip says it for a screen reader (「#21 可合併，等你 merge」)", JSON.stringify(chips.map((c) => c.label)));
  const merge = await p.locator(".rm-wait[data-pending-pr]").first();
  ok(/#21 可合併/.test(await merge.innerText()) && (await merge.locator("a.btn").innerText()) === "合併 #21" && (await merge.locator("a.btn").getAttribute("href")) === "#/prs?pr=acme%2Flab%2321", "the amber line: #21 to merge, its button 合併 #21", await merge.innerText());
  await shot(p, "D-1440-light.png");
  // the popover, from the keyboard
  await p.focus('[data-pr-chip="acme/lab#21"]'); await p.keyboard.press("Enter");
  ok(await until(async () => (await active(p)) === "data-pop-i=0" && await p.locator('.rm-pop[role="dialog"]').count() === 1), "Enter on a chip opens the popover (a dialog) on its first control", await active(p));
  await p.keyboard.press("ArrowDown"); ok((await active(p)) === "data-pop-i=1", "ArrowDown moves in the popover", await active(p));
  const rows = await p.locator(".rm-pop [data-pr-row]").evaluateAll((es) => es.map((e) => ({ id: e.dataset.prRow, steps: [...e.querySelectorAll(".rm-lt-s small")].map((s) => s.textContent).join(" "), track: e.querySelector(".rm-lt")?.getAttribute("aria-label"),
    at: e.querySelector(".rm-lt-s.at small")?.textContent, src: e.querySelector("[data-pr-source]")?.dataset.prSource, prov: e.querySelector(".rm-prov")?.textContent, open: e.querySelector("[data-pr-open]")?.getAttribute("href") })));
  ok(rows.length === 2 && rows.every((r) => r.steps === "review fix merge 部署 上線") && rows[0].at === "merge" && /目前在 merge/.test(rows[0].track), "each PR's labelled track: review · fix · merge · 部署 · 上線, at its stage", JSON.stringify(rows));
  ok(rows[0].src === "lead-hook" && /主 agent 執行 gh pr create 時自動加入 · 12:06/.test(rows[0].prov) && rows[1].src === "branch" && /在分支 ci\/run-tests 上找到 · 12:09/.test(rows[1].prov), "how each was picked up, from its source", JSON.stringify(rows.map((r) => r.prov)));
  ok(rows[0].open === "https://github.com/acme/lab/pull/21", "開 PR opens it on GitHub");
  await p.keyboard.press("Escape");
  ok(await until(async () => (await active(p)) === "data-pr-chip=acme/lab#21" && !(await p.locator(".rm-pop").count())), "Esc closes it, the focus back on the chip", await active(p));
  await p.locator('[data-pr-chip="acme/lab#22"]').click(); await p.waitForSelector(".rm-pop");
  await p.locator(".rm-head .rm-title").click({ position: { x: 4, y: 4 } }).catch(() => {}); await p.mouse.click(700, 60);
  ok(await until(async () => !(await p.locator(".rm-pop").count())), "a click elsewhere closes it");

  // ---------- a PR picked up live: a raised toast, the chip pulses, the keys stay in the terminal ----------
  await p.locator("[data-dock-pane] .xterm").first().click(); await p.keyboard.type("x");
  const xtermBefore = await p.evaluate(() => { window.__xt = document.querySelector("[data-dock-pane] .xterm"); return document.activeElement?.closest?.(".xterm") === window.__xt; });
  const size = await p.evaluate(() => { const r = window.__xt.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; });
  feed.prs = PRS.slice(0, 3);
  await p.evaluate(() => LIVE.es.dispatchEvent(new MessageEvent("mission-pr-linked", { data: JSON.stringify({ mission: "M-02", pr: "acme/lab#23", source: { via: "lead-hook", at: new Date().toISOString(), terminal: null, branch: null } }) })));
  const toast = await until(async () => { const t = p.locator(".toast.x-toast [data-pr-linked-toast]"); return (await t.count()) ? t.first().innerText() : null; });
  ok(toast === "#23 已加入追蹤（主 agent 剛開的 PR）", "the event says it in a raised toast (.toast.x-toast)", toast);
  ok(await until(() => p.locator('[data-pr-chip="acme/lab#23"].new').count()), "the new chip pulses");
  ok(xtermBefore && await p.evaluate(() => document.activeElement?.closest?.(".xterm") === window.__xt && window.__xt.isConnected), "the keys stay in the lead's terminal (no focus taken)", await active(p));
  ok(await p.evaluate((size) => { const r = window.__xt.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}` === size; }, size), "the redraw kept the same xterm at the same size (not rebuilt, not refitted)");
  const tb = await p.evaluate(() => { const t = document.querySelector(".toast.x-toast").getBoundingClientRect(), x = document.querySelector("[data-dock-pane] .xterm-screen").getBoundingClientRect(); return [Math.round(t.bottom), Math.round(x.bottom)]; });
  ok(tb[0] < tb[1] - 40, "the toast sits above the terminal's input line", JSON.stringify(tb));
  // a source-less (older) link reads as added by hand, with no time
  await p.locator('[data-pr-chip="acme/lab#23"]').click(); await p.waitForSelector('.rm-pop [data-pr-row="acme/lab#23"]');
  ok(/^手動加入$/.test((await p.locator('.rm-pop [data-pr-row="acme/lab#23"] .rm-prov').innerText()).trim()), "a PR linked by hand before sources: 「手動加入」, no time", await p.locator('.rm-pop [data-pr-row="acme/lab#23"] .rm-prov').innerText());
  await p.keyboard.press("Escape");
  await ctx.close();

  // ---------- four PRs at 1280 with Firstmate open: the chips fold, the tabs win ----------
  feed.prs = PRS;
  const c2 = await context({ width: 1280, height: 720, chat: true }), q = await c2.newPage(); q.on("pageerror", (e) => errors.push(`1280: ${e}`));
  await ready(q, "M-02"); await q.waitForSelector(".rm-prs");
  const sum = q.locator("[data-pr-sum]");
  ok(await sum.count() === 1 && (await sum.innerText()).replace(/\s+/g, " ").trim() === "PR 4 · 1 等你" && await q.locator("[data-pr-chip]").count() === 0, "four PRs that do not fit fold into 「PR 4 · 1 等你」", await sum.innerText().catch(() => ""));
  ok(await q.locator(".ms-dtab").evaluateAll((es) => es.length > 0 && es.every((t) => t.scrollWidth <= t.clientWidth + 1)), "the tabs keep their labels");
  ok(/4 個 PR，1 個等你/.test(await sum.getAttribute("aria-label")), "the folded chip says it for a screen reader", await sum.getAttribute("aria-label"));
  const fq = await q.evaluate(() => { const m = document.getElementById("main"); return m.scrollHeight - m.clientHeight; });
  ok(fq <= 0, "1280x720 with Firstmate open: the page does not scroll either", String(fq));
  await sum.click(); ok(await q.locator(".rm-pop [data-pr-row]").count() === 4 && (await q.locator(".rm-pop [data-pr-row]").first().getAttribute("data-pr-row")) === "acme/lab#21", "it opens all four, the one waiting first");
  ok(!(await q.locator('.rm-pop [data-pr-row="acme/lab#24"] [data-pr-source]').getAttribute("data-pr-source")).localeCompare("manual"), "no source at all reads as by hand");
  await shot(q, "F-1280fm-light.png"); await c2.close();

  // ---------- paused ----------
  const c3 = await context(), r = await c3.newPage(); r.on("pageerror", (e) => errors.push(`paused: ${e}`));
  await ready(r, "M-03");
  ok(/已暫停/.test(await r.locator("[data-mission-paused-line]").innerText()) && await r.locator("[data-mission-paused-line] [data-mission-resume]").innerText() === "繼續" && /已暫停 ·/.test(await r.locator("[data-mission-fold]").innerText()), "a paused Mission: the slate line 「已暫停 · 繼續」 and its word in the header");
  ok(await r.locator(".rm-wait:not(.rm-paused)").count() === 0, "and no amber line");
  await r.locator("[data-mission-resume]").click();
  ok(await until(async () => (await r.evaluate(() => fetch("/api/missions/M-03").then((x) => x.json()))).mission.status === "active" && !(await r.locator("[data-mission-paused-line]").count())), "繼續 resumes it");
  await c3.close();

  // ---------- 390 and dark ----------
  for (const [width, theme] of [[390, "light"], [1440, "dark"]]) {
    const c = await context({ width, height: width === 390 ? 844 : 900, theme }), s = await c.newPage(); s.on("pageerror", (e) => errors.push(`${width} ${theme}: ${e}`));
    await ready(s, "M-02");
    ok(await s.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll at ${width} ${theme}`);
    ok(!COST.test(await s.locator("[data-mission-page]").innerText()), `no cost words at ${width} ${theme}`);
    if (width === 390) { const fab = await s.evaluate(() => { const d = document.querySelector(".ms-dock").getBoundingClientRect(), f = document.getElementById("chatFab")?.getBoundingClientRect(); const m = document.getElementById("main"); m.scrollTop = m.scrollHeight; return { wrap: getComputedStyle(document.querySelector(".rm-wait-t")).whiteSpace }; });
      ok(fab.wrap === "normal", "390: the amber line may wrap"); }
    await shot(s, `D-${width}-${theme}.png`); await c.close();
  }
  ok(!readdirSync(join(home, ".claude")).length, "the stand-in wrote nothing to the (temporary) ~/.claude");
  ok(errors.length === 0, "no page errors", errors.join("\n"));
} catch (e) { ok(false, "mission-roomy-ui threw", e?.stack ?? String(e)); }
finally { try { await browser?.close(); } catch {} try { app?.kill("SIGTERM"); } catch {} }
console.log(`\nmission-roomy-ui: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
