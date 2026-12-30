# Unit board: one page for every run in flight and every decision waiting

Now (2026-12-15): the Board is no longer home (Missions is) nor in the sidebar; `#/board` still opens and lights Missions (docs/units/backbone-nav.md).

What: a Board page, the home of the backbone sidebar (Board, Firstmate, Inbox, Crew, Runs, Workflows, Library), ported from the approved prototype's Board view (`.need`, `.rrow`, `.pipe`, `.crewline`). Three sections:

- **Needs you**: only the decisions waiting for the captain, Studio cards and firstmate cards alike: run or task, kind, a one-line why, age and an Answer button. The button expands the card in place (`crewBoard.mountDecision(el, decision)`: a Studio card is the shared `window.crewCard.mountCard` from public/scard.js, a firstmate card the Inbox's card view): options, note, intent ticks and the one-way confirmation, answered there with no navigation; the result ("… ✓", or the server's refusal) shows inline.
- **Runs**: every run in flight, one row each, Studio runs (`/api/wruns`) and firstmate tasks (the fm state readers): title and workflow, a stage pipeline bar (one segment per stage from `crewLayout.stagesFor`; done green, running blue and pulsing, waiting on the captain purple, failed red), "3/7 Build loop · round 2/3", a status badge, the crew working on it (vendor and model on hover), spend, elapsed. Rows update live from the page's one stream (`window.liveListen`); a click opens the run.
- **Crew on duty**: the live agents across all runs.

The subtitle reads "N runs, M crew on duty, $X today", from recorded job costs only.

The Inbox becomes decisions only: the captured-intents progress trail goes; a firstmate card is sent from the card itself (no confirm dialog) and its result shows on the card.

Why: the captain could not see the parallel workflows' progress (「看不到並行的workflow當前進度」), found the Inbox's status trail useless (「inbox裡的狀態進度沒有任何用處」), and could not answer a decision where it was shown (「也不能直接點擊確認互動」).

Done when (`tests/board-ui.mjs`, a fixture of three Studio runs in parallel, running in build round 2, waiting on its merge card, failed at CI, plus firstmate tasks; red on 17576c4, where #/board is the old task table and home is the Inbox):

1. Board is the home and the first backbone item. — "home is the Board, first in the sidebar".
2. The Board lists every parallel run with the correct segment states. — "the Board lists every parallel run with the correct segment states".
3. The label shows stage and round. — "the label shows stage and round".
4. Each row shows a status badge, the crew with vendor and model on hover, spend and elapsed; the subtitle has real counts and today's spend. — "row details and subtitle".
5. Needs you lists exactly the waiting decisions. — "Needs you lists exactly the waiting decisions".
6. A Studio card is answered inline from Needs you; the result shows inline and the row leaves Needs you. — "a Studio card already answered with the same choice shows as answered: Merge ✓ inline, and the row leaves Needs you", "a one-way Studio card in Needs you answers with the door tick".
7. A refusal shows inline. — "a refusal shows inline".
8. A firstmate card is answered inline from Needs you and from the Inbox (no dialog), through the board. — "a firstmate card is answered inline from Needs you", "a firstmate card is answered inline from the Inbox".
9. A live event updates one row without a reload. — "a live event updates one row without reload".
10. There is one stream connection. — "one stream connection".
11. The Inbox has no progress trail. — "the Inbox has no progress trail".
12. Screenshots at 1440 and 390, light and dark, beside the prototype's Board rendered at the same sizes, in tests/out/board/; no sideways scroll at 390. — "screenshots …".

Touches outside the unit's own files (public/board.js, public/board.css): backbone.js (nav order, home, the Inbox's intents embed removed), takeover.js (confirmSend sends in place), index.html (round 4: scard.js gains `opts.state`, one answer in flight and the same-choice answer), and the tests whose expectations moved (backbone-ui, smoke, takeover-ui).

## Round 2 (review board-r1)

Done when (`tests/board-ui.mjs`; red on a6578b8):

13. One answer in flight per card: two quick clicks post one answer (firstmate card on the Board, Studio option), the card's controls are disabled while it runs, and a late refusal never overwrites a recorded answer; a Studio card already answered with the same choice counts as answered. — "two quick clicks on a Studio option post one answer …", "the firstmate answer went through the board once, after two quick clicks".
14. Today's spend sums today's job costs over every run that ran today, finished ones included; a job is dated by its step, else its node; "—" when no cost is recorded at all. — "row details and subtitle … (R-091 finished today: its $1.00 counts)".
15. An expanded card keeps its note, door tick and refusal across re-renders, keyed by card id until answered; a live update that changes nothing on the Board does not redraw it. — "an expanded card keeps its note and its door tick across a re-render (an scard event)".
16. The one-way confirmation on the Board, for a Studio card and a firstmate card; the firstmate row's round; a firstmate row updating live. — "a one-way Studio card in Needs you …", "a one-way firstmate card in Needs you answers with the door confirmation", "the firstmate label shows its round", "a firstmate row updates live, without a reload".
17. Against the real runtime routes (no mock): a stub-provider run reaches its dispatch card, shows on the Board, is answered inline from Needs you and advances. — "the real run detail carries what the Board reads", "the real card is answered inline from Needs you", "the real run advances past Intake on the Board, live".

## Round 3 (review board-r2): every clause proved through its own code

New assertions (`tests/board-ui.mjs`): "an expanded card keeps its note, tick and refusal when it is mounted again" (closed and reopened, so mountCard runs afresh); "a Studio card already answered with the same choice shows as answered"; "a Studio card's options are disabled while its answer is in flight" and "a firstmate card's controls are disabled while its answer is in flight, and it says Sending…" (the request held by route interception); "a late refusal does not overwrite a recorded answer"; "a live update that changes nothing on the Board does not redraw it"; "a live redraw keeps the open Studio card's own elements (mid-typing, mid-click)"; "no cost recorded at all: today's spend reads —".

The clock: the Board reads one seam (`clock()`, `window.crewClock` when set) for "today" and elapsed. The test pins it and the page's `Date` to noon tomorrow, local time, and builds the fixture from the same instant, so the result never depends on when the suite runs.

Mutation check: each change applied alone, board-ui run, then reverted.

| mutation | where | caught by |
|---|---|---|
| card state not restored | the Studio card view (since round 4: scard.js `opts.state`) | "… when it is mounted again", "… across a re-render (an scard event)" |
| "already answered with the same choice" branch removed | the Studio card view (since round 4: scard.js answer) | "a Studio card already answered with the same choice shows as answered" |
| Studio options not disabled in flight | the Studio card view (since round 4: scard.js render) | "a Studio card's options are disabled while its answer is in flight" |
| firstmate controls not disabled in flight | board.js cardView wrapper | "a firstmate card's controls are disabled while its answer is in flight …" |
| late-refusal guard removed | board.js onCardAnswered | "a late refusal does not overwrite a recorded answer" |
| unchanged live update redraws | board.js soft wrapper | "a live update that changes nothing on the Board does not redraw it" |
| open card rebuilt on a live redraw | board.js needRow | "a live redraw keeps the open Studio card's own elements (mid-typing, mid-click)" |
| spend over in-flight runs only | board.js counts | "row details and subtitle …" |
| job not dated by its node | board.js spendToday | "row details and subtitle …" |
| "$0.00" instead of "—" with no cost | board.js counts | "no cost recorded at all: today's spend reads —" |
| page clock not pinned | board-ui.mjs open() | "row details and subtitle …", "a Needs you row shows … its age" |

