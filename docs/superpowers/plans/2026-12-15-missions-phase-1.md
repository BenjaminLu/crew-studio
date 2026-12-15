# Missions, phase 1: data, overview, Mission page, Unfiled — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Studio opens on Missions: each Mission shows its goal, done-condition progress, what is waiting on the captain and what is running, and one page holds its materials, Tasks, PRs (with their go-live stage), cards and asks; anything not in a Mission shows under Unfiled.

**Architecture:** A file store (`data/missions/<id>.json`) and pure view functions in `src/missions.ts`; HTTP routes in `src/mission-routes.ts` mounted in `src/server.ts`'s handler chain like `projectOverview`/`prWatch`; the page in `public/missions.js` registers `routes.missions` / `routes.mission` and a sidebar section the way `public/projects.js` does. Missions only hold references (Task ids, PR ids, artifact ids, URLs); Tasks, cards and PR facts are read live from the engine and PR watch.

**Tech Stack:** Bun + TypeScript (server), classic-script browser JS (`h()`, `T()`, `routes`), Playwright UI tests (`tests/*-ui.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-14-mission-centered-studio-design.md` (§5.1, §5.2, §5.3, §5.8, §5.10). Prototype for look and copy: `~/Desktop/mission-prototype/index.html` (local, not in the repo).

**Deferred from the spec to later plans:** the Mission `thread` (phase 3); PR-watch and watched-folder "suggest adding" sources and the folder binding (phase 4, with the resource prompt); PR follow cards and grant cards moving out of the Inbox (phase 5, when the Inbox goes — until then they stay in the Inbox, so no card disappears); upgrading an intent to a Mission (phase 3).

**Later phases get their own plans** (spec §5.9): 2 review room joins Missions; 3 Firstmate per Mission; 4 Here local-target protocol + resource prompt; 5 removal list (UI, then code). This plan does not touch the review room, Firstmate threads, Here, or remove anything.

## Global Constraints

- Local-first: every `/api/missions*` read needs Studio's session (401 without), every write goes through the existing `guardWrite` in `src/server.ts` (C2). A paired phone reads only; writes answer 403 `desktopOnly`.
- Existing data is never rewritten or lost (C3): Missions store references only; deleting a Mission never deletes a Task, card, PR watch entry or artifact.
- Three languages via `T(en, tw)` (zh-CN derives from zh-TW through OpenCC; never a mapping table) (C5).
- Reuse `public/styles.css` tokens, IBM Plex, the sidebar | main | Firstmate layout (C5). Lively and simple (§5.10): one focus at a time, progress drawn (chips that tick), short copy.
- No cost, token, price or 付費/計費 text anywhere in the UI or payloads (C7). UI tests assert it with the `COST` regex from `tests/projects-ui.mjs`.
- Firstmate only proposes (C6): nothing in this phase starts a Task.
- No company or private names in code, fixtures, tests, commits or PR text (`tests/privacy.ts`); examples are generic ("Payments migration", `acme/api#12`).
- Stage files by name; never `git add -A` (CONTRIBUTING.md). Every new test file imports `./lib/isolated-env.mjs` first and is registered in `package.json`.

## Review Focus

- A Mission that references a Task, PR or artifact that no longer exists (Task deleted, PR left the watch list): the page shows the row as "not found" and still renders everything else; the API never 500s.
- Two writes to the same Mission at once (two tabs ticking done conditions): both land; neither overwrites the other (store writes under `withLock`, read-modify-write inside the lock).
- A captain-typed title/goal/ask with markup or very long text: rendered as text (never HTML), capped (title 120, goal 400, done item 200, ask 400 chars), empty title refused with 400.
- A card that is both in a Mission's Task and in Unfiled: it appears exactly once (in the Mission); Unfiled = cards/Tasks/PRs referenced by no active or paused Mission.
- The PR watch not connected or empty: the Mission page's PR rows still show their ids with stage "unknown" and a link to Pull requests; no crash, no fake stage.

---

## File Structure

| File | Responsibility |
|---|---|
| Create `src/missions.ts` | `Mission` types, `MissionStore` (CRUD under `withLock`), pure views: `prStage`, `missionPending`, `missionSummary`, `unfiled` |
| Create `src/mission-routes.ts` | `createMissionRoutes(deps)` → `{ handle(req, url, who, writing) }`: the `/api/missions*` reads and writes |
| Modify `src/server.ts` (~line 663, ~line 745) | construct `missionRoutes` next to `projectOverview`; add it to the handler chain after `prWatch` |
| Create `public/missions.js` | `routes.missions` (overview), `routes.mission` (one page), `routes.unfiled`, sidebar Missions section, live refresh |
| Create `public/missions.css` | page styles on Studio tokens (`--accent`, `--human`, `--a1..--a6`) |
| Modify `public/index.html` | load `missions.css` and `missions.js` (after `projects.js`) |
| Modify `public/backbone.js` | `missions` first in `BACKBONE`; `OWNED.mission = "missions"`, `OWNED.unfiled = "missions"` |
| Modify `public/app.js:78` | the default route becomes `missions` |
| Modify `tests/route-names.ts` | nothing to add unless a name is layered (new names are single-owner) |
| Create `tests/missions.ts` | store + views + routes on temporary data |
| Create `tests/missions-ui.mjs` | the real server on temporary data, driven in Chromium |
| Modify `package.json` | `test:missions` script; add it to `test` |
| Create `docs/units/missions.md` | the unit doc: data, routes, what each view shows |

---

### Task 1: Mission store and pure views

**Files:**
- Create: `src/missions.ts`
- Test: `tests/missions.ts`

**Interfaces:**
- Produces:
  ```ts
  export type MissionStatus = "active" | "paused" | "done";
  export type DoneItem = { id: string; text: string; checked: boolean; evidence: { kind: "pr-live"; pr: string } | { kind: "link"; url: string } | null };
  export type MaterialKind = "link" | "pr" | "file" | "artifact" | "room";
  export type Material = { id: string; kind: MaterialKind; title: string; ref: string; source: "manual" | "here" | "task" | "suggested"; addedAt: string };
  export type AskStatus = "open" | "asked" | "answered" | "confirmed";
  export type Ask = { id: string; who: string; what: string; status: AskStatus; answer: string | null; at: string };
  export type Mission = { schema: 1; id: string; title: string; goal: string; status: MissionStatus; emoji: string | null;
    done: DoneItem[]; materials: Material[]; tasks: string[]; prs: string[]; asks: Ask[]; createdAt: string; updatedAt: string };
  export class MissionStore {
    constructor(dir: string)                       // data dir; files at <dir>/missions/<id>.json
    list(): Mission[]                              // sorted: active, paused, done; then updatedAt desc; a corrupt file is skipped
    get(id: string): Mission | null
    create(a: { title: string; goal?: string; done?: string[]; emoji?: string }): Mission      // id "M-01", "M-02"… via allocate(dir, "M", { width: 2 })
    update(id: string, fn: (m: Mission) => void): Mission     // read-modify-write under withLock(dir, `mission-${id}`), validates after fn, bumps updatedAt
    remove(id: string): boolean                    // deletes only the mission file
  }
  export type PrRow = { id: string; open: boolean; merged: boolean; next: string | null; envs: { name: string; on: boolean | null; production: boolean }[] };
  export type PrStage = "review" | "fix" | "merge" | "rolling" | "live" | "closed" | "unknown";
  export function prStage(row: PrRow | null): PrStage
  export type CardRef = { id: string; run: string; kind: string; title: { en: string; "zh-TW": string } };
  export function missionPending(m: Mission, openCards: CardRef[]): { cards: CardRef[]; answers: Ask[] }
  export function missionSummary(m: Mission, openCards: CardRef[], runs: { id: string; status: string }[]):
    { id: string; title: string; goal: string; status: MissionStatus; emoji: string | null; done: { checked: number; total: number }; pending: number; running: number }
  export function unfiled(missions: Mission[], runs: { id: string }[], prIds: string[], openCards: CardRef[]):
    { tasks: string[]; prs: string[]; cards: string[] }
  ```

- [ ] **Step 1: Write the failing tests** in `tests/missions.ts` (first line `import "./lib/isolated-env.mjs";`, `suite("missions")` from `./rt-harness`, temp dir via `mkdtempSync`):
  - `create` → `id === "M-01"`, then `"M-02"`; `status === "active"`; `done` items get ids `d1`, `d2`; title `"  "` throws `"title is required"`; title of 500 chars is stored as 120.
  - `update` from two interleaved callers (call `update` inside another `update`'s `fn` is not allowed; instead run two `update`s back to back that each push a different ask) → both asks present.
  - `list()` with a file containing `{` (corrupt) in `missions/` → the corrupt one skipped, others returned.
  - `remove("M-01")` → `get` null; nothing else in the data dir removed.
  - `prStage(null) === "unknown"`; `{open:true,merged:false,next:"approve"}` → `"review"`; `next:"push"` → `"fix"`; `next:"merge"` → `"merge"`; `{open:false,merged:true, envs:[{production:true,on:false}]}` → `"rolling"`; with `on:true` → `"live"`; `{open:false,merged:false}` → `"closed"`.
  - `missionPending`: cards whose `run` is in `m.tasks` are returned; asks with `status === "answered"` are returned; `confirmed` are not.
  - `missionSummary`: `done.checked/total` counts; `running` = runs in `m.tasks` whose status is `"running"`; `pending` = cards + answered asks.
  - `unfiled`: a run in an active Mission's `tasks` is not unfiled; a run only in a `done` Mission is unfiled; a card whose run is in a Mission is not unfiled; a PR in a paused Mission is not unfiled.

- [ ] **Step 2: Run** `bun tests/missions.ts` — Expected: FAIL (`Cannot find module '../src/missions'`).

- [ ] **Step 3: Implement `src/missions.ts`** with the signatures above. JSON files written via temp file + `renameSync` (as `src/runtime/cards.ts` does). Validation inside `update` re-applies the caps (title 120, goal 400, done text 200, ask who 80 / what 400 / answer 2000, material title 200, ref 2000) and refuses an unknown `status`. `prStage` mapping: open → `next` in {`approve`,`nudge`,`qa`,`ask`} → `review`, `push` → `fix`, `merge` → `merge`, other/null → `review`; merged → `live` when every `production` env is `on === true` and there is at least one, else `rolling`.

- [ ] **Step 4: Run** `bun tests/missions.ts` — Expected: all `ok`, exit 0.

- [ ] **Step 5: Commit**
  ```bash
  git add src/missions.ts tests/missions.ts
  git commit -m "feat(missions): a Mission store and the views the pages read"
  ```

### Task 2: Mission routes

**Files:**
- Create: `src/mission-routes.ts`
- Modify: `src/server.ts` (construct after `projectOverview` ~line 663; mount after the `prWatch.handle` line ~745)
- Test: `tests/missions.ts` (append a routes section)

**Interfaces:**
- Consumes: Task 1 exports; `hasSession` from `src/csrf.ts`.
- Produces:
  ```ts
  export type MissionDeps = { dataDir: string; session: string;
    runs: () => { id: string; title: string; status: string; workflow: string }[];
    openCards: () => CardRef[];
    prRows: () => (PrRow & { title: string; url: string; repo: string; number: number })[] | null;   // null when PR watch is off
    artifacts?: () => { id: string; title: string; url: string | null }[] };
  export function createMissionRoutes(d: MissionDeps): { handle(req: Request, url: URL, who: { kind: string }, writing: boolean): Promise<Response | null>; store: MissionStore };
  ```
  Routes (all JSON; `null` for any other path):
  | Method + path | Body | Answers |
  |---|---|---|
  | `GET /api/missions` | — | `{ missions: Summary[], unfiled: { tasks: number, prs: number, cards: number } }` |
  | `POST /api/missions` | `{ title, goal?, done?: string[], emoji? }` | 201 the Mission |
  | `GET /api/missions/unfiled` | — | `{ tasks: Run[], prs: PrRowView[], cards: CardRef[] }` |
  | `GET /api/missions/<id>` | — | `{ mission, pending: {cards, answers}, tasks: {id,title,status,found}[], prs: {id,title,url,stage,found}[], materials: Material[] }` |
  | `POST /api/missions/<id>` | `{ title?, goal?, status?, emoji? }` | the Mission |
  | `POST /api/missions/<id>/done` | `{ add?: string } \| { toggle: string } \| { remove: string } \| { evidence: { id, pr } }` | the Mission |
  | `POST /api/missions/<id>/link` | `{ kind: "task" \| "pr", ref: string, on: boolean }` | the Mission |
  | `POST /api/missions/<id>/materials` | `{ add: { kind, title, ref } } \| { remove: string }` | the Mission |
  | `POST /api/missions/<id>/asks` | `{ add: { who, what } } \| { id, status?, answer? }` | the Mission |
  | `POST /api/missions/<id>/delete` | `{}` | `{ ok: true }` |

  Rules: desktop read without session → 401 `{code:"session"}`; phone write → 403 `desktopOnly`; unknown id → 404; bad body → 400 with `error`; a done item with `evidence.kind === "pr-live"` is reported `checked: true` in the GET when `prStage` of that PR is `live` (stored `checked` untouched). Material `ref` for kind `link` must parse as `http(s):` URL; for `file` it must be an absolute path or start with `~/`; a `javascript:` ref → 400.

- [ ] **Step 1: Write the failing tests** (append to `tests/missions.ts`; call `handle` directly with `new Request("http://127.0.0.1/api/missions", …)` and `who = { kind: "desktop" }`, session via the `x-crew-session` header):
  - no session → 401; with session `GET /api/missions` → `{missions:[], unfiled:{tasks:2,prs:1,cards:1}}` for fake deps with 2 runs, 1 PR, 1 card.
  - `POST` create → 201, then `GET /api/missions/M-01` shows `tasks:[]`; `link {kind:"task",ref:"R-001",on:true}` → overview `unfiled.tasks === 1`, mission page `tasks[0].found === true`.
  - linking `R-999` (not in `runs()`) → stored; page shows `found:false`; still 200.
  - `prRows` returns null → page `prs[0].stage === "unknown"`, `found:false`.
  - done item with `evidence:{id:"d1",pr:"acme/api#12"}` and that PR merged + production on → GET reports it checked.
  - `materials add {kind:"link",ref:"javascript:alert(1)"}` → 400; `{kind:"link",ref:"https://example.com/doc"}` → 200.
  - phone write → 403 `desktopOnly`; `GET /api/missions/M-77` → 404.
  - no payload key or value matches `/\bcost\b|\busd\b|price|token_?count/i` (`JSON.stringify` of every response).

- [ ] **Step 2: Run** `bun tests/missions.ts` — Expected: FAIL (`Cannot find module '../src/mission-routes'`).

- [ ] **Step 3: Implement `src/mission-routes.ts`**, then wire `src/server.ts`:
  - `runs: () => runtime.engine.list().map(r => ({ id: r.id, title: r.title, status: r.status, workflow: r.workflow }))` (use the Run fields the engine exposes; check `src/runtime/engine.ts` `Run`).
  - `openCards: () => runtime.engine.cards.list({ open: true }).map(c => ({ id: c.id, run: c.run, kind: c.kind, title: c.title }))`.
  - `prRows`: from `prWatch.view()` — `rows` (open; `merged:false`, `next: r.next?.kind ?? null`) plus `merged` (`open:false, merged:true, next:null`); return `null` when `view().enabled === false`.
  - mount: `{ const rm = await missionRoutes.handle(req, url, who as any, writing); if (rm) return rm; }` right after the `prWatch.handle` line.

- [ ] **Step 4: Run** `bun tests/missions.ts` — Expected: PASS. Also `bun tests/route-names.ts` and `bun tests/privacy.ts` — Expected: route-names passes; privacy shows no new failure from these files.

- [ ] **Step 5: Commit**
  ```bash
  git add src/mission-routes.ts src/server.ts tests/missions.ts
  git commit -m "feat(missions): read and edit Missions over Studio's session"
  ```

### Task 3: Missions overview, Mission page and Unfiled in the browser

**Files:**
- Create: `public/missions.js`, `public/missions.css`
- Modify: `public/index.html` (link `missions.css` with the other stylesheets; `<script src="/missions.js"></script>` after `projects.js`), `public/backbone.js` (`BACKBONE` gets `["missions", "flag", "Missions", "任務目標"]` first; `OWNED` gets `mission: "missions", unfiled: "missions"`), `public/app.js:78` (default `"missions"` instead of `"board"`)
- Test: `tests/missions-ui.mjs`, `package.json`

**Interfaces:**
- Consumes: Task 2 routes.
- Produces (DOM hooks the UI test and later phases use):
  - overview: `[data-missions]`, each row `[data-mission-row="M-01"]` with `[data-done-chips]` (`.chip.on` per checked item), `[data-pending-count]`, `[data-running-count]`; the Unfiled notice `[data-unfiled-notice]`; new form `[data-mission-new]`.
  - page: `[data-mission-page="M-01"]:not([data-loading])`; sections `[data-sec="pending"]` (cards: `[data-pending-card]`, answered asks `[data-pending-ask]`), `[data-sec="running"]` (`[data-task-row]`, `[data-pr-row]` each with `[data-stage]` = `PrStage`), `[data-sec="materials"]` (`[data-material]`), `[data-sec="asks"]` (`[data-ask]`, status select `[data-ask-status]`); done chips `[data-done-chip="d1"]` clickable.
  - sidebar: section `[data-missions-nav]` with `[data-mission-nav="M-01"]` and a pending badge; `+ New Mission` button `[data-mission-add]`.
  - `routes.unfiled`: `[data-unfiled]` listing Tasks, PRs, cards, each with an "Add to Mission" picker `[data-file-to]`.

  Behaviour (spec §5.3, §5.10):
  - Overview: one row per Mission (emoji, title, goal, done chips, "N waiting on you", "N running"); done Missions folded under "Done (N)". Unfiled notice: "Unfiled: N Tasks, M PRs — add them to a Mission" linking `#/unfiled` (hidden when all zero).
  - Mission page: header (title editable inline, status select active/paused/done, done chips toggle on click); "Waiting on you" first, the first item expanded, the rest one line each (cards link to their existing card view `#/run/<run>?card=<id>`; answered asks have "Confirm"). "Running" lists Tasks (link `#/run/R-…`) and PRs with a dot track of stages (review → fix → merge → rolling → live) and the current one pulsing; a PR row links to `#/prs?pr=<id>`. Materials list (icon by kind · title · source); add by pasting a URL or a path. Asks table with who/what/status/answer link.
  - Empty states: no Missions → one card "Start your first Mission" with the new-Mission form focused.
  - Refresh: re-fetch the open page on the existing live events (`window.onLive` / SSE the board uses) and on `visibilitychange`; never more than once per second.
  - Motion: rows stagger in (≤ 240 ms), the current PR stage pulses; all off under `prefers-reduced-motion`.
  - Every string through `T(en, tw)`; every user value set as `textContent` (h() children), never `innerHTML`.

- [ ] **Step 1: Write the failing UI test** `tests/missions-ui.mjs`, modelled on `tests/projects-ui.mjs` (spawn `bun src/server.ts` with `CREW_DATA` temp, `CREW_SESSION_TOKEN: 'test-session'`, stub providers; seed two runs with `harness`-style fixtures or by writing `data/missions/*.json` directly plus one open card via the engine fixture used by `tests/projects-fixture.ts`):
  - `GET /` lands on `#/missions` (no hash) and shows `[data-missions]`.
  - with no Missions: the "Start your first Mission" form is visible; typing "Payments migration" + Enter → row `[data-mission-row="M-01"]` appears and the sidebar shows `[data-mission-nav="M-01"]`.
  - open the page: add done items "Dual-write on", "Backfill done" → two chips; clicking the first → `.on`, overview shows `1/2`.
  - link Task `R-001` via `[data-file-to]` on `#/unfiled` → the Unfiled notice count drops by one; the Mission page lists `[data-task-row="R-001"]`.
  - a seeded open card on `R-001` → `[data-sec="pending"] [data-pending-card]` count 1 and the sidebar badge shows 1.
  - add an ask, set status "answered" → it appears under Waiting on you; "Confirm" removes it.
  - a material with title `<img src=x onerror=alert(1)>` renders as literal text (`innerText` contains `<img`; no `img` element inside `[data-material]`).
  - a PR linked while PR watch is off → `[data-stage="unknown"]`.
  - page text never matches the `COST` regex; no horizontal scroll at 390 px (`scrollWidth <= innerWidth`), light and dark; screenshots to `tests/out/missions/`.
  - zh-TW: with `crew.lang = zh-TW` the overview heading reads "任務目標".
  Register in `package.json`: `"test:missions": "bun tests/missions.ts && node tests/missions-ui.mjs"`, and append `&& bun run test:missions` to `test`.

- [ ] **Step 2: Run** `node tests/missions-ui.mjs` — Expected: FAIL (`[data-missions]` never appears).

- [ ] **Step 3: Implement** `public/missions.js`, `public/missions.css` and the three small edits (index.html, backbone.js, app.js). Sidebar section built like `public/projects.js:38` (`section.nav-proj` pattern, placed before the projects section).

- [ ] **Step 4: Run** `bun run test:missions && bun tests/route-names.ts && bun tests/public-globals.ts && node tests/board-ui.mjs && node tests/projects-ui.mjs` — Expected: all pass (board-ui may assert `#/` lands on Board: if so, update that assertion to `#/board` explicitly and say so in the PR).

- [ ] **Step 5: Look at it.** Start Studio on temporary data, open `http://127.0.0.1:<port>/#/missions` in a Chrome app window (`open -na "Google Chrome" --args --app=<url>`), check 1440 and 390 px, light and dark, en and zh-TW against the prototype's look.

- [ ] **Step 6: Commit**
  ```bash
  git add public/missions.js public/missions.css public/index.html public/backbone.js public/app.js tests/missions-ui.mjs package.json
  git commit -m "feat(missions): Studio opens on Missions; a Mission page and Unfiled"
  ```

### Task 4: Unit doc and the PR

**Files:**
- Create: `docs/units/missions.md`

- [ ] **Step 1: Write `docs/units/missions.md`**: what a Mission is (spec §5.1), the data file, each route and its auth, what each view shows and from where (engine, PR watch), what phase 1 does not do (review room, Firstmate, Here, removals), and the Review Focus cases as "what happens when…".

- [ ] **Step 2: Run** `bun run test:core` and `bun run test:missions` — Expected: pass (report any pre-existing failure with its output, e.g. `tests/privacy.ts` denylist hits in files this branch did not touch).

- [ ] **Step 3: Company-information review.** Dispatch a fresh reviewer on the whole branch diff (`git diff origin/main...HEAD`) and every commit message with this brief: "Find any employer, product, internal tool, colleague handle, internal page id, internal metric or private path. Generic examples only." Fix what it finds before opening the PR.

- [ ] **Step 4: Commit and open the PR** (template: `bun scripts/contribution-templates.ts --repo <owner>/crew-studio --pr`; body has Summary / Evidence / Merge Danger; check it with `--check-body`). Push and open only after the captain says so.
  ```bash
  git add docs/units/missions.md
  git commit -m "docs(missions): the unit doc for phase 1"
  ```
