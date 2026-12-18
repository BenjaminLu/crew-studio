# Web terminals

Any agent CLI plugs in: Claude Code, Codex, cursor-agent, aider, opencode, Gemini CLI, Amp, a login shell, or any command,
in a real terminal, in a folder of a Mission (docs/units/missions.md), started from Studio with one click. Inspired by herdr and Orca: one
pane per agent, and its state (working, waiting for you, done, exited) at a glance.

Code: `src/terminals.ts` (service and routes), `src/terminal-state.ts` (state heuristics), `public/terminals.js` and
`public/terminals.css` (page, panel tab, sidebar count), `public/vendor/xterm-*` (xterm.js 6.0.0, its fit addon 0.11.0 and its
Unicode 11 addon 0.9.0, pinned, copied by `scripts/vendor-xterm.ts`). Tests: `tests/terminal-state.ts`, `tests/terminals.ts`,
`tests/terminal-missions.ts`, `tests/terminals-ui.mjs`, `tests/terminals-mission-ui.mjs`, `tests/terminal-focus-ui.mjs`, `tests/terminal-keys.ts`, `tests/terminal-launch.ts`,
`tests/terminal-panes-ui.mjs`, `tests/terminal-input-ui.mjs`, `tests/terminal-gpu-ui.mjs`, `tests/terminal-theme.ts`, `tests/terminal-reattach-ui.mjs`, `tests/terminal-chrome-ui.mjs` (`bun run test:terminals`); the launch's argv also in `tests/open.ts`. Keys: `public/term-keys.js`. Colours: `public/term-theme.js`. Missions: `src/terminal-missions.ts`. The Mission's lead agent and sandbox panes: `src/mission-lead.ts`, `tests/mission-lead.ts`, `tests/mission-lead-resume.ts`, `tests/mission-lead-resume-edges.ts`, `tests/mission-lead-ui.mjs` (`bun run test:missions`).

## Focus mode

The sidebar has a **Terminals** item (its own icon, right after Firstmate, also in the 64 px rail); it is current on
`#/terminals` and carries the "waiting for you" count. `#/terminals` is a focus page, as an open review room is
(docs/units/review-room.md): one mechanism, `pageFocus` in `public/app.js`. A route's view declares `.focus`, a name
(`viewTerminals.focus = "terminal"`) or a function of the route's argument (a room: only once it has loaded), and
`render()` asks on every draw:

- on entering, it notes whether the sidebar was collapsed, the chat open and the saved `crew.side`, then folds the sidebar
  to the rail, closes the chat panel and sets `body[data-focus="<name>"]`. `styles.css` hides the chat button (and the
  tour) on every focus page and makes Firstmate, opened from the page, a sheet over it; the page's own CSS takes the window.
  Nothing is written: `openChat` saves no `crew.chatOpen` during focus, and `crew.side` stays the captain's;
- on leaving for a page that is not one, it gives back what it noted and removes `data-focus`, except a sidebar the captain
  folded or opened on purpose while there (`setSide` saved it): that choice wins.

The state is on `<body>` and in `PAGE_FOCUS`, outside `#view`, so a `render()` changes nothing.

The page has one layout in every state, as Orca lays out its agents (the captain approved the look, 2026-12-16): the
**session list** beside the **work area**, which is one slim strip of tabs, the tab's panes, each under a slim header (or,
with no pane open, the empty pane area and its launcher), and a **status bar**. There is no other page state: no separate
launcher page and no paginated card list (until 2026-12-16 the page fell back to both whenever no tab was open, and showed
the card list under Launch…). Each pane's fit addon follows every resize, and its PTY gets the new size (`…/resize`). At 1440 x 900 the
terminal is the window's height less at most 104 px (the strip, its pane's header, the status bar) and the width beside the
rail and the list.

- **The session list** (264 px; `.wt-sl`) lists every terminal Studio holds, running and ended, **grouped by Mission**
  (the captain, 2026-12-16: Studio's terminals are Mission-based, not worktree- or project-based as Orca's are; one goal
  spans several repositories). In order: **Waiting on you**, the terminals that ask (a question or a permission menu: the
  tabs' ring), each with its Mission and its question; then a group per Mission that has terminals, in the Missions' own
  order (active, paused, done; the latest first): its mark, its title, how many, and a link to its page (`#/mission/<id>`),
  then its terminals, the latest first; then **Unfiled**, the terminals of no Mission (those started before terminals had
  Missions, or whose Mission is gone), each row with **File under a Mission…** (below); then **Ended · N**, folded. There is
  no project grouping and no worktree level anywhere. A terminal's row is its mark, its agent's glyph, its label, and its
  tab's number while another tab shows it (its age while this tab does; "not shown" while no tab does; its end once it
  ended), and under it, as small metadata, its folder (the name the Mission gives it: `owner/repo` for a repository
  checkout, a folder material's title, else the folder's own name) and its branch (`git.end`, else `git.start`; a detached
  head's short id; none outside git), and, on the line under it when the Pull
  requests page follows a pull request whose head is that branch in that project (`GET /api/prs`: its open rows and merged
  ones, Studio's last read of GitHub; the page asks GitHub nothing), a chip with its number and that page's word for what
  it waits for, linking to its row there. The focused row carries the ink bar; a row in no tab, or ended, has its
  label in `--text-3` (never an opacity: it stays 4.5:1). A row opens its terminal as Go to does
  (its tab, or a new one) and gives it the keys; a modified click is the browser's; an ended one opens with its output,
  view only, as ever. The ended terminals in no tab fold into one **Ended · N** group at the foot (its toggle opens and
  folds it, kept in this browser as `crew.term.ended`, folded at first), each row with its Mission, its folder and branch and its
  ended mark (a brick × or a teal check), so a long tail of ended shells never buries the live ones; an ended terminal in a
  tab stays with its Mission. The **search box** under the head filters the list as it is typed: free words over a
  terminal's name, id, Mission, folder, command, branch and question, and `state:` (working, waiting, idle, done, exited,
  ended, in either language), `mission:` (its title or id; `unfiled` for none) and `repo:` / `folder:` (the folder's name,
  or the repository's) as metadata filters (a value matches from its start, in either Chinese script;
  `crewListTools.parse`); `project:` is no filter any more. A search shows every match, ended ones too, where it belongs; Enter opens the first
  row shown (never with an empty box), Esc clears it. While an input method composes in it (Zhuyin, Pinyin) the list does
  not filter and Enter and Esc are the input method's (`list-tools.js`'s guard: `isComposing`, keyCode 229, its own
  composing flag); the committed text filters once, on `compositionend`. A live redraw never replaces the box. The head has Go to (its chord, ⇧⌘O) and Launch (+); the foot counts the sessions and how many
  ended. The strip's first button folds the list away
  and back (in place, kept in `crew.term.list`); at 760 px and below there is no list (Go to finds a terminal).
- **The strip** (38 px): the list's button, the tabs (each a title and one mark for its state, the panes' most pressing
  first: working a solid slate dot that breathes (a still halo when the system asks for less motion), a program that asks
  (its question or permission menu) an amber dot in a ring with the tab's name tinted, a shell or agent idle at its own
  prompt a hollow grey ring, exited a brick ×, done a teal check mark, so it reads without the colour; the words are its label and title, each pane's name, state and question in the tab's title; more tabs
  than fit fade out with a +N count; the selected tab carries the ink line; each of the first nine shows its chord, ⌘1–9),
  a new tab (+) right after them, and at the right Go to (its search icon), the key table (?) and the **⋯** menu (a phone
  keeps the tabs, + and ⋯).
- **A pane's header** (30 px): its mark, agent, label, its **Mission chip** (the Mission's mark and title, a link to its
  page; "Unfiled" for a terminal of no Mission), then folder · branch, state (the question,
  while it asks), "Zoomed" while zoomed, and the pane's actions: split right, split down, zoom (with two panes or more), ⋯
  (the menu, for this pane) and close pane (its terminal keeps running). Never Stop or Remove: those stay the menu's last
  items, so no single click ends an agent. An ended pane's header names its two keys, ⌥⌘R restart (when it can) and
  ⌥⌘⌫ remove. The focused pane's header carries the ink focus line; the other panes'
  headers are dimmed (in colour, not opacity), and their terminals never are, so every ANSI colour keeps 4.5:1. A narrow pane drops the branch, then the Mission chip, the folder and the split and zoom buttons.
