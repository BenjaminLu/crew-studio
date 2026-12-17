import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// The web terminal's renderer and what it draws (public/terminals.js, docs/units/web-terminal.md "What it draws"), in a real
// browser against a stub server with temporary data and plain shells only (no agent CLI, no model):
//   on a GPU each terminal on screen is drawn by xterm's WebGL addon, at most 8 at once; a pane that leaves the screen (another
//   tab) or closes gives its context back and one waiting takes it; a lost context falls back to the DOM renderer for good;
//   WebGL drawn in software (SwiftShader, as in this headless Chromium) keeps the DOM renderer. The addon is a stub here (a
//   headless browser has no GPU to measure), and the browser's WebGL probe answers "a GPU";
//   dim text (SGR 2) reaches the buffer as its AA dim colour with no dim flag, so the GPU renderer (which draws dim at half
//   opacity) draws it at 4.5:1 too; SGR 22 and 0 give back the program's own colour; inverse dim keeps xterm's dim;
//   the font stack names PingFang, Hiragino and Noto Sans CJK before the generic monospace (CJK drawn in a CJK font).
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { freePort, waitUp, withSession } from "./boot.mjs";
import { seedMission } from "./lib/terminal-mission.mjs";

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, ".."), tmp = mkdtempSync(join(tmpdir(), "crew-terminal-gpu-ui-"));
const home = join(tmp, "home"), proj = join(tmp, "proj"), state = join(tmp, "state"), data = join(tmp, "data");
for (const d of [home, proj, state, data, join(home, ".codex")]) mkdirSync(d, { recursive: true });
let pass = 0, fail = 0, browser, app; const errors = [];
const ok = (v, n, extra = "") => { if (v) { pass++; console.log("ok " + n); } else { fail++; console.log(("FAIL " + n + " " + extra).trimEnd()); } };
const until = async (f, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 80)); } return null; };

