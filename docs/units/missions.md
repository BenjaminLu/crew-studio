# Unit missions: Missions, phase 1

What: a Mission is a goal the captain is driving for days, with the Tasks, PRs, materials and asks that serve it. Studio now opens on Missions; each Mission has a page, and work that no Mission claims is listed under Unfiled. Spec: `docs/superpowers/specs/2026-12-14-mission-centered-studio-design.md` (§5.1 what a Mission is, §5.3 the Mission page, §5.9 phases). This is phase 1 of §5.9.

Why: the unit of the captain's work is not one workflow run but a goal that spans several Tasks, PRs, documents and people. Studio only saw the Tasks and PRs.

## Data

One file per Mission: `data/missions/<id>.json` (ids `M-01`, `M-02`, ...). It stores references only, never copies of a Task or PR:

- `title` (120 chars), `goal` (400), `status` (`active`, `paused`, `done`), `emoji`.
- `done`: the "Done when" items, each `{id, text, checked, evidence}`; evidence is `null`, `{kind:"link", url}` or `{kind:"pr-live", pr}`.
- `tasks`: Task ids. `prs`: `owner/repo#N`. Both are strings of at most 200 characters, matched case-insensitively everywhere (link, page, waiting count, Unfiled).
- `materials`: `{id, kind (link|pr|file|folder|artifact|room), title, ref, source, addedAt}`.
- `asks`: `{id, who, what, status (open|asked|answered|confirmed), answer, at}`.
- `prLive`: linked PR → when it was first seen live (PR watch's live time). Kept only for a linked PR; unlinking drops it.

Caps: 100 done items, 200 Tasks, 200 PRs, 500 materials, 500 asks. Writes are atomic (temp file, rename) and run under a per-Mission lock that re-reads the file inside the lock. A file of the wrong shape is skipped as corrupt, so no route trips over it.

## Routes

All live in `src/mission-routes.ts`, mounted in `src/server.ts`.

Auth: a desktop read needs Studio's session, otherwise 401 `session`. Every write (POST) from a phone is 403 `desktopOnly`; the page reads `/api/remote/me` and draws no write control on a phone. A body that is not a JSON object, or fails validation, is 400 with `{error}`. A missing Mission is 404 `notFound`. A read failure is 500.

| Route | Does | Answers |
| --- | --- | --- |
| `GET /api/missions` | records PRs seen live and ticks their done items (as the page does); summaries: title, goal, status, done count, number waiting on the captain, running Tasks, `prs` (its PRs by stage: `{total, fix, merge, review, rolling, live, closed, unknown, missed}`); plus counts of unfiled work, `prsOpen` the unfiled PRs not live; `pathPicker` as on a Mission's read | `{missions, unfiled, pathPicker}` |
| `POST /api/missions` | create, in one write; body `{title, goal?, done?, materials?, prs?, emoji?}`. A `done` item is a string or `{text, checked}` (blank ones skipped); `materials` are checked as `/materials` checks them (at most 100, a repeated `kind`+`ref` kept once); `prs` are `owner/repo#N` (kept once, whatever the case). Every part is checked before anything is written: a refusal (400) creates nothing and uses up no id | 201 with the Mission |
| `POST /api/missions/intake` | desktop with Studio's session only; `{source}` is `{kind:"github", ref}` (`owner/repo#N` or its issue or PR link), `{kind:"file", path}` (absolute or `~/`), `{kind:"text", text}` or `{kind:"url", url}`. Reads the document and drafts from it (`src/mission-intake.ts`, below); creates and changes nothing | `{title, goal, done:[{text, checked}], materials:[{kind, ref, title}], prs, notes:[{code, en, tw}], from:{kind, label}}`. 400 a source it cannot tell or a file type it does not read, 404 no such file, issue or PR, 413 over 2 MB, 501 a Word-type file off macOS, 502 GitHub failed (fixed words, never its output), 503 `notConnected` no GitHub token |
| `GET /api/missions/unfiled` | work no active or paused Mission claims; each PR as a Mission page shows it, the ones not live first | `{tasks, prs, cards}` |
| `GET /api/missions/<id>` | one Mission with its Tasks, PRs (stage, PR watch's row, missed services; the captain's first), what waits on the captain, materials | the page object |
| `POST /api/missions/<id>` | edit `title`, `goal`, `emoji`, `status`. Setting `done` always goes through; the answer adds `notLive`, the PRs not in production yet (`{id, title, stage}`) | the Mission |
| `POST /api/missions/<id>/done` | `{add}`, `{set, checked}`, `{remove}` or `{evidence:{id, pr}}`. A tick is set, never flipped, so two stale tabs sending the same click agree; `{toggle}` is refused (400) | the Mission |
| `POST /api/missions/<id>/link` | `{kind: "task"\|"pr", ref, on: true\|false}`; references match case-insensitively and are never duplicated | the Mission |
| `POST /api/missions/<id>/materials` | `{add:{kind, ref, title?}}`, `{addMany:[{kind, ref, title?}]}` (1 to 100; every one is checked before any is added, a `kind`+`ref` already listed is skipped) or `{remove}`; `link` must be http(s), `file` and `folder` an absolute path or `~/`, `pr` is `owner/repo#N` | the Mission |
| `POST /api/missions/pick-paths` | desktop with Studio's session only; macOS's open panel for files and folders, several at once (`src/folder-picker.ts` `pickMany`, AppKit through `osascript -l JavaScript`, the prompt an argument after `--`) | `{paths:[{path, folder}]}` or `{cancelled:true}`; adds nothing. 501 `unsupported` off macOS, 409 `busy` while any Finder dialog (this one or Add local project's) is open, 504 after five minutes |
| `POST /api/missions/<id>/asks` | `{add:{who, what}}`, `{remove}` or `{id, status?, answer?}` | the Mission |
| `POST /api/missions/<id>/delete` | move the file to `missions/.trash/<id>-<time>.json` (gone from every page and list, restorable by moving it back); its Tasks and PRs are not touched and are Unfiled again | `{ok:true}` |

## Starting from a document

Spec: `docs/superpowers/specs/2026-12-16-mission-from-document-design.md`. A Mission starts from the document that
describes the work; reading and drafting change nothing, and the captain creates the Mission from the edited draft.

- **Sources** (`readSource` in `src/mission-intake.ts`, at most 2 MB each):
  - GitHub issue or PR: `GET https://api.github.com/repos/o/r/issues/N` with Studio's token (`findToken`: env, settings
    or `gh`). The fetch and the token are injected (`intake` in `MissionDeps`, set in `src/server.ts`); routes made
    without them answer "GitHub not connected", so a test never reaches the network.
  - a file: `.md .markdown .txt` as they are; `.html .htm` through `htmlToText` (headings, list items, checkboxes, a
    Confluence task list's ticks and http(s) links kept; scripts, styles and the head dropped); `.docx .doc .rtf .odt`
    through `textutil -noload -nostore -convert txt -stdout <copy>` (an argument vector through the folder picker's
    runner, no shell; macOS only, else 501). textutil reads Studio's own temporary copy of the bytes Studio checked, and
    `-noload` keeps it from fetching what a document points at (an `<img>` or `<link>` in an HTML file named `.docx`).
    A file is opened once, without blocking and without following a link at the last step, and checked with `fstat` on
    that descriptor (a FIFO is refused at once, nothing can be swapped in between); a symlink is read only when its
    target's extension is one Studio reads, and that extension decides how. A `.doc` that is really HTML (Confluence's Word export, MIME with quoted-printable) is read as
    HTML without textutil: textutil "succeeds" on it and answers the MIME source. A PDF or another type is refused with
    the reason. A folder is refused.
  - pasted text, read as Markdown; a link that is not GitHub is never fetched (Studio signs in nowhere).
- **Drafting** (`draftFromText`, pure): the title is GitHub's, else the first `# ` heading, else the first line (cut
  at a sentence, or between words, at 120). The goal is the first paragraph under Goal, Summary, Overview, Why,
  Background, 目标, 目標, 背景, 摘要, 概述 or 为什么, else the first paragraph after the title; a paragraph of links only
  or one ending in a colon (a lead-in) is skipped; at most 400 characters, cut at a sentence end. Done items are every
  checkbox, and the list items under Acceptance criteria, Definition of done, Done when, Success criteria, 验收条件,
  驗收條件, 完成条件, 完成條件, 成功标准, 成功標準 or DoD (sub-headings included, until a heading of the same level);
  once each, `[x]` ticked, 200 characters, at most 30. A plain line that is only one of these names (Word's headings
  after textutil, or `**Goal:**`) counts as that heading, and its section ends at the next paragraph. Materials are the
  source first (a PR is a `pr` material and is linked; an issue or link a `link`; a file a `file`; pasted text none),
  then the text's http(s) links, once each, titled by their link text, at most 20. Fenced code is never read. No regular expression runs unbounded over a line: headings drop their closing `#`s by a
  loop, link and emphasis patterns are length-bounded, lines over 8 KB are text only, and `htmlToText` is one indexOf
  pass over the tags, so no document can stall the server. Notes say
  what was not found (`noTitle`, `noGoal`, `noDone`), what was left out (`doneCapped`, `linksCapped`) and that a link
  was not read (`urlNotRead`), in English and 繁體中文. Nothing is invented: what the document lacks stays empty.

