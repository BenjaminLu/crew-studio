import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// The tutor dropdown on the page (public/review-room.js; docs/units/review-room.md, "The tutor"): the room header's tutor button
// (「導師：codex · gpt-reserve ▾」, visible on a phone too), the model button beside Generate, Generate again and Ask, and Studio's
// default on the room list open one compact dropdown that floats over the page (nothing under it moves): Automatic, per provider
// only its main models (the server's `main`, src/domain/model-shortlist.ts), "Other model…" last (every model id, searchable,
// and one entered by hand), and one quiet line when the facts are stale. One click picks and closes; ↑/↓, Enter, Esc and typed
// letters work; picking beside an action sets the room's tutor and starts nothing. The room's data are fixtures; nothing runs.
//        node tests/review-room-tutor-ui.mjs        (TUTOR_SHOTS=<dir> to keep its screenshots elsewhere)
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { freePort, waitUp, withSession } from "./boot.mjs";
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, "..");
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright").catch(() => {
  console.error("review-room-tutor-ui: Playwright not found; set PLAYWRIGHT_MODULE to its index.mjs or install it"); process.exit(2); });
process.env.CREW_SESSION_TOKEN ??= "test-session";
const tmp = mkdtempSync(join(tmpdir(), "crew-tutor-ui-")), data = join(tmp, "data"); mkdirSync(data);
const port = await freePort();
const env = { ...process.env }; for (const k of ["GITHUB_TOKEN", "GH_TOKEN", "CREW_GITHUB_TOKEN", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) delete env[k];
const app = spawn("bun", ["src/server.ts"], { cwd: root, stdio: ["ignore", "pipe", "pipe"], env: { ...env, CREW_PORT: String(port), CREW_GH: "0", CREW_READONLY: "1", CREW_DATA: data,
  CREW_CHAT_PROVIDER: "stub", CREW_RETRO_AUTO: "0", CREW_INSTALL_RUNNER: "mock", CREW_NO_REAL_INSTALL: "1", CREW_GH_NO_CLI: "1", CREW_CLAUDE_BIN: "/nonexistent/claude", CREW_CODEX_BIN: "/nonexistent/codex", HOME: join(tmp, "home"), CREW_MAIN_PROJECT: join(tmp, "proj"), CREW_FILE_ALLOW: tmp } });
let appLog = ""; app.stdout.on("data", (d) => (appLog += d)); app.stderr.on("data", (d) => (appLog += d));
const base = `http://127.0.0.1:${port}`;
await waitUp(base, app);
let pass = 0, fail = 0;
const ok = (c, name, extra = "") => { if (c) { pass++; console.log(`  ok    ${name}`); } else { fail++; console.log(`  FAIL  ${name} ${extra}`); } };
const browser = withSession(await chromium.launch(), base);
const errors = [];
const shots = process.env.TUTOR_SHOTS || join(root, "tests/out/review-room-tutor"); mkdirSync(shots, { recursive: true });
const H = "a".repeat(40), B = "b".repeat(40);

// ---------- this machine's models as the server lists them: three vendors, every effort and speed a model id of its own, every
// vendor's facts expired (stale: not a hold), Claude's candidates not verified yet; `main` is the server's short list ----------
const efforts = (b) => ["low", "medium", "high", "xhigh", "max"].flatMap((e) => [`${b}-${e}`, `${b}-${e}-fast`]);
const MAIN = new Set(["codex|gpt-reserve", "codex|gpt-6-luna", "codex|gpt-5.6-terra", "claude|claude-opus-5-5", "claude|claude-sonnet-5-5", "claude|claude-haiku-5-5", "cursor|auto", "cursor|gpt-5.3-codex", "cursor|gpt-5.5-medium", "cursor|composer-2.5"]);
const IDS = { codex: ["gpt-reserve", "gpt-6-luna", "gpt-5.6-terra", "gpt-5.6-luna", "codex-auto-review"],
  claude: ["claude-opus-5-5", "claude-fable-5-2", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-haiku-4-5-20251001", "claude-sonnet-5", "claude-opus-5", "claude-opus-4-8", "claude-opus-4-7"],
  cursor: ["auto", "gpt-5.3-codex", "gpt-5.3-codex-fast", "gpt-5.3-codex-high", "gpt-5.2", "composer-2.5", "composer-2.5-fast", ...efforts("claude-opus-5-5"), ...efforts("gpt-5.5"), ...efforts("claude-opus-4-7"), ...efforts("gpt-6.2-sol")] };
const tutors = (level) => Object.entries(IDS).flatMap(([provider, ids]) => ids.map((model) => ({ provider, model, effort: provider === "codex" ? "medium" : null, verified: provider !== "claude", listed: true, runnable: provider !== "claude",
  held: provider === "claude" ? "not verified on this machine yet" : null, stale: true, level: level ? (provider === "codex" ? (model === "gpt-6-luna" ? "same" : "model") : "vendor") : null, current: false, main: MAIN.has(`${provider}|${model}`) })));
// one more: a held model (out of quota) on the short list keeps its warning
const ROOM_TUTORS = tutors(true).map((t) => t.provider === "cursor" && t.model === "composer-2.5" ? { ...t, stale: false, runnable: false, held: "cursor is out of quota" } : t);
const TOTAL = ROOM_TUTORS.length;
// Automatic picked codex gpt-reserve although every facts expired (the server's offer: no error, no warning)
const offerOf = (pick) => ({ provider: pick?.provider ?? "codex", model: pick?.model ?? "gpt-reserve", effort: "medium", paid: true, picked: pick ? "room" : "auto", warning: null, hash: "feedc0ffee123456",
  independence: { level: pick?.provider === "claude" ? "vendor" : "model", adaptive: true, outside: false, en: "Same vendor as the author, different model.", zh: "和作者同供應商、不同模型。" } });
const roomOf = (pick) => ({ card: { id: "SC-50", run: "R-050", node: "merge-card", title: { en: "Merge: Add percent", "zh-TW": "合併：新增 percent" }, status: "open" }, subject: { kind: "merge", room: "SC-50" },
  task: { id: "R-050", title: "Add percent" }, pr: { id: 7, url: null }, head: H, base: B, open: true, running: null, offer: offerOf(pick), actions: [], board: [], turns: [], sources: [], check: { questions: [] },
  oldBoard: null, diffstat: { files: [], total: { files: 1, added: 4, removed: 0 }, from: "git" },
  tutors: ROOM_TUTORS.map((t) => ({ ...t, current: !!pick && t.provider === pick.provider && t.model === pick.model })), tutorProviders: ["codex", "claude", "cursor"],
  tutorChoice: { room: pick ?? null, studio: null, source: pick ? "room" : "auto" } });
const XEMPTY = { selected: { id: "studio-baton", v: 1 }, tutor: false, skills: [{ id: "studio-baton", name: "baton (built in)", description: "", v: 1, source: "builtin", own: false }], versions: [], runs: [], running: null, consent: null, log: [],
  settings: { limitMin: 120, defaultSkill: "studio-baton", autoRun: true }, busy: false, auto: { on: true, skill: "studio-baton", head: H, due: false, why: "done", tried: { head: H, skill: "studio-baton", at: "t", run: 1 } } };

const XVER = { ...XEMPTY, versions: [{ n: 1, run: 1, skill: { id: "studio-baton", v: 1, name: "baton (built in)" }, at: "2026-12-16T10:00:00Z", entry: "index.html", kind: "html", files: [{ path: "index.html", bytes: 40, sha256: "0".repeat(64) }], head: H }],
  runs: [{ n: 1, kind: "generate", skill: { id: "studio-baton", v: 1, name: "baton (built in)", sha256: "x" }, status: "done", by: "captain", at: "2026-12-16T10:00:00Z", ended: "2026-12-16T10:01:00Z", provider: "codex", model: "gpt-reserve", effort: "medium", version: 1, head: H }] };

async function open(width, lang, scheme = "light", explain = XEMPTY) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: scheme });
  await ctx.addInitScript(([l]) => { try { localStorage.setItem("crew.lang", l); localStorage.setItem("crew.onboarding.journey.dismissed.v1", "1"); } catch {} addEventListener("DOMContentLoaded", () => document.body.classList.add("chat-closed")); }, [lang]);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const posts = { room: [], studio: [], runs: [] }; let pick = null, studio = null;
  await ctx.route(/\/api\/review-room\/SC-50(\?open=1)?$/, (r) => r.fulfill({ json: roomOf(pick) }));
  await ctx.route(/\/api\/review-room\/SC-50\/explain$/, (r) => r.fulfill({ json: explain }));
  // anything that would start a run (a generation, a question, the automatic start): recorded, and a picked model must send none
  await ctx.route(/\/api\/review-room\/SC-50\/explain\/(generate|ask|auto|offer)/, (r) => { posts.runs.push(r.request().url()); r.fulfill({ status: 409, json: { error: "confirm", code: "confirm_required" } }); });
  await ctx.route(/\/api\/review-room\/SC-50\/explain\/cap/, (r) => r.fulfill({ status: 404, json: { error: "none here" } }));
  await ctx.route(/\/api\/review-room\/SC-50\/tutor$/, (r) => { const b = JSON.parse(r.request().postData() || "{}"); posts.room.push(b); pick = b.pick; r.fulfill({ json: roomOf(pick) }); });
  await ctx.route(/\/api\/review-room$/, (r) => r.fulfill({ json: { rooms: [], settings: { tutor: studio }, tutors: tutors(false).map((t) => ({ ...t, current: !!studio && t.provider === studio.provider && t.model === studio.model })), providers: ["codex", "claude", "cursor"] } }));
  await ctx.route(/\/api\/review-room\/settings$/, (r) => { const b = JSON.parse(r.request().postData() || "{}"); posts.studio.push(b); studio = b.tutor; r.fulfill({ json: { tutor: studio } }); });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  return { ctx, p, posts };
}
/** the keyboard is on sel and stays there for three frames in a row (a redraw in between starts the count again); throws after 3 s */
const focusOn = async (p, sel) => { await p.evaluate(() => { window.__focusRun = 0; }); await p.waitForFunction((sel) => { const here = !!document.activeElement?.matches?.(sel); window.__focusRun = here ? (window.__focusRun ?? 0) + 1 : 0; return window.__focusRun >= 3; }, sel, { timeout: 3000, polling: "raf" }); };
/** a check that the page reaches within 3 s (never one read that could land between a redraw and its return) */
const until = (p, fn, arg) => p.waitForFunction(fn, arg, { timeout: 3000 }).then(() => true, () => false);
/** the page has stopped moving: sel keeps its place for ten frames in a row (a list read, a sidebar folding); throws after 5 s */
const settled = async (p, sel) => { await p.evaluate(() => { window.__still = { n: 0, at: null }; }); await p.waitForFunction((sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(), at = r ? `${r.top}/${r.left}` : null;
  window.__still.n = at && at === window.__still.at ? window.__still.n + 1 : 0; window.__still.at = at; return window.__still.n >= 10; }, sel, { timeout: 5000, polling: "raf" }); };
const noScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
/** what a dropdown shows: its rows' keys in order (the full list aside), which is pressed and checked, its holds and independence
 *  suffixes, its quiet line, whether "Other model…" is the last row, how it sits (fixed, its rows' height and borders) */
const dd = (p, sel) => p.evaluate((sel) => { const m = document.querySelector(sel); if (!m) return null; const rows = [...m.querySelectorAll("[data-tutor-row]")];
  const picks = [...m.querySelectorAll("[data-tutor-pick]")].filter((b) => !b.closest("[data-tutor-all]")), cs = getComputedStyle(m), first = picks[1] ?? picks[0];
  return { keys: picks.map((b) => b.dataset.tutorPick), pressed: picks.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.tutorPick), checked: picks.filter((b) => b.querySelector(".rr-dd-check")?.textContent === "✓").map((b) => b.dataset.tutorPick),
    held: [...m.querySelectorAll("[data-tutor-held]")].map((e) => e.closest("[data-tutor-pick]")?.dataset.tutorPick), levels: [...m.querySelectorAll("[data-tutor-level]")].map((e) => e.textContent), pills: m.querySelectorAll(".rr-pill").length,
    stale: m.querySelector("[data-tutor-stale]")?.textContent ?? null, staleLast: !!m.querySelector("[data-tutor-facts]") && !m.querySelector("[data-tutor-facts]").nextElementSibling,
    moreLast: rows.at(-1)?.hasAttribute("data-tutor-more") ?? false, groups: [...m.querySelectorAll("[data-tutor-provider]")].map((g) => g.dataset.tutorProvider), all: !!m.querySelector("[data-tutor-all]"),
    position: cs.position, rowH: first ? Math.round(first.getBoundingClientRect().height) : 0, rowBorder: first ? getComputedStyle(first).borderTopWidth : null, rect: (() => { const r = m.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) }; })(),
    side: m.dataset.ddSide ?? null, at: m.dataset.tutorAt ?? null, visible: cs.visibility !== "hidden" }; }, sel);
