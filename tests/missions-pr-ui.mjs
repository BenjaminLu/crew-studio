import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// A Mission's PRs read the same as the Pull requests page (docs/units/missions.md "PR tracking"): the real server on
// temporary data against the fictional GitHub PR watch's own suites use (tests/lib/pr-watch-github.ts; every name
// invented), never hand-built rows. Two Studios, one after the other:
//   A  northwind/checkout-api with the fixture settings (dev, qa, staging, prod): open in review (#13), needs a fix (#12),
//      ready to merge (#19), merged on staging only (#21), live in production (#23), marked live by hand (#22)
//   B  acme/router (addMissedLayout): live with production partly on (pods) and a service a release may have missed
//      (#41), merged and not live with an open deploy PR that leaves a service behind (#42)
// For each PR, the Mission page's stage word, environment chips, waits-on text, hand mark and missed warning, and the
// Missions overview's counts, are compared with what the Pull requests page shows for the same PR in the same Studio.
// Also: the hand mark's Undo from the Mission page, "Not needed" on the Pull requests page clearing the Mission's
// warning, finishing a Mission with PRs not live (asked once more on the page, no dialog), PRs in no Mission at the top
// of the overview, Unfiled's stage tracks (not live first), Traditional and Simplified Chinese, 390 px, no cost words.
//   bun tests/missions-pr-ui.mjs          (PLAYWRIGHT_MODULE may point at a playwright install)
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePort, waitUp, withSession } from './boot.mjs';
import { prWatchGitHub, fixtureSettings, addMissedLayout } from './lib/pr-watch-github.ts';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
let pass = 0, fail = 0; const ok = (v, n, e = '') => { console.log(`${v ? 'ok' : 'FAIL'} ${n} ${v ? '' : e}`); v ? pass++ : fail++; };
const J = (v) => JSON.stringify(v);
const root = join(import.meta.dir, '..');
const shots = join(root, 'tests/out/missions'); mkdirSync(shots, { recursive: true });
const extraShots = process.env.MISSIONS_PR_SHOTS || null; if (extraShots) mkdirSync(extraShots, { recursive: true });
const COST = /\$\s?\d|\bcost\b|\bUSD\b|\bprice\b|\btokens?\b|成本|費用|花費|付費|計費/i;
const STAGE_EN = { review: 'In review', fix: 'Needs a fix', merge: 'Ready to merge', rolling: 'Rolling out', live: 'Live' };
const errors = [], dialogs = [], apps = [];
process.env.CREW_SESSION_TOKEN = 'test-session';

async function studio(gh, name) {
  const port = await freePort(), base = `http://127.0.0.1:${port}`, data = mkdtempSync(join(tmpdir(), `crew-missions-pr-${name}-`));
  mkdirSync(join(data, 'fm', 'state'), { recursive: true });
  const env = { ...process.env }; for (const k of ['GITHUB_TOKEN', 'GH_TOKEN']) delete env[k];
  const app = spawn('bun', ['src/server.ts'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, CREW_DATA: data, CREW_PORT: String(port), CREW_CHAT_PROVIDER: 'stub', CREW_GH: '0', CREW_PR_WATCH: '',
    CREW_GITHUB_API: gh.origin, CREW_GITHUB_TOKEN: 'fixture-token', CREW_GH_NO_CLI: '1', CREW_PR_WATCH_INTERVAL_MS: '60000', CREW_RETRO_AUTO: '0', CREW_SESSION_TOKEN: 'test-session',
    CREW_FM_STATE: join(data, 'fm', 'state'), CREW_CLAUDE_BIN: '/nonexistent', CREW_CODEX_BIN: '/nonexistent', CREW_CODEX_MODEL: '', CODEX_HOME: join(data, 'codex-config'), CREW_TEAM_SEED: '0' } });
  apps.push(app);
  await waitUp(base, app);
  const api = async (path, body) => { const r = await fetch(`${base}${path}`, body === undefined ? { headers: { 'x-crew-session': 'test-session' } } : { method: 'POST', headers: { 'x-crew-session': 'test-session', 'content-type': 'application/json', origin: base }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
  const browser = withSession(await chromium.launch({ headless: true }), base);
  const open = async (width = 1440, theme = 'light', lang = 'en') => { const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`${name} ${width}/${theme}/${lang}: ${e}`)); p.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    await p.addInitScript(([t, l]) => { try { localStorage.setItem('crew.theme', t); localStorage.setItem('crew.lang', l); localStorage.setItem('crew.side', 'open'); localStorage.setItem('crew.chatOpen', '0'); localStorage.setItem('crew.onboarding.journey.dismissed.v1', '1'); } catch {} }, [theme, lang]);
    return { ctx, p }; };
  return { base, api, browser, open, app };
}
const until = async (f, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await new Promise((r) => setTimeout(r, 150)); } return !!(await f()); };
// Studio's own words on the page: the PR titles come from the fictional GitHub ("Price impact field on quotes"), not Studio
const ownText = (p) => p.evaluate(() => { const c = document.querySelector('#view').cloneNode(true); c.querySelectorAll('.ms-row-t, .ms-id, [data-finish-pr] a, .rm-pr-n, .rm-wait-u').forEach((e) => e.remove()); document.body.append(c); c.hidden = false; const t = c.innerText; c.remove(); return t; });
const flat = (t) => t.replace(/\s+/g, ' ').trim();
// the page's entry motion done, the whole page laid out for a full-page shot (as tests/missions-ui.mjs full())
const snap = async (p, file, o = {}) => { await p.waitForTimeout(700); if (o.fullPage) await p.evaluate(() => { const f = document.querySelector('#chatFab'); if (f) f.style.visibility = 'hidden'; document.body.style.overflow = 'visible'; const s = document.querySelector('.shell'); if (s) s.style.height = 'auto'; const m = document.querySelector('#main'); if (m) m.style.overflow = 'visible'; }); await p.screenshot({ path: join(shots, file), ...o }); if (extraShots) await p.screenshot({ path: join(extraShots, file), ...o }); };