## Starting a Task on a Mission

Spec: `docs/superpowers/specs/2026-12-16-mission-start-task-design.md`. A Task started from a Mission page is the same
start as the Tasks page's: nothing about the workflow, its inputs, the crew, the sandbox, gates, CI waits or merge
authorization changes. The only difference is where the Task is filed.

- **Server.** `POST /api/wruns` (and `/api/tasks`, its alias) takes a top-level `mission` (`M-NN`). It is checked first,
  before the workflow and before any Task id is allocated: a Mission that is missing or `done`, or a `mission` that is not
  a string, is 409 `mission_unavailable` with its typed failure (`invalid-input.params`). An active or paused Mission
  takes it. The start then runs unchanged (workflow, held and selectable checks, declared inputs, the own-workflow
  staffing confirmation `staffing_confirmation_required`, the board-staffed start guard). Once the Task exists, the
  injected `missions.onStarted(runId, missionId)` (`missionStart` in `src/missions.ts`, wired in `src/server.ts`) adds it
  to the Mission's `tasks[]` under the Mission's lock. The answer is the run view plus `mission` and `missionLinked`;
  a link that fails (the Mission deleted between the check and the link) keeps the Task and answers
  `missionLinked: false`. `mission` never becomes a workflow param. A phone's start is refused as every phone write to
  the run routes is (403 `desktopOnly`).