const rectOf = (p, sel) => p.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), h: Math.round(r.height) }; }, sel);
const short = ["codex|gpt-reserve", "codex|gpt-6-luna", "codex|gpt-5.6-terra", "claude|claude-opus-5-5", "claude|claude-sonnet-5-5", "claude|claude-haiku-5-5", "cursor|auto", "cursor|gpt-5.3-codex", "cursor|composer-2.5", "cursor|gpt-5.5-medium"];
const pillText = (p) => p.$eval("[data-tutor-open]", (b) => b.textContent);

try {
  // ---------- the room header: a compact dropdown under the tutor button, floating over the page ----------
  { const { ctx, p, posts } = await open(1440, "en");
    await p.goto(`${base}/#/room/SC-50`); await p.waitForSelector("[data-tutor-open]", { timeout: 15000 }); await p.waitForSelector('[data-tutor-model="gen"]', { timeout: 15000 });
    const pill = await p.evaluate(() => { const b = document.querySelector("[data-tutor-open]"), r = b.getBoundingClientRect(); return { text: b.textContent, tag: b.tagName, w: r.width, src: b.dataset.tutorSource, bad: b.classList.contains("bad"),
      ind: document.querySelector("[data-tutor-independence]")?.textContent ?? null, title: b.title }; });
    ok(pill.tag === "BUTTON" && pill.text === "Tutor: codex · gpt-reserve▾" && pill.w > 120 && pill.src === "auto" && !pill.bad && pill.ind === "Same vendor as the author, different model" && /Click to change the model/.test(pill.title),
      "the header's tutor is a button reading 「Tutor: codex · gpt-reserve ▾」 (Automatic's pick, though every facts expired), its independence beside it as information", JSON.stringify(pill));
    // the room is a focus page: the sidebar folds as it opens; measure once that has settled
    await p.waitForFunction(() => document.body.classList.contains("side-collapsed")); await settled(p, "[data-x-stage]");
    const before = { stage: await rectOf(p, "[data-x-stage]"), head: await rectOf(p, ".rr-head"), pill: await rectOf(p, "[data-tutor-open]") };
    await p.click("[data-tutor-open]"); await p.waitForSelector("[data-tutor-menu]"); await focusOn(p, '[data-tutor-menu] [data-tutor-pick="default"]'); await settled(p, ".rr-dd");
    const m = await dd(p, "[data-tutor-menu]"), after = { stage: await rectOf(p, "[data-x-stage]"), head: await rectOf(p, ".rr-head") };
    ok(m.position === "fixed" && m.visible && JSON.stringify(after) === JSON.stringify({ stage: before.stage, head: before.head }) && m.rect.top >= before.pill.bottom && m.rect.top - before.pill.bottom <= 8 && Math.abs(m.rect.left - before.pill.left) <= 2,
      "the dropdown floats right under the tutor button: fixed, nothing under it moves (the header and the stage keep their place)", JSON.stringify({ m: m.rect, before, after }));
    ok(JSON.stringify(m.keys) === JSON.stringify(["default", ...short]) && JSON.stringify(m.groups) === '["codex","claude","cursor"]' && JSON.stringify(m.pressed) === '["default"]' && JSON.stringify(m.checked) === '["default"]',
      `it is short: Automatic first with a check (aria-pressed), then per provider only its main models (${m.keys.length - 1} of ${TOTAL}); the keyboard lands on the current pick`, JSON.stringify(m.keys));
    ok(m.rowH >= 28 && m.rowH <= 36 && m.rowBorder === "0px" && m.pills === 0 && m.levels.includes("same vendor") && m.levels.includes("author's own") && m.levels.includes("other vendor"),
      "rows are tight lines (about 32 px, no card border); the independence is a short muted suffix, not a pill", JSON.stringify({ h: m.rowH, b: m.rowBorder, pills: m.pills, levels: [...new Set(m.levels)] }));
    ok(/^Last verification expired \(codex, claude, cursor\)/.test(m.stale ?? "") && m.staleLast && m.moreLast && JSON.stringify(m.held) === '["cursor|composer-2.5"]',
      "「Other model…」 is the last row; the stale facts are one quiet line at the foot (never on each model); a model out of quota keeps its own note", JSON.stringify({ stale: m.stale, held: m.held, moreLast: m.moreLast }));
    for (const scheme of ["light", "dark"]) { await p.emulateMedia({ colorScheme: scheme }); await p.screenshot({ path: join(shots, `room-header-open-1440-${scheme}.png`) }); }
    await p.emulateMedia({ colorScheme: "light" });
    // ↓ ↓ moves two rows (the group label is not a row); Enter picks; the dropdown closes, the focus back on the button
    await p.keyboard.press("ArrowDown"); await focusOn(p, '[data-tutor-menu] [data-tutor-pick="codex|gpt-reserve"]'); await p.keyboard.press("ArrowDown"); await focusOn(p, '[data-tutor-menu] [data-tutor-pick="codex|gpt-6-luna"]');
    await p.keyboard.press("ArrowUp"); await focusOn(p, '[data-tutor-menu] [data-tutor-pick="codex|gpt-reserve"]'); await p.keyboard.press("ArrowDown"); await focusOn(p, '[data-tutor-menu] [data-tutor-pick="codex|gpt-6-luna"]'); await p.keyboard.press("Enter");
    const closed = await until(p, () => !document.querySelector("[data-tutor-menu]")); await focusOn(p, "[data-tutor-open]");
    ok(closed && JSON.stringify(posts.room.at(-1)) === '{"pick":{"provider":"codex","model":"gpt-6-luna"}}' && await pillText(p) === "Tutor: codex · gpt-6-luna▾" && !posts.runs.length,
      "↑/↓ move between rows and Enter picks: the room's pick is posted, the dropdown closes, the button names the new tutor; no run starts", JSON.stringify({ posts: posts.room, runs: posts.runs }));
    // typed letters jump to a model; Escape closes and gives the focus back to the button
    await p.click("[data-tutor-open]"); await p.waitForSelector("[data-tutor-menu]"); await focusOn(p, '[data-tutor-menu] [data-tutor-pick="codex|gpt-6-luna"]');
    ok(JSON.stringify((await dd(p, "[data-tutor-menu]")).checked) === '["codex|gpt-6-luna"]', "the room's pick carries the check when the dropdown opens again, and the keyboard lands on it");
    await p.keyboard.type("clau"); await focusOn(p, '[data-tutor-menu] [data-tutor-pick="claude|claude-opus-5-5"]');
    await p.waitForTimeout(900); await p.keyboard.type("claude-s"); await focusOn(p, '[data-tutor-menu] [data-tutor-pick="claude|claude-sonnet-5-5"]');
    ok(true, "typing a model's first letters jumps to it (clau → claude-opus-5-5, claude-s → claude-sonnet-5-5)");
    await p.keyboard.press("Escape"); ok(await until(p, () => !document.querySelector("[data-tutor-menu]")), "Escape closes the dropdown"); await focusOn(p, "[data-tutor-open]");
    ok(posts.room.length === 1, "typing and Escape pick nothing", JSON.stringify(posts.room));
    // "Other model…": the same dropdown turns into a search over every id and the hand-entry form
    await p.click("[data-tutor-open]"); await p.waitForSelector("[data-tutor-menu]"); await p.click('[data-tutor-more="SC-50"]'); await focusOn(p, '[data-tutor-search="SC-50"]');
    const all = await p.evaluate(() => ({ n: document.querySelectorAll("[data-tutor-all] [data-tutor-pick]").length, count: document.querySelector("[data-tutor-count]")?.textContent, hand: !!document.querySelector('[data-tutor-menu] [data-tutor-other="SC-50"]'), short: !!document.querySelector('[data-tutor-menu] [data-tutor-more]') }));
    ok(all.n === TOTAL && all.count === `${TOTAL} models` && all.hand && !all.short, "「Other model…」 turns the dropdown into a search over every model id, its field focused, the hand-entry form under it", JSON.stringify(all));
    await p.keyboard.type("opus 4-7 high");
    const hits = await p.evaluate(() => ({ shown: [...document.querySelectorAll("[data-tutor-all] [data-tutor-pick]")].filter((b) => !b.hidden).map((b) => b.dataset.tutorPick), count: document.querySelector("[data-tutor-count]")?.textContent }));
    ok(JSON.stringify(hits.shown) === JSON.stringify(["cursor|claude-opus-4-7-high", "cursor|claude-opus-4-7-high-fast", "cursor|claude-opus-4-7-xhigh", "cursor|claude-opus-4-7-xhigh-fast"]) && hits.count === `4 of ${TOTAL} models`,
      "the search matches every word anywhere in provider and id, and says how many match", JSON.stringify(hits));
    await p.keyboard.press("ArrowDown"); await focusOn(p, '[data-tutor-all] [data-tutor-pick="cursor|claude-opus-4-7-high"]');
    await p.screenshot({ path: join(shots, "room-other-1440-light.png") });
    await p.click('[data-tutor-all] [data-tutor-pick="cursor|claude-opus-4-7-high"]');
    ok(await until(p, () => !document.querySelector("[data-tutor-menu]")) && JSON.stringify(posts.room.at(-1)) === '{"pick":{"provider":"cursor","model":"claude-opus-4-7-high"}}' && await pillText(p) === "Tutor: cursor · claude-opus-4-7-high▾",
      "one click on a found model picks it and closes the dropdown", JSON.stringify(posts.room.at(-1)));
    await p.click("[data-tutor-open]"); await p.waitForSelector("[data-tutor-menu]"); const m2 = await dd(p, "[data-tutor-menu]");
    ok(m2.keys.includes("cursor|claude-opus-4-7-high") && JSON.stringify(m2.pressed) === '["cursor|claude-opus-4-7-high"]' && m2.keys.length === short.length + 2, "a pick off the short list shows in its provider's group, checked", JSON.stringify(m2.keys));
    // a click outside closes it, picking nothing
    await p.mouse.click(700, 600); ok(await until(p, () => !document.querySelector("[data-tutor-menu]")) && posts.room.length === 2, "a click outside closes the dropdown and picks nothing");
    await p.click("[data-tutor-open]"); await p.waitForSelector("[data-tutor-menu]"); await p.click('[data-tutor-menu] [data-tutor-pick="default"]');
    ok(await until(p, () => !document.querySelector("[data-tutor-menu]")) && JSON.stringify(posts.room.at(-1)) === '{"pick":null}', "Automatic is picked back with null, in one click");

    // ---------- beside Generate: the model the run will use, the same dropdown; picking starts nothing ----------
    const gen = await p.evaluate(() => { const b = document.querySelector('[data-tutor-model="gen"]'), g = document.querySelector("[data-explain-again]"); return { text: b?.textContent, sameRow: !!b && b.parentElement === g?.parentElement, next: g?.nextElementSibling === b }; });
    ok(gen.text === "codex · gpt-reserve▾" && gen.sameRow && gen.next, "the empty room's Generate has the model beside it: 「codex · gpt-reserve ▾」, the model this run will use", JSON.stringify(gen));
    const genRect = await rectOf(p, '[data-tutor-model="gen"]'), stage0 = await rectOf(p, "[data-x-stage]");
    await p.click('[data-tutor-model="gen"]'); await p.waitForSelector('[data-tutor-menu][data-tutor-at="gen"]'); await focusOn(p, '[data-tutor-menu] [data-tutor-pick="default"]'); await settled(p, ".rr-dd");
    const gm = await dd(p, "[data-tutor-menu]");
    ok(gm.position === "fixed" && gm.visible && (gm.side === "below" ? gm.rect.top >= genRect.bottom && gm.rect.top - genRect.bottom <= 8 : gm.rect.bottom <= genRect.top + 1) && JSON.stringify(await rectOf(p, "[data-x-stage]")) === JSON.stringify(stage0) && JSON.stringify(gm.keys) === JSON.stringify(["default", ...short]),
      "it opens the same dropdown anchored to that button, floating, the stage unmoved", JSON.stringify({ gm: gm.rect, side: gm.side, genRect }));
    for (const scheme of ["light", "dark"]) { await p.emulateMedia({ colorScheme: scheme }); await p.screenshot({ path: join(shots, `generate-open-1440-${scheme}.png`) }); }
    await p.emulateMedia({ colorScheme: "light" });
    await p.click('[data-tutor-menu] [data-tutor-pick="claude|claude-sonnet-5-5"]'); await until(p, () => !document.querySelector("[data-tutor-menu]")); await focusOn(p, '[data-tutor-model="gen"]');
    ok(JSON.stringify(posts.room.at(-1)) === '{"pick":{"provider":"claude","model":"claude-sonnet-5-5"}}' && !posts.runs.length && await pillText(p) === "Tutor: claude · claude-sonnet-5-5▾" && await p.$eval('[data-tutor-model="gen"]', (b) => b.textContent) === "claude · claude-sonnet-5-5▾",
      "picking beside Generate sets the room's tutor (the same POST …/tutor) and starts no run; the header and the button name the new model; the focus is back on the button", JSON.stringify({ posts: posts.room.at(-1), runs: posts.runs }));
    // ---------- beside Ask: the dropdown opens above it (it sits at the foot) ----------
    const ask = await p.evaluate(() => { const b = document.querySelector('[data-tutor-model="ask"]'), row = document.querySelector("[data-x-askrow]"); return { text: b?.textContent, inRow: !!b && row?.contains(b), send: !!row?.querySelector("[data-explain-send]") }; });
    ok(ask.text === "claude · claude-sonnet-5-5▾" && ask.inRow && ask.send, "Ask has the same model button beside it, naming the same model", JSON.stringify(ask));
    const askRect = await rectOf(p, '[data-tutor-model="ask"]'); await p.click('[data-tutor-model="ask"]'); await p.waitForSelector('[data-tutor-menu][data-tutor-at="ask"]'); await focusOn(p, '[data-tutor-menu] [aria-pressed="true"]'); await settled(p, ".rr-dd");
    const am = await dd(p, "[data-tutor-menu]");
    ok(am.side === "above" && am.rect.bottom <= askRect.top + 1 && am.rect.top >= 0 && am.visible, "at the foot of the chat it opens above the button, on screen", JSON.stringify({ am: am.rect, askRect }));
    for (const scheme of ["light", "dark"]) { await p.emulateMedia({ colorScheme: scheme }); await p.screenshot({ path: join(shots, `ask-open-1440-${scheme}.png`) }); }
    await p.emulateMedia({ colorScheme: "light" });
    await p.click('[data-tutor-menu] [data-tutor-pick="codex|gpt-5.6-terra"]'); await until(p, () => !document.querySelector("[data-tutor-menu]"));
    ok(JSON.stringify(posts.room.at(-1)) === '{"pick":{"provider":"codex","model":"gpt-5.6-terra"}}' && !posts.runs.length && await pillText(p) === "Tutor: codex · gpt-5.6-terra▾", "picking beside Ask sets the room's tutor and asks nothing", JSON.stringify(posts.runs));
    await ctx.close(); }

  // ---------- beside Generate again (a room with a page) ----------
  for (const scheme of ["light", "dark"]) {
    const { ctx, p, posts } = await open(1440, "en", scheme, XVER);
    await p.goto(`${base}/#/room/SC-50`); await p.waitForSelector('[data-tutor-model="regen"]', { timeout: 15000 });
    const rg = await p.evaluate(() => { const b = document.querySelector('[data-tutor-model="regen"]'), g = document.querySelector("[data-explain-regen]"); return { text: b?.textContent, next: g?.nextElementSibling === b }; });
    ok(rg.text === "codex · gpt-reserve▾" && rg.next, `${scheme}: Generate again has the model beside it`, JSON.stringify(rg));
    await p.click('[data-tutor-model="regen"]'); await p.waitForSelector('[data-tutor-menu][data-tutor-at="regen"]'); await focusOn(p, '[data-tutor-menu] [data-tutor-pick="default"]');
    await p.screenshot({ path: join(shots, `regenerate-open-1440-${scheme}.png`) });
    if (scheme === "light") { await p.click('[data-tutor-menu] [data-tutor-pick="claude|claude-opus-5-5"]'); await until(p, () => !document.querySelector("[data-tutor-menu]"));
      ok(JSON.stringify(posts.room.at(-1)) === '{"pick":{"provider":"claude","model":"claude-opus-5-5"}}' && !posts.runs.length && await p.$eval('[data-tutor-model="regen"]', (b) => b.textContent) === "claude · claude-opus-5-5▾" && await pillText(p) === "Tutor: claude · claude-opus-5-5▾",
        "picking beside Generate again sets the room's tutor and starts no run; the button and the header agree", JSON.stringify(posts)); }
    await ctx.close(); }

  // ---------- a phone: the header button stays, the model buttons stay beside their actions, the dropdown fits ----------
  { const { ctx, p } = await open(390, "zh-TW");
    await p.goto(`${base}/#/room/SC-50`); await p.waitForSelector("[data-tutor-open]", { timeout: 15000 }); await p.waitForSelector('[data-tutor-model="gen"]', { timeout: 15000 });
    const pill = await p.evaluate(() => { const b = document.querySelector("[data-tutor-open]"), r = b.getBoundingClientRect(); return { text: b.textContent, w: r.width, right: r.right, shown: getComputedStyle(b).display !== "none" }; });
    ok(pill.shown && pill.w > 80 && pill.right <= 390 && /^導師：codex · gpt-reserve/.test(pill.text) && pill.text.endsWith("▾"), "390 px: the tutor button stays in the header (other pills fold away), 「導師：codex · gpt-reserve ▾」", JSON.stringify(pill));
    const g = await p.evaluate(() => { const b = document.querySelector('[data-tutor-model="gen"]').getBoundingClientRect(), a = document.querySelector("[data-explain-again]").getBoundingClientRect(); return { b: { l: b.left, r: b.right, t: b.top, h: b.height }, a: { l: a.left, r: a.right, t: a.top, b: a.bottom } }; });
    ok(g.b.r <= 390 && g.b.l >= 0 && g.b.h >= 44 && (Math.abs(g.b.t - g.a.t) < 30 || g.b.t >= g.a.b - 1), "390 px: the model button stays beside Generate (or wraps under it), a 44 px target", JSON.stringify(g));
    await p.click("[data-tutor-open]"); await p.waitForSelector("[data-tutor-menu]"); await focusOn(p, '[data-tutor-menu] [data-tutor-pick="default"]');
    const fit = await p.evaluate(() => { const m = document.querySelector("[data-tutor-menu]").getBoundingClientRect(), o = [...document.querySelectorAll("[data-tutor-menu] [data-tutor-pick]")].map((b) => b.getBoundingClientRect());
      return { left: m.left, right: m.right, minH: Math.min(...o.map((r) => r.height)), text: document.querySelector("[data-tutor-stale]")?.textContent, more: document.querySelector("[data-tutor-more]")?.textContent }; });
    ok(fit.left >= 0 && fit.right <= 390 && fit.minH >= 44 && /^上次驗證已過期（codex、claude、cursor）/.test(fit.text ?? "") && /^其他模型…/.test(fit.more ?? "") && await noScroll(p),
      "390 px: the dropdown fits the screen, each row a 44 px target; in 繁體中文 the stale line reads 上次驗證已過期 and the last row 其他模型…", JSON.stringify(fit));
    await p.screenshot({ path: join(shots, "room-header-open-390-light.png") });
    await p.keyboard.press("Escape"); await until(p, () => !document.querySelector("[data-tutor-menu]"));
    await p.click('[data-tutor-model="gen"]'); await p.waitForSelector('[data-tutor-menu][data-tutor-at="gen"]'); await focusOn(p, '[data-tutor-menu] [data-tutor-pick="default"]');
    ok(await noScroll(p), "390 px: the dropdown beside Generate never scrolls the page sideways"); await p.screenshot({ path: join(shots, "generate-open-390-light.png") });
    await p.keyboard.press("Escape"); await until(p, () => !document.querySelector("[data-tutor-menu]"));
    await p.click('[data-tutor-model="ask"]'); await p.waitForSelector('[data-tutor-menu][data-tutor-at="ask"]'); await focusOn(p, '[data-tutor-menu] [data-tutor-pick="default"]');
    ok(await noScroll(p), "390 px: the dropdown beside Ask fits too"); await p.screenshot({ path: join(shots, "ask-open-390-light.png") });
    await p.keyboard.press("Escape"); await until(p, () => !document.querySelector("[data-tutor-menu]"));
    await p.click("[data-tutor-open]"); await p.waitForSelector("[data-tutor-menu]"); await p.click('[data-tutor-more="SC-50"]'); await focusOn(p, '[data-tutor-search="SC-50"]'); await p.keyboard.type("sonnet");
    ok(await noScroll(p), "390 px: 其他模型… with its search open never scrolls sideways"); await p.screenshot({ path: join(shots, "room-other-390-light.png") });
    await ctx.close(); }
  { const { ctx, p } = await open(390, "zh-TW", "light", XVER);
    await p.goto(`${base}/#/room/SC-50`); await p.waitForSelector('[data-tutor-model="regen"]', { timeout: 15000 }); await p.click('[data-tutor-model="regen"]'); await p.waitForSelector('[data-tutor-menu][data-tutor-at="regen"]'); await focusOn(p, '[data-tutor-menu] [data-tutor-pick="default"]');
    ok(await noScroll(p), "390 px: the dropdown beside Generate again fits"); await p.screenshot({ path: join(shots, "regenerate-open-390-light.png") }); await ctx.close(); }

  // ---------- Studio's default on the room list: the same dropdown, under its button, over the page ----------
  for (const scheme of ["light", "dark"]) {
    const { ctx, p, posts } = await open(1440, "en", scheme);
    await p.goto(`${base}/#/room`); await p.waitForSelector("[data-tutor-default-open]", { timeout: 15000 }); await p.waitForSelector("[data-doc-box]", { timeout: 15000 });
    const btn = await p.evaluate(() => ({ text: document.querySelector("[data-tutor-default-open]").textContent, select: !!document.querySelector("select[data-tutor-default]") }));
    ok(btn.text === "Automatic▾" && !btn.select, `${scheme}: Studio's default is a button naming it (Automatic ▾), no long native select`, JSON.stringify(btn));
    await settled(p, "[data-doc-box]"); const doc0 = await rectOf(p, "[data-doc-box]"), b0 = await rectOf(p, "[data-tutor-default-open]");
    await p.click("[data-tutor-default-open]"); await p.waitForSelector('[data-tutor-picker="default"]'); await focusOn(p, '[data-tutor-picker="default"] [data-tutor-pick="auto"]'); await settled(p, ".rr-dd");
    const m = await dd(p, '[data-tutor-picker="default"]');
    ok(m.position === "fixed" && m.visible && JSON.stringify(await rectOf(p, "[data-doc-box]")) === JSON.stringify(doc0) && Math.abs(m.rect.left - b0.left) <= 2
      && (m.side === "below" ? m.rect.top >= b0.bottom && m.rect.top - b0.bottom <= 8 : m.rect.bottom <= b0.top && b0.top - m.rect.bottom <= 8 && m.rect.top >= 0),
      `${scheme}: it opens the same dropdown at its button (below, or above when there is more room there), floating: the page under it does not move`, JSON.stringify({ m: m.rect, side: m.side, b0, doc0 }));
    ok(JSON.stringify(m.keys) === JSON.stringify(["auto", ...short]) && JSON.stringify(m.pressed) === '["auto"]' && /^Last verification expired/.test(m.stale ?? "") && !m.held.length && m.moreLast,
      `${scheme}: Automatic first and checked, each provider's main models, 「Other model…」 last, the stale facts one quiet line`, JSON.stringify(m.keys));
    await p.screenshot({ path: join(shots, `default-open-1440-${scheme}.png`) });
    if (scheme === "light") {
      await p.click('[data-tutor-picker="default"] [data-tutor-pick="claude|claude-opus-5-5"]');
      ok(await until(p, () => !document.querySelector('[data-tutor-picker="default"]')) && JSON.stringify(posts.studio.at(-1)) === '{"tutor":{"provider":"claude","model":"claude-opus-5-5"}}' && await p.$eval("[data-tutor-default-open]", (b) => b.textContent) === "claude · claude-opus-5-5▾",
        "one click picks Studio's default (posted to the settings) and closes the dropdown; the button names it", JSON.stringify(posts.studio));
      await p.click("[data-tutor-default-open]"); await p.waitForSelector('[data-tutor-picker="default"]'); await focusOn(p, '[data-tutor-picker="default"] [data-tutor-pick="claude|claude-opus-5-5"]');
      await p.keyboard.press("ArrowUp"); await focusOn(p, '[data-tutor-picker="default"] [data-tutor-pick="codex|gpt-5.6-terra"]');
      ok(true, "the default's dropdown lands on its pick, and ↑ moves to the row before it");
      await p.click('[data-tutor-more="default"]'); await focusOn(p, '[data-tutor-search="default"]'); await p.keyboard.type("gpt-6.2 max fast");
      const shown = await p.$$eval('[data-tutor-all="default"] [data-tutor-pick]', (bs) => bs.filter((b) => !b.hidden).map((b) => b.dataset.tutorPick));
      ok(JSON.stringify(shown) === '["cursor|gpt-6.2-sol-max-fast"]', "Studio's default: 「Other model…」 searches every id", JSON.stringify(shown));
      await p.screenshot({ path: join(shots, "default-other-1440-light.png") });
      await p.click('[data-tutor-all="default"] [data-tutor-pick="cursor|gpt-6.2-sol-max-fast"]');
      ok(await until(p, () => !document.querySelector('[data-tutor-picker="default"]')) && JSON.stringify(posts.studio.at(-1)) === '{"tutor":{"provider":"cursor","model":"gpt-6.2-sol-max-fast"}}', "a model found there is posted as Studio's default", JSON.stringify(posts.studio.at(-1)));
      await p.click("[data-tutor-default-open]"); await p.waitForSelector('[data-tutor-picker="default"]'); await p.click('[data-tutor-picker="default"] [data-tutor-pick="auto"]');
      ok(await until(p, () => !document.querySelector('[data-tutor-picker="default"]')) && JSON.stringify(posts.studio.at(-1)) === '{"tutor":null}' && await p.$eval("[data-tutor-default-open]", (b) => b.textContent) === "Automatic▾", "Automatic goes back as null");
      await p.click("[data-tutor-default-open]"); await p.waitForSelector('[data-tutor-picker="default"]'); await focusOn(p, '[data-tutor-picker="default"] [data-tutor-pick="auto"]'); await p.keyboard.press("Escape");
      ok(await until(p, () => !document.querySelector('[data-tutor-picker="default"]')), "Escape closes Studio's default dropdown"); await focusOn(p, "[data-tutor-default-open]");
    }
    await ctx.close(); }
  { const { ctx, p } = await open(390, "zh-TW");
    await p.goto(`${base}/#/room`); await p.waitForSelector("[data-tutor-default-open]", { timeout: 15000 }); await p.locator("[data-tutor-default-open]").scrollIntoViewIfNeeded();
    await p.click("[data-tutor-default-open]"); await p.waitForSelector('[data-tutor-picker="default"]'); await focusOn(p, '[data-tutor-picker="default"] [data-tutor-pick="auto"]');
    const t = await p.evaluate(() => { const m = document.querySelector('[data-tutor-picker="default"]').getBoundingClientRect(); return { btn: document.querySelector("[data-tutor-default-open]").textContent, l: m.left, r: m.right, minH: Math.min(...[...document.querySelectorAll('[data-tutor-picker="default"] [data-tutor-pick]')].map((b) => b.getBoundingClientRect().height)) }; });
    ok(t.btn === "自動▾" && t.l >= 0 && t.r <= 390 && t.minH >= 44 && await noScroll(p), "390 px, 繁體中文: Studio's default reads 自動 ▾ and its dropdown fits, 44 px targets", JSON.stringify(t));
    await p.screenshot({ path: join(shots, "default-open-390-light.png") });
    await ctx.close(); }
  ok(!errors.length, "no page errors", errors.join(" | "));
} finally { await browser.close(); app.kill(); }
console.log(`\nreview-room-tutor-ui: ${pass} passed, ${fail} failed`);
if (fail) { console.log(appLog.slice(-1500)); process.exit(1); }
