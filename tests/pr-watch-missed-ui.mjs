import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// Pull requests (docs/units/pr-watch.md "A service a release may have missed") in a browser: the real server on temporary
// data against the fictional GitHub (tests/lib/pr-watch-github.ts addMissedLayout; every name invented), its judge on
// Studio's own model path with the stub provider (Agents.run → the missed_verdict tool over Studio's tool route). A live
// row shows "may be missed" per candidate with its verdict, reason and evidence, and "a service still lags"; skew only
// is never shown; "Not needed" and Undo; the open deploy pull request flagged on the merged row; the release brief's
// Before going live; Traditional Chinese; screenshots at 1440 and 390, light and dark (no sideways scroll), in
// tests/out/pr-watch/.
//   bun tests/pr-watch-missed-ui.mjs          (PLAYWRIGHT_MODULE may point at a playwright install)
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePort, waitUp, withSession } from './boot.mjs';
import { prWatchGitHub, addMissedLayout } from './lib/pr-watch-github.ts';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
let pass = 0, fail = 0; const ok = (v, n, e = '') => { console.log(`${v ? 'ok' : 'FAIL'} ${n} ${v ? '' : e}`); v ? pass++ : fail++; };

const gh = prWatchGitHub(), X = addMissedLayout(gh.data);
const root = join(import.meta.dir, '..'), port = await freePort(), base = `http://127.0.0.1:${port}`, data = mkdtempSync(join(tmpdir(), 'crew-prmissed-ui-'));
mkdirSync(join(data, 'fm', 'state'), { recursive: true });
process.env.CREW_SESSION_TOKEN = 'test-session';
const app = spawn('bun', ['src/server.ts'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CREW_DATA: data, CREW_PORT: String(port), CREW_CHAT_PROVIDER: 'stub', CREW_GH: '0', CREW_PR_WATCH: '',
  CREW_GITHUB_API: gh.origin, CREW_GITHUB_TOKEN: 'fixture-token', CREW_GH_NO_CLI: '1', CREW_PR_WATCH_INTERVAL_MS: '60000', CREW_RETRO_AUTO: '0', CREW_SESSION_TOKEN: 'test-session',
  CREW_FM_STATE: join(data, 'fm', 'state'), CREW_CLAUDE_BIN: '/nonexistent', CREW_CODEX_BIN: '/nonexistent', CREW_CODEX_MODEL: '', CODEX_HOME: join(data, 'codex-config'), CREW_TEAM_SEED: '0' } });