writeFileSync(join(data, "projects.json"), JSON.stringify([{ id: "demo", name: "Demo", path: proj, base: "main", sensitive: [], proposed: null, proposedAt: null, approvedAt: null, enabled: true }]));
seedMission(data, { folders: [proj] });
writeFileSync(join(home, ".bashrc"), "PS1='$ '\n");
const BUN = process.versions.bun ? process.execPath : execFileSync("which", ["bun"], { encoding: "utf8" }).trim();
const TOKEN = "terminal-gpu-ui-session";
const env = { ...process.env }; for (const k of ["GITHUB_TOKEN", "GH_TOKEN", "CREW_GITHUB_TOKEN", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR"]) delete env[k];
// the stub addon: counts the contexts it holds, and can lose one
const STUB_GL = `window.__gl={made:0,live:0,disposed:0,all:[]};window.WebglAddon={WebglAddon:class{constructor(){__gl.made++;__gl.all.push(this)}activate(t){this.t=t;__gl.live++}onContextLoss(f){this.lose=f;return{dispose(){}}}dispose(){if(this.gone)return;this.gone=true;__gl.live--;__gl.disposed++}}};`;
// the browser's WebGL probe answers as a GPU would (a canvas the page makes for anything else is the browser's own)
const GPU_PROBE = () => { const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, o) { if (kind === "webgl2" && o?.failIfMajorPerformanceCaveat) return { RENDERER: 0x1f01, getExtension: () => null, getParameter: () => "Test GPU" }; return real.apply(this, arguments); }; };
try {
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  app = spawn(BUN, ["src/server.ts"], { cwd: root, stdio: ["ignore", "pipe", "pipe"], env: { ...env, HOME: home, CODEX_HOME: join(home, ".codex"), PATH: `${dirname(BUN)}:/usr/bin:/bin:/usr/sbin:/sbin`, SHELL: "/bin/bash",
    CREW_SESSION_TOKEN: TOKEN, CREW_PORT: String(port), CREW_DATA: data, CREW_FM_STATE: state, CREW_MAIN_PROJECT: proj, CREW_GH: "0", CREW_GH_NO_CLI: "1", CREW_CHAT_PROVIDER: "stub",
    CREW_INSTALL_RUNNER: "mock", CREW_NO_REAL_INSTALL: "1", CREW_SANDBOX: "0", CREW_TERMINAL_IDLE_MS: "400", CREW_TERMINAL_MAX: "12",
    CREW_HOST_CODEX_BIN: join(here, "stub-host-codex.mjs"), CREW_HOST_CLAUDE_BIN: join(here, "stub-host-claude.mjs"), CREW_HOST_CLAUDE_PROJECTS: join(home, ".claude/projects") } });
  app.stdout.resume(); await waitUp(base, app);
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
  browser = withSession(await chromium.launch({ headless: true }), base, TOKEN);
  const init = () => { try { localStorage.setItem("crew.lang", "en"); localStorage.setItem("crew.onboarding.journey.dismissed.v1", "1"); } catch {} };
  const mk = (p, command) => p.evaluate(async ({ command, proj }) => { const r = await fetch("/api/terminals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mission: "M-01", cwd: proj, command, cols: 100, rows: 30 }) }); return (await r.json()).terminal.id; }, { command, proj });

  // ---------- software WebGL, the real xterm: the DOM renderer, dim colours in the buffer, the font stack ----------
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } }); await ctx.addInitScript(init);
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(String(e)));
  await p.goto(base + "/#/terminals"); await p.waitForFunction(() => window.crewTerminals?.list !== null);
  const id = await mk(p, "printf 'A\\033[2mDIMA\\033[22mPLAIN \\033[2;34mDIMB\\033[0m \\033[2;7mINV\\033[0m \\033[1;2;31mBD\\033[0m END\\n'; cat");
  await p.goto(`${base}/#/terminals/${encodeURIComponent(id)}`);
  await p.locator(`.wt-pane[data-term-pane="${id}"] .xterm-screen`).waitFor({ timeout: 10000 });
  ok(await until(() => p.evaluate((id) => window.crewTerminals.panes.get(id)?.term?.buffer.active.getLine(0)?.translateToString(true).includes("END"), id)), "the program's line reaches the terminal");
  ok(await p.evaluate((id) => window.crewTerminals.rendererOf?.(window.crewTerminals.panes.get(id)) === "dom", id), "WebGL drawn in software (SwiftShader here) keeps the DOM renderer");
  ok(await p.locator(`.wt-pane[data-term-pane="${id}"] .xterm-rows`).count() === 1, "and the DOM renderer draws the rows");
  const cells = await p.evaluate((id) => {
    const term = window.crewTerminals.panes.get(id).term, line = term.buffer.active.getLine(0), s = line.translateToString(true), at = (w) => line.getCell(s.indexOf(w));
    const look = (c) => ({ dim: !!c.isDim(), rgb: !!c.isFgRGB(), dflt: !!c.isFgDefault(), pal: !!c.isFgPalette(), fg: c.isFgRGB() ? "#" + c.getFgColor().toString(16).padStart(6, "0") : c.getFgColor(), inv: !!c.isInverse() });
    const TT = window.crewTermTheme, css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    const { theme, dim } = TT.themeFor(css("--term-surface"), css("--text"), css("--accent"));
    return { a: look(at("A")), dimA: look(at("DIMA")), plain: look(at("PLAIN")), dimB: look(at("DIMB")), inv: look(at("INV")), bd: look(at("BD")), end: look(at("END")),
      want: { dflt: dim.foreground, blue: dim.ansi[4], brightRed: dim.ansi[9] }, bg: theme.background,
      ratios: [dim.foreground, dim.ansi[4], dim.ansi[9]].map((c) => TT.contrast(c, theme.background)) };
  }, id);
  ok(!cells.dimA.dim && cells.dimA.rgb && cells.dimA.fg === cells.want.dflt, "dim default text (SGR 2) is in the buffer as its AA dim colour, the dim flag off", JSON.stringify(cells.dimA));
  ok(!cells.dimB.dim && cells.dimB.rgb && cells.dimB.fg === cells.want.blue, "dim blue (SGR 2;34) is dim blue's AA form", JSON.stringify(cells.dimB));
  ok(!cells.bd.dim && cells.bd.rgb && cells.bd.fg === cells.want.brightRed, "bold dim red is drawn bright, then dimmed (xterm draws bold ANSI colours bright)", JSON.stringify(cells.bd));
  ok(cells.ratios.every((r) => r >= 4.5), "those colours read at 4.5:1 on the terminal's background", JSON.stringify(cells.ratios));
  ok(cells.plain.dflt && !cells.plain.dim && cells.end.dflt && cells.a.dflt, "SGR 22 and 0 give back the program's own colour", JSON.stringify([cells.plain, cells.end]));
  ok(cells.inv.dim && cells.inv.inv, "an inverse dim cell keeps xterm's own dim", JSON.stringify(cells.inv));
  const font = await p.evaluate((id) => window.crewTerminals.panes.get(id).term.options.fontFamily, id);
  ok(/'PingFang TC'.*'PingFang SC'.*'Hiragino Sans'.*'Noto Sans Mono CJK TC'.*monospace$/.test(font) && /^ui-monospace,/.test(font), "the font stack draws Chinese and Japanese in a CJK font (PingFang, Hiragino, Noto Sans CJK), after the Latin and Nerd Fonts", font);
  await ctx.close();

  // ---------- a GPU (the probe says so), the addon a stub: one context per terminal on screen, at most 8 ----------
  const gctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } }); await gctx.addInitScript(init); await gctx.addInitScript(GPU_PROBE);
  await gctx.route("**/vendor/xterm-addon-webgl-0.19.0.min.js", (r) => r.fulfill({ contentType: "text/javascript", body: STUB_GL }));
  const g = await gctx.newPage(); g.on("pageerror", (e) => errors.push(String(e)));
  await g.goto(base + "/#/terminals"); await g.waitForFunction(() => window.crewTerminals?.list !== null);
  const ids = []; for (let i = 0; i < 10; i++) ids.push(await mk(g, "cat"));
  const gl = () => g.evaluate(() => ({ ...window.__gl, all: undefined, slots: window.crewTerminals.gl.size }));
  const R = (tid) => g.evaluate((tid) => window.crewTerminals.rendererOf(window.crewTerminals.panes.get(tid)), tid);
  // one tab of ten panes (a binary tree of splits), one tab of one more
  await g.evaluate((ids) => { const TM = window.crewTerminals; let uid = 500; const leaf = (t) => ({ t: "pane", id: `p${++uid}`, term: t });
    const tree = (xs, dir) => (xs.length === 1 ? leaf(xs[0]) : { t: "split", id: `s${++uid}`, dir, a: tree(xs.slice(0, xs.length >> 1), dir === "row" ? "col" : "row"), b: tree(xs.slice(xs.length >> 1), dir === "row" ? "col" : "row"), ratio: 0.5 });
    const one = tree(ids.slice(0, 9), "row"), two = leaf(ids[9]);
    TM.lay.tabs.splice(0, Infinity, { id: "t1", name: null, root: one, focus: one.a?.id ?? one.id, zoom: null }, { id: "t2", name: null, root: two, focus: two.id, zoom: null });
    TM.lay.cur = 0; TM.lay.uid = uid + 1; TM.run("tabN", 1); }, ids);
  ok(await until(async () => (await g.evaluate((ids) => ids.slice(0, 9).every((t) => window.crewTerminals.panes.get(t)?.term), ids))), "nine terminals drawn in the first tab");
  let s = await until(async () => { const v = await gl(); return v.live === 8 && v; });
  ok(s && s.live === 8 && s.slots === 8, "on a GPU, eight of the nine terminals on screen get a WebGL context, no more", JSON.stringify(await gl()));
  const onGpu = await g.evaluate((ids) => ids.slice(0, 9).filter((t) => window.crewTerminals.rendererOf(window.crewTerminals.panes.get(t)) === "webgl"), ids);
  const waiting = ids.slice(0, 9).find((t) => !onGpu.includes(t));
  ok(onGpu.length === 8 && waiting && (await R(waiting)) === "dom", "the ninth is drawn by the DOM renderer meanwhile");
  // a pane closed: its context goes, and the one waiting takes the slot
  await g.evaluate((tid) => { const TM = window.crewTerminals, tab = TM.lay.tabs[0], find = (n) => (n.t === "pane" ? (n.term === tid ? n : null) : find(n.a) || find(n.b)); window.__closed = TM.panes.get(tid).term; tab.focus = find(tab.root).id; TM.run("closePane"); }, onGpu[0]);
  s = await until(async () => { const v = await gl(); return v.live === 8 && (await R(waiting)) === "webgl" && v; });
  ok(s && (await g.evaluate(() => window.__gl.all.filter((a) => a.t === window.__closed).every((a) => a.gone))), "a pane closed gives its context back (disposed), and the terminal that waited takes it: still eight", JSON.stringify(await gl()));
  // the other tab: the first tab's panes leave the page, their contexts go; the one on screen gets one
  await g.evaluate(() => window.crewTerminals.run("tabN", 2));
  s = await until(async () => { const v = await gl(); return v.live === 1 && (await R(ids[9])) === "webgl" && v; });
  ok(!!s, "on another tab only its terminal holds a context: the panes off screen gave theirs back", JSON.stringify(await gl()));
  await g.evaluate(() => window.crewTerminals.run("tabN", 1));
  s = await until(async () => { const v = await gl(); return v.live === 8 && v; });
  ok(!!s, "back on the first tab its terminals take contexts again (eight)", JSON.stringify(await gl()));
  // a lost context: that terminal goes back to the DOM renderer and stays there; it keeps working
  const lost = await g.evaluate(() => { const a = window.__gl.all.find((x) => !x.gone && x.lose); a.lose(); return [...window.crewTerminals.panes].find(([, p]) => p.term === a.t)?.[0]; });
  ok(lost && (await until(async () => (await R(lost)) === "dom")), "a lost WebGL context: that terminal is drawn by the DOM renderer");
  await g.setViewportSize({ width: 1500, height: 950 }); await g.waitForTimeout(400);
  ok((await R(lost)) === "dom", "and stays there when its pane is resized (a lost context is not asked for again)");
  await g.evaluate((tid) => { window.crewTerminals.panes.get(tid).term.write("after-loss-ok\r\n"); }, lost);
  ok(await until(() => g.evaluate((tid) => { const b = window.crewTerminals.panes.get(tid).term.buffer.active; for (let y = 0; y < b.length; y++) if (b.getLine(y)?.translateToString(true).includes("after-loss-ok")) return true; return false; }, lost)), "the terminal keeps drawing what it is given");
  // the Mission page's dock: its panes are the same terminals, on the GPU while on screen
  await g.goto(`${base}/#/mission/M-01`);
  ok(await until(async () => { const v = await gl(); return v.live >= 1 && v.live <= 8; }), "the Mission page's dock draws its terminals on the GPU too, within the same eight", JSON.stringify(await gl()));
  ok(!errors.length, "no page errors", errors.join(" | "));
  for (const t of ids) await g.evaluate((t) => fetch(`/api/terminals/${t}/kill`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }), t).catch(() => {});
} finally {
  try { await browser?.close(); } catch {}
  try { app?.kill("SIGTERM"); } catch {}
  await new Promise((r) => setTimeout(r, 300)); rmSync(tmp, { recursive: true, force: true });
}
console.log(`terminal-gpu-ui: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
