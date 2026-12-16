import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// Missions in the browser (Missions phase 1, task 3): Studio opens on the Missions overview; a Mission's page with its done
// chips, what waits on the captain, its running Tasks and PRs, materials and asks; the Unfiled page that files work into a
// Mission. The real server on temporary data (tests/missions-fixture.ts: two Tasks, one waiting at a card), PR watch off.
//   node tests/missions-ui.mjs          (PLAYWRIGHT_MODULE may point at a playwright install)
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort, waitUp, withSession } from './boot.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
let pass = 0, fail = 0; const ok = (v, n, e = '') => { console.log(`${v ? 'ok' : 'FAIL'} ${n} ${v ? '' : e}`); v ? pass++ : fail++; };

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const seeded = spawnSync('bun', ['tests/missions-fixture.ts'], { cwd: root, encoding: 'utf8', timeout: 60000 });
const seed = JSON.parse(seeded.stdout.trim().split('\n').filter((l) => l.startsWith('{')).pop() || 'null');
if (!seed) { console.error('missions-ui: the fixture did not seed', seeded.stderr); process.exit(1); }
const T1 = seed.runs.first, T2 = seed.runs.second;
const port = await freePort(), base = `http://127.0.0.1:${port}`;
process.env.CREW_SESSION_TOKEN = 'test-session';
mkdirSync(join(seed.data, 'fm', 'state'), { recursive: true });
const app = spawn('bun', ['src/server.ts'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CREW_DATA: seed.data, CREW_PORT: String(port), CREW_CHAT_PROVIDER: 'stub', CREW_GH: '0', CREW_PR_WATCH: '0', CREW_READONLY: '1', CREW_RETRO_AUTO: '0',
  CREW_SESSION_TOKEN: 'test-session', CREW_FM_STATE: join(seed.data, 'fm', 'state'), CREW_CLAUDE_BIN: '/nonexistent', CREW_CODEX_BIN: '/nonexistent', CREW_CODEX_MODEL: '', CODEX_HOME: join(seed.data, 'codex-config'), CREW_TEAM_SEED: '0' } });