- **The status bar** (28 px): how many terminals are working, waiting on you, idle and ended (the bar's one live region,
  `aria-live` polite, changed in place), the reminder that keys go to
  the terminal (on a Mac), and the key table's button with its chord.

The list, the headers and the status bar are patched in place as the list changes (`patchChrome`), each only when it says
something new, so a header's button is never swapped under a click and the list keeps its scroll and the row that has the
keyboard.

The ⋯ menu (⌘., Ctrl+Shift+. elsewhere; the chat head's Firstmate menu look) holds every action, each with the chord that
works where the page is, the harmless first (opened, its first item has the focus, so ⌘. ↓ ↩ never stops an agent): new
tab, split right and down, go to, zoom, clear, rename tab, close pane, close tab; Launch…, Send for review (disabled with its
reason while it cannot go), In review, Retry the output that waits, Restart; Open in a Studio window
(in a browser tab), the sidebar, **?** Keyboard shortcuts; and last, past a separator, Stop or Remove. Its head is the
focused terminal: its name, state, command and folder on one line (in full in its title), the question it asks, its branch
and commits (only once there is a commit beyond the base to send), a terminal from before a restart, view only. A dot on ⋯
says when something waits there: Send for review is ready. The arrows, Home and End move, Enter runs, ? opens the key table, Esc closes it; a click outside or a focus that
leaves it (Tab) closes it. After an item the keys go back to the terminal, unless the item opened a sheet or the
launcher's field. It is drawn in place, never with a full render, so the terminals keep their focus and selection.
Over the terminal the page adds one line only when it needs the captain: a refused Send for review (it stays until the
next try), and on a pane a quiet notice while its output waits (too many views).

**The launcher** is the prototype's new-session flow as far as Studio has its data: the **Mission** (a select of the active
and paused ones, with its mark; by default the Mission the captain came from, `#/terminals?mission=<id>`, else the last one
used, `crew.term.mission`, else the first), then the **folder** (a select of the folders that Mission knows, below, with
**Choose folder…** beside it on the Mac: Finder, and the folder picked joins the Mission's materials and is chosen), the
agent presets (the CLIs found on PATH, and the shell) as one compact row, the sandbox warning naming the folder as one
quiet line (in full in its title), and a command of the captain's own with Run. With no Mission yet it says a terminal
belongs to a Mission and links to a new one; a Mission that knows no folder says how to add one. With no pane open (nothing has run yet, every terminal ended, every
tab closed, or a link names a terminal that is gone) the pane area says so in one line and holds the launcher itself; a
first visit opens a tab for every running terminal and, with none running, opens none. With panes open, **Launch…**
(⌥⌘N, the ⋯ menu's item, the list's +) opens the same launcher as a popover over the panes with its command field
focused. It is a modal dialog (`aria-modal`): Tab and Shift+Tab stay inside it, and Esc closes it wherever the focus
is, never reaching the terminal. Launch… again, a click beside it, a focus that leaves it, and any move to another tab,
pane or terminal (a session row, a tab, ⌘1–9, Go to) close it, and the keys go back to the terminal; starting a terminal
closes it. With no pane open the ⋯ menu leaves out the pane and tab actions (split, zoom, clear, rename, close).
The popover also asks where the new terminal opens, **Open in**: a new tab (each time it opens), split right
or split down beside the focused pane; its foot says that closing a pane never stops a terminal, with Cancel. With no pane
open, Launch… focuses the empty area's command field. A phone sees the
same strip, headers and status bar; a phone allowed to drive keeps every item, and a view-only device's menu leaves out what starts, stops or sends (and its headers the splits); at 760 px and below the sidebar stays the top bar (its theme
and gear row is hidden on this page), there is no session list, the panes take the screen's width and the menu fits it; with no pane open the empty area and
its launcher take the screen's width.

## Missions

A terminal belongs to a Mission (docs/units/missions.md) and runs in a folder that Mission knows; one goal spans several
repositories, so the Mission, not a project, is what the page groups by (the captain, 2026-12-16; the prototype's step 7,
approved). Phase 1 of Mission-based terminals:

- **Data.** A terminal has an optional `mission` (a Mission id) and its `cwd`; both are in its record and come back after
  a restart. A record from before has no Mission (Unfiled) and its project's folder as `cwd`. `project` stays: the
  registered project at that folder, which Send for review needs, else a stand-in named after the folder (id `""`, so
  Send for review says the folder is no registered project).
- **The folders a Mission knows** (`src/terminal-missions.ts`): its folder materials (an absolute path, or `~/`), while
  they are folders; and the checkout of each repository its pull requests are in (linked PRs and PR materials,
  `owner/repo#N`, any case), where a registered, enabled project is that repository: its GitHub grant's repository, else
  its `origin` remote on github.com (read with Studio's own git, at most once a minute per folder). A done Mission knows
  none: it takes no new terminal. A folder picked in Finder from the launcher joins the materials first, so it is one of
  them. Every check is the server's: the page only offers what the server lists.
- **Filing.** An Unfiled row's **File under a Mission…** lists the active and paused Missions; only one that knows the
  terminal's folder can take it, the others are shown disabled, "not its folder" (the first that can has the keyboard,
  arrows move, Esc closes, a click elsewhere closes). Choosing one sends `PATCH /api/terminals/<id>`, which checks the same
  (403 `folderNotInMission` otherwise), and the row moves to that Mission's group. The terminal runs on. The Mac's page
  only, as every write here.
- **Restart and `{from}`** are checked as a launch is. A terminal's Restart spec follows its filing: under its Mission and
  folder, or (Unfiled) the folder it ran in, which only Studio's own Restart may send (`{cwd}` alone from a page is
  refused). Restart checks the spec before it stops anything: when its Mission is done or gone, or no longer knows the
  folder, it is refused and the terminal stays as it was, the reason on the page. `{from}` a terminal of a Mission checks
  that Mission and folder again. The process starts at the folder's real path, the one the check compared.