/** What the Pull requests page shows for one PR: its tab, next step and waits-on text, the chips, the hand mark, and the
 *  "may be missed" services still asking (not judged and not marked not needed). */
async function prPage(p, base, id) {
  await p.goto(`${base}/#/prs?pr=${encodeURIComponent(id)}`); await p.waitForSelector('[data-prs-page]:not([data-loading])');
  await p.waitForSelector(`[data-prs-row="${id}"], [data-prs-merged="${id}"]`, { timeout: 10000 });
  const openRow = p.locator(`[data-prs-row="${id}"]`);
  const chips = async (row) => row.locator('.pw-envs .pw-env').evaluateAll((es) => es.map((e) => ({ t: e.textContent, on: e.classList.contains('on'), unk: e.classList.contains('unk'), title: e.title })));
  if (await openRow.count()) {
    const kind = await openRow.getAttribute('data-next');
    return { open: true, stage: kind === 'fix' ? 'fix' : kind === 'merge' ? 'merge' : 'review', next: (await openRow.locator('[data-prs-next]').innerText()).trim(),
      waits: (await openRow.locator('.pw-next small').first().innerText()).trim(), chips: await chips(openRow), manual: false, missed: [] };
  }
  const row = p.locator(`[data-prs-merged="${id}"]`), live = (await row.getAttribute('data-ship')) === 'live';
  // what the page says on each "may be missed" line: its verdict badge reads "needs update" and it is not "marked not needed"
  const missed = await row.locator('[data-prs-missed]').evaluateAll((es) => es.filter((e) => (e.querySelector('[data-prs-verdict]')?.textContent || '').trim() === 'needs update' && !/marked not needed/.test(e.textContent)).map((e) => e.dataset.prsMissed));
  const envLines = await row.locator('[data-prs-missed]:not([data-prs-missed-deploy])').evaluateAll((es) => es.filter((e) => (e.querySelector('[data-prs-verdict]')?.textContent || '').trim() === 'needs update' && !/marked not needed/.test(e.textContent)).length);
  // the row's own "a service still lags" badge agrees with the partial-release lines read above
  const lagsAgree = (await row.locator(`[data-prs-lags="${id}"]`).count() === 1) === envLines > 0;
  return { open: false, stage: live ? 'live' : 'rolling', next: (await row.locator('[data-prs-ship-next]').innerText()).trim(), waits: (await row.locator('.pw-next small').first().innerText()).trim(),
    chips: await chips(row), manual: await row.locator(`[data-prs-manual="${id}"]`).count() === 1, missed: [...new Set(missed)], lagsAgree };
}
/** the Mission page's PR popover, open (its chips, or the one they fold into, open it) */
async function prsShown(p, mid) {
  await p.waitForSelector(`[data-mission-page="${mid}"]:not([data-loading]) :is([data-pr-sum], [data-pr-chip])`);
  if (!(await p.locator('.rm-pop').count())) await p.locator('[data-pr-sum], [data-pr-chip]').first().click();
  await p.waitForSelector('.rm-pop');
}
/** The same PR on its Mission page. */
async function missionRow(p, base, mid, id) {
  // a page opened again shows what it had and refetches behind it: wait for the fresh read (the Pull requests page may have changed it)
  if (!p.url().endsWith(`#/mission/${mid}`)) { const fresh = p.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === `/api/missions/${mid}`, { timeout: 15000 });
    await p.goto(`${base}/#/mission/${mid}`); await fresh; await p.waitForTimeout(250); }
  await prsShown(p, mid); await p.waitForSelector(`.rm-pop [data-pr-row="${id}"]`);
  const row = p.locator(`[data-pr-row="${id}"]`);
  const text = async (sel) => (await row.locator(sel).count()) ? (await row.locator(sel).first().innerText()).trim() : null;
  return { stage: await row.getAttribute('data-stage'), word: await text('.ms-stage-w'), next: await text('[data-pr-next]'), waits: await text('[data-pr-who]'),
    chips: await row.locator('[data-pr-envs] .pw-env').evaluateAll((es) => es.map((e) => ({ t: e.textContent, on: e.classList.contains('on'), unk: e.classList.contains('unk'), title: e.title }))),
    manual: await row.locator(`[data-pr-manual="${id}"]`).count() === 1, missed: (await row.locator('[data-pr-missed]').getAttribute('data-pr-missed').catch(() => null))?.split(',') ?? [],
    missedHref: await row.locator('[data-pr-missed]').getAttribute('href').catch(() => null), you: (await row.getAttribute('class')).includes(' you') };
}
/** a PR on the Mission page matches the Pull requests page: stage word, waits-on, chips, hand mark, missed */
async function same(p, base, mid, id, label) {
  const want = await prPage(p, base, id), got = await missionRow(p, base, mid, id);
  ok(got.stage === want.stage && got.word === STAGE_EN[want.stage], `${label}: the stage reads ${STAGE_EN[want.stage]} on both pages`, J({ want: want.stage, got }));
  if (want.open) ok(got.next === want.next && got.waits === want.waits, `${label}: the next step and who it waits on match ("${want.next} · ${want.waits}")`, J({ want, got }));
  else if (want.stage === 'rolling') ok(got.waits === want.waits, `${label}: what it waits on matches ("${want.waits}")`, J({ want: want.waits, got: got.waits }));
  else ok(got.waits === null, `${label}: live, so nothing to wait on`, J(got));
  ok(J(got.chips) === J(want.chips), `${label}: the environment chips match (names, on, titles)`, J({ want: want.chips, got: got.chips }));
  ok(got.manual === want.manual, `${label}: the hand mark ${want.manual ? 'shows' : 'is absent'} on both`, J({ want: want.manual, got: got.manual }));
  ok(J([...got.missed].sort()) === J([...want.missed].sort()) && (!want.missed.length || got.missedHref === `#/prs?pr=${encodeURIComponent(id)}`), `${label}: the "may be missed" services match (${want.missed.join(', ') || 'none'})`, J({ want: want.missed, got: got.missed, href: got.missedHref }));
  if (!want.open) ok(want.lagsAgree, `${label}: on the Pull requests page, "a service still lags" agrees with the needs-update lines read`);
  ok(got.you === (want.stage === 'fix' || want.stage === 'merge' || want.missed.length > 0), `${label}: marked as waiting on the captain only for a fix, a merge or a missed service`);
  return want;
}
/** the overview row's PR counts match the Pull requests page's facts for the Mission's PRs */
async function overview(p, base, mid, facts, label) {
  await p.goto(`${base}/#/missions`); await p.waitForSelector(`[data-mission-row="${mid}"]`);
  const line = p.locator(`[data-mission-row="${mid}"] [data-pr-line]`);
  const want = {}; for (const f of facts) { want[f.stage] = (want[f.stage] || 0) + 1; if (f.missed.length) want.missed = (want.missed || 0) + 1; }
  const got = await line.locator('[data-pr-count]').evaluateAll((es) => Object.fromEntries(es.map((e) => [e.dataset.prCount, parseInt(e.textContent, 10)])));
  ok(J(Object.keys(got).sort()) === J(Object.keys(want).sort()) && Object.keys(want).every((k) => got[k] === want[k]), `${label}: the overview row counts the same stages and missed services as the Pull requests page`, J({ want, got, text: await line.innerText() }));
  const order = Object.keys(got), rank = (k) => ['fix', 'merge', 'missed', 'review', 'rolling', 'unknown', 'closed', 'live'].indexOf(k);
  ok(order.every((k, i) => !i || rank(order[i - 1]) < rank(k)), `${label}: the captain's categories first (fix, merge, missed)`, J(order));
  return { got, text: flat(await line.innerText()) };
}

