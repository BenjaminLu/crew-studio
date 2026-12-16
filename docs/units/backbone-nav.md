# Unit backbone-nav: the backbone sidebar, labs, roadmap

What: the sidebar shows exactly the six backbone pages (Firstmate, Inbox, Crew, Runs, Workflows, Library) and a gear for Settings. Everything else is a lab behind a flag, listed on a Roadmap page.

Why: the captain asked to focus the layout on the backbone (2026-10-14). The labs code stays.

Done when (each line is proved by `tests/backbone-ui.mjs`, which does not exist on the base, so every line is red there):

1. The sidebar has exactly Firstmate, Inbox, Crew, Runs, Workflows, Library, in this order, at 1440 and 390 px, light and dark. — "the sidebar has exactly the six backbone items at …".
2. A gear at the sidebar foot opens Settings (Doctor, phone pairing, Roadmap, Show labs). — "the gear is at the sidebar foot …", "settings holds Doctor, pairing, roadmap and the labs switch".
3. Labs items are out of the sidebar without the flag; Show labs (Settings) or `?labs=1` brings them back and their pages work. — "labs items are out of the sidebar without the flag …", "Show labs puts the labs items back in the sidebar", "with labs on, a labs route shows its page", "?labs=1 turns labs on".
4. A deep link to a labs route without the flag shows "This is on the roadmap" with a link to enable labs, never a 404 (improve, retro, skill, packs, pack-draft, fileorg, docs, doc, skins, changes, change, gates, remote). — "#/<route> without labs shows the roadmap panel, not a 404".
5. The Roadmap page lists each planned item with its milestone, marked planned. — "the roadmap lists 7 planned items".
6. Home is the Inbox (it also lists captured intents); no sideways scroll; no page errors. — "home is the inbox at …", "no sideways scroll at …", "no page errors".

The existing UI suites turn labs on before visiting labs pages; their assertions are unchanged.
Note for the takeover branch: public/index.html gains one stylesheet and one script line; app.js, inbox and crew code are untouched (the inbox list of intents is appended by public/backbone.js).

Later (2026-10-29, feat/terminal-focus): the sidebar gained Terminals right after Firstmate (its own icon, in the full sidebar and the 64 px rail), so the backbone is Board, Firstmate, Terminals, Inbox, Crew, Tasks, Workflows, Skills, Library. `#/terminals` no longer lights Firstmate; its "waiting for you" count moved to the Terminals item (docs/units/web-terminal.md, "Focus mode").

Later (2026-11-12, pr-watch): the sidebar gained Pull requests right after Inbox, with a count of the rows that wait on an approval or are ready to merge (docs/units/pr-watch.md).

Later (2026-11-13, chore/remove-intents-page): the hidden Intents page (`#/intents`, `#/intents/<id>`, its nav item and `#navIntents` count, `/api/intents` and the `intents` live event) was removed because it was unused. Captured intents stay in `data/intents.jsonl`; the task page and the Library name a task's intent id as plain text.

## Later (2026-12-15, feat/missions-sidebar): the Mission-centred sidebar

What: the sidebar is the approved Mission-centred design (docs/superpowers/specs/2026-12-14-mission-centered-studio-design.md §5.2), the UI half of its phase 5, pulled forward. Sidebar and navigation only: no route, page or server code is removed.