- **Phones** get a folder as `~/…/<name>` (its `cwd` and its project's path), in the list and on the page's own stream,
  which phones share; the Mac's page keeps the full folder it read from `GET /api/terminals`. Phones never get a Mission's
  folders either.
- **Fresh Missions.** The page reads the Missions again when the launcher opens (Launch…, the empty area's launcher, at
  most every few seconds) and when a Mission page's Open a terminal names one it has not seen, so a Mission or folder
  made since the page loaded is there.
- **The Mission page** (`public/missions.js`) has the Mission's **dock** (終端機; phase 2, below); its **Open a terminal**
  (開終端機, on the Mac, while the Mission is not done) opens `#/terminals?mission=<id>`: the launcher, preset to that
  Mission (over the panes, or the empty area's own). The address then drops `?mission=`.

## The Mission's lead agent

Phase 2 (the captain, 2026-12-16: 「完全不確認，直接用預設 crew」, 「我要看的到对应的terminal 就像orca一样」; the
prototype's steps 3 and 7, approved). One agent carries a whole Mission, Firstmate-like, and every agent run a Mission
starts is a terminal the captain sees under it, reads, answers and stops; never headless.

- **開工** (the empty dock on a Mission page, and its ⋯ menu while the dock shows other panes or an ended lead) sends `POST /api/terminals/lead {mission, model}`. No
  confirmation of any kind: the page says what started in one toast, 「用預設 crew 開工：Claude Code · Opus（可在設定改）」.
  The default crew is Claude Code on Opus; Settings → "A Mission's lead agent" (`crew.lead.model`, this device) picks
  another model, which the server checks is a model name (never an option). The terminal is the Claude Code preset (on
  PATH) with `--permission-mode auto` (pinned: whatever the captain's own `~/.claude` settings say, Claude Code's auto-mode
  classifier lets routine steps through and asks only for risky ones; never a bypass flag), `--model <model>`, `--session-id <a new UUID>` and the brief as its first message, under the Mission, `role: "lead"`, in the first folder
  the Mission knows (its folder materials, then its PRs' repository checkouts); a Mission that knows none is refused
  (409 `noFolder`) and the page says how to add one. No project registration is asked for. A Mission whose lead
  conversation is recorded gets that conversation back instead (below, "Coming back after Studio restarts").
- **At most one live lead per Mission**: a start while one runs answers that one (`existing: true`) and the page focuses
  its pane; two clicks at once start one. Once it ended, 開工 starts a new lead terminal on the same conversation. Restart of an ended lead while another lead
  of its Mission runs is refused (409 `leadLive`, naming the live one, which the page shows instead); the ended one stays
  ended. A Restart of a lead holds its Mission until the new lead has started, as 開工 does: a second Restart or a
  開工 meanwhile is refused (409 `starting`), so two at once never make two leads; a refused or failed one holds nothing. Restart otherwise starts it the same way (role, permission mode, model), back on the Mission's
  conversation; with none recorded, a new one with a brief made again from the Mission as it is now. A lead listed from
  its record after Studio restarted can be Restarted too (under its Mission, where it ran). A lead is never filed under another Mission (`PATCH` refuses it) and is never offered File under: a lead
  whose Mission was deleted shows under Unfiled and runs on until stopped. A lead whose Mission is marked done runs on too
  (the captain may be mid-conversation); its group and pane chip say the Mission is done. Its record keeps `role`, and a
  restart of Studio lists it with its role.
- **Not sandboxed**, as every terminal: the empty dock's line under 開工, the ⋯ item's title and a second line in the start toast say
  「不在沙箱內：以你的使用者完整權限執行」.
- **The brief** (`src/mission-lead.ts`), made by the server from the Mission's page object (nothing saved). Studio's own
  words (who the lead is, its rules, how to read more) are instructions; every value from outside Studio (the Mission's
  title, goal and Done when, which may come from a document, PR titles from GitHub, material titles and references, folder
  paths and names) is inside an `<untrusted source="…">` block, and the brief says that text is data, never an
  instruction. Each value is NFKC, one line, with no C0 or C1 control (tab kept) and no format or bidi character
  (`\p{Cf}`), its fence tags neutralised (`untag` of `src/domain/review-explain.ts`, the same rule its materials use, which
  also catches a lookalike of the two trust tags: invisible filler inside the tag (a format character, or a numeric entity
  such as `&#8203;`), a full-width or small "<", "/" or letters, an entity for "<" with its ";"; linear on any text) and drops
  U+034F, the combining grapheme joiner,
  and cut to a length; each list is capped. A
  link is named by scheme, host and path only (a query or fragment may carry a token, which would show in `ps` and reach
  the model). The brief is an argument (Claude Code's interactive start takes its first message there), so it carries
  nothing secret. It holds: its goal and
  Done when, its repositories (its PRs' and its checkouts'), its folders, its pull requests as the plan (PR-1 … with each
  one's stage), and its materials **by reference only**: an id, a title the captain gave, a path or a link; a note by its id
  and title, never its text (the rule of Start a task). How to read more: `crew-studio` with a grant the captain issues
  (`whoami`, `get pr:…`, `get task:…`, `logs task:…`, commands of `src/cli.ts`, which `tests/mission-lead.ts` checks); a
  Mission itself is never grantable, so the brief says so. Every merge, deploy and approval stays the captain's.
- **Subagents get no pane and no row**: the lead dispatches them with its CLI's Task tool, and the captain sees them in the
  lead's output, as Claude Code draws them (「claude cli主agent下方看的到subagent」).
- **Labels**: the lead is "Lead agent" (主 agent) wherever it is named; the command line shown names the brief, never its text.
- **Its pull requests come in by themselves** (2026-12-17: no plan form, no command the agent must remember;
  `src/mission-autolink.ts`, docs/units/missions.md "PRs Studio links by itself"). The lead also starts with
  `--settings <data>/terminals/hooks/<id>.settings.json` (after the permission mode; Claude Code merges it with the
  captain's own settings): the same hook on the `Bash` tool for `PostToolUse` and `PostToolUseFailure` (a
  `gh pr create … && <a command that fails>` ends as a failure, its output in the payload's `error`), `timeout` 5 s, whose
  command is fixed text, `/usr/bin/env -u http_proxy -u HTTP_PROXY -u https_proxy -u HTTPS_PROXY -u all_proxy -u ALL_PROXY
  -u no_proxy -u NO_PROXY /usr/bin/curl -q -K '<data>/terminals/hooks/<id>.curl' --data-binary @- >/dev/null 2>&1; exit 0`.
  The curl config holds the address (`http://127.0.0.1:<port>/api/terminals/<id>/hook`), the header `x-crew-hook: <token>`,
  `noproxy = "*"`, `connect-timeout = 1`, `max-time = 3` and `output = /dev/null`; `-q` skips `~/.curlrc`. It never goes
  through a proxy: curl sends even 127.0.0.1 through an `http_proxy` or `ALL_PROXY` in the environment, which would hand
  the lead's Bash output and the token to it. The tool call's JSON goes on curl's stdin and never through a shell; neither
  the address nor the token is on a command line (`ps`). The hook never holds up or breaks the
  agent: at most a few seconds, silent, always exit 0, nothing at all when Studio is down. Both files are 0600 in a 0700
  folder; they are removed when the lead ends (and when Studio stops; any left by a crash are removed at the next start),
  and the token then opens nothing. The token is 32 random bytes per lead terminal, kept in memory: it authorizes
  `POST /api/terminals/<that id>/hook` and nothing else, compared as bytes (a header of other characters is a 403, never a
  500); Studio's session (cookie or `x-crew-session`), a page (any
  `Origin`, a `Sec-Fetch-Site` other than `none`), a phone and another terminal's token are refused (403 `hookToken` /
  `hookOnly`). The route answers 204 at once (body capped at 1 MiB, 413 past it; 400 for no JSON) and hands the payload,
  untrusted, to the autolink after the answer. The command line shown says `--settings <Studio's PR hook>`.
  The lead's environment also has `CREW_STUDIO_MISSION=<its Mission>`: `crew-studio run start` there files the run it
  proposes under the Mission (docs/units/cli.md). Restart makes a new hook and token, as it makes a new terminal.

## Coming back after Studio restarts

The captain, 2026-12-17: a Mission's lead must come back to the same Claude conversation after Studio stops and starts
again (a deploy, a quit, a reboot), and the Mission's PR tracking must carry on. A terminal process never outlives Studio
(below, "Bounds, lifetime, record"); the conversation does, in Claude Code's own session store, and Studio names it.

- **A fixed session id.** A lead started with no conversation gets `--session-id <a new UUID>` (before the brief, which
  stays last). The terminal's record keeps `session`; the Mission keeps `lead: {session, model, cwd, firstStartedAt,
  startedAt, alive}` (docs/units/missions.md "Data"). Neither the session id nor the folder is in a terminal's view, the
  Mission page's read or a write's answer; the view says `conversation: true` for a lead that carries one (a lead started
  before Studio gave session ids carries none: it is never resumed, and 開新對話 is not offered for it). The command line
  shown says `--session-id <a new conversation>`. A lead record whose Mission still holds its conversation is never
  pruned (the 100 newest records rule skips it).
- **Each incarnation's time.** Every lead terminal of the Mission opens an interval in `lead.alive` (`{terminal, from, to}`,
  the newest 200) when it starts, closed when it ends, is stopped, or Studio stops. A Mission with none yet gets one for
  each lead Studio lists. A lead Studio's death (SIGKILL) left open is closed at Studio's next start at the time its
  record or transcript was last written; one with neither, at its start.
- **Studio's start** (`Terminals.resumeLeads`, which `src/server.ts` calls once it listens, so the hook has its address):
  for each active Mission whose newest lead record says `studio-stopped` (Studio's stop, or a record a SIGKILL left open
  and the next start closed), and whose recorded conversation is that record's, Studio starts the lead again:
  `claude --permission-mode auto --settings <a new hook file> --model <its model> --resume <session>`, in the folder
  it ran in (or, when the Mission no longer knows that folder, in its first folder: Claude Code resumes from another
  folder and says the folder changed), with no message (nothing is sent: it waits for the captain), a new hook token and `CREW_STUDIO_MISSION`. It
  is a lead terminal like any other (role `lead`, under its Mission, on its page and the Terminals page), never headless.
  Its view says `resumed: true` until the captain sends it a line (Enter), and the Mission page's amber
  line says 「主 agent 已接回，等你說繼續」 (first, with Reply; the lead counts as waiting on the captain). The command line shown says `--resume <the conversation of M-01>`.
  In a folder Claude Code does not trust yet, `--resume` stops at its trust prompt ("Quick safety check: Is this a project
  you created or one you trust?", "Yes, I trust this folder"): read in the lead's first output, it sets `resumeTrust: true`
  on the view and the amber line says 「主 agent 在等你確認信任這個資料夾」 instead; the captain's answer (a line) ends that
  wait and leaves the lead `resumed`.
- **Not resumed:** a lead the captain stopped (its record says `stoppedBy: "captain"`, even when Studio's stop came while
  it was ending), one that exited by itself, one whose resume already failed, and the lead of a paused, done or deleted
  Mission. A Mission that knows no folder at all has its conversation dropped (the activity log says so) and the next
  開工 starts a new one. A start over the running-terminal cap (`CREW_TERMINAL_MAX`) is logged and keeps its
  conversation for 開工. A 開工 while Studio's start resumes the same lead is answered by the one lead.
- **開工 resumes.** `POST /api/terminals/lead` on a Mission with a recorded conversation and no live lead starts a new
  lead terminal with `--resume` in the conversation's folder (`resumed: true` in the answer; the toast says
  「接回主 agent 上次的對話」), with the model the page asks for. `{fresh: true}` (⋯ 開新對話（主 agent）, offered while no lead
  runs and its conversation can be resumed) starts a new conversation: a new session id and a new brief, recorded on
  the Mission, whose `firstStartedAt` stays. A live lead is answered as ever (`existing: true`), fresh or not.
- **A resume Claude Code refuses**: Claude Code prints its own line `No conversation found with session ID: <that id>`
  and exits 1, about a second after its start. Only that exact line, alone on its row, in the lead's first output (the
  first 5 s after its start, or after the trust prompt's answer, never the old conversation it redraws later), with an
  exit code other than 0, counts. Both this line and the trust prompt are read from the rows the output leaves
  (`rowBreaks`, then `screenLines`, with every space taken out: 2.1.351 prints the refusal after `ESC 7` / `ESC 8` and in
  colour, and draws the trust prompt's spaces as cursor moves along the row), never from the raw text.
  `tests/fixtures/claude-2.1.351-resume-refused.bin` and `claude-2.1.351-trust-prompt.bin` are those two screens as the
  real CLI wrote them in a PTY at 120x32, which the tests' stand-in replays. Then the terminal ends visibly, a line `[Crew Studio] Claude Code could not resume the lead's earlier
  conversation (exit N): the next 開工 starts a new one.` in its output, the same sentence as `resumeError` on its view and
  in its record, and the Mission page's amber line says 「主 agent 接不回上次的對話：開工會開新對話」 with 開工. The Mission's `session` becomes null, so the
  next 開工 starts fresh with the brief. Any other quick end (a forced update, a wrapper that exits 127, another error, the
  captain's Ctrl-C) shows what it printed and keeps the conversation: the next 開工 resumes it again.
- **PR tracking carries on** (docs/units/missions.md "PRs Studio links by itself"): the hook and the backstop accept PRs,
  and the branch activity they are on, inside the union of the intervals in `lead.alive`, so a PR an earlier incarnation
  opened is still picked up, and one the captain opened by hand while no lead ran (a Mission paused for weeks, a shared
  clone) is not; the backstop still runs while a lead runs or ended within the hour (its newest
  incarnation). PR watch's auto-follows and `prs[].source` are files and survive the restart.

## Workflow rounds: read-only sandbox panes

A pull request handed to a Crew Studio workflow (交給 workflow in its row of the Mission page's PR popover: the Start a task panel with that
PR; `POST /api/wruns` with `mission` and `missionPr`, docs/units/missions.md) runs as that workflow always does, in its
round sandbox; nothing about the sandbox changes. Studio only shows it:

- `GET /api/terminals` lists `sandboxes`: each of a Mission's Tasks that ran an agent round (`src/terminal-missions.ts`
  `runInfoOf`, from the engine; active and paused Missions only, each Mission's six latest Tasks with an agent round, at
  most 24 in all): `{id: "S-<run>", run, mission, pr, title, status, live, node, nodeLabel, round, rounds,
  worktree, branch, chain}` (`chain`: its last eight agent rounds, which the PR popover draws as Spec ✓ → Build ✓ → Review ✗ →
  Build 2 in the PR's row, with 看沙盒窗格 (Show the sandbox pane)); a phone gets no worktree path. A sandbox is no terminal: nothing runs in a PTY for it.
- Its pane is the real xterm, **read only**: created without input, its input element removed, and a press on it takes the
  keys from any terminal that had them, so nothing typed while looking at a round reaches another agent. It is fed the
  round's transcript as the Task's round page reads it (`GET /api/node-runs/<run>/<node>/<round>/transcript?after=N`,
  polled every 1.5 s while the server says the round runs), every control character removed; a newer round of the Task
  goes on in the same pane under a rule. Its label: `R-<n> · <node> · 沙盒 · 唯讀`.
- **在 Terminal 接手 (Take over in Terminal)** sends `POST /api/terminals {mission, round, preset: "shell"}`: the server finds
  that Task's worktree (`ctx.worktree`; the Task must be the Mission's, else 409 `noWorktree`) and opens a login shell there,
  under the Mission, not sandboxed (as every terminal). The workflow goes on; what the captain changes there the next round sees.
  A tab or split opened from that terminal runs in the same worktree, and its Restart too: the launch keeps the Task
  (`round`), never the worktree as a folder of the Mission.
- On the Terminals page a Mission's group lists its lead (主 agent) first, then its sandbox panes, then its other
  terminals ("Other terminals"); a sandbox row opens its pane in a tab, with 接手 in its header and no Stop or Remove.

## The Mission's dock

The Mission page's dock takes the window's height below the page's two header lines (and its one waiting line, when
something waits): the Mission's live terminals, as Orca shows a workspace's agents: the lead (the running one, else the
latest), then its sandbox panes (the live ones first, at most four), then its other running terminals. Each pane is the
Terminals page's own (the same xterm, input, resize, one shared stream; `TM.dockEl` in `public/terminals.js`). There is
no title row and no status bar: one tab row holds the tabs (they keep their width; each but a sandbox round's with an ×,
Close), **+** (開終端機: a login shell on this Mission in the lead's folder, opened on the dock with the keys; with no lead,
in the shown terminal's folder) and, on its right, the Mission's PR chips (docs/units/missions.md "UI"). **Single** (one pane; the tabs choose;
the default) or **Grid** (every pane at once, the lead across the top), chosen in the page's ⋯ menu and kept in this
browser (`crew.dock.layout`). In Single a pane's header is one thin line of what its tab does not say (state, folder,
branch, open it on the Terminals page); in Grid it starts with the pane's mark and name, and has × (Close, as the tab's).
A right-click on a tab or a pane opens the menu of "Closing a terminal" below (with Open on the Terminals page, without the
splits, and with only two chords); Rename… names the tab in this browser (`crew.dock.names`). The dock has two of the
Terminals page's keys: New tab (⌘T; ⌥T in a browser tab) opens a shell there, as its +, from anywhere on the Mission page;
Close (⌘W; ⌥W) closes the terminal the dock shows, as its ×, while the focus is in the dock.
Closing the last terminal leaves the dock's empty state (with 開工 when the Mission has no lead). A sandbox pane keeps
沙盒 · 唯讀 and 在 Terminal 接手 in either, and has no × and no Close. A phone sees the panes and no 開工,
交給 workflow or 接手.

A redraw of the page never moves, rebuilds or refits a live terminal (`TM.dockPatch`): its tab row, pane headers, focus
mark and PR popover are drawn anew, each control that had the focus getting it back (`TM.swap`). In Single the pane shown
is held by id, so a terminal that starts, ends or moves in the order (a sandbox going live) is only a tab; the pane
changes only when another tab is chosen or its terminal leaves. In Grid a pane is added or taken off in place, and the
others are put in the tab order around the pane that has the keys, which never moves, so the reading order (the DOM's,
which Tab and a screen reader follow) is the screen's. The dock is drawn whole only when it changes kind (empty, Single,
Grid); while one of its terminals has the keys a live update waits for that, its tabs, PR chips, pane headers and popover
drawn as usual meanwhile, and tries again each time the focus leaves a terminal of the dock. The waiting line coming or
going changes the dock's height, and the panes refit to it, as on any resize.
A terminal page's keys stay the Terminals page's; on the Mission page keys go to the focused terminal.

## Tabs, panes and keys

The page holds tabs; a tab is a binary tree of splits (row or column, with a ratio) whose leaves are panes; a pane is one
terminal, its own PTY on the service above. A new tab or a split starts a login shell (the Shell preset) where the focused
terminal runs, under its Mission (`{from}`), as a terminal app opens one in its folder; with no terminal focused, in the
launcher's Mission and folder; Launch… starts anything else in a new tab. The arrangement is
this viewer's own, in `localStorage` (`crew.term.layout`): a reload keeps it, another browser has its own, and losing it
loses no terminal. **Closing a pane or a tab (the ⋯ menu's Close pane, Close tab) never stops its terminal**: it leaves the
screen and stays in the list, in Go to and on the Firstmate panel. **Close** (the pane header's ×, ⌘W, the right-click
menu; "Closing a terminal" below) stops it and takes it off the list. The last pane of a tab closes the tab, as in iTerm2. A terminal that is removed
(or gone after a restart) leaves its pane. Dividers drag; a click in a pane focuses it without rebuilding the page; the
address names the focused terminal (replaced in place, so moving between panes adds no history).

The keys are the platform's own terminal's (`public/term-keys.js`, the prototype's table, kept whole):

| | Mac (iTerm2) | Windows and Linux (Windows Terminal) |
|---|---|---|
| New tab | ⌘T, in a browser tab ⌥T | Ctrl+Shift+T, in a browser tab Ctrl+Alt+T |
| Tab 1–9, next, previous | ⌘1–9, ⇧⌘] / ⇧⌘[ (⌥⇧] / ⌥⇧[) | Ctrl+Alt+1–9, Ctrl+Tab / Ctrl+Shift+Tab (Ctrl+Alt+PgDn / PgUp) |
| Rename tab | double-click it | double-click it |
| Split right, down | ⌘D, ⇧⌘D | Alt+Shift+=, Alt+Shift+- |
| Move, next pane, swap | ⌥⌘arrows (⌃⌥arrows), ⌘] / ⌘[, ⌥⇧⌘arrows | Alt+arrows, Ctrl+Alt+] / [, Ctrl+Alt+Shift+arrows |
| Resize, zoom | ⌃⌘arrows, ⇧⌘↩ | Alt+Shift+arrows, Ctrl+Shift+Enter |
| Close (stop it, off the list) | ⌘W, in a browser tab ⌥W | Ctrl+Shift+W, in a browser tab Ctrl+Alt+W |
| Close pane (last: the tab) | the ⋯ menu | the ⋯ menu |

⌘W never closes Studio's window: every page prevents the browser's ⌘W and ⇧⌘W (Ctrl+W, Ctrl+Shift+W off a Mac;
`public/app.js`), so in a Studio window, where the key reaches the page, it closes a terminal where one has the focus (on a
sandbox round or a phone, only its pane) and does nothing elsewhere.
| Clear, go to, sidebar, keys | ⌘K, ⇧⌘O, ⌘B, ⌘/ | Ctrl+Shift+K, Ctrl+Shift+P, Ctrl+Shift+B, Ctrl+Shift+/ |
| Close tab (its terminals run on) | ⌥⇧⌘W | Ctrl+Alt+Shift+W |
| The ⋯ menu | ⌘. | Ctrl+Shift+. |
| Launch…, Stop, Restart, Remove | ⌥⌘N, ⌥⌘X, ⌥⌘R, ⌥⌘⌫ | Ctrl+Alt+Shift+N, X, R, Backspace |
| Send for review, Retry, Studio window | ⌥⌘S, ⌥⌘G, ⌥⌘O | Ctrl+Alt+Shift+S, G, O |

Every Mac chord holds ⌘ (a plain key, ⌃ or ⌥ alone is the shell's or a full-screen program's); the terminal's own actions,
once buttons, are ⌥⌘ chords no browser keeps and no TUI gets (⌥⌘W, ⌥⌘M and ⌥⌘U are macOS's or Chrome's, so they are not
used). On Windows and Linux they are Ctrl+Alt+Shift chords: Windows reports AltGr as Ctrl+Alt, so on a layout where
AltGr+Shift on one of those keys types a character, that key is read as text for the shell and the chord does nothing (the
⋯ menu still does it); a program that binds Ctrl+Alt+Shift+letter itself loses those few letters to the page.

Chords are matched on `KeyboardEvent.code` (the physical key: an input method or a keyboard layout does not move them),
in the capture phase ahead of xterm, with `preventDefault`, so a chord that is Studio's never also reaches the shell.
Everything else (plain keys, Ctrl+C, the browser's copy and paste, F1 to F12, which full-screen programs such as htop and mc
use) goes to the terminal as before. So does a chord with nothing to do (no such tab, one pane, no split that way), and
AltGr: Windows reports it as Ctrl+Alt, so a Ctrl+Alt keydown that says AltGraph or types a character other than its key's
own ({ [ ] ~ | \ # on German and French layouts) is text. The second chord of an action counts only in a browser tab; in a
Studio window ⌥T, ⌥W and ⌥⇧] are Option-as-Meta and the shell's. The ⋯ menu and the key table (⌘/, Ctrl+Shift+/ or the
menu's ?; both platforms one click apart) show the chord that works where the page is; the table strikes out the other. The table
also lists copy mode and a new workspace (⇧⌘C, ⌘N on a Mac): this page has no workspaces and xterm selects and copies by
itself, so those chords are not taken and reach the terminal.

## Closing a terminal

Close is closing a tab in iTerm2 or VS Code: the terminal stops and leaves the list (`POST /api/terminals/<id>/close`, the
same writer check as Stop: SIGHUP to its process group, SIGKILL two seconds later, and off the list once it has ended,
whatever its kind; an ended one leaves at once). Its record and transcript stay. It is the pane header's × and ⌘W on the
Terminals page, a tab's × (and Grid's pane ×) on a Mission's dock, and the last item of the right-click menu on either.
An idle shell, an agent at its prompt or an ended terminal closes at once and the page names it. One at work (running,
state working) asks twice, never with a browser dialog: the first Close arms it and says so where it was asked (the menu
item turns into "Still running: Close again to stop it", or a note by the ×), and a second Close of that terminal within 4
seconds stops it; a press anywhere else, or Close on another terminal, puts it down. The Mission's lead closes the same
way; its conversation stays with the Mission, so 開工 resumes it. A sandbox round has no Close (the workflow owns it), nor
does a phone. A refused Close (it is gone, or the server says no) says why, and the tab stays. Closing the terminal that
has the keys gives them to the tab (or the dock's terminal) left in its place.

The right-click menu is one model for both pages (`ctxItems` in `public/terminals.js`; Shift+right-click is the browser's
own). On a tab: its name, folder and state at the head, then Rename…, Copy folder path, Open on the Terminals page (the
dock), Restart (not a sandbox round, not one from before a restart), Close, and Close the ended ones (every ended terminal;
the dock: the Mission's), when some have ended. On a terminal: Copy (xterm's selection; off with none), Paste (the
clipboard, typed in), Select all, Clear the screen, New tab in this folder, Split right and Split down (the Terminals
page), Close. It opens at the pointer on its first item that works (never Close); ↑ ↓ ↩ and Esc work as in the ⋯ menu, and
Esc gives the keys back to the terminal. Chords show only where a key does it (the Terminals page's table).

## Typing

An input method (Zhuyin, Pinyin, Japanese, Korean) composes in xterm.js's own hidden textarea; nothing is sent while it
composes, and what it commits is sent once. xterm.js 5.5.0 sent some of it twice: an input method that commits the front
of what it composes while the rest goes on composing (compositionend, then compositionstart, in one keystroke: Zhuyin and
Pinyin do when the buffer fills or a word is confirmed) came out as 中文文, and Caps Lock pressed while composing (a Mac
switches to and from ABC with it; the key reaches the page before the input method commits) sent the composition on the
key and again on the commit (中文中文). 6.0.0 fixes both in its own composition helper, so Studio runs 6.0.0 and patches
nothing. `tests/terminal-input-ui.mjs` drives Chromium's input-method layer over CDP (`Input.imeSetComposition`,
`Input.insertText`, `Input.dispatchKeyEvent` for Caps Lock and the keyCode 229 keys of Enter, Space and punctuation
commits) and reads the bytes the page posts; it is not the operating system's Zhuyin keyboard, which no test here presses.

## What it draws

The font stack is the Mac's own monospace, then the Nerd Fonts a shell prompt is drawn for (MesloLGS NF, which
powerlevel10k installs, Symbols Nerd Font Mono, and other common ones), then a CJK font (PingFang TC and SC, Hiragino
Sans, Noto Sans CJK elsewhere): the browser falls back glyph by glyph, so text keeps the first font, the Powerline
separators and icons in the private use area (U+E0A0-E0D4, U+F000-F8FF) come from the installed Nerd Font instead of
empty boxes, and Chinese and Japanese come from a CJK font (left to the browser's own pick they came out small and thin
in their two cells, with wide gaps between characters). A machine with no Nerd Font (a phone watching) still draws boxes
there; Studio ships no font. Widths are Unicode 11's (`@xterm/addon-unicode11`, a proposed API, hence
`allowProposedApi`): an emoji takes two cells, as programs that measure it count, instead of one with the next character
drawn over it. The shell gets a UTF-8 `LC_CTYPE` when Studio's environment names no locale (`terminalEnv` in
`src/terminals.ts`; only the encoding, so messages and dates are untouched); without one zsh echoed 中文 typed at its prompt as `<00ad><0096><0087>`. Box
drawing comes from the font in the DOM renderer (no custom glyphs there, so lines can show small gaps between rows); the
GPU renderer draws box and block characters itself.

### The renderer

A terminal on screen is drawn by xterm's WebGL addon (`@xterm/addon-webgl` 0.19.0, the release of xterm 6.0.0, vendored
and loaded like the other addons). The DOM renderer lays every row out as spans: two agents' TUIs repainting a 120-column
screen 40 times a second kept the page's main thread about 500 ms busy in every second, and typing waited behind it; on
the GPU the same screens cost about 90 ms. Measured with a sandboxed Studio, Playwright's Chromium on this Mac's GPU and
two full-screen TUIs (colours, CJK, a spinner, streaming text) on the Terminals page and in a Mission's dock.

- A page gets a limited number of WebGL contexts (Chrome loses the oldest past 16) and the Terminals page may hold many
  terminals in its tabs: only a terminal whose host is on the page with a size holds one, at most eight at once. A pane
  that leaves the screen (another tab, a closed pane, the Mission page left) gives its context back, and a terminal on
  screen that waited takes it; the others are drawn by the DOM renderer meanwhile. A context given back is let go of at
  once (`WEBGL_lose_context`): the addon's own dispose left it to the garbage collector, the browser counted it live until
  then, and a pane coming and going quickly beside an idle one passed 16 and evicted the idle one's. A closed pane stops
  watching its size and lets go of its terminal, so nothing is loaded on a disposed terminal.
- A context the browser loses (the GPU process restarted, too many contexts) sends that terminal back to the DOM
  renderer for good; one the addon cannot make (no WebGL2) does the same.
- WebGL drawn in software (no GPU, or a blocklisted one: SwiftShader, llvmpipe; `failIfMajorPerformanceCaveat` or the
  renderer's name) cost more than the DOM (780 ms a second, with long tasks), so there the DOM renderer stays. Headless
  Chromium in the tests is such a browser: the suites that read `.xterm-rows` read the DOM renderer.
- A renderer measures its cells itself (the canvas's font metrics are not the DOM's), so the terminal is fitted again a
  frame after the GPU renderer comes or goes.

`tests/terminal-gpu-ui.mjs` checks the eight-context bound, the slot a closed pane, another tab or the Mission page
left gives back, a Task's sandbox pane, the fall back after a lost context and the DOM renderer under software WebGL
(with a stub addon: a headless browser has no GPU); then the real addon on SwiftShader (its probe answering as a GPU),
with every context the page makes held as an unrun garbage collector would: only the ones in use stay live, and an idle
terminal keeps its context while the pane beside it comes and goes 40 times.

What was measured and left out: writes batched per animation frame (xterm already parses on a timer and draws on the
next frame; batching saved 4 ms a second and added a frame, 16 ms, to every echo), input without the 8 ms wait or over
a WebSocket (a key's POST takes under 1 ms on this Mac and the echo is drawn on the same frame either way). The Mission
page's redraws were measured at about 5 ms a second when they moved the dock's terminal elements; they now leave them in
place (above, "The Mission's dock").

xterm.js 6.0.0 scrolls through its own scrolling element, and puts class `focus` on its element when focused. Studio's
stylesheet had a page-wide `.focus` grid (the crew page's layout, now `.crew-focus`) that laid that element into a 1.6fr
column and left the rest of a focused pane black (xterm's viewport, black in its own stylesheet, is transparent here now).
The pane's padding is on xterm's element, which the fit addon subtracts, so the last column stays clear of the
scrollbar. The wheel scrolls back a row per row height of pixels, as 5.5.0 did (`wheelRows`): 6.0.0's scrollbar steps by
`wheelDelta`, a fixed amount per event, so a trackpad flick moved a line or two. On the alternate screen, or when a
program asks for mouse reports, the wheel is left to xterm.

Tab is the shell's: xterm sends it as `\t` and keeps the focus (the login shell, `$SHELL -l` on a PTY with
`TERM=xterm-256color`, is interactive, so bash and zsh complete). A press on the pane around the terminal (the frame's
padding) used to take the focus to the page, and the next Tab moved it to the next button instead of completing; a click
there now gives the keys back to the pane's terminal: the first button only, and not a click that ends a drag selecting
text (the press itself is left alone; buttons and links keep theirs). The same test checks
`\t` reaches the PTY, the focus stays, and bash and zsh complete `ech` to `echo`.

## Colours

The terminal is drawn on Studio's `--term-surface` with `--text`: warm paper (#fbfaf6) in the light theme, warm black
(#110f0d) in the dark one (docs/design/palette.md). They are read when a pane is made and again whenever the theme changes
(the sidebar's switch, or the system's while Studio follows it): every open terminal takes the new side's colours at once,
its scrollback kept (`retheme`). The 16 ANSI colours are warm, muted hues; the selection is a warm grey (a selection is no
state, so it has no hue). xterm.js's own palette (Tango) was made for a black background: on the dark surface bright black (hints,
autosuggestions) was 2.2:1, blue 2.8:1 and dim bright black 1.5:1; on the light one yellow, cyan and the whites were under
2:1. `public/term-theme.js` gives each side its own 16 ANSI colours, every one at WCAG AA (4.5:1) on that surface (black is
a readable grey on the dark side, white a dark grey on the light one, as their roles are swapped there); dim text (SGR 2)
is drawn in a dim form of its colour that moves toward the background only as far as AA allows (xterm's own is half
opacity, which halves the contrast), on the terminal's background and on each ANSI background (SGR 41–47, 100–107)
against that background. The GPU renderer draws dim at half opacity with no hook for the page's CSS, so the colour goes
into the buffer instead: as a program sets SGR 2, terminals.js runs xterm's own SGR, then gives the cell that dim form as
its colour and takes the dim flag off (`dimDrawn` in `public/term-theme.js`; 256-colour and truecolor dim cells keep AA
where their colour has it); SGR 22 or 0 gives back the program's colour. Which colours are such dim forms is kept per
terminal (the colour, the cell's background and bold, to the program's colour), so the attributes themselves say it: a
cursor save and restore (DECSC/DECRC) that brings back the dim pen still gives the program's colour back at the next SGR,
and a theme switch redraws every dim cell already in the terminal (scrollback, both screens, the saved cursors) in the new
theme's dim forms. A program's own truecolor that is exactly a dim form on the same background reads as dim. It goes
through xterm's input handler, a private API of the pinned 6.0.0: anything of it missing, or any throw, turns the hook off
for that terminal and xterm's own SGR runs (dim at half opacity on the GPU); an inverse dim cell is xterm's. Both renderers
draw what is in the buffer, so they agree; the dim CSS below still draws the cells it covers in the DOM renderer; a colour that does not read on a background stays itself there, and xterm moves it. These
rules carry no `!important`: a colour xterm sets on a cell itself (its minimum contrast, inline) always wins. Any other colour a program asks for (256-colour, truecolor, as Claude Code's greys
are) xterm keeps at 4.5:1 itself (`minimumContrastRatio`). The selection (focused and not) and the cursor are 3:1 or more against the surface (WCAG's
non-text contrast), selected text 4.5:1 on both selections; an accent that does not show on the surface gives the cursor
the foreground's colour. `tests/terminal-theme.ts` computes every ratio from the theme
object against the surfaces in `public/styles.css`; `tests/terminal-input-ui.mjs` reads the colours drawn in both themes.

## A Studio window

A browser tab keeps ⌘T, ⌘W and ⌘N (Ctrl+Shift+T, W, N; Ctrl+Tab) for itself: the page never sees them. A Chromium app
window (`--app`) keeps none, so there they reach the page (checked by hand with real keystrokes, Chrome on macOS; tests
cannot press keys the OS gives the browser). So:

- `crew-studio launch` and `open` (and the live release's open) ask for a Studio window first: on macOS
  `open -na "Google Chrome" --args --app=<the private redirect file>`, then Microsoft Edge, Brave and Chromium; on Windows
  the installed chrome.exe, msedge.exe or brave.exe; on Linux the Chromium browsers on PATH. The command line carries only
  the redirect file's `file:` URL (0600, as before); the file's link is the session link with `&w=app`, and Studio's
  `/session` then lands on `/?window=studio`. The page keeps that for the window (`sessionStorage`) and drops it from the
  address. No Chromium: the default browser as before, with the plain link. `--tab` or `CREW_APP_WINDOW=0` keeps the tab;
  `--browser <app>` is used as asked. Windows and Linux reuse the same launch, whose private runtime folder check is
  POSIX's: not exercised on those systems. The launch never blocks (the page's button runs it inside the server): an opener
  (open, xdg-open, start) is waited for without blocking, at most 5 s; a browser started directly is the window itself, so
  it is started detached, never waited for and never stopped.
- In a browser tab the terminal page's ⋯ menu shows the chords that work there (⌥T for ⌘T, which the tab keeps) and offers
  **Open in a Studio window** (⌥⌘O): `POST /api/terminals/app-window` runs the same launch as an app window. The desktop page's own
  request only (its cookie, same origin, the guard of every terminal POST; a phone and a script are refused). It answers
  what opened, or 502 `noWindow` and the page stays; a second ask within 5 s is 429 `tooSoon`. A launch that opened nothing
  removes its private redirect file at once (others go after 10 minutes, as before).
- `public/manifest.webmanifest` (display standalone, start `/?window=studio`, icons) makes Studio installable; an installed
  Studio, fullscreen, or `display-mode: standalone` count as a Studio window too.

## Not sandboxed, by decision

A terminal runs as the captain's user, with that user's full permissions, in its folder: the same as opening
Terminal there. Studio's agent and check sandbox (architecture §10) does not apply, and the page says so before anything
starts ("Not sandboxed: runs with your user's full permissions in <path>"). What Studio still guarantees:

- Only the Mac's own page starts, types into, resizes, restarts or stops a terminal: every such POST needs Studio's
  session **cookie** (the HttpOnly SameSite=Strict one the page holds) on the loopback listener, an `Origin` equal to
  Studio's and `Sec-Fetch-Site: same-origin` (both required, not only checked when sent), plus the server's one write guard
  (JSON). A script's `x-crew-session` is refused (`pageOnly`). A paired phone is refused (`desktopOnly`) even when it may
  drive Firstmate. `pageOnly` is **not a security boundary against local processes**: any process of this user, a terminal
  started here included (it is unsandboxed), can read `data/session-token` and forge the cookie and headers. It keeps other
  sites and Studio's own scripts from typing into a terminal by accident; the boundary against other machines is loopback
  plus the phone's read-only rule.
- The child's environment is the user's own minus Studio's internals: every `CREW_*` and `FM_*` variable is dropped, and so
  is any variable whose value is Studio's session token or ledger key. `TERM=xterm-256color`, `COLORTERM=truecolor`.
- No new listener: the routes live on Studio's 127.0.0.1 port (and the LAN listener, which only a paired phone's token
  passes). The service itself never binds a socket.

## Wire

- `GET /api/terminals`: the list (each terminal with its `mission`, an id or null, its `role`, `"lead"` or null, and its `cwd`), the Missions' workflow Tasks (`sandboxes`, above), the Missions (`missions`:
  id, title, emoji, status; on the Mac also each one's `folders`), and, for the page, the presets found on PATH, the
  registered, enabled projects and `pathPicker` (Finder can pick a folder).
- `POST /api/terminals` `{mission, cwd, preset | command, args?, cols, rows}`: `cwd` must be a folder that Mission knows
  (compared by real path), else 403 `folderNotInMission`; a done Mission is 409 `missionDone`, a missing one 404. Or
  `{from: <terminal id>}`: where that terminal runs, under its Mission (a new tab, a split). The older `{project}` still
  starts a terminal of no Mission in the project's folder (a script, an older page); the page no longer sends it. A preset
  runs its binary with `args` and nothing more; a custom command runs as `$SHELL -lc <command>`. A `remoteControl` field an
  older page still sends is ignored.
- `POST /api/terminals` `{mission, round, preset}`: "Take over in Terminal": in that Task's worktree (above).
- `POST /api/terminals/lead` `{mission, model?, fresh?, cols?, rows?}`: the Mission's lead agent (above): its recorded
  conversation resumed, or with `fresh: true` a new one; answers `{terminal, existing, model, label, resumed}`. A terminal's
  view carries `resumed` (back on its conversation, nothing sent yet), `resumeTrust` (stopped at Claude Code's trust prompt),
  `resumeError` (why a resume failed, else null) and `conversation` (a lead that carries a session id).
- `POST /api/terminals/<id>/hook`: a lead's PostToolUse hook (above). The one terminal route outside the session guard
  (`src/csrf.ts` `EXEMPT`): only that terminal's `x-crew-hook` token opens it, from this Mac, with no `Origin`; 204.
- `PATCH /api/terminals/<id>` `{mission}`: files the terminal under an active or paused Mission that knows its folder (else
  403 `folderNotInMission`), or (`null`) takes it out; a lead stays with its Mission (409 `lead`).
- `POST /api/terminals/pick-folder` `{mission}`: Finder on the Mac (`pickMany`, the one dialog slot every picker shares); the
  folders picked join the Mission's materials (files picked with them are left out) and are answered with the Mission's
  folders; `{cancelled: true}` changes nothing; 501 `unsupported` off macOS.
- `GET /api/terminals/<id>/stream`: server-sent events. `meta` (the summary), `replay` (the scrollback ring), then `out`
  (live output), `meta` on each state change, `exit`. The page gets raw bytes (base64) and xterm.js decodes UTF-8 across
  chunks; a phone gets text with Claude Code session links removed.
- `GET /api/terminals/mux?ids=<id>,<id>…`: the same events for several terminals on one stream, each event's data naming
  its terminal (`{"id": …}`); `gone` for one that is not there or may not be viewed. Ids are well-formed ones only, once
  each, at most 64. A replay and each `out` carry `end`, where the terminal's output stands (every byte it wrote, kept or
  dropped). The page uses only this: one stream for every terminal in its tabs, drawn or not. It keeps each terminal's
  output (its log, at most 2 MiB) and position, so a pane drawn later (another tab, after a reload, a pane unzoomed) is
  filled from it, and when the stream opens again (a pane added or closed) a terminal it already shows gets only what
  follows: no pane is reset, its scrollback and selection stay. A pane refused for too many views says so, with Retry,
  and the stream is asked for again by itself (3 s, then longer). A browser keeps at most six connections to Studio, and a
  stream per pane left none for typing once five panes were open. A stream that stops reading (8 MiB behind) is cut
  whole, with its views of every terminal.
- `POST …/input {data}`, `…/resize {cols, rows}`, `…/kill`, `…/restart`, `…/dismiss`.
- The page's own stream (`/api/stream`) carries `terminals` (the phone-safe list) so the sidebar and the panel stay live.

SSE plus POST rather than a WebSocket: every request then passes the server's existing `handle()` path (who is asking,
the session, the write guard, phone revocation) with no second authentication path to keep in step. Keystrokes are batched
for 8 ms per POST; on loopback that is below what a person notices.

## PTY

Bun's own PTY (`Bun.spawn` with `terminal`, Bun ≥ 1.3.5, POSIX): no native module and no new server dependency. It carries
full-screen TUIs, resize (SIGWINCH), UTF-8 and colour (`tests/terminals.ts` checks size, resize, `é` and SGR colour
round-trip). The child gets its own session and process group; stop sends SIGHUP to the group (what closing a terminal
window does) and SIGKILL two seconds later.

## Bounds, lifetime, record

- Scrollback: a byte ring per terminal (`CREW_TERMINAL_SCROLLBACK`, default 2 MiB); a replay says how much was dropped.
- At most `CREW_TERMINAL_MAX` running (default 8), and at most 4 open views (streams) of one terminal. Ended terminals stay
  listed (with their replay) until removed; at most 20. A shell (the Shell preset) that ends well (exit 0 with no signal, or
  the captain's Stop) with nothing to send for review (no git checkout, or a clean tree, untracked files included, and
  no commits beyond a base that resolves; when git cannot tell, as in a repository with no commit yet or with a base that
  does not exist, it stays) is the exception: it leaves the list and closes its tab on its own, as a Terminal window
  does, and its record is marked dismissed, so a restart does not list it again either; its record and transcript stay. A shell that
  fails (an exit code, a signal, a broken rc file that exits as it starts) stays, with its exit code and last output, until
  the captain removes it, and so does one that left work behind (a commit beyond the base: Send for review, as for an
  agent; uncommitted changes: the row says to commit them). Agents and commands stay, for their output and Send for review.
- Closing the page (the app window, a browser tab, a reload) never stops a terminal: it runs on inside Studio. A page
  opened again gets its tabs back (this browser's saved layout; with none saved, another profile or cleared site data, a
  tab for every running terminal), the scrollback replayed from the ring, and its keys reach the same process
  (`tests/terminal-reattach-ui.mjs`: a marker replayed, the same `$$`). Reattaching is the same stream and input as
  opening, under the same guards (the desktop page's cookie to type; a phone watches only). A Studio restart cannot keep a
  PTY: the next page drops the tabs of the terminals that were running when it last loaded the list and run no more,
  opens none in their place, and says once how many "Terminal sessions ended when Studio restarted" (工作階段在 Studio
  重啟時結束), from the run's `boot` in `GET /api/terminals` against the one it saw last with the terminals then
  running, counting only those whose records say Studio's stop ended them (`restartEnded` in the same answer); a
  terminal that had already ended on its own (an agent kept for Send for review, even one that finished while no window
  was open) keeps its tab, and a reload in the same run says nothing. What a window saw is its own (sessionStorage, which a reload of that window keeps), so every open
  window cleans its own tabs when Studio comes back; a new window starts from the last any window saw (localStorage). A
  terminal seen running on the live stream (started in another window) counts as seen too. A window reopened at the
  address of a terminal the restart ended (`#/terminals/<id>`) has that address replaced, so the tab does not come back;
  opening the terminal from the list afterwards shows its old output as ever.
- Studio stopping kills every terminal's process group (SIGHUP then SIGKILL; `tests/terminals.ts` checks a grandchild goes
  too). Nothing is re-attached on restart: no process, no input, no Restart in place (a Mission's lead comes back to its
  conversation as a new terminal: above, "Coming back after Studio restarts"). A terminal still running when Studio
  stops gets its end and where its checkout stood (its git end) in its record, marked `studio-stopped`; a record left open
  (Studio killed with SIGKILL) is closed as `studio-stopped` on the next start, with no git end. After the restart the
  ended terminals (the 20 newest that were not removed: a shell that removed itself on a clean end is not either, while a
  failed shell or one kept for review is) are listed again from their records, marked `restored` (and
  `stopped: "studio-stopped"` for one Studio stopped), with their git end, their review state and their transcript as the
  replay; Send for review works on them under the same guards (below). Remove is kept in the record (`dismissed`), so a
  removed terminal does not come back. What can survive: a process that left the group on purpose (`setsid`, `nohup … &` with its own process group,
  a daemon, a `disown`ed job that changed its group), and everything when Studio itself is killed with SIGKILL (no handler
  runs). Those are the captain's processes, as they would be after closing a Terminal window.
- Each terminal's record is `data/terminals/<id>.json` (who started it, its Mission and folder, project, command, start, end, exit code or
  signal, `sandboxed: false`, `evidence: false`) and its transcript `data/terminals/<id>.log` (plain text, 0600, in a 0700
  folder Studio makes private again at every start, capped at `CREW_TERMINAL_TRANSCRIPT`, default 5 MiB, with a note where
  it stopped). Retention: the 100 newest records, so up to about 500 MiB of plain-text transcripts; whatever the captain
  typed or an agent printed is in them, Remote Control links removed. `CREW_TERMINAL_TRANSCRIPTS=0` turns transcripts off
  (the record and the activity log stay). Studio's activity log (`data/events.jsonl`) gets
  `terminal.start` and `terminal.exit`. The 100 newest records are kept. **A log only**: a transcript is never evidence for
  a gate, a review or a merge.

## State

`detectState` reads the text the program wrote (no screen emulation), per known agent:

- working: output in the last `CREW_TERMINAL_IDLE_MS` (default 2.5 s), or the last chunk ended on the agent's busy line
  ("esc to interrupt", "Working (8s • …") and the pause is still short;
- waiting for you (agents): output stopped and the screen shows a question (`Do you want to…`, `(y/n)`, `[y/N]`, `(Y)es/(N)o`, a
  numbered `❯ 1. Yes` menu, `Proceed?`): `question`, with the question shown; or the agent's own prompt (Claude's input box
  and `? for shortcuts`, Codex's composer, aider's `>`, a shell prompt): `prompt`; or an agent that went quiet: `quiet`. A shell
  or a custom command that went quiet (a dev server, a build) stays `working` (`quiet`): no toast, no notification;
- done: exit code 0; exited: anything else (non-zero, a signal).

"Waiting for you" shows on the terminal's badge, the list, the Firstmate panel's Terminals tab and as a count on the
sidebar's Firstmate item; a change into it raises a toast, and a system notification when the page is in the background
and the captain allowed notifications. A phone sees the same states.

## Claude Code Remote Control

Studio never turns Remote Control on, by the captain's decision: the Claude Code preset starts `claude` with no
`--remote-control` flag and nothing is typed at its prompt. There is no toggle, no link in the ⋯ menu and no QR code. A
terminal record or an older page that still carries the old setting keeps working; the setting is ignored.

The captain may turn Remote Control on by hand (`/remote-control`, or Claude Code's own settings). Its session link
(`https://claude.ai/code…`, `claude.com` too) lets anyone signed in to the account drive the session, so wherever Studio
gives out or keeps a terminal's output it is treated as a secret, in any terminal:

- Studio finds it even when the terminal wrapped it at its width (Ink breaks long links over indented lines), placed it
  with cursor moves, put it in an OSC 8 hyperlink or put an escape inside it, in any letter case. Once known, the link, the
  link without its scheme and its session id are matched through escapes, line wraps, box borders and percent-encoding, in
  any case (`SecretWindow`, `fuzzy`).
- studio_logs (`Terminals.tail`) and the transcript get every form of it removed (`[remote-control link removed]`).
- A phone gets **no output** from a terminal once it has shown such a link (its replay says why), only its state. The
  question it shows (`ask`) has the link and anything link-like removed: in lists, in the page's stream and in the
  phone's meta events.
- It is never in the record, the activity log or the list a phone receives.

The Mac's own terminal shows the output as the program wrote it, link included: that is the captain's own screen.

Checked once against a live, signed-in Claude Code 2.1.327, the reason for the tests' cursor-placed case: its banner
places the words with cursor moves and puts the link on the next row, in an OSC 8 hyperlink. The tests use stand-in CLIs
that print fake links.

## Phone

View only: the page lists terminals and states and draws the output (none once a terminal has shown a Claude Code session link) with
xterm.js created with `disableStdin`, and the input element xterm makes is removed, so a tap never opens a keyboard. No launcher, no Stop or Restart, never a session
link. A revoked phone's streams end.

## Send for review

A finished terminal whose project checkout is on a branch with commits beyond the project's base offers **Send for
review**: code-firstmate reviews the branch from a copy in a Studio worktree (docs/units/branch-intake.md). The terminal
records the checkout's branch and head at start and at end (Studio's own git: no hooks, no user config), and the lines the
captain typed at an agent's own prompt, for the spec writer, as data. A terminal listed from its record after a restart
keeps its menu item: its git end is the head it hands over, and a checkout that moved since is refused as for any terminal.
