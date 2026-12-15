# Projects in the sidebar (phase 1)

Read only. It adds no new authority.

Later (2026-12-15, feat/missions-sidebar): the project rows left the sidebar for Settings' Studio section (each row keeps its
mark, name, state line and waiting-card count; the + beside Projects opens the add form on `#/projects`). The phone's
Projects item is gone too. `#/projects` and `#/project/<id>` are unchanged and light Settings in the sidebar
(docs/units/backbone-nav.md).

## Routes

- `GET /api/projects/overview` returns the project rows (Settings, the projects index): each registered project and the Studio row (Tasks in no registered project).
- `GET /api/projects/<id>/overview` returns one project's page. `<id>` may be `studio`.
- Code: `src/project-overview.ts`, `public/projects.js`, `public/projects.css`.

## Who can read

- A desktop request needs Studio's session (cookie or `x-crew-session`); without it the reply is 401.
- A paired phone reads, as it reads Tasks.
- **A phone receives local paths by design**: the project's `path` and each worktree `path` are in the page payload, so the
  page can show and copy them. Nothing else about the Mac's file system is sent, and no exception text is ever sent: a
  section or tile that cannot be read says so in fixed words (en / zh-TW).

## What the page reads

- The registry: the strict reader (never the migrating one).
- Git: refs read as files, as `staffingIdentity` reads them; git is never run. `.crew/gates.json` is read size-capped, without following links.
- Crew and "can tasks start": `Projects.staffingAssess` (src/doors.ts), the staffing checks as data. `staffingIdentity`
  is a thin wrapper that throws the error `staffingAssess` recorded, so the page and dispatch run the same steps
  (tests/staffing-assess.ts compares it with the pre-extraction copy). When the check refuses, the Enabled tile warns
  "No task can start (see Crew)", the Crew tile says "No task can start" and names the registration at fault and the
  reason in fixed words (folder missing, Git data missing or malformed, Git data outside its folder, inside Studio's
  private data, two registrations on one repository, base branch invalid or missing), and the crew link is hidden.
- Captain decision (2026-10-16): another registration whose root folder does not exist at all is skipped by the staffing
  check (it neither refuses nor counts as an alias). A root that exists but is unusable (a file, EACCES, no Git data, a
  link out) still refuses. The skipped project itself shows "Folder missing" / 「資料夾不存在」, never "Enabled".
- No cost fields.

## Writes

Only the existing sensitive-path routes (propose, approve, decline). Cards, crew changes and the Tasks list are links.