- **Missions**, with its section right under the item: each active or paused Mission with its waiting-on-you count (paused ones dimmed and marked), then + New Mission (public/missions.js).
- A divider, then **Unfiled** (its count: PRs not live yet, Tasks and cards in no Mission), **Pull requests** (its count as before), **Review room**, **Terminals**, and the **Inbox** only while it holds open cards, with their count in the attention pill (it is the one cross-Mission "waiting on you" total, as the Board's count was; Unfiled's stays grey). Some cards show on no Mission yet (grant and PR follow-through cards), so the Inbox stays reachable while any is open; it also shows while it is the page open, so answering the last card never pulls the item out from under the pointer.
- A divider, then **Settings** (gear icon, `#navSettings`), carrying the Doctor's attention count. The gear is no longer a button in the sidebar's foot; the foot keeps the connection and the theme.
- **Firstmate has no item**: it opens from the floating button (`#chatFab`) on every page, desktop and phone, as the approved design has it. `#/firstmate` still opens and lights Missions.
- **Peers' badge**: public/lan.js still counts Peers' open items onto its item, which is hidden now, so they show only on `#/lan` until Peers is removed (spec §5.7).
- **Left the sidebar**, routes and links unchanged: Board, Tasks, Library and Peers (open by `#/board`, `#/runs`, `#/library`, `#/lan` and wherever they are linked; Tasks still opens from a Mission's Running list and from Unfiled). Workflows, Crew, Skills, Projects and Doctor moved into Settings.
- **Settings** opens with a **Studio** section (「Studio 管理」): Workflows, Crew (how many are at work), Skills, Projects (each project's row with its state line and waiting cards, and a + that opens the add form) and Doctor (what it flags), each with a one-line description. The counts refresh in place every 2 s while Settings is open, so a refresh never redraws the rules or grants below.
- **Highlighting**: Firstmate, Board, Tasks, a Task, Library and an artifact light Missions; Workflows, a workflow, Crew (`#/team`, `#/crew`), Activity, Skills (`#/skills`, `#/library/skills`), Projects, a project, Doctor and Roadmap light Settings; Unfiled lights Unfiled; Peers lights nothing.
- **Phone top bar**: the same list without the dividers (the Missions section stays folded away on a phone, as before). The Projects item it had is gone; Settings is its last item.
- **Collapsed sidebar**: every item a 40 px icon, the Mission rows as marks, + New Mission as a + with its tip, and both dividers as short lines.
- **Look** (2026-12-16, the warm palette, docs/design/palette.md): the current item is a `--surface-3` fill with a 3 px vermilion bar (`--brand`) at its left edge, in the full sidebar and the rail, and a 2 px bar under it in the phone's top bar; the brand mark is ink with a vermilion dot. Vermilion appears nowhere else in the sidebar: the counts that wait on the captain are amber (`--human`).
- Labs and the roadmap keep their behaviour (the labs group follows Settings).

Done when (each line is proved by `tests/backbone-ui.mjs`):

1. The sidebar is exactly Missions, Unfiled, Pull requests, Review room, Terminals and Settings, with two dividers, at 1440 light and dark; the phone's top bar is the same list without dividers. — "the sidebar is Missions, Unfiled, …", "two dividers: …", "the phone's top bar has no dividers …".
2. Firstmate, Board, Tasks, Library, Peers, Workflows, Crew, Skills, Projects and Doctor are out of the sidebar, with no Projects section; each still opens by its link and lights Missions, Settings or nothing as above; Firstmate opens from the floating button at 1440 and 390. — "… are out of the sidebar …", "Firstmate opens from the floating button …", "the sidebar has no Projects section …", "#/<route> opens its page and lights …".
3. Settings is a sidebar item that opens Settings and is marked current; the page starts with Studio, linking Workflows, Crew, Skills, Projects (with each project's row and +) and Doctor, each described. — "clicking Settings opens Settings …", "Settings starts with Studio: …".
4. The Inbox item shows after Terminals with its count while a card is open, and leaves when the Inbox is empty. — "the Inbox item shows, with its count, …".
5. The collapsed sidebar shows each item as a 40 px icon, with both dividers. — "the collapsed sidebar shows each item …".
6. zh-TW labels: 任務目標, 未歸檔, Pull requests, 審查室, 終端機, 收件匣, 設定; the Settings section reads Studio 管理. — "switching to zh-TW relabels …", "zh-TW: the Settings section reads Studio 管理".

The Mission section's own checks are in `tests/missions-ui.mjs` (under the Missions item, + New Mission below the list, the whole menu fits at 1440×900 with three Missions); the project rows' in `tests/projects-ui.mjs`.
