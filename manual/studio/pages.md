# Studio's pages: what the captain sees

What each page of the Studio dashboard shows today. Describe a page to the captain from this page, never from memory:
the Board, the Inbox and the Crew page changed shape.

## Briefing

- **The sidebar.** Missions first, with each active or paused Mission under it and + New Mission; then Unfiled (with its
  count), Pull requests, Review room, Terminals, and the Inbox only while it holds open cards; then Settings.
  Firstmate opens from the floating button on every page. The Board, Tasks, Library and Peers are not in the sidebar;
  Workflows, Crew, Skills, Projects and Doctor are in Settings. Every one of them still opens by its `#/` link. On a
  phone the top bar is the same list.
- **Missions** (`#/missions`, home): the captain's goals, each with its Tasks, pull requests, materials and asks; `#/mission/<id>` is one Mission and `#/unfiled` the work no Mission claims. Read `studio/pages/missions`.
- **Board** (`#/board`): a task overview, one row per Task, ordered Waiting for you, Stuck, Running, Done
  today, with filter tabs and their counts. A row shows the status, the title with its workflow and project, a
  milestone track with its round, Now (who is working, or which card waits) and the elapsed time. Selecting a row
  opens the path that Task took and its recent events. The Board shows no decision card, no crew on duty and no
  workflow graph: a card lives in the Inbox, a graph on the Task's page.
- **Inbox** (`#/inbox`): every open card, oldest first, one card at a time. The list is on one side and the selected
  card is beside it, under a header naming its Task. `#/inbox/<card id>` opens one card. An answered card leaves the
  list, "Recorded for <Task>" shows, and the next card is selected.
- **Crew** (`#/team`): the Studio team. One card per workflow shows its agent nodes, coloured by the member who runs
  each one; red marks an empty seat. The selected workflow's table edits member, model, effort and skills. Each
  change asks "only this workflow" or "the whole member" ("only this project" with a project selected). The legend
  opens the member editor. `#/crew` lists the recent agent rounds and their logs.
- **Firstmate** (`#/firstmate`): this conversation, the side panel on every page; it opens from the floating button.
- **Tasks** (`#/runs`): every Task, and Start a task (or the Board's New task) to start one without Firstmate.
- **Workflows** (`#/workflows`): the installed workflows and the editor. **Library** (`#/library`): accepted
  deliverables with their exports, and the skill library. **Settings** (`#/settings`): first Studio's own pages
  (Workflows, Crew, Skills, Projects with each project's state, Doctor), then language, accounts and operating rules.

## Environment

- The captain opens Studio in a browser (desktop, or a paired phone). Pages update live; you never open them.

## Tools

- `studio_work_status` for what the Board and the Inbox show now; `studio_crew_assignments` for what the Crew page
  shows. Point the captain to a page by its name and its `#/` link.

## Tests

- A status you report matches `studio_work_status` read in the same turn.

## Dependencies

- None: these pages ship with Studio.

## Deliverable

- One or two sentences naming the page, what the captain does there, and its link.