- **Page.** Running has **Start a task** (開任務) beside From Unfiled, on the Mac and only while the Mission is
  not done. It opens a panel on the page (no browser dialog of its own):
  - the workflow choice: `/api/wf`'s workflows, the ones the Tasks page offers (selectable, none held);
  - the project picker and declared inputs, drawn by runtime's own `startProjectPicker` and `startParamInputs`;
  - "This time", one line that names the Task (without it the Task takes the Mission's title);
  - the brief, prefilled from the Mission: title, goal, the done items not ticked yet, materials (title and reference)
    and linked PRs not already a material. The captain edits it; it is sent after the one line.
  - Start calls runtime's `startOwnRun`, so the staffing confirmation (`staffingConfirm`) shows as it does on the Tasks
    page; Cancel there starts nothing and the panel keeps what was typed. A refusal shows in the panel. After a start
    the page refetches and the Task is under Running; ⌘-click (Ctrl-click) on Start opens `#/run/<id>` instead.
  - `public/runtime.js` exposes these as `window.crewStart` (`workflows`, `fields`, `blocked`, `start`); a helper that
    redraws `#/runs` redraws the Mission page instead while it is open. Nothing is copied into `missions.js`.
- Materials are written into the brief as paths and links, never copied into the round's sandbox: whether an agent can
  read one is its workflow's and sandbox's rule.

## PR stage

A PR's stage comes from PR watch (`prRows` in `src/server.ts`), matched by `owner/repo#N`:

- open and `next.kind` is `fix` gives `fix`; `merge` gives `merge`; anything else gives `review`.
- merged: PR watch's live verdict decides (`ship.live`, which is `R.shipState` of the environments or the captain's
  mark by hand, or the row on the Live tab): true gives `live`, false gives `rolling`. So a partial rollout (staging on,
  production not yet) is `rolling`, and a row whose production is read from several manifests is live when any one runs
  it, as on the Pull requests page. Only a row with no verdict (an older adapter) falls back to every production env on.
- no row (PR watch off, or Studio does not know the PR) gives `unknown`. PR watch lists only open and merged pull requests, so the adapter passes only those: a PR closed without merge has no row and reads `unknown`. (`prStage` would answer `closed` for a closed row, but no route reaches it in phase 1.)

Every read that sees a linked PR live (the overview `GET /api/missions` or the Mission page) records it in `prLive`
and ticks a done item with `pr-live` evidence for it, under the Mission's lock. PR watch drops a live row 14 days after it
went live, so neither may depend on the row still being there: a PR with no row and a recorded live time reads `live`
(`gone`, "No longer followed by Pull requests"), counts as live on the overview and is not in the finish warning. A row
that reads not live again (a hand mark undone, from a Mission page or the Pull requests page) clears the record.

## PR tracking

The captain follows every PR until it is live. Every fact comes from PR watch's own rows (`view()`: `rows` and `merged`,
the same answer the Pull requests page reads); `src/server.ts` hands each row over whole, and `prWatchOf`
(`src/missions.ts`) copies only what the Mission page draws, checking each field's type. Nothing re-derives a step, a
wait or a verdict.

