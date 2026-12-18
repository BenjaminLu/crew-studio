# Closing terminals and their right-click menu: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close a terminal (stop + take off the list) from an × or a right-click menu, on the Mission dock and the Terminals page, without leaving the page.

**Architecture:** A server op `close` (kill, then dismiss on exit). On the page, one `closeTerm(t)` with a two-step confirm for a working terminal, one right-click menu model built from `menuItems` in `public/terminals.js`, rendered for tabs and pane bodies on both pages.

**Tech Stack:** Bun + TypeScript server (`src/terminals.ts`), plain ES modules on the page (`public/terminals.js`, `public/term-keys.js`, `public/missions.css`/`app.css`), xterm.js, Playwright UI tests (`tests/*-ui.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-18-terminal-close-and-context-menu-design.md`

## Global Constraints

- Close = stop the process and take the terminal off the list. Working (`running && state === "working"`): first Close arms, second Close (within 4 s, same terminal) stops; never `window.confirm()`.
- A lead's Close keeps its conversation (no change to `missions.ts`); a sandbox round has no ×/Close; view-only (`!TM.canWrite`) has no Close, no Paste.
- Both pages share one menu model; Close is never a menu's first item; chords are shown only when `term-keys.js` binds the action.
- Copy in en + zh-TW for every label (`T(en, zh)`), as the rest of the page.
- No company names, hosts or people in code, tests, docs, commits or the PR (generic examples only).
- Tests never write to the real `~/.claude` / `~/.codex`; UI tests use the existing stub server and temp data.
- Docs: update `docs/units/web-terminal.md` (Tabs, panes and keys; the Mission dock) to say what × / Close / the menu do.

## Review Focus

- Closing the terminal that has the keys: focus moves to the next tab, no stray keystrokes go to a closed PTY.
- Closing the last terminal on the dock: the dock shows its empty state (and 開工 when no lead), not a blank pane.
- Arm-then-switch: arming Close on A, then Close on B, must not stop A.
- Right-click inside xterm with a selection: Copy copies that selection (xterm `getSelection()`), not the page's.
- A Close request that fails (409/404): toast the error, keep the tab.

---

### Task 1: Server `close` op

**Files:** Modify `src/terminals.ts` (service method next to `kill`/`dismiss`, route regex at the `(stream|input|…)` match, `onExit`). Test: `tests/terminals.ts`.

**Interfaces:** Produces `POST /api/terminals/<id>/close` → `200 { terminal }` (running: the view after SIGHUP, it leaves the list on exit) or `200 { ok: true }` (ended: dismissed now). Same writer check as `kill`.

- [ ] Test (in the kill section): a running `sleep 60` terminal → `close` → within 4 s it is no longer in `GET /api/terminals`, and its process group is gone; an ended non-shell terminal → `close` → gone at once; an unknown id → 404.
- [ ] Run `bun tests/terminals.ts`, see the new checks fail.
- [ ] Implement `close(id)`: ended → `dismiss(id)`; running → set `t.closing = true`, `kill(id)`; in `onExit`, `if (t.closing)` save `dismissed: true` and delete it from `terms` (any kind, regardless of `nothingToReview`).
- [ ] Run `bun run test:terminals`, all pass. Commit.

### Task 2: Close and the right-click menu on the Terminals page

**Files:** Modify `public/terminals.js`, `public/term-keys.js`, `public/app.css` (menu position only, reuse the ⋯ menu's classes). Test: `tests/terminal-chrome-ui.mjs`.

**Interfaces:** Produces `TM.closeTerm(t: Term): Promise<void>` (arms or closes, toasts) and `TM.ctxMenu(e: MouseEvent, t: Term, where: "tab" | "body", o?: { dock?: boolean })` that opens the menu at the pointer. Task 3 calls both.

- [ ] Tests: right-click a tab opens a menu whose items are, in order, Rename…, Copy folder path, Restart, Close; right-click a pane body gives Copy (disabled, nothing selected), Paste, Select all, Clear the screen, New tab in this folder, Split right, Split down, Close; Close on an idle shell removes its tab and toasts its name; on a busy one (`yes > /dev/null`) the first Close shows the armed label and the tab stays, the second removes it; the pane header × and ⌘W now close (the header test's "never Stop or Remove" line is updated to say × is Close); ⋯ still has Close tab / Close pane (keeps running); zh-TW labels present; 390 px no sideways scroll.
- [ ] Run `node tests/terminal-chrome-ui.mjs`, see them fail.
- [ ] Implement: `closeTerm` posts `close`, detaches the pane on success (existing `reconcile` covers the rest); a `TM.arm = { id, until }` holds the armed state; `contextmenu` listeners on `.wt-tab` and the pane host (`preventDefault`); menu items reuse `it(...)` and `run(...)`; new acts `close`, `copy`, `paste`, `selectAll`, `copyPath`, `closeEnded`; bind `close` to `Meta+KeyW` / `Ctrl+Shift+KeyW` in `term-keys.js` (closePane keeps no chord).
- [ ] Run `bun run test:terminals`, all pass. Commit.

### Task 3: The Mission dock

**Files:** Modify `public/terminals.js` (`dockRow`, `dockHead`, `dockPane`), `public/missions.css`. Test: `tests/terminals-mission-ui.mjs`.

**Interfaces:** Consumes `TM.closeTerm`, `TM.ctxMenu(e, t, where, { dock: true })`.

- [ ] Tests: each non-sandbox dock tab has an × (`[data-dock-tab-close]`) that closes it without changing `location.hash`; right-click a dock tab gives Rename…, Copy folder path, Open on the Terminals page, Restart, Close; right-click the dock pane body gives the body menu without the split items; `+` (`[data-mission-term-open]`) is now a button that starts a shell in the lead's folder on this Mission and focuses its tab, `location.hash` unchanged; closing the last terminal shows the dock's empty state; a sandbox tab has no × and no Close.
- [ ] Run `node tests/terminals-mission-ui.mjs`, see them fail.
- [ ] Implement in the dock; Grid's pane × becomes Close too (the old hide-only behaviour goes).
- [ ] Run `bun run test:terminals && bun run test:missions`, all pass; update `docs/units/web-terminal.md`. Commit.
