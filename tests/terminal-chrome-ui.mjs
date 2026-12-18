import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// The terminal page's chrome in a real browser (public/terminals.js, public/term-keys.js, docs/units/web-terminal.md
// "Tabs, panes and keys", "The page"): the session list beside one slim strip (the list's button, tabs with a title and a state
// dot each, a new tab, ⋯), each pane under a slim header, a status bar, and the terminal is the rest.
//   a pane's header names it and holds split, zoom, ⋯ and × (Close: it stops the terminal and takes it off the list, twice
//   for one at work; never Stop or Remove); a right-click on a tab or a terminal opens one menu model (Close last); the terminal
//   is at least the window's height less 104 px at 1440 x 900;
//   every action the page once had a button for is a ⌘ chord on a Mac (Launch, Stop, Restart, Remove, Send for review,
//   Retry, Open in a Studio window, new and close tab, split, zoom, clear, close pane, go to, keys, the menu itself), and
//   each is an item of the ⋯ menu that does the same; the menu's ? lists the keys; plain keys and Ctrl chords reach the shell;
//   at 390 px the menu fits with no sideways scroll; in Traditional Chinese the menu speaks it.
// Stub server, temporary data, login shells and plain commands only (a stand-in claude prints a Remote Control link, as
// one the captain turned on would).
//   TERMINAL_CHROME_SHOTS=<dir>  also write screenshots there
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { freePort, waitUp, withSession } from "./boot.mjs";
import { seedMission } from "./lib/terminal-mission.mjs";
import { checkedTempDir } from "./lib/git-hygiene.mjs";

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, ".."), tmp = mkdtempSync(join(tmpdir(), "crew-terminal-chrome-ui-"));
const home = join(tmp, "home"), state = join(tmp, "state"), data = join(tmp, "data"), runtime = join(tmp, "runtime"), bin = join(tmp, "bin");
for (const d of [home, state, data, bin, join(home, ".codex")]) mkdirSync(d, { recursive: true });
writeFileSync(join(home, ".profile"), "PS1='\\W$ '\n");
let pass = 0, fail = 0, browser, app; const errors = [], shots = process.env.TERMINAL_CHROME_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const ok = (v, n, extra = "") => { if (v) { pass++; console.log("ok " + n); } else { fail++; console.log(("FAIL " + n + " " + extra).trimEnd()); } };
const seen = async (loc, timeout = 8000) => { try { await loc.first().waitFor({ timeout }); return true; } catch { return false; } };
const until = async (f, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 80)); } return null; };
const shot = async (p, name) => { if (shots) await p.screenshot({ path: join(shots, name) }); };
// the project is a git repository (Send for review), in a checked temp folder
const ck = checkedTempDir("crew-terminal-chrome-ui-repo-"), repo = join(ck, "orbit-app"); mkdirSync(repo, { recursive: true });
const G = ["-c", "user.name=T", "-c", "user.email=t@example.invalid"];
execFileSync("git", ["init", "-q", "-b", "main", repo]); writeFileSync(join(repo, "README.md"), "fixture\n");
execFileSync("git", [...G, "add", "README.md"], { cwd: repo }); execFileSync("git", [...G, "commit", "-q", "-m", "init"], { cwd: repo });
writeFileSync(join(data, "projects.json"), JSON.stringify([{ id: "orbit", name: "orbit-app", path: repo, base: "main", sensitive: [], proposed: null, proposedAt: null, approvedAt: null, enabled: true }]));
// terminals are Mission-based: the launcher starts in a folder of a Mission (docs/units/web-terminal.md, "Missions")
seedMission(data, { folders: [repo] });
// open(1)'s stand-in for Open in a Studio window: records each call, opens nothing
const openLog = join(tmp, "open.log"), openStub = join(bin, "fake-open");
writeFileSync(openStub, `#!/bin/sh\nprintf '%s\\0' "$@" >> "${openLog}"\nprintf '\\036' >> "${openLog}"\nexit 0\n`); chmodSync(openStub, 0o755);
// a stand-in claude that prints a Remote Control link and echoes what it reads
writeFileSync(join(bin, "claude"), `#!/bin/sh
if [ "$1" = "--help" ]; then echo "  --remote-control [name]   Start an interactive session with Remote Control enabled"; exit 0; fi
printf '/remote-control is active \\302\\267 Continue here, on your phone, or at https://claude.ai/code/rc-CHROMEFAKE42\\r\\n'
while :; do printf '\\r\\n> '; IFS= read -r line || exit 0; printf 'you said %s\\r\\n' "$line"; done
`); chmodSync(join(bin, "claude"), 0o755);
const BUN = process.versions.bun ? process.execPath : execFileSync("which", ["bun"], { encoding: "utf8" }).trim();
const TOKEN = "terminal-chrome-ui-session";
const env = { ...process.env }; for (const k of ["GITHUB_TOKEN", "GH_TOKEN", "CREW_GITHUB_TOKEN", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR", "CREW_BROWSER", "CREW_APP_WINDOW"]) delete env[k];
const MAC = { platform: "MacIntel", uad: "macOS" };
try {
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  app = spawn(BUN, ["src/server.ts"], { cwd: root, stdio: ["ignore", "pipe", "pipe"], env: { ...env, HOME: home, CODEX_HOME: join(home, ".codex"), PATH: `${bin}:${dirname(BUN)}:/usr/bin:/bin:/usr/sbin:/sbin`, SHELL: "/bin/sh",
    CREW_SESSION_TOKEN: TOKEN, CREW_PORT: String(port), CREW_DATA: data, CREW_FM_STATE: state, CREW_MAIN_PROJECT: repo, CREW_GH: "0", CREW_GH_NO_CLI: "1", CREW_CHAT_PROVIDER: "stub",
    CREW_INSTALL_RUNNER: "mock", CREW_NO_REAL_INSTALL: "1", CREW_SANDBOX: "0", CREW_TERMINAL_IDLE_MS: "400", CREW_TERMINAL_MAX: "30", CREW_RUNTIME_DIR: runtime, CREW_OPEN_TOOL: openStub, CREW_DEFAULTS_TOOL: "/nonexistent/defaults",
    CREW_HOST_CODEX_BIN: join(here, "stub-host-codex.mjs"), CREW_HOST_CLAUDE_BIN: join(here, "stub-host-claude.mjs"), CREW_HOST_CLAUDE_PROJECTS: join(home, ".claude/projects") } });
  app.stdout.resume(); await waitUp(base, app);
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
  browser = withSession(await chromium.launch({ headless: true }), base, TOKEN);
  const context = async ({ width = 1440, height = 900, lang = "en" } = {}) => { const ctx = await browser.newContext({ viewport: { width, height } });
    await ctx.addInitScript(([os, lang]) => { Object.defineProperty(Navigator.prototype, "platform", { get: () => os.platform }); Object.defineProperty(Navigator.prototype, "userAgentData", { get: () => ({ platform: os.uad }) });
      try { localStorage.setItem("crew.lang", lang); localStorage.setItem("crew.onboarding.journey.dismissed.v1", "1"); } catch {} }, [MAC, lang]);
    return ctx; };
  const list = (p) => p.evaluate(() => fetch("/api/terminals").then((r) => r.json()).then((j) => j.terminals));
  const panes = (p) => p.$$eval(".wt-stage .wt-pane[data-pane]", (es) => es.map((e) => ({ pane: e.dataset.pane, term: e.dataset.termPane, focus: e.classList.contains("focus") })));
  const tabs = (p) => p.$$eval(".wt-tabs [data-term-tab]", (es) => es.map((e) => ({ id: e.dataset.termTab, sel: e.getAttribute("aria-selected") === "true", state: e.querySelector("[data-term-state]")?.dataset.termState })));
  const focused = async (p) => (await panes(p)).find((x) => x.focus);
  const urlId = (p) => decodeURIComponent(p.url().split("/terminals/")[1]?.split("?")[0] || "");
  const rows = (p, term) => p.locator(`.wt-pane[data-term-pane="${term}"] .xterm-rows`).innerText().catch(() => "");
  const spy = (p) => p.evaluate(() => { window.__xk = []; for (const t of document.querySelectorAll(".wt-xterm")) if (!t.__spied) { t.__spied = 1; t.addEventListener("keydown", (e) => window.__xk.push(e.code + (e.metaKey ? "+M" : "") + (e.altKey ? "+A" : "") + (e.ctrlKey ? "+C" : "")), true); } });
  const reached = (p) => p.evaluate(() => window.__xk);
  const menu = async (p) => { if ((await p.locator("[data-term-menu]").getAttribute("aria-expanded")) !== "true") await p.locator("[data-term-menu]").click(); await seen(p.locator("[data-term-menu-pop]"), 3000); };
  const items = async (p) => { await menu(p); const v = await p.$$eval("[data-term-menu-pop] [data-term-mi]", (es) => es.map((e) => e.dataset.termMi)); await p.keyboard.press("Escape"); return v; };
  const viaMenu = async (p, act) => { await menu(p); await p.locator(`[data-term-menu-pop] [data-term-mi="${act}"]`).click(); };
  const settle = async (p, term) => { await seen(p.locator(`.wt-pane[data-term-pane="${term}"] .xterm-rows`), 10000); await p.waitForTimeout(350); };
  // each former button, done twice: by its chord and by its ⋯ menu item
  const both = async (p, label, chord, act, check, prep) => { for (const how of ["key", "menu"]) { const ctx = prep ? await prep() : null;
    if (how === "key") await p.keyboard.press(chord); else await viaMenu(p, act);
    ok(await until(() => check(ctx), 10000), `${label}: ${how === "key" ? chord : `⋯ › ${act}`}`,
      process.env.DEBUG ? JSON.stringify({ ctx, url: p.url(), focus: await focused(p), page: await p.evaluate(() => crewTerminals.list.map((t) => [t.id, t.running, t.state])), api: (await list(p)).map((t) => [t.id, t.running]) }) : ""); } };

  // ---------- a Mac, in a Studio window (every ⌘ chord reaches the page), 1440 x 900 ----------
  const ctx = await context(), p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(`mac: ${e}`));
  // the Pull requests page's list (GET /api/prs), stubbed: a pull request on each branch the shells here run on
  const PRS = { rows: [["main", 7], ["agent/chrome", 8]].map(([headRef, n]) => ({ id: `example/orbit-app#${n}`, number: n, title: `feat: pr ${n}`, project: { id: "orbit", name: "orbit-app" }, headRef, next: { kind: "approve", rule: "approvals", who: [] } })), merged: [] };
  await ctx.route(/\/api\/prs$/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(PRS) }));
  await p.goto(`${base}/?window=studio#/terminals`); await seen(p.locator("[data-preset=shell]"));
  // nothing yet: the same layout as ever, the session list beside an empty pane area that holds the launcher (no old page)
  const empty = await p.evaluate(() => ({ list: !!document.querySelector(".wt-full > .wt-sl"), strip: !!document.querySelector(".wt-work > .wt-bar"), bar: !!document.querySelector(".wt-work > .wt-sbar"),
    inline: !!document.querySelector("[data-term-void] .wt-new [data-preset=shell]") && !!document.querySelector("[data-term-void] .wt-new #termCmd") && !!document.querySelector("[data-term-void] [data-term-warning]")
      && !!document.querySelector("[data-term-void] .wt-new #termMission") && !!document.querySelector("[data-term-void] .wt-new #termFolder") && !document.querySelector("#termProject"),
    old: document.querySelectorAll(".wt-grid, .wt-side, .wt-launch, [data-lt='terminals'], .wt-item").length, pop: document.querySelectorAll("[data-term-launchpop]").length }));
  ok(empty.list && empty.strip && empty.bar && empty.inline && !empty.old && !empty.pop, "no terminal yet: the session list, the strip and the status bar, and the empty pane area holds the launcher (Mission, folder, presets, warning, command)", JSON.stringify(empty));
  await p.locator("[data-preset=shell]").click();
  ok(await until(async () => (await panes(p)).length === 1), "a shell starts in a tab of its own");
  const t1 = (await focused(p)).term; await settle(p, t1);

  // the chrome: the session list, one strip (the list's button, tabs, a new tab, ⋯), a slim header over each pane, the status bar
  const chrome = await p.evaluate(() => ({ heads: [...document.querySelectorAll(".wt-stage .wt-pane")].map((e) => e.firstElementChild?.classList.contains("wt-ph")),
    headActs: [...document.querySelectorAll(".wt-pane .wt-ph button")].map((b) => b.dataset.paneAct),
    headText: document.querySelector(".wt-pane .wt-ph")?.textContent || "",
    paneOther: document.querySelectorAll(".wt-pane a:not([data-pane-mission]), .wt-pane select, .wt-pane input:not(.xterm-helper-textarea), .wt-xterm button").length,
    bars: document.querySelectorAll(".wt-pbar, .wt-dhead, .wt-status, .wt-appwin, .wt-tools, [data-term-status], [data-term-appwin]").length,
    stripButtons: [...document.querySelectorAll(".wt-bar > button, .wt-bar > .wt-more > button")].map((b) => b.dataset.termList ? "list" : b.dataset.termNewtab ? "newTab" : b.dataset.termGoto ? "goto" : b.dataset.termKeysBtn ? "keys" : b.dataset.termMenu ? "menu" : b.textContent.trim()),
    tab: [...document.querySelectorAll(".wt-tabs [data-term-tab]")].map((e) => [...e.children].map((c) => c.className)),
    listed: [...document.querySelectorAll(".wt-sl [data-sl-row]")].map((e) => e.dataset.slRow), counts: document.querySelector(".wt-sbar [data-term-counts][aria-live]")?.dataset.termCounts,
    live: document.querySelectorAll(".wt-sbar[role=status], .wt-sbar[aria-live]").length, checkouts: document.querySelectorAll("[data-sl-checkout], .wt-wh").length,
    branch: document.querySelector(".wt-sl [data-sl-row] [data-sl-branch]")?.dataset.slBranch, folder: document.querySelector(".wt-sl [data-sl-row] [data-sl-folder]")?.dataset.slFolder,
    mission: document.querySelector(".wt-sl [data-sl-mission]")?.dataset.slMission, projects: document.querySelectorAll(".wt-sl [data-sl-project], .wt-pj").length,
    headMission: document.querySelector(".wt-pane .wt-ph [data-pane-mission]")?.dataset.paneMission }));
  ok(chrome.heads.length === 1 && chrome.heads.every(Boolean) && /Shell/.test(chrome.headText) && /Orbit launch/.test(chrome.headText) && /orbit-app/.test(chrome.headText) && /main/.test(chrome.headText) && chrome.headMission === "M-01",
    "the pane has a slim header: its agent, name, Mission chip, folder, branch and state", JSON.stringify(chrome));
  ok(JSON.stringify(chrome.headActs) === JSON.stringify(["splitRight", "splitDown", "menu", "close"]) && chrome.paneOther === 0 && chrome.bars === 0, "its buttons are split right, split down, ⋯ and × (Close): no Stop, no Remove, nothing else over the terminal", JSON.stringify(chrome));
  ok(JSON.stringify(chrome.stripButtons) === JSON.stringify(["list", "newTab", "goto", "keys", "menu"]), "the strip's buttons: the session list, a new tab, Go to, the key table, ⋯", JSON.stringify(chrome.stripButtons));
  ok(JSON.stringify(chrome.tab) === JSON.stringify([["wt-dot working", "wt-tname", "wt-tk"]]) && await p.locator(".wt-tabs .wt-tk").first().innerText() === "⌘1", "a tab is a state dot, a title and its chord (⌘1)", JSON.stringify(chrome.tab));
  // working reads apart from secondary text and from idle: a solid slate dot that breathes (a still halo with less motion),
  // and the word in --text at 600, not in the slate
  const runMark = () => p.evaluate(() => { const d = getComputedStyle(document.querySelector(".wt-tabs .wt-dot.working")), w = getComputedStyle(document.querySelector(".wt-ph .wt-ps.working")), root = getComputedStyle(document.documentElement);
    const probe = document.createElement("i"); probe.style.color = root.getPropertyValue("--text"); document.body.append(probe); const text = getComputedStyle(probe).color; probe.remove();
    return { anim: d.animationName, halo: d.boxShadow, bg: d.backgroundColor, word: w.color, weight: w.fontWeight, text }; });
  const rm = await runMark();
  ok(rm.anim === "runpulse" && rm.word === rm.text && +rm.weight >= 600, "a working terminal: its dot breathes, its word is --text at 600", JSON.stringify(rm));
  await p.emulateMedia({ reducedMotion: "reduce" }); const still = await runMark(); await p.emulateMedia({ reducedMotion: "no-preference" });
  ok(still.anim === "none" && still.halo !== "none", "asked for less motion, the dot stands still with a halo instead", JSON.stringify(still));
  ok(JSON.stringify(chrome.listed) === JSON.stringify([t1]) && /^\d+ \d+ \d+ \d+$/.test(chrome.counts || ""), "the session list lists it; the status bar counts the states", JSON.stringify(chrome));
  // the session list's search box and an input method (Chrome's IME layer over CDP): nothing filters while it composes, the
  // committed text filters once; Enter and Esc while composing are the input method's; a live redraw never replaces the box
  { const cdp = await ctx.newCDPSession(p), box = p.locator("[data-sl-q]"), shown = () => p.locator(".wt-sl [data-sl-row]").count();
    const tagged = () => p.$eval("[data-sl-q]", (e) => e.__ime === 1 && document.activeElement === e);
    await box.focus(); await p.$eval("[data-sl-q]", (e) => { e.__ime = 1; }); const n0 = await shown(), mid = [];
    for (const st of ["x", "xu", "xuy"]) { await cdp.send("Input.imeSetComposition", { text: st, selectionStart: st.length, selectionEnd: st.length }); await p.waitForTimeout(150);
      const c = await shown(), v = await box.inputValue(); if (c !== n0 || v !== st) mid.push({ st, c, v }); }
    ok(!mid.length, "while xuy composes in the list's search box, the list does not filter", JSON.stringify(mid));
    await cdp.send("Input.insertText", { text: "Shell" }); await p.waitForTimeout(300);
    ok(await tagged() && await box.inputValue() === "Shell" && await shown() === 1, "the committed word filters once: Shell finds the shell (a free word), the box the same element with the focus");
    await box.fill(""); await p.waitForTimeout(100); await box.focus();
    await cdp.send("Input.imeSetComposition", { text: "sh", selectionStart: 2, selectionEnd: 2 }); await p.waitForTimeout(100);
    const url0 = p.url();
    for (const key of ["Enter", "Escape"]) await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code: key, windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
    await p.waitForTimeout(250);
    ok(await box.inputValue() === "sh" && await tagged() && p.url() === url0, "Enter and Esc while composing open nothing and clear nothing (the focus stays in the box)", JSON.stringify({ v: await box.inputValue(), url: p.url(), url0, focus: await p.evaluate(() => document.activeElement?.className) }));
    await cdp.send("Input.insertText", { text: "sh" }); await p.waitForTimeout(150); await box.fill(""); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
    ok(await tagged() && p.url() === url0, "Enter in an empty box opens nothing");
    // a live redraw while the captain types: a terminal starts elsewhere, the list takes it in, the box stays the same
    await box.focus(); await p.keyboard.type("she");
    const extra = await p.evaluate(() => fetch("/api/terminals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: "orbit", command: "exit 0", cols: 80, rows: 24 }) }).then((r) => r.json()).then((j) => j.terminal.id));
    await until(async () => (await p.evaluate(() => crewTerminals.list.length)) >= 2, 6000); await p.waitForTimeout(400);
    ok(await tagged() && await box.inputValue() === "she", "a live redraw while typing in the box keeps the box, its text and its focus");
    await p.evaluate(async (id) => { await fetch(`/api/terminals/${id}/dismiss`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); }, extra);
    await box.fill(""); await p.keyboard.press("Escape"); await p.locator(".wt-xterm").click(); }
  ok(chrome.mission === "M-01" && chrome.projects === 0 && chrome.checkouts === 0 && chrome.branch === "main" && chrome.folder === "orbit-app", "the list groups by Mission (no project, no worktree level), the folder and branch as the row's own metadata", JSON.stringify(chrome));
  ok(chrome.live === 0, "only the counts are a live region, not the whole bar", JSON.stringify(chrome));

  // what the eye sees: a text colour over the first opaque background under it, through every ancestor's opacity
  const seenContrast = (p, sel) => p.evaluate((sel) => {
    const el = document.querySelector(sel); if (!el) return null;
    const rgba = (c) => { const m = c.match(/[\d.]+/g).map(Number); return { rgb: m.slice(0, 3), a: m[3] ?? 1 }; };
    let bg = null, op = 1; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); op *= +cs.opacity; if (!bg) { const b = rgba(cs.backgroundColor); if (b.a > 0.99) bg = b.rgb; } }
    bg ??= [255, 255, 255]; const c = rgba(getComputedStyle(el).color), a = c.a * op, seen = c.rgb.map((v, i) => v * a + bg[i] * (1 - a));
    const hex = (x) => "#" + x.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
    return { ratio: +window.crewTermTheme.contrast(hex(seen), hex(bg)).toFixed(2), opacity: +op.toFixed(2), color: hex(seen), bg: hex(bg) };
  }, sel);
  const area = await p.evaluate(() => { const x = document.querySelector(".wt-xterm").getBoundingClientRect(), side = document.querySelector(".side").getBoundingClientRect(), sl = document.querySelector(".wt-sl").getBoundingClientRect();
    return { h: x.height, w: x.width, vh: innerHeight, beside: innerWidth - side.width - sl.width }; });
  ok(area.h >= area.vh - 104, `the terminal is the window's height less at most 104 px: the strip, its header, the status bar (${Math.round(area.h)} of ${area.vh})`, JSON.stringify(area));
  ok(area.w >= area.beside - 24, `and the width beside the rail and the session list less at most 24 px (${Math.round(area.w)} of ${area.beside})`, JSON.stringify(area));
  // the list folds away in place (the terminal keeps its process and takes the width) and comes back
  await p.locator("[data-term-list]").click();
  ok(await until(async () => (await p.locator(".wt-sl").isHidden()) && await p.evaluate(() => document.querySelector(".wt-xterm").getBoundingClientRect().width > innerWidth - document.querySelector(".side").getBoundingClientRect().width - 30)), "the strip's list button folds the session list away; the terminal takes the width");
  await p.locator("[data-term-list]").click();
  ok(await until(async () => p.locator(".wt-sl").isVisible()), "and brings it back");
  // the pane header's buttons, the session list's rows, the new-tab button and the status bar's Keys, by a click each
  await p.locator(`.wt-pane[data-term-pane="${t1}"] .wt-ph [data-pane-act="splitRight"]`).click();
  ok(await until(async () => (await panes(p)).length === 2 && (await focused(p)).term !== t1), "the header's split right splits, the new pane focused");
  const t2 = (await focused(p)).term; await settle(p, t2);
  await p.locator(`.wt-pane[data-term-pane="${t1}"] .wt-xterm`).click(); await p.keyboard.type("echo CONTRAST-ONE"); await p.keyboard.press("Enter");
  await until(async () => /CONTRAST-ONE/.test(await rows(p, t1)));
  await p.locator(`.wt-pane[data-term-pane="${t2}"] .wt-xterm`).click(); await p.waitForTimeout(150);
  const dim = await seenContrast(p, `.wt-pane:not(.focus)[data-term-pane="${t1}"] .xterm-rows span`), lit = await seenContrast(p, `.wt-pane.focus[data-term-pane="${t2}"] .xterm-rows span`);
  ok(dim && lit && dim.opacity === 1 && dim.ratio >= 4.5 && lit.ratio >= 4.5, `text in an unfocused pane keeps 4.5:1, as in the focused one (${dim?.ratio}:1, ${lit?.ratio}:1); only the header dims`, JSON.stringify({ dim, lit }));
  await p.locator(`.wt-sl [data-sl-row="${t1}"]`).click();
  ok(await until(async () => (await focused(p))?.term === t1 && await p.evaluate(() => !!document.activeElement?.closest(".wt-pane.focus .wt-xterm"))), "a session row focuses its pane and gives it the keys");
  await p.locator(`.wt-pane[data-term-pane="${t2}"] .wt-ph [data-pane-act="menu"]`).click();
  ok(await seen(p.locator("[data-term-menu-pop]"), 3000) && (await focused(p)).term === t2, "the header's ⋯ focuses its pane and opens the menu for it");
  await p.keyboard.press("Escape");
  await p.locator(`.wt-pane[data-term-pane="${t2}"] .wt-ph [data-pane-act="menu"]`).click(); await p.locator('[data-term-menu-pop] [data-term-mi="closePane"]').click();
  ok(await until(async () => (await panes(p)).length === 1 && (await list(p)).some((t) => t.id === t2 && t.running)), "⋯ › Close pane closes the pane; its terminal keeps running");
  // a row in no tab (its pane just closed) still reads at 4.5:1: its label is a colour, never an opacity
  const off = await until(() => seenContrast(p, `.wt-sl [data-sl-row="${t2}"].off .wt-st`));
  ok(off && off.ratio >= 4.5 && off.opacity === 1, `a row in no tab reads at 4.5:1 or more (${off?.ratio}:1, opacity ${off?.opacity})`, JSON.stringify(off));
  const nt0 = (await tabs(p)).length;
  await p.locator("[data-term-newtab]").click();
  ok(await until(async () => (await tabs(p)).length === nt0 + 1 && (await tabs(p)).at(-1).sel), "the strip's + opens a new tab");
  await p.waitForTimeout(400); await p.keyboard.press("Alt+Shift+Meta+KeyW");
  ok(await until(async () => (await tabs(p)).length === nt0 && (await focused(p))?.term === t1), "and closing it comes back to the first");
  await p.locator("[data-sb-keys]").click();
  ok(await seen(p.locator("[data-term-help]"), 3000), "the status bar's Keys opens the key table");
  await p.keyboard.press("Escape"); await until(async () => !(await p.locator("[data-term-help]").count()));
  await shot(p, "chrome-1440.png");

  // plain keys and Ctrl chords are the shell's
  await p.locator(".wt-xterm").click(); await spy(p);
  await p.keyboard.type("echo plain-$((6*7))"); await p.keyboard.press("Enter");
  ok(await until(async () => /plain-42/.test(await rows(p, t1))), "typing reaches the shell", await rows(p, t1));
  for (const k of ["Control+KeyR", "Control+KeyC", "Control+KeyK", "Control+KeyW", "Control+KeyL", "Control+KeyX", "Control+KeyS", "Alt+KeyB", "Alt+Period", "Shift+Slash", "Period"]) await p.keyboard.press(k);
  await p.waitForTimeout(200); const got = await reached(p);
  ok(["KeyR+C", "KeyC+C", "KeyK+C", "KeyW+C", "KeyL+C", "KeyX+C", "KeyS+C", "KeyB+A", "Period+A", "Slash", "Period"].every((k) => got.includes(k)) && (await panes(p)).length === 1 && (await tabs(p)).length === 1 && !(await p.locator("[data-term-menu-pop], .wt-veil").count()),
    "plain keys, ? and Ctrl/Option chords reach xterm and do nothing on the page", JSON.stringify(got));
  await p.keyboard.press("Control+KeyC");

  // ⌘. opens the menu with its first item focused; arrows move; Esc gives the keys back to the terminal
  await p.keyboard.press("Meta+Period");
  ok(await seen(p.locator("[data-term-menu-pop]"), 3000) && await p.evaluate(() => document.activeElement?.dataset.termMi === "newTab"), "⌘. opens the ⋯ menu, its first item (New tab) focused");
  await p.keyboard.press("ArrowDown");
  ok(await p.evaluate(() => document.activeElement?.dataset.termMi) === "splitRight", "↓ moves to the next item (Split right)");
  const order = await p.$$eval("[data-term-menu-pop] [data-term-mi]", (es) => es.map((e) => e.dataset.termMi));
  ok(order.at(-1) === "kill" && order.indexOf("kill") > order.indexOf("help") && order.indexOf("launch") > order.indexOf("closeTab"), "Stop is the last item, past a separator; pane and tab actions come first", JSON.stringify(order));
  await shot(p, "chrome-menu-1440.png");
  await p.keyboard.press("Escape");
  ok(await until(async () => !(await p.locator("[data-term-menu-pop]").count()) && await p.evaluate(() => !!document.activeElement?.closest(".wt-xterm"))), "Esc closes it and the terminal has the keys again");
  // Tab out of the open menu closes it: its keys never act from elsewhere
  await p.keyboard.press("Meta+Period"); await seen(p.locator("[data-term-menu-pop]"), 3000);
  await p.evaluate(() => document.querySelector(".wt-xterm textarea").focus());
  ok(await until(async () => !(await p.locator("[data-term-menu-pop]").count())), "a focus that leaves the open menu closes it");
  // after choosing an item (by keys, by a click) the keys go back to the shell
  for (const how of ["keys", "click"]) {
    await p.locator(".wt-xterm").click();
    if (how === "keys") { await p.keyboard.press("Meta+Period"); await seen(p.locator("[data-term-menu-pop]"), 3000);
      while (await p.evaluate(() => document.activeElement?.dataset.termMi) !== "clear") await p.keyboard.press("ArrowDown");
      await p.keyboard.press("Enter"); }
    else { await menu(p); await p.locator('[data-term-menu-pop] [data-term-mi="clear"]').click(); }
    await p.waitForTimeout(150);
    await p.keyboard.type(`echo after-${how}-$((3*3))`); await p.keyboard.press("Enter");
    ok(await until(async () => new RegExp(`after-${how}-9`).test(await rows(p, t1))), `choose Clear in the menu by ${how}, then type: the shell gets it`, await p.evaluate(() => `${document.activeElement?.tagName}.${document.activeElement?.className}`));
  }
  // a shell with no commit beyond main: nothing about Send for review in its menu, no dot on ⋯
  await menu(p);
  ok(!(await p.locator("[data-term-menu-pop] [data-term-review], [data-term-menu-pop] [data-term-send]").count()) && !(await p.locator("[data-term-menu-ready]").count()), "0 commits beyond main: no review line, no Send for review, no dot on ⋯");
  ok(await p.evaluate(() => { const c = document.querySelector("[data-term-menu-pop] .wt-cmd"); return c && c.scrollWidth > c.clientWidth - 1 && getComputedStyle(c).whiteSpace === "nowrap" && /\n/.test(c.title); }), "the command and folder are one line, in full in its title");
  await p.keyboard.press("Escape");
  // the menu's ? lists every key, the new ones too
  await menu(p); await p.keyboard.press("Shift+Slash");
  ok(await seen(p.locator("[data-term-help]"), 3000), "? in the menu opens the key table");
  const helpActs = await p.$$eval("[data-term-help] [data-help-act]", (es) => es.map((e) => e.dataset.helpAct));
  ok(["menu", "launch", "kill", "restart", "dismiss", "review", "retry", "newTab", "closeTab", "splitRight", "splitDown", "zoom", "closePane", "clear", "goto", "appWindow", "help"].every((a) => helpActs.includes(a)), "the table lists every action with its key", JSON.stringify(helpActs));
  ok(/⌥⌘X/.test(await p.locator('[data-term-help] [data-help-act="kill"]').innerText()) && /⌥⌘N/.test(await p.locator('[data-term-help] [data-help-act="launch"]').innerText()), "Stop is ⌥⌘X, Launch ⌥⌘N");
  await p.keyboard.press("Escape"); await until(async () => !(await p.locator("[data-term-help]").count()));

  // every former button is a key and a menu item, each doing the same
  const has = await items(p);
  ok(["launch", "kill", "restart", "newTab", "splitRight", "splitDown", "zoom", "clear", "closePane", "closeTab", "renameTab", "goto", "sidebar", "help"].every((a) => has.includes(a)) && !has.includes("appWindow") && !has.includes("dismiss"),
    "the menu of a running shell in a Studio window: Launch, Stop, Restart, tabs and panes, Go to, Keys (no Remove while it runs, no Studio window in one)", JSON.stringify(has));
  await p.locator(".wt-xterm").click();
  const count = async () => { await p.waitForTimeout(300); return (await panes(p)).length; };
  await both(p, "split right", "Meta+KeyD", "splitRight", async (n) => (await panes(p)).length === n + 1, count);
  await both(p, "split down", "Shift+Meta+KeyD", "splitDown", async (n) => (await panes(p)).length === n + 1, count);
  await p.waitForTimeout(400);
  ok(!(await reached(p)).some((k) => k.startsWith("KeyD")), "no chord reached the shell");
  const before = (await panes(p)).length;
  await both(p, "zoom", "Shift+Meta+Enter", "zoom", async (z) => (await panes(p)).length === (z ? before : 1), async () => (await panes(p)).length === 1);
  let f0;
  await both(p, "clear", "Meta+KeyK", "clear", async () => !/clear-me/.test(await rows(p, f0)), async () => { f0 = (await focused(p)).term; await p.locator(`.wt-pane[data-term-pane="${f0}"] .wt-xterm`).click(); await settle(p, f0);
    await p.keyboard.type("echo clear-me"); await p.keyboard.press("Enter"); await until(async () => /clear-me/.test(await rows(p, f0))); await p.waitForTimeout(150); });
  // Close pane has no key any more (⌘W is Close: it stops the terminal); its ⋯ item only changes the layout
  for (let i = 0; i < 2; i++) { const np = (await panes(p)).length; await p.locator(".wt-xterm").first().click(); await viaMenu(p, "closePane");
    ok(await until(async () => (await panes(p)).length === np - 1), "close pane (its terminal keeps running): ⋯ › closePane"); }
  ok((await list(p)).filter((t) => t.running).length >= 5, "the closed panes' terminals still run");
  let nt;
  await both(p, "new tab", "Meta+KeyT", "newTab", async () => (await tabs(p)).length === nt + 1 && (await tabs(p)).at(-1).sel, async () => { nt = (await tabs(p)).length; await p.waitForTimeout(300); });
  await p.waitForTimeout(400);
  await p.keyboard.press("Meta+Digit1");
  ok(await until(async () => (await tabs(p))[0].sel), "⌘1 goes to the first tab");
  await both(p, "close tab", "Alt+Shift+Meta+KeyW", "closeTab", async () => (await tabs(p)).length === nt - 1, async () => { nt = (await tabs(p)).length; await p.waitForTimeout(200); });
  await both(p, "go to", "Shift+Meta+KeyO", "goto", async () => { const v = await p.locator("[data-term-picker]").count(); if (v) await p.keyboard.press("Escape"); return v; });
  await both(p, "keys", "Meta+Slash", "help", async () => { const v = await p.locator("[data-term-help]").count(); if (v) await p.keyboard.press("Escape"); return v; });
  ok(await p.locator('.wt-tabs [data-term-tab]').count() >= 1, "a tab is left");
  // rename (a double-click before, still): an item of the menu too
  await viaMenu(p, "renameTab"); await seen(p.locator("#termName"), 3000); await p.locator("#termName").fill("ops"); await p.keyboard.press("Enter");
  ok(await until(async () => (await p.locator('.wt-tabs [aria-selected="true"] .wt-tname').innerText()) === "ops"), "⋯ › Rename tab renames it");

  // ---------- Close (the terminal stops and leaves the list) and the right-click menu ----------
  { await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
    const cmenu = async (sel) => { await p.locator(sel).first().click({ button: "right" }); await seen(p.locator("[data-term-ctx]"), 3000);
      return p.$$eval("[data-term-ctx] [data-term-ctx-mi]", (es) => es.map((e) => ({ act: e.dataset.termCtxMi, off: e.disabled, text: e.textContent }))); };
    const cshut = async () => { if (await p.locator("[data-term-ctx]").count()) await p.keyboard.press("Escape"); await until(async () => !(await p.locator("[data-term-ctx]").count()), 3000); };
    const quiet = (id) => until(async () => (await list(p)).some((t) => t.id === id && t.running && t.state !== "working"), 10000);
    const listed = async (id) => (await list(p)).some((t) => t.id === id);
    const selTab = '.wt-tabs [data-term-tab][aria-selected="true"]';
    const newShell = async () => { const n = (await tabs(p)).length; await p.keyboard.press("Meta+KeyT"); await until(async () => (await tabs(p)).length === n + 1 && (await tabs(p)).at(-1).sel, 10000);
      const id = (await focused(p)).term; await settle(p, id); await quiet(id); return id; };
    const c1 = await newShell(), cwd1 = (await list(p)).find((t) => t.id === c1)?.cwd;
    // a tab's menu: what it is at its head, then Rename…, Copy folder path, Restart, Close; it opens on its first item
    const tabItems = (await cmenu(selTab)).filter((x) => x.act !== "closeEnded");
    ok(JSON.stringify(tabItems.map((x) => x.act)) === JSON.stringify(["renameTab", "copyPath", "restart", "close"]) && /Shell · orbit-app · /.test(await p.locator("[data-term-ctx-head]").innerText()),
      "right-click a tab: its name, folder and state, then Rename…, Copy folder path, Restart, Close", JSON.stringify(tabItems));
    ok(await p.evaluate(() => document.activeElement?.dataset.termCtxMi) === "renameTab" && (await p.locator('[data-term-ctx] [data-term-ctx-mi="close"] kbd').innerText()) === "⌘W", "it opens on its first item (Close never is), Close shows ⌘W");
    await p.keyboard.press("ArrowDown");
    ok(await p.evaluate(() => document.activeElement?.dataset.termCtxMi) === "copyPath", "↓ moves to Copy folder path");
    await p.keyboard.press("Enter");
    ok(await until(async () => !(await p.locator("[data-term-ctx]").count()) && await p.evaluate(() => navigator.clipboard.readText()) === cwd1), "↩ copies the folder's path", await p.evaluate(() => navigator.clipboard.readText()));
    await cmenu(selTab); await p.keyboard.press("Escape");
    ok(await until(async () => !(await p.locator("[data-term-ctx]").count()) && await p.evaluate(() => !!document.activeElement?.closest(".wt-pane.focus .wt-xterm"))), "Esc closes it and the terminal has the keys again",
      await p.evaluate(() => `${document.querySelectorAll("[data-term-ctx]").length} ${document.activeElement?.tagName}.${document.activeElement?.className} ${document.activeElement?.closest(".wt-pane")?.className}`));
    // the terminal's own menu: Copy (nothing selected: disabled), Paste, Select all, Clear the screen, New tab in this folder,
    // Split right, Split down, Close
    const body = `.wt-pane[data-term-pane="${c1}"] .wt-xterm .xterm-screen`;
    const bodyItems = await cmenu(body);
    ok(JSON.stringify(bodyItems.map((x) => x.act)) === JSON.stringify(["copy", "paste", "selectAll", "clear", "newTab", "splitRight", "splitDown", "close"]) && bodyItems[0].off === true && bodyItems.slice(1).every((x) => !x.off),
      "right-click the terminal: Copy (disabled, nothing selected), Paste, Select all, Clear the screen, New tab in this folder, Split right, Split down, Close", JSON.stringify(bodyItems));
    ok(await p.evaluate(() => document.activeElement?.dataset.termCtxMi) === "paste", "it opens on its first item that works");
    await cshut();
    await p.evaluate(() => navigator.clipboard.writeText("echo pasted-$((5*5))"));
    await cmenu(body); await p.locator('[data-term-ctx] [data-term-ctx-mi="paste"]').click();
    await until(async () => /echo pasted-/.test(await rows(p, c1))); await p.keyboard.press("Enter");
    ok(await until(async () => /pasted-25/.test(await rows(p, c1))), "Paste types the clipboard into the terminal", await rows(p, c1));
    await cmenu(body); await p.locator('[data-term-ctx] [data-term-ctx-mi="selectAll"]').click();
    const copyOn = (await cmenu(body)).find((x) => x.act === "copy");
    ok(copyOn && !copyOn.off, "with a selection (Select all), Copy is on");
    await p.locator('[data-term-ctx] [data-term-ctx-mi="copy"]').click();
    ok(await until(async () => /pasted-25/.test(await p.evaluate(() => navigator.clipboard.readText()))), "Copy copies the terminal's selection (xterm's), not the page's");
    await p.evaluate((id) => crewTerminals.panes.get(id).term.clearSelection(), c1);
    // New tab in this folder: a shell where this one runs, in a tab of its own
    const nt1 = (await tabs(p)).length;
    await cmenu(body); await p.locator('[data-term-ctx] [data-term-ctx-mi="newTab"]').click();
    ok(await until(async () => (await tabs(p)).length === nt1 + 1 && (await focused(p)).term !== c1, 10000), "New tab in this folder opens a tab");
    const c2 = (await focused(p)).term; await settle(p, c2); await quiet(c2);
    ok((await list(p)).find((t) => t.id === c2)?.cwd === cwd1, "in the same folder");
    // Close on an idle shell (the tab's menu): it goes at once, the page names it, the next tab has the keys
    await cmenu(selTab); await p.locator('[data-term-ctx] [data-term-ctx-mi="close"]').click();
    ok(await until(async () => (await tabs(p)).length === nt1 && !(await listed(c2))), "Close on an idle shell takes its tab and its terminal away at once");
    ok(await seen(p.locator(".toast", { hasText: "Closed Shell" }), 3000), "the page says it closed it");
    ok(await until(async () => p.evaluate(() => !!document.activeElement?.closest(".wt-pane.focus .wt-xterm"))), "the tab left in its place has the keys");
    // a shell at work: the first Close arms it (the item says so, the tab stays), the second stops it
    const c3 = await newShell(); await p.keyboard.type("yes > /dev/null"); await p.keyboard.press("Enter");
    await until(async () => (await list(p)).some((t) => t.id === c3 && t.state === "working"), 8000);
    const nt3 = (await tabs(p)).length;
    await cmenu(selTab); await p.locator('[data-term-ctx] [data-term-ctx-mi="close"]').click(); await p.waitForTimeout(300);
    ok(await p.locator('[data-term-ctx] [data-term-ctx-mi="close"][data-armed]').count() === 1 && /Still running: Close again to stop it/.test(await p.locator('[data-term-ctx] [data-term-ctx-mi="close"]').innerText())
      && (await tabs(p)).length === nt3 && (await list(p)).some((t) => t.id === c3 && t.running), "a working shell: the first Close arms it, the item says so, nothing stops yet");
    await p.locator('[data-term-ctx] [data-term-ctx-mi="close"]').click();
    ok(await until(async () => (await tabs(p)).length === nt3 - 1 && !(await listed(c3)), 8000), "the second Close stops it and takes it off the list");
    // the pane's × and ⌘W are Close too; ⌘W on a working one asks twice, its note by the pane's ×
    const c4 = await newShell(), nt4 = (await tabs(p)).length;
    await p.locator(`.wt-pane[data-term-pane="${c4}"] .wt-ph [data-pane-act="close"]`).click();
    ok(await until(async () => (await tabs(p)).length === nt4 - 1 && !(await listed(c4))), "the pane header's × closes an idle shell");
    const c5 = await newShell(); await spy(p); await p.keyboard.type("yes > /dev/null"); await p.keyboard.press("Enter");
    await until(async () => (await list(p)).some((t) => t.id === c5 && t.state === "working"), 8000);
    await p.keyboard.press("Meta+KeyW");
    ok(await seen(p.locator(`[data-term-armed="${c5}"]`), 3000) && (await list(p)).some((t) => t.id === c5 && t.running) && !(await reached(p)).some((k) => k.startsWith("KeyW")), "⌘W on a working shell arms Close, says so by its ×, and never reaches the shell");
    // arm-then-switch: Close on another terminal stops that one only
    await p.keyboard.press("Meta+KeyD"); await until(async () => (await panes(p)).length === 2, 10000);
    const c6 = (await focused(p)).term; await settle(p, c6); await quiet(c6);
    await p.locator(`.wt-pane[data-term-pane="${c6}"] .wt-ph [data-pane-act="close"]`).click();
    ok(await until(async () => !(await listed(c6))) && (await panes(p)).length === 1, "with A armed, Close on B closes B");
    await p.waitForTimeout(500);
    ok((await list(p)).some((t) => t.id === c5 && t.running), "and A runs on: arming A never stops it by B's Close");
    ok(await until(async () => (await focused(p))?.term === c5 && await p.evaluate(() => !!document.activeElement?.closest(".wt-pane.focus .wt-xterm"))), "the pane left has the keys");
    await p.keyboard.press("Meta+KeyW"); await p.waitForTimeout(150); await p.keyboard.press("Meta+KeyW");
    ok(await until(async () => !(await listed(c5)), 8000), "⌘W twice stops a working shell");
    // a Close that fails (a 409 or 404): the page says why and the tab stays
    const c7 = await newShell(), nt7 = (await tabs(p)).length;
    await p.route(/\/api\/terminals\/[^/]+\/close$/, (r) => r.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "refused for the test", code: "test" }) }));
    await p.keyboard.press("Meta+KeyW");
    ok(await seen(p.locator(".toast", { hasText: "refused for the test" }), 3000) && (await tabs(p)).length === nt7 && (await listed(c7)), "a refused Close: the page says why, the tab stays");
    await p.unroute(/\/api\/terminals\/[^/]+\/close$/);
    // a 404 (it had already gone: a shell that ended well, another window's Close) is what Close asked for: the tab goes, no error
    await p.route(/\/api\/terminals\/[^/]+\/close$/, (r) => r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "no such terminal", code: "missing" }) }));
    await p.keyboard.press("Meta+KeyW");
    ok(await until(async () => (await tabs(p)).length === nt7 - 1) && !(await p.locator(".toast", { hasText: "no such terminal" }).count()), "a Close answered 404 (already gone): the tab goes, with no error");
    await p.unroute(/\/api\/terminals\/[^/]+\/close$/);
    await p.evaluate((id) => fetch(`/api/terminals/${id}/close`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }), c7);
    await until(async () => !(await listed(c7)), 5000);
    // Close the ended ones: offered only with some ended, and every ended one goes
    const gone1 = await p.evaluate(() => fetch("/api/terminals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: "orbit", command: "exit 3", cols: 80, rows: 24 }) }).then((r) => r.json()).then((j) => j.terminal.id));
    await until(async () => (await list(p)).some((t) => t.id === gone1 && !t.running) && p.evaluate((id) => crewTerminals.list.some((t) => t.id === id && !t.running), gone1), 8000);
    const withEnded = await cmenu(selTab);
    ok(withEnded.at(-1)?.act === "closeEnded" && /Close the ended ones \(\d+\)/.test(withEnded.at(-1).text), "with an ended terminal, the tab's menu offers Close the ended ones", JSON.stringify(withEnded));
    await p.locator('[data-term-ctx] [data-term-ctx-mi="closeEnded"]').click();
    ok(await until(async () => !(await list(p)).some((t) => !t.running)) && (await listed(c1)), "Close the ended ones takes every ended terminal off the list, and only those");
    // ⋯ keeps Close tab and Close pane for the layout only
    const more = await items(p);
    ok(more.includes("closeTab") && more.includes("closePane"), "⋯ still has Close tab and Close pane (they keep the terminal running)", JSON.stringify(more));
    await shot(p, "chrome-close-1440.png"); }

  // the terminal's own actions: Launch, Send for review, Restart, Remove, Stop, Retry
  let lid = null;
  await p.keyboard.press("Alt+Meta+KeyN");
  ok(await until(async () => (await p.locator(".wt-new #termCmd").count()) && await p.evaluate(() => document.activeElement?.id === "termCmd")), "launch: Alt+Meta+KeyN opens the launcher, its command field focused");
  // and it keeps the focus: no terminal takes it back a frame later
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300)))));
  await p.keyboard.type("abc");
  ok(await p.evaluate(() => document.activeElement?.id === "termCmd" && document.activeElement.value === "abc"), "two frames and 300 ms later the field still has it, and what is typed lands there");
  await p.locator("#termCmd").fill("");
  await p.keyboard.press("Alt+Meta+KeyN");
  ok(await until(async () => !(await p.locator(".wt-new").count())), "and again closes it");
  // the launcher over the panes is a popover; Esc closes it and the keys go back to the terminal
  await p.keyboard.press("Alt+Meta+KeyN");
  ok(await until(async () => (await p.locator("[data-term-launchpop] .wt-new #termCmd").count()) === 1 && (await panes(p)).length > 0), "⌥⌘N opens the launcher as a popover over the panes (the panes stay)");
  await p.keyboard.press("Escape");
  ok(await until(async () => !(await p.locator("[data-term-launchpop]").count()) && await p.evaluate(() => !!document.activeElement?.closest(".wt-xterm"))), "Esc closes it; the terminal has the keys");
  // the popover opens the new terminal where it is asked to: beside the focused pane (Split right), or a tab; Cancel closes it
  { const before = (await panes(p)).length, tabs0 = (await tabs(p)).length;
    await p.keyboard.press("Alt+Meta+KeyN"); await seen(p.locator("[data-term-launchpop] [data-open-in=right]"), 3000);
    ok(await p.locator('[data-term-launchpop] [data-open-in="tab"]').getAttribute("aria-pressed") === "true", "the popover opens a new tab unless asked otherwise");
    await p.locator("[data-term-launchpop] [data-open-in=right]").click();
    await p.locator("[data-term-launchpop] #termCmd").fill("echo split-launch; exec cat"); await p.locator("[data-term-launchpop] #termCmd").press("Enter");
    ok(await until(async () => (await panes(p)).length === before + 1 && (await tabs(p)).length === tabs0 && !(await p.locator("[data-term-launchpop]").count()), 10000), "Open in › Split right: it opens beside the focused pane, in the same tab");
    await viaMenu(p, "closePane"); await until(async () => (await panes(p)).length === before);
    await p.keyboard.press("Alt+Meta+KeyN"); await seen(p.locator("[data-term-launch-cancel]"), 3000); await p.locator("[data-term-launch-cancel]").click();
    ok(await until(async () => !(await p.locator("[data-term-launchpop]").count())), "Cancel closes the popover"); }
  // the popover never outlives a move elsewhere: a session row, a tab chord, Go to; Tab stays inside it; Esc closes it
  // wherever the focus is, and never reaches the terminal
  { const isOpen = () => p.locator("[data-term-launchpop]").count();
    const openPop = async () => { if (!(await isOpen())) await p.keyboard.press("Alt+Meta+KeyN"); await seen(p.locator("[data-term-launchpop] #termCmd"), 3000); };
    const shut = async () => { if (await isOpen()) await p.locator("[data-term-launch-cancel]").click(); await until(async () => !(await isOpen())); };
    await p.keyboard.press("Meta+KeyT"); await until(async () => (await tabs(p)).length >= 2, 8000); await p.waitForTimeout(400);
    const other = (await tabs(p)).length;
    await openPop();
    const cur0 = (await focused(p)).term, rowId = (await list(p)).find((t) => t.running && t.id !== cur0)?.id;
    await p.locator(`.wt-sl [data-sl-row="${rowId}"] .wt-st`).click();
    ok(await until(async () => !(await isOpen()), 3000), "a click on a session row closes the popover"); await shut();
    await openPop();
    await p.keyboard.press(`Meta+Digit${other}`);
    ok(await until(async () => !(await isOpen()), 3000), "a tab chord (⌘1–9) closes it"); await shut();
    await openPop();
    await p.keyboard.press("Shift+Meta+KeyO");
    ok(await until(async () => !(await isOpen()) && (await p.locator("[data-term-picker]").count()) === 1, 3000), "Go to closes it"); await p.keyboard.press("Escape"); await shut();
    await p.locator(".wt-xterm").first().click(); await spy(p);
    await openPop();
    await p.locator("[data-term-launchpop] [data-preset]").first().focus(); await p.keyboard.press("Shift+Tab");
    ok(await p.evaluate(() => !!document.activeElement?.closest(".wt-launchpop")) && await isOpen() === 1 && await p.locator("[data-term-launchpop][aria-modal=true]").count() === 1, "Shift+Tab from its first control stays inside it (a modal dialog)");
    await p.keyboard.press("Escape");
    ok(await until(async () => !(await isOpen()), 3000) && !(await reached(p)).some((k) => /^Escape/.test(k)), "Esc closes it and never reaches the terminal", JSON.stringify(await reached(p))); await shut();
    await p.keyboard.press("Alt+Shift+Meta+KeyW"); await until(async () => (await tabs(p)).length === other - 1, 5000); }
  await viaMenu(p, "launch");
  ok(await until(async () => (await p.locator(".wt-new #termCmd").count()) && await p.evaluate(() => document.activeElement?.id === "termCmd")), "launch: ⋯ › launch opens it too");
  const GC = "git -c user.name=A -c user.email=a@example.invalid";
  await p.locator("#termCmd").fill(`${GC} checkout -q -b agent/chrome && echo x > f.txt && ${GC} add f.txt && ${GC} commit -q -m 'feat: f' && echo COMMITTED`);
  await p.locator("#termCmd").press("Enter");
  ok(await until(async () => { lid = urlId(p); return lid && (await list(p)).some((t) => t.id === lid && !t.running && t.git?.end?.commits === 1); }, 15000), "a command run from the launcher commits on a branch and ends");
  ok(await until(async () => (await tabs(p)).find((x) => x.sel)?.state === "done"), "its tab's dot says done");
  const ended = await until(async () => { const c = await seenContrast(p, `.wt-sl [data-sl-row="${lid}"].ended .wt-st`); return c; });
  ok(ended && ended.ratio >= 4.5 && ended.opacity === 1, `an ended terminal's row in the list reads at 4.5:1 or more (${ended?.ratio}:1)`, JSON.stringify(ended));
  const dot = await p.evaluate(() => { const d = document.querySelector('.wt-tabs [aria-selected="true"] .wt-dot'); return { label: d.getAttribute("aria-label"), check: getComputedStyle(d, "::before").content }; });
  ok(/Done/.test(dot.label) && /✓/.test(dot.check), "done is a check mark with its word as the label, not a colour alone", JSON.stringify(dot));
  ok(await until(async () => (await p.locator('[data-term-menu-ready="review"]').count()) === 1), "Send for review is ready: a dot on ⋯ says so");
  const after = await items(p);
  ok(["dismiss", "restart", "review"].every((a) => after.includes(a)) && !after.includes("kill"), "an ended terminal's menu: Remove, Restart, Send for review (no Stop)", JSON.stringify(after));
  await menu(p);
  ok(/agent\/chrome · 1 commit\(s\) beyond main/.test(await p.locator(`[data-term-menu-pop] [data-term-review="${lid}"]`).innerText()) && /done|Done/.test(await p.locator("[data-term-menu-pop] .wt-mtitle").innerText()), "the menu's head names the branch and the state");
  await p.keyboard.press("Escape");
  // this Studio has no approved crew for code-firstmate: Send for review is refused, and the reason stays over the terminal
  await both(p, "send for review", "Alt+Meta+KeyS", "review", async () => (await p.locator(`[data-term-review-error="${lid}"]`).count()) && /^Send for review was refused: \S/.test(await p.locator(`[data-term-review-error="${lid}"]`).innerText()),
    async () => { await p.evaluate(() => crewTerminals.refused.clear()); await p.evaluate(() => render()); });
  let rid = lid;
  await both(p, "restart", "Alt+Meta+KeyR", "restart", async (was) => urlId(p) && urlId(p) !== was, async () => { const was = urlId(p); await until(async () => (await list(p)).some((t) => t.id === was && !t.running)); return was; });
  rid = urlId(p); await until(async () => (await list(p)).some((t) => t.id === rid && !t.running), 10000);
  // a fresh terminal in a tab of its own, focused, as the page itself lists it (the menu draws from that list)
  const fresh = async (how, running) => { const was = urlId(p), n = (await tabs(p)).length; await how();
    await until(async () => urlId(p) !== was && (await tabs(p)).length === n + 1, 10000); const id = urlId(p);
    await until(() => p.evaluate(([id, running]) => crewTerminals.list.some((t) => t.id === id && t.running === running), [id, running]), 10000); await p.waitForTimeout(300); return id; };
  const echoed = () => fresh(async () => { await p.keyboard.press("Alt+Meta+KeyN"); await seen(p.locator("#termCmd")); await p.locator("#termCmd").fill("echo bye"); await p.locator("#termCmd").press("Enter"); }, false);
  await both(p, "remove an ended terminal", "Alt+Meta+Backspace", "dismiss", async (was) => !(await list(p)).some((t) => t.id === was), echoed);
  await p.waitForTimeout(300);
  await both(p, "stop", "Alt+Meta+KeyX", "kill", async (id) => (await list(p)).some((t) => t.id === id && !t.running), () => fresh(() => p.keyboard.press("Meta+KeyT"), true));
  await both(p, "retry the output stream", "Alt+Meta+KeyG", "retry", async (es) => p.evaluate((old) => crewTerminals.mux.es && crewTerminals.mux.es !== window[old], es),
    // once the stream the last retry opened has replayed (its replay clears a notice): then a refusal of this terminal
    async () => { const id = urlId(p); await until(() => p.evaluate(() => crewTerminals.mux.es?.readyState === 1 && !crewTerminals.gone.size)); await p.waitForTimeout(800);
      await p.evaluate((id) => { window.__es0 = crewTerminals.mux.es; crewTerminals.mux.es.dispatchEvent(new MessageEvent("gone", { data: JSON.stringify({ id, code: "tooManyViews" }) })); }, id);
      await seen(p.locator(`[data-term-gone="${id}"]`), 3000); return "__es0"; });
  ok(await until(async () => !(await p.locator("[data-term-gone]").count()), 10000), "the pane's notice goes once the stream is open again");

  // "needs you" stands out: a shell idle at its prompt (the server's "waiting") gets a plain dot and no tint; a program that
  // asks gets the ring and the tinted name
  const mark = () => p.evaluate(() => { const tab = document.querySelector('.wt-tabs [aria-selected="true"]'), d = tab.querySelector(".wt-dot"), n = tab.querySelector(".wt-tname");
    return { state: d.dataset.termState, asks: d.dataset.termAsks ?? null, cls: d.className, ring: getComputedStyle(d).boxShadow, name: getComputedStyle(n).color,
      plain: getComputedStyle(document.querySelector(".wt-tabs .wt-tab:not([aria-selected='true']) .wt-tname") || n).color, human: getComputedStyle(document.documentElement).getPropertyValue("--human").trim(), label: d.getAttribute("aria-label"),
      fill: getComputedStyle(d).backgroundColor, edge: getComputedStyle(d).borderTopWidth, edgeOn: (() => { const hex = (c) => "#" + c.match(/\d+/g).slice(0, 3).map((v) => (+v).toString(16).padStart(2, "0")).join("");
        let b = null; for (let e = d.parentElement; e && !b; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/rgba\(.*,\s*0\)$/.test(c) && c !== "transparent") b = c; }
        return +window.crewTermTheme.contrast(hex(getComputedStyle(d).borderTopColor), hex(b || "rgb(255,255,255)")).toFixed(2); })() }; });
  const idleId = await fresh(() => p.keyboard.press("Meta+KeyT"), true);
  const idle = await until(async () => { const m = await mark(); return m.state === "waiting" ? m : null; }, 10000);
  ok(idle && !idle.asks && /\bidle\b/.test(idle.cls) && idle.ring === "none" && /Idle/.test(idle.label) && /rgba\(0, 0, 0, 0\)|transparent/.test(idle.fill) && parseFloat(idle.edge) >= 1 && idle.edgeOn >= 3, "an idle shell at its prompt: a hollow grey ring, not the asking ring, labelled idle", JSON.stringify(idle));
  const askId = await fresh(async () => { await p.keyboard.press("Alt+Meta+KeyN"); await seen(p.locator("#termCmd")); await p.locator("#termCmd").fill("printf 'Apply the migration? [y/N] '; read a"); await p.locator("#termCmd").press("Enter"); }, true);
  const asks = await until(async () => { const m = await mark(); return m.asks === "1" ? m : null; }, 10000);
  ok(asks && /\bwaiting\b/.test(asks.cls) && asks.ring !== "none" && asks.name !== idle?.name && /Waiting for you/.test(asks.label), "a program that asks: the ring, the tinted name, labelled waiting for you", JSON.stringify(asks));
  await shot(p, "chrome-idle-vs-asking.png");
  ok(idleId !== askId, "two different terminals");
  // a session row with its pull request's chip: no link inside another; a click on the row (not the chip) opens the
  // terminal, a click on the chip opens the pull request on the Pull requests page
  ok(await until(async () => (await p.locator(`.wt-sl [data-sl-row="${idleId}"] [data-sl-pr="example/orbit-app#8"]`).count()) === 1) && await p.evaluate(() => !document.querySelector(".wt-sl a a, .wt-sl a button, .wt-sl button a")),
    "a row whose branch has a pull request shows its chip, and no link in the list sits in another", await p.evaluate(() => document.querySelector(".wt-sl")?.innerHTML.slice(0, 400)));
  await p.locator(`.wt-sl [data-sl-row="${idleId}"] .wt-sb`).click();
  ok(await until(async () => (await focused(p))?.term === idleId), "a click on the row beside the chip (its branch) opens that terminal");
  await p.locator(`.wt-sl [data-sl-row="${idleId}"] [data-sl-pr]`).click();
  ok(await until(async () => decodeURIComponent(new URL(p.url()).hash) === "#/prs?pr=example/orbit-app#8"), "a click on the chip opens the pull request on the Pull requests page", p.url());
  await ctx.close();

  // ---------- a Mac in a browser tab: Open in a Studio window; no Remote Control item ----------
  const ctxT = await context(), q = await ctxT.newPage(); q.on("pageerror", (e) => errors.push(`tab: ${e}`));
  await q.goto(`${base}/#/terminals`); await seen(q.locator(".wt-stage .wt-pane"), 10000); await q.waitForTimeout(300);
  ok((await items(q)).includes("appWindow"), "in a browser tab the menu offers Open in a Studio window");
  await menu(q);
  ok(await q.locator('[data-term-menu-pop] [data-term-mi="newTab"] kbd').innerText() === "⌥T", "and shows the chord that works in a tab (⌥T for a new tab)");
  await q.keyboard.press("Escape"); await q.locator(".wt-xterm").first().click();
  let calls = 0;
  await both(q, "open in a Studio window", "Alt+Meta+KeyO", "appWindow", async () => existsSync(openLog) && readFileSync(openLog, "utf8").split("\x1e").filter(Boolean).length === calls + 1,
    async () => { calls = existsSync(openLog) ? readFileSync(openLog, "utf8").split("\x1e").filter(Boolean).length : 0; if (calls) await q.waitForTimeout(5200); }); // Studio opens one window per 5 s
  await q.keyboard.press("Alt+Meta+KeyN"); await seen(q.locator('[data-preset="claude"]'));
  await q.locator('[data-preset="claude"]').click();
  ok(await until(async () => (await q.locator(".wt-xterm .xterm-rows").last().innerText().catch(() => "")).includes("Continue here"), 10000) && !(await items(q)).includes("remote") && await q.locator("[data-term-remote-sheet], .wt-qr").count() === 0,
    "Claude Code printing a session link: the menu has no Remote Control item, the page no link sheet or QR code");
  await ctxT.close();

  // ---------- every terminal ended: the list holds them all (the ended in a folded group), the pane area the launcher ----------
  {
    const ctxE = await context(), e = await ctxE.newPage(); e.on("pageerror", (x) => errors.push(`ended: ${x}`));
    await e.goto(`${base}/?window=studio#/missions`); await e.waitForTimeout(500);
    // ⌘W and ⇧⌘W never close Studio: on a page with no terminal the browser's default is prevented, and the page stays
    await e.evaluate(() => { window.__w = []; addEventListener("keydown", (x) => { if (x.code === "KeyW") window.__w.push(x.defaultPrevented); }, true); });
    for (const k of ["Meta+KeyW", "Shift+Meta+KeyW"]) await e.keyboard.press(k);
    ok(JSON.stringify(await e.evaluate(() => window.__w)) === "[true,true]" && /#\/missions/.test(e.url()) && !e.isClosed(), "⌘W and ⇧⌘W on the Missions page: prevented, the page stays", JSON.stringify(await e.evaluate(() => window.__w)));
    await e.evaluate(async () => { for (const t of (await (await fetch("/api/terminals")).json()).terminals) if (t.running) await fetch(`/api/terminals/${t.id}/kill`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); });
    await until(async () => !(await list(e)).some((t) => t.running), 10000);
    const all = await list(e), exited = all.filter((t) => t.state === "exited").length;
    await e.goto(`${base}/?window=studio#/terminals`); await seen(e.locator("[data-term-void]"), 10000); await e.waitForTimeout(400);
    const st = await e.evaluate(() => ({ void: !!document.querySelector("[data-term-void] .wt-new #termCmd"), tabs: document.querySelectorAll(".wt-tabs [data-term-tab]").length, group: document.querySelector("[data-sl-ended-group]")?.dataset.slEndedGroup,
      folded: document.querySelector("[data-sl-ended]")?.getAttribute("aria-expanded"), rows: document.querySelectorAll(".wt-sl [data-sl-row]").length, old: document.querySelectorAll(".wt-grid, .wt-launch, [data-lt='terminals'], .wt-item").length }));
    ok(st.void && st.tabs === 0 && +st.group === all.length && st.folded === "false" && st.rows === 0 && !st.old, `every terminal ended (${all.length}): no tab opens by itself, the empty pane area holds the launcher, and the list folds them into "Ended · ${all.length}"`, JSON.stringify(st));
    await shot(e, "chrome-all-ended.png");
    await e.locator("[data-sl-ended]").click();
    ok(await until(async () => (await e.locator("[data-sl-ended-group] [data-sl-row]").count()) === all.length && (await e.locator("[data-sl-ended]").getAttribute("aria-expanded")) === "true"), "the Ended toggle shows every ended terminal");
    const dimmed = await e.evaluate(() => [...document.querySelectorAll("[data-sl-ended-group] [data-sl-row] .wt-dot")].every((d) => /\b(exited|done)\b/.test(d.className)));
    ok(dimmed, "each with its ended mark (a brick × or a teal check)");
    await e.reload(); await seen(e.locator("[data-term-void]"), 10000);
    ok(await until(async () => (await e.locator("[data-sl-ended]").getAttribute("aria-expanded")) === "true"), "and stays shown after a reload (this browser's choice)");
    // the list's search: free words, state:, mission: and folder: (project: is gone); Esc clears it
    const q = e.locator("[data-sl-q]");
    await q.fill("state:exited"); await e.waitForTimeout(150);
    ok(await e.locator(".wt-sl [data-sl-row]").count() === exited, `state:exited lists the ${exited} that exited`, String(await e.locator(".wt-sl [data-sl-row]").count()));
    await q.fill("mission:orbit"); await e.waitForTimeout(150);
    ok(await e.locator(".wt-sl [data-sl-row]").count() === all.length, "mission:orbit lists every one of the Mission's");
    await q.fill("folder:orbit-app"); await e.waitForTimeout(150);
    ok(await e.locator(".wt-sl [data-sl-row]").count() === all.length, "folder:orbit-app lists every one in that folder");
    await q.fill("mission:unfiled"); await e.waitForTimeout(150);
    ok(await e.locator(".wt-sl [data-sl-row]").count() === 0, "mission:unfiled lists none: every one belongs to the Mission");
    await q.fill("no-such-terminal-zz"); await e.waitForTimeout(150);
    ok(await e.locator("[data-sl-nomatch]").count() === 1 && await e.locator(".wt-sl [data-sl-row]").count() === 0, "a search with no match says so");
    await q.press("Escape");
    ok(await until(async () => (await q.inputValue()) === "" && (await e.locator(".wt-sl [data-sl-row]").count()) === all.length), "Esc clears the search");
    // an ended terminal opens in a pane, its output shown, view only (no Stop: Remove and Restart)
    const one = all.find((t) => !t.running).id;
    await e.locator(`.wt-sl [data-sl-row="${one}"] .wt-st`).click();
    ok(await until(async () => (await panes(e)).some((x) => x.term === one && x.focus) && !(await e.locator("[data-term-void]").count())), "a click on an ended row opens it in a pane");
    // a link to a terminal that is gone, with a tab stored: the empty area says so, and Launch… is its launcher
    await e.evaluate(() => { location.hash = "#/terminals/T-gone-0000"; }); await seen(e.locator('[data-term-void="gone"]'), 5000);
    await e.keyboard.press("Alt+Meta+KeyN");
    ok(await until(async () => e.evaluate(() => !!document.activeElement?.closest("[data-term-void]") && document.activeElement?.id === "termCmd")), "at a gone terminal's address, with a tab stored, ⌥⌘N takes the empty area's launcher");
    await e.evaluate(() => { location.hash = "#/terminals"; }); await seen(e.locator(".wt-stage .wt-pane"), 5000);
    // launching from the empty state (every tab closed again): the inline launcher starts a terminal in a tab of its own
    await e.keyboard.press("Alt+Shift+Meta+KeyW"); await seen(e.locator("[data-term-void]"), 5000);
    await e.locator("[data-term-menu]").click(); await seen(e.locator("[data-term-menu-pop]"), 3000);
    const noPane = await e.$$eval("[data-term-menu-pop] [data-term-mi]", (xs) => xs.map((x) => x.dataset.termMi)); await e.keyboard.press("Escape");
    ok(!["splitRight", "splitDown", "zoom", "clear", "renameTab", "closePane", "closeTab"].some((a) => noPane.includes(a)) && noPane.includes("newTab") && noPane.includes("launch"), "with no pane open the ⋯ menu offers no pane or tab action", JSON.stringify(noPane));
    await e.locator("[data-term-void] #termCmd").fill("echo from-empty; exec cat"); await e.locator("[data-term-void] [data-term-run]").click();
    ok(await until(async () => (await panes(e)).length === 1 && !(await e.locator("[data-term-void]").count()) && /from-empty/.test(await rows(e, (await focused(e)).term)), 10000), "from the empty state the inline launcher starts a terminal in a tab of its own");
    await ctxE.close();
  }

  // ---------- 390 px, and Traditional Chinese ----------
  const ctxP = await context({ width: 390, height: 844, lang: "zh-TW" }), r = await ctxP.newPage(); r.on("pageerror", (e) => errors.push(`phone: ${e}`));
  await r.goto(`${base}/#/terminals`); await seen(r.locator(".wt-stage .wt-pane"), 10000); await r.waitForTimeout(300);
  await menu(r);
  const fit = await r.evaluate(() => { const m = document.querySelector("[data-term-menu-pop]").getBoundingClientRect(); return { l: m.left, r: m.right, vw: innerWidth, sw: document.documentElement.scrollWidth }; });
  ok(fit.l >= 0 && fit.r <= fit.vw && fit.sw <= fit.vw + 1, "at 390 px the open menu fits the screen, no sideways scroll", JSON.stringify(fit));
  ok(/停止/.test(await r.locator('[data-term-menu-pop] [data-term-mi="kill"]').innerText()) && /快捷鍵/.test(await r.locator('[data-term-menu-pop] [data-term-mi="help"]').innerText()), "the menu speaks Traditional Chinese");
  await r.locator('[data-term-menu-pop] [data-term-mi="splitRight"]').click();
  ok(await until(async () => (await panes(r)).length === 2), "and its items work on a narrow screen");
  await shot(r, "chrome-390-zh.png");
  // the right-click menu at 390 px, in Traditional Chinese: inside the screen, no sideways scroll
  await r.locator(".wt-stage .wt-pane .wt-xterm .xterm-screen").last().click({ button: "right" }); await seen(r.locator("[data-term-ctx]"), 3000);
  const cfit = await r.evaluate(() => { const m = document.querySelector("[data-term-ctx]").getBoundingClientRect(); return { l: m.left, r: m.right, b: m.bottom, vw: innerWidth, vh: innerHeight, sw: document.documentElement.scrollWidth }; });
  ok(cfit.l >= 0 && cfit.r <= cfit.vw && cfit.b <= cfit.vh && cfit.sw <= cfit.vw + 1, "at 390 px the right-click menu fits the screen, no sideways scroll", JSON.stringify(cfit));
  ok(/關閉/.test(await r.locator('[data-term-ctx] [data-term-ctx-mi="close"]').innerText()) && /貼上/.test(await r.locator('[data-term-ctx] [data-term-ctx-mi="paste"]').innerText()), "and speaks Traditional Chinese (關閉, 貼上)");
  await r.keyboard.press("Escape");
  await ctxP.close();
  ok(!errors.length, "no page errors", errors.join(" | "));
} finally {
  try { await browser?.close(); } catch {}
  const exited = app && app.exitCode === null && app.signalCode === null ? new Promise((r) => { const t = setTimeout(r, 15000); app.once("exit", () => { clearTimeout(t); r(); }); }) : null;
  try { app?.kill("SIGTERM"); } catch {}
  await exited; rmSync(tmp, { recursive: true, force: true });
}
console.log(`terminal-chrome-ui: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