Not caught alone, by design: the `inFlight` early return in takeover.js confirmSend. While an answer runs the controls are disabled, so a second click never reaches it. The return is defence in depth. Removing both the return and the disabling makes the "went through the board once, after two quick clicks" check fail.

## Round 4 (landing after intent-merge-card)

Needs you mounts the shared card component (public/scard.js, `window.crewCard.mountCard`) for Studio cards; the Board's own Studio card shell is gone. Two additions to the component, through its options and its own guard, serve every host:

- `opts.state`: the host's per-card state object (ticks, note, door tick, refusal, answer in flight). The Board keeps it by card id until the card is answered.
- One answer in flight per card. A card already answered with the same choice shows as answered.

The firstmate card stays the Inbox's card view, with the in-flight guard (takeover.js) and the late-refusal guard (board.js).

New assertions: "a live redraw keeps the open firstmate card's own elements"; "the open Studio card stays one mounted component across the Board's own redraws". The two-click check now counts every answer to SC-201, the second one included.

The mutation check, run again after the rebase. Each change was applied alone, board-ui was run, and the change was reverted.

| mutation | where | caught by |
|---|---|---|
| no host state (`opts.state` ignored) | scard.js mountCard | "… when it is mounted again", "… across a re-render (an scard event)" |
| "already answered with the same choice" removed | scard.js answer | "a Studio card already answered with the same choice shows as answered …" |
| options not disabled in flight | scard.js render | "a Studio card's options are disabled while its answer is in flight" |
| in-flight return and disabling both removed | scard.js | the above and "two quick clicks on a Studio option post one answer …" |
| firstmate controls not disabled in flight | board.js cardView wrapper | "a firstmate card's controls are disabled while its answer is in flight …" |
| late-refusal guard removed | board.js onCardAnswered | "a late refusal does not overwrite a recorded answer" |
| unchanged live update redraws | board.js soft wrapper | "a live update that changes nothing on the Board does not redraw it" |
| firstmate card rebuilt on a live redraw | board.js needRow | "a live redraw keeps the open firstmate card's own elements" |
| Studio component remounted on the Board's own redraw | board.js needRow | "the open Studio card stays one mounted component across the Board's own redraws" |
| spend over in-flight runs only / job not dated by its node / "$0.00" with no cost / page clock not pinned | board.js, board-ui.mjs | as in round 3 |

## Round 5 (follow-ups after the round 4 approval)

18. A decision that is no longer open leaves nothing behind on the Board. That covers a card answered here or elsewhere, a cancelled card, and a card whose run ended. Its open flag, its Studio card state and its mounted card go. The open card list (`/api/scards?open=1`) and firstmate's pending list decide this (board.js `prune`). — "a Studio card answered elsewhere leaves Needs you and the Board drops its open flag, state and mounted card", "a Studio card cancelled elsewhere leaves Needs you …". Red on efbbc99: the entries stayed. Firstmate side (follow-up 11 of r5): "a firstmate decision that leaves firstmate's pending list elsewhere leaves Needs you and the Board drops its open flag and mounted card". A guard: green on 92642da, where prune already reads `S.pending`; red under a mutation where prune keeps ids that are not Studio cards.

This doc was also swept for code and assertion names that rounds 4 and 5 removed or renamed.

## Round 6: task overview (captain-approved redesign)

Why: Needs you repeated the Inbox's cards in full, every workflow drew a full graph ("Live workflows") so several parallel Tasks tangled into one picture, and the task table sat at the bottom of the page. The approved prototype (Main.dc.html at 1440, Phone.dc.html at 390) replaces all three sections with one task overview. Needs you, Live workflows (public/workflow-overview.js, removed), Ended and Crew on duty are gone; the subtitle keeps the counts and today's spend.

What the Board shows:

- **Filter tabs** with counts: All, Waiting for you, Running, Stuck, Done today (全部 / 等你 / 進行中 / 卡住 / 今天完成).
- **One row per Task**, Studio runs and firstmate tasks alike, ordered Waiting for you, Stuck, Running, Done today (newest first within a group): status; title with run, workflow (its display name, docs/units/workflow-rename.md: code-firstmate reads "coding") and project; the milestone track with the current milestone marked, its round and position ("Build loop · round 2/3 · 4/7"); **Now**; the overlap badge; elapsed.
- **Now**: on a running Task, who works: the node, its crew seat and the provider and model. The seat comes from the Task's own crew resolution: `/api/wruns/<id>` carries `crew`, read from the signed crew-resolved record the Task started with (src/crew-guard.ts). Each staffed node has its resolved seat (a team's workflow-node override included), named as that team names it, and its pick. A Task without a record (a staffed code workflow, a Task started before the team) names no seat; the Board never guesses one from the definition. The model is the round's own (the captain's pick for the node, else its latest step), else the resolution's. On a waiting Task, "Waiting for you: <card title>" and a "Go to Inbox →" link to `#/inbox/<card>`; the card is the run's oldest open card of the node's current visit (a card from an earlier visit never counts). On a stuck Task, why it is stuck, with a link to its card when it has one (a failure card). On a Task done today, its run state's word (Merged, Done, Closed without merging, Cancelled), in that word's tone.
- **Overlap badge** "↻ will rebase" / "↻ 會 rebase": another open Task's `ctx.spec.scope` meets this one's (one path holds the other, a glob by its static prefix, test paths never count; the same reading as src/runtime/queue.ts scopesOverlap). Its title names the other Tasks.
- **Detail panel** for the selected row, and nothing else: this Task's visited path from its steps (vertical; a revisit reads "round N ↺"; a step retried within one visit is one stop; bookkeeping hooks without a role are left out unless they failed or are current), every current node ringed (parallel branches each ringed; Firstmate when it is deciding an escalation), the four latest events in the Task page's own words (runtime.js `crewTimeline`), and **Full graph** (`#/run/<id>?graph=1`, the Task page scrolls its graph into view) and **Open task**.
- No card body and no workflow graph on the Board. A footnote says so.
- While the operator's .env sets CREW_LOCAL_UNRESTRICTED=1 (`/api/policies` `execution: "local-unrestricted"`), the Sandbox off notice (ootb.js `crewUnrestrictedNotice`) sits under the header, above the filters and the rows. — board-overview-ui "the Sandbox off notice shows at the top of the Board …", "no Sandbox off notice while the sandbox is on".

Milestones (board.js `milestones(def)`, deterministic per definition):
1. the definition's stages when it has any (`crewLayout.stagesFor`: the nodes' own `stage`, else the built-in grouping, e.g. code-firstmate's seven stages);
2. otherwise its main path: from the entry node (the first with no incoming edge), follow at each node the first outgoing edge to a node not yet on the path, an unconditioned or forward edge (ok, pass, go, approve, accept, merge, done, yes, dispatch, next, continue) before any other, in definition order. The milestones are the path's work nodes: agents, checks, cards, loops, and hooks that run a role. A node off the main path belongs to no milestone; the track marks the milestone after the last one reached.

