import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// The tutor picker on the page (public/review-room.js; docs/units/review-room.md, "The tutor"): the room header's tutor button
// (「導師：codex · reviewer-model ▾」, visible on a phone too) and Studio's default on the room list open the same short picker:
// Automatic, per provider only its main models (the server's `main`, src/domain/model-shortlist.ts), one quiet line when the
// facts are stale (never "may not run" on each model), and "Other model…" last: every model id, searchable, and one entered by
// hand. Picking from either place posts the pick; the current one is aria-pressed. The room's data are fixtures; nothing runs.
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
const MAIN = new Set(["codex|gpt-reserve", "codex|gpt-6-luna", "codex|gpt-5.6-terra", "codex|codex-auto-review", "claude|claude-opus-5-5", "claude|claude-sonnet-5-5", "claude|claude-haiku-5-5", "cursor|auto", "cursor|gpt-5.3-codex", "cursor|gpt-5.5-medium", "cursor|composer-2.5"]);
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

async function open(width, lang, scheme = "light") {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: scheme });
  await ctx.addInitScript(([l]) => { try { localStorage.setItem("crew.lang", l); localStorage.setItem("crew.onboarding.journey.dismissed.v1", "1"); } catch {} addEventListener("DOMContentLoaded", () => document.body.classList.add("chat-closed")); }, [lang]);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const posts = { room: [], studio: [] }; let pick = null, studio = null;
  await ctx.route(/\/api\/review-room\/SC-50(\?open=1)?$/, (r) => r.fulfill({ json: roomOf(pick) }));
  await ctx.route(/\/api\/review-room\/SC-50\/explain$/, (r) => r.fulfill({ json: XEMPTY }));
  await ctx.route(/\/api\/review-room\/SC-50\/tutor$/, (r) => { const b = JSON.parse(r.request().postData() || "{}"); posts.room.push(b); pick = b.pick; r.fulfill({ json: roomOf(pick) }); });
  await ctx.route(/\/api\/review-room$/, (r) => r.fulfill({ json: { rooms: [], settings: { tutor: studio }, tutors: tutors(false).map((t) => ({ ...t, current: !!studio && t.provider === studio.provider && t.model === studio.model })), providers: ["codex", "claude", "cursor"] } }));
  await ctx.route(/\/api\/review-room\/settings$/, (r) => { const b = JSON.parse(r.request().postData() || "{}"); posts.studio.push(b); studio = b.tutor; r.fulfill({ json: { tutor: studio } }); });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  return { ctx, p, posts };
}
/** the keyboard's place is set on a next frame and given back a frame after a redraw: wait until it has been there for three
 *  frames in a row (a redraw in between starts the count again); it throws when that never happens within 3 s */
const focusOn = async (p, sel) => { await p.evaluate(() => { window.__focusRun = 0; }); await p.waitForFunction((sel) => { const here = !!document.activeElement?.matches?.(sel); window.__focusRun = here ? (window.__focusRun ?? 0) + 1 : 0; return window.__focusRun >= 3; }, sel, { timeout: 3000, polling: "raf" }); };
const noScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
/** what a picker shows: its options' keys in order, which is pressed, its holds, its quiet line, the "Other model…" button */
const picker = (p, sel) => p.evaluate((sel) => { const m = document.querySelector(sel); if (!m) return null; const opts = [...m.querySelectorAll("[data-tutor-pick]")].filter((b) => !b.closest("[data-tutor-all]"));
  const more = m.querySelector("[data-tutor-more]");
  return { keys: opts.map((b) => b.dataset.tutorPick), pressed: opts.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.tutorPick), held: [...m.querySelectorAll("[data-tutor-held]")].map((e) => e.closest("[data-tutor-pick]")?.dataset.tutorPick),
    stale: m.querySelector("[data-tutor-stale]")?.textContent ?? null, text: m.textContent, more: more?.textContent ?? null, moreLast: !!more && !more.nextElementSibling, groups: [...m.querySelectorAll("[data-tutor-provider]")].map((g) => g.dataset.tutorProvider),
    all: !!m.querySelector("[data-tutor-all]") }; }, sel);