let A, B;
try {
  // ======================= A: checkout-api =======================
  { const gh = prWatchGitHub(); A = await studio(gh, 'a'); const { api, base } = A;
    const ID = (n) => `northwind/checkout-api#${n}`;
    ok((await api('/api/prs/settings', { settings: fixtureSettings })).status === 200, 'A: PR watch settings saved (dev, qa, staging, prod)');
    ok((await api('/api/prs/watch', { url: 'https://github.com/northwind/checkout-api' })).status === 200, 'A: watch northwind/checkout-api');
    let v = null;
    ok(await until(async () => { v = (await api('/api/prs')).body; return [12, 13, 19].every((n) => v.rows?.some((r) => r.id === ID(n))) && [21, 22, 23].every((n) => v.merged?.some((r) => r.id === ID(n))); }), 'A: PR watch read the fictional GitHub (open and merged rows)', J(v?.error));
    ok((await api('/api/prs/ship/mark', { prs: [ID(22)] })).status === 200, 'A: #22 marked in production by hand on PR watch');
    const m = (await api('/api/missions', { title: 'Checkout retries' })).body; const mid = m.id;
    for (const n of [12, 13, 19, 21, 22, 23]) ok((await api(`/api/missions/${mid}/link`, { kind: 'pr', ref: ID(n), on: true })).status === 200, `A: link #${n}`);

    const { ctx, p } = await A.open();
    const facts = [];
    for (const [n, label] of [[13, 'open in review (#13)'], [12, 'needs a fix (#12)'], [19, 'ready to merge (#19)'], [21, 'merged on staging only (#21)'], [23, 'live in production (#23)'], [22, 'marked live by hand (#22)']]) facts.push(await same(p, base, mid, ID(n), label));
    ok(J(facts.map((f) => f.stage)) === J(['review', 'fix', 'merge', 'rolling', 'live', 'live']) && facts[5].manual, 'A: the six cases are the stages they stand for', J(facts.map((f) => f.stage)));
    // the page order: the captain's first (fix, merge), then the rest as linked
    await p.goto(`${base}/#/mission/${mid}`); await prsShown(p, mid);
    const order = await p.locator('.rm-pop [data-pr-row]').evaluateAll((es) => es.map((e) => e.dataset.prRow));
    ok(J(order) === J([ID(12), ID(19), ID(13), ID(21), ID(22), ID(23)]), 'A: the Mission page lists the PRs that need the captain first (fix, merge), the rest in their order', J(order));
    ok(!COST.test(await ownText(p)), 'A: no cost words on the Mission page', (await ownText(p)).match(COST)?.[0]);
    await p.evaluate(() => document.querySelector('#chatFab')?.style.setProperty('visibility', 'hidden'));
    await snap(p, 'pr-mission-1440-light.png', { fullPage: true });
    const ov = await overview(p, base, mid, facts, 'A');
    ok(/1 needs a fix · 1 ready to merge · 1 in review · 1 rolling out · 2 live/.test(ov.text), 'A: the overview line reads "1 needs a fix · 1 ready to merge · 1 in review · 1 rolling out · 2 live"', ov.text);
    ok((await p.locator(`[data-mission-row="${mid}"] [data-pr-count="fix"]`).evaluate((e) => getComputedStyle(e).color)) !== (await p.locator(`[data-mission-row="${mid}"] [data-pr-count="review"]`).evaluate((e) => getComputedStyle(e).color)), 'A: the captain\'s categories are coloured');
    // PRs in no Mission: the open rows and the merged not live ones the Mission does not hold
    const all = (await api('/api/prs')).body, linked = [12, 13, 19, 21, 22, 23].map(ID);
    const orphans = [...all.rows.map((r) => r.id), ...all.merged.filter((r) => r.tab !== 'live').map((r) => r.id)].filter((x) => !linked.includes(x)).length;
    const orphanLine = p.locator('[data-unfiled-notice]');
    ok(orphans > 0 && (await orphanLine.getAttribute('data-unfiled-prs')) === String(orphans) && flat(await orphanLine.innerText()) === `${orphans} PRs not live yet are in no Mission` && (await orphanLine.getAttribute('href')) === '#/unfiled' && await p.locator('[data-unfiled-notice]').count() === 1,
      `A: one line at the top: "${orphans} PRs not live yet are in no Mission" (merged ones not live counted), linked to Unfiled`, J({ orphans, text: await orphanLine.innerText().catch(() => '') }));
    ok(!COST.test(await ownText(p)), 'A: no cost words on the overview', (await ownText(p)).match(COST)?.[0]);
    await snap(p, 'pr-overview-1440-light.png');
    // Unfiled: each PR with its stage track, the ones not live first
    await orphanLine.click(); await p.waitForSelector('[data-unfiled]:not([data-loading]) [data-unfiled-pr]');
    const ustages = await p.locator('[data-unfiled-pr]').evaluateAll((es) => es.map((e) => ({ s: e.dataset.stage, track: e.querySelectorAll('.ms-track i').length })));
    const firstLive = ustages.findIndex((x) => x.s === 'live');
    ok(ustages.length > 0 && ustages.every((x) => x.track === 5) && (firstLive < 0 || ustages.slice(firstLive).every((x) => x.s === 'live')), 'A: Unfiled shows each PR\'s stage track, the ones not live first', J(ustages));
    { const u0 = (await api('/api/missions/unfiled')).body.prs[0]; const w = await prPage(p, base, u0.id), g = await (async () => { await p.goto(`${base}/#/unfiled`); await p.waitForSelector(`[data-unfiled-pr="${u0.id}"]`); return (await p.locator(`[data-unfiled-pr="${u0.id}"] .ms-stage-w`).innerText()).trim(); })();
      ok(g === STAGE_EN[w.stage], `A: an Unfiled PR reads the stage the Pull requests page shows (${u0.id}: ${g})`, J({ g, w: w.stage })); }
    await snap(p, 'pr-unfiled-1440-light.png');

    // a deep link, then the captain moves to another tab: the next read (the poll, a refresh) never pulls them back
    { await p.goto(`${base}/#/prs?pr=${encodeURIComponent(ID(21))}`); await p.waitForSelector(`[data-prs-merged="${ID(21)}"][data-prs-target]`);
      await p.waitForFunction(() => !document.querySelector('[data-prs-page][data-loading]') && window.crewPrs?.state && !window.crewPrs.state.busy);
      await p.click('[data-prs-tab="all"]'); await p.waitForSelector('[data-prs-tab="all"][aria-pressed="true"]');
      await p.locator(`[data-prs-row="${ID(12)}"]`).focus();
      const where = () => p.evaluate(() => ({ tab: document.querySelector('[data-prs-tab][aria-pressed="true"]')?.dataset.prsTab, y: Math.round((document.querySelector('#main')?.scrollTop ?? 0) + scrollY), focus: document.activeElement?.dataset?.prsRow ?? document.activeElement?.tagName }));
      const before = await where();
      await p.evaluate(() => window.crewPrs.reload()); await p.waitForTimeout(300);
      await p.evaluate(() => fetch('/api/prs/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then(() => window.crewPrs.reload())); await p.waitForTimeout(500);
      const after = await where();
      ok(before.tab === 'all' && J(after) === J(before), 'Pull requests: after a deep link the captain\'s own tab, scroll and focus survive the next reads', J({ before, after })); }

    // the hand mark's Undo from the Mission page: back to Merged, not live, on both pages
    await p.goto(`${base}/#/mission/${mid}`); await prsShown(p, mid); await p.waitForSelector(`[data-pr-undo-live="${ID(22)}"]`);
    await p.click(`[data-pr-undo-live="${ID(22)}"]`);
    await p.waitForSelector(`[data-pr-row="${ID(22)}"][data-stage="rolling"]`, { timeout: 10000 });
    const after22 = await same(p, base, mid, ID(22), 'undone by hand (#22)');
    ok(after22.stage === 'rolling' && !after22.manual, 'A: Undo on the Mission page puts #22 back on Merged, not live (the Pull requests page agrees)');

    // finishing with PRs not live: asked once more on the page, never a dialog
    await p.goto(`${base}/#/mission/${mid}`); await p.waitForSelector(`[data-mission-page="${mid}"]:not([data-loading])`);
    const notLive = (await api(`/api/missions/${mid}`)).body.prs.filter((x) => x.stage !== 'live' && x.stage !== 'closed').map((x) => x.id);
    await p.click('[data-mission-menu]'); await p.click('.rm-menu [data-mission-set="done"]'); await p.waitForSelector('[data-finish-warn]');
    const warn = p.locator('[data-finish-warn]');
    ok((await warn.getAttribute('data-finish-warn')) === String(notLive.length) && (await warn.innerText()).includes(`${notLive.length} PRs are not live yet:`) && J(await warn.locator('[data-finish-pr]').evaluateAll((es) => es.map((e) => e.dataset.finishPr)).then((x) => x.sort())) === J([...notLive].sort()),
      `A: choosing Done lists the ${notLive.length} PRs not live yet`, await warn.innerText());
    ok(/^(?!.*(Done|已完成) ·)/.test(await p.locator('[data-mission-fold]').innerText()) && (await api(`/api/missions/${mid}`)).body.mission.status === 'active', 'A: nothing is saved until the second click');
    await snap(p, 'pr-finish-warn-1440-light.png');
    await p.click('[data-finish-cancel]'); await p.waitForSelector('[data-finish-warn]', { state: 'detached' });
    ok((await api(`/api/missions/${mid}`)).body.mission.status === 'active', 'A: Keep it going closes the warning, the Mission stays active');
    await p.click('[data-mission-menu]'); await p.click('.rm-menu [data-mission-set="done"]'); await p.waitForSelector('[data-finish-anyway]');
    const sent = p.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/missions/${mid}`));
    await p.click('[data-finish-anyway]'); const res = await (await sent).json();
    ok(res.status === 'done' && J(res.notLive.map((x) => x.id).sort()) === J([...notLive].sort()), 'A: Finish anyway saves done; the answer names the PRs not live', J(res.notLive));
    ok(dialogs.length === 0, 'A: no confirm or alert dialog', J(dialogs));
    await p.goto(`${base}/#/missions`); await p.waitForSelector('[data-unfiled-notice]');
    ok((await p.locator('[data-unfiled-notice]').getAttribute('data-unfiled-prs')) === String(orphans + notLive.length), 'A: a done Mission\'s PRs not live count as in no Mission again', await p.locator('[data-unfiled-notice]').innerText());
    await ctx.close();

    // Chinese and a phone width: the PR words convert, nothing spills sideways
    for (const [width, theme, lang] of [[1440, 'light', 'zh-TW'], [1440, 'light', 'zh-CN'], [390, 'dark', 'en']]) {
      const o = await A.open(width, theme, lang); const m2 = (await api('/api/missions', { title: `Look ${lang} ${width}` })).body;
      for (const n of [12, 19, 21, 23]) await api(`/api/missions/${m2.id}/link`, { kind: 'pr', ref: ID(n), on: true });
      await o.p.goto(`${base}/#/missions`); await o.p.waitForSelector(`[data-mission-row="${m2.id}"] [data-pr-line]`); await o.p.waitForTimeout(300);
      const line = flat(await o.p.locator(`[data-mission-row="${m2.id}"] [data-pr-line]`).innerText()), top = flat(await o.p.locator('[data-unfiled-notice]').innerText());
      if (lang === 'zh-TW') ok(/1 待修正/.test(line) && /1 可合併/.test(line) && /1 部署中/.test(line) && /^\d+ 個還沒上線的 PR 沒有歸到任何任務目標$/.test(top), 'zh-TW: the PR line and the top line read in Traditional Chinese', `${line} | ${top}`);
      if (lang === 'zh-CN') ok(/1 待修正/.test(line) && /1 可合并/.test(line) && /1 部署中/.test(line) && /^\d+ 个还没上线的 PR 没有归到任何任务目标$/.test(top) && !/[個線歸務標併]/.test(`${line}${top}`), 'zh-CN: the PR line and the top line convert to Simplified Chinese', `${line} | ${top}`);
      ok(await o.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll on the overview at ${width} ${theme} ${lang}`);
      ok(!COST.test(await ownText(o.p)), `no cost words on the overview at ${width} ${theme} ${lang}`);
      await o.p.goto(`${base}/#/mission/${m2.id}`); await prsShown(o.p, m2.id); await o.p.waitForTimeout(300);
      ok(await o.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll on the Mission page at ${width} ${theme} ${lang}`);
      ok(!COST.test(await ownText(o.p)), `no cost words on the Mission page at ${width} ${theme} ${lang}`);
      if (lang === 'zh-CN') { const w = await o.p.locator(`[data-pr-row="${ID(21)}"] [data-pr-who]`).innerText(); ok(/^等 prod$/.test(w.trim()), 'zh-CN: the waits-on text is the Pull requests page\'s own (等 prod)', w); }
      await o.p.click('[data-mission-menu]'); await o.p.click('.rm-menu [data-mission-set="done"]'); await o.p.waitForSelector('[data-finish-warn]');
      const fw = flat(await o.p.locator('[data-finish-warn]').innerText());
      if (lang === 'zh-TW') ok(/還有 3 個 PR 還沒上線：/.test(fw), 'zh-TW: the finish warning reads 還有 3 個 PR 還沒上線：', fw);
      if (lang === 'zh-CN') ok(/还有 3 个 PR 还没上线：/.test(fw) && /仍然完成/.test(fw), 'zh-CN: the finish warning converts (还有 3 个 PR 还没上线：)', fw);
      ok(await o.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll with the finish warning at ${width} ${theme} ${lang}`);
      await snap(o.p, `pr-mission-${width}-${theme}-${lang}.png`, { fullPage: true });
      await o.ctx.close();
    }
    // a paired phone: the hand mark shows, its Undo does not
    { await api('/api/prs/ship/mark', { prs: [ID(22)] }); const m3 = (await api('/api/missions', { title: 'Phone look' })).body; await api(`/api/missions/${m3.id}/link`, { kind: 'pr', ref: ID(22), on: true });
      const o = await A.open(390, 'light'); await o.ctx.route(/\/api\/remote\/me$/, (r) => r.fulfill({ json: { kind: 'phone', device: { name: 'test phone' }, allowDrive: false } }));
      await o.p.goto(`${base}/#/mission/${m3.id}`); await prsShown(o.p, m3.id); await o.p.waitForSelector(`[data-pr-manual="${ID(22)}"]`); await o.p.waitForSelector('[data-mission-readonly]');
      ok(await o.p.locator('[data-pr-undo-live]').count() === 0, 'phone: the hand mark shows without its Undo'); await o.ctx.close(); }
    // a live PR PR watch stops listing (it drops a live row 14 days later; here: taken off the list) stays live on its Mission
    { const m4 = (await api('/api/missions', { title: 'Kept live', done: ['Quote fix live'] })).body; await api(`/api/missions/${m4.id}/link`, { kind: 'pr', ref: ID(23), on: true });
      await api(`/api/missions/${m4.id}/done`, { evidence: { id: 'd1', pr: ID(23) } });
      const o = await A.open(); await o.p.goto(`${base}/#/missions`); await o.p.waitForSelector(`[data-mission-row="${m4.id}"] [data-pr-count="all-live"]`);
      ok((await api('/api/prs/unwatch', { pr: ID(23) })).status === 200, 'A: #23 taken off PR watch\'s list');
      await o.p.goto(`${base}/#/missions`); await o.p.evaluate(() => window.crewMissions.reload()); await o.p.waitForTimeout(800);
      ok(await o.p.locator(`[data-mission-row="${m4.id}"] [data-pr-count="all-live"]`).count() === 1, 'A: the overview still says All PRs live after PR watch drops the row');
      await o.p.goto(`${base}/#/mission/${m4.id}`); await prsShown(o.p, m4.id); await o.p.waitForSelector(`[data-pr-row="${ID(23)}"] [data-pr-gone]`);
      ok((await o.p.locator(`[data-pr-row="${ID(23)}"]`).getAttribute('data-stage')) === 'live' && /No longer followed by Pull requests/.test(await o.p.locator(`[data-pr-row="${ID(23)}"] [data-pr-gone]`).innerText())
        && await o.p.locator('[data-done-chip="d1"].on').count() === 1, 'A: the Mission page reads it Live, no longer followed by Pull requests, its done item ticked');
      await snap(o.p, 'pr-mission-gone-1440-light.png', { fullPage: true });
      await o.p.keyboard.press('Escape'); await o.p.click('[data-mission-menu]'); await o.p.click('.rm-menu [data-mission-set="done"]'); await o.p.waitForTimeout(400);
      ok(await o.p.locator('[data-finish-warn]').count() === 0 && (await api(`/api/missions/${m4.id}`)).body.mission.status === 'done', 'A: finishing asks nothing: the dropped PR is live');
      await o.ctx.close(); }
    await A.browser.close();
  }

  // ======================= B: a service a release may have missed =======================
  { const gh = prWatchGitHub(), X = addMissedLayout(gh.data); B = await studio(gh, 'b'); const { api, base } = B;
    ok((await api('/api/prs/settings', { settings: X.settings })).status === 200, 'B: production set as seven manifests of acme/deploy');
    ok((await api('/api/prs/watch', { url: `https://github.com/${X.app}` })).status === 200, 'B: watch acme/router');
    let v = null; const merged = (id) => v?.merged?.find((r) => r.id === id);
    ok(await until(async () => { v = (await api('/api/prs')).body; const c41 = merged(X.id41)?.missed?.envs?.[0]?.candidates ?? [], c42 = merged(X.id42)?.missed?.deploys?.[0]?.candidates ?? [];
      return c41.length && c41.every((c) => c.verdict) && c42.length && c42.every((c) => c.verdict); }, 40000), 'B: PR watch read the layout and the stub judge gave every candidate a verdict');
    const m = (await api('/api/missions', { title: 'Router items' })).body, mid = m.id;
    for (const id of [X.id41, X.id42]) await api(`/api/missions/${mid}/link`, { kind: 'pr', ref: id, on: true });
    const { ctx, p } = await B.open();
    const f41 = await same(p, base, mid, X.id41, 'live with production partly on (pods), a service may be missed (#41)');
    ok(f41.stage === 'live' && f41.missed.length > 0 && f41.chips.some((c) => /✗/.test(c.title) && /✓/.test(c.title)), 'B: #41 is live (any manifest runs it) with services on an older tag in the chip\'s title, and a missed service', J(f41));
    const f42 = await same(p, base, mid, X.id42, 'merged, not live, a deploy PR leaves a service behind (#42)');
    ok(f42.stage === 'rolling' && f42.missed.length > 0, 'B: #42 rolls out and an open deploy PR leaves a service behind', J(f42));
    await overview(p, base, mid, [f41, f42], 'B');
    ok(/may be missed by a release/.test(await p.locator(`[data-mission-row="${mid}"] [data-pr-count="missed"]`).innerText()), 'B: the overview row says "2 may be missed by a release" in the warning colour', await p.locator(`[data-mission-row="${mid}"] [data-pr-line]`).innerText());
    await snap(p, 'pr-overview-missed-1440-light.png');
    // the warning links to the PR's row on the Pull requests page
    await p.goto(`${base}/#/mission/${mid}`); await prsShown(p, mid); await p.waitForSelector(`[data-pr-row="${X.id41}"] [data-pr-missed]`);
    ok(/A release may have missed /.test(await p.locator(`[data-pr-row="${X.id41}"] [data-pr-missed]`).innerText()), 'B: the Mission page names the services a release may have missed', await p.locator(`[data-pr-row="${X.id41}"] [data-pr-missed]`).innerText());
    await p.evaluate(() => document.querySelector('#chatFab')?.style.setProperty('visibility', 'hidden'));
    await snap(p, 'pr-mission-missed-1440-light.png', { fullPage: true });
    await p.click(`[data-pr-row="${X.id41}"] [data-pr-missed]`); await p.waitForSelector(`[data-prs-merged="${X.id41}"][data-prs-target]`, { timeout: 10000 });
    ok(true, 'B: the warning opens the PR\'s own row on the Pull requests page');
    // the captain marks each one not needed there: the Mission page's warning follows
    for (const svc of f41.missed) { await p.click(`[data-prs-merged="${X.id41}"] [data-prs-missed-not-needed="${svc}"]`); await p.waitForSelector(`[data-prs-merged="${X.id41}"] [data-prs-missed-ok="${svc}"]`); }
    const g41 = await same(p, base, mid, X.id41, 'every missed service marked not needed (#41)');
    ok(g41.missed.length === 0, 'B: with every service marked not needed on the Pull requests page, the Mission page drops the warning');
    await ctx.close(); await B.browser.close();
  }
  ok(!errors.length, 'no page errors', errors.join('\n'));
} catch (e) { ok(false, 'the suite ran to the end', String(e?.stack || e)); }
finally { for (const a of apps) { a.kill(); await new Promise((r) => (a.exitCode !== null ? r() : a.once('exit', r))); } }
console.log(`\nmissions-pr-ui: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
