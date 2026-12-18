# Closing terminals, and a right-click menu for them

Status: approved by the captain, 2026-12-18. Short design (a small change).

## Intent

A terminal the captain no longer needs should go away from where they are looking at it: an × on its tab, or Close in a
right-click menu, on the Mission page's dock as on the Terminals page. Today the Mission dock has no × and no menu (Grid's
× only hides a pane, the terminal runs on); Stop and Remove live only in the Terminals page's ⋯ menu, and both jump to
`#/terminals`. The dock's `+` is a link to the Terminals page too.

## What "Close" means (the captain chose A)

Close = stop the process and take the terminal off the list, as closing a tab does in iTerm or VS Code.

- Idle shell, an agent at its prompt (waiting on the captain), or an ended terminal: closed at once; a toast names it.
- A terminal that is working (`running && state === "working"`): the first Close turns the control into an inline
  "still running: Close again to stop it" (in the menu item, or a small popover by the tab's ×). No browser `confirm()`.
- The Mission's lead: same rule. Its conversation stays with the Mission (`missions.ts` keeps `lead.session`), so 開工 /
  Start again resumes it.
- A sandboxed workflow round in the dock: no × and no Close; the workflow owns it and it leaves when the round ends.
- View-only (a paired phone): no Close.

Rejected: B, Close only hides (today's Grid ×). The terminal keeps running out of sight, which is not what "a terminal I
no longer need" asks for.

## The right-click menu

One right-click model (`ctxItems` in `public/terminals.js`) used by both pages, so the two never drift; it shares the ⋯
menu's actions and labels where they overlap.

On a tab (dock tab row, Terminals page tab strip):

```
<label> · <folder> · <state>        (head, not clickable)
Rename…
Copy folder path
Open on the Terminals page          (dock only)
—
Restart                             (not for a sandbox or a restored record)
—
Close                               (two-step when working)
Close the ended ones                (only when some are ended)
```

On the terminal itself (a pane's body):

```
Copy            (disabled with no selection)
Paste
Select all
Clear the screen
—
New tab in this folder
Split right / Split down            (Terminals page only)
—
Close
```

Chords are shown only where a binding exists (`term-keys.js`). Keyboard: the menu opens on its first item, ↑/↓/↩/Esc as
the ⋯ menu does; Close is never the first item.

## Other changes

- The dock's `+` opens a new shell in the dock itself (the lead's folder, this Mission), focused; no jump.
- On the Terminals page, the pane header's × and ⌘W become Close (above). "Close tab / Close pane (keeps running)" stay in
  the ⋯ menu for layout only.
- Server: `POST /api/terminals/<id>/close`: stops a running terminal (as `kill`) and takes it off the list once it has
  ended, whatever its kind; an ended one is dismissed at once. Same authorization as `kill`.

## Non-goals

No search in the terminal, no per-subagent panes (subagents show inside the lead's terminal), no change to how the lead
is resumed.