const short = ["codex|gpt-reserve", "codex|gpt-6-luna", "codex|gpt-5.6-terra", "codex|codex-auto-review", "claude|claude-opus-5-5", "claude|claude-sonnet-5-5", "claude|claude-haiku-5-5", "cursor|auto", "cursor|gpt-5.3-codex", "cursor|composer-2.5", "cursor|gpt-5.5-medium"];

try {
  // ---------- the room header: the tutor button says who it is and that it changes; Automatic picked even with stale facts ----------
  { const { ctx, p, posts } = await open(1440, "en");
    await p.goto(`${base}/#/room/SC-50`); await p.waitForSelector("[data-tutor-open]", { timeout: 15000 });
    const pill = await p.evaluate(() => { const b = document.querySelector("[data-tutor-open]"), r = b.getBoundingClientRect(); return { text: b.textContent, tag: b.tagName, w: r.width, src: b.dataset.tutorSource, bad: b.classList.contains("bad"),
      ind: document.querySelector("[data-tutor-independence]")?.textContent ?? null, title: b.title }; });
    ok(pill.tag === "BUTTON" && pill.text === "Tutor: codex · gpt-reserve▾" && pill.w > 120 && pill.src === "auto" && !pill.bad && pill.ind === "Same vendor as the author, different model" && /Click to change the model/.test(pill.title),
      "the header's tutor is a button reading 「Tutor: codex · gpt-reserve ▾」 (Automatic's pick, though every facts expired), its independence beside it as information", JSON.stringify(pill));
    await p.click("[data-tutor-open]"); await p.waitForSelector("[data-tutor-menu]");  await focusOn(p, "[data-tutor-pick]");
    const focus = await p.evaluate(() => document.activeElement?.dataset?.tutorPick ?? null);
    const m = await picker(p, "[data-tutor-menu]");
    ok(focus === "default" && JSON.stringify(m.keys) === JSON.stringify(["default", ...short]) && JSON.stringify(m.groups) === '["codex","claude","cursor"]' && JSON.stringify(m.pressed) === '["default"]',
      `the room's picker is short: Automatic, then per provider only its main models (${m?.keys.length - 1} of ${TOTAL}); the keyboard lands on Automatic, which is pressed`, JSON.stringify({ focus, m }));
    ok(/^Last verification expired \(codex, claude, cursor\)/.test(m.stale ?? "") && !/may not run: \w+'s facts expired|facts expired\)/.test(m.text) && JSON.stringify(m.held) === '["cursor|composer-2.5"]' && !/not verified on this machine yet/.test(m.text.replace(m.stale, "")),
      "stale facts are one quiet line, never a warning on each model; a model out of quota keeps its own warning", JSON.stringify({ stale: m.stale, held: m.held }));
    ok(/^Other model…/.test(m.more ?? "") && m.moreLast && !m.all, "「Other model…」 is last and closed", JSON.stringify(m.more));
    for (const scheme of ["light", "dark"]) { await p.emulateMedia({ colorScheme: scheme }); await p.screenshot({ path: join(shots, `room-menu-1440-${scheme}.png`) }); }
    await p.emulateMedia({ colorScheme: "light" });
    // pick from the short list with the keyboard: Tab to the next model, Enter
    await p.keyboard.press("Tab"); await p.keyboard.press("Tab"); const at = await p.evaluate(() => document.activeElement?.dataset?.tutorPick); await p.keyboard.press("Enter");
    await p.waitForFunction(() => !document.querySelector("[data-tutor-menu]")); await focusOn(p, "[data-tutor-open]");
    const after = await p.evaluate(() => ({ pill: document.querySelector("[data-tutor-open]")?.textContent, focus: document.activeElement?.hasAttribute("data-tutor-open") }));
    ok(at === "codex|gpt-6-luna" && JSON.stringify(posts.room.at(-1)) === '{"pick":{"provider":"codex","model":"gpt-6-luna"}}' && after.pill === "Tutor: codex · gpt-6-luna▾" && after.focus,
      "a short-list model is picked from the keyboard: the room's pick is posted, the picker closes and the button names the new tutor", JSON.stringify({ at, posts: posts.room, after }));
    await p.click("[data-tutor-open]"); await p.waitForSelector("[data-tutor-menu]");
    const pressed = (await picker(p, "[data-tutor-menu]")).pressed;
    ok(JSON.stringify(pressed) === '["codex|gpt-6-luna"]', "the room's pick is the one pressed (aria-pressed) when the picker opens again", JSON.stringify(pressed));
    // "Other model…": every id, searchable; a search narrows it; a match is picked
    await p.click('[data-tutor-more="SC-50"]'); await p.waitForSelector('[data-tutor-search="SC-50"]'); await focusOn(p, "[data-tutor-search]");
    const all = await p.evaluate(() => ({ n: document.querySelectorAll("[data-tutor-all] [data-tutor-pick]").length, focus: document.activeElement?.dataset?.tutorSearch ?? null, count: document.querySelector("[data-tutor-count]")?.textContent, hand: !!document.querySelector('[data-tutor-other="SC-50"]') }));
    ok(all.n === TOTAL && all.focus === "SC-50" && all.count === `${TOTAL} models` && all.hand, "「Other model…」 opens every model id on this machine, its search box focused, with the hand-entry form below", JSON.stringify(all));
    await p.keyboard.type("opus 4-7 high");
    const hits = await p.evaluate(() => ({ shown: [...document.querySelectorAll("[data-tutor-all] [data-tutor-pick]")].filter((b) => !b.hidden).map((b) => b.dataset.tutorPick), count: document.querySelector("[data-tutor-count]")?.textContent }));
    ok(JSON.stringify(hits.shown) === JSON.stringify(["cursor|claude-opus-4-7-high", "cursor|claude-opus-4-7-high-fast", "cursor|claude-opus-4-7-xhigh", "cursor|claude-opus-4-7-xhigh-fast"]) && hits.count === `4 of ${TOTAL} models`,
      "the search matches every word anywhere in provider and id, and says how many match", JSON.stringify(hits));
    await p.screenshot({ path: join(shots, "room-other-1440-light.png") });
    await p.click('[data-tutor-all] [data-tutor-pick="cursor|claude-opus-4-7-high"]'); await p.waitForFunction(() => !document.querySelector("[data-tutor-menu]"));
    ok(JSON.stringify(posts.room.at(-1)) === '{"pick":{"provider":"cursor","model":"claude-opus-4-7-high"}}' && await p.$eval("[data-tutor-open]", (b) => b.textContent) === "Tutor: cursor · claude-opus-4-7-high▾",
      "a model found under 「Other model…」 is picked for the room", JSON.stringify(posts.room.at(-1)));
    // the current pick off the short list still shows (pressed) in its provider's group; Automatic again
    await p.click("[data-tutor-open]"); await p.waitForSelector("[data-tutor-menu]"); const m2 = await picker(p, "[data-tutor-menu]");
    ok(m2.keys.includes("cursor|claude-opus-4-7-high") && JSON.stringify(m2.pressed) === '["cursor|claude-opus-4-7-high"]' && m2.keys.length === short.length + 2, "a pick off the short list is shown in its provider's group, pressed", JSON.stringify(m2.keys));
    await p.click('[data-tutor-menu] [data-tutor-pick="default"]'); await p.waitForFunction(() => !document.querySelector("[data-tutor-menu]"));
    ok(JSON.stringify(posts.room.at(-1)) === '{"pick":null}', "Automatic (the default) is picked back with null", JSON.stringify(posts.room.at(-1)));
    // Escape closes, the button takes the focus back
    await p.click("[data-tutor-open]"); await p.waitForSelector("[data-tutor-menu]"); await focusOn(p, "[data-tutor-pick]"); await p.keyboard.press("Escape"); await focusOn(p, "[data-tutor-open]");
    ok(await p.evaluate(() => !document.querySelector("[data-tutor-menu]") && document.activeElement?.hasAttribute("data-tutor-open")), "Escape closes the picker, the focus back on the tutor button");
    await ctx.close(); }

  // ---------- a phone: the tutor button stays in the header, the picker fits ----------
  { const { ctx, p } = await open(390, "zh-TW");
    await p.goto(`${base}/#/room/SC-50`); await p.waitForSelector("[data-tutor-open]", { timeout: 15000 });
    const pill = await p.evaluate(() => { const b = document.querySelector("[data-tutor-open]"), r = b.getBoundingClientRect(); return { text: b.textContent, w: r.width, right: r.right, shown: getComputedStyle(b).display !== "none" }; });
    ok(pill.shown && pill.w > 80 && pill.right <= 390 && /^導師：codex · gpt-reserve/.test(pill.text) && pill.text.endsWith("▾"), "390 px: the tutor button stays in the header (other pills fold away), 「導師：codex · gpt-reserve ▾」", JSON.stringify(pill));
    await p.screenshot({ path: join(shots, "room-header-390-light.png") });
    await p.click("[data-tutor-open]"); await p.waitForSelector("[data-tutor-menu]");
    const fit = await p.evaluate(() => { const m = document.querySelector("[data-tutor-menu]").getBoundingClientRect(), o = [...document.querySelectorAll("[data-tutor-menu] [data-tutor-pick]")].map((b) => b.getBoundingClientRect());
      return { left: m.left, right: m.right, minH: Math.min(...o.map((r) => r.height)), text: document.querySelector("[data-tutor-stale]")?.textContent, more: document.querySelector("[data-tutor-more]")?.textContent }; });
    ok(fit.left >= 0 && fit.right <= 390 && fit.minH >= 44 && /^上次驗證已過期（codex、claude、cursor）/.test(fit.text ?? "") && /^其他模型…/.test(fit.more ?? "") && await noScroll(p),
      "390 px: the picker fits the screen, each option a 44 px target; in 繁體中文 the stale line reads 上次驗證已過期 and the last option 其他模型…", JSON.stringify(fit));
    await p.screenshot({ path: join(shots, "room-menu-390-light.png") });
    await p.click('[data-tutor-more="SC-50"]'); await p.waitForSelector('[data-tutor-search="SC-50"]'); await focusOn(p, "[data-tutor-search]"); await p.keyboard.type("sonnet");
    ok(await noScroll(p), "390 px: 其他模型… with its search open never scrolls sideways"); await p.screenshot({ path: join(shots, "room-other-390-light.png") });
    await ctx.close(); }

  // ---------- Studio's default on the room list: the same short picker, in place ----------
  for (const scheme of ["light", "dark"]) {
    const { ctx, p, posts } = await open(1440, "en", scheme);
    await p.goto(`${base}/#/room`); await p.waitForSelector("[data-tutor-default-open]", { timeout: 15000 });
    const btn = await p.evaluate(() => ({ text: document.querySelector("[data-tutor-default-open]").textContent, select: !!document.querySelector("select[data-tutor-default]"), options: document.querySelectorAll("[data-tutor-default] option").length }));
    ok(btn.text === "Automatic▾" && !btn.select && btn.options === 0, `${scheme}: Studio's default is a button naming it (Automatic ▾), no long native select`, JSON.stringify(btn));
    await p.click("[data-tutor-default-open]"); await p.waitForSelector('[data-tutor-picker="default"]'); await focusOn(p, "[data-tutor-pick]");
    const m = await picker(p, '[data-tutor-picker="default"]'), focus = await p.evaluate(() => document.activeElement?.dataset?.tutorPick ?? null);
    ok(JSON.stringify(m.keys) === JSON.stringify(["auto", ...short]),
      `${scheme}: Studio's default opens the same short list: Automatic and each provider's main models`, JSON.stringify(m.keys));
    ok(focus === "auto" && JSON.stringify(m.pressed) === '["auto"]' && /^Last verification expired/.test(m.stale ?? "") && !m.held.length && m.moreLast, `${scheme}: Automatic is pressed and focused, the stale facts one quiet line, 「Other model…」 last`, JSON.stringify({ focus, m: { ...m, text: undefined } }));
    await p.screenshot({ path: join(shots, `default-1440-${scheme}.png`) });
    if (scheme === "light") {
      await p.click('[data-tutor-picker="default"] [data-tutor-pick="claude|claude-opus-5-5"]'); await p.waitForFunction(() => !document.querySelector('[data-tutor-picker="default"]'));
      ok(JSON.stringify(posts.studio.at(-1)) === '{"tutor":{"provider":"claude","model":"claude-opus-5-5"}}' && await p.$eval("[data-tutor-default-open]", (b) => b.textContent) === "claude · claude-opus-5-5▾",
        "a short-list model picked as Studio's default is posted to the settings; the button names it", JSON.stringify(posts.studio));
      await p.click("[data-tutor-default-open]"); await p.waitForSelector('[data-tutor-picker="default"]');
      ok(JSON.stringify((await picker(p, '[data-tutor-picker="default"]')).pressed) === '["claude|claude-opus-5-5"]', "the default picked is pressed when it opens again");
      await p.click('[data-tutor-more="default"]'); await p.waitForSelector('[data-tutor-search="default"]'); await focusOn(p, "[data-tutor-search]"); await p.keyboard.type("gpt-6.2 max fast");
      const shown = await p.$$eval('[data-tutor-all="default"] [data-tutor-pick]', (bs) => bs.filter((b) => !b.hidden).map((b) => b.dataset.tutorPick));
      ok(JSON.stringify(shown) === '["cursor|gpt-6.2-sol-max-fast"]', "Studio's default: 「Other model…」 searches every id", JSON.stringify(shown));
      await p.click('[data-tutor-all="default"] [data-tutor-pick="cursor|gpt-6.2-sol-max-fast"]'); await p.waitForFunction(() => !document.querySelector('[data-tutor-picker="default"]'));
      ok(JSON.stringify(posts.studio.at(-1)) === '{"tutor":{"provider":"cursor","model":"gpt-6.2-sol-max-fast"}}', "a model found there is posted as Studio's default", JSON.stringify(posts.studio.at(-1)));
      await p.click("[data-tutor-default-open]"); await p.waitForSelector('[data-tutor-picker="default"]'); await p.click('[data-tutor-picker="default"] [data-tutor-pick="auto"]');
      await p.waitForFunction(() => !document.querySelector('[data-tutor-picker="default"]'));
      ok(JSON.stringify(posts.studio.at(-1)) === '{"tutor":null}' && await p.$eval("[data-tutor-default-open]", (b) => b.textContent) === "Automatic▾", "Automatic goes back as null");
      await p.click("[data-tutor-default-open]"); await p.waitForSelector('[data-tutor-picker="default"]'); await focusOn(p, "[data-tutor-pick]"); await p.keyboard.press("Escape"); await focusOn(p, "[data-tutor-default-open]");
      ok(await p.evaluate(() => !document.querySelector('[data-tutor-picker="default"]') && document.activeElement?.hasAttribute("data-tutor-default-open")), "Escape closes Studio's default picker, the focus back on its button");
    }
    await ctx.close(); }
  { const { ctx, p } = await open(390, "zh-TW");
    await p.goto(`${base}/#/room`); await p.waitForSelector("[data-tutor-default-open]", { timeout: 15000 }); await p.click("[data-tutor-default-open]"); await p.waitForSelector('[data-tutor-picker="default"]');
    const t = await p.evaluate(() => ({ btn: document.querySelector("[data-tutor-default-open]").textContent, minH: Math.min(...[...document.querySelectorAll('[data-tutor-picker="default"] [data-tutor-pick]')].map((b) => b.getBoundingClientRect().height)) }));
    ok(t.btn === "自動▾" && t.minH >= 44 && await noScroll(p), "390 px, 繁體中文: Studio's default reads 自動 ▾ and its picker fits, 44 px targets", JSON.stringify(t));
    await p.locator('[data-tutor-picker="default"]').scrollIntoViewIfNeeded(); await p.screenshot({ path: join(shots, "default-390-light.png") });
    await ctx.close(); }
  // the dark room header at 1440 too
  { const { ctx, p } = await open(1440, "en", "dark"); await p.goto(`${base}/#/room/SC-50`); await p.waitForSelector("[data-tutor-open]", { timeout: 15000 });
    await p.screenshot({ path: join(shots, "room-header-1440-dark.png") }); await ctx.close(); }
  ok(!errors.length, "no page errors", errors.join(" | "));
} finally { await browser.close(); app.kill(); }
console.log(`\nreview-room-tutor-ui: ${pass} passed, ${fail} failed`);
if (fail) { console.log(appLog.slice(-1500)); process.exit(1); }