const shots = join(root, 'tests/out/missions'); mkdirSync(shots, { recursive: true });
const COST = /\$\s?\d|\bcost\b|\bUSD\b|\bprice\b|\btokens?\b|成本|費用|花費|付費|計費/i;
const errors = [];
let browser, app2;
try {
  await waitUp(base, app);
  browser = withSession(await chromium.launch({ headless: true }), base);
  const open = async (width, theme, lang = 'en') => { const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`${width}/${theme}/${lang}: ${e}`));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    await p.addInitScript(([t, l]) => { try { localStorage.setItem('crew.theme', t); localStorage.setItem('crew.lang', l); localStorage.setItem('crew.side', 'open'); localStorage.setItem('crew.chatOpen', '0'); localStorage.setItem('crew.onboarding.journey.dismissed.v1', '1'); } catch {} }, [theme, lang]); return { ctx, p }; };
  const notice = (p) => p.locator('[data-unfiled-notice]').innerText().catch(() => '');
  const pageReady = (p, id) => p.waitForSelector(`[data-mission-page="${id}"]:not([data-loading])`);

  const { ctx, p } = await open(1440, 'light');
  // ---- home ----
  await p.goto(`${base}/`); await p.waitForSelector('[data-missions]', { timeout: 15000 });
  ok(p.url().endsWith('#/missions'), 'home is Missions: / lands on #/missions', p.url());
  ok(await p.locator('.nav > .nav-item[data-view]').first().getAttribute('data-view') === 'missions', 'Missions is the first sidebar item');
  // ---- no Missions yet ----
  await p.waitForSelector('[data-mission-new] input');
  ok(/Start your first Mission/.test(await p.locator('[data-missions]').innerText()), 'with no Missions: one card says Start your first Mission');
  ok(await p.waitForFunction(() => document.activeElement?.closest('[data-mission-new]') != null, null, { timeout: 3000 }).then(() => true, () => false), 'the new-Mission field has the focus');
  await p.waitForFunction(() => /2 Tasks/.test(document.querySelector('[data-unfiled-notice]')?.textContent || ''));
  const before = await notice(p);
  ok(/^2 Tasks and 1 card waiting on you are in no Mission$/.test(before.trim()) && (await p.locator('[data-unfiled-notice]').getAttribute('href')) === '#/unfiled', 'one line at the top: both Tasks and the card in no Mission (no PR part while none is waiting), linked to #/unfiled', before);
  await full(p); await p.screenshot({ path: join(shots, 'empty-1440-light.png'), fullPage: false });
  ok(await p.locator('[data-mission-new] [data-intake-ref]').count() === 1 && /Start from a document/.test(await p.locator('[data-mission-new]').innerText()), 'the new-Mission card starts from a document by default');
  // "Just a name" keeps the quick create
  await p.click('[data-mission-quick]'); await p.waitForSelector('[data-mission-name]');
  ok(await p.waitForFunction(() => document.activeElement?.matches('[data-mission-name]') === true, null, { timeout: 3000 }).then(() => true, () => false), 'Just a name opens the name field, focused');
  await p.locator('[data-mission-name]').fill('Payments migration'); await p.keyboard.press('Enter');
  await p.waitForSelector('[data-mission-row="M-01"]');
  ok(/Payments migration/.test(await p.locator('[data-mission-row="M-01"]').innerText()), 'Just a name: typing a title and Enter adds the row M-01');
  await p.waitForSelector('[data-missions-nav] [data-mission-nav="M-01"]');
  ok(true, 'the sidebar lists the new Mission');
  ok(await p.locator('[data-mission-add]').count() === 1, 'the sidebar has a + New Mission button');
  { const fit = await p.evaluate(() => { const n = document.querySelector('.side .nav'); return { sh: n.scrollHeight, ch: n.clientHeight }; });
    ok(fit.sh <= fit.ch + 1, 'at 1440x900 the Missions section leaves every backbone item showing', JSON.stringify(fit)); }

  // ---- the Mission page: done items ----
  await p.goto(`${base}/#/mission/M-01`); await pageReady(p, 'M-01');
  for (const t of ['Dual-write on', 'Backfill done']) { await p.locator('[data-done-add]').fill(t); await p.locator('[data-done-add]').press('Enter'); await p.waitForFunction((x) => [...document.querySelectorAll('[data-done-chip]')].some((c) => c.textContent.includes(x)), t); }
  ok(await p.locator('[data-done-chip]').count() === 2, 'two done items, two chips');
  { const sent = p.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/missions/M-01/done'));
    await p.click('[data-done-chip="d1"]'); await p.waitForSelector('[data-done-chip="d1"].on');
    ok(JSON.stringify(JSON.parse((await sent).postData())) === JSON.stringify({ set: 'd1', checked: true }), 'a chip click sends the state it sets ({set, checked}), never a toggle', (await sent).postData()); }
  ok(await p.locator('[data-done-chip="d2"].on').count() === 0, 'clicking the first chip ticks only it');
  // a typo is corrected by removing the item: its × takes it off
  await p.locator('[data-done-add]').fill('Typo itme'); await p.locator('[data-done-add]').press('Enter'); await p.waitForSelector('[data-done-chip="d3"]');
  await p.click('[data-done-remove="d3"]'); await p.waitForSelector('[data-done-chip="d3"]', { state: 'detached' });
  ok(await p.locator('[data-done-chip]').count() === 2 && await p.locator('[data-done-chip="d1"].on').count() === 1, 'a done item\'s × removes it, the others keep their ticks');
  await p.goto(`${base}/#/missions`); await p.waitForSelector('[data-mission-row="M-01"]');
  const chips = p.locator('[data-mission-row="M-01"] [data-done-chips]');
  ok(/1\/2/.test(await chips.innerText()) && await chips.locator('.chip.on').count() === 1 && await chips.locator('.chip').count() === 2, 'the overview shows 1/2 with one chip on', await chips.innerText());

  // ---- Unfiled: file the Task waiting at a card ----
  await p.goto(`${base}/#/unfiled`); await p.waitForSelector(`[data-unfiled] [data-unfiled-task="${T1}"] [data-file-to]`);
  ok(await p.locator(`[data-unfiled-task="${T2}"]`).count() === 1 && await p.locator('[data-unfiled-card]').count() === 1, 'Unfiled lists both Tasks and the open card');
  await p.locator(`[data-unfiled-task="${T1}"] [data-file-to]`).selectOption('M-01');
  await p.waitForSelector(`[data-unfiled-task="${T1}"]`, { state: 'detached' });
  ok(await p.locator('[data-unfiled-card]').count() === 0, 'the card of the filed Task leaves Unfiled with it');
  await p.goto(`${base}/#/missions`); await p.waitForFunction(() => /1 Task\b/.test(document.querySelector('[data-unfiled-notice]')?.textContent || ''));
  ok(/^1 Task is in no Mission$/.test((await notice(p)).trim()), 'the line drops by one (1 Task is in no Mission)', await notice(p));
  ok((await p.locator('[data-mission-row="M-01"] [data-pending-count]').innerText()).includes('1 waiting on you'), 'the overview row: 1 waiting on you');
  await p.goto(`${base}/#/mission/M-01`); await pageReady(p, 'M-01');
  ok(await p.locator(`[data-sec="running"] [data-task-row="${T1}"]`).count() === 1 && (await p.locator(`[data-task-row="${T1}"] a`).first().getAttribute('href')) === `#/run/${T1}`, 'the Mission page lists the Task, linked to its page');
  ok(await p.locator('[data-sec="pending"] [data-pending-card]').count() === 1, 'the open card waits under Waiting on you');
  ok((await p.locator('[data-pending-card] a[href]').first().getAttribute('href')) === `#/run/${T1}?card=${seed.card}`, 'the card links to its card view');
  await p.waitForFunction(() => document.querySelector('[data-mission-nav="M-01"] .count')?.textContent === '1');
  ok(true, 'the sidebar badge shows 1');

  // ---- asks ----
  await p.locator('[data-ask-who]').fill('Data team'); await p.locator('[data-ask-what]').fill('Is the backfill window fine?'); await p.locator('[data-ask-what]').press('Enter');
  await p.waitForSelector('[data-sec="asks"] [data-ask="a1"]');
  await p.locator('[data-ask="a1"] [data-ask-status]').selectOption('answered');
  await p.waitForSelector('[data-sec="pending"] [data-pending-ask="a1"]');
  ok(await p.locator('[data-sec="pending"] [data-pending-card], [data-sec="pending"] [data-pending-ask]').count() === 2, 'an answered ask waits on you, beside the card');
  ok(await p.locator('[data-sec="pending"] .ms-pend.open').count() === 1 && await p.locator('[data-sec="pending"] .ms-pend').first().evaluate((e) => e.classList.contains('open')), 'the first item is open, the rest one line each');
  await p.click('[data-pending-ask="a1"] [data-ask-confirm]');
  await p.waitForSelector('[data-pending-ask="a1"]', { state: 'detached' });
  ok((await p.locator('[data-ask="a1"] [data-ask-status]').inputValue()) === 'confirmed', 'Confirm takes it off the list and marks the ask confirmed');
  await p.locator('[data-ask-who]').fill('Wrong team'); await p.locator('[data-ask-what]').fill('Sent by mistake'); await p.locator('[data-ask-what]').press('Enter');
  await p.waitForSelector('[data-ask="a2"]'); await p.click('[data-ask-remove="a2"]'); await p.waitForSelector('[data-ask="a2"]', { state: 'detached' });
  ok(await p.locator('[data-ask]').count() === 1 && await p.locator('[data-ask="a1"]').count() === 1, 'an ask\'s × removes it, the other ask stays');

  // ---- materials ----
  await p.locator('[data-material-ref]').fill('https://example.com/runbook'); await p.locator('[data-material-title]').fill('<img src=x onerror=alert(1)>'); await p.locator('[data-material-title]').press('Enter');
  await p.waitForSelector('[data-sec="materials"] [data-material]');
  const mat = p.locator('[data-material]').first();
  ok((await mat.innerText()).includes('<img') && await mat.locator('img').count() === 0, 'a material title is literal text, never markup');
  await p.locator('[data-material-ref]').fill('javascript:alert(1)'); await p.locator('[data-material-ref]').press('Enter');
  await p.waitForSelector('[data-sec="materials"] [role="alert"]');
  ok(await p.locator('[data-material]').count() === 1 && /Paste a link/.test(await p.locator('[data-sec="materials"] [role="alert"]').innerText()), 'a reference that is no link, path, PR or id is refused on the page', await p.locator('[data-sec="materials"] [role="alert"]').innerText());
  await p.locator('[data-material-ref]').fill('http://'); await p.locator('[data-material-ref]').press('Enter');
  await p.waitForFunction(() => /http\(s\) URL/.test(document.querySelector('[data-sec="materials"] [role="alert"]')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  ok(await p.locator('[data-material]').count() === 1 && /a link must be an http\(s\) URL/.test(await p.locator('[data-sec="materials"] [role="alert"]').innerText()), "the server's refusal (400) shows inline in the section", await p.locator('[data-sec="materials"] [role="alert"]').innerText());
  // "Choose in Finder…": the dialog is stubbed (it would open a real one on this Mac); the page offers it only when the read says so
  let picks = 0, offer = false;
  await p.route('**/api/missions/M-01', async (route) => { if (route.request().method() !== 'GET') return route.continue(); const r = await route.fetch(), j = await r.json(); await route.fulfill({ response: r, json: { ...j, pathPicker: offer } }); });
  await p.reload(); await pageReady(p, 'M-01');
  ok(await p.locator('[data-pick-paths]').count() === 0, 'no Finder button when the read does not offer it (a phone, or not macOS)');
  offer = true;
  await p.route('**/api/missions/pick-paths', (route) => { picks++; return route.fulfill({ json: picks === 1
    ? { paths: [{ path: '/Users/you/specs', folder: true }, { path: '/Users/you/notes.md', folder: false }] }
    : picks === 2 ? { paths: [{ path: '/Users/you/notes.md', folder: false }, { path: '/Users/you/plan.md', folder: false }] } : { cancelled: true } }); });
  await p.reload(); await pageReady(p, 'M-01');
  await p.waitForSelector('[data-pick-paths]');
  ok(/Choose in Finder/.test(await p.locator('[data-pick-paths]').innerText()), 'the Mac\'s page offers Choose in Finder…');
  await p.click('[data-pick-paths]');
  await p.waitForFunction(() => document.querySelectorAll('[data-material]').length === 3, null, { timeout: 5000 }).catch(() => {});
  const rows = await p.locator('[data-material]').allInnerTexts();
  ok(rows.length === 3 && rows.some((t) => /specs/.test(t) && /\/Users\/you\/specs/.test(t)) && rows.some((t) => /notes\.md/.test(t)), 'a folder and a file come in at once, each titled by its name with the path beside it', JSON.stringify(rows));
  ok(await p.locator('[data-material]').filter({ hasText: '/Users/you/specs' }).locator('svg').first().evaluate((e) => e.innerHTML.includes('M3 7a2')), 'the folder shows the folder icon');
  await p.click('[data-pick-paths]');
  await p.waitForFunction(() => document.querySelectorAll('[data-material]').length === 4, null, { timeout: 5000 }).catch(() => {});
  ok(await p.locator('[data-material]').count() === 4 && await p.locator('[data-material]').filter({ hasText: '/Users/you/notes.md' }).count() === 1, 'choosing a path already listed adds only the new one');
  ok(/1 already listed/.test(await p.locator('.toast').last().innerText().catch(() => '')), 'and says one was already listed', await p.locator('.toast').last().innerText().catch(() => ''));
  await p.click('[data-pick-paths]'); await p.waitForTimeout(400);
  ok(await p.locator('[data-material]').count() === 4 && await p.locator('[data-sec="materials"] [role="alert"]').count() === 0, 'Cancel changes nothing and shows no error');
  await p.unroute('**/api/missions/pick-paths'); await p.unroute('**/api/missions/M-01');
  await p.screenshot({ path: join(shots, 'materials-finder.png') });

  // ---- a PR while PR watch is off ----
  await p.locator('[data-link-ref]').fill('acme/api#12'); await p.locator('[data-link-ref]').press('Enter');
  await p.waitForSelector('[data-pr-row="acme/api#12"]');
  ok((await p.locator('[data-pr-row="acme/api#12"]').getAttribute('data-stage')) === 'unknown','a PR linked while PR watch is off: stage unknown');
  ok(await p.locator('[data-pr-row="acme/api#12"] .ms-track i').count() === 5, 'its dot track has the five stages');
  const txt = await p.locator('#view').innerText();
  ok(!COST.test(txt), 'no cost words on the Mission page');
  await full(p); await p.screenshot({ path: join(shots, 'mission-1440-light.png'), fullPage: true });

  // ---- Start a task on the Mission (docs/superpowers/specs/2026-12-16-mission-start-task-design.md §4): the Tasks page's start ----
  { const H = { 'content-type': 'application/json', 'x-crew-session': 'test-session', origin: base };
    await fetch(`${base}/api/missions/M-01`, { method: 'POST', headers: H, body: JSON.stringify({ goal: 'Move every account to the new ledger' }) });
    const unfiledBefore = (await fetch(`${base}/api/missions`, { headers: H }).then((r) => r.json())).unfiled.tasks;
    const catalog = await fetch(`${base}/api/wf`, { headers: H }).then((r) => r.json());
    await p.reload(); await pageReady(p, 'M-01');
    await p.click('[data-mission-start-open]');
    await p.waitForSelector('[data-mission-start-wf] option[value="hello-crew-studio"]', { state: 'attached' });
    const opts = await p.locator('[data-mission-start-wf] option').evaluateAll((els) => els.map((e) => e.value).filter(Boolean));
    ok(opts.length > 0 && JSON.stringify(opts) === JSON.stringify(catalog.workflows.map((w) => w.id)) && !opts.some((id) => catalog.held.some((w) => w.id === id)), 'Start a task offers the workflows the Tasks page offers: selectable, none held', JSON.stringify(opts));
    const brief = await p.locator('[data-mission-start-brief]').inputValue();
    ok(/Mission: Payments migration/.test(brief) && /Goal: Move every account to the new ledger/.test(brief) && /- Backfill done/.test(brief) && !/Dual-write on/.test(brief) && /https:\/\/example\.com\/runbook/.test(brief) && /acme\/api#12/.test(brief),
      'the brief is prefilled from the Mission: title, goal, the done item not ticked yet (not the ticked one), materials and the PR', brief);
    await p.locator('[data-mission-start-wf]').selectOption('hello-crew-studio');
    await p.waitForSelector('[data-mission-start] [data-run-param="heading"]');
    ok(true, "choosing a workflow draws its declared inputs with runtime's own fields (heading)");
    await p.locator('[data-mission-start-now]').fill('Draft the welcome page');
    // the server asks for the staffing confirmation (stubbed here, as an own workflow with agent nodes answers): runtime's own dialog
    let asked = 0; const bodies = [];
    await p.route('**/api/wruns', async (route) => { const r = route.request(); if (r.method() !== 'POST') return route.continue(); const b = JSON.parse(r.postData() || '{}'); bodies.push(b);
      if (!b.staffingConfirm) { asked++; return route.fulfill({ status: 409, json: { error: 'Confirm who works on each node before this Task starts', code: 'staffing_confirmation_required', staffing: { hash: 'plan-1', missing: [], plan: [{ node: 'build', label: 'Build', provider: 'stub', model: 'stub-model', effort: null }] } } }); }
      return route.continue(); });
    await p.click('[data-mission-start-go]'); await p.waitForSelector('[data-staffing-confirm]');
    ok(asked === 1 && bodies[0].mission === 'M-01' && bodies[0].workflow === 'hello-crew-studio' && !('mission' in (bodies[0].params || {})) && /^Draft the welcome page\n\nMission: Payments migration/.test(bodies[0].text), 'Start sends the Tasks page\'s start with mission beside the params, never in them; the staffing confirmation appears', JSON.stringify(bodies[0]).slice(0, 300));
    await p.click('[data-staffing-cancel]'); await p.waitForSelector('[data-staffing-confirm]', { state: 'detached' });
    ok(await p.locator('[data-mission-start]').count() === 1 && await p.locator('[data-mission-start-now]').inputValue() === 'Draft the welcome page' && bodies.length === 1, 'Cancel in the confirmation starts nothing; the panel keeps what was typed');
    await p.click('[data-mission-start-go]'); await p.waitForSelector('[data-staffing-confirm]'); await p.click('[data-staffing-approve]');
    await p.waitForSelector('[data-mission-start]', { state: 'detached', timeout: 10000 });
    const sent = bodies.at(-1);
    ok(sent.staffingConfirm === 'plan-1' && sent.mission === 'M-01', 'confirming sends the same start again with the confirmed plan and the Mission', JSON.stringify(sent).slice(0, 300));
    await p.unroute('**/api/wruns');
    const after = await fetch(`${base}/api/missions/M-01`, { headers: H }).then((r) => r.json());
    const fresh = after.tasks.find((t) => t.title === 'Draft the welcome page');
    ok(!!fresh && after.mission.tasks.includes(fresh.id), 'the new Task is on the Mission at once (linked by the start itself)', JSON.stringify(after.tasks));
    await p.waitForSelector(`[data-sec="running"] [data-task-row="${fresh?.id}"]`);
    ok((await p.locator(`[data-task-row="${fresh?.id}"] a`).first().getAttribute('href')) === `#/run/${fresh?.id}`, 'it shows under Running, linked to its page');
    ok((await fetch(`${base}/api/missions`, { headers: H }).then((r) => r.json())).unfiled.tasks === unfiledBefore, 'Unfiled counts the same Tasks as before', String(unfiledBefore));
    // the server's refusal shows in the panel (stubbed: a Mission finished in another tab takes no Task)
    await p.click('[data-mission-start-open]'); await p.waitForSelector('[data-mission-start-wf] option[value="hello-crew-studio"]', { state: 'attached' });
    await p.locator('[data-mission-start-wf]').selectOption('hello-crew-studio'); await p.waitForSelector('[data-mission-start] [data-run-param="heading"]');
    await p.route('**/api/wruns', (route) => route.request().method() === 'POST' ? route.fulfill({ status: 409, json: { error: 'This Mission does not take new Tasks: it does not exist or is done', code: 'mission_unavailable' } }) : route.continue());
    await p.click('[data-mission-start-go]'); await p.waitForSelector('[data-mission-start-err]');
    ok(/does not take new Tasks/.test(await p.locator('[data-mission-start-err]').innerText()), "the server's refusal shows in the panel, not in a browser dialog");
    await p.unroute('**/api/wruns');
    ok(!COST.test(await p.locator('[data-mission-start]').innerText()), 'no cost words in the panel');
    // a redraw the runtime helpers ask for (a workflow's start options arriving) never moves the caret in the brief
    let release; const held = new Promise((r) => { release = r; });
    await p.route('**/api/wruns/start-options*', async (route) => { await held; await route.continue(); });
    const landed = p.waitForResponse((r) => r.url().includes('/api/wruns/start-options') && r.url().includes('images'));
    await p.locator('[data-mission-start-wf]').selectOption('images');
    await p.click('[data-mission-start-brief]'); await p.evaluate(() => { const b = document.querySelector('[data-mission-start-brief]'); b.setSelectionRange(b.value.length, b.value.length); }); await p.keyboard.type(' typed');
    await p.evaluate(() => { const b = document.querySelector('[data-mission-start-brief]'); b.setSelectionRange(2, 5); b.__typing = true; });
    release(); await landed; await p.waitForTimeout(400);
    const kept = await p.evaluate(() => { const b = document.querySelector('[data-mission-start-brief]'); return { same: b.__typing === true, focus: document.activeElement === b, s: b.selectionStart, e: b.selectionEnd, typed: b.value.endsWith(' typed') }; });
    // the very field stays (a redrawn one would drop an IME composition in progress), with its text, selection and focus
    ok(kept.same && kept.focus && kept.s === 2 && kept.e === 5 && kept.typed, "the start options arriving while the captain types leave the brief as it is: the same field, its text, selection and focus", JSON.stringify(kept));
    await p.unroute('**/api/wruns/start-options*');
    // the Task API under its new name, through the server: the same start, linked to the Mission
    { const runsBefore = (await fetch(`${base}/api/wruns`, { headers: H }).then((r) => r.json())).runs.length;
      const t = await fetch(`${base}/api/tasks`, { method: 'POST', headers: H, body: JSON.stringify({ workflow: 'hello-crew-studio', text: 'Draft the about page', mission: 'M-01' }) });
      const tj = await t.json();
      ok(t.status === 200 && tj.missionLinked === true && (await fetch(`${base}/api/missions/M-01`, { headers: H }).then((r) => r.json())).mission.tasks.includes(tj.id), 'POST /api/tasks with mission starts the Task and links it, as /api/wruns does', JSON.stringify(tj).slice(0, 200));
      const bad = await fetch(`${base}/api/tasks`, { method: 'POST', headers: H, body: JSON.stringify({ workflow: 'hello-crew-studio', text: 'Should not start', mission: 'M-99' }) });
      ok(bad.status === 409 && (await bad.json()).code === 'mission_unavailable' && (await fetch(`${base}/api/wruns`, { headers: H }).then((r) => r.json())).runs.length === runsBefore + 1, 'POST /api/tasks on a missing Mission is refused, with no Task'); }
    await p.screenshot({ path: join(shots, 'start-task-1440-light.png'), fullPage: false });
    await p.click('[data-mission-start-cancel]'); await p.waitForSelector('[data-mission-start]', { state: 'detached' }); }
  await p.goto(`${base}/#/missions`); await p.waitForSelector('[data-mission-row="M-01"]'); await p.waitForTimeout(300);
  ok(!COST.test(await p.locator('#view').innerText()), 'no cost words on the overview');
  await p.screenshot({ path: join(shots, 'overview-1440-light.png'), fullPage: false });
  await p.goto(`${base}/#/unfiled`); await p.waitForSelector('[data-unfiled]'); await p.waitForTimeout(300);
  await p.screenshot({ path: join(shots, 'unfiled-1440-light.png'), fullPage: false });
  await ctx.close();

  // ---- a second Mission, done: folded under Done ----
  { const r = await fetch(`${base}/api/missions`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-crew-session': 'test-session', origin: base }, body: JSON.stringify({ title: 'Search v2 launch', goal: 'Ship the new ranking to everyone', emoji: '🔎' }) });
    const m = await r.json(); ok(r.status === 201, 'a second Mission over the API', JSON.stringify(m));
    await fetch(`${base}/api/missions/${m.id}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-crew-session': 'test-session', origin: base }, body: JSON.stringify({ status: 'done' }) }); }

  // ---- three active Missions at 1440x900: every row shows in the sidebar, under the Missions item, and the whole menu fits ----
  for (const title of ['Billing cleanup', 'Docs refresh']) await fetch(`${base}/api/missions`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-crew-session': 'test-session', origin: base }, body: JSON.stringify({ title }) });
  { const o = await open(1440, 'light'); await o.p.goto(`${base}/#/missions`); await o.p.waitForFunction(() => document.querySelectorAll('[data-missions-nav] [data-mission-nav]').length === 3); await o.p.waitForTimeout(300);
    const fit = await o.p.evaluate(() => { const list = document.querySelector('[data-missions-nav] .nav-proj-list'), lr = list.getBoundingClientRect(), nav = document.querySelector('.side .nav');
      const rows = [...list.querySelectorAll('[data-mission-nav]')].map((r) => { const b = r.getBoundingClientRect(); return b.height > 0 && b.top >= lr.top - 0.5 && b.bottom <= lr.bottom + 0.5 && b.bottom <= innerHeight; });
      const badge = list.querySelector('[data-mission-nav="M-01"] .count')?.getBoundingClientRect();
      return { rows, badge: !!badge && badge.height > 0 && badge.bottom <= lr.bottom + 0.5, nav: { sh: nav.scrollHeight, ch: nav.clientHeight }, under: document.querySelector('.nav > .nav-item[data-view="missions"]')?.nextElementSibling?.matches('[data-missions-nav]') === true,
        add: (() => { const a = document.querySelector('[data-missions-nav] [data-mission-add]')?.getBoundingClientRect(); return !!a && a.height > 0 && a.top >= lr.bottom - 0.5 && a.bottom <= innerHeight; })() }; });
    ok(fit.rows.length === 3 && fit.rows.every(Boolean) && fit.badge, 'at 1440x900 with three active Missions every Mission row and its waiting count show in the sidebar', JSON.stringify(fit));
    // the slim sidebar (phase 5): Missions, its section, the pages that follow work and Settings fit without scrolling
    ok(fit.under && fit.add && fit.nav.sh <= fit.nav.ch + 1, 'the section sits right under the Missions item, + New Mission closes it, and the whole menu fits without scrolling', JSON.stringify(fit));
    await o.p.screenshot({ path: join(shots, 'sidebar-three-1440-light.png') }); await o.ctx.close(); }

  // ---- widths, themes, languages ----
  for (const [width, theme, lang] of [[1440, 'dark', 'en'], [390, 'light', 'en'], [390, 'dark', 'en'], [1440, 'light', 'zh-TW'], [390, 'dark', 'zh-TW']]) {
    const o = await open(width, theme, lang);
    await o.p.goto(`${base}/#/missions`); await o.p.waitForSelector('[data-mission-row="M-01"]'); await o.p.waitForTimeout(400);
    if (lang === 'zh-TW') ok((await o.p.locator('[data-missions] h1').innerText()).trim() === '任務目標', `zh-TW: the overview heading reads 任務目標 at ${width} ${theme}`, await o.p.locator('[data-missions] h1').innerText());
    else ok(await o.p.locator('[data-missions-done] [data-mission-row]').count() === 1, `a done Mission is folded under Done at ${width} ${theme}`);
    ok(await o.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll on the overview at ${width} ${theme} ${lang}`);
    await o.p.screenshot({ path: join(shots, `overview-${width}-${theme}-${lang}.png`), fullPage: false });
    await o.p.goto(`${base}/#/mission/M-01`); await pageReady(o.p, 'M-01'); await o.p.waitForTimeout(400);
    ok(await o.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll on the Mission page at ${width} ${theme} ${lang}`);
    ok(!COST.test(await o.p.locator('#view').innerText()), `no cost words at ${width} ${theme} ${lang}`);
    await full(o.p); await o.p.screenshot({ path: join(shots, `mission-${width}-${theme}-${lang}.png`), fullPage: true });
    if (width === 390) { await o.p.click('[data-mission-start-open]'); await o.p.waitForSelector('[data-mission-start-wf] option[value="hello-crew-studio"]', { state: 'attached' });
      await o.p.locator('[data-mission-start-wf]').selectOption('hello-crew-studio'); await o.p.waitForSelector('[data-mission-start] [data-run-param="heading"]'); await o.p.waitForTimeout(200);
      ok(await o.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll with Start a task open at ${width} ${theme} ${lang}`);
      await o.p.locator('[data-mission-start]').screenshot({ path: join(shots, `start-task-${width}-${theme}-${lang}.png`) }); }
    await o.p.goto(`${base}/#/unfiled`); await o.p.waitForSelector('[data-unfiled]'); await o.p.waitForTimeout(300);
    ok(await o.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll on Unfiled at ${width} ${theme} ${lang}`);
    await o.p.screenshot({ path: join(shots, `unfiled-${width}-${theme}-${lang}.png`), fullPage: false });
    await o.ctx.close();
  }
  // ---- 简体中文: the fixed words convert, what the captain typed stays as typed ----
  { const add = await fetch(`${base}/api/missions/M-01/asks`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-crew-session': 'test-session', origin: base }, body: JSON.stringify({ add: { who: '臺灣團隊', what: '確認臺灣時區與發佈視窗' } }) }).then((r) => r.json());
    const aid = add.asks[add.asks.length - 1].id;
    await fetch(`${base}/api/missions/M-01/asks`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-crew-session': 'test-session', origin: base }, body: JSON.stringify({ id: aid, status: 'answered', answer: '臺灣這邊沒問題' }) });
    const o = await open(1440, 'light', 'zh-CN');
    await o.p.goto(`${base}/#/mission/M-01`); await pageReady(o.p, 'M-01'); await o.p.waitForSelector(`[data-pending-ask="${aid}"]`);
    const t = await o.p.locator(`[data-pending-ask="${aid}"] .ms-pend-t`).innerText();
    ok(t.includes('臺灣團隊') && t.includes('確認臺灣時區與發佈視窗') && t.includes('回复了') && !t.includes('台湾'), 'zh-CN: an answered ask keeps the captain\'s who and what as typed (臺灣), only 回复了 converts', t);
    ok((await o.p.locator(`[data-ask="${aid}"] .ms-ask-t`).innerText()).includes('臺灣團隊'), 'zh-CN: the asks list shows who as typed');
    await o.ctx.close();
    await fetch(`${base}/api/missions/M-01/asks`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-crew-session': 'test-session', origin: base }, body: JSON.stringify({ remove: aid }) }); }

  // ---- 简体中文: the brief carries the Mission's words as typed; only Studio's labels convert ----
  { const H = { 'content-type': 'application/json', 'x-crew-session': 'test-session', origin: base };
    const zm = await fetch(`${base}/api/missions`, { method: 'POST', headers: H, body: JSON.stringify({ title: '臺灣預約系統', goal: '確認臺灣時區的預約', done: ['預約頁上線'] }) }).then((r) => r.json());
    const o = await open(1440, 'light', 'zh-CN');
    await o.p.goto(`${base}/#/mission/${zm.id}`); await pageReady(o.p, zm.id);
    await o.p.click('[data-mission-start-open]'); await o.p.waitForSelector('[data-mission-start-brief]');
    const b = await o.p.locator('[data-mission-start-brief]').inputValue();
    ok(b.includes('臺灣預約系統') && b.includes('確認臺灣時區的預約') && b.includes('- 預約頁上線') && !b.includes('台湾') && /任务目标：/.test(b), 'zh-CN: the brief keeps the title, goal and done item as typed (臺灣, 預約); only its labels convert', b);
    await o.ctx.close();
    await fetch(`${base}/api/missions/${zm.id}/delete`, { method: 'POST', headers: H, body: '{}' }); }

  // ---- deleting a Mission: asked on the page, Cancel keeps it; Delete removes it, its Task goes back to Unfiled ----
  { const mk = await fetch(`${base}/api/missions`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-crew-session': 'test-session', origin: base }, body: JSON.stringify({ title: 'Throwaway goal' }) }).then((r) => r.json());
    const did = mk.id;
    await fetch(`${base}/api/missions/${did}/link`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-crew-session': 'test-session', origin: base }, body: JSON.stringify({ kind: 'task', ref: T2, on: true }) });
    const o = await open(1440, 'light');
    await o.p.goto(`${base}/#/mission/${did}`); await pageReady(o.p, did);
    await o.p.click('[data-mission-delete]'); await o.p.waitForSelector('[data-delete-ask]');
    const ask = await o.p.locator('[data-delete-ask]').innerText();
    ok(/Delete “Throwaway goal”\?/.test(ask) && /1 Task stay as they are and go back to Unfiled/.test(ask), 'Delete asks on the page, naming the Mission and that its Task goes back to Unfiled', ask);
    ok(await o.p.waitForFunction(() => document.activeElement?.hasAttribute('data-delete-cancel'), null, { timeout: 2000 }).then(() => true, () => false), 'the focus lands on Cancel, so Enter does not delete');
    await o.p.click('[data-delete-cancel]'); await o.p.waitForSelector('[data-delete-ask]', { state: 'detached' });
    ok((await fetch(`${base}/api/missions/${did}`, { headers: { 'x-crew-session': 'test-session' } })).status === 200, 'Cancel keeps the Mission');
    await o.p.click('[data-mission-delete]'); await o.p.click('[data-delete-confirm]');
    await o.p.waitForFunction(() => location.hash === '#/missions', null, { timeout: 5000 }).catch(() => {});
    ok(await o.p.evaluate(() => location.hash) === '#/missions', 'Delete goes back to the Missions overview');
    ok((await fetch(`${base}/api/missions/${did}`, { headers: { 'x-crew-session': 'test-session' } })).status === 404, 'the Mission is gone (404)');
    await o.p.waitForFunction((x) => !document.querySelector(`[data-mission-nav="${x}"]`), did, { timeout: 5000 }).catch(() => {});
    ok(await o.p.locator(`[data-mission-nav="${did}"]`).count() === 0 && !(await o.p.locator('[data-missions]').innerText()).includes('Throwaway goal'), 'and it leaves the sidebar and the overview');
    const un = await fetch(`${base}/api/missions/unfiled`, { headers: { 'x-crew-session': 'test-session' } }).then((r) => r.json());
    ok(un.tasks.some((t) => t.id === T2), 'its Task is Unfiled again');
    await o.ctx.close(); }

  // ---- a paired phone reads Missions; no write control is drawn (every write is the Mac's: 403 desktopOnly) ----
  { const o = await open(390, 'light'); await o.ctx.route(/\/api\/remote\/me$/, (r) => r.fulfill({ json: { kind: 'phone', device: { name: 'test phone' }, allowDrive: false } }));
    await o.p.goto(`${base}/#/mission/M-01`); await pageReady(o.p, 'M-01'); await o.p.waitForSelector('[data-mission-readonly]');
    const writes = await o.p.evaluate(() => ['[data-done-add]', '[data-done-remove]', '[data-link-ref]', '[data-material-ref]', '[data-ask-who]', '[data-ask-remove]', '[data-ask-confirm]', '.ms-x', '[data-mission-add]', '[data-mission-delete]', '[data-mission-start-open]']
      .filter((sel) => document.querySelector(sel)));
    const locked = await o.p.evaluate(() => [...document.querySelectorAll('[data-done-chip], [data-mission-status], [data-ask-status]')].every((e) => e.disabled) && document.querySelector('[data-mission-title]').readOnly && document.querySelector('[data-mission-goal]').readOnly);
    ok(!writes.length && locked && await o.p.locator('[data-done-chip]').count() === 2, 'phone: the Mission page reads, with no write control (chips, status and fields locked)', JSON.stringify({ writes, locked }));
    await o.p.goto(`${base}/#/missions`); await o.p.waitForSelector('[data-mission-row="M-01"]');
    ok(await o.p.locator('[data-mission-new]').count() === 0 && await o.p.locator('[data-mission-add]').count() === 0, 'phone: no new-Mission form or + button');
    await o.p.goto(`${base}/#/unfiled`); await o.p.waitForSelector('[data-unfiled]:not([data-loading])');
    ok(await o.p.locator('[data-file-to]').count() === 0 && await o.p.locator('[data-unfiled] [data-mission-readonly]').count() === 1, 'phone: Unfiled has no Add-to-Mission picker, and says why');
    await o.p.screenshot({ path: join(shots, 'mission-390-phone.png'), fullPage: false });
    await o.ctx.close(); }

  // ---- an answer of another shape ({} from a stub server) reads as unreadable, never a page error ----
  { const o = await open(1440, 'light'); await o.ctx.route(/\/api\/missions(\/[^?]*)?(\?.*)?$/, (r) => r.fulfill({ json: {} }));
    for (const [hash, sel] of [['#/missions', '[data-missions] [role="alert"]'], ['#/mission/M-01', '[data-mission-page] [role="alert"]'], ['#/unfiled', '[data-unfiled] [role="alert"]']]) {
      await o.p.goto(`${base}/${hash}`); ok(await o.p.waitForSelector(sel, { timeout: 8000 }).then(() => true, () => false), `an answer of another shape shows "cannot be read" on ${hash}`); }
    await o.ctx.close(); }

  // ---- a new Mission from a document (docs/superpowers/specs/2026-12-16-mission-from-document-design.md §6) ----
  { const DOC = ['# Ledger migration', '', '## Goal', 'Run the old and new ledger side by side for a week with no differences.', '', '## Acceptance criteria',
      '- New path live', '- Reconciliation clean for a week', '- [x] Backfill done', '', 'Runbook: https://example.com/runbook'].join('\n');
    const o = await open(1440, 'light'), q = o.p;
    await q.goto(`${base}/#/missions`); await q.waitForSelector('[data-mission-new] [data-intake-ref]');
    // a field that is no issue, path or link is refused on the page
    await q.locator('[data-intake-ref]').fill('just some words'); await q.click('[data-intake-read]');
    await q.waitForSelector('[data-intake-err]');
    ok(/Paste a GitHub issue or PR/.test(await q.locator('[data-intake-err]').innerText()) && await q.locator('[data-intake-draft]').count() === 0, 'a field that is no issue, path or link says what to paste, and drafts nothing');
    await q.locator('[data-intake-ref]').fill('');
    // pasted text → Read → a draft
    await q.click('[data-intake-paste]'); await q.locator('[data-intake-text]').fill(DOC);
    await q.click('[data-intake-read]'); await q.waitForSelector('[data-intake-draft]');
    ok(await q.locator('[data-draft-title]').inputValue() === 'Ledger migration' && /side by side for a week/.test(await q.locator('[data-draft-goal]').inputValue()), 'the draft has the title and the goal from the text');
    const dones = await q.locator('[data-draft-done-text]').evaluateAll((els) => els.map((e) => e.value));
    ok(JSON.stringify(dones) === JSON.stringify(['New path live', 'Reconciliation clean for a week', 'Backfill done']) && await q.locator('[data-draft-done="2"] .badge').count() === 1, 'the done items from Acceptance criteria, the ticked one marked done', JSON.stringify(dones));
    ok(await q.locator('[data-draft-mat]').count() === 1 && /example\.com\/runbook/.test(await q.locator('[data-draft-mat="0"]').innerText()) && /pasted text/.test(await q.locator('[data-draft-from]').innerText()), 'its link is a material; the draft says it came from pasted text');
    ok(await q.locator('[data-draft-notes]').count() === 0, 'no note when everything was found');
    // edit: a new title, one done item left out, one added
    await q.locator('[data-draft-title]').fill('Ledger cutover');
    await q.uncheck('[data-draft-done-keep="1"]');
    await q.locator('[data-draft-done-add]').fill('Old path removed'); await q.locator('[data-draft-done-add]').press('Enter');
    await q.waitForSelector('[data-draft-done="3"]');
    ok(await q.locator('[data-draft-title]').inputValue() === 'Ledger cutover' && !(await q.locator('[data-draft-done-keep="1"]').isChecked()), 'adding a done item keeps the edits made before it');
    const sent = q.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/missions');
    await q.click('[data-draft-create]');
    const body = JSON.parse((await sent).postData());
    await q.waitForFunction(() => /^#\/mission\/M-\d+$/.test(location.hash), null, { timeout: 8000 });
    const nid = decodeURIComponent((await q.evaluate(() => location.hash)).split('/').pop());
    ok(body.title === 'Ledger cutover' && JSON.stringify(body.done) === JSON.stringify([{ text: 'New path live', checked: false }, { text: 'Backfill done', checked: true }, { text: 'Old path removed', checked: false }]) && body.materials.length === 1 && body.prs.length === 0,
      'Create sends the edited draft in one write: the left-out item stays out', JSON.stringify(body));
    await pageReady(q, nid);
    ok(await q.locator('[data-mission-title]').inputValue() === 'Ledger cutover' && /side by side/.test(await q.locator('[data-mission-goal]').inputValue()), `after Create the new Mission's page opens (${nid}) with its title and goal`);
    const chipsNow = await q.locator('[data-done-chip]').allInnerTexts();
    ok(chipsNow.length === 3 && chipsNow.join('|').includes('Backfill done') && !chipsNow.join('|').includes('Reconciliation') && await q.locator('[data-done-chip].on').count() === 1, 'its done items are the kept ones, the ticked one ticked', JSON.stringify(chipsNow));
    ok(await q.locator('[data-sec="materials"] [data-material]').count() === 1 && /example\.com\/runbook/.test(await q.locator('[data-sec="materials"] [data-material]').innerText()), 'its materials are the draft\'s');
    // a link Studio does not read: a link material and a note to paste the text; Cancel goes back with the field kept
    await q.goto(`${base}/#/missions`); await q.waitForSelector('[data-intake-ref]');
    ok(await q.locator('[data-intake-text]').count() === 0 && await q.locator('[data-intake-ref]').inputValue() === '', 'after Create the card is fresh again');
    await q.locator('[data-intake-ref]').fill('https://wiki.example.com/display/ENG/Ledger'); await q.locator('[data-intake-ref]').press('Enter');
    await q.waitForSelector('[data-intake-draft]');
    ok(await q.locator('[data-note="urlNotRead"]').count() === 1 && await q.locator('[data-draft-mat]').count() === 1 && await q.locator('[data-draft-title]').inputValue() === '', 'a link is not read: one link material, a note to paste the text, no invented title');
    await q.click('[data-draft-create]'); await q.waitForSelector('[data-intake-draft] [data-intake-err]');
    ok(/title/i.test(await q.locator('[data-intake-err]').innerText()) && /#\/missions$/.test(q.url()), 'Create without a title says so on the page and creates nothing');
    await q.click('[data-draft-cancel]'); await q.waitForSelector('[data-intake-ref]');
    ok(await q.locator('[data-intake-ref]').inputValue() === 'https://wiki.example.com/display/ENG/Ledger', 'Cancel goes back to the field, still holding the link');
    // Finder (stubbed: a real dialog would open on this Mac): a folder is refused, a file is read at once
    const docDir = join(seed.data, 'intake-docs'); mkdirSync(docDir, { recursive: true });
    writeFileSync(join(docDir, 'search.md'), '# Search v2\n\nShip the new ranking.\n\n- [ ] p95 under 200 ms\n');
    await q.route(/\/api\/missions$/, async (route) => { if (route.request().method() !== 'GET') return route.continue(); const r = await route.fetch(), j = await r.json(); await route.fulfill({ response: r, json: { ...j, pathPicker: true } }); });
    let picks = 0;
    await q.route('**/api/missions/pick-paths', (route) => { picks++; return route.fulfill({ json: picks === 1 ? { paths: [{ path: docDir, folder: true }] } : { paths: [{ path: join(docDir, 'search.md'), folder: false }] } }); });
    await q.reload(); await q.waitForSelector('[data-intake-pick]');
    await q.click('[data-intake-pick]'); await q.waitForSelector('[data-intake-err]');
    ok(/folder/i.test(await q.locator('[data-intake-err]').innerText()) && await q.locator('[data-intake-draft]').count() === 0, 'Finder: a folder is refused with "choose one file"');
    await q.click('[data-intake-pick]'); await q.waitForSelector('[data-intake-draft]');
    ok(await q.locator('[data-draft-title]').inputValue() === 'Search v2' && /search\.md/.test(await q.locator('[data-draft-from]').innerText()) && /search\.md/.test(await q.locator('[data-draft-mat="0"]').innerText()), 'Finder: a chosen file is read at once; it is the first material');
    await q.click('[data-draft-cancel]'); await q.unroute('**/api/missions/pick-paths'); await q.unroute(/\/api\/missions$/);
    await q.screenshot({ path: join(shots, 'intake-1440-light.png') });
    await o.ctx.close();
    // the draft at phone width, both themes, and in 繁體中文: no sideways scroll
    for (const [width, theme, lang] of [[390, 'light', 'en'], [390, 'dark', 'zh-TW']]) {
      const w = await open(width, theme, lang); await w.p.goto(`${base}/#/missions`); await w.p.waitForSelector('[data-intake-ref]');
      if (lang === 'zh-TW') ok(/從文件開始/.test(await w.p.locator('[data-mission-new]').innerText()) && /只取個名字/.test(await w.p.locator('[data-mission-quick]').innerText()), 'zh-TW: 從文件開始, with 只取個名字 beside it');
      await w.p.click('[data-intake-paste]'); await w.p.locator('[data-intake-text]').fill(DOC + '\n\nSee https://example.com/a-very-long-path/that/keeps/going/and/going/without/any/break/at/all/' + 'x'.repeat(80));
      await w.p.click('[data-intake-read]'); await w.p.waitForSelector('[data-intake-draft]'); await w.p.waitForTimeout(200);
      ok(await w.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll on the draft at ${width} ${theme} ${lang}`);
      await w.p.locator('[data-intake-draft]').screenshot({ path: join(shots, `intake-draft-${width}-${theme}-${lang}.png`) });
      await w.ctx.close();
    }
  }

  // ---- a fresh Studio (no Firstmate yet): the first-run welcome greets / on Missions, once, and stays on the Board ----
  { const tmp = mkdtempSync(join(tmpdir(), 'crew-missions-welcome-')), home = join(tmp, 'home'), port2 = await freePort(), base2 = `http://127.0.0.1:${port2}`;
    mkdirSync(join(home, '.codex'), { recursive: true });
    const env = { ...process.env, HOME: home, CODEX_HOME: join(home, '.codex'), CREW_DATA: join(tmp, 'data'), CREW_PORT: String(port2), CREW_SESSION_TOKEN: 'test-session', CREW_GH: '0', CREW_PR_WATCH: '0', CREW_CHAT_PROVIDER: 'stub',
      CREW_INSTALL_RUNNER: 'mock', CREW_HOST_CODEX_BIN: '/nonexistent/codex', CREW_HOST_CLAUDE_BIN: '/nonexistent/claude', CREW_CODEX_BIN: '/nonexistent/codex', CREW_CLAUDE_BIN: '/nonexistent/claude' };
    delete env.CREW_FM_STATE; delete env.CREW_MAIN_PROJECT;
    app2 = spawn('bun', ['src/server.ts'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    await waitUp(base2, app2);
    const b2 = withSession(await chromium.launch({ headless: true }), base2);
    try { const ctx2 = await b2.newContext({ viewport: { width: 1440, height: 900 } }); const q = await ctx2.newPage(); q.on('pageerror', (e) => errors.push(`welcome: ${e}`));
      await q.addInitScript(() => { try { localStorage.setItem('crew.lang', 'en'); localStorage.setItem('crew.chatOpen', '0'); localStorage.setItem('crew.onboarding.journey.dismissed.v1', '1'); } catch {} });
      await q.goto(`${base2}/`); const seen = await q.waitForSelector('[data-missions] [data-firstmate-welcome]', { timeout: 15000 }).then(() => true, () => false);
      ok(seen && q.url().endsWith('#/missions') && await q.locator('[data-firstmate-welcome]').count() === 1, 'a fresh / lands on Missions with the first-run welcome above it, once', q.url());
      ok(await q.locator('[data-missions] [data-mission-new] input').isVisible(), 'the empty state is still there under the welcome');
      ok(await q.waitForFunction(() => !/Loading your workspace/.test(document.querySelector('[data-firstmate-welcome]')?.textContent || 'Loading your workspace'), null, { timeout: 10000 }).then(() => true, () => false),
        'the welcome on Missions follows its own state: the workspace it was loading replaces "Loading your workspace"', await q.locator('[data-firstmate-welcome]').innerText().catch(() => ''));
      await q.screenshot({ path: join(shots, 'welcome-1440-light.png') });
      await q.goto(`${base2}/#/board`); await q.waitForSelector('[data-firstmate-welcome]', { timeout: 15000 });
      ok(await q.locator('[data-firstmate-welcome]').count() === 1, 'the Board keeps its welcome, once');
    } finally { await b2.close(); }
  }
  ok(!errors.length, 'no page errors', errors.join('\n'));
} catch (e) { ok(false, 'the suite ran to the end', String(e?.stack || e)); }
finally { await browser?.close(); for (const a of [app, app2].filter(Boolean)) { a.kill(); await new Promise((r) => (a.exitCode !== null ? r() : a.once('exit', r))); } }
console.log(`\nmissions-ui: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

function full(p) { return p.evaluate(() => { const f = document.querySelector('#chatFab'); if (f) f.style.visibility = 'hidden'; document.body.style.overflow = 'visible'; const s = document.querySelector('.shell'); if (s) s.style.height = 'auto'; const m = document.querySelector('#main'); if (m) m.style.overflow = 'visible'; }); }