const shots = join(root, 'tests/out/pr-watch'); mkdirSync(shots, { recursive: true });
const api = async (path, body) => { const r = await fetch(`${base}${path}`, body === undefined ? { headers: { 'x-crew-session': 'test-session' } } : { method: 'POST', headers: { 'x-crew-session': 'test-session', 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const writes = () => gh.calls.filter((c) => c.method !== 'GET' && c.path !== '/graphql');
const merged = (v, id) => v.merged?.find((r) => r.id === id);
let browser;
try {
  await waitUp(base, app);
  ok((await api('/api/prs/settings', { settings: X.settings })).status === 200, 'production set: acme/router as seven manifests of acme/deploy');
  ok((await api('/api/prs/watch', { url: `https://github.com/${X.app}` })).status === 200, 'watch acme/router');
  let v = null;
  for (let i = 0; i < 300; i++) { v = (await api('/api/prs')).body; const c41 = merged(v, X.id41)?.missed?.envs?.[0]?.candidates ?? [], c42 = merged(v, X.id42)?.missed?.deploys?.[0]?.candidates ?? [];
    if (c41.length && c41.every((c) => c.verdict) && c42.length && c42.every((c) => c.verdict)) break; await new Promise((r) => setTimeout(r, 100)); }
  const c41 = merged(v, X.id41)?.missed?.envs?.[0]?.candidates ?? [];
  ok(c41.length === 2 && c41.every((c) => c.verdict?.verdict === 'needs_update' && !c.verdict.failed && /stub reads/.test(c.verdict.reason)), 'the judge ran on refresh through Studio\'s model path (the stub provider and its missed_verdict tool)', J(c41.map((c) => c.verdict)));
  browser = withSession(await chromium.launch({ headless: true }), base);
  const open = async (width, theme, lang = 'en') => { const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme }); const p = await ctx.newPage();
    await p.addInitScript(([t, l]) => { try { localStorage.setItem('crew.theme', t); localStorage.setItem('crew.lang', l); localStorage.setItem('crew.side', 'open'); localStorage.setItem('crew.chatOpen', '0'); } catch {} }, [theme, lang]); return { ctx, p }; };
  const { ctx, p } = await open(1440, 'light');
  await p.goto(`${base}/#/prs`); await p.waitForSelector('[data-prs-page]:not([data-loading])');
  await p.click('[data-prs-tab="live"]'); await p.waitForSelector('[data-prs-ship="live"]');
  const row = p.locator(`[data-prs-merged="${X.id41}"]`);
  ok(await row.locator('[data-prs-missed="writer"]').count() === 1 && await row.locator('[data-prs-missed="scheduler-b"]').count() === 1 && await row.locator('[data-prs-missed="janitor"]').count() === 0,
    'the live row: may be missed: writer and scheduler-b; janitor (skew only) never shown', await row.innerText());
  ok(/may be missed: writer/.test(await row.locator('[data-prs-missed="writer"]').innerText()) && await row.locator('[data-prs-missed="writer"] [data-prs-verdict="needs_update"]').count() === 1 && /stub reads/.test(await row.locator('[data-prs-missed-reason="writer"]').innerText()),
    'each line: the service, the verdict and its one-sentence reason', await row.locator('[data-prs-missed="writer"]').innerText());
  ok(await row.locator(`[data-prs-lags="${X.id41}"]`).count() === 1 && /a service still lags/.test(await row.locator(`[data-prs-lags="${X.id41}"]`).innerText()) && (await row.getAttribute('data-ship')) === 'live', 'a service still lags, and the row stays live');
  ok(/not analysed: migrator, exporter/.test(await row.locator('[data-prs-unanalysed]').innerText()) && /Python is not analysed/.test(await row.locator('[data-prs-unanalysed]').getAttribute('title')), 'the services Studio could not analyse are named, muted, with why in the title');
  ok(/may be missed: writer \(needs update\)/.test(await row.locator('.pw-env').first().getAttribute('title')), 'the environment\'s details name them too');
  // the evidence beside the verdict
  await row.locator('[data-prs-missed-detail="writer"]').click(); await p.waitForSelector('[data-prs-dialog="missed"]');
  const dlg = p.locator('[data-prs-dialog="missed"]');
  ok((await dlg.locator('[data-prs-missed-entry="writer"]').innerText()) === 'node dist/bin/writer.js → bin/writer.ts', 'the entry, read from the manifest\'s command', await dlg.innerText());
  const link = dlg.locator('[data-prs-missed-link="src/items.ts:2"]');
  ok(await link.count() >= 1 && (await link.first().getAttribute('href')) === `https://github.com/${X.app}/blob/${gh.data.merge(X.p41)}/src/items.ts#L2` && (await link.first().getAttribute('target')) === '_blank', 'the chain\'s links are pinned to the merge commit and open in a new tab');
  ok(/EXCLUDED_ITEMS bin\/writer\.ts:1 → bin\/writer\.ts:2 → bin\/writer\.ts:8 → src\/items\.ts:2/.test(await dlg.locator('[data-prs-missed-chains="writer"]').innerText()), 'the chain: entry → import → use → declaration', await dlg.locator('[data-prs-missed-chains="writer"]').innerText());
  ok(/moved with reader in 14 of its 14 releases/.test(await dlg.locator('[data-prs-missed-corelease="writer"]').innerText()) && /LOG_LEVEL=info/.test(await dlg.locator('[data-prs-missed-env="writer"]').innerText()), 'the co-release history and the env from its manifest');
  await p.screenshot({ path: join(shots, 'missed-evidence-1440-light.png') });
  await dlg.locator('[data-prs-close]').click(); await p.waitForSelector('[data-prs-dialog="missed"]', { state: 'detached' });
  // not needed, and undo
  await row.locator('[data-prs-missed-not-needed="writer"]').click(); await p.waitForSelector(`[data-prs-merged="${X.id41}"] [data-prs-missed-ok="writer"]`);
  ok(await row.locator(`[data-prs-lags="${X.id41}"]`).count() === 1, 'writer marked not needed: scheduler-b still needs the update, so the row still lags');
  await row.locator('[data-prs-missed-not-needed="scheduler-b"]').click(); await p.waitForSelector(`[data-prs-merged="${X.id41}"] [data-prs-missed-ok="scheduler-b"]`);
  ok(await row.locator(`[data-prs-lags="${X.id41}"]`).count() === 0, 'both marked not needed: the line goes');
  ok(Object.keys((await api('/api/prs')).body.merged.find((r) => r.id === X.id41).missed.envs[0].candidates.filter((c) => c.ok)).length === 2, 'the marks are Studio\'s state');
  await row.locator('[data-prs-missed-undo="writer"]').click(); await p.waitForSelector(`[data-prs-merged="${X.id41}"] [data-prs-lags]`);
  ok(await row.locator('[data-prs-missed-not-needed="writer"]').count() === 1, 'Undo: writer may be missed again, the row lags again');
  await p.screenshot({ path: join(shots, 'missed-live-1440-light.png'), fullPage: true });
  // the merged tab: the open deploy pull request leaves writer behind; the brief lists it before going live
  await p.click('[data-prs-tab="merged"]'); await p.waitForSelector('[data-prs-ship="merged"]');
  const r42 = p.locator(`[data-prs-merged="${X.id42}"]`), dep = r42.locator(`[data-prs-missed-deploy="${X.cfg}#12"]`);
  ok(await dep.count() === 1 && /deploy PR deploy#12 leaves writer behind/.test(await dep.innerText()) && await r42.locator('[data-prs-missed="scheduler-b"]').count() === 0 && await r42.locator('[data-prs-lags]').count() === 0,
    'the merged row: deploy PR #12 leaves writer behind (flagged before it merges); scheduler-b is not (nothing #42 changed reaches it)', await r42.innerText());
  await r42.locator(`[data-prs-pick="${X.id42}"]`).check(); await p.click('[data-prs-brief]'); await p.waitForSelector('[data-prs-dialog="brief"] [data-prs-batch-text="1"]');
  const text = await p.locator('[data-prs-batch-text="1"]').innerText();
  ok(/Before going live:\n- \[May be missed\] writer \(production\) stays on an older tag/.test(text) && text.includes(`/blob/${gh.data.merge(X.p42)}/src/items.ts#L2`) && await p.locator('[data-prs-dialog="brief"] [data-prs-brief-op="missed"]').count() === 1, 'the brief\'s Before going live: writer, with the changed declaration pinned to the merge commit', text);
  await p.locator('[data-prs-dialog="brief"] [data-prs-close]').click();
  await ctx.close();
  // Traditional Chinese, and the four screenshots
  for (const [w, theme, lang] of [[1440, 'light', 'en'], [1440, 'dark', 'en'], [390, 'light', 'en'], [390, 'dark', 'zh-TW']]) {
    const o = await open(w, theme, lang); await o.p.goto(`${base}/#/prs`); await o.p.waitForSelector('[data-prs-page]:not([data-loading])');
    await o.p.click('[data-prs-tab="live"]'); await o.p.waitForSelector(`[data-prs-merged="${X.id41}"] [data-prs-missed="writer"]`);
    if (lang === 'zh-TW') ok(/可能漏掉：writer/.test(await o.p.locator(`[data-prs-merged="${X.id41}"] [data-prs-missed="writer"]`).innerText()) && /還有服務落後/.test(await o.p.locator(`[data-prs-lags="${X.id41}"]`).innerText()) && /不需要/.test(await o.p.locator('[data-prs-missed-not-needed="writer"]').innerText()), 'Traditional Chinese: 可能漏掉, 還有服務落後, 不需要');
    ok(await o.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${w} ${theme}: no sideways page scroll`);
    await o.p.screenshot({ path: join(shots, `missed-live-${w}-${theme}${lang === 'en' ? '' : `-${lang}`}.png`), fullPage: true });
    await o.ctx.close(); }
  ok(!writes().length, 'nothing written to GitHub', J(writes()));
  ok(!gh.unknown.length, 'every GitHub request was one the fixture knows', J(gh.unknown));
} catch (e) { ok(false, 'the suite ran to its end', String(e?.stack || e)); }
finally { await browser?.close().catch(() => {}); app.kill(); gh.stop(); }
function J(v) { return JSON.stringify(v); }
console.log(`\npr-watch-missed-ui: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
