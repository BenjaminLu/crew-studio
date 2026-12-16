import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// Pull requests (docs/units/pr-watch.md) in a browser: the real server on temporary data against the fictional GitHub
// (tests/lib/pr-watch-github.ts). The sidebar item and its count, adding and removing by address, the watch list folded into
// one summary chip and its menu, one issue chip per row, refresh on open, on the
// button and on the interval, the change mark (no read/unread), the columns and tabs, the detail dialog with the matched
// rule, the missing-approval menu (the drafted message, the review room, the report, Markdown), the proposal, a drag and a
// dependency edit, applying through the captain's card in the Inbox, drift and both of its actions, text from GitHub
// rendered as text, and screenshots at 1440 and 390, light and dark, in tests/out/pr-watch/.
//   bun tests/pr-watch-ui.mjs          (PLAYWRIGHT_MODULE may point at a playwright install)
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePort, waitUp, withSession } from './boot.mjs';
import { prWatchGitHub, fixtureSettings } from './lib/pr-watch-github.ts';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
let pass = 0, fail = 0; const ok = (v, n, e = '') => { console.log(`${v ? 'ok' : 'FAIL'} ${n} ${v ? '' : e}`); v ? pass++ : fail++; };

const gh = prWatchGitHub();
gh.data.find('northwind/mobile', 5).title = 'App checkout <img src=x onerror="window.__xss=1"> <b>retry</b>';
const root = join(import.meta.dir, '..'), port = await freePort(), base = `http://127.0.0.1:${port}`, data = mkdtempSync(join(tmpdir(), 'crew-prwatch-ui-'));
mkdirSync(join(data, 'fm', 'state'), { recursive: true });
process.env.CREW_SESSION_TOKEN = 'test-session';
const app = spawn('bun', ['src/server.ts'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CREW_DATA: data, CREW_PORT: String(port), CREW_CHAT_PROVIDER: 'stub', CREW_GH: '0', CREW_PR_WATCH: '', // CREW_GH=0 must not turn the list off; an exported CREW_PR_WATCH=0 is not inherited
  CREW_GITHUB_API: gh.origin, CREW_GITHUB_TOKEN: 'fixture-token', CREW_GH_NO_CLI: '1', CREW_PR_WATCH_INTERVAL_MS: '4000', CREW_RETRO_AUTO: '0', CREW_SESSION_TOKEN: 'test-session',
  CREW_FM_STATE: join(data, 'fm', 'state'), CREW_CLAUDE_BIN: '/nonexistent', CREW_CODEX_BIN: '/nonexistent', CREW_CODEX_MODEL: '', CODEX_HOME: join(data, 'codex-config'), CREW_TEAM_SEED: '0' } });