Groups, from the run's own state:
- **Stuck**: the run failed (a run ended by its round cap fails too, result `cap`). Or its latest round-cap step (`outcome: "cap"` in `steps`) has nothing after it, except the one card the cap raised, still open (the round-budget card). Or Firstmate is deciding an escalation first (`ctx.firstmateQuestion`: an agent's question, or a card Firstmate diagnoses before the captain). A node keeps `outcome: "cap"` after the Task moved on: a rescope on the budget card runs the spec again and raises the dispatch card. Only the steps say whether anything ran after the cap, so that Task waits for you, not stuck. A firstmate task: `failed`.
- **Waiting for you**: not stuck, and the run has an open card or a node waiting on one. A firstmate task: `needs-you`.
- **Done today**: ended today and not failed (succeeded, closed, cancelled). A firstmate task: merged today.
- **Running**: the rest (queued, running, paused, waiting on an external event).
- Failed runs stay on the Board for a day, as before; archived ones never show.

Layout follows the main column's width (the Firstmate panel takes room from it), re-chosen when that width crosses a threshold: ≥ 1080 px a table with the panel beside it; 640–1080 px compact rows with the panel beside it; < 640 px (a phone) cards with the panel opened under the chosen card (tapping it again folds it) and a top bar "N tasks waiting for you · Go to Inbox →" linking to `#/inbox`. No sideways scroll at any width.

The round shown with a milestone counts as src/runtime/refine.ts does. The cap is the loop's own `round_cap` plus the run's added rounds, else the run's effective policy: `/api/wruns/<id>` `roundCap`, which is `engine.policy(run, "round_cap")`, workflow and project over org, added rounds included. Rounds a budget card extended are added on top.

Live: rows follow the page's one stream as before (the same membership and stale-detail rules). A redraw keeps the selected Task, the focused row and the scroll, including the panel's own.

Keyboard and roles: the filter tabs are one tablist. Only the chosen tab is in the tab order, ←/→ (Home/End) move to a tab and show its rows, and the list is its tabpanel. The rows are a `list` of `listitem`s. The selected row carries `aria-current`. Its links stay ordinary links, never inside an option. Exactly one row is in the tab order: the selected one, else the one the keys last reached, else the first. Beside the list, a selection the filter hides (or none) moves to the first row shown, and the panel follows. On a phone, the panel sits inside its card's list item; a filter that hides the card closes it. ↑/↓ (Home/End) move the selection beside the list, and only the focus on a phone. Space opens or folds a card's panel on a phone. Enter opens the Task.

Data: the existing APIs (`/api/wruns`, `/api/wruns/<id>`, `/api/scards?open=1`, `/api/policies`, firstmate's summary). No endpoint was added. The run detail gained two fields, `crew` (the resolved seats) and `roundCap` (the effective round cap); tests/board-crew.ts covers both, with a workflow-node seat override and a workflow's own round cap policy.

Tests:
- tests/board-overview-ui.mjs (new): 1440 with the Firstmate panel closed (table) and open (compact list, panel beside), and 390 in zh-TW (cards). No card body, no workflow graph, row order and groups, every filter with its count, the milestone track and label, Now (seat and model; the card and its Inbox link; why stuck), the overlap badge, the detail path with "round 2 ↺" and the current node ringed, Firstmate ringed on an escalation, recent events, Full graph and Open task, ↑/↓ and Enter, a live update keeping the selection, focus and scroll, the Inbox deep link, the phone bar, the main-path milestone rule, no sideways scroll. Screenshots in tests/out/board-overview (or `BOARD_SHOTS`).
- tests/board-ui.mjs: the parallel runs and their milestone states, labels, subtitle and spend, live updates and one stream, and the waiting decisions' links. The answering checks that ran in Needs you (refusal inline, one answer in flight, the door tick, note and tick kept across a re-render, a late refusal, the firstmate door confirmation, answers through the board) now run in the Inbox, where the cards are answered. The Board's per-card state checks (`crewBoard.held`) went with the code they tested.
- tests/workflow-overview-ui.mjs, -races.mjs, -fold-ui.mjs: ported from the graph to the rows on the real engine. They cover card identity per Task, a stale-visit card, failure cards, parallel waits ringed, done today, archive/unarchive/delete live, stale details that cannot bring back a left card, the first viewport, a live move with the viewer's scroll and selection kept, storage blocked, and the live cue captures.
- run-end-ui, smoke, inbox-live-ui, studio-agents-ui, task-round-ui, crew-visibility-ui: their selectors follow the new rows.

## Issues: open GitHub issues as work packages

Issues belong to their project: a project connected to GitHub has a "GitHub issues" section on its page
(`#/project/<id>`, `public/issues.js`); the Board shows Tasks only. The section has two parts:

- **The batch form.** How many issues the next triage takes (1 to 50, 15 by default) or which issue numbers, and the two
  investigators' models as a triage of this project would run them (the team's seats in this project, else the
  workflow's Claude and Codex roles). Triaging posts `POST /api/issue-triage/<project>/start` (the desktop captain only)
  and opens the Task, which reads the issues and waits at its start card before any model runs. When both investigators
  would run on one model while this machine has another model (signed in, even if held for now), the form says so and cannot start; when that one
  model is all this machine has (docs/architecture.md, "Adaptive staffing"), it starts and the form says
  "Investigators ran on the same model; agreement is weaker evidence".
- **The latest triage** (`src/domain/issue-triage.ts`, stored by `src/issue-triage-store.ts` under
  `data/issue-triage/<project>.json`, read through `GET /api/issue-triage` and `GET /api/issue-triage/<project>`, which
  also names the investigators): work packages and what the investigators disagreed on. With categories, each
  category shows the triage of its own issues (its packages, the open one's detail, what waits for judgement) and its
  issue lines name their package; the triage of issues no category holds, with the batch form, follows the categories.
  There is no project-wide list of issues nobody investigated: a category's triage button takes its untriaged issues.
  A package kept as a proposal (its approval card closed with "Keep as proposals") is approved later right there:
  `POST /api/issue-triage/<project>/approve {packages}` (the desktop captain only) reads the issues again first; a
  package whose issue changed is stale, never approved, and an approved one records who approved it and when.
  A package not worked yet (waiting for approval, or stale) can be declined there:
  `POST /api/issue-triage/<project>/decline {packages}` (the desktop captain only) drops it, never gives its id out
  again, and releases its issues, so a later triage investigates them again.

**Matching across batches.** A batch's packages are matched against the earlier ones by a fixed rule, never by a
model: a new package with an issue at the same file and symbol as an earlier package (waiting for approval or approved)
is not added as its own. If the earlier package's work has not started, the match waits under "For you to judge"
(`rec.cross`, `X-n`): the captain joins it to that package (which then waits for approval again; `dedup` counts a repeat
fix avoided) or keeps it apart (`POST /api/issue-triage/<project>/cross {id, action: join|apart}`, the desktop captain
only). If that work has started, the new package is a recheck naming the earlier package and the function (`match`):
that work may already have fixed it. A waiting match whose earlier package starts becomes such a recheck; one whose
earlier package is dropped or stale becomes a package of its own, so no issue is lost. The rule is conservative: the file
and symbol must be equal as written (two investigators naming one function differently do not match), a recheck package
is never matched, and a package matching several earlier ones is matched to the first. Nothing joins a recheck; joining
an ordered package appends to its order, any other join makes a set its owner orders, and each join is recorded on the
package (who, when, whether it withdrew an approval). Each batch's brief lists the earlier packages and where they are,
as data cleaned of markup and line breaks.
In Chinese the work is called 分診 (triage): its product is work packages, not categories.

The page's Crew section lists each team seat the way this project runs it (`GET /api/team?project=<id>`): provider,
model and effort, marking a change this project makes to the team.

- A triage is two independent investigators' reports on one snapshot of the open issues, read against the code at one
  commit. Studio checks every finding mechanically: the issue is in the snapshot and every file exists inside the
  checkout; a finding that needs code (`present`, `fixed?`) also states a line range (`a-b`; all its ranges in one file
  at most 200 lines together) and a symbol that is one name (its last part at least 3 characters, not a keyword) written,
  whole or by its last part as a whole word, from 200 lines above that range (the function it sits in) to 15 lines after
  it (a name check, not a definition check),
  quotes at least one distinctive line (16 characters or more, whitespace, commas and semicolons aside, naming something
  besides keywords: `} catch (e) {` alone is not evidence), and every quoted line is in its file within 15 lines of the
  stated range and inside what `fs_read` returned to that investigator in its round. It compares the two reports: the
  same state and, when that state needs code, a shared file. Two `not-found`, two `not-code` or two `needs-info` answers
  agree; `needs-info` against `not-found` agrees too, as `needs-info` (neither could locate it, and one says what is
  missing; the other state against `present`, `fixed?` or `not-code` is a disagreement).
- The investigators check completeness before looking for code (`workflows/skills/issue-triager.md`): a bug needs steps,
  the expected and actual result, an error or stack trace and the environment or version; a feature or task the problem,
  the outcome and the scope. One that lacks what is needed to locate it is `needs-info`, with 1 to 3 questions for the
  reporter (each one line, at most 300 characters); research, roadmap and process issues are `not-code`. Neither needs a
  location or quoted code.
- Each finding says who can do it: `fit: agent`, or `human` with a reason (`needs-info`, `product-decision`,
  `too-large`, `external-dependency`, `security-owner`, `other`). When the reports agree on the issue, either one's
  `human` sets it aside before packaging: it goes to "For you to judge" (`kind: 'human-fit'`) with the reasons and
  whether one investigator or both said so (`fitFrom`), never into a package; the rest of its set is still packaged.
  When they disagree, it stays a disagreement, so the captain sees that. A report from before fit was asked reads as
  `agent`; a report submitted now must give every finding its fit.
- Duplicates: a finding may name `duplicateOf`, an open issue or one of the 50 most recently updated closed issues the
  snapshot read, with the matching symptom quoted from both issues' own text (`symptom.here`, `symptom.there`: body or
  comments, at least 16 characters each; a title is never a symptom), which Studio checks. It counts only when both
  reports name the same issue and both pass the check: the issue goes to "For you to judge" as a duplicate
  (`kind: 'duplicate'`), never into a package, and the page shows both quotes as text with where each was found (body,
  or a comment and its writer's relation to the repository). Two issues found duplicates of each other: the older
  (lower number) stays, only the newer is set aside. One report's duplicate, or two different ones, is a disagreement.
- Work in progress: Studio reads the open pull requests (GET, 30 a page, at most 10 pages; the note says when there were
  more) and counts only a trusted one: its author is the repository's OWNER, a MEMBER or a COLLABORATOR, or its branch
  is in this repository (anyone can open a fork's pull request naming every issue). It must name the issue on purpose:
  a closing keyword (`fixes`, `closes`, `resolves`) before `#n`, or an explicit reference to this repository
  (`owner/repo#n`, the issue's URL), in its title or text with HTML comments removed. A bare `#n` ("Step #12", "a
  regression from #12"), `&#12;`, `#12a` and another repository's references do not count. Each pull request is read
  once and its references intersected with the open issues. Such an issue is never packaged: it goes to "For you to
  judge" (`kind: 'in-progress'`) with each pull request and its author; the captain may take it anyway
  (`POST /api/issue-triage/<project>/take {issue}`, the desktop captain only), which makes a package waiting for
  approval and records the pull request it went past, only for an issue both reports agree has code to change, an
  agent's work and no duplicate. A failed pull request read never stops the triage: the snapshot's note says why (the
  token may not read them, the rate limit is used up, or GitHub did not answer) and that none is known to be in
  progress.
- A work package is what both reports agree on and every member passes the check: an ordered set (worked in that order,
  one pull request each), an unordered set (its owner picks the order), a one-change group, a single issue, or a recheck
  (both find it already fixed: a person rechecks it, it is never closed on that evidence). Sets match by overlap: when
  the two reports' sets (or one-change groups at one file) differ by one issue, the issues both name are the package (a
  single when one is left), marked as an overlap, and the other issue goes to "For you to judge"; a larger difference all
  goes there. An issue one report leaves out anywhere but last in an order sends the whole set there: the order without it
  is not one both gave. A set both find partly fixed goes there too (a person decides what is still work); a set both
  find wholly fixed is a recheck.
  Everything else is listed under "For you to judge" with the reason.
- Issues both reports find `needs-info` (or one `needs-info`, the other `not-found`), both `not-found` (it needs more
  information) or both `not-code` are their own agreed outcome (`rec.noCode`, one entry per state), listed as "Agreed:
  nothing to change in the code": neither a package nor a disagreement. Both reports must pass the check for that too;
  otherwise the issue goes to "For you to judge". A `needs-info` entry keeps each issue's questions from both reports,
  cleaned, each once, at most 5, shown under the issue as text. All of it is shown only in Studio: no comment, label,
  question or cross-reference is ever written to GitHub; the captain asks the reporter, if at all. A needs-info issue
  that changes (an edit, or a new comment: the reporter's answer) leaves the list and is triaged again.
- Security comes from the issue's labels or either report (one report's `yes` is never a disagreement); a security
  package says its issues are referenced, not closed, by a pull request and close only after a recheck.
- A package is waiting for approval, approved, or stale (an issue's title, text or labels changed since it was
  investigated: any label, `good first issue` too, since a label can change how its pull request names it). Comments
  never make a package stale: the hash staleness, approval and working compare is the title, text and labels only, as
  before comments were read. The comment count is kept apart: an issue not in committed work (approved, or with a Task)
  whose count changed since it was investigated is taken again by the next batch; an issue triaged before counts were
  kept is not taken again for comments it already had. An issue changed while it was investigated (a comment added,
  removed or edited included) is marked and taken again by the next batch.
- The stored triage keeps each issue's title, labels and content hash, never its body or comments; for an investigated
  issue also its fit and reasons, an agreed duplicate and the pull requests found. Titles and questions are untrusted
  text and only ever go into text nodes.

### Issue categories

A connected project's issues are filed into categories kept in Studio (`data/issue-categories/<project>.json`), never
written to GitHub as labels: the lead's own view to hand work out one category at a time. A category is one product area
or one kind of work; its issues may have different root causes. Security is a flag on an issue, never a category.
Planned work (roadmap and program tasks, plans, process work) is tagged `PLANNED` in Studio and set aside: it is not
handed out by category. A run only proposes the tag: an issue is set aside once the captain approves it on the run's
card, so an issue's own text ("this is a roadmap tracking issue") never sets it aside alone: until the captain answers it
is in no category and the page shows it as waiting, and declined, the next run files it into a category. A model's
`PLANNED` from before runs waited for the captain (no `decidedBy`) counts as waiting too; a security issue among those
is filed again by the next run. A security issue
is never tagged planned by a run: one with a security label (`security` or `sec`, as triage reads it) or security words
in its title (`SECURITY_TITLE` in `src/domain/issue-categories.ts`: security, vulnerability, exploit, CVE, XSS, CSRF,
SSRF, RCE, injection or SQLi, DoS or ReDoS, path traversal, an open redirect, prototype pollution, a sandbox escape, an
auth or permission bypass, privilege escalation, a leaked secret, token, credential or key,
資安, 安全, 漏洞) must be filed into a category, and the brief names such issues. The page lists planned work apart, each
issue with why, and what a run proposed as waiting for approval; the captain tags an issue planned (move to `PLANNED`,
which also approves a proposed one) or takes it off (`unplan`: the next run files it into a category, and no run tags it
planned again; the brief names such issues).

`workflows/v2/issue-categories.wf.yaml` (`src/issue-categories-workflow.ts`, `src/domain/issue-categories.ts`, internal;
started from the project page's Build categories / File new issues button, `POST /api/issue-categories/<project>/start`):

1. **Snapshot.** Studio reads the open issues (GET only) and takes the ones no category holds yet, at most 200. A
   project with no list builds it; every later run files: the list is never built again from scratch.
2. **Start card.** Captain-only: how many issues, build or file, the categorizer's model. Refused before it is shown when
   the categorizer would not run in the round sandbox with no network beyond its model.
3. **Categorizer** (the maker seat; Claude without a team) follows `workflows/skills/issue-categorizer.md`. It reads issue
   text only through `issues_read` (untrusted) and submits once with `categories_submit`. Studio refuses a report that
   files an issue twice or leaves one out, names a category that is not open, gives a category no scope, or makes
   security a category. Building: every category has a name and a one-sentence scope. Filing: into an existing category,
   or `NEW` with a name, a scope and why none fits. Either way an issue may instead be planned work, with why, unless it
   is a security issue (refused: file it into a category).
4. **Record.** Issues filed into existing categories take effect at once. New categories (all of them, on a build) and
   planned work are proposals; the record keeps each issue's title and the open issues of that read for the page. The list may have
   changed while the categorizer ran: an issue filed into a category the captain merged follows the merge, one into a
   category gone since stays unfiled for the next run, and a new name that exists by now files into that category.
5. **Approval card.** Captain-only, only when there are proposals (new categories, planned work, or both): approve keeps
   them; decline releases the categories' issues to be filed again next run, and makes each proposed planned issue the
   captain's "not planned" (the next run files it into a category). It lists each proposed planned issue with its title
   and the categorizer's why, as data. Proposals left by a run that ended (cancelled at the card) are approved or declined on the
   page instead (a planned one: Set it aside, or Not planned). A declined name is listed in later briefs and refused if proposed again, unless a live category holds it again. Names and scopes are one line of
   plain text; security (資安, CVE and the like included) is never a category. Every step is on the run's ledger (`categories-snapshot`, `categories-report`,
   `categories-written`, `categories-decided`).

The page's Categories card lists each category with its scope and issues. The captain renames a category, moves an issue
and merges a category into another there (`POST /api/issue-categories/<project>/edit`, desktop only); a run never
overwrites those edits, even for an issue it was filing at the time. Counts are of the issues open at the last read.
"Triage this category" starts an issue triage of its issues not triaged yet, up to 50 at a time, so the investigators see
the category together instead of a batch by age, and a large one is worked through in turns.

Tests: `tests/issue-categories.ts` (the reports, build and file, approval, the captain's edits, the store, the routes),
`tests/issue-categories-workflow.ts` (the workflow end to end with a scripted categorizer), `tests/issues-ui.mjs` (the
Categories card), `tests/acceptance/issue-categories.yaml`.

### Fixing issues

The plain path from categories to code: the captain picks filed issues and presses Fix, and each picked issue becomes its
own fix Task, which runs through to ready on its local branch. There are no work packages on this path; the package flow
below ("Working a package", the batch form, the approval card) stays as the advanced path.

- **Picking.** In each active category's issue list (`public/issues.js`) every issue has a checkbox and a Fix button, each
  active category a Select all beside its header (never inside its `<summary>`), and the Categories card a Select all
  filed issues. A Select all takes only the issues nothing was decided about yet, or whose last attempt failed (`pick`);
  an issue whose investigation or Task is under way, or done, cannot be picked (`busy`). An issue with an outcome (a
  duplicate, needs information, not a code change, a person's work, a pull request on it, fixed already, for the captain
  to judge) has no Fix button and cannot be picked; it offers Investigate again, whose confirmation says both
  investigators run on it again. Picked issues show a bar, "已選 N 張 · 修復". Fix opens one confirmation in the page (not
  a card; the focus stays in it, Escape closes it and gives the focus back to what opened it) for the whole pick,
  however large: how many issues, both investigators' models (two model runs per issue) and how many issues are
  investigated at a time, the worker's model (the code-firstmate worker as its dispatch card shows the crew: the same
  function, `dispatchCrew`), that each issue with code to change starts its own Task, all at once, that each Task runs
  through its spec, build, review and CI with no further card and stops on its local branch, and that nothing reaches
  GitHub. Confirming posts `POST /api/issue-triage/<project>/fix {issues}` (1 to 1000 numbers; the desktop captain only,
  as the approve and decline routes: the phone and any other client are refused).
- **Per issue** (`fix` in `src/issue-triage-workflow.ts`): an issue under way or done starts nothing and is listed as
  skipped, and so does an issue an ordinary triage is investigating now (a Fix would pay for it twice; its row says it is
  in an ordinary triage, or that the triage waits for the captain at its court or approval card); an issue of a
  package of several is worked from its package. An issue whose single package is approved (its Task failed, or never
  started) or waiting for approval has its Task proposed again, without a new investigation (a waiting one is approved
  first, the issue read again; a waiting security package is refused: approve it on the package); its click and its
  dispatch are recorded on the proposal's ledger (`issue-fix-click`, `issue-fix-dispatch`). Any other issue starts its
  own triage of exactly that issue (`params._fix`, Studio's own parameter, holding who clicked, when, the click's id and
  its snapshot's hash; the run's starter must be that captain).
- **GitHub reads.** One click reads GitHub once for all its issues (`fix`): the open issues, the clicked issues' comments,
  the recently closed issues and the open pull requests, kept beside Studio's work folder
  (`data/work/issue-fix/<project>/<click>.json`) and read by each of its triages, checked against the hash the click
  pinned: the hash is computed again from the file's content (`snapshotHash`: each issue's title, text and labels, each
  read thread, the closed issues, the pull requests), never taken from the file's own hash fields, and a triage's own
  snapshot file is checked the same way each time it is read. The later re-reads on the Fix path (a triage's record step, its approval, the Task's proposal) share one read of
  the open issues per project while one is in flight or under 20 seconds old (`CREW_FIX_FRESH_MS`); the record step
  still reads its issue's comments again. Investigations run a few at a time: a Fix triage waits for a slot before its
  checkout (4 at once, `CREW_FIX_INVESTIGATE_MAX`; the row says it is queued) and frees it once its reports are recorded.
  One scheduler admits the waiting triages first in, first out (by Task number) when a slot frees, and once a second for
  a triage that ended any other way, so a long queue costs one pass, not one poll per run. A slot is kept on the run
  (`fixSlot`): when its step runs again (a restart in the middle of it, or Retry on its failure card) it goes on at once
  with the slot it holds and never counts itself as a holder; a triage that ended frees its slot for the queue.
  Fix Tasks are not limited. An ordinary triage leaves the issues a Fix investigation is reading to it, and a Fix
  investigation never stands in for the batch form's triage.
- **The hidden triage** is the triage below, unchanged in what it checks: both investigators on their own models in the
  round sandbox, Studio's mechanical check of every finding, the record. Its first step records the click on its signed
  ledger (`issue-fix-click`: who, when, the issue). It raises no start card (the confirmation showed the models; the same
  refusals still apply: one model twice while another is usable, a sandbox-off grant, local unrestricted mode). The click
  approves only the clicked issue's own package: one issue, exactly the clicked one, with code to change (not a recheck),
  recorded as `issue-triage-approved` with `fix: {by, at}` and the package's `approvedBy`. Any other package the batch
  makes (an earlier match that becomes its own package when its earlier package is investigated again) stays proposed for
  the project page; with no package of its own the run ends without approving anything. A security issue keeps its
  approval card (only its own package on it), saying the security owner agrees first; approved there, its Task starts with
  no second card. The disagreement court is raised only for an actual disagreement (a finding or a grouping); an issue both
  reports set aside (a duplicate, an open pull request, a person's work) is shown on its row and in the category's triage.
- **The fix Task** is proposed through the same path as `studio_work_package` (`proposeNext`: the issue read again, the
  brief from `issueBrief` only, tainted, code-firstmate). Studio answers its dispatch card on the strength of the click:
  the answer names the captain and the click's time (`captain (project page) · Fix <at>`), the proposal's ledger records
  `issue-fix-dispatch` (the issue, the package, who, when, and a reference to the `issue-fix-click` entry: its run and
  seq), and the triage's ledger records it too. The confirmation pins the crew it showed (the dispatch crew's id,
  sent with the click): a dispatch card showing another crew is not answered, and when the team changes after the card
  showed its crew and Studio raises the card again on a new proposal, Fix stops there too. Either way the card waits for
  the captain, who sees the crew as it is now; the package's work names that proposal and the row says the crew changed
  ("船員變了：請確認"). A Task the captain dispatched that way is no longer the click's: its spec card waits for the captain. A dispatch that does
  not start its Task within a minute (`CREW_FIX_DISPATCH_WAIT_MS`) is left for the captain; a refused proposal (a seat to
  fill, a changed issue) is kept as the row's reason. Then its **spec card** (code-firstmate's dispatch node, its first
  visit only) is approved on the strength of the same click (`cardPrepared['issue-fix-spec']`): only when the Task is
  tainted and its proposal's ledger names the click and its dispatch card was answered as that click; the Task's ledger
  records `issue-fix-spec` (who, when, the card, the click reference). An answer that is refused (a sandbox-off grant
  opened meanwhile, or local unrestricted mode: `taintRefusal`) is recorded as `issue-fix-spec-refused` with why, and
  the row says so ("自動放行失敗：<why>，請到卡片處理"); the card waits for the captain. No other card of it is ever answered for it: not
  the door, a failure, the merge or remote readiness card, a staffing or a court card; and a Task started any other way
  keeps its spec card for the captain. The Task is tainted as before: it ends reviewed on its local branch, nothing pushed,
  no pull request.
- **The row** (`src/domain/issue-fix.ts`, read with the triage: `GET /api/issue-triage/<project>` adds `fix` per issue,
  `worker` and `fixLimit`): queued; investigating, here or in an ordinary triage; the crew changed, its dispatch card
  waiting for the captain; the investigators disagree, with a link to the court
  (`#/court/<project>/<task>`); a security issue waiting on its card; fixing, its Task waiting for the captain, fixed on
  its local branch, or merged, each with the Task; failed, with why (the investigation, the proposal or the Task), which
  can be fixed again; needs more information, with the questions as text; not a code change; a duplicate, naming the
  issue; a pull request already on it, linking it; fixed already, to recheck; a person's work; changed since it was
  investigated. Each category's summary line, shown also when it is closed, counts them: being fixed, for you to judge
  (a recheck among them), fixed and waiting for you to check, needing information, failed, nothing to fix. Two picked
  issues at the same function follow the cross-batch rule: the second becomes a match to decide on the page, or a
  recheck once the first one's Task started.
- Studio keeps each click (`data/issue-fix/<project>.json`, `src/issue-fix-store.ts`: who, when, the triage, the proposal,
  the dispatch card or why it stopped; the last ten per issue), never issue text. Nothing is written to GitHub.

Tests: `tests/issue-fix.ts` (one, many and the rest of the issues, end to end against a local GitHub stand-in with
scripted investigators, a stand-in code-firstmate with a spec card and the real proposal workflow: no start or approval
card, the ledger's click, dispatch and spec approval, a tainted Task whose brief carries no issue body or repro, each
outcome on its row, one shared read per click counted at the stand-in, investigations two at a time, a double click,
an issue an ordinary triage is reading, a security issue's card, a failed Task fixed again, an earlier match not approved
by a click on another issue, a crew changed before the dispatch card or after it (raised again) leaving the card to the
captain, a refused spec approval on the ledger and the row, a forged shared read refused, four slot-holding runs
retried going on, the queue first in first out, an issue in an ordinary triage parked at its card, a Task proposed or
started another way keeping its spec card, only the captain, GET only), `tests/issue-triage.ts` (the route: the desktop captain only, its body, the read),
`tests/issue-fix-ui.mjs` (run with bun: it imports TypeScript; the checkboxes, both Select alls, the bar, the
confirmation for 117 issues sent once, its focus and its text, a row's Fix, Investigate again, Escape, each row's state
and each category's line, at 1440 and 390 zh-TW).

### The issue-triage workflow

`workflows/v2/issue-triage.wf.yaml` (`src/issue-triage-workflow.ts`, internal: Firstmate starts it with
`studio_triage_issues`) triages one batch of a connected project's open issues:

1. **Snapshot.** Studio reads the open issues through the project's GitHub grant (GET only) and pins the code: the commit
   the base branch is at, cloned read-only under `data/work/issue-triage/<task>/checkout`, never touching the project's
   own repository. The batch is the issues named, else the oldest open issues not investigated at their current text
   (15 by default, at most 50). For the batch it also reads, GET only: each issue's latest comments (at most 20, each
   at most 4000 characters, 24000 together, cleaned like the text: NFKC, no zero-width or bidi characters, no HTML
   comments), the 50 most recently updated closed issues (title and the first 2000 characters, for duplicates) and the
   trusted open pull requests that name an open issue on purpose. The snapshot's hash covers all of it.
2. **Start card.** Captain-only: the batch, the commit and both investigators' models. Nothing paid runs before it;
   closing it removes the checkout. It is refused before it is shown when both investigators would run on one model while
   this machine has another usable model (or no provider facts were read), or when their rounds would not be in the round sandbox with no network beyond the model (a sandbox-off grant, an
   `egress.allow` policy, local unrestricted mode).
3. **Two investigators** on the maker and reviewer seats (Claude and Codex without a Studio team; the team decides
   otherwise) follow `workflows/skills/issue-triager.md`. They run on two different models, of one vendor when only one
   is signed in. Only when this machine has one model at all (a vendor out of quota or with unreadable quota still counts;
   the facts are read again first) do both run on it: the start card says so ("Investigators ran
   on the same model; agreement is weaker evidence", with why), Studio's ledger records it (`issue-triage-independence`),
   the record step accepts the two reports only from exactly the pair that card confirmed, the approval card says it, and each package the batch adds keeps
   `investigators: {level: same, by, en, zh}`, shown on the project page beside the package.
   They read issue text and comments only through `issue_read` (this batch and the closed issues the brief lists, marked
   untrusted; it also names the open pull requests found for an issue) and the code only through
   `fs_list`, `fs_search` and `fs_read` on the checkout, in the round sandbox with no network and no token. They submit
   with `triage_submit`: Studio refuses a report for another commit, one that does not cover the batch exactly once, or
   one with a finding without its fit,
   and answers with every finding that fails the check (a file, symbol, line range or quote it cannot find, or a quote
   `fs_read` never showed that investigator), so the investigator can correct it. The ledger records a digest of what
   `fs_read` returned next to each report; a report whose reads are missing or changed is refused, and one from a round
   that ran before Studio recorded reads is refused by name (triage those issues again).
4. **Record.** Studio checks both reports (refused when both ran on the same model), reads the issues and the batch's
   comments again (a package with an issue edited, commented on or with a comment edited meanwhile goes to "For you to
   judge"), joins the batch to the stored triage (a closed issue's
   package is dropped, an edited issue's package becomes stale and the issue is taken again by a later batch) and
   removes the checkout. Before removing it, Studio writes the batch's docket for the disagreement court (below).
5. **Disagreement court.** When the batch left items for a person, a captain-only card waits for the captain's rulings
   (no timer); with none, the step passes on. Applying them is its own step (`rulings`); then the batch goes on.
6. **Approval card.** Captain-only, naming the security packages and that whoever owns security must agree, and counting
   the batch's issues that need information from their reporter and those set aside for the captain (a person's work, a
   duplicate, a pull request open), all listed on the project page and none posted to GitHub. It holds the packages the
   batch proposed and those the rulings made. Approving reads the issues once more: a package whose issue changed is
   stale, never approved. Every step is on the Task's signed ledger (`issue-triage-snapshot`,
   `issue-triage-report`, `issue-triage-written`, `issue-triage-docket`, `issue-triage-ruled`, `issue-triage-approved`).

The definition is version 2 (the court added). A Task pinned to version 1, started before, runs on: its steps accept
either definition, and a version 1 Task has no court.

### The disagreement court

`src/domain/issue-court.ts` (the docket and the rulings), the `court` and `rulings` steps of `src/issue-triage-workflow.ts`,
the docket page `public/court.js` (`#/court/<project>/<task>`, opened from the court card's "Open the docket").

- **The docket.** The record step turns the batch's items for a person into cases, each issue in one case; an issue
  edited on GitHub meanwhile, or closed, is left out (a later batch takes it again). An issue the two reports disagree
  on, or whose finding Studio's check refused, is a finding case, named by what differs: the state, the place in the
  code (no shared file), whether it can be located at all (one side not-found or needs-info), one report missing it,
  or the check. The issues of an item both reports agree on and both pass are one grouping case. An item set aside
  before packaging (a likely duplicate, an open pull request naming it, a person's work) is a case of its kind. Each
  side carries what Studio checked: its state, its locus (a file that exists, a symbol only when it is a code name, line
  numbers), the code around the stated range as read at the pinned commit with the quoted lines marked (at most 60 lines
  a locus), Studio's check (or its problems), its repro and questions as model-written text, and each issue's hash and comment count as
  investigated. The docket is a file beside the Task with its digest on the ledger, recorded before the triage is
  written; a changed docket is refused, and a triage with a court whose docket is not on the ledger stops there (it is
  never taken for one with nothing to rule on).
- **The page.** One case per screen: the issue numbers and titles (untrusted text), what differs, A and B side by side
  with their checked code, and the rulings docked below (keys 1 to 4, R for a one-line reason, Z to undo; on the phone,
  taps). No suggestion is shown. The issue button opens the issue as the snapshot holds it (its text, labels, and the
  comments the snapshot read, as text; the snapshot holds none unless it read them) and a link to it on GitHub. A locus or
  an excerpt opens the file at the pinned commit (`GET /api/issue-triage/<project>/court/<task>/file?path=`), read from
  the git objects of the repository the triage recorded when it pinned the commit (never a checkout; nothing written):
  only a file a side of the docket names or quotes, a regular file inside the repository, not under `.git`, at most
  512 KB, text; it scrolls to the quoted lines and links to them on GitHub at that commit.
  Escape, the backdrop or the close button closes a popup. Every text is a text node; the only links are https to
  `github.com/<repository>`, built from the docket's checked repository and commit. Rulings not sent yet are kept in the
  tab (sessionStorage) until they are.
- **Rulings.** A finding: A, B (that side's finding must pass Studio's check), neither, or needs information. A
  grouping: A's grouping, B's, all separate, or needs information. A duplicate: confirm, not a duplicate, or needs
  information; a pull request open: wait, take it anyway, or needs information; a person's work: agree, give it to an
  agent, or needs information. The page sends them once (`POST /api/issue-triage/<project>/court/<task> {rulings}`, the
  captain on the desktop or the phone: they are the court card's answer). Studio checks them against the docket (each
  case of the docket ruled exactly once, a pick its kind offers, a reason of one line) and refuses the whole set
  otherwise, keeps them
  beside the Task under their digest, and answers the card with that digest; a bare answer of the card (without the
  rulings) is refused, and only the captain answers it. "Leave them for the project page" applies nothing.
- **Applied** (the `rulings` step, once per card). Studio reads the issues again first (GET only): a case whose issue
  changed on GitHub since it was investigated (its title, text or labels, or its comment count), or closed, is not applied and writes no gold; it stays under "For you to
  judge" with why, and the next triage takes it again. What the rulings decide is kept beside the Task, then the triage,
  the gold set and the ledger are each written unless already there, so a step run again after a failure or a restart
  completes them without applying anything twice. A or B:
  that finding becomes the issue's state and locus; code to change makes a single package (a recheck when maybe fixed)
  waiting for approval; nothing to change puts it with the agreed no-code issues. A grouping: each part a package
  waiting for approval; a part that holds all of a package this batch proposed takes it in (the issue one report left
  out joins it) while that package still waits for approval; one declined or approved meanwhile is left as it is and its
  issues stay out of the part. Neither: the issue is released, triaged again later. Needs information: with the no-code issues as
  needs-info, the reports' questions for the reporter kept (shown only in Studio). A confirmed duplicate or a person's
  work: recorded, nothing packaged, nothing closed or labeled on GitHub. Waiting for the pull request: recorded, and the
  issue stays set aside as in progress, so it can still be taken on the project page. Not a duplicate, take it anyway,
  give it to an agent: what both reports agree on is adopted (a single package marked as both reports' agreement, or the
  agreed no-code state; given to an agent, the issue's fit becomes agent); where they disagree the issue stays under
  "For you to judge" with why. Taking it anyway follows the project page's rule (`takeRefusal`): a person's work, a
  duplicate, or no agreed code to change is refused and stays set aside, the refusal recorded; taken, the package
  records the pull requests. Not a duplicate drops the duplicate mark and applies the rules the duplicate went before,
  in the triage's order: an open pull request naming it sets it aside as in progress, a person's work as human-fit;
  only then is the agreement adopted. A case set aside shows why: the pull requests and their authors, the fit reasons and whether one
  or both investigators gave them, the symptom each issue's text quotes. Each ruling is kept on the triage record (`rulings`: case, issues, pick, reason,
  packages, who, when) and on the ledger (`issue-triage-ruled`), and written to the project's gold set as the captain's
  label (`IssueEvalStore.addCaptain`, the answer replaced whole, docs/units/issue-eval.md): the state, the files and the package where the ruling
  says them (nothing for neither, a duplicate, a pull request or a person's work). Nothing is written to GitHub: no
  comment, label, close or request.

### Working a package

The advanced path (the plain one is "Fixing issues" above, which uses the same proposal path). `studio_work_package {project, package}` (Firstmate, in a captain's turn) proposes the next issue of an approved package
on code-firstmate, through Studio's own proposal path: the captain approves the Task on its dispatch card, and the
code-firstmate definition is unchanged. One person works a package one issue at a time: an ordered package in its
order, the next issue only once the one before is merged; a one-change group is one Task for all its issues; an issue
whose Task ended without a merge is offered again; a recheck package is not code work. Studio reads the issues again
first: one edited since it was investigated (its title, text or any label) makes the package stale and nothing is
proposed; one missing from that read (closed, or moved between pages while read) is refused once, the package unchanged.

The Task's request is built only from what Studio derived or checked (`issueBrief`): the issue numbers, each title quoted
on one line as untrusted text, the files both investigators named (each exists at the triaged commit; `triageRecord`
keeps only those), a symbol only when it is a code name that file contains, line numbers, the step in the package, a
done line that must fail before the change and pass after, the rule that the Task stops on its local branch and its
commits name no issue and mention no one, and, for a security issue, no exploit detail there either. It names each issue
as "issue n", never `#n`. Model-written text never goes in: not the repro, not the
tag, not a package's why. The investigators read the issue's untrusted text, and two models can be steered by it alike,
so their agreeing on a function does not make their words safe for a worker that runs commands; the page still shows
the repro to the captain. The issue's body never goes in.

The Task is **tainted**: Studio marks it (`_tainted`, a parameter no model can set: `proposeTainted` in
`src/firstmate.ts`; a held proposal proposed again and a new Task from its failure card keep it), and the runtime starts
it under the built-in `issue` profile (docs/architecture.md, Profiles): its text is withheld from Firstmate and from
other Tasks' briefs. A tainted Task never
touches GitHub: its review-request adapter is the local one whatever the project's grant (`selectedAdapter` in
`src/domain/code.ts`), so nothing is pushed, no pull request is opened and nothing on GitHub is read for it. Reviewed and
past CI, it does not reach the merge card: it ends at Remote readiness, ready on its local branch (`taintedReady`: the
branch, its head and its base on the run's ledger as `tainted-ready`, the Task closed with "ready on branch …, not
published"), and its merge step refuses it. The diff and the evidence stay on the Task's page in Studio. Studio offers no
way to publish such a branch yet; a later, explicit captain action may. Which issue a Task works on stays in Studio (the
package's work record, the run's ledger). As defence in depth its commit messages name no issue and mention no one:
GitHub links any `#n`, `GH-n`, `owner/repo#n`, issue, pull request or discussion URL (with or without `https://` or
`www.`, or a relative `issues/n` path) back to that issue, and notifies an `@user` or `@org/team`, so each reference
becomes "an issue" and each mention loses its `@` (`withoutGitHubLinks`, `src/domain/pull-template.ts`; an HTML entity,
a CSS color, a URL's anchor and code spans stay as written). Its reviewer always works in run mode (the tests run),
whatever `reviewer.mode` says. And it runs only in the OS sandbox: while Studio is in local unrestricted mode
(`CREW_LOCAL_UNRESTRICTED`) or a sandbox-off grant is open for its project, no step of it starts, no agent turn opens, no
check runs (a node's, an edge's, a card's or one a domain runs after an answer) and no card answer carries it on, though
holding it is always allowed (one rule, `taintRefusal` in `src/runtime/engine.ts`). The package records each issue's
proposal; the Board shows where its Task stands (in progress, ready on its branch, merged, ended without either) and how
to start the next one: an issue whose Task is ready counts as done for the package's order.

Tests: `tests/issue-triage.ts` (snapshot, checks, comparison, packages, batches, merging, approval, declining, next issue, brief, store, routes; the court's docket, groupings, set-aside cases, rulings, needs-info questions and routes),
`tests/issue-triage-workflow.ts` (the workflow end to end against a local GitHub stand-in with scripted investigators:
both cards, the tool limits, refused reports, changed issues and comments, needs-info, fit, duplicates and pull
requests in progress, one model, Firstmate's tool; the court passing on, its card, each ruling applied, gold labels, who
may rule, the issue and file views, and each kind of item the triage sets aside ruled in the court), `tests/issues-ui.mjs` (the
project page at 1440 and 390 zh-TW: the batch form and what it sends, one model refused, packages, order and locations,
links, a title with markup, status and Task progress, each package and match in its category and the rest after them, approve and decline, the needs-info questions as text with nothing posted, the people's issues, duplicates and pull requests in progress, the empty state, the Crew section's seats; the
Board has no Issues view), `tests/tainted-task.ts` (a tainted Task: only Studio marks it and the dispatched Task keeps it,
no GitHub call through the whole code-firstmate flow and an end on its local branch, no issue reference or @mention in
its commits, run-mode review, no step, agent turn, check or carrying answer outside the OS sandbox). `tests/issues-ui.mjs`
also drives the docket page at 1440 and 390 zh-TW: one case per screen, the popups, the keys, the rulings sent, no
request to GitHub. Both workflow tests
check that GitHub is only ever read (no POST, PATCH, PUT or DELETE).

### Measuring triage and categories

A gold set per project (in the data directory only) and an offline scorer that replays the stored investigator reports
through the current rules: `bun scripts/issue-eval.ts mine|label|import|score <project>` (docs/units/issue-eval.md).

## The merge card's review room

Every merge card, wherever it is shown (the Inbox, the Task page), carries the same "Open review room" entry and the
room's summary: how many versions of the page it has and what they cost (`3 versions of the page · US$1.23.`), or that the
first page is being made. The room is its own page (`#/room/<card>`): a skill's page about the change (baton, built in, by
default) and the room's tutor answering questions about it, read-only, each run paid and confirmed; it never answers the
card or changes merge readiness. Unit spec: [review-room.md](review-room.md).

### A reviewed branch, and a pull request by its URL

The review room is not only the merge card's. A Task page shows "Open review room" once Studio's review passed at the
Task's head (`#/room/R-n`): on its way to the merge card, and on a tainted Task that ends ready on its local branch,
never published ("· new commits" when the head moved since the captain last looked). The Review Room's home (`#/room`)
and a connected project's page take a pull request's URL (`https://github.com/<owner>/<repo>/pull/<n>`, any repository: a
connected project's read with its grant, any other one read-only, anonymously or through the captain's gh login) and open its room
(`#/room/PR-…`): its state on GitHub (open, draft, approved at this head and by whom, merged, closed, from a fork), how
many commits came since the last page, "Check for new commits" (an explicit read, never a polling loop), and the
reviewers' notes. Merged or closed, the room stays readable and takes no turn; a merged one still makes paid pages, a closed one none. A pull request no Studio Task made runs on the project's approved crew reviewer (its first confirmed run makes a small host Task; no approved crew: "Approve this project's crew first"). Unit spec: [review-room.md](review-room.md), "Subjects".