- **What it waits on**: an open PR shows PR watch's next step and "waits on …" (`next`, `approvals`); a merged PR not in
  production its "waits on <environment>" (`ship.waits`). The words are the Pull requests page's own: `public/prs.js`
  exposes `window.crewPrView` (`nextWord`, `openWaits`, `shipNext`, `envChips`) and its rows use the same functions.
- **Environments**: the row's chips, drawn by `envChips`, so names, on/off/unknown and their titles (the services of a
  several-manifest environment and the "may be missed" lines) are the Pull requests page's.
- **Marked in production by hand**: "Marked by hand" with Undo (`POST /api/prs/ship/undo`, PR watch's route; not on a phone).
- **A service a release may have missed**: PR watch's own rule, `asksCaptain` in `src/pr-watch-missed.ts` (judged
  needs_update, not marked not needed; the same rule as the row's "a service still lags" and the release brief), over
  both kinds of candidate: a partial release and an open deploy PR that leaves the service behind (`prMissed`). The row shows "A release may have missed <services>", in the warning colour, linked to `#/prs?pr=<id>`
  where the evidence and Not needed are.
- **Order**: on a Mission page the PRs that wait on the captain come first (a fix, a merge, a missed service; the row
  carries a bar), the rest in the order they were linked. On Unfiled the PRs not live come first.
- **Overview**: each Mission's row lists its PRs by stage, non-zero only, the captain's first and coloured: "1 needs a
  fix · 1 ready to merge · 2 may be missed by a release · 2 in review · 1 rolling out · 1 stage unknown · 3 live". Every
  PR live and none missed: "All PRs live". No PR: no line. At the top one line links to Unfiled: "3 PRs not live yet are
  in no Mission" (`prsOpen`: Unfiled PRs not live, open or merged), with Tasks and cards waiting on the captain added only
  when there are any ("2 Tasks and 1 card waiting on you are in no Mission").
- **Finishing**: choosing Done while a PR is not live (any stage but live or closed; unknown counts) shows "2 PRs are not
  live yet: …" on the page with Finish anyway and Keep it going. Nothing is saved until Finish anyway; no browser dialog.
  The route stays permissive: the captain decides.
- **Not shown**: drift (`pr_drift`) and a rollback or incident are events in Studio's log and the Pull requests page's
  timeline, not fields of `view()`'s rows, so the Mission page does not show them yet.

## Unfiled

A Task, PR or open card is Unfiled when no active or paused Mission references it (for a card: references its Task). A `done` Mission no longer claims its work, so that work returns to Unfiled. `#/unfiled` lists it, each with an "Add to Mission" picker that calls the `link` route.

## UI

- Overview (`#/missions`, the home): one line for what no Mission follows (PRs not live yet, Tasks, cards), then one row per Mission with done count, its PR line, waiting count and running count; done Missions folded; the new-Mission card across the grid.
- New Mission: **Start from a document** (從文件開始) is the default. One field takes a GitHub issue or PR, a path or a link (the page tells which; anything else is refused on the page), **Finder** (only when the overview's read carries `pathPicker`; the first thing chosen, which must be a file, is read at once) and **or paste text…** (a text box; when it holds text, Read reads it). **Read** (讀取) shows the draft: "Draft · from <source>", the title, the goal, each done item with a keep box and its text editable (an item ticked in the document is marked done), a field to add one, each material with a keep box, and the notes. **Cancel** (取消) goes back with the field kept; **Create Mission** (建立任務目標) sends the kept items in one create (a PR is linked only while its material is kept) and opens `#/mission/<id>`. A missing title is said on the page. **Just a name →** (只取個名字) is the quick form as before. Every edit lives in the page's state, so a refresh never loses it; no browser dialog.
- Mission page (`#/mission/<id>`): title, status and the "Done when" chips (each with a × that removes it); then Waiting on you (open cards of the Mission's Tasks and answered asks) first; Running (Tasks, and PRs with their stage, what they wait on, environments and missed services, and a link to Unfiled); Materials; Asks (each with a × that removes it).
- Deleting: the trash button beside the status asks on the page (never a browser dialog), naming the Mission and how many of its Tasks and PRs go back to Unfiled; the focus starts on Cancel. Delete returns to the overview. A phone has no button.
- Materials: paste a link, a path (one ending in `/` is a folder), a PR or an id; or, on the Mac, **Choose in Finder…** (從 Finder 選…) picks files and folders, several at once. Each comes in titled by its name with its path beside it (a folder with the folder icon); a path already listed is skipped and the toast says how many; Cancel changes nothing. The button shows only when the Mission's read carries `pathPicker: true` (macOS, desktop).
- A PR row and a PR material link to `#/prs?pr=<id>`: the Pull requests page opens the tab that holds it (open, Merged, Live), marks the row, scrolls it into view and focuses it. The tab is chosen again when the page's fresh read has the row on another tab (marked or undone from a Mission page meanwhile).
- On a paired phone the pages read only: no new-Mission form, no add, remove, link or picker, and the chips, status and fields are locked, with a note to make changes on the Mac.
- Motion: the current PR stage and a running Task's dot pulse three times, then rest; none with reduced motion.
- Unfiled (`#/unfiled`).
- Sidebar (phase 5's UI half, pulled forward; docs/units/backbone-nav.md): the Missions item first, with the number waiting on the captain; right under it, the Missions section listing each active or paused Mission (paused ones dimmed and marked Paused), closed by + New Mission; then Unfiled, whose count is the overview's one line (PRs not live yet, Tasks and cards in no Mission). The Board, Tasks and Library left the sidebar and light Missions when open; so does `#/firstmate` (Firstmate opens from the floating button). With no active or paused Mission the section is not drawn (the overview has the form).
- Missions is home: an empty hash opens `#/missions`. The first-run Firstmate welcome is shown above the Missions overview, and redraws in place when the account or Firstmate state changes.
- Every user value is a text child, never markup, and never passes through `T()`: in 简体中文 only Studio's own words convert, what the captain typed (who, what) stays as typed. Freshness: the page's stream, its reconnect and the tab becoming visible refetch what is open, at most once a second.

Files: `src/missions.ts`, `src/mission-routes.ts`, `src/mission-intake.ts`, `public/missions.js`, `public/missions.css`; tests `tests/missions.ts`, `tests/mission-intake.ts` (drafting samples, sources, the intake and create routes with a stub fetch and runner), `tests/mission-start.ts` (a Task started on a Mission: the link, every refusal, the staffing confirmation), `tests/missions-ui.mjs`, `tests/missions-fixture.ts`, `tests/missions-pr-ui.mjs` (`bun run test:missions`). `tests/missions-pr-ui.mjs` drives Studio against the fictional GitHub PR watch's suites use and compares each PR on the Mission page and overview with the Pull requests page in the same Studio: open in review, needs a fix, ready to merge, merged on staging only, production partly on (pods), live, marked live by hand (and its Undo), a missed service (and Not needed).

## What phase 1 does not do

- No review room on a material (phase 2), no Firstmate thread per Mission (phase 3), no Here target protocol (phase 4), no removals (phase 5). Phase 5's sidebar change is done (docs/units/backbone-nav.md); no route, page or server code is removed.
- No live read for Firstmate: `missions`, `mission` and `unfiled` are `TOOL_PAGES` of `studio_manual` (`manual/studio/pages/missions.md`), not an observe kind, until a later phase.
- PR follow and grant cards stay in the Inbox; they are not moved onto Mission pages.
- Linking is the captain's: the page, Unfiled, or a Task started from the Mission page (linked by that start). Nothing else files work.
- No model drafts a Mission, and no PDF or signed-in website is read (paste the text); having Firstmate rewrite a draft is a later step.

## What happens when...

- A referenced Task or PR is gone: the reference is kept and shown with `found: false`, titled by its id; it is never dropped silently. The captain can unlink it.
- Two tabs write at once: each write re-reads the file under the Mission's lock and applies only its own change, so neither tab's edit is lost; `updatedAt` always moves forward. A done chip sends the state it sets (`{set, checked}`), so two stale tabs clicking the same chip both tick it rather than cancel out.
- The text carries markup or is long: markup is shown as plain text. Titles, goals, done items, asks and material fields are cut to their caps on save; a reference longer than 200 characters is refused with 400.
- PR watch is off: PR rows are unavailable, so every PR on a Mission reads "Stage unknown"; Tasks, materials and asks are unaffected.
- PR watch answers rows of another shape (missing fields, wrong types, not a list): each odd row is skipped or read as
  far as its fields allow; no route answers 500 for it.
- A card belongs to a Mission's Task: it shows under Waiting on you on that Mission and counts in its pending number (and the sidebar badge); it does not show in Unfiled.

## Known limits

- A PR Studio no longer knows, a PR closed without merge and a PR with watch off all read "unknown"; they are not told apart yet.
- A PR is recorded live only when Studio reads the Mission (overview or page) while PR watch still lists it live: one that
  went live and was dropped within a time no one opened Studio reads "unknown".
- With many active Missions the section's list scrolls past 30% of the window height; + New Mission stays below it.
