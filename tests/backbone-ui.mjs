import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
import { checkedTempDir, assertTempRepo } from "./lib/git-hygiene.mjs"; // repositories only in checked temp folders
// The backbone sidebar (docs/units/backbone-nav.md): Missions with its section, a divider, Unfiled, Pull requests, Review room,
// Terminals and the Inbox (only while it holds open cards), a divider, Settings. Firstmate opens from the floating button;
// Board, Tasks, Library and Peers left the sidebar; Workflows, Crew, Skills, Projects and Doctor live in Settings' Studio section; each route still opens. Labs
// routes show a roadmap panel without the flag and work with it (Settings toggle or ?labs=1); home is Missions; the
// roadmap page lists the planned items. 1440 and 390, light and dark.
//   node tests/backbone-ui.mjs
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync, lstatSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { freePort, waitUp, withSession } from "./boot.mjs";
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, "..");
if(process.env.STARTUP_ACCOUNT_READ_ONLY){await startupAccountReads();process.exit(process.exitCode||0);}
// Playwright: PLAYWRIGHT_MODULE (a path to its index.mjs), else the "playwright" package resolvable from here
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright").catch(() => {
  console.error("backbone-ui: Playwright not found; set PLAYWRIGHT_MODULE to its index.mjs or install it"); process.exit(2); });