const shots = join(root, 'tests/out/pr-watch'); mkdirSync(shots, { recursive: true });
const api = async (path, body) => { const r = await fetch(`${base}${path}`, body === undefined ? { headers: { 'x-crew-session': 'test-session' } } : { method: 'POST', headers: { 'x-crew-session': 'test-session', 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
const users = () => gh.calls.filter((c) => c.path === '/user').length;
const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await new Promise((r) => setTimeout(r, 150)); } return !!(await f()); };
let browser;
try {
  await waitUp(base, app);
  ok((await fetch(`${base}/api/prs`, { headers: { 'x-crew-session': '' } })).status === 401, 'GET /api/prs without a session: 401');
  ok((await fetch(`${base}/api/prs/watch`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: JSON.stringify({ url: 'https://github.com/northwind/web-app' }) })).status === 403, 'a cross-site write is refused');
  browser = withSession(await chromium.launch({ headless: true }), base);
  const open = async (width, theme) => { const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme, permissions: ['clipboard-read', 'clipboard-write'] }); const p = await ctx.newPage();
    await p.addInitScript(([t]) => { try { localStorage.setItem('crew.theme', t); localStorage.setItem('crew.lang', 'en'); localStorage.setItem('crew.side', 'open'); localStorage.setItem('crew.chatOpen', '0'); } catch {} }, [theme]); return { ctx, p }; };
  const { ctx, p } = await open(1440, 'light');
  await p.goto(`${base}/#/board`); await p.waitForSelector('.nav-item[data-view="prs"]');
  const views = await p.locator('.nav .nav-item:visible').evaluateAll((es) => es.map((e) => e.dataset.view));
  ok(views.indexOf('prs') === views.indexOf('unfiled') + 1, 'Pull requests is a top-level sidebar item right after Unfiled', JSON.stringify(views));
  await p.click('.nav-item[data-view="prs"]'); await p.waitForSelector('[data-prs-page]:not([data-loading])');
  ok(await p.locator('[data-prs-empty]').isVisible(), 'empty at first: it says to paste an address');
  { const o = await open(1440, 'light'); let failing = true; await o.p.route(/\/api\/prs(\/refresh)?$/, (r) => failing ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }) : r.continue());
    await o.p.goto(`${base}/#/prs`); await o.p.waitForSelector('[data-prs-load-error]'); failing = false; await o.p.click('[data-prs-retry]'); await o.p.waitForSelector('[data-prs-page]:not([data-loading])');
    ok(await o.p.locator('[data-prs-empty]').isVisible(), 'opening #/prs directly loads it; a failed first load offers Try again, which loads the page'); await o.ctx.close(); }
  // adding by address
  await p.fill('#pwAdd', 'https://gitlab.com/northwind/web-app'); await p.press('#pwAdd', 'Enter');
  await p.waitForSelector('[data-prs-add-error]'); ok(/github\.com/.test(await p.locator('[data-prs-add-error]').innerText()), 'a non-GitHub address is refused with a message');
  for (const u of ['https://github.com/northwind/checkout-api', 'https://github.com/northwind/web-app', 'https://github.com/northwind/ledger', 'https://github.com/northwind/mobile/pull/5']) {
    await p.fill('#pwAdd', u); await p.press('#pwAdd', 'Enter'); await p.waitForFunction((u) => !document.querySelector('#pwAdd')?.value && !document.querySelector('[data-prs-add-error]'), u); }
  // the watch list is one summary chip; its menu lists every repository and the single pull request, each with its ×
  ok(await p.locator('[data-prs-repo], [data-prs-single]').count() === 0 && /^3 repos · \d with open PRs · 1 PR/.test(await p.locator('[data-prs-repos]').innerText()) && !!(await p.locator('[data-prs-repos]').getAttribute('title')),
    'the watched repositories fold into one summary chip (with a tooltip), none listed inline', await p.locator('[data-prs-repos]').innerText());
  await p.click('[data-prs-repos]'); await p.waitForSelector('[data-prs-repo-menu]');
  ok(await p.locator('[data-prs-repo-menu] [data-prs-repo]').count() === 3 && await p.locator('[data-prs-repo-menu] [data-prs-single="northwind/mobile#5"]').count() === 1
    && await p.locator('[data-prs-repo-menu] [data-prs-unwatch-repo]').count() === 3 && await p.locator('[data-prs-repo-menu] [data-prs-unwatch-pr="northwind/mobile#5"]').count() === 1
    && await p.locator('[data-prs-repo-menu] [data-prs-repo] a[href="https://github.com/northwind/ledger"]').count() === 1, 'its menu lists the three repositories and the single pull request, each linked with its ×');
  await p.keyboard.press('Escape'); await p.waitForSelector('[data-prs-repo-menu]', { state: 'detached' });
  // before any setting: evidence asks to be set up (offering who commented), environments are the repository's own
  await p.click('[data-prs-refresh]'); await p.waitForFunction(() => document.querySelectorAll('[data-prs-row]').length === 12, null, { timeout: 20000 });
  ok(await p.locator('[data-prs-row="northwind/checkout-api#17"] [data-prs-env-auto="staging"].on').count() === 1, 'no environments set: the GitHub environment whose latest deployment contains the head is on');
  ok(await p.locator('[data-prs-ev-setup]').count() === 12, 'no evidence source set: every row offers Set up, not a blank');
  await p.locator('[data-prs-row="northwind/checkout-api#17"] [data-prs-ev-setup]').click(); await p.waitForSelector('[data-prs-suggest-account="qa-lin"]');
  await p.click('[data-prs-suggest-account="qa-lin"]');
  ok(await p.locator('[data-prs-set="accounts"]').inputValue() === 'qa-lin' && await p.locator('[data-prs-suggest-account="qa-lin"]').count() === 0, 'Set up opens the settings; a suggested account is added with one click');
  await p.getByRole('button', { name: 'Cancel' }).click(); await p.waitForSelector('[data-prs-set="accounts"]', { state: 'detached' });
  { const firstIs17 = await p.evaluate(() => !!document.querySelector('[data-prs-ev-setup]')?.closest('[data-prs-row="northwind/checkout-api#17"]'));
    await p.locator('[data-prs-row="northwind/checkout-api#17"] [data-prs-ev-setup]').focus(); await p.keyboard.press('Enter'); await p.waitForSelector('[data-prs-set="accounts"]');
    await p.evaluate(() => window.crewPrs.reload()); await p.waitForTimeout(500); await p.keyboard.press('Escape'); await p.waitForSelector('[data-prs-set="accounts"]', { state: 'detached' });
    ok(!firstIs17 && await p.evaluate(() => !!document.activeElement?.closest('[data-prs-row="northwind/checkout-api#17"]') && document.activeElement?.hasAttribute('data-prs-ev-setup')), 'closing settings after a live update focuses the Set up of the row that opened it, not the first one alike', await p.evaluate(() => document.activeElement?.closest('[data-prs-row]')?.dataset.prsRow)); }
  ok((await api('/api/prs/settings', { settings: fixtureSettings })).status === 200, 'settings saved (evidence source, required reviewer, four environments, groups)');
  await p.click('[data-prs-refresh]'); await p.waitForFunction(() => document.querySelectorAll('[data-prs-row]').length === 12, null, { timeout: 20000 });
  // twelve rows may already be on screen from before the settings: wait for the read that uses them (the evidence source)
  await p.waitForSelector(`[data-prs-row="northwind/checkout-api#16"] [data-prs-next="failed"]`, { timeout: 20000 }).catch(() => {});
  ok(await p.locator('[data-prs-row]').count() === 12, 'the refresh button reads GitHub: twelve rows');
  const cols = await p.locator('.pw-row.h [role="columnheader"]').allInnerTexts();
  ok(JSON.stringify(cols.slice(1)) === JSON.stringify(['#', 'Pull request', 'Next step · waits on', 'Missing', 'CI', 'Depends on', 'Test evidence', 'Environments', 'Reviews', 'Issues', 'Group']), 'the columns, in order', JSON.stringify(cols));
  const next = async (id) => p.locator(`[data-prs-row="${id}"] [data-prs-next]`).getAttribute('data-prs-next');
  ok(await next('northwind/checkout-api#16') === 'failed' && await next('northwind/checkout-api#19') === 'ready' && await next('northwind/checkout-api#11') === 'draft', 'the next step per row (failed evidence is a fix, never ready)', JSON.stringify([await next('northwind/checkout-api#16'), await next('northwind/checkout-api#19'), await next('northwind/checkout-api#11'), await next('northwind/checkout-api#17')]));
  ok((await p.locator('[data-prs-row="northwind/checkout-api#17"] [data-prs-next]').innerText()).startsWith('Test only the change since '), 'evidence for an older head: test only the change since');
  ok(await p.locator('#navPrs').innerText() === '3', 'the sidebar count: rows waiting on approval or ready to merge', await p.locator('#navPrs').innerText());
  const tab = async (k) => (await p.locator(`[data-prs-tab="${k}"] .tb-count`).innerText()).trim();
  ok(await tab('all') === '12' && await tab('approve') === '2' && await tab('merge') === '1' && await tab('fix') === '2' && await tab('test') === '3' && await tab('hold') === '1' && await tab('dependency') === '1', 'tab counts by next-step kind', JSON.stringify(await Promise.all(['all', 'approve', 'test', 'fix', 'dependency', 'merge', 'hold'].map(tab))));
  await p.click('[data-prs-tab="approve"]'); ok(await p.locator('[data-prs-row]').count() === 2, 'a tab filters the rows'); await p.click('[data-prs-tab="all"]');
  // merged pull requests, followed until production: their own two tabs, after a separator, marked new
  ok(await tab('merged') === '2' && await tab('live') === '1' && await p.locator('.pw-sep + [data-prs-tab="merged"] .pw-new').count() === 1, 'the merged and live tabs count the merged pull requests, after a separator, marked new');
  await p.click('[data-prs-tab="merged"]'); await p.waitForSelector('[data-prs-ship="merged"]');
  const shipCols = await p.locator('[data-prs-ship] .pw-row.h [role="columnheader"]').allInnerTexts();
  ok(JSON.stringify(shipCols.slice(1)) === JSON.stringify(['#', 'Pull request', 'Going live · waits on', 'Merged', 'Deploy unit', 'Environments', 'Before going live']), 'the merged tab\'s columns', JSON.stringify(shipCols));
  ok(JSON.stringify(await p.locator('[data-prs-merged="northwind/checkout-api#21"] .pw-env.on').allInnerTexts()) === '["staging"]' && /waits on prod/.test(await p.locator('[data-prs-merged="northwind/checkout-api#21"] .pw-next small').first().innerText())
    && /^Waiting to go live · 2 d$/.test(await p.locator('[data-prs-merged="northwind/checkout-api#21"] [data-prs-ship-next]').innerText()), 'a merged row: on staging (it has the merge commit), waiting on prod for 2 days');
  ok(await p.locator('[data-prs-merged="northwind/checkout-api#22"] [data-prs-ship-deps]').innerText() === 'depends on #21' && await p.locator('[data-prs-merged="northwind/checkout-api#21"] .mono').first().innerText() === gh.data.merge(gh.data.find('northwind/checkout-api', 21)).slice(0, 7), 'the merge commit and the dependency show on the row');
  ok(await p.locator('[data-prs-ship-foot]').isVisible() && await p.locator('[data-prs-row]').count() === 0, 'the merged tab shows only merged rows, with its own note');
  ok(JSON.stringify(await p.locator('[data-prs-ops="northwind/checkout-api#21"] [data-prs-op]').evaluateAll((es) => es.map((e) => e.dataset.prsOp))) === '["secret","metric","alert","rollout"]' && await p.locator('[data-prs-ops="northwind/checkout-api#22"] [data-prs-op="migration"]').count() === 1, 'the before-going-live badges: a secret, a new metric and its alert suggestion, the body\'s rollout text; a migration');
  ok(await p.locator('[data-prs-brief]').isDisabled(), 'the brief button waits for a selection');
  await p.check('[data-prs-pick="northwind/checkout-api#22"]'); ok(/\(1\)/.test(await p.locator('[data-prs-brief]').innerText()), 'ticking a row counts it on the button');
  await p.screenshot({ path: join(shots, 'merged-1440-light.png'), fullPage: true });
  await p.click('[data-prs-brief]'); await p.waitForSelector('[data-prs-dialog="brief"]');
  ok(await p.evaluate(() => document.activeElement?.dataset?.prsBatchCopy === '1' && document.querySelector('[data-prs-batch="1"]').getBoundingClientRect().top < innerHeight), 'the brief opens at batch 1 (its Copy has the focus), not scrolled to the bottom');
  { const r = await p.locator('[data-prs-batch="1"] [data-prs-brief-op="metric"]').evaluate((e) => { const [b, t, a] = [...e.children].map((c) => c.getBoundingClientRect()); return Math.abs(b.top - t.top) < 6 && Math.abs(a.top - t.top) < 6; }); ok(r, 'an alert suggestion item: tag, text and source on one line'); }
  const b1 = await p.locator('[data-prs-batch-text="1"]').innerText(), b2 = await p.locator('[data-prs-batch-text="2"]').innerText();
  ok(/^Please open a deploy pull request following the team's rules \(batch 1 of 2; batch 2 opens only after this one runs in production\)/.test(b1) && b1.includes('- image: registry.example/checkout:') && b1.includes('+ image: registry.example/checkout:v1.3.0') && b1.includes('#21 was added: #22 depends on it'), 'batch 1: its order line, the image line old → new, and why 21 was added', b1);
  ok(/\(batch 2 of 2; open it after batch 1 runs in production\. #22 depends on #21\)/.test(b2) && b2.includes('- image: registry.example/checkout:v1.3.0\n+ image: registry.example/checkout:v1.4.0') && /\[DB migration\] New migration migrations\/0042_orders_cas\.sql/.test(b2), 'batch 2: waits on batch 1 and names the dependency; starts from batch 1\'s tag; its migration', b2);
  ok(/\[Alert suggestion\] The diff adds metric trades_rejected_total\{reason\} \(counter, each label set appears only on its first increment\)\. Suggested: sum by \(reason\) \(increase\(trades_rejected_total\{job="checkout-api"\}\[5m\]\)\) > 0; for 0m; noData = Alerting; also up\{job="checkout-api"\} == 0/.test(b1) && b1.includes('[PR text] 「Set LIMITS_SECRET in production before the new image starts.」'), 'the alert suggestion (stated as a suggestion) and the body\'s rollout text quoted', b1);
  ok(await p.locator('[data-prs-batch="1"] [data-prs-brief-op] a').count() === 3 && /depends on northwind\/checkout-api#21: it was added to batch 1/.test(await p.locator('[data-prs-brief-warn]').innerText()), 'every item links to where it came from; the dialog says what it added');
  await p.click('[data-prs-batch-copy="2"]'); ok((await p.evaluate(() => navigator.clipboard.readText())).startsWith('Please open a deploy pull request following the team\'s rules (batch 2 of 2'), 'each batch copies on its own');
  await p.screenshot({ path: join(shots, 'brief-1440-light.png'), fullPage: true });
  await p.selectOption('[data-prs-brief-lang]', 'zh-CN'); ok((await p.locator('[data-prs-batch-text="1"]').innerText()).startsWith('请照团队规范开一个部署 PR（第 1/2 批'), 'the brief in Simplified Chinese', (await p.locator('[data-prs-batch-text="1"]').innerText()).slice(0, 60));
  await p.screenshot({ path: join(shots, 'brief-1440-light-zh-cn.png'), fullPage: true });
  await p.getByRole('button', { name: 'Done' }).click(); await p.waitForSelector('[data-prs-dialog="brief"]', { state: 'detached' });
  // no production environment reads the tag from a file: the text carries a neutral note, the dialog one action that
  // opens the settings with that environment begun; saving it opens the brief again with the line
  { const envs = fixtureSettings.environments.filter((e) => !e.production).concat([{ name: 'canary', production: false, repos: [], detect: { kind: 'file', repository: 'northwind/infra', path: 'deploy/canary.yaml', template: 'image: registry.example/checkout:{tag}' } }]);
    ok((await api('/api/prs/settings', { settings: { ...fixtureSettings, environments: envs } })).status === 200, 'settings without a production environment saved');
    await p.evaluate(() => window.crewPrs.reload()); await p.waitForSelector('[data-prs-pick="northwind/checkout-api#22"]');
    if (!(await p.isChecked('[data-prs-pick="northwind/checkout-api#22"]'))) await p.check('[data-prs-pick="northwind/checkout-api#22"]');
    await p.click('[data-prs-brief]'); await p.waitForSelector('[data-prs-dialog="brief"] [data-prs-brief-setprod="northwind/checkout-api"]');
    const t1 = await p.locator('[data-prs-batch-text="1"]').innerText();
    ok(t1.includes('northwind/checkout-api · image tag: not tracked (no production environment reads it from a file)') && !/write this|by hand|^\{/m.test(t1), 'the text has a neutral note, no instruction to the reader', t1);
    await p.click('[data-prs-batch-copy="1"]'); { const c = await p.evaluate(() => navigator.clipboard.readText()); ok(c === t1 && !/Set up production/.test(c), 'the copied text is the note, without the button'); }
    ok(await p.locator('[data-prs-batch="1"] [data-prs-setprod="northwind/checkout-api"]').innerText() === 'Set up production' && await p.locator('[data-prs-batch="1"] .pw-setprod-ic[title]').count() === 1, 'beside it one action, Set up production, the reason on its icon');
    await p.screenshot({ path: join(shots, 'brief-setprod-1440-light.png'), fullPage: true });
    await p.selectOption('[data-prs-brief-lang]', 'zh-TW'); ok((await p.locator('[data-prs-batch-text="1"]').innerText()).includes('northwind/checkout-api · image tag：未追蹤（沒有 production 環境從檔案讀它）') && !(await p.locator('[data-prs-batch-text="1"]').innerText()).includes('這一行請自己寫'), 'the note in Chinese, without the old placeholder');
    await p.click('[data-prs-batch="1"] [data-prs-setprod="northwind/checkout-api"]'); await p.waitForSelector('[data-prs-dialog="settings"] [data-prs-env-new]');
    await p.keyboard.press('Escape'); await p.waitForSelector('[data-prs-dialog="brief"] [data-prs-brief-setprod="northwind/checkout-api"]');
    ok(await p.locator('[data-prs-dialog="settings"]').count() === 0 && (await p.locator('[data-prs-batch-text="1"]').innerText()).includes('image tag：未追蹤'), 'closing the settings without saving goes back to the brief, in its language');
    await p.click('[data-prs-batch="1"] [data-prs-setprod="northwind/checkout-api"]'); await p.waitForSelector('[data-prs-dialog="settings"] [data-prs-env-new]');
    const row = p.locator('[data-prs-env-new]');
    ok(await row.locator('.pw-check input[type=checkbox]').isChecked() && await row.locator('select').inputValue() === 'file' && await row.getByLabel('Repositories').inputValue() === 'northwind/checkout-api' && await row.getByLabel('Environment name').inputValue() === 'production', 'the settings open with a production environment begun: an image tag in a file, for this repository');
    ok(await row.locator('[data-prs-env-field="repository"]').inputValue() === '' && await p.evaluate(() => document.activeElement?.dataset?.prsEnvField === 'repository') && await row.locator('[data-prs-env-suggest-repo="northwind/infra"]').count() === 1, 'the file repository is left empty with the focus, another environment\'s offered as a suggestion');
    await p.screenshot({ path: join(shots, 'brief-setprod-settings-1440-light.png'), fullPage: true });
    await row.locator('[data-prs-env-suggest-repo="northwind/infra"]').click();
    ok(await row.locator('[data-prs-env-field="repository"]').inputValue() === 'northwind/infra' && await p.evaluate(() => document.activeElement?.dataset?.prsEnvField === 'path'), 'the suggestion fills the repository only when picked; the focus moves to the path');
    await row.getByLabel('Environment name').fill('prod'); await row.locator('[data-prs-env-field="path"]').fill('deploy/prod.yaml'); await row.locator('[data-prs-env-field="template"]').fill('image: registry.example/checkout:{tag}');
    await p.click('[data-prs-settings-save]'); await p.waitForSelector('[data-prs-dialog="brief"] [data-prs-batch-text="1"]');
    const t2 = await p.locator('[data-prs-batch-text="1"]').innerText();
    ok(t2.includes('northwind/infra · deploy/prod.yaml') && t2.includes('+ image: registry.example/checkout:v1.3.0') && await p.locator('[data-prs-brief-setprod]').count() === 0 && t2.startsWith('請照團隊規範'), 'saved: the brief opens again, in its language, with the image line old → new and no action left', t2);
    await p.getByRole('button', { name: 'Done' }).click(); await p.waitForSelector('[data-prs-dialog="brief"]', { state: 'detached' });
    ok((await api('/api/prs/settings', { settings: fixtureSettings })).status === 200, 'the fixture settings back'); await p.evaluate(() => window.crewPrs.reload()); }
  await p.click('[data-prs-tab="live"]'); await p.waitForSelector('[data-prs-ship="live"]');
  ok(await p.locator('[data-prs-merged]').count() === 1 && await p.locator('[data-prs-merged="northwind/checkout-api#23"] [data-prs-ship-next]').innerText() === 'In production' && /hidden in 14 d/.test(await p.locator('[data-prs-merged="northwind/checkout-api#23"] .pw-next small').first().innerText()), 'the live tab: in production, hidden 14 days later');
  await p.click('[data-prs-md]'); ok((await p.evaluate(() => navigator.clipboard.readText())).includes('[northwind/checkout-api#23]'), 'Copy as Markdown on the live tab copies its rows');
  await p.screenshot({ path: join(shots, 'live-1440-light.png'), fullPage: true });
  // marked in production by hand: one row from its button, undone on Live, then the ticked rows at once
  ok(await p.locator('[data-prs-undo-live]').count() === 0 && await p.locator('[data-prs-manual]').count() === 0, 'a row production shows on its own has no hand mark and no Undo');
  await p.click('[data-prs-tab="merged"]'); await p.waitForSelector('[data-prs-ship="merged"]');
  ok(await p.locator('[data-prs-mark-live]').count() === 2 && await p.locator('[data-prs-mark-live="northwind/checkout-api#21"]').innerText() === 'Mark in production', 'each merged row offers Mark in production');
  await p.click('[data-prs-mark-live="northwind/checkout-api#21"]'); await p.waitForSelector('[data-prs-merged="northwind/checkout-api#21"]', { state: 'detached' });
  ok(await tab('merged') === '1' && await tab('live') === '2', 'the marked row leaves Merged, not live and counts on Live', JSON.stringify([await tab('merged'), await tab('live')]));
  await p.click('[data-prs-tab="live"]'); await p.waitForSelector('[data-prs-manual="northwind/checkout-api#21"]');
  ok(/^Marked by hand · \d+-\d\d$/.test(await p.locator('[data-prs-manual="northwind/checkout-api#21"]').innerText()) && await p.locator('[data-prs-merged="northwind/checkout-api#21"] [data-prs-ship-next]').innerText() === 'In production'
    && /hidden in 14 d/.test(await p.locator('[data-prs-merged="northwind/checkout-api#21"] .pw-next small').first().innerText()), 'on Live the row carries the hand mark with its day, hidden 14 days after the mark');
  ok(await p.locator('[data-prs-undo-live]').count() === 1 && await p.locator('[data-prs-undo-live="northwind/checkout-api#21"]').innerText() === 'Undo', 'only the row marked by hand has Undo');
  await p.screenshot({ path: join(shots, 'live-manual-1440-light.png'), fullPage: true });
  await p.click('[data-prs-undo-live="northwind/checkout-api#21"]'); await p.waitForSelector('[data-prs-merged="northwind/checkout-api#21"]', { state: 'detached' });
  await p.click('[data-prs-tab="merged"]'); await p.waitForSelector('[data-prs-merged="northwind/checkout-api#21"] [data-prs-mark-live]');
  ok(await tab('merged') === '2' && await tab('live') === '1', 'Undo puts it back on Merged, not live');
  if (await p.isChecked('[data-prs-pick="northwind/checkout-api#22"]')) await p.uncheck('[data-prs-pick="northwind/checkout-api#22"]'); // ticked for the brief above
  ok(await p.locator('[data-prs-mark-picked]').isDisabled(), 'Mark in production for the ticked rows waits for a selection');
  await p.check('[data-prs-pick="northwind/checkout-api#22"]'); await p.check('[data-prs-pick="northwind/checkout-api#21"]');
  ok(await p.locator('[data-prs-mark-picked]').innerText() === 'Mark in production (2)', 'the button counts the ticked rows', await p.locator('[data-prs-mark-picked]').innerText());
  await p.click('[data-prs-mark-picked]'); await p.waitForSelector('[data-prs-ship="merged"] [data-prs-empty]');
  ok(await tab('merged') === '0' && await tab('live') === '3' && Object.keys((await api('/api/prs')).body.merged.filter((r) => r.ship.manual)).length === 2, 'both ticked rows move to Live in one action');
  for (const id of ['northwind/checkout-api#21', 'northwind/checkout-api#22']) await api('/api/prs/ship/undo', { pr: id });
  await p.evaluate(() => window.crewPrs.reload()); await p.waitForSelector('[data-prs-merged="northwind/checkout-api#21"]');
  await p.click('[data-prs-tab="live"]'); await p.waitForSelector('[data-prs-ship="live"]');
  // × on a merged row drops it like an open row's: recorded as excluded, and the restore chip brings it back
  await p.hover('[data-prs-merged="northwind/checkout-api#23"]'); await p.click('[data-prs-drop="northwind/checkout-api#23"]');
  await p.waitForSelector('[data-prs-restore]');
  ok(await p.locator('[data-prs-merged="northwind/checkout-api#23"]').count() === 0 && /excluded 1/.test(await p.locator('[data-prs-restore]').innerText()) && (await api('/api/prs')).body.watch.excluded.includes('northwind/checkout-api#23'), 'the × on a merged row drops it and records it as excluded');
  await p.click('[data-prs-restore]'); await p.waitForSelector('[data-prs-restore]', { state: 'detached' });
  ok(await p.waitForSelector('[data-prs-merged="northwind/checkout-api#23"]', { timeout: 20000 }).then(() => true, () => false), 'restore brings the merged row back');
  await p.click('[data-prs-tab="all"]');
  // text from GitHub is text
  ok(await p.evaluate(() => window.__xss === undefined && !document.querySelector('[data-prs-row="northwind/mobile#5"] img')) && (await p.locator('[data-prs-row="northwind/mobile#5"] .pw-title').innerText()).includes('<img src=x'), 'a title with HTML is shown as text, never run');
  { const one = p.locator('[data-prs-row="northwind/checkout-api#12"] .pw-iss [data-prs-issues="1"]');
    ok(await one.count() === 1 && (await one.innerText()).trim() === 'platform-issues#7' && await one.getAttribute('href') === 'https://github.com/northwind/platform-issues/issues/7' && /outside the watched repositories/.test(await one.getAttribute('title')) && await one.evaluate((e) => e.classList.contains('pw-dashed')),
      'a row with one issue shows that issue as its one chip; outside the watched repositories it is dashed, said in its tooltip', await one.innerText()); }
  ok(await p.locator('[data-prs-row="northwind/mobile#5"] .badge', { hasText: 'single' }).count() === 1, 'the single pull request is marked single');
  // a row with two issues: one chip with the issue icon and the count; the titles are in its tooltip and in the dialog
  { const cell = p.locator('[data-prs-row="northwind/checkout-api#19"] .pw-iss');
    ok(await cell.locator('.pw-iss1').count() === 1 && await cell.locator('a').count() === 0 && (await cell.locator('[data-prs-issues="2"]').innerText()).trim() === '2' && await cell.locator('[data-prs-issues="2"] svg').count() === 1
      && /Retries hammer the API/.test(await cell.locator('[data-prs-issues="2"]').getAttribute('title')) && /2 linked issues/.test(await cell.locator('[data-prs-issues="2"]').getAttribute('aria-label')), 'a row with two issues shows one chip: the issue icon and 2, titles in its tooltip', await cell.innerText());
    await cell.locator('[data-prs-issues="2"]').click(); await p.waitForSelector('[data-prs-dialog="detail"]');
    const d = p.locator('[data-prs-dialog="detail"]');
    ok(await d.locator('[data-prs-issue]').count() === 2 && /Retries hammer the API/.test(await d.locator('[data-prs-issue="northwind/web-app#2"]').innerText()) && /Capture retries double-charge \(external, read only\)/.test(await d.locator('[data-prs-issue="northwind/platform-issues#7"]').innerText()),
      'the chip opens the dialog, which lists every issue with its title, state and external mark', await d.locator('[data-prs-issue]').allInnerTexts().then((x) => x.join(' | ')));
    await p.keyboard.press('Escape'); await p.waitForSelector('[data-prs-dialog="detail"]', { state: 'detached' }); }
  // after the read: repositories with open pull requests first, most first, none dimmed
  await p.click('[data-prs-repos]'); await p.waitForSelector('[data-prs-repo-menu]');
  { const order = await p.locator('[data-prs-repo-menu] [data-prs-repo]').evaluateAll((es) => es.map((e) => [e.dataset.prsRepo, Number(e.dataset.count), e.classList.contains('zero')]));
    ok(order[0][0] === 'northwind/checkout-api' && order.every((x, i) => !i || order[i - 1][1] >= x[1]) && order.every((x) => !x[2]) && /3 with open PRs/.test(await p.locator('[data-prs-repos]').innerText()), 'the menu lists repositories with open pull requests first, most first; none dimmed', JSON.stringify(order)); }
  await p.keyboard.press('Escape'); await p.waitForSelector('[data-prs-repo-menu]', { state: 'detached' });
  ok(await p.locator('[data-prs-row="northwind/checkout-api#19"] [data-prs-ci="SUCCESS"]').count() === 1 && await p.locator('[data-prs-row="northwind/web-app#30"] [data-prs-ci="FAILURE"]').count() === 1, 'the CI column: passing and failing heads');
  ok(await p.locator('[data-prs-row="northwind/checkout-api#18"] [data-prs-approval-group="@northwind/release"].bad').count() === 1 && await p.locator('[data-prs-row="northwind/checkout-api#19"] [data-prs-approval-group="@northwind/release"].ok').count() === 1, 'a required team shows ✕ until a member approves, then ✓');
  ok(await p.locator('[data-prs-row="northwind/checkout-api#19"] .pw-unreg').count() === 1, 'a repository that is not a registered project gets the grey mark');
  ok(!(await p.locator('text=/mark as read|\\bunread\\b/i').count()), 'no read/unread state anywhere');
  // the detail dialog
  await p.click('[data-prs-row="northwind/checkout-api#16"] .pw-title'); await p.waitForSelector('[data-prs-dialog="detail"]');
  ok(await p.locator('[data-prs-rules] li.hit').getAttribute('data-rule') === 'failed' && (await p.locator('[data-prs-dialog="detail"]').innerText()).includes('Fee lookup'), 'a row opens its detail: the matched rule highlighted');
  ok(await p.locator('[data-prs-dialog="detail"] a').first().evaluate((a) => getComputedStyle(a).textDecorationLine) === 'none' && !(await p.locator('.pw-dtitle a').innerText()).includes('Fee lookup'), 'links in the dialog use Studio\'s link style; the title is text');
  await p.screenshot({ path: join(shots, 'detail-1440-light.png') }); await p.keyboard.press('Escape');
  // the missing-approval menu
  await p.click('[data-prs-cta="northwind/checkout-api#18"]'); await p.waitForSelector('[data-prs-menu]');
  await p.click('[data-prs-action="ask"]'); await p.waitForSelector('[data-prs-dialog="ask"]');
  const msg = await p.locator('[data-prs-message]').inputValue();
  ok(msg.includes('northwind/checkout-api#18') && msg.includes('@dana') && msg.includes('release') && msg.includes('https://github.com/northwind/checkout-api/pull/18'), 'Ask for review drafts a message naming the missing people', msg);
  ok(await p.locator('[data-prs-send]').isDisabled() && /connector/.test(await p.locator('[data-prs-connector]').innerText()), 'Send via connector is disabled, with the reason');
  await p.click('[data-prs-copy]'); ok((await p.evaluate(() => navigator.clipboard.readText())).includes('@dana'), 'Copy puts the message on the clipboard');
  await p.route('**/api/review-room/open-pr', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'PR-x', room: {}, href: '#/room/PR-x' }) }));
  let asked = null; p.on('request', (r) => { if (r.url().endsWith('/api/review-room/open-pr')) asked = r.postDataJSON(); });
  await p.click('[data-prs-cta="northwind/checkout-api#18"]'); await p.click('[data-prs-action="room"]'); await until(() => p.url().includes('#/room/PR-x'), 5000);
  ok(asked?.url === 'https://github.com/northwind/checkout-api/pull/18' && p.url().endsWith('#/room/PR-x'), 'Open in the review room asks the review room for that pull request and opens it', JSON.stringify(asked));
  await p.unroute('**/api/review-room/open-pr'); await p.goto(`${base}/#/prs`); await p.waitForSelector('[data-prs-row]');
  await p.click('[data-prs-cta="northwind/checkout-api#18"]'); await p.click('[data-prs-action="report"]'); await p.waitForSelector('[data-prs-dialog="report"]');
  await p.click('[data-prs-report-copy]'); const rep = await p.evaluate(() => navigator.clipboard.readText());
  ok(rep.startsWith('# Handoff: northwind/checkout-api#18') && rep.includes('| # | Pull request |'), 'the handoff report is copied as Markdown (its Task is a follow-up)', rep.slice(0, 200));
  await p.click('[data-prs-md]'); const md = await p.evaluate(() => navigator.clipboard.readText());
  ok(md.split('\n').length === 14 && md.includes('[northwind/checkout-api#19](https://github.com/northwind/checkout-api/pull/19)'), 'Copy as Markdown (the toolbar): the visible rows');
  await p.click('[data-prs-cta="northwind/checkout-api#18"]'); await p.click('[data-prs-action="md"]'); const md1 = await p.evaluate(() => navigator.clipboard.readText());
  ok(md1.split('\n').length === 3 && md1.includes('northwind/checkout-api#18') && !md1.includes('checkout-api#19'), 'the row menu copies only that row', md1);
  ok(await p.locator('body > .toast').count() === 1, 'one toast at a time: a new one replaces the last', String(await p.locator('body > .toast').count()));
  await p.click('[data-prs-cta="northwind/checkout-api#12"]'); await p.click('[data-prs-action="report"]'); await p.click('[data-prs-report-copy]'); const rep12 = await p.evaluate(() => navigator.clipboard.readText());
  ok(rep12.includes('https://github.com/northwind/platform-issues/issues/7') && !rep12.includes('Capture retries double-charge'), 'copied text leaves out the title of an issue outside the watched repositories (the link stays)', rep12);
  ok(/@northwind\/finance/.test(await p.locator('[data-prs-row="northwind/ledger#40"] .pw-next small').innerText()), 'branch protection that needs admin: the row still says who it waits on, from the ruleset');
  const cta = await p.locator('[data-prs-cta="northwind/checkout-api#18"]').evaluate((e) => ({ h: e.getBoundingClientRect().height, t: e.getAttribute('title'), text: e.innerText }));
  ok(cta.h < 44 && cta.t === '1 more approval · @dana · @northwind/release' && cta.text.replace(/\s+/g, ' ').includes('+1 · @dana · @release') && !/missing|more approval/.test(cta.text), 'the missing-approval button shows the count and the names (at most two lines), teams written one way', JSON.stringify(cta));
  await p.click('[data-prs-cta="northwind/checkout-api#18"]'); const exp = await p.locator('[data-prs-cta="northwind/checkout-api#18"]').getAttribute('aria-expanded'); await p.keyboard.press('Escape');
  ok(exp === 'true' && await p.locator('[data-prs-cta="northwind/checkout-api#18"]').getAttribute('aria-expanded') === 'false' && await p.locator('[data-prs-cta][aria-haspopup]').count() === 0, 'the missing-approval button says whether its actions are open (aria-expanded), no popup role it does not have', JSON.stringify([exp, await p.locator('[data-prs-cta="northwind/checkout-api#18"]').getAttribute('aria-expanded'), await p.locator('[data-prs-cta][aria-haspopup]').count()]));
  await p.click('[data-prs-cta="northwind/checkout-api#18"]'); await p.waitForSelector('[data-prs-menu]'); await p.click('[data-prs-cta="northwind/checkout-api#18"]');
  ok(await p.locator('[data-prs-menu]').count() === 0 && await p.locator('[data-prs-cta="northwind/checkout-api#18"]').getAttribute('aria-expanded') === 'false', 'a second click on the missing-approval button closes its menu instead of reopening it');
  ok((await p.locator('[data-prs-cta="northwind/web-app#30"] .pw-ctat').innerText()) === '+1 approval', 'a missing count with no names reads "+1 approval"', await p.locator('[data-prs-cta="northwind/web-app#30"] .pw-ctat').innerText());
  ok((await p.locator('[data-prs-row="northwind/checkout-api#16"] [data-prs-next]').innerText()) === 'Fix the failing tests', 'next-step words follow one pattern');
  gh.knobs.reviewsFail = 16; await p.click('[data-prs-refresh]');
  await p.waitForFunction(() => document.querySelector('[data-prs-row="northwind/checkout-api#16"] [data-prs-next]')?.dataset.prsNext === 'unread', null, { timeout: 20000 }).catch(() => {});
  const held = await p.locator('[data-prs-row="northwind/checkout-api#16"] [data-prs-next]').innerText();
  ok(/^On hold: not all reviews or comments read/.test(held) && !/Ready/.test(held), 'a row held because its reviews could not be read says on hold, never ready', held);
  gh.knobs.reviewsFail = null; await p.click('[data-prs-refresh]');
  await p.waitForFunction(() => document.querySelector('[data-prs-row="northwind/checkout-api#16"] [data-prs-next]')?.dataset.prsNext === 'failed', null, { timeout: 20000 });
  { const spill = await p.evaluate(() => [...document.querySelectorAll('[data-prs-row] .pw-next')].flatMap((c) => { const r = { right: Math.min(c.getBoundingClientRect().right, c.nextElementSibling.getBoundingClientRect().left) }; return [c, ...c.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > r.right + 1 || e.scrollWidth > e.clientWidth + 1).map((e) => `${c.closest('[data-prs-row]').dataset.prsRow}: ${e.textContent.slice(0, 30)}`); }));
    ok(!spill.length, 'at 1440 the next step and its card button stay inside their column (never under Missing)', JSON.stringify(spill)); }
  const fit = await p.evaluate(() => { const t = document.querySelector('[data-prs-table]'); return { sw: t.scrollWidth, cw: t.clientWidth }; });
  ok(fit.sw <= fit.cw + 1, 'at 1440 with the sidebar open all twelve columns fit without scrolling', JSON.stringify(fit));
  ok(await p.locator('[data-prs-tab][role="tab"], [data-prs-tab][aria-selected]').count() === 0 && await p.locator('[data-prs-tab="all"]').getAttribute('aria-pressed') === 'true' && await p.locator('[data-prs-page] [role="tablist"], [data-prs-page] [role="tab"], .pw-menu [role="menuitem"], .pw-menu[role="menu"]').count() === 0, 'filters are pressed buttons (no tab or menu roles without their keys)');
  await p.focus('[data-prs-row="northwind/checkout-api#13"]'); await p.evaluate(() => window.crewPrs.reload()); await p.waitForTimeout(400);
  ok(await p.evaluate(() => document.activeElement?.dataset?.prsRow) === 'northwind/checkout-api#13', 'a live update gives the keyboard focus back to the row that had it');
  await p.press('[data-prs-row="northwind/checkout-api#13"]', 'Enter'); await p.waitForSelector('[data-prs-dialog="detail"]');
  await p.evaluate(() => window.crewPrs.reload()); await p.waitForTimeout(500); await p.keyboard.press('Escape');
  ok(await p.locator('[data-prs-dialog]').count() === 0 && await p.evaluate(() => document.activeElement?.dataset?.prsRow) === 'northwind/checkout-api#13', 'closing a dialog after a live update gives the focus back to the row that opened it (the new one)', await p.evaluate(() => document.activeElement?.outerHTML?.slice(0, 80)));
  await p.fill('#pwAdd', 'https://github.com/northwind/not-sent-yet'); await p.click('[data-prs-tab="approve"]'); await p.click('[data-prs-refresh]'); await p.waitForTimeout(600);
  ok(await p.inputValue('#pwAdd') === 'https://github.com/northwind/not-sent-yet', 'an address typed but not sent survives a filter, a refresh and the redraw they cause', await p.inputValue('#pwAdd'));
  await p.fill('#pwAdd', ''); await p.click('[data-prs-tab="all"]');
  // the proposal, a drag and a dependency edit
  ok(await p.locator('[data-prs-proposed-dep="northwind/checkout-api#14>northwind/checkout-api#15"]').count() === 1 && /Depends-on/.test(await p.locator('[data-prs-proposal]').innerText()), 'the proposal shows each dependency with its reason');
  ok(!/older first/.test(await p.locator('[data-prs-proposal]').innerText()) && /older first/.test(await p.locator('[data-prs-proposal] [data-prs-order-how]').getAttribute('title')), 'how the order is proposed (the same every time) is the icon\'s tooltip, not a line in the list');
  ok(await p.locator('[data-prs-row="northwind/checkout-api#14"] .pw-prop-tag').count() === 1 && await p.locator('[data-prs-row="northwind/checkout-api#14"] .pw-proposed-pos').count() === 1, 'the row shows the dependency and its position as proposed');
  const fitsCell = await p.locator('[data-prs-row="northwind/checkout-api#14"] .pw-prop-tag').evaluate((t) => { const cell = t.closest('[role="cell"]').getBoundingClientRect(), r = t.getBoundingClientRect(); return r.right <= cell.right + 1; });
  ok(fitsCell, 'the proposed tag stays inside the Depends on column');
  await p.screenshot({ path: join(shots, 'list-1440-light.png'), fullPage: true });
  const firstId = await p.locator('[data-prs-row]').first().getAttribute('data-prs-row'), lastId = await p.locator('[data-prs-row]').nth(2).getAttribute('data-prs-row');
  await p.locator(`[data-prs-row="${firstId}"]`).scrollIntoViewIfNeeded();
  const saved = p.waitForResponse((r) => r.url().endsWith('/api/prs/order') && r.request().method() === 'POST');
  await p.locator(`[data-prs-row="${lastId}"] .pw-grip`).dragTo(p.locator(`[data-prs-row="${firstId}"]`)); await saved;
  await until(async () => (await p.locator('[data-prs-row]').first().getAttribute('data-prs-row')) === lastId);
  ok(await p.locator('[data-prs-row]').first().getAttribute('data-prs-row') === lastId && (await api('/api/prs')).body.rows[0].id === lastId, 'a drag (the third row onto the first) reorders, saved in Studio', `${firstId} ${lastId} ${await p.locator('[data-prs-row]').first().getAttribute('data-prs-row')} ${(await api('/api/prs')).body.rows.map((r) => r.id).join()}`);
  ok(await p.locator('.pw-proposed-pos').count() === 0, 'after a drag no position is proposed');
  await p.focus(`[data-prs-row="${lastId}"]`); await p.keyboard.press('Alt+ArrowDown');
  await until(async () => (await api('/api/prs')).body.rows[1]?.id === lastId);
  ok((await api('/api/prs')).body.rows[1].id === lastId, 'Alt+Down moves a row from the keyboard');
  await p.click('[data-prs-deps="northwind/checkout-api#19"]'); await p.waitForSelector('[data-prs-dialog="deps"]');
  await p.selectOption('[data-prs-dep-add]', 'northwind/checkout-api#18'); await p.waitForSelector('[data-prs-dep-rm="northwind/checkout-api#18"]');
  await p.keyboard.press('Escape');
  ok(await next('northwind/checkout-api#19') === 'dependency' && (await api('/api/prs')).body.rows.find((r) => r.id === 'northwind/checkout-api#19').deps.source === 'captain', 'a dependency edit becomes Studio\'s record for that row, and the next step follows it');
  // accept, then apply through the card
  await p.click('[data-prs-accept]'); await p.waitForSelector('[data-prs-proposal]', { state: 'detached' });
  ok(await p.locator('[data-prs-row="northwind/checkout-api#14"] .pw-prop-tag').count() === 0, 'accepting takes the proposal: nothing shows as proposed');
  const before = gh.data.find('northwind/checkout-api', 14).body;
  await p.click('[data-prs-deps="northwind/checkout-api#14"]'); await p.click('[data-prs-dep-apply]'); await p.waitForSelector('[data-prs-dialog="apply"]');
  ok((await p.locator('[data-prs-target="northwind/checkout-api#14"] pre').innerText()) === '<!-- crew-studio:depends -->\nDepends-on: https://github.com/northwind/checkout-api/pull/15\n<!-- /crew-studio:depends -->', 'the apply dialog shows the exact block');
  await p.click('[data-prs-apply-send]'); await p.waitForSelector('[data-prs-dialog="apply"]', { state: 'detached' });
  ok(!gh.calls.some((c) => c.method === 'PATCH'), 'sending the card writes nothing yet');
  await p.goto(`${base}/#/inbox`); const card = p.locator('[data-scard] [data-option="apply"]').first(); await card.waitFor({ timeout: 15000 });
  ok((await p.locator('[data-scard]').first().innerText()).includes('Depends-on: https://github.com/northwind/checkout-api/pull/15'), 'the captain card in the Inbox shows the block and the repository');
  await p.screenshot({ path: join(shots, 'apply-card-1440-light.png') });
  await card.click(); await until(() => gh.calls.some((c) => c.method === 'PATCH'), 15000);
  const patched = gh.calls.filter((c) => c.method === 'PATCH');
  ok(patched.length === 1 && patched[0].path === '/repos/northwind/checkout-api/pulls/14' && patched[0].body.body.startsWith(before.trim()) && patched[0].body.body.includes('<!-- /crew-studio:depends -->'), 'the captain\'s approval writes the block into that body only', JSON.stringify(patched));
  await p.goto(`${base}/#/prs`); await p.waitForSelector('[data-prs-row]'); await p.click('[data-prs-refresh]');
  await until(async () => (await p.locator('[data-prs-row="northwind/checkout-api#14"] .pw-applied').count()) === 1);
  ok(await p.locator('[data-prs-row="northwind/checkout-api#14"] .pw-applied').count() === 1, 'the row says applied');
  // drift
  const pr14 = gh.data.find('northwind/checkout-api', 14); pr14.body = pr14.body.replace('pull/15', 'pull/15\nDepends-on: https://github.com/northwind/checkout-api/pull/13');
  await p.click('[data-prs-refresh]'); await p.waitForSelector('[data-prs-drift="northwind/checkout-api#14"]', { timeout: 15000 });
  ok(/hint on GitHub changed/.test(await p.locator('[data-prs-drift="northwind/checkout-api#14"]').innerText()) && (await p.locator('[data-prs-drift="northwind/checkout-api#14"]').getAttribute('class')).includes('warn'), 'a block edited on GitHub turns the cell amber');
  await p.click('[data-prs-drift="northwind/checkout-api#14"]'); await p.waitForSelector('[data-prs-dialog="drift"]');
  ok((await p.locator('[data-prs-drift-github]').innerText()).includes('pull/13') && !(await p.locator('[data-prs-drift-studio]').innerText()).includes('pull/13'), 'the drift dialog shows both versions');
  await p.screenshot({ path: join(shots, 'drift-1440-light.png') });
  await p.click('[data-prs-drift-take]'); await p.waitForSelector('[data-prs-drift="northwind/checkout-api#14"]', { state: 'detached' });
  ok((await p.locator('[data-prs-deps="northwind/checkout-api#14"] [title^="northwind/checkout-api#13"]').count()) === 1, 'take GitHub\'s version: the record follows it');
  pr14.body = pr14.body.replace('\nDepends-on: https://github.com/northwind/checkout-api/pull/13', '');
  await p.click('[data-prs-refresh]'); await p.waitForSelector('[data-prs-drift="northwind/checkout-api#14"]', { timeout: 15000 });
  await p.click('[data-prs-drift="northwind/checkout-api#14"]'); await p.click('[data-prs-drift-reapply]'); await p.waitForSelector('[data-prs-dialog="apply"]');
  ok((await p.locator('[data-prs-target="northwind/checkout-api#14"] pre').innerText()).includes('pull/13'), 'apply Studio\'s record again: the card dialog carries Studio\'s record');
  await p.keyboard.press('Escape');
  // refresh on open and on the interval; the change mark
  const u0 = users(); await p.goto(`${base}/#/board`); await p.goto(`${base}/#/prs`); await until(() => users() > u0, 8000);
  ok(users() > u0, 'opening the page refreshes');
  const pr18 = gh.data.find('northwind/checkout-api', 18), h18 = gh.data.head(pr18);
  pr18.reviews.push({ user: 'rel-ray', state: 'APPROVED', commit: h18, at: '2026-11-02T10:00:00Z' }, { user: 'dana', state: 'APPROVED', commit: h18, at: '2026-11-02T10:01:00Z' });
  const u1 = users(); await until(async () => (await p.locator('[data-prs-row="northwind/checkout-api#18"].chg').count()) === 1, 15000);
  ok(users() > u1 && await p.locator('[data-prs-row="northwind/checkout-api#18"].chg').count() === 1, 'the 5-minute timer (shortened here) refreshes without a click');
  const chg = await p.locator('[data-prs-row="northwind/checkout-api#18"] [data-prs-changed]').innerText();
  ok(/changed .*rel-ray approved.*next step approve → merge/.test(chg), 'the changed row is marked with what changed', chg);
  // removing and restoring
  await p.hover('[data-prs-row="northwind/checkout-api#11"]'); await p.click('[data-prs-drop="northwind/checkout-api#11"]');
  await p.waitForSelector('[data-prs-restore]'); ok(await p.locator('[data-prs-row="northwind/checkout-api#11"]').count() === 0 && /excluded 1/.test(await p.locator('[data-prs-restore]').innerText()), 'removing a row from a watched repository records it as excluded');
  await p.click('[data-prs-restore]'); await p.waitForSelector('[data-prs-restore]', { state: 'detached' });
  ok(!(await api('/api/prs')).body.watch.excluded.length, 'restore brings it back');
  // the settings dialog
  await p.click('[data-prs-settings]'); await p.waitForSelector('[data-prs-dialog="settings"]');
  ok(await p.locator('[data-prs-env]').count() === 4 && await p.locator('[data-prs-set="accounts"]').inputValue() === 'qa-lin', 'the settings dialog shows the environments and evidence sources');
  ok((await p.locator('[data-prs-env="3"] [data-prs-template-hint]').innerText()).includes('reads the tag at {tag}') && await p.locator('[data-prs-env="3"] input[placeholder="image: registry/app:{tag}"]').count() === 1, 'the file detector explains its {tag} template in a hint under the row');
  await p.check('[data-prs-which="reviewRequested"]'); await p.click('[data-prs-settings-save]'); await p.waitForSelector('[data-prs-dialog="settings"]', { state: 'detached' });
  ok((await api('/api/prs')).body.settings.which.reviewRequested === true, 'settings save');
  await p.screenshot({ path: join(shots, 'list-1440-light-after.png'), fullPage: true });
  await ctx.close();
  for (const [w, theme] of [[1440, 'dark'], [390, 'light'], [390, 'dark']]) {
    const o = await open(w, theme); await o.p.goto(`${base}/#/prs`); await o.p.waitForSelector('[data-prs-row]');
    const sx = await o.p.evaluate(() => ({ doc: document.documentElement.scrollWidth, main: document.querySelector('#main').scrollWidth, mainW: document.querySelector('#main').clientWidth, w: innerWidth, tbl: document.querySelector('[data-prs-table]').scrollWidth > document.querySelector('[data-prs-table]').clientWidth }));
    ok(sx.doc <= sx.w && sx.main <= sx.mainW + 1, `no sideways page scroll at ${w} ${theme}${w === 390 ? ' (the table scrolls inside its card)' : ''}`, JSON.stringify(sx));
    if (w === 390) ok(sx.tbl, `at ${w} the table scrolls inside its card`);
    if (w === 390) ok(await o.p.evaluate(() => { const m = document.querySelector('[data-prs-tab="merged"]').getBoundingClientRect(), a = document.querySelector('[data-prs-tab="all"]').getBoundingClientRect(); return Math.abs(m.left - a.left) < 2; }), `at ${w} ${theme} the merged tabs start their own line (no separator left at a line end)`);
    if (w === 390) { const tc = await browser.newContext({ viewport: { width: 390, height: 900 }, isMobile: true, hasTouch: true }); const tp = await tc.newPage(); await tp.goto(`${base}/#/prs`); await tp.waitForSelector('[data-prs-row]');
      // read on the element on the page now (a live redraw may replace the row between finding it and reading it)
      const touchOpacity = async () => tp.evaluate(() => { const e = document.querySelector('[data-prs-drop]'); return e ? getComputedStyle(e).opacity : null; });
      await until(async () => (await touchOpacity()) === '1', 5000);
      ok(await touchOpacity() === '1', 'on a touch screen the row × is visible without hover', String(await touchOpacity())); await tc.close(); }
    await o.p.screenshot({ path: join(shots, `list-${w}-${theme}.png`), fullPage: w === 390 });
    if (w === 390) { await o.p.click('[data-prs-row="northwind/checkout-api#18"] .pw-title'); await o.p.waitForSelector('[data-prs-dialog="detail"]');
      const dx = await o.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth); ok(dx, `the detail dialog fits at ${w} ${theme}`); await o.p.screenshot({ path: join(shots, `detail-${w}-${theme}.png`) }); }
    await o.ctx.close();
  }
  // a repository with no open pull request of the captain's sits last, dimmed; its × in the menu stops watching it, the
  // menu stays open and redraws; the page follows when it closes
  ok((await api('/api/prs/watch', { url: 'https://github.com/northwind/platform-issues' })).status === 200, 'a fourth repository, with no pull request, watched');
  { const o = await open(390, 'light'); await o.p.goto(`${base}/#/prs`); await o.p.waitForSelector('[data-prs-row]'); await o.p.waitForFunction(() => /^4 repos/.test(document.querySelector('[data-prs-repos]')?.innerText || ''));
    await o.p.click('[data-prs-repos]'); await o.p.waitForSelector('[data-prs-repo-menu]');
    const fits = await o.p.evaluate(() => { const m = document.querySelector('[data-prs-repo-menu]').getBoundingClientRect(); return m.left >= 0 && m.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; });
    ok(fits, 'at 390 the watch list menu stays inside the screen');
    const order = await o.p.locator('[data-prs-repo-menu] [data-prs-repo]').evaluateAll((es) => es.map((e) => [e.dataset.prsRepo, e.classList.contains('zero')]));
    ok(order.length === 4 && order[3][0] === 'northwind/platform-issues' && order[3][1] && order.slice(0, 3).every((x) => !x[1]), 'the repository with 0 comes after those with open pull requests, dimmed', JSON.stringify(order));
    await o.p.screenshot({ path: join(shots, 'watch-menu-390-light.png') });
    await o.p.click('[data-prs-repo-menu] [data-prs-unwatch-repo="northwind/platform-issues"]'); await o.p.waitForSelector('[data-prs-repo-menu] [data-prs-repo="northwind/platform-issues"]', { state: 'detached' });
    ok(await o.p.locator('[data-prs-repo-menu] [data-prs-repo]').count() === 3 && (await api('/api/prs')).body.watch.repos.every((w) => w.repo !== 'northwind/platform-issues'), 'the × in the menu stops watching that repository; the menu stays open with the rest');
    await o.p.keyboard.press('Escape'); await o.p.waitForSelector('[data-prs-repo-menu]', { state: 'detached' });
    ok(/^3 repos/.test(await o.p.locator('[data-prs-repos]').innerText()), 'closed, the page redraws: the summary follows', await o.p.locator('[data-prs-repos]').innerText());
    await o.ctx.close(); }
  ok(!gh.unknown.length, 'every GitHub request was one the fixture knows', JSON.stringify(gh.unknown));
} catch (e) { ok(false, 'the suite ran to its end', String(e?.stack || e)); }
finally { await browser?.close().catch(() => {}); app.kill(); gh.stop(); }
console.log(`\npr-watch-ui: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
