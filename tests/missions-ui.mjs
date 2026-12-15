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
  await p.locator('[data-mission-new] input').fill('Payments migration'); await p.keyboard.press('Enter');
  await p.waitForSelector('[data-mission-row="M-01"]');
  ok(/Payments migration/.test(await p.locator('[data-mission-row="M-01"]').innerText()), 'typing a title and Enter adds the row M-01');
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
  await p.waitForSelector('[data-material="m2"]', { timeout: 5000 }).catch(() => {});
  ok(await p.locator('[data-material="m2"]').count() === 1 && await p.locator('[data-material="m2"] a').count() === 0, 'a script address is no link: it is kept as a note, with nothing to follow');
  await p.click('[data-material="m2"] .ms-x'); await p.waitForSelector('[data-material="m2"]', { state: 'detached' });
  await p.locator('[data-material-ref]').fill('http://'); await p.locator('[data-material-ref]').press('Enter');
  await p.waitForFunction(() => /http\(s\) URL/.test(document.querySelector('[data-sec="materials"] [role="alert"]')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  ok(await p.locator('[data-material]').count() === 1 && /a link must be an http\(s\) URL/.test(await p.locator('[data-sec="materials"] [role="alert"]').innerText()), "the server's refusal (400) shows inline in the section", await p.locator('[data-sec="materials"] [role="alert"]').innerText());

  // ---- a PR while PR watch is off ----
  await p.locator('[data-link-ref]').fill('acme/api#12'); await p.locator('[data-link-ref]').press('Enter');
  await p.waitForSelector('[data-pr-row="acme/api#12"]');
  ok((await p.locator('[data-pr-row="acme/api#12"]').getAttribute('data-stage')) === 'unknown','a PR linked while PR watch is off: stage unknown');
  ok(await p.locator('[data-pr-row="acme/api#12"] .ms-track i').count() === 5, 'its dot track has the five stages');

  // ---- a material's row: what was asked, and its room ----
  const api = (path, body) => fetch(`${base}/api/missions/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-crew-session': 'test-session', origin: base }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json() }));
  const addMat = async (ref, title = '') => { const n = await p.locator('[data-material]').count(); 
    await p.locator('[data-material-ref]').fill(ref); await p.keyboard.press('Tab'); await p.keyboard.type(title); await p.keyboard.press('Enter');
    await p.waitForFunction((k) => document.querySelectorAll('[data-material]').length === k + 1, n); return p.locator('[data-material]').last().getAttribute('data-material'); };
  const row = (id) => p.locator(`[data-material="${id}"]`), state = (id) => row(id).getAttribute('data-material-state');
  const back = async () => { await p.goto(`${base}/#/mission/M-01`); await pageReady(p, 'M-01'); };
  const inRoom = (id) => p.waitForFunction((x) => location.hash.startsWith(x), `#/room/${id}`, { timeout: 8000 }).then(() => true, () => false);
  const said = (id) => p.locator(`[data-material-error="${id}"]`);

  const fresh = await addMat(seed.files.fresh, 'Cut-over plan');
  ok(await state(fresh) === 'none' && /Not asked yet/.test(await row(fresh).innerText()), 'a new material reads Not asked yet', await row(fresh).innerText());
  await p.waitForFunction((x) => document.querySelector(`[data-material-open="${x}"]`)?.title === 'Opens its room and makes a first page', fresh, { timeout: 4000 }).catch(() => {});
  ok(await row(fresh).locator('[data-material-open]').getAttribute('title') === 'Opens its room and makes a first page', 'with no page yet, the row says its room makes the first one');
  { const b = await row(fresh).boundingBox(); await p.mouse.click(b.x + b.width / 2, b.y + b.height - 3); } // not on the title: the whole row opens it
  ok(await inRoom('DOC-'), 'a click on a file row lands in its room', p.url());
  await back(); await p.waitForTimeout(300);
  ok(await state(fresh) === 'none', 'back on the Mission, nothing was asked', await state(fresh));
  const asked = await addMat(seed.files.asked, 'Reconcile notes');
  await row(asked).locator('[data-material-open]').focus(); await p.keyboard.press('Enter');
  ok(await inRoom(seed.room), 'Enter on a row opens its room', p.url());
  await back(); await p.waitForSelector(`[data-material="${asked}"][data-material-state="asked"]`);
  { const t = await row(asked).innerText(); ok(/1 question · not clear yet · last: Why <b>only<\/b> five fields\?/.test(t) && await row(asked).locator('b').count() === 0, 'one answered question: how many, not clear yet, the last one, as text', t);
    const chips = await row(asked).locator('[data-material-page]').allInnerTexts(); ok(chips.join() === 'v1 baton,v2 slides', 'its page versions are chips, without "(built in)"', chips.join()); }
  ok((await row(asked).locator('[data-material-open]').getAttribute('title')) === 'Open its review room', 'a room with a page promises no first page');

  // "Got it", then a newer version
  await api(`rooms/${seed.room}/understood`, { on: true }); await p.reload(); await pageReady(p, 'M-01');
  ok(await state(asked) === 'understood' && /✓ Got it/.test(await row(asked).innerText()) && !/newer version/.test(await row(asked).innerText()), 'understood: Got it', await row(asked).innerText());
  writeFileSync(seed.files.asked, '# Reconcile\n\nNow six fields.\n'); await api(`M-01/materials/${asked}/room`, {}); await p.reload(); await pageReady(p, 'M-01');
  ok(/✓ Got it · newer version since/.test(await row(asked).innerText()), 'a version after it is said', await row(asked).innerText());
  await api(`rooms/${seed.room}/understood`, { on: false });

  // ---- the room knows its Mission, and the captain's "Got it" ----
  { const crumb = p.locator('[data-room-mission]'), got = p.locator('button[data-room-understood]'), why = p.locator('[data-room-understood-error]'), lit = (v) => p.waitForFunction((x) => document.querySelector('button[data-room-understood]')?.getAttribute('aria-pressed') === x, v, { timeout: 5000 }).then(() => true, () => false);
    const fire = (q) => q.evaluate(() => { window.fires = 0; window.fireMs = []; new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.matches?.('[data-room-firework]')) { window.fires++; window.fireMs.push(...n.getAnimations().map((a) => a.effect.getComputedTiming().endTime)); } }).observe(document.body, { childList: true, subtree: true }); });
    await p.reload(); await pageReady(p, 'M-01'); await row(asked).locator('[data-material-open]').click(); await inRoom(seed.room);
    ok(await got.waitFor({ timeout: 5000 }).then(() => true, () => false) && await crumb.innerText() === 'Payments migration' && /^#\/mission\/M-01$/.test(await crumb.getAttribute('href')), 'a room opened from a Mission links back to it in the header, by its title');
    ok(await got.innerText() === 'Got it' && await got.getAttribute('aria-pressed') === 'false', 'Got it starts not pressed');
    await fire(p); await got.focus(); await p.keyboard.press('Enter');
    ok(await lit('true') && await p.evaluate(() => window.fires) === 1, 'one press: pressed, and one firework', String(await p.evaluate(() => window.fires)));
    { const ms = await p.evaluate(() => window.fireMs); ok(ms.length === 1 && ms[0] <= 900, 'the firework is one animation of at most 900 ms', JSON.stringify(ms)); }
    ok(await p.waitForSelector('[data-room-firework]', { state: 'detached', timeout: 2000 }).then(() => true, () => false), 'it is removed when it ends');
    ok(await p.evaluate(() => document.activeElement?.matches('button[data-room-understood]')), 'the keyboard stays on the button');
    await p.evaluate(() => render()); await p.waitForTimeout(50); ok(await p.evaluate(() => document.activeElement?.matches('button[data-room-understood]')), 'and through a live redraw of the room');
    await p.reload(); ok(await lit('true') && await crumb.innerText() === 'Payments migration', 'both survive a reload');
    await crumb.click(); await pageReady(p, 'M-01');
    ok(await p.waitForSelector(`[data-material="${asked}"][data-material-state="understood"]`, { timeout: 5000 }).then(() => true, () => false) && /✓ Got it/.test(await row(asked).innerText()), 'the link goes back to the Mission, where the row reads Got it');
    await row(asked).locator('[data-material-open]').click(); await lit('true'); await fire(p); await got.click();
    ok(await lit('false') && await p.evaluate(() => window.fires) === 0, 'a second click takes it back, with no firework');
    // a failed write: as it was, and why
    await p.route(/\/understood$/, (r) => r.fulfill({ status: 500, json: { error: 'The disk is full / 磁碟滿了', code: 'failed' } })); await got.click(); await why.waitFor({ timeout: 5000 }).catch(() => {});
    ok(await got.getAttribute('aria-pressed') === 'false' && await got.getAttribute('aria-busy') === null && /The disk is full$/.test(await why.innerText().catch(() => '')) && await p.evaluate(() => window.fires) === 0, 'a failed write leaves the button as it was and says why', await why.innerText().catch(() => ''));
    await p.unroute(/\/understood$/);
    // an answer that comes while the captain types a question leaves the field alone, and two clicks are one write
    { let go, sent = 0; const held = new Promise((r) => { go = r; }); await p.route(/\/understood$/, async (r) => { sent++; await held; await r.continue(); });
      await got.click(); await got.click(); const q = p.locator('.rx-ask textarea'); await q.fill('Why five?'); await q.evaluate((e) => { window.typedIn = e; }); go(); await lit('true');
      ok(sent === 1 && await why.count() === 0 && await q.evaluate((e) => e === window.typedIn && e === document.activeElement && e.value === 'Why five?'), 'two clicks are one write, the last error goes, and the question being typed is left alone', String(sent)); await q.fill(''); await p.unroute(/\/understood$/); }
    // bound to a second Mission after the mark: not pressed until every material is marked
    const m2 = (await api('', { title: 'Search relaunch' })).json.id, x2 = (await api(`${m2}/materials`, { add: { kind: 'room', ref: seed.room } })).json.materials[0].id; await api(`${m2}/materials/${x2}/room`, {});
    const marks = () => p.evaluate(async (room) => (await (await fetch(`/api/missions/rooms/${room}`)).json()).missions.map((m) => `${m.id}:${!!m.material.understood}`).sort().join(), seed.room);
    await p.reload(); await got.waitFor(); ok(await lit('false') && await marks() === `M-01:true,${m2}:false`, 'a material bound after the mark: not pressed', await marks());
    await got.click(); await lit('true'); ok(await marks() === `M-01:true,${m2}:true`, 'one click marks the rest', await marks());
    ok(await crumb.innerText() === 'Payments migration', 'a room in two Missions links the one the captain came from');
    // the way back: the room's own host Task is no page to go back to; the Mission is, and a Task that made the change still is
    { const back1 = p.locator('.rr-head > .rr-back, .rr-head > [data-mission-slot="back"] > .rr-back').first(), room = new RegExp(`/api/review-room/${seed.room}(\\?.*)?$`), at = async () => [await back1.innerText(), await back1.getAttribute('href')].join(' ');
      const withTask = async (task) => { await p.unroute(room).catch(() => {}); await p.route(room, async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), task } }); }); await p.reload(); await got.waitFor(); };
      await withTask({ id: T1, title: 'Review room host', host: true }); ok(await at() === 'Mission #/mission/M-01' && await p.locator('[data-room-task]').count() === 0, 'a room Studio hosts by itself goes back to the Mission, never to its host Task', await at());
      await p.screenshot({ path: join(shots, 'room-back-1440-light.png') }); await back1.focus(); await p.evaluate(() => render()); await p.waitForTimeout(50); ok(await p.evaluate(() => document.activeElement?.matches('[data-room-back]')), 'the back button keeps the keyboard through a live redraw');
      await withTask({ id: T1, title: 'A code change' }); ok(await at() === `Task #/run/${T1}`, 'a room a real Task hosts goes back to that Task', await at()); await p.unroute(room); await p.reload(); await got.waitFor(); ok(await at() === 'Mission #/mission/M-01', 'a room with no host yet goes back to the Mission too', await at()); ok(await back1.locator('svg path').getAttribute('d') === 'M15 6l-6 6 6 6', "the room's way back has its chevron"); }
    await p.goto(`${base}/#/mission/${m2}`); await pageReady(p, m2); await row(x2).locator('[data-material-open]').click(); await p.waitForFunction(() => document.querySelector('[data-room-mission]')?.textContent.includes('Search relaunch'), null, { timeout: 5000 }).catch(() => {});
    ok(await crumb.innerText() === 'Search relaunch', 'and from the other one, the other');
    await api(m2, { status: 'paused' }); await p.goto(`${base}/#/missions`); await p.goto(`${base}/#/room/${seed.room}`); await p.waitForFunction(() => document.querySelector('[data-room-mission]')?.textContent.includes('Payments'), null, { timeout: 5000 }).catch(() => {});
    ok(await crumb.innerText() === 'Payments migration', 'opened from elsewhere, the first active one');
    await got.click(); await lit('false'); ok(await marks() === `M-01:false,${m2}:false`, 'a click while pressed takes all back', await marks()); await api(`${m2}/delete`, {});
    // the Mission's skill left the library
    await p.route(new RegExp(`/api/review-room/${seed.room}/explain$`), async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), first: { mission: 'M-01', skill: 'slides', missing: true } } }); });
    await p.reload(); await p.waitForSelector('[data-room-first-missing]', { timeout: 5000 }).catch(() => {});
    ok(/default skill is gone.*Studio's default/.test(await p.locator('[data-room-first-missing]').innerText().catch(() => '')), "a Mission's skill that left the library is said in one line"); await p.screenshot({ path: join(shots, 'room-missing-skill-1440-light.png') }); await p.unroute(new RegExp(`/api/review-room/${seed.room}/explain$`));
    // reduced motion; zh-TW; widths and themes; a phone
    for (const [width, theme, lang, o2] of [[1440, 'light', 'en'], [1440, 'dark', 'zh-TW'], [390, 'light', 'en'], [390, 'dark', 'zh-TW'], [390, 'light', 'en', 'phone']]) {
      const o = await open(width, theme, lang); if (o2) await o.ctx.route(/\/api\/remote\/me$/, (r) => r.fulfill({ json: { kind: 'phone', device: { name: 'test phone' }, allowDrive: false } }));
      const still = width === 1440 && theme === 'dark'; if (still) await o.p.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
      if (o2) await api(`rooms/${seed.room}/understood`, { on: true });
      await o.p.goto(`${base}/#/room/${seed.room}?mission=M-01`); await o.p.waitForSelector('[data-room-understood]', { timeout: 5000 }); await o.p.waitForTimeout(400); const b = o.p.locator('button[data-room-understood]');
      if (o2) ok(await b.count() === 0 && /✓ Got it/.test(await o.p.locator('[data-room-understood]').innerText()), 'phone: it sees the state, and no button', await o.p.locator('[data-room-understood]').innerText());
      else { const label = await b.innerText(); await fire(o.p); await o.p.screenshot({ path: join(shots, `room-${width}-${theme}-off.png`) }); await b.click(); await o.p.waitForSelector('button[data-room-understood][aria-pressed="true"]', { timeout: 5000 });
        ok(label === (lang === 'en' ? 'Got it' : '我懂了') && await o.p.evaluate(() => window.fires) === (still ? 0 : 1), `${lang} ${width} ${theme}: ${label}, ${still ? 'no firework under reduced motion' : 'one firework'}`, label); }
      ok(await o.p.locator('[data-room-mission]').isVisible() && await o.p.evaluate(() => { const i = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.left >= 0 && b.right <= innerWidth + 1; }; return document.documentElement.scrollWidth <= innerWidth && i(document.querySelector('[data-room-mission]')) && i(document.querySelector('[data-room-understood]')); }), `the room's header fits at ${width} ${theme}${o2 ? ' phone' : ''}`);
      ok(!COST.test(await o.p.locator('.rr-head').innerText()), `no cost words in the room's header at ${width} ${theme}${o2 ? ' phone' : ''}`);
      await o.p.screenshot({ path: join(shots, `room-${width}-${theme}${o2 ? '-phone' : ''}.png`) }); await o.ctx.close(); await api(`rooms/${seed.room}/understood`, { on: false }); }
    // a room no Mission uses
    const lone = await fetch(`${base}/api/review-room/open-doc`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-crew-session': 'test-session', origin: base }, body: JSON.stringify({ title: 'Loose notes', text: '# Loose notes' }) }).then((r) => r.json());
    const readIt = p.waitForResponse((r) => r.url().endsWith(`/api/missions/rooms/${lone.id}`), { timeout: 5000 }).then(() => true, () => false); await p.goto(`${base}/#/room/${lone.id}`); await p.waitForSelector(`[data-review-room="${lone.id}"]`); const read = await readIt; await p.waitForTimeout(100);
    ok(read && await crumb.count() === 0 && await p.locator('[data-room-understood]').count() === 0, 'a room that no Mission uses shows neither');
    ok(await p.locator('.rr-head .rr-back').first().innerText() === 'Rooms' && await p.locator('.rr-head .rr-back').first().getAttribute('href') === '#/room', 'and goes back to the rooms'); await back(); }

  // a link: its text is pasted, or a file chosen
  const link = await p.locator('[data-material]').first().getAttribute('data-material'), box = p.locator(`[data-material-content="${link}"]`);
  ok(await row(link).locator('a[data-material-original]').getAttribute('href') === 'https://example.com/runbook', 'the original stays a link of its own');
  await row(link).locator('[data-material-open]').click(); await box.waitFor({ timeout: 5000 });
  ok(/The page needs your sign-in, so Studio does not open it\./.test(await box.innerText()) && p.url().endsWith('#/mission/M-01'), 'a link asks for its content under the row', await box.innerText());
  ok(await p.waitForFunction(() => document.activeElement?.matches('[data-material-text]'), null, { timeout: 2000 }).then(() => true, () => false), 'the text field has the focus');
  await p.keyboard.press('Escape'); await box.waitFor({ state: 'detached' });
  ok(await p.waitForFunction((x) => document.activeElement?.getAttribute('data-material-open') === x, link, { timeout: 2000 }).then(() => true, () => false), 'Escape closes it and gives the row the focus back');
  await row(link).locator('[data-material-open]').click(); await box.waitFor();
  await box.locator('[data-material-send]').click(); await said(link).waitFor();
  ok(/Paste the text or choose a file first/.test(await said(link).innerText()), 'nothing pasted: said, the box stays');
  await box.locator('input[type=file]').setInputFiles({ name: 'photo.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK') });
  await p.waitForFunction((x) => /photo\.docx/.test(document.querySelector(`[data-material-content="${x}"]`)?.textContent || ''), link); await box.locator('[data-material-send]').click();
  await p.waitForFunction((x) => /Only a document opens a room/.test(document.querySelector(`[data-material-error="${x}"]`)?.textContent || ''), link);
  ok(!/只有文件/.test(await said(link).innerText()), 'a refused file says why, in the page\'s language', await said(link).innerText());
  await box.locator('[data-material-nofile]').click();
  await box.locator('[data-material-text]').fill('# Runbook\n\nStep one.'); await api('M-01', { goal: 'Both paths agree for a week' });
  await full(p); await p.screenshot({ path: join(shots, 'material-content-1440-light.png'), fullPage: true });
  await box.locator('[data-material-send]').click();
  ok(await inRoom('DOC-'), 'its text pasted, the link opens its room', p.url());
  await back(); await row(link).locator('[data-material-open]').click();
  ok(await inRoom('DOC-'), 'a second click asks for nothing'); await back();

  // two opens at once: the first one's answer comes while the captain types in the second one's box
  { const other = await addMat('https://example.com/notes'), otherText = p.locator(`[data-material-text="${other}"]`), first = new RegExp(`/materials/${fresh}/room$`);
    let answer; const held = new Promise((r) => { answer = r; });
    await p.route(first, async (r) => { await held; await r.fulfill({ json: { room: 'DOC-000000000000', href: '#/room/DOC-000000000000', added: null, gone: 'The file is no longer there / 檔案已經不在了' } }); });
    await row(fresh).locator('[data-material-open]').click(); await row(fresh).locator('[aria-busy="true"]').waitFor();
    await row(other).locator('[data-material-open]').click(); await otherText.waitFor(); await otherText.fill('# Notes'); await otherText.evaluate((e) => { window.typedIn = e; });
    const answered = p.waitForResponse((r) => first.test(r.url())); answer(); await answered;
    const cleared = await p.waitForFunction((x) => !/Opening its room/.test(document.querySelector(`[data-material="${x}"]`).textContent), fresh, { timeout: 3000 }).then(() => true, () => false);
    ok(cleared && /The file is no longer there/.test(await said(fresh).innerText({ timeout: 1000 }).catch(() => '')) && p.url().endsWith('#/mission/M-01'), 'two opens at once: the first row stops saying Opening when its answer comes, and says what came with it', await row(fresh).innerText());
    ok(await otherText.evaluate((e) => e === window.typedIn && e === document.activeElement && e.value === '# Notes'), "the field being typed in is left alone");
    await p.unroute(first); await p.keyboard.press('Escape'); await row(other).locator('.ms-x').click(); await row(other).waitFor({ state: 'detached' }); await p.reload(); await pageReady(p, 'M-01'); }

  // ---- the add forms keep both fields while the page refreshes under the captain, and after a refused add ----
  { const live = () => p.evaluate(() => LIVE.es.dispatchEvent(new MessageEvent('review-explain', { data: JSON.stringify({ card: 'DOC-000000000000', run: 1 }) })));
    const keeps = async (name, one, two, a, b, then) => {
      const F = p.locator(one), G = p.locator(two), both = async () => [await F.inputValue(), await G.inputValue()], drawn = () => p.evaluate((s) => { document.querySelector(s).form.dataset.before = '1'; }, one), gone = () => p.waitForFunction((s) => !document.querySelector(s).form.dataset.before, one, { timeout: 4000 }).then(() => true, () => false);
      await F.click(); await p.keyboard.type(a); await drawn(); let read = p.waitForResponse((r) => r.url().endsWith('/api/missions/M-01')); await live(); await read; await p.waitForTimeout(1200);
      await p.keyboard.press('Tab'); ok(await gone(), `fixture: ${name}: the refresh that waited for the first field draws when it is left`); await p.keyboard.type(b);
      ok(JSON.stringify(await both()) === JSON.stringify([a, b]) && await G.evaluate((e) => e === document.activeElement), `${name}: what was typed first stays when the second field is reached, and the typing goes on there`, JSON.stringify(await both()));
      await live(); await p.waitForTimeout(1200); await F.focus(); await p.waitForTimeout(200); ok(JSON.stringify(await both()) === JSON.stringify([a, b]), `${name}: and back again`, JSON.stringify(await both()));
      await then(F, G, both); };
    const refuse = new RegExp('/api/missions/M-01/(materials|asks)$'), no = (r) => r.fulfill({ status: 400, json: { error: 'Not now / 現在不行' } });
    const n = await p.locator('[data-material]').count(), k = await p.locator('[data-ask]').count();
    await keeps('Materials', '[data-material-ref]', '[data-material-title]', 'https://example.com/runbook', 'Runbook', async (F, G, both) => {
      await p.route(refuse, no); await G.press('Enter'); await p.locator('[data-err="materials"]').waitFor(); ok(JSON.stringify(await both()) === '["https://example.com/runbook","Runbook"]', 'Materials: a refused add keeps both fields', JSON.stringify(await both()));
      await p.unroute(refuse); await G.press('Enter'); await p.waitForFunction((x) => document.querySelectorAll('[data-material]').length === x, n + 1);
      ok(/Runbook/.test(await p.locator('[data-material]').last().innerText()) && await p.waitForFunction(() => document.activeElement?.matches('[data-material-ref]') && !document.activeElement.value && !document.querySelector('[data-material-title]').value, null, { timeout: 3000 }).then(() => true, () => false), 'Materials: an add that went through empties them, ready for the next', JSON.stringify([await both(), await p.evaluate(() => document.activeElement.outerHTML.slice(0, 160)), await p.locator('[data-material]').last().innerText()])); });
    await keeps('Asks', '[data-ask-who]', '[data-ask-what]', 'Data team', 'Which fields are derived?', async (F, G, both) => {
      await p.route(refuse, no); await G.press('Enter'); await p.locator('[data-err="asks"]').waitFor(); ok(JSON.stringify(await both()) === '["Data team","Which fields are derived?"]', 'Asks: a refused add keeps both fields', JSON.stringify(await both()));
      await p.unroute(refuse); await G.fill(''); await G.press('Enter'); await p.waitForTimeout(100); ok(await F.inputValue() === 'Data team', 'Asks: half an ask is said and stays', await F.inputValue());
      await G.fill('Which fields are derived?'); await G.press('Enter'); await p.waitForFunction((x) => document.querySelectorAll('[data-ask]').length === x, k + 1);
      ok(/Data team/.test(await p.locator('[data-ask]').last().innerText()) && await p.waitForFunction(() => !document.querySelector('[data-ask-who]').value && !document.querySelector('[data-ask-what]').value, null, { timeout: 3000 }).then(() => true, () => false), 'Asks: an add that went through empties them'); });
    // saved slowly while the captain already types in another form: the focus stays where they are
    { let go; const held = new Promise((r) => { go = r; }); await p.route(/\/api\/missions\/M-01\/link$/, async (r) => { await held; await r.continue(); });
      await p.locator('[data-link-ref]').fill('acme/api#14'); await p.keyboard.press('Enter'); await p.locator('[data-ask-who]').click(); await p.keyboard.type('Da'); go(); await p.waitForSelector('[data-pr-row="acme/api#14"]', { timeout: 1500 }).catch(() => {}); await p.waitForTimeout(400); await p.keyboard.type('na');
      ok(await p.locator('[data-ask-who]').inputValue() === 'Dana', 'an add saved slowly does not take the focus from the field being typed in', await p.locator('[data-ask-who]').inputValue());
      await p.locator('[data-ask-who]').fill(''); await p.keyboard.press('Tab'); await p.waitForSelector('[data-pr-row="acme/api#14"]'); await p.unroute(/\/api\/missions\/M-01\/link$/); await api('M-01/link', { kind: 'pr', ref: 'acme/api#14', on: false }); await p.reload(); await pageReady(p, 'M-01'); }
    // removed from the keyboard: the focus goes on to the next row's remove button, then to the add field; a live redraw keeps it on one
    const last = p.locator('[data-material]').last(), lastId = await last.getAttribute('data-material'), second = p.locator('[data-material]').nth(n - 1), secondId = await second.getAttribute('data-material');
    await p.locator(`[data-material-remove="${lastId}"]`).focus(); await drawnBy(); ok(await p.evaluate((x) => document.activeElement?.dataset.materialRemove === x, lastId), "a live redraw keeps the keyboard's place on a row's remove button");
    async function drawnBy() { await p.evaluate(() => { document.querySelector('[data-material]').dataset.before = '1'; }); await live(); await p.waitForFunction(() => !document.querySelector('[data-material]').dataset.before, null, { timeout: 4000 }); }
    await p.keyboard.press('Enter'); await last.and(p.locator(`[data-material="${lastId}"]`)).waitFor({ state: 'detached' });
    ok(await p.waitForFunction((x) => document.activeElement?.dataset.materialRemove === x, secondId, { timeout: 2000 }).then(() => true, () => false), 'removing the last row moves the focus to the one before it', await p.evaluate(() => document.activeElement.outerHTML.slice(0, 120)));
    // Cancel in the content box
    const link = await addMat('https://example.com/cancel'); await row(link).locator('[data-material-open]').click(); await p.waitForFunction(() => document.activeElement?.matches('[data-material-text]')); await row(link).locator('[data-material-cancel]').focus(); await drawnBy();
    ok(await p.evaluate((x) => document.activeElement?.dataset.materialCancel === x, link), "a live redraw keeps the keyboard's place on the content box's Cancel"); await p.keyboard.press('Enter'); await row(link).locator('form').waitFor({ state: 'detached' });
    await row(link).locator('[data-material-remove]').click(); await row(link).waitFor({ state: 'detached' }); }
  // ---- a file whose room has a page of baton's: opening it may start another, when the file changed ----
  { const one = /\/api\/missions\/M-01$/, title = () => row(fresh).locator('[data-material-open]').getAttribute('title'), want = 'Opens its room; a changed file gets a new page';
    const shown = async (facts, more = {}) => { await p.route(one, async (r) => { const j = await (await r.fetch()).json(); Object.assign(j.materials.find((x) => x.id === fresh).facts, facts); Object.assign(j.materials.find((x) => x.id === fresh), more); await r.fulfill({ json: j }); }); await p.reload(); await pageReady(p, 'M-01'); await p.waitForTimeout(400); const t = await title(); await p.unroute(one); return t; };
    const baton = { n: 1, skill: 'baton (built in)', at: '2026-12-14T02:00:00.000Z' }, pages = [baton];
    ok(await shown({ pages }) === want, 'a file row with a page says a changed file gets a new one', await title());
    const others = []; for (const [f, m] of [[{ pages: [baton, { ...baton, n: 2, skill: 'slides' }] }], [{ pages, archived: true }], [{ pages, open: false }], [{ pages }, { kind: 'note' }]]) others.push(await shown(f, m));
    ok(others.every((t) => t === 'Open its review room'), 'not when its last page is another skill\'s, its room is archived or closed, or it is no file', JSON.stringify(others)); await p.reload(); await pageReady(p, 'M-01'); }

  // a finding becomes a note; refusals
  const note = await addMat('F3 duplicate submit');
  ok(await p.evaluate(async (x) => (await (await fetch('/api/missions/M-01')).json()).mission.materials.find((m) => m.id === x)?.kind, note) === 'note', 'text that is no link, path, PR or id is kept as a note');
  const gone = await addMat('/nonexistent/plan.md'); await row(gone).locator('[data-material-open]').click(); await said(gone).waitFor();
  ok(/The file is no longer there/.test(await said(gone).innerText()) && await row(gone).locator('[aria-busy="true"]').count() === 0, 'a refused open says why under its row', await said(gone).innerText());
  const pr = await addMat('https://github.com/acme/kit/pull/7'); await row(pr).locator('[data-material-open]').click(); await said(pr).waitFor();
  ok(await said(pr).locator('a[href="#/projects"]').count() === 1, 'a repository that is not connected links to Projects', await said(pr).innerText());
  // removed in another window while its room opens: said, nothing left hanging
  await p.route(new RegExp(`/materials/${gone}/room$`), async (r) => { await api('M-01/materials', { remove: gone }); await r.fulfill({ status: 404, json: { error: 'no such material', code: 'notFound' } }); });
  await row(gone).locator('[data-material-open]').click(); await row(gone).waitFor({ state: 'detached' });
  ok(/no longer on this Mission/.test(await p.locator('[data-err="materials"]').innerText().catch(() => '')) && await p.locator('[data-sec="materials"] [aria-busy="true"]').count() === 0, 'a material removed while it opened is said in the section');
  // left for another page while a room opens: the answer does not pull the captain back
  let answer; const held = new Promise((r) => { answer = r; });
  await p.route(new RegExp(`/materials/${fresh}/room$`), async (r) => { await held; await r.continue(); });
  await row(fresh).locator('[data-material-open]').click(); await row(fresh).locator('[aria-busy="true"]').waitFor();
  await p.goto(`${base}/#/missions`); await p.waitForSelector('[data-missions]'); { const done = p.waitForResponse((r) => r.url().endsWith(`/materials/${fresh}/room`)); answer(); await done; } await p.waitForTimeout(300);
  ok(p.url().endsWith('#/missions'), 'an open that answers after the captain left does not move the page', p.url());
  await back();

  // the whole Mission deleted while a room opens: the page says so
  { const m = (await api('', { title: 'Short lived' })).json, x = (await api(`${m.id}/materials`, { add: { kind: 'note', ref: 'A finding' } })).json.materials[0].id;
    await p.goto(`${base}/#/mission/${m.id}`); await pageReady(p, m.id); await p.route(new RegExp(`/${m.id}/materials/${x}/room$`), async (r) => { await api(`${m.id}/delete`, {}); await r.continue(); });
    await row(x).locator('[data-material-open]').click();
    ok(await p.waitForSelector('[data-mission-missing]', { timeout: 5000 }).then(() => true, () => false), 'a Mission deleted while a room opened reads No such Mission'); await back(); }

  // ---- the Mission's room default ----
  const rd = p.locator('[data-room-default]'); await rd.locator('summary').click(); await p.waitForSelector('[data-room-default-skill] option[value="studio-baton"]', { state: 'attached' });
  // from the keyboard: opening it reads the skills again and redraws, and the focus stays on it
  await p.reload(); await pageReady(p, 'M-01'); await p.waitForTimeout(500); await rd.locator('summary').focus();
  { const read = p.waitForResponse((r) => r.url().endsWith('/api/skills')); await p.keyboard.press('Enter'); await read; await p.waitForSelector('[data-room-default-skill] option[value="studio-baton"]', { state: 'attached' }); await p.waitForTimeout(500); }
  const at = await p.evaluate(() => document.activeElement.tagName); await p.keyboard.press('Tab');
  ok(at === 'SUMMARY' && await p.evaluate(() => document.activeElement.matches('[data-room-default-skill]')), 'Enter on Room default keeps the focus there, and Tab goes on to the skill', JSON.stringify([at, await p.evaluate(() => document.activeElement.outerHTML.slice(0, 120))]));
  ok(await rd.locator('[data-room-default-prompt]').getAttribute('maxlength') === '2000', 'the instructions take 2000 characters');
  await rd.locator('[data-room-default-skill]').selectOption('studio-baton'); await rd.locator('[data-room-default-prompt]').fill('Cite GitHub lines.'); await rd.locator('[data-room-default-save]').click();
  await p.waitForFunction(() => /baton/.test(document.querySelector('[data-room-default] summary')?.textContent || ''));
  await p.reload(); await pageReady(p, 'M-01'); await rd.locator('summary').click(); await p.waitForSelector('[data-room-default-skill] option[value="studio-baton"]', { state: 'attached' });
  ok(await rd.locator('[data-room-default-skill]').inputValue() === 'studio-baton' && await rd.locator('[data-room-default-prompt]').inputValue() === 'Cite GitHub lines.', 'a saved room default survives a reload');
  await full(p); await p.screenshot({ path: join(shots, 'room-default-1440-light.png'), fullPage: true });
  const txt = await p.locator('#view').innerText();
  ok(!COST.test(txt), 'no cost words on the Mission page');
  await full(p); await p.screenshot({ path: join(shots, 'mission-1440-light.png'), fullPage: true });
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

  // ---- an add saved slowly on one Mission, while the captain already types on another: only the saved Mission's form empties ----
  { const { ctx: c2, p: q } = await open(1440, 'light'); await q.goto(`${base}/#/missions`); await q.waitForSelector('[data-missions-nav] [data-mission-nav]');
    const other = await q.locator('[data-missions-nav] [data-mission-nav]:not([data-mission-nav="M-01"])').first().getAttribute('data-mission-nav');
    for (const [name, sec, one, two] of [['Materials', 'materials', '[data-material-ref]', '[data-material-title]'], ['Asks', 'asks', '[data-ask-who]', '[data-ask-what]']]) {
      let go; const held = new Promise((r) => { go = r; }), url = new RegExp(`/api/missions/M-01/${sec}$`), both = async () => JSON.stringify([await q.inputValue(one), await q.inputValue(two)]);
      await q.goto(`${base}/#/mission/M-01`); await pageReady(q, 'M-01'); await q.route(url, async (r) => { await held; await r.continue(); });
      await q.fill(one, 'Saved slowly'); await q.fill(two, 'On the first Mission'); const sent = q.waitForRequest(url), kept = q.waitForResponse(url); await q.keyboard.press('Enter'); await sent;
      await q.click(`[data-missions-nav] [data-mission-nav="${other}"]`); await pageReady(q, other); ok(await both() === '["",""]', `${name}: the other Mission's form starts empty`, await both());
      await q.fill(one, 'Typed here'); await q.fill(two, 'Not sent yet');
      // held again between the save and the page's own read of M-01: a form emptied there loses what is typed next
      let on; const reading = new Promise((r) => { on = r; }), one1 = /\/api\/missions\/M-01$/; await q.route(one1, async (r) => { await reading; await r.continue(); });
      const asked = q.waitForRequest(one1); go(); await kept; await asked; await q.waitForTimeout(100); const between = await both();
      await q.keyboard.type('!'); const read = q.waitForResponse(one1); on(); await read; await q.waitForTimeout(400); await pageReady(q, other); await q.unroute(one1);
      ok(between === '["Typed here","Not sent yet"]' && await both() === '["Typed here","Not sent yet!"]', `${name}: a save that ends later on M-01 leaves what is typed on another Mission`, JSON.stringify([between, await both()]));
      await q.unroute(url); await q.goto(`${base}/#/mission/M-01`); await pageReady(q, 'M-01'); ok(await both() === '["",""]', `${name}: and the saved Mission's own form is empty`, await both());
      await q.evaluate(async (s) => { const m = await (await fetch('/api/missions/M-01')).json(), list = s === 'asks' ? m.mission.asks : m.materials; await fetch(`/api/missions/M-01/${s}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ remove: list.at(-1).id }) }); }, sec); }
    await c2.close(); }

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
    if (lang === 'zh-TW') { const t = await o.p.locator('[data-material-state="asked"]').innerText(); ok(/已問 1 題 · 還沒懂 · 最後一問：/.test(t), `zh-TW: the asked row at ${width}`, t); }
    if (width === 390) { await o.p.locator('[data-room-default] summary').click(); await o.p.waitForSelector('[data-room-default-skill]:visible'); const pr = o.p.locator('[data-material]').last(); await pr.locator('[data-material-open]').click(); await o.p.waitForSelector('[data-material-error]');
      ok(await o.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('[data-sec="materials"] *')].every((e) => e.closest('.sr') || e.getBoundingClientRect().right <= innerWidth + 1)), `the room default and a refusal fit at 390 ${theme} ${lang}`); }
    await full(o.p); await o.p.screenshot({ path: join(shots, `mission-${width}-${theme}-${lang}.png`), fullPage: true });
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

  // ---- a paired phone reads Missions; no write control is drawn (every write is the Mac's: 403 desktopOnly) ----
  { const o = await open(390, 'light'); await o.ctx.route(/\/api\/remote\/me$/, (r) => r.fulfill({ json: { kind: 'phone', device: { name: 'test phone' }, allowDrive: false } }));
    await o.p.goto(`${base}/#/mission/M-01`); await pageReady(o.p, 'M-01'); await o.p.waitForSelector('[data-mission-readonly]');
    const writes = await o.p.evaluate(() => ['[data-done-add]', '[data-done-remove]', '[data-link-ref]', '[data-material-ref]', '[data-ask-who]', '[data-ask-remove]', '[data-ask-confirm]', '.ms-x', '[data-mission-add]', '[data-material-content]', '[data-room-default]', 'button[data-material-open]']
      .filter((sel) => document.querySelector(sel)));
    const locked = await o.p.evaluate(() => [...document.querySelectorAll('[data-done-chip], [data-mission-status], [data-ask-status]')].every((e) => e.disabled) && document.querySelector('[data-mission-title]').readOnly && document.querySelector('[data-mission-goal]').readOnly);
    ok(!writes.length && locked && await o.p.locator('[data-done-chip]').count() === 2, 'phone: the Mission page reads, with no write control (chips, status and fields locked)', JSON.stringify({ writes, locked }));
    ok(await o.p.locator('[data-material-state="asked"] a[data-material-open]').getAttribute('href') === `#/room/${seed.room}?mission=M-01` && await o.p.locator('[data-material]').last().locator('[data-material-open]').count() === 0, 'phone: a row with a room links to it, one without is plain text');
    await full(o.p); await o.p.screenshot({ path: join(shots, 'mission-390-phone-materials.png'), fullPage: true });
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
