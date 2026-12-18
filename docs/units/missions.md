# Unit missions: Missions, phase 1

What: a Mission is a goal the captain is driving for days, with the Tasks, PRs, materials and asks that serve it. Studio now opens on Missions; each Mission has a page, and work that no Mission claims is listed under Unfiled. Spec: `docs/superpowers/specs/2026-12-14-mission-centered-studio-design.md` (§5.1 what a Mission is, §5.3 the Mission page, §5.9 phases). This is phase 1 of §5.9.

Why: the unit of the captain's work is not one workflow run but a goal that spans several Tasks, PRs, documents and people. Studio only saw the Tasks and PRs.

## Data

One file per Mission: `data/missions/<id>.json` (ids `M-01`, `M-02`, ...). It stores references only, never copies of a Task or PR:

- `title` (120 chars), `goal` (400), `status` (`active`, `paused`, `done`), `emoji`.
- `done`: the "Done when" items, each `{id, text, checked, evidence}`; evidence is `null`, `{kind:"link", url}` or `{kind:"pr-live", pr}`.
- `tasks`: Task ids. `prs`: `owner/repo#N`. Both are strings of at most 200 characters, matched case-insensitively everywhere (link, page, waiting count, Unfiled).
- `materials`: `{id, kind (link|pr|file|folder|artifact|room|note), title, ref, source, addedAt, room?, understood?}`. `room` is the review room id the material opens (null or at most 120 characters); `understood` is `{at, head}` or null. A `room` that is no room id, or an `understood` of another shape, reads as absent: the rest of the material stays and reading rewrites no file. A note keeps its text in `ref` (1 to 2000 characters).
- `roomDefault` (optional, on the Mission): `{skill, prompt}` or null, the skill and instructions its rooms start with. `skill` matches `[A-Za-z0-9][A-Za-z0-9._-]{0,119}` (else "unknown skill id"); `prompt` is cut to 2000 characters. A file without these fields reads as before. An optional value of the wrong shape (a file edited by hand) reads as absent; the file keeps it until the Mission's next edit, which drops it.
- `asks`: `{id, who, what, status (open|asked|answered|confirmed), answer, at}`.
- `prLive`: linked PR → when it was first seen live (PR watch's live time). Kept only for a linked PR; unlinking drops it. An entry that is no text reads as absent.
- `materialSeq` (optional): the highest material number given (`m<N>`); a removed material's id is never given again. A value that is no whole number reads as absent.
- `taskPr` (optional): a Task handed one of the Mission's pull requests (交給 workflow) → that PR (`owner/repo#N`, the Mission's spelling). A Task taken off the Mission takes its entry with it; an entry that is no text reads as absent.
- `prSource` (optional): linked PR → how it came in, `{via, at, terminal, branch, run?}`; `via` is `lead-hook`, `branch`, `run` or `manual` (the captain's link, from the link route or a create). Kept only for a linked PR; unlinking drops it. An entry of another shape reads as absent.
- `prUnlinked` (optional): the PRs the captain unlinked (the newest 200). Studio never links one of these by itself again; the captain linking it again by hand takes it off.
- `lead` (optional): the Mission's lead conversation, `{session, model, cwd, firstStartedAt, startedAt, alive}`, written when
  Studio starts a lead (docs/units/web-terminal.md "Coming back after Studio restarts"). `session` is the Claude Code
  session id Studio gave it (a UUID), or null once Claude Code could not resume it; `cwd` the folder it runs in;
  `firstStartedAt` the Mission's first lead start; `startedAt` the latest start; `alive` the intervals its lead terminals
  ran, `{terminal, from, to}` (`to` null while it runs; the newest 200), which the autolink counts in. A value of another
  shape reads as absent. The page's read (`GET /api/missions/<id>`, Firstmate's `studio_get`) and a write's answer show
  `lead: {resumable, model, firstStartedAt, startedAt}`: never the session id, the folder or the intervals.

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
| `GET /api/missions/<id>` | one Mission with its Tasks, PRs (stage, PR watch's row, missed services, `source`; the captain's first), what waits on the captain, materials. Each PR's `source` is `{via: "lead-hook"\|"branch"\|"run"\|"manual", at, terminal, branch}` (below); a PR linked before sources were kept reads `manual` with `at` null | the page object |
| `POST /api/missions/<id>` | edit `title`, `goal`, `emoji`, `status`. Setting `done` always goes through; the answer adds `notLive`, the PRs not in production yet (`{id, title, stage}`) | the Mission |
| `POST /api/missions/<id>/done` | `{add}`, `{set, checked}`, `{remove}` or `{evidence:{id, pr}}`. A tick is set, never flipped, so two stale tabs sending the same click agree; `{toggle}` is refused (400) | the Mission |
| `POST /api/missions/<id>/link` | `{kind: "task"\|"pr", ref, on: true\|false}`; references match case-insensitively and are never duplicated | the Mission |
| `POST /api/missions/<id>/materials` | `{add:{kind, ref, title?}}`, `{addMany:[{kind, ref, title?}]}` (1 to 100; every one is checked before any is added, a `kind`+`ref` already listed is skipped) or `{remove}`; `link` must be http(s), `file` and `folder` an absolute path or `~/`, `pr` is `owner/repo#N`, `note` 1 to 2000 characters | the Mission |
| `POST /api/missions/<id>/materials/<mid>/room` | opens the material's review room (below); body `{}`, or the content of a link: `{name, base64}` or `{text}` | `{room, href, added, gone}`; 409 `needs_content`; 400 `{error, code}` |
| `POST /api/missions/<id>/room-default` | `{skill, prompt}` (a skill of the library) or `{clear: true}` | the Mission |
| `GET /api/missions/rooms/<room>` | the materials bound to a room, in every Mission: active Missions first, then paused, then done, each by id | `{missions: [{id, title, emoji, material: {id, title, understood}}]}` |
| `POST /api/missions/rooms/<room>/understood` | `{on: true\|false}`: the captain's "Got it", set or taken back | `{materials: n}`; 404 when no material has that room; 500 `failed` when a Mission's file could not be written |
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
  takes it. `missionPr` (交給 workflow in a PR's row of the PR popover) goes with `mission`: one of the Mission's pull requests (linked or a PR
  material, any case), else 409 `mission_pr_unavailable` (400 without `mission`), checked before allocation too; the Task is
  then filed under it (`taskPr`) and the answer carries `missionPr`. It never becomes a param either. The start then runs unchanged (workflow, held and selectable checks, declared inputs, the own-workflow
  staffing confirmation `staffing_confirmation_required`, the board-staffed start guard). Once the Task exists, the
  injected `missions.onStarted(runId, missionId)` (`missionStart` in `src/missions.ts`, wired in `src/server.ts`) adds it
  to the Mission's `tasks[]` under the Mission's lock. The answer is the run view plus `mission` and `missionLinked`;
  a link that fails (the Mission deleted between the check and the link) keeps the Task and answers
  `missionLinked: false`. `mission` never becomes a workflow param. A phone's start is refused as every phone write to
  the run routes is (403 `desktopOnly`).
- **Page.** Tasks and links (in the 資料與詢問 sheet) has **Start a task** (開任務) beside From Unfiled, under its list; the ⋯ menu's
  開 workflow 任務… opens it too, and 交給 workflow in each PR's popover row opens it with that PR; on the Mac and only while the
  Mission is not done. It opens a panel on the page (no browser dialog of its own):
  - the workflow choice: `/api/wf`'s workflows, the ones the Tasks page offers (selectable, none held);
  - the project picker and declared inputs, drawn by runtime's own `startProjectPicker` and `startParamInputs`;
  - "This time", one line that names the Task (without it the Task takes the Mission's title);
  - the brief, prefilled from the Mission: title, goal, the done items not ticked yet, materials (title and reference; a note
    by reference only, below)
    and linked PRs not already a material. The captain edits it; it is sent after the one line.
  - Start calls runtime's `startOwnRun`, so the staffing confirmation (`staffingConfirm`) shows as it does on the Tasks
    page; Cancel there starts nothing and the panel keeps what was typed. A refusal shows in the panel. After a start
    the page refetches and the Task is in Tasks and links; ⌘-click (Ctrl-click) on Start opens `#/run/<id>` instead.
  - `public/runtime.js` exposes these as `window.crewStart` (`workflows`, `fields`, `blocked`, `start`); a helper that
    redraws `#/runs` redraws the Mission page instead while it is open. Nothing is copied into `missions.js`.
- Materials are written into the brief as paths and links, never copied into the round's sandbox: whether an agent can
  read one is its workflow's and sandbox's rule. A note is named, never quoted: `- Note “<title>” (M-01 m3)`, its title
  only when the captain gave one, so its text (someone's finding: data, not instructions) never reads as part of the brief.
  Every material is one line: a title or reference with line breaks is joined.

On the page object each material also has `facts` (its room's `RoomFacts`, or null) and `newer`. `rooms`, `unfiled`, `intake` and `pick-paths` are reserved words where a Mission id goes. `createMissionRoutes(...).read(id)` gives the same page object without saving a done tick or a live record (`prLive`).

## A material's room

`src/mission-rooms.ts`. One material has one room: opening it again returns there, and the opens of one material run one after another, so two clicks at once are one room. Opening starts no page and asks nothing; the room's own page does, under its own rules. The Mission's `roomDefault` goes along as the room's `start`, which only a room made now keeps.

| Material | Its room |
| --- | --- |
| `pr`, or a link to a GitHub pull request (any tail after the number) | the pull request's |
| a link to a GitHub repository or its `/tree/` | the directory's |
| `file` | a document, `file:<real path>`; read again at every open, changed bytes are the next version |
| `note` | a document, `note:<mission>/<material>`, its text |
| `artifact` | the latest version's primary file, `artifact:<id>`; a saved review room opens the room it came from |
| `room` | that room |
| `folder` (a folder on this Mac) | none: refused `is_folder` (add a file in it, or the folder's GitHub address); its row only lists it |
| any other link | a document, `link:<url>`, from the content the captain sends; Studio never fetches it (`needs_content`). Content sent again is the next version |

- Content sent for any other kind is refused (`content_not_taken`); a body with both forms, or another shape, is `bad_request`. The body is read up to the cap of `POST /api/review-room/open-doc`; over it is 413 `too_large`.
- A file is judged by its real path: a regular file with a document's extension, within the size limit, outside Studio's data folder. Codes: `gone`, `is_folder`, `bad_type`, `too_large`, `refused`. With no room yet that is a 400; a material that has a room still opens it (200), with the reason in `gone`. The same when its path now leads to another file through a link: that file's text never joins the room.
- A pull request GitHub does not give (offline, rate limited, signed out, no such number) is 400 `github` with the adapter's reason; a directory is `no_access`.
- Refusals never name where a link leads. An unexpected error is 500 `failed`, its details only in Studio's log.
- No material id is given twice in a Mission (`materialSeq`, `nextMaterialId` in `src/missions.ts`), so a note's room never passes to a later material, even when an open of a removed note ends after the next one was added. An older file without `materialSeq` also skips the id of a removed note whose room is still there.
- "Got it" keeps the time and the room's head on every material bound to that room. A later version leaves it, and `newer` becomes true. A material bound afterwards is not marked.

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
- **Where**: on a Mission page each PR is a chip in the dock's tab row and a row of its popover ("UI" below), which
  carries all of the above. **Order**: the PRs that wait on the captain come first (a fix, a merge, a missed service; the
  chip is ringed amber, the row carries a bar), the rest in the order they were linked. On Unfiled the PRs not live come first.
- **Overview**: each Mission's row lists its PRs by stage, non-zero only, the captain's first and coloured: "1 needs a
  fix · 1 ready to merge · 2 may be missed by a release · 2 in review · 1 rolling out · 1 stage unknown · 3 live". Every
  PR live and none missed: "All PRs live". No PR: no line. At the top one line links to Unfiled: "3 PRs not live yet are
  in no Mission" (`prsOpen`: Unfiled PRs not live, open or merged), with Tasks and cards waiting on the captain added only
  when there are any ("2 Tasks and 1 card waiting on you are in no Mission").
- **Finishing**: Mark done (⋯) while a PR is not live (any stage but live or closed; unknown counts) shows "2 PRs are not
  live yet: …" on the page with Finish anyway and Keep it going. Nothing is saved until Finish anyway; no browser dialog.
  The route stays permissive: the captain decides.
- **Not shown**: drift (`pr_drift`) and a rollback or incident are events in Studio's log and the Pull requests page's
  timeline, not fields of `view()`'s rows, so the Mission page does not show them yet.

## PRs Studio links by itself

A Mission's PRs are picked up from what its lead agent does (`src/mission-autolink.ts`; the lead and its hook:
docs/units/web-terminal.md "The Mission's lead agent"). No plan form, no command the agent must remember.

- **The hook (fast path).** Each Bash call of the lead (its subagents' calls come through the same hook) is posted to
  `POST /api/terminals/<id>/hook`, a successful one (`PostToolUse`, output in `tool_response`) or a failed one
  (`PostToolUseFailure`, output in `error`). Only a call whose command runs `gh pr create` (gh by name or path, anywhere in
  the command line; `gh pr view` and the like do not count) is read, and of its output only
  `https://github.com/<owner>/<repo>/pull/<n>` addresses (each part checked, at most five). The payload is untrusted:
  nothing else of it is kept, and it never reaches a brief or prompt.
- **The branch backstop.** At most once a minute (a 20-second timer, a pass at most every 60 s), only for an active or
  paused Mission with a running lead or one that ended within the hour. It looks at the Mission's own folders only: its
  folder materials, and each lead's folder with the git worktrees inside it; never a checkout the Mission knows only
  because one of its linked PRs is of that repository (a registered project's checkout may hold any other work). Of each,
  only branches a lead could have made its own count, read from git's reflogs (whole seconds) inside the leads' time: the
  union of the intervals in the Mission's `lead.alive` when recorded (so a lead that came back to its conversation after
  Studio restarted still finds the branches and PRs its earlier incarnations made, and nothing done while no lead ran
  counts), else from the earliest start of the leads it scans: a branch a scanned working tree checked out (its `HEAD` reflog), the branch it is on when its `HEAD` moved (a
  commit, a reset), and a branch created then (its first reflog entry). git runs without blocking Studio. The checkout's
  GitHub repository is its `origin` on github.com. Its pull list (`GET /repos/<repo>/pulls?state=all&sort=created`, 30 a
  page, page by page while the PRs are newer than the lead, at most ten pages) is read once a pass for every Mission on
  it, with its ETag (a 304 costs no rate limit); the open or merged PRs whose head is one of those branches are the
  candidates. At most ten repositories a Mission a pass.
- **A Task of the Mission.** `crew-studio run start` in the lead (`CREW_STUDIO_MISSION`) or with `--mission` files the
  proposal under the Mission (`tasks`); the Task its dispatch starts joins `tasks` on the next pass; that Task's own PR
  (`ctx.pr.url`) is a candidate, checked against the Task's start.
- **Checked on GitHub, every one.** A candidate is read again from GitHub with the captain's token (PR watch's
  `readGitHub`: GETs only, no redirect, bounded) and linked only when it exists, was created inside the leads' time (or
  after the Task started; 60 s allowed for GitHub's clock at each end), and its author is the captain's GitHub login (`GET /user`). The reference
  linked is GitHub's own (`base.repo.full_name#number`). A PR the agent only read or mentioned never qualifies. A PR's
  answer is kept, shared by every Mission (found: ten minutes, as its author and creation time never change; not found:
  two), so a refused one is not read again at once. A rate limit (403 or 429 that says so) stops every read for two
  minutes, doubling each time after, to thirty.
- **Linked once.** Not on a done Mission, not a PR already linked, never one the captain unlinked (`prUnlinked`), and never
  a PR another Mission links already: two Missions on one checkout never both get it. The link records `prSource` (`via`
  `lead-hook` with the lead's terminal, `branch` with the branch and the lead whose start it came after, `run` with the
  Task), asks PR watch to follow the PR for that Mission (`watch.auto`, apart from the captain's own list; docs/units/pr-watch.md
  "Followed for a Mission": the tag goes on unlink, Mission done, or live in production), writes `mission.pr-linked` to Studio's log and sends `mission-pr-linked`
  `{mission, pr, source}` on the page's live stream; the Mission page reads the Mission again on it.
- **Across a restart.** `prs`, `prSource` and PR watch's `watch.auto` are files: a Studio restart keeps them, and the lead
  that comes back to its conversation is a new terminal with a new hook token; the old token opens nothing
  (`tests/mission-lead-resume.ts`).

## Unfiled

A Task, PR or open card is Unfiled when no active or paused Mission references it (for a card: references its Task). A `done` Mission no longer claims its work, so that work returns to Unfiled. `#/unfiled` lists it, each with an "Add to Mission" picker that calls the `link` route. The Task Studio makes to host a review room (`review-room-host`, `-dir-host`, `-doc-host`) is never listed or counted: it is the room's own.

## UI

- Overview (`#/missions`, the home): one line for what no Mission follows (PRs not live yet, Tasks, cards), then one row per Mission with done count, its PR line, waiting count and running count; done Missions folded; the new-Mission card across the grid.
- New Mission: **Start from a document** (從文件開始) is the default. One field takes a GitHub issue or PR, a path or a link (the page tells which; anything else is refused on the page), **Finder** (only when the overview's read carries `pathPicker`; the first thing chosen, which must be a file, is read at once) and **or paste text…** (a text box; when it holds text, Read reads it). **Read** (讀取) shows the draft: "Draft · from <source>", the title, the goal, each done item with a keep box and its text editable (an item ticked in the document is marked done), a field to add one, each material with a keep box, and the notes. **Cancel** (取消) goes back with the field kept; **Create Mission** (建立任務目標) sends the kept items in one create (a PR is linked only while its material is kept) and opens `#/mission/<id>`. A missing title is said on the page. **Just a name →** (只取個名字) is the quick form as before. Every edit lives in the page's state, so a refresh never loses it; no browser dialog.
- Mission page (`#/mission/<id>`), the roomy page (the prototype approved 2026-12-17; no hero card, no PR plan, no back
  link). Two quiet header lines: the emoji, the title (editable), **Firstmate** (only while its panel is closed) and **⋯**;
  then the goal's first line and 「完成條件 0/2 · 2 個 repo ▾」, which unfolds the whole goal (editable), the Done when chips
  (each with ×, and + 完成條件) and the repositories (its PRs' and its checkouts'; one with no checkout here dashed; "+
  folder" adds one from Finder as a material). A folder material that is a git checkout of a GitHub repository is that
  repository (`src/terminal-missions.ts` reads its origin as it reads a project's, each git given 2 s), so it counts and
  shows as a repo; a folder inside a checkout, and a plain folder, count and show as folders (「1 個 repo · 1 個資料夾」). The fold is open before 開工 (no lead has run on the Mission) and closed
  after; a paused or done Mission says so before the count (已暫停 ·, 已完成 ·). ⋯ (Studio's menu: arrows, Esc back to ⋯)
  holds pause or resume (reopen when done), Mark done, 開工 while the dock has no live lead but shows other panes or an ended
  one, open a terminal, the dock's layout (Single or Grid), the lead on the Terminals page, 開 workflow 任務…, link a Task or
  PR by hand…, add from Unfiled, materials and asks, and delete.
  - **One line when something waits** on the captain, amber, with one action named after it: the lead asking (its ask),
    a card (處理), a PR waiting on the captain (「#21 已 review、CI 綠，等你 merge」 from PR watch's approvals and CI (`ci` on its open row), else
    「#21 可合併：<title>」, with 合併 #21, which opens it on the Pull requests
    page; 看 #N for a fix or a missed service), an answered ask (確認), and the lead quiet at its prompt (terminal state
    `waiting`: 「主 agent 在等你回覆它的計畫」, or 「…在等你回覆」 once it has PRs, with 回覆, which gives its terminal the keys)
    when nothing else waits, since it most likely waits on that. More than one: the first, and 「還有 n 件」 unfolds the rest.
    While the captain types in the lead's terminal (until 5 s after the last key, composition or input there: an input
    method may send no keydown), the line about the lead stays as it was, shown or not: each key makes the lead draw and
    turn working until it is quiet again, and the line coming and going with it moved the dock up and down under the keys
    and resized the terminal, which stalled an input method composing there.
    Nothing waits: no line (no empty box). A paused Mission has a slate line instead, 「已暫停」 with 繼續. The sidebar's count
    for a Mission is the same: its cards and answers, its PRs waiting on the captain, and its waiting lead.
  - **The dock** takes the rest of the window (docs/units/web-terminal.md, "The Mission's dock"); before 開工 it says where
    the lead will be, with 開工. Its tab row carries the Mission's **PR chips** on its right: none until a PR exists; each
    the PR's number, a five-dot track and its stage in words (「#21 審查中」), or for a PR handed to a workflow Task whose
    round runs, that Task and its step (「#22 R-14 build」); the ones waiting on the captain first and ringed amber; each
    with an aria-label that says it (「#21 可合併，等你 merge」). Chips that do not fit beside the tabs fold into one,
    「PR 4 · 1 等你」: the tabs keep their width. A chip opens the **PR popover** over the terminal (a dialog: Enter opens it
    on its first control, arrows move, Esc or a click elsewhere closes it and the focus goes back to the chip; Tab out of it
    closes it, and Esc in a terminal is always the terminal's): per PR its
    number and title (to the Pull requests page), 開 PR (GitHub), its repository and branch, a labelled track (review ·
    fix · merge · 部署 · 上線), its stage word and what it waits on (PR watch's words), its environments, hand mark (Undo)
    and missed services, its workflow Task's rounds with 看沙盒窗格 and 交給 workflow, × (off this Mission), and how Studio
    picked it up, from its `source` (`lead-hook`: 「主 agent 執行 gh pr create 時自動加入 · 12:06」; `branch`: 「在分支 <b> 上
    找到」, 「在 workflow R-14 的分支 <b> 上找到」 for a PR handed to a workflow; `run`: a workflow Task of the Mission opened it; `manual`, or none: 「手動加入」, with its time only when `at` is
    known). A `mission-pr-linked` event on the page's stream (`{mission, pr, source}`) refetches; on that Mission's page it
    says so in Studio's raised toast (`.toast.x-toast`, above the terminal's input line: 「#21 已加入追蹤（主 agent 剛開的
    PR）」, 「…（在分支 <b> 上找到）」) and the new chip pulses twice; the keys stay where they were.
  - **Nothing below the dock**: on a desktop the page never scrolls. ⋯ 資料與詢問 opens a sheet over the dock's panes,
    under its tab row (the tabs and PR chips stay in reach), that scrolls inside itself: Tasks and links (the Mission's
    Tasks, the workflow Tasks its lead starts joining on the next pass; link a Task or PR by hand; Start a task; From
    Unfiled), then Materials, then Asks (each with a × that removes it). Link a Task or PR by hand…, 開 workflow 任務… and
    交給 workflow open it too, on their field. × or Esc (outside a field) closes it and the focus goes back to ⋯; it stays
    open across this tab's Mission pages until closed.
  - A redraw goes part by part in place: the header, the notes under it, the waiting line and the sheet are
    drawn anew, the control that had the focus getting it back; a live one leaves a part with a field being typed in as
    it is until that field is left, and waits for a press to end; the dock keeps its terminals (never moved, rebuilt or
    refitted while it holds the same panes).
  - 390 px: the page stacks and scrolls; the waiting line may take two lines; the dock is 70% of the screen and ends above the
    Firstmate button; the chips take their own row above the tabs.
- Deleting: ⋯ → Delete this Mission asks on the page (never a browser dialog), naming the Mission and how many of its Tasks and PRs go back to Unfiled; the focus starts on Cancel. Delete returns to the overview. A phone has no button.
- A material's row opens its review room, from the keyboard too (a folder's row only lists it: a folder on the Mac opens no room); "Open the original" (a link, a PR) and × are buttons of their own. It shows where its questions stand (Not asked yet; how many were answered and the last one; ✓ Got it, with "newer version since" once the room's head moved) and the room's page versions as chips. A room with no page yet that baton starts by itself says so in the row's title; so does a file whose room has a page of baton's, since opening it reads the file again ("a changed file gets a new page").
- A refused open says why under its row (`not_connected` links to Projects); `needs_content` opens a box there for the link's text or a file. What was typed stays through a refresh and a refusal. A material or Mission removed meanwhile is said in the section or on the page. A room that opens after the captain left the page does not move them.
- Room default, folded above the list: the skill and instructions (2000 characters) new rooms of this Mission start with; "Studio's own default" clears it.
- The Materials form takes a link, a path (one ending in `/` is a folder), `owner/repo#N` or an id; any other text is kept as a note (a finding). On the Mac, **Choose in Finder…** (從 Finder 選…) picks files and folders, several at once: each comes in titled by its name with its path beside it (a folder with the folder icon); a path already listed is skipped and the toast says how many; Cancel changes nothing. The button shows only when the Mission's read carries `pathPicker: true` (macOS, desktop). What is typed in the Materials and Asks forms stays through a live refresh and a refused add; an add that went through empties it. Removing a material from the keyboard moves the focus to the next one's ×, and a refresh keeps the focus on × and on the content box's Cancel. A save or an open that ends while the captain types in another field leaves the focus there.
- A PR row and a PR material's "Open the original" link to `#/prs?pr=<id>`: the Pull requests page opens the tab that holds it (open, Merged, Live), marks the row, scrolls it into view and focuses it. The tab is chosen again when the page's fresh read has the row on another tab (marked or undone from a Mission page meanwhile).
- On a paired phone the pages read only: a material with a room links to it, the others are plain text; no content box, no room default, no new-Mission form, no delete, no add, remove, link or picker, and the chips, status and fields are locked, with a note to make changes on the Mac.
- Motion: the current PR stage and a running Task's dot pulse three times, then rest; none with reduced motion.
- In the room (`public/review-mission.js`): the room's header goes back to the Mission (its first button, instead of the host Task Studio made for the room; a room of a Task the captain started goes back to that Task), links to it by its title, and has the captain's "Got it" (`aria-pressed`). A material's row opens `#/room/<room>?mission=<id>`, so a reload keeps the Mission; from anywhere else the first active one that uses the room is linked. The button is about the room's subject: pressed only when every material bound to the room is marked, in any Mission; one click marks the rest, a click while pressed takes all back. Nothing else sets or clears it: a newer version leaves the mark. It changes once Studio has kept it, with one short burst (none with reduced motion); a write that fails leaves it as it was and says why under the header. A room no Mission uses shows neither, and a paired phone sees the state without the button. While the room has no page and the Mission's default skill has left the library, one line says Studio's default is used.
- Unfiled (`#/unfiled`).
- Sidebar (phase 5's UI half, pulled forward; docs/units/backbone-nav.md): the Missions item first, with the number waiting on the captain; right under it, the Missions section listing each active or paused Mission (paused ones dimmed and marked Paused), closed by + New Mission; then Unfiled, whose count is the overview's one line (PRs not live yet, Tasks and cards in no Mission). The Board, Tasks and Library left the sidebar and light Missions when open; so does `#/firstmate` (Firstmate opens from the floating button). With no active or paused Mission the section is not drawn (the overview has the form).
- Missions is home: an empty hash opens `#/missions`. The first-run Firstmate welcome is shown above the Missions overview, and redraws in place when the account or Firstmate state changes.
- Every user value is a text child, never markup, and never passes through `T()`: in 简体中文 only Studio's own words convert, what the captain typed (who, what) stays as typed. Freshness: the page's stream (on a Mission page also the review rooms' events), its reconnect and the tab becoming visible refetch what is open, at most once a second.

Files: `src/missions.ts`, `src/mission-routes.ts`, `src/mission-lead.ts` (the lead's brief), `src/mission-rooms.ts`, `src/mission-intake.ts`, `public/missions.js`, `public/review-mission.js`, `public/missions.css`; tests `tests/missions.ts`, `tests/mission-rooms.ts`, `tests/mission-intake.ts` (drafting samples, sources, the intake and create routes with a stub fetch and runner), `tests/mission-start.ts` (a Task started on a Mission: the link, every refusal, the staffing confirmation), `tests/missions-ui.mjs`, `tests/missions-fixture.ts`, `tests/missions-pr-ui.mjs`, `tests/mission-lead.ts`, `tests/mission-lead-resume.ts` and `tests/mission-lead-resume-edges.ts` (the lead's conversation across a Studio restart) and `tests/mission-lead-ui.mjs` (the lead agent, the dock, the sandbox panes), `tests/mission-roomy-ui.mjs` (the roomy page: the header, the waiting line, the PR chips and popover, the live pickup) (`bun run test:missions`). `tests/missions-pr-ui.mjs` drives Studio against the fictional GitHub PR watch's suites use and compares each PR on the Mission page and overview with the Pull requests page in the same Studio: open in review, needs a fix, ready to merge, merged on staging only, production partly on (pods), live, marked live by hand (and its Undo), a missed service (and Not needed).

## What phase 1 does not do

- No Firstmate thread per Mission (phase 3), no Here target protocol (phase 4), no removals (phase 5). Phase 5's sidebar change is done (docs/units/backbone-nav.md); no route, page or server code is removed.
- A terminal belongs to a Mission and runs in a folder it knows (its folder materials, its PRs' repository checkouts): the
  terminal keeps the link (`mission` in its record), not the Mission; docs/units/web-terminal.md, "Missions". A folder the
  captain picks in Finder for a terminal joins the Mission's materials as a `folder` material.
- Firstmate reads a Mission and its review rooms' questions with `studio_get {ref: "mission:M-01"}` (`src/observe/kinds/mission.ts`, docs/units/observe.md), and only reads. Unfiled has no read tool: it is the manual's (`TOOL_PAGES`).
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
- A card belongs to a Mission's Task: it shows in that Mission's waiting line and counts in its pending number (and the sidebar badge); it does not show in Unfiled.

## Known limits

- A PR Studio no longer knows, a PR closed without merge and a PR with watch off all read "unknown"; they are not told apart yet.
- A PR is recorded live only when Studio reads the Mission (overview or page) while PR watch still lists it live: one that
  went live and was dropped within a time no one opened Studio reads "unknown".
- With many active Missions the section's list scrolls past 30% of the window height; + New Mission stays below it.