if(process.env.STAFFING_UI){await staffingUI(chromium);process.exit(process.exitCode||0);}
if(process.env.STARTUP_FIRSTMATE_UI){await startupFirstmateUI(chromium);process.exit(process.exitCode||0);}
process.env.CREW_SESSION_TOKEN ??= "test-session"; // the server's write guard: a local client sends it as x-crew-session
const tmp = checkedTempDir("crew-bb-");
const state = join(tmp, "fm", "state"), data = join(tmp, "data");
mkdirSync(join(state, "pending"), { recursive: true }); mkdirSync(data);
const ev = (i) => JSON.stringify({ ts: new Date(Date.now() - (5 - i) * 60000).toISOString(), actor: "firstmate", type: "crew_status", task: "T-001", summary: { en: `crew note ${i}`, "zh-TW": `船員記錄 ${i}` } });
writeFileSync(join(state, "events.jsonl"), [1, 2, 3].map(ev).join("\n") + "\n");
writeFileSync(join(data, "intents.jsonl"), JSON.stringify({ id: "I-001", ts: new Date().toISOString(), goal: "Add a price filter", details: "", constraints: null, deadline: null, budget: null, text: "Add a price filter", status: "received", source: "chat" }) + "\n");
const port = await freePort();
const env = { ...process.env }; for (const k of ["GITHUB_TOKEN", "GH_TOKEN", "CREW_GITHUB_TOKEN", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) delete env[k];
const app = spawn("bun", ["src/server.ts"], { cwd: root, stdio: ["ignore", "pipe", "pipe"], env: { ...env, CREW_FM_STATE: state, CREW_PORT: String(port), CREW_GH: "0", CREW_READONLY: "1", CREW_DATA: data,
  CREW_CHAT_PROVIDER: "stub", CREW_RETRO_AUTO: "0", CREW_INSTALL_RUNNER: "mock", CREW_NO_REAL_INSTALL: "1", CREW_GH_NO_CLI: "1", CREW_CLAUDE_BIN: "/nonexistent/claude", CREW_CODEX_BIN: "/nonexistent/codex",
  HOME: join(tmp, "home"), CREW_MAIN_PROJECT: join(tmp, "proj"), CREW_FILE_ALLOW: tmp } });
let appLog = ""; app.stdout.on("data", (d) => (appLog += d)); app.stderr.on("data", (d) => (appLog += d));
const base = `http://127.0.0.1:${port}`;
await waitUp(base, app);
let pass = 0, fail = 0;
const ok = (c, name, extra = "") => { if (c) { pass++; console.log(`  ok    ${name}`); } else { fail++; console.log(`  FAIL  ${name} ${extra}`); } };
const browser = withSession(await chromium.launch(), base);
const errors = [];
const shots = join(root, "tests/out"); mkdirSync(shots, { recursive: true });
const LABS = ["improve", "retro/x", "skill/code/worker", "packs", "pack-draft/x", "fileorg", "docs", "doc/x", "skins", "changes", "change/x", "gates", "remote"];
try {
  for (const width of [1440, 390]) for (const scheme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme });
    // keep the page's event source reachable, so a test can deliver an SSE event
    await ctx.addInitScript(() => { const ES = window.EventSource; window.EventSource = class extends ES { constructor(...a) { super(...a); window.__es = this; } }; });
    // the first-project guide (public/onboarding.js, covered by the onboarding suites) overlays the page; the backbone checks run without it
    await ctx.addInitScript(() => { try { localStorage.setItem("crew.onboarding.journey.dismissed.v1", "1"); } catch {} });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(`${width}/${scheme}: ${e}`));
    // the sidebar is read once Missions has loaded: while it loads, its section is a skeleton (a busy machine took over 600 ms)
    await p.goto(`${base}/`); await p.waitForFunction(() => location.hash === "#/missions" && !!document.querySelector("[data-missions]:not([data-loading])") && !document.querySelector("[data-missions-nav] .pj-side-skel"), null, { timeout: 15000 }).catch(() => {});
    ok(p.url().endsWith("#/missions"), `home is Missions at ${width} ${scheme}`, p.url());
    const views = await p.$$eval(".nav > .nav-item", (bs) => bs.filter((b) => !b.hidden && getComputedStyle(b).display !== "none").map((b) => b.dataset.view));
    // Projects (e0476a6): on a desktop it is the sidebar's own Projects section; the backbone item shows only on a phone
    // the Review room (its rooms, a way back into each) is a backbone item since the room became a whole screen of its own
    // Peers (board-to-board work, docs/units/lan-relay.md) is a backbone item: its inbox waits on the desktop captain
    // Missions (public/missions.js) is first: Studio opens on it
    // the Inbox holds no card here, so it is not in the sidebar; the phone's top bar is the same list
    const want = ["missions", "unfiled", "prs", "room", "terminals", "settings"];
    ok(JSON.stringify(views) === JSON.stringify(want), `the sidebar is Missions, Unfiled, Pull requests, Review room, Terminals and Settings at ${width} ${scheme}`, JSON.stringify(views));
    const shape = await p.evaluate(() => [...document.querySelectorAll(".nav > *")].filter((e) => !e.hidden && getComputedStyle(e).display !== "none" && !e.matches(".nav-labs")).map((e) => e.matches(".nav-sep") ? "|" : e.dataset.view || (e.matches("[data-missions-nav]") ? "section" : e.className)));
    ok(JSON.stringify(shape) === JSON.stringify(width < 760 ? want : ["missions", "|", "unfiled", "prs", "room", "terminals", "|", "settings"]),
      width < 760 ? `the phone's top bar has no dividers at ${width} ${scheme}` : `two dividers: Missions | the pages that follow work | Settings at ${width} ${scheme}`, JSON.stringify(shape));
    ok(await p.locator('.nav > .nav-item#navSettings[data-view="settings"]').isVisible() && await p.locator(".side-foot #navSettings, .side-gear").count() === 0, `Settings is a sidebar item (gear icon), no longer a button in the foot, at ${width} ${scheme}`);
    ok(await p.$$eval('.nav-item[data-view]', (bs) => ["firstmate", "board", "runs", "library", "lan", "crew", "workflows", "skills", "projects", "doctor"].every((v) => bs.filter((b) => b.dataset.view === v).every((b) => !b.getClientRects().length))),
      `Firstmate, Board, Tasks, Library, Peers, Workflows, Crew, Skills, Projects and Doctor are out of the sidebar at ${width} ${scheme}`);
    { // Firstmate opens from the floating button, on a desktop and a phone alike
      await p.evaluate(() => document.body.classList.add("chat-closed")); await p.waitForTimeout(150);
      const fab = await p.locator("#chatFab").isVisible(); if (fab) await p.click("#chatFab"); await p.waitForTimeout(250);
      const opened = await p.evaluate(() => !document.body.classList.contains("chat-closed") && !!document.querySelector("#chat")?.getClientRects().length);
      ok(fab && opened, `Firstmate opens from the floating button at ${width} ${scheme}`, JSON.stringify({ fab, opened }));
      await p.evaluate(() => { document.body.classList.add("chat-closed"); try { localStorage.setItem("crew.chatOpen", "0"); } catch {} }); }
    ok(await p.locator("[data-projects-nav], #projH").count() === 0, `the sidebar has no Projects section at ${width} ${scheme}`);
    ok(!(await p.locator(".nav-labs").isVisible()) && (await p.locator(".nav-labs .nav-item").count()) > 0, `labs items are out of the sidebar without the flag at ${width} ${scheme}`);
    ok((await p.locator('.nav-item[data-view="inbox"] .bb-intents').count()) === 0 && (await p.locator("#navSettings #navDoctor").count()) === 1, `the attention counts sit on the backbone: the Inbox counts decisions only, the Doctor's count is on Settings at ${width} ${scheme}`);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `no sideways scroll at ${width} ${scheme}`);
    await p.screenshot({ path: join(shots, `backbone-sidebar-${width}-${scheme}.png`) });
    if (width === 1440 && scheme === "light") {
      // the page holds one event stream, however many views and modules are open (6 connections per host is all a browser keeps)
      { const q = await ctx.newPage(); let streams = 0; q.on("request", (r) => { if (new URL(r.url()).pathname === "/api/stream") streams++; });
        for (const v of ["#/inbox", "#/crew", "#/runs", "#/workflows", "#/firstmate", "#/settings", "#/library"]) { await q.goto(`${base}/${v}`); await q.waitForTimeout(250); }
        const n = await q.evaluate(() => performance.getEntriesByType("resource").filter((e) => e.name.endsWith("/api/stream")).length);
        ok(streams === 1 && n <= 1, "the page opens one event stream, with several views and modules open", JSON.stringify({ streams, n })); await q.close(); }
      await p.click("#navSettings"); await p.waitForTimeout(200);
      ok(p.url().endsWith("#/settings") && await p.locator("#labsToggle").isVisible() && await p.getAttribute("#navSettings", "aria-current") === "page", "clicking Settings opens Settings and marks it current");
      { // Settings opens with Studio's own pages, each linked, described, with the status the sidebar showed
        await p.waitForSelector("[data-settings-projects] [data-project-row]", { timeout: 8000 }).catch(() => {});
        const studio = await p.evaluate(() => { const sec = document.querySelector("[data-settings-studio]"), first = document.querySelector("#view .page > .card, #view .page > section");
          return { first: first === sec, h: sec?.querySelector("h2")?.textContent, entries: [...(sec?.querySelectorAll("[data-studio-entry]") || [])].map((a) => [a.dataset.studioEntry, a.getAttribute("href"), (a.querySelector(".faint")?.textContent || "").length > 20]),
            rows: [...(sec?.querySelectorAll("[data-settings-projects] [data-project-row]") || [])].map((r) => [r.dataset.projectRow, !!r.querySelector("[data-project-status]")?.textContent]), add: !!sec?.querySelector("[data-settings-add-project]") }; });
        ok(studio.first && studio.h === "Studio" && JSON.stringify(studio.entries) === JSON.stringify([["workflows", "#/workflows", true], ["crew", "#/team", true], ["skills", "#/skills", true], ["projects", "#/projects", true], ["doctor", "#/doctor", true]])
          && studio.rows.length >= 2 && studio.rows.every(([, st]) => st) && studio.add,
          "Settings starts with Studio: Workflows, Crew, Skills, Projects (each project's row with its state, and +) and Doctor, each with a line on what it holds", JSON.stringify(studio)); }
      { // the Studio counts change in place while Settings is open; an unsaved edit of the operating rules survives that updater
        await p.waitForSelector("#rulesText:not([disabled])"); await p.waitForFunction(() => !!document.querySelector("#rulesState")?.textContent, null, { timeout: 5000 }).catch(() => {});
        const before = await p.evaluate(() => { const c = document.querySelector('[data-studio-status="crew"]'), d = document.querySelector('[data-studio-status="doctor"]'), t = document.querySelector("#rulesText");
          c.__mark = d.__mark = t.__mark = 1; t.value = t.value + "\nAsk before touching the release branch."; t.dispatchEvent(new Event("input"));
          return { crew: c.hidden ? "" : c.textContent, doctor: d.hidden ? "" : d.textContent, typed: t.value }; });
        await p.evaluate(() => { S.crew.push({ actor: "worker-bb", alive: true, phase: "building" }); const real = window.crewDoctor.attention; window.__docReal = real; window.crewDoctor.attention = () => real() + 3; });
        const changed = await p.waitForFunction(() => /at work/.test(document.querySelector('[data-studio-status="crew"]')?.textContent || "") && document.querySelector('[data-studio-status="crew"]').__mark === 1
          && document.querySelector('[data-studio-status="doctor"]').__mark === 1 && /need/.test(document.querySelector('[data-studio-status="doctor"]').textContent), null, { timeout: 5000 }).then(() => true, () => false);
        await p.waitForTimeout(2300); // past another tick of the 2 s updater
        const after = await p.evaluate(() => { const c = document.querySelector('[data-studio-status="crew"]'), d = document.querySelector('[data-studio-status="doctor"]'), t = document.querySelector("#rulesText");
          return { crew: c.textContent, doctor: d.textContent, same: c.__mark === 1 && d.__mark === 1 && t.__mark === 1, typed: t.value, save: !document.querySelector("#rulesSave").disabled }; });
        ok(changed && after.same && after.crew !== before.crew && after.doctor !== before.doctor && after.typed === before.typed && after.save,
          "with Settings open, the crew and Doctor counts change in place, and an unsaved operating-rules edit (and its Save) survives the 2 s updater", JSON.stringify({ before, after, changed }));
        await p.evaluate(() => { S.crew.pop(); window.crewDoctor.attention = window.__docReal; const t = document.querySelector("#rulesText"); t.value = t.value.replace("\nAsk before touching the release branch.", ""); t.dispatchEvent(new Event("input")); }); }
      await p.screenshot({ path: join(shots, "backbone-settings-1440-light.png"), fullPage: true });
      // each page that left the sidebar still opens by its link, and lights the item it now lives under
      for (const [hash, h1, lit] of [["#/board", null, "missions"], ["#/runs", null, "missions"], ["#/library", null, "missions"], ["#/firstmate", "Firstmate", "missions"], ["#/workflows", null, "settings"], ["#/team", null, "settings"], ["#/crew", null, "settings"],
        ["#/skills", null, "settings"], ["#/projects", "Projects", "settings"], ["#/doctor", null, "settings"], ["#/lan", null, null], ["#/unfiled", "Unfiled", "unfiled"], ["#/inbox", null, "inbox"]]) {
        await p.goto(`${base}/${hash}`); await p.waitForTimeout(250);
        const st = await p.evaluate(() => ({ route: S.route?.name, h1: document.querySelector("#view h1")?.textContent?.trim() || "", lit: [...document.querySelectorAll('.nav-item[aria-current="page"]')].filter((b) => b.getClientRects().length).map((b) => b.dataset.view) }));
        ok(st.h1 && (!h1 || st.h1 === h1) && JSON.stringify(st.lit) === JSON.stringify(lit ? [lit] : []), `${hash} opens its page and lights ${lit || "no sidebar item"}`, JSON.stringify(st)); }
      { // the Inbox item appears while it holds a card and goes again when it is empty
        await p.goto(`${base}/#/missions`); await p.waitForTimeout(300);
        const inboxShown = () => p.evaluate(() => { const b = document.querySelector('.nav > .nav-item[data-view="inbox"]'); return !!b && !b.hidden && getComputedStyle(b).display !== "none"; });
        const emptyHidden = !(await inboxShown());
        await p.screenshot({ path: join(shots, "backbone-sidebar-inbox-empty-1440-light.png") });
        writeFileSync(join(state, "pending", "D-bb-inbox.json"), JSON.stringify({ id: "D-bb-inbox", purpose: "question", kind: "choice", title: "Ship the price filter?", ts: new Date().toISOString(),
          details: { en: { title: "Ship the price filter?", options: { A: { description: "Yes" }, B: { description: "No" } } } } }));
        const shown = await p.waitForFunction(() => { const b = document.querySelector('.nav > .nav-item[data-view="inbox"]'); return !!b && !b.hidden && b.querySelector("#navInbox")?.textContent === "1"; }, null, { timeout: 10000 }).then(() => true, () => false);
        const order = await p.$$eval(".nav > .nav-item", (bs) => bs.filter((b) => !b.hidden && getComputedStyle(b).display !== "none").map((b) => b.dataset.view));
        await p.screenshot({ path: join(shots, "backbone-sidebar-inbox-1440-light.png") });
        rmSync(join(state, "pending", "D-bb-inbox.json"));
        const gone = await p.waitForFunction(() => document.querySelector('.nav > .nav-item[data-view="inbox"]')?.hidden === true, null, { timeout: 10000 }).then(() => true, () => false);
        ok(emptyHidden && shown && gone && JSON.stringify(order) === JSON.stringify(["missions", "unfiled", "prs", "room", "terminals", "inbox", "settings"]),
          "the Inbox item shows, with its count, after Terminals while a card is open, and leaves the sidebar when the Inbox is empty", JSON.stringify({ emptyHidden, shown, gone, order })); }
      { // the collapsed sidebar keeps every item as an icon, its section as marks, and both dividers
        await p.evaluate(() => document.querySelector("#sideTog").click()); await p.waitForTimeout(250);
        const rail = await p.evaluate(() => ({ collapsed: document.body.classList.contains("side-collapsed"), items: [...document.querySelectorAll(".nav > .nav-item")].filter((b) => b.getClientRects().length).map((b) => { const r = b.getBoundingClientRect(); return [b.dataset.view, Math.round(r.width)]; }),
          seps: [...document.querySelectorAll(".nav > .nav-sep")].filter((e) => e.getClientRects().length).length, side: Math.round(document.querySelector(".side").getBoundingClientRect().width) }));
        await p.screenshot({ path: join(shots, "backbone-sidebar-collapsed-1440-light.png") });
        await p.evaluate(() => document.querySelector("#sideTog").click()); await p.waitForTimeout(150);
        ok(rail.collapsed && rail.side <= 64 && rail.items.length === 6 && rail.items.every(([, w]) => w === 40) && rail.seps === 2, "the collapsed sidebar shows each item as a 40 px icon, with both dividers", JSON.stringify(rail)); }
      await p.goto(`${base}/#/settings`); await p.waitForSelector("#labsToggle");
      ok(await p.locator('a.bb-set[href="#/doctor"]', { hasText: "Doctor" }).isVisible() && await p.locator('a[href="#/remote"]', { hasText: "Phone pairing" }).isVisible() && await p.locator('a[href="#/roadmap"]', { hasText: "Roadmap" }).isVisible() && await p.locator("label", { hasText: "Show labs" }).isVisible(), "settings holds Doctor, phone pairing, the roadmap and the Show labs switch");
      for (const r of LABS) { await p.goto(`${base}/#/${r}`); await p.waitForTimeout(150);
        const panel = p.locator("[data-roadmap-panel]");
        ok(await panel.isVisible() && /This is on the roadmap/.test(await panel.textContent()) && await panel.locator("button", { hasText: "Show labs" }).isVisible() && /M\d/.test(await panel.textContent()), `#/${r} without labs shows the roadmap panel (text, milestone, Show labs), not a 404`); }
      await p.goto(`${base}/#/packs`); await p.waitForSelector("[data-roadmap-panel] button");
      await p.locator("[data-roadmap-panel] button", { hasText: "Show labs" }).click(); await p.waitForTimeout(400);
      ok(!(await p.locator("[data-roadmap-panel]").count()) && await p.locator("h1", { hasText: "Packs" }).isVisible() && await p.locator(".nav-labs").isVisible(), "the panel's Show labs renders the real page and the labs group");
      await p.goto(`${base}/#/settings`); await p.uncheck("#labsToggle"); await p.waitForTimeout(100);
      ok(!(await p.locator(".nav-labs").isVisible()), "unticking Show labs hides the labs group again");
      await p.check("#labsToggle"); await p.waitForTimeout(150);
      ok(await p.locator(".nav-labs").isVisible() && (await p.locator(".nav-labs .nav-item").count()) > 0 && await p.evaluate(() => localStorage.getItem("crew.labs") === "1"), "Show labs (Settings) puts the labs items back in the sidebar");
      await p.goto(`${base}/#/roadmap`); await p.waitForSelector("[data-roadmap]");
      const rows = await p.$$eval("[data-roadmap]", (rs) => rs.map((r) => ({ m: r.querySelector(".tid")?.textContent?.trim(), planned: /planned/.test(r.querySelector(".badge")?.textContent ?? ""), t: r.querySelector(".bb-rm-t")?.textContent?.trim() })));
      ok(rows.length === 7 && rows.every((r) => /^M\d/.test(r.m) && r.planned && r.t.length > 20) && JSON.stringify(rows.map((r) => r.m)) === JSON.stringify(["M4/M5", "M6", "M7", "M7", "M8", "M3/gates", "M2.5"]), "the roadmap lists each planned item with its milestone and a description", JSON.stringify(rows));
      await p.goto(`${base}/#/crew`);
      ok(await p.waitForSelector("[data-crew-activity] .ev", { timeout: 4000 }).then(() => true, () => false), "Crew shows the activity log on a cold load (activity folds into Crew)");
      { // the embed keeps its own unfiltered list and leaves #/activity's filter alone
        const all = await p.evaluate(() => fetch("/api/activity?limit=25").then((r) => r.json()));
        const type = "nobody-by-this-name"; // an actor filter that matches nothing
        await p.goto(`${base}/#/activity`); await p.waitForSelector("#evlist", { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(400);
        await p.fill('[data-lt-q="activity"]', `actor:${type}`); await p.waitForTimeout(600); // the Actor facet as a key:value word (public/list-tools.js)
        const filtered = await p.locator("#evlist .ev").count();
        await p.goto(`${base}/#/crew`); await p.waitForSelector("[data-crew-activity] .ev"); await p.waitForTimeout(300);
        const shown = await p.$$eval("[data-crew-activity] .ev", (es) => es.length);
        await p.goto(`${base}/#/activity`); await p.waitForSelector("#evlist", { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(600);
        ok(!!type && filtered < all.length && shown === Math.min(25, all.length) && (await p.locator("#evlist .ev").count()) === filtered && (await p.inputValue('[data-lt-q="activity"]')) === `actor:${type}`,
          "Crew's activity is the unfiltered log after a filtered #/activity visit, and the filter is still there when you go back", JSON.stringify({ type, shown, all: all.length, filtered })); }
      { // a Crew re-render after the list is older than 3 s (an SSE crew event, a language switch) keeps the activity block and its items
        await p.goto(`${base}/#/crew`); await p.waitForSelector("[data-crew-activity] .ev");
        let fetches = 0; const onReq = (r) => { if (r.url().includes("/api/activity?limit=25")) fetches++; }; p.on("request", onReq);
        await p.evaluate(() => { const real = Date.now; Date.now = () => real() + 10_000; }); // the loaded list is now 10 s old, whatever the refresh timer did
        const n0 = fetches;
        // counted in the same task as the re-render: no refetch can put the block back in between
        const afterSse = await p.evaluate(() => { window.__es?.dispatchEvent(new MessageEvent("crew", { data: JSON.stringify({ crew: [], tasks: [] }) })); return document.querySelectorAll("[data-crew-activity] .ev").length; });
        await p.waitForTimeout(300); const n1 = fetches; // the stale re-render refetched in the background
        await p.evaluate(() => { const real = Date.now; Date.now = () => real() + 10_000; });
        const afterLang = await p.evaluate(() => { setLang("zh-TW"); return document.querySelectorAll("[data-crew-activity] .ev").length; });
        await p.evaluate(() => setLang("en"));
        // a visit to a stale list loads it again
        await p.goto(`${base}/#/activity`); await p.waitForTimeout(200); await p.evaluate(() => { const real = Date.now; Date.now = () => real() + 10_000; });
        const n2 = fetches; await p.goto(`${base}/#/crew`); await p.waitForTimeout(300); const n3 = fetches;
        const stillThere = await p.locator("[data-crew-activity] .ev").count();
        p.off("request", onReq);
        ok(afterSse > 0 && afterLang > 0 && n1 > n0 && n3 > n2 && stillThere > 0, "after 3 s, a Crew re-render (SSE crew event, language switch) still shows the activity block with its items, and refetches it in the background; a visit to a stale list loads it again",
          JSON.stringify({ afterSse, afterLang, n0, n1, n2, n3, stillThere })); }
      await p.evaluate(() => { const b = document.createElement("button"); b.className = "nav-item"; b.dataset.view = "late"; b.textContent = "Late"; document.querySelector(".nav").append(b); });
      ok(await Promise.race([p.evaluate(() => new Promise((r) => setTimeout(() => r(!!document.querySelector('.nav-labs .nav-item[data-view="late"]')), 50))), new Promise((r) => setTimeout(() => r(false), 2000))]), "an item added later lands in labs and the page stays responsive");
      await p.evaluate(() => setLang("zh-TW")); await p.waitForTimeout(200);
      const zh = await p.$$eval(".nav > .nav-item[data-backbone] .nl", (ns) => ns.map((n) => n.textContent));
      ok(JSON.stringify(zh) === JSON.stringify(["任務目標", "未歸檔", "Pull requests", "審查室", "終端機", "收件匣", "設定"]), "switching to zh-TW relabels the backbone items and Settings", JSON.stringify(zh));
      await p.goto(`${base}/#/missions`); await p.waitForTimeout(300); await p.screenshot({ path: join(shots, "backbone-sidebar-1440-light-zh-TW.png") });
      await p.goto(`${base}/#/settings`); await p.waitForSelector("[data-settings-studio] h2");
      ok((await p.textContent("[data-settings-studio] h2")) === "Studio 管理", "zh-TW: the Settings section reads Studio 管理");
      await p.evaluate(() => setLang("en"));
    }
    if (width === 390 && scheme === "dark") {
      // wait for what the assertion reads (the page and the sidebar's labs group), not a fixed time
      const q = await ctx.newPage(); const dbg = []; q.on("response", (r) => { if (r.url().includes("/api/docs")) dbg.push(r.status()); }); q.on("pageerror", (e) => dbg.push(String(e))); q.on("console", (m) => { if (m.type() === "error") dbg.push(m.text()); });
      await q.goto(`${base}/?labs=1#/docs`);
      await q.waitForSelector("h1:has-text('Documents')", { timeout: 10000 }).catch(() => {});
      await q.waitForFunction(() => { const g = document.querySelector(".nav-labs"); return !!g && getComputedStyle(g).display !== "none" && g.querySelectorAll(".nav-item").length > 0; }, null, { timeout: 10000 }).catch(() => {});
      ok(!(await q.locator("[data-roadmap-panel]").count()) && await q.locator("h1", { hasText: "Documents" }).isVisible() && await q.evaluate(() => localStorage.getItem("crew.labs") === "1")
        && await q.evaluate(() => { const g = document.querySelector(".nav-labs"); return !!g && getComputedStyle(g).display !== "none" && g.querySelectorAll(".nav-item").length > 0; }),
        "?labs=1 turns labs on, puts the labs group in the sidebar and the labs page renders",
        JSON.stringify([await q.evaluate(() => ({ panel: !!document.querySelector("[data-roadmap-panel]"), h1: document.querySelector("h1")?.textContent, labs: localStorage.getItem("crew.labs"), group: (() => { const g = document.querySelector(".nav-labs"); return g ? [getComputedStyle(g).display, g.querySelectorAll(".nav-item").length] : null; })(), hash: location.hash, search: location.search, view: document.querySelector("#view")?.innerHTML.slice(0, 200), active: document.activeElement?.tagName })), dbg]));
    }
    await ctx.close();
  }
  ok(errors.length === 0, "no page errors", errors.join("\n"));
} catch (e) { fail++; console.log("  FAIL  exception", e, appLog.slice(-2000)); }
finally { await browser.close(); app.kill(); }
console.log(`\nbackbone-ui: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

// One actual browser, many contexts. Only disposable local API/provider fixtures.
async function startupFirstmateUI(chromium){
 const projectMode=process.env.STARTUP_PROJECT_UI==="1",targetWorkflow=projectMode?"code-firstmate":"native-fixture";
 const tmp=checkedTempDir("crew-startup-ui-"),home=join(tmp,"home"),data=join(tmp,"data"),token="startup-ui-synthetic-session";
 mkdirSync(join(home,".codex"),{recursive:true});writeFileSync(join(home,".codex","config.toml"),'model="fixture-model"\nmodel_reasoning_effort="low"\n');
 const port=await freePort(),controlPort=await freePort(),base=`http://127.0.0.1:${port}`,shots=process.env.STARTUP_SHOTS||"/tmp/v2-startup-firstmate-captures";mkdirSync(shots,{recursive:true});
 const env={...process.env,HOME:home,CODEX_HOME:join(home,".codex"),CREW_DATA:data,CREW_RUNTIME_DIR:join(tmp,"runtime"),CREW_PORT:String(port),CREW_SESSION_TOKEN:token,CREW_GH:"0",CREW_CHAT_PROVIDER:"stub",CREW_INSTALL_RUNNER:"mock",CREW_NO_REAL_INSTALL:"1",CREW_HOST_CODEX_BIN:join(here,"fixture/codex-account.mjs"),CREW_HOST_CLAUDE_BIN:"/nonexistent/claude",CREW_CODEX_BIN:"/nonexistent/codex",CREW_CLAUDE_BIN:"/nonexistent/claude",ACCOUNT_FIXTURE_PORT:String(controlPort),ACCOUNT_FIXTURE_LOG:join(tmp,"rpc.jsonl"),ACCOUNT_FIXTURE_UI_PROPOSAL:"1"};
 for(const k of ["CREW_FM_STATE","CREW_MAIN_PROJECT","GITHUB_TOKEN","GH_TOKEN","CREW_GITHUB_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY"])delete env[k];
 const app=spawn("bun",["src/server.ts"],{cwd:root,env,stdio:["ignore","pipe","pipe"]});let output="";app.stdout.on("data",b=>output+=b);app.stderr.on("data",b=>output+=b);let browser,closing=false,pass=0,fail=0;const contexts=[],errors=[],captures=[];
 const check=(v,name)=>{console.log(`${v?"ok":"FAIL"} ${name}`);v?pass++:fail++;};
 const api=async(path,body)=>{const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{"content-type":"application/json","x-crew-session":token},body:body===undefined?undefined:JSON.stringify(body)});return{status:r.status,body:await r.json()};};
 const until=async(f)=>{for(let i=0;i<200;i++){if(await f())return true;await new Promise(r=>setTimeout(r,30));}return false;};
 const frame=async(p,key,target)=>{if(errors.some(e=>/crashed|disconnected/.test(e)))throw new Error("STOP: owned browser failure; no retry");const el=p.locator(target).first();await el.waitFor({state:"visible",timeout:10000});await p.waitForFunction(selector=>{const e=document.querySelector(selector);if(!e)return false;const b=e.getBoundingClientRect();let left=0,top=0,right=innerWidth,bottom=innerHeight;for(let a=e.parentElement;a;a=a.parentElement){const css=getComputedStyle(a),r=a.getBoundingClientRect();if(/auto|scroll|hidden|clip/.test(css.overflowY)){top=Math.max(top,r.top);bottom=Math.min(bottom,r.bottom);}if(/auto|scroll|hidden|clip/.test(css.overflowX)){left=Math.max(left,r.left);right=Math.min(right,r.right);}}if(b.width>0&&b.height>0&&b.x>=left-1&&b.y>=top-1&&b.right<=right+1&&b.bottom<=bottom+1)return true;e.scrollIntoView({block:"center",inline:"nearest"});return false;},target,{timeout:10000});check(true,`${key}: material target inside viewport`);check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${key}: no horizontal page overflow`);if(key.endsWith("dispatch-actions"))check(await el.evaluate(e=>{const b=e.getBoundingClientRect(),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return e===hit||e.contains(hit);}),`${key}: actual captain action is unobstructed and reachable`);const file=join(shots,key+".png");await p.screenshot({path:file});captures.push(file);};
 try{
  await waitUp(base,app);const executablePath=chromium.executablePath();if(!existsSync(executablePath))throw new Error("Owned Playwright browser missing; no fallback launch");
  // Exactly one launch. A crash is fatal; never retry or touch user Chrome.
  browser=withSession(await chromium.launch({headless:true,executablePath,timeout:15000,env:{...process.env,HOME:home}}),base,token);browser.on("disconnected",()=>{if(!closing)errors.push("owned browser disconnected")});
  for(const width of [390,1440])for(const theme of ["light","dark"])for(const language of ["en","zh-TW"]){
   const ctx=await browser.newContext({viewport:{width,height:900},colorScheme:theme});await ctx.addInitScript(({language,theme})=>{localStorage.setItem("crew.lang",language);localStorage.setItem("crew.theme",theme);localStorage.setItem("crew.chatOpen","0");localStorage.setItem("crew.chatMode","status");localStorage.setItem("crew.onboarding.journey.dismissed.v1","1");},{language,theme});await ctx.route(/^https?:\/\/(?!127\.0\.0\.1(?::|\/))/,route=>route.abort());const p=await ctx.newPage();p.on("pageerror",e=>errors.push(String(e)));p.on("crash",()=>{errors.push("owned page crashed");});await p.goto(base+"/#/board");await p.waitForFunction(()=>S.conn==="live");await p.evaluate(()=>{window.__accountEvents=[];LIVE.es.addEventListener("codex-account",e=>window.__accountEvents.push(JSON.parse(e.data).state));});const key=`${width}-${theme}-${language}`;await frame(p,`${key}-board-welcome`,"[data-firstmate-welcome] h2");await frame(p,`${key}-connect-account`,"[data-codex-connect]");check(await p.locator("[data-codex-connect]").isEnabled(),`${key}: captain can explicitly connect from Board`);check(!await p.locator("[data-section=cutover]").count(),`${key}: no terminal cutover required on entry`);contexts.push({ctx,p,key});
  }
  const captain=contexts[0].p;await captain.locator("[data-codex-connect]").click();check(await until(async()=>(await api("/api/codex/account")).body.state==="pending"),"actual Board Connect starts only the offline official-account fixture");
  for(const {p,key}of contexts)await frame(p,`${key}-pending-account`,"[data-codex-cancel]");
  await fetch(`http://127.0.0.1:${controlPort}/complete`,{method:"POST"});check(await until(async()=>(await api("/api/main")).body.state==="attached"),"explicit Connect completion creates Studio-owned primary without existing terminal ID");/* since a6fd64f a started primary opens its conversation (openNativeConversation: Board with the Firstmate chat open), not the #/firstmate page */await captain.waitForURL("**/#/board",{timeout:10000});await captain.locator("#chatIn").waitFor({state:"visible",timeout:10000}).catch(()=>{});check(captain.url().endsWith("#/board")&&await captain.locator("#chatIn").isVisible(),"new primary continues to the Firstmate conversation without starting a Task");check((await api("/api/wruns")).body.runs.length===0,"primary startup did not allocate native workflow work");
  for(const {p,key}of contexts){
   await p.goto(base+"/#/firstmate");await p.locator("[data-model-effort]").waitFor();
   /* the crew is one line naming the team version, linking to the Crew page; no staffing wizard on the Firstmate page */
   {const zh=key.endsWith("zh-TW"),line=p.locator("[data-firstmate-crew]");await p.waitForFunction(()=>document.querySelector("[data-firstmate-crew]")?.dataset.firstmateCrew!=="loading",null,{timeout:10000});const text=await line.innerText(),team=(await api("/api/team")).body.team;
    check(!await p.locator("[data-staffing]").count()&&!/Choose your crew together|一起決定代理配置/.test(await p.locator("#view").innerText()),`${key}: the Firstmate page shows no pre-team staffing panel`);
    check((team?text.includes(zh?`人員：團隊 v${team.version}`:`Crew: team v${team.version}`):text.includes(zh?"人員：還沒有團隊":"Crew: no team yet"))&&text.includes(zh?(team?"在船員頁調整":"到船員頁設定"):(team?"adjust on the Crew page":"set it up on the Crew page"))&&await line.locator('a[href="#/team"]').count()===1,`${key}: one crew line names the team and links to the Crew page (${text})`);
    await line.scrollIntoViewIfNeeded();check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${key}: the crew line fits the width`);await p.screenshot({path:join(shots,key+"-firstmate-crew-line.png")});}check((await p.locator("#view").innerText()).includes("fixture-model"),`${key}: actual vendor-owned identity shown`);check(!await p.locator("[data-section=cutover]").count()&&!/HANDOFF|--resume|\/exit/.test(await p.locator("#view").innerText()),`${key}: native success has no legacy handoff/terminal instructions`);await frame(p,`${key}-owned-firstmate`,"[data-model-effort]");/* the captain's page already has the chat open: starting the primary opened it (openNativeConversation) */if(!await p.locator("#chatIn").isVisible())await p.locator("#chatFab").click();check(await p.locator("#chatProv").isHidden()&&await p.locator("#chatClear").isHidden(),`${key}: old status-model/cache controls are not primary controls`);check(!/Status \(read-only\)|狀態（唯讀）/.test(await p.locator("#chatMode").innerText()),`${key}: single primary conversation`);check(!/studio:handoff|Studio native tools/.test(await p.locator("#chatLog").innerText()),`${key}: bootstrap is not shown as captain conversation`);await frame(p,`${key}-primary-chat`,"#chatSend");await p.locator("#chatClose").click();await p.goto(base+"/#/doctor");await frame(p,`${key}-verified-account`,"[data-codex-account=ready] [data-account-status]");
  }
  if(!projectMode)await api("/api/wf",{id:"native-fixture",name:"Offline starter",locale:"en"});await captain.goto(base+"/#/firstmate");await captain.locator("#chatFab").click();
  if(projectMode){const repo=join(tmp,"captain-project");mkdirSync(repo);for(const args of [["init","-b","main"],["-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","--allow-empty","-m","Initial fixture"]]){if(spawnSync("git",args,{cwd:repo,stdio:"ignore"}).status)throw new Error("owned project setup failed");}const baseline=(await api("/api/policies")).body.projects.length;await captain.locator("#chatIn").fill("NATIVE-PROJECT "+JSON.stringify({path:repo,name:"Fixture board",workflow:targetWorkflow,version:1,text:"Fix the synthetic board spacing"}));await captain.locator("#chatSend").click();check(await until(async()=>(await api("/api/scards")).body.cards.some(c=>c.workflow==="firstmate-register-project")),"actual primary proposes project registration without manual Gates");await captain.locator("#chatClose").click();const registration=(await api("/api/scards")).body.cards.find(c=>c.workflow==="firstmate-register-project");check((await api("/api/policies")).body.projects.length===baseline,"registration proposal grants no project before captain approval");await until(async()=>(await api(`/api/wruns/${registration.run}`)).body.nodes.register.waiting==="card");for(const {p,key}of contexts){const show=p.locator("[data-new-card-show]");if(await show.isVisible()){await show.click();await p.locator("[data-new-card-cue]").waitFor({state:"detached"});}else await p.goto(base+`/#/inbox/${registration.id}`);const rootSel=`[data-scard="${registration.id}"]`;await p.locator(rootSel).waitFor();check((await p.locator(rootSel).innerText()).includes(repo)&&registration.captainOnly,`${key}: actual registration card identifies exact local repository and captain authority`);await frame(p,`${key}-registration-top`,rootSel+" .cc-h");await frame(p,`${key}-registration-identity`,rootSel+" .cc-pre");await frame(p,`${key}-registration-dispatch-actions`,rootSel+' [data-option="approve"]');}await captain.locator(`[data-scard="${registration.id}"] [data-option="approve"]`).click();check(await until(async()=>(await api("/api/policies")).body.projects.length===baseline+1),"actual captain registration answer creates one project");check(!(await api("/api/wruns")).body.runs.some(r=>r.workflow===targetWorkflow),"registration answer alone starts no coding work");}
  else{await captain.locator("#chatIn").fill("Please propose the offline demo");await captain.locator("#chatSend").click();await captain.locator("#chatClose").click();}
  check(await until(async()=>(await api("/api/scards")).body.cards.some(c=>c.workflow==="firstmate-proposal")),"actual primary chat tool call raises a real native captain card");const card=(await api("/api/scards")).body.cards.find(c=>c.workflow==="firstmate-proposal");
  await until(async()=>(await api(`/api/wruns/${card.run}`)).body.nodes.dispatch.waiting==="card");
  for(const {p,key}of contexts){const show=p.locator("[data-new-card-show]");if(await show.isVisible()){await show.click();await p.locator("[data-new-card-cue]").waitFor({state:"detached"});}else await p.goto(base+`/#/inbox/${card.id}`);const rootSel=`[data-scard="${card.id}"]`;await p.locator(rootSel).waitFor();check((await p.locator(rootSel).innerText()).includes(`${targetWorkflow} v1`),`${key}: captain sees exact pinned target workflow/version`);await frame(p,`${key}-dispatch-top`,rootSel+" .cc-h");await frame(p,`${key}-dispatch-target`,rootSel+" .cc-pre");await frame(p,`${key}-dispatch-actions`,rootSel+' [data-option="approve"]');}
  const rootSel=`[data-scard="${card.id}"]`;await captain.locator(rootSel+' [data-option="approve"]').click();check(await until(async()=>(await api("/api/wruns")).body.runs.filter(r=>r.workflow===targetWorkflow).length===1),"actual captain card approval dispatches exactly one pinned native workflow");
  for(const {p,key}of contexts){await p.goto(base+"/#/board");await p.locator("[data-firstmate-welcome]").waitFor({state:"detached"});await frame(p,`${key}-dispatched-board`,"#view h1");}
  const records=readFileSync(join(tmp,"rpc.jsonl"),"utf8");check(records.split("\n").filter(Boolean).map(l=>JSON.parse(l)).filter(r=>r.method==="thread/start").length===1,"only the explicit captain context creates one primary; passive contexts cannot duplicate it");check(!records.includes('"method":"thread/list"')&&!records.includes('"method":"thread/resume"')&&!records.includes('"method":"thread/fork"'),"UI native path never selects/resumes/forks an existing terminal");const childBeforeStop=(await api("/api/wruns")).body.runs.find(r=>r.workflow===targetWorkflow);await captain.goto(base+"/#/firstmate");await captain.locator("#chatFab").click();await captain.locator("#chatLog").getByRole("button",{name:"Stop Firstmate",exact:true}).click();check(await until(async()=>(await api("/api/main")).body.state==="detached"),"actual captain Stop closes Studio-owned primary");const stopped=(await api("/api/main")).body;check(stopped.driver.holder==="none"&&!stopped.driver.resume&&stopped.resume===null,"native Stop does not invent terminal ownership or resume command");check((await api("/api/wruns")).body.runs.some(r=>r.id===childBeforeStop.id&&r.workflow===targetWorkflow),"stopping primary preserves independently dispatched child Task");for(const {p,key}of contexts){await p.goto(base+"/#/firstmate");await p.locator("#startCodexBtn").waitFor();check(await p.locator("#startCodexBtn").isEnabled(),`${key}: explicit fresh native start remains available after Stop`);if(await p.locator("body").evaluate(e=>e.classList.contains("chat-closed")))await p.locator("#chatFab").click();await p.locator("#chatLog [data-banner=detached]").waitFor();const text=await p.locator("#chatLog").innerText();check(/Firstmate stopped|Firstmate 已停止/.test(text)&&!/The terminal is driving|終端機駕駛中|Handed back|已交回|--resume|Run in a terminal/.test(text),`${key}: stopped primary has no invented terminal handoff bubble`);await frame(p,`${key}-native-stopped`,"#chatLog [data-banner=detached]");}check(!errors.length,"no page errors or browser crashes");
 }catch(e){fail++;console.log("FAIL startup UI",String(e));for(const {p,key}of contexts){console.log("diagnostic",key,await p.evaluate(()=>({connection:S.conn,eventSource:LIVE.es?.readyState,accountEvents:window.__accountEvents,account:document.querySelector("[data-codex-account]")?.getAttribute("data-codex-account"),active:document.activeElement?.tagName})).catch(()=>({unavailable:true})));}}
 finally{closing=true;for(const r of (await api("/api/wruns").catch(()=>({body:{runs:[]}}))).body.runs)if(!["succeeded","failed","cancelled"].includes(r.status))await api(`/api/wruns/${r.id}/cancel`,{reason:"owned UI cleanup"}).catch(()=>{});for(const {ctx}of contexts)await ctx.close().catch(()=>{});if(browser)await browser.close();if(app.exitCode===null&&app.signalCode===null){const done=new Promise(r=>app.once("exit",r));app.kill("SIGTERM");await done;}if(existsSync(join(tmp,"rpc.jsonl"))){const pids=[...new Set(readFileSync(join(tmp,"rpc.jsonl"),"utf8").split("\n").filter(Boolean).map(l=>JSON.parse(l).pid).filter(Boolean))];for(let n=0;n<30;n++){if(pids.every(pid=>{try{process.kill(pid,0);return false}catch{return true}}))break;await new Promise(r=>setTimeout(r,20));}check(pids.every(pid=>{try{process.kill(pid,0);return false}catch{return true}}),"all owned offline app-server fixtures actually exit after Studio cleanup");}writeFileSync(join(shots,"manifest.json"),JSON.stringify({captures,errors,pass,fail,mode:"actual isolated server/offline account+Codex tool fixture; no real vendor quality claim",coffeeRoute:"navigation contract only; coffee implementation integrates separately"},null,2));const thaw=p=>{const st=lstatSync(p);if(st.isSymbolicLink())return;if(st.isDirectory()){chmodSync(p,st.mode|0o700);for(const e of readdirSync(p))thaw(join(p,e));}};thaw(tmp);rmSync(tmp,{recursive:true,force:true});}
 console.log(`startup-firstmate-ui: ${pass} passed, ${fail} failed`);process.exitCode=fail?1:0;
}

async function startupAccountReads(){
 const {runInNewContext}=await import("node:vm"),source=readFileSync(join(root,"public/takeover.js"),"utf8"),fragment=source.slice(source.indexOf("const ACCOUNT="),source.indexOf("function accountPanel("));const listeners=new Map(),reads=[];let mutations=0,pass=0,fail=0;const sandbox={S:{route:{name:"board"}},soft:()=>{},render:()=>{},dispatchEvent:()=>{},Event,addEventListener:(type,fn)=>listeners.set(type,fn),getJ:url=>new Promise(resolve=>reads.push({url,resolve})),postJ:()=>{mutations++;},window:{},TK:{revision:0,loading:false},MS:{view:null}};runInNewContext(fragment+";globalThis.unitAccount={view:()=>ACCOUNT.view,changed:accountChanged,busy:()=>ACCOUNT.busy,action:accountAction};",sandbox);const check=(yes,name)=>{console.log(`${yes?"ok":"FAIL"} ${name}`);yes?pass++:fail++;};const flush=()=>new Promise(r=>setImmediate(r));const refresh=listeners.get("crew:live");check(typeof refresh==="function","actual account module reconciles current state on stream hello/reconnect");
 if(refresh){refresh();check(reads.length===1&&reads[0].url==="/api/codex/account","stream recovery is a read-only account GET");reads.shift().resolve({state:"pending"});await flush();check(sandbox.unitAccount.view()?.state==="pending","reconnect recovers pending account state missed before subscription");refresh();sandbox.unitAccount.changed({state:"ready"});reads.shift().resolve({state:"unknown"});await flush();check(sandbox.unitAccount.view()?.state==="ready","older GET cannot overwrite newer live account state");refresh();refresh();const old=reads.shift(),current=reads.shift();current.resolve({state:"pending"});await flush();old.resolve({state:"unknown"});await flush();check(sandbox.unitAccount.view()?.state==="pending","older overlapping refresh cannot overwrite the latest response");}
 const boardSource=readFileSync(join(root,"public/board.js"),"utf8"),boardFragment=boardSource.slice(boardSource.indexOf("const boardSig ="),boardSource.indexOf("// ---------- live: the page"));let revision=0,renders=0;const boardSandbox={ghBar:()=>null,window:{crewFirstmateWelcomeSignature:()=>[revision,"detached","workspace"]},lang:"en",S:{route:{name:"board"},tasks:[],pending:[],crew:[]},BD:{list:[],overviewIds:[],cards:[],ended:[],det:new Map(),answered:[],open:new Set(),hidden:new Set()},soft:()=>{renders++},updateNav:()=>{},document:{activeElement:null,querySelector:()=>null,getElementById:()=>null}};runInNewContext(boardFragment+";globalThis.boardUnit={signature:boardSig,update:()=>soft()};",boardSandbox);boardSandbox.BD.sig=boardSandbox.boardUnit.signature();boardSandbox.boardUnit.update();check(renders===0,"actual Board suppresses immaterial live redraws");revision++;boardSandbox.boardUnit.update();check(renders===1,"actual Board renders changed Firstmate account state through soft");
 const chatSource=readFileSync(join(process.env.STARTUP_BANNER_BASELINE_ROOT||root,"public/m25.js"),"utf8"),bannerSource=chatSource.slice(chatSource.indexOf("function driverBanner("),chatSource.indexOf("function queueView(")),bannerScope={h:(tag,attrs,...kids)=>({tag,attrs,kids}),T:en=>en,icon:()=>null,handBack:()=>{},openChat:()=>{},addEventListener:()=>{},window:{},MS:{me:{kind:"desktop"}}};runInNewContext(bannerSource+";globalThis.renderDriver=driverBanner;",bannerScope);const detached={state:"detached",context:"studio",origin:null,driver:{holder:"terminal",path:"fresh",sessionId:"historical-primary",resume:"codex resume historical-primary"}};const nativeBanner=JSON.stringify(bannerScope.renderDriver(detached));check(nativeBanner.includes("Firstmate stopped")&&!nativeBanner.includes("The terminal is driving")&&!nativeBanner.includes("codex resume"),"actual native detached renderer refuses invented historical terminal ownership");const legacyBanner=JSON.stringify(bannerScope.renderDriver({...detached,context:"explicit-project"}));check(legacyBanner.includes("The terminal is driving")&&legacyBanner.includes("codex resume"),"actual explicit-project renderer retains legitimate terminal release guidance");
 check(mutations===0,"passive stream recovery never logs in or creates a primary");const busyEvents=[];sandbox.dispatchEvent=()=>busyEvents.push(sandbox.unitAccount.busy());sandbox.toast=()=>{};
 sandbox.postJ=async()=>({state:"ready"});await sandbox.unitAccount.action("verify");
 check(busyEvents.includes(true)&&busyEvents.at(-1)===false,"account action notifies embedded controls after clearing busy");
 sandbox.postJ=async()=>{throw new Error("lost response")};try{await sandbox.unitAccount.action("verify")}catch{}
 check(busyEvents.at(-1)===false&&!sandbox.unitAccount.busy(),"failed account action also clears busy and notifies controls");
 console.log(`startup-account-reads: ${pass} passed, ${fail} failed`);process.exitCode=fail?1:0;
}


async function staffingUI(chromium){
 const tmp=checkedTempDir('crew-staffing-ui-'),data=join(tmp,'data'),home=join(tmp,'home'),token='staffing-visual-session',fixtureToken='strict-source-visual',port=await freePort(),base=`http://127.0.0.1:${port}`,shots=process.env.STAFFING_SHOTS||'/tmp/crew-staffing-visual-captures';mkdirSync(data,{recursive:true});mkdirSync(home,{recursive:true});mkdirSync(shots,{recursive:true});
 const env={...process.env,HOME:home,CREW_DATA:data,CREW_RUNTIME_DIR:join(tmp,'runtime'),CREW_PORT:String(port),CREW_SESSION_TOKEN:token,CREW_GH:'0',CREW_CHAT_PROVIDER:'stub',CREW_INSTALL_RUNNER:'mock',CREW_NO_REAL_INSTALL:'1',CREW_CODEX_BIN:'/nonexistent/codex',CREW_CLAUDE_BIN:'/nonexistent/claude',CREW_HOST_CODEX_BIN:'/nonexistent/codex',CREW_HOST_CLAUDE_BIN:'/nonexistent/claude'};for(const key of ['CREW_MAIN_PROJECT','CREW_FM_STATE','GITHUB_TOKEN','GH_TOKEN','CREW_GITHUB_TOKEN','OPENAI_API_KEY','ANTHROPIC_API_KEY'])delete env[key];
 const app=spawn('bun',['src/server.ts'],{cwd:root,env,stdio:['ignore','pipe','pipe']}),fixture=spawn('bun',['tests/lib/firstmate-staffing-fixture.ts'],{cwd:root,env:{...env,STAFFING_FIXTURE_TOKEN:fixtureToken},stdio:['ignore','pipe','pipe']});let output='',fixtureOutput='',browser,closing=false,pass=0,fail=0;const captures=[],errors=[],contexts=[];app.stdout.on('data',b=>output+=b);app.stderr.on('data',b=>output+=b);fixture.stdout.on('data',b=>fixtureOutput+=b);fixture.stderr.on('data',b=>output+=b);
 const check=(value,name)=>{console.log(`${value?'ok':'FAIL'} ${name}`);value?pass++:fail++;};
 const shot=async(p,key,selector)=>{const element=p.locator(selector).first();await element.waitFor();await element.scrollIntoViewIfNeeded();await p.waitForTimeout(100);check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${key}: no horizontal overflow`);const bounds=await element.boundingBox();check(!!bounds&&bounds.x>=-1&&bounds.y>=-1&&bounds.x+bounds.width<=p.viewportSize().width+1,`${key}: material target visible`);const file=join(shots,key+'.png');await p.screenshot({path:file});captures.push(file);};
 try{
  await waitUp(base,app);for(let i=0;i<100&&!fixtureOutput.includes('"port":');i++)await new Promise(r=>setTimeout(r,30));const fixturePort=JSON.parse(fixtureOutput.trim().split('\n').find(l=>l.startsWith('{'))).port,fixtureBase=`http://127.0.0.1:${fixturePort}`;
  const main=await fetch(base+'/api/main',{headers:{'x-crew-session':token}}).then(r=>r.json());const executablePath=chromium.executablePath();if(!existsSync(executablePath))throw new Error('Owned browser unavailable; no fallback');browser=withSession(await chromium.launch({headless:true,executablePath,timeout:15000,env:{...process.env,HOME:home}}),base,token);browser.on('disconnected',()=>{if(!closing)errors.push('owned browser disconnected')});
  for(const width of [390,1440])for(const theme of ['light','dark'])for(const language of ['en','zh-TW']){
   const ctx=await browser.newContext({viewport:{width,height:900},colorScheme:theme});contexts.push(ctx);await ctx.addInitScript(({theme,language})=>{localStorage.setItem('crew.theme',theme);localStorage.setItem('crew.lang',language);localStorage.setItem('crew.chatOpen','0');},{theme,language});await ctx.route(/^https?:\/\/(?!127\.0\.0\.1(?::|\/))/,r=>r.abort());
   await ctx.route(base+'/api/main',r=>r.fulfill({json:{...main,state:'attached',context:'studio',host:'codex',sessionId:'synthetic-visual-primary',busy:false,origin:null,driver:{holder:'studio',path:'fresh',resume:null}}}));
   await ctx.route(base+'/api/doors',r=>r.fulfill({json:{defaults:{},projects:[{id:'fixture-project',name:'Synthetic visual project',path:'/fixture/project',enabled:true}]}}));
   await ctx.route(base+'/api/intake/staffing',async r=>{const response=await fetch(fixtureBase+'/staffing',{method:'POST',headers:{'content-type':'application/json','x-fixture-token':fixtureToken},body:r.request().postData()});await r.fulfill({status:response.status,contentType:'application/json',body:await response.text()});});
   const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));p.on('crash',()=>errors.push('owned page crashed'));const key=`${width}-${theme}-${language}`;await p.goto(base+'/#/firstmate?workflow=code-firstmate');await p.waitForURL(/#\/team\?workflow=code-firstmate$/);await p.locator('[data-team-staffing][open] [data-staffing]').waitFor();check(!!(await p.locator('[data-crew-tab="team"][aria-current="page"]').count()),`${key}: a link to a project's crew approval opens it, unfolded, on the Crew page`);await p.locator('[data-staffing] select').first().selectOption('fixture-project');await p.locator('[data-staffing] > button').click();await p.locator('[data-staffing] button').filter({hasText:language==='en'?'Revise choices from the start':'重新討論配置'}).waitFor();
   // Reset drafts only, never activate configuration or dispatch work.
   await p.locator('[data-staffing] button').filter({hasText:language==='en'?'Revise choices from the start':'重新討論配置'}).click();await p.waitForTimeout(80);await shot(p,key+'-vendor-frontier','.tk-staffing-question');
   await p.locator('.tk-staffing-question select').first().selectOption('claude');await p.locator('.tk-staffing-question button').first().click();await p.waitForTimeout(80);check(await p.locator('.tk-staffing-question .note').first().isVisible(),`${key}: unsupported vendor holds honestly`);await shot(p,key+'-unsupported-hold','.tk-staffing-question .note');
   await p.locator('[data-staffing] button').filter({hasText:language==='en'?'Revise choices from the start':'重新討論配置'}).click();await p.waitForTimeout(80);
   for(let n=0;n<12;n++){const select=p.locator('.tk-staffing-question select').first(),label=await select.getAttribute('aria-label');await select.selectOption(label.endsWith('provider')?'codex':label.endsWith('model')?'fixture-model':'low');await p.locator('.tk-staffing-question button').first().click();await p.waitForTimeout(70);if(n===0)await shot(p,key+'-model-frontier','.tk-staffing-question');if(n===1)await shot(p,key+'-effort-frontier','.tk-staffing-question');}
   check(await p.locator('.tk-staffing-summary').first().textContent().then(t=>t.includes('fixture-model')&&t.includes('worker')&&t.includes('reviewer')),`${key}: complete shared role configuration visible`);await shot(p,key+'-complete-plan','.tk-staffing-summary');await p.locator('[data-staffing] details').nth(1).locator('summary').click();await shot(p,key+'-worker-skill','[data-staffing] details[open] code');check(await p.locator('[data-staffing] details[open] pre').textContent().then(t=>t.includes('Studio native Worker')),`${key}: actual native worker snapshot readable`);check(await p.locator('[data-staffing] button.primary').isEnabled(),`${key}: explicit captain confirmation available`);await shot(p,key+'-confirmation','[data-staffing] button.primary');await p.locator('[data-staffing] button.primary').click();await p.locator('[data-staffing] a[href^="#/run/"]').waitFor();const proposal=(await p.locator('[data-staffing] a[href^="#/run/"]').getAttribute('href')).split('/').at(-1);let actualCard;for(let i=0;i<100&&!actualCard;i++){const cards=await fetch(fixtureBase+'/cards',{headers:{'x-fixture-token':fixtureToken}}).then(r=>r.json());actualCard=cards.find(c=>c.run===proposal);if(!actualCard)await p.waitForTimeout(20);}if(!actualCard)throw new Error('Actual source confirmation card missing');await p.evaluate(({card,language})=>{const container=document.createElement('section');container.className='card';document.querySelector('#view').append(container);window.mountCard(container,card,{lang:language});},{card:actualCard,language});await shot(p,key+'-captain-card',`[data-scard="${actualCard.id}"] .cc-h`);await shot(p,key+'-captain-card-action',`[data-scard="${actualCard.id}"] [data-option="approve"]`);check(actualCard.captainOnly&&actualCard.status==='open',`${key}: real source confirmation remains captain-only and unanswered`);
   await ctx.close();contexts.splice(contexts.indexOf(ctx),1);
  }
  const status=await fetch(fixtureBase+'/status',{headers:{'x-fixture-token':fixtureToken}}).then(r=>r.json());check(status.current===null&&status.work===0&&status.runs===8,'eight real captain configuration cards caused no active config or workflow work');check(!errors.length,'no browser crashes or page errors');
 }catch(error){fail++;console.log('FAIL staffing UI',String(error));console.log(output.slice(-1500));}
 finally{closing=true;for(const ctx of contexts)await ctx.close().catch(()=>{});if(browser)await browser.close();for(const child of [app,fixture])if(child.exitCode===null&&child.signalCode===null){const done=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await done;}writeFileSync(join(shots,'manifest.json'),JSON.stringify({pass,fail,captures,errors,mode:'Visual-only synthetic authority fixture with actual staffing tools and native skill snapshots; no real account or coffee execution claim'},null,2));rmSync(tmp,{recursive:true,force:true});}
 console.log(`staffing-ui: ${pass} passed, ${fail} failed`);process.exitCode=fail?1:0;
}
