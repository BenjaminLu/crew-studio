# Palette A: ink and amber

Studio's colours since 2026-12-16. The captain first approved a warm paper-and-ink palette with a vermilion accent, then,
seeing vermilion beside the green "working" read as red on green, chose **palette A, ink and amber** from three options:
no vermilion anywhere, ink for everything that is primary, selected or focused, and colour only for states, with amber
("waits on you") the one hue that stands out. The tokens live in `public/styles.css`, light under `:root`, dark under the
system preference and under `[data-theme="dark"]` (the sidebar's Auto / Light / Dark switch). The existing token names
stay; only their values moved, plus a few new tokens.

Rules:

- **Ink marks what is primary, selected or focused.** `--accent` and `--accent-text` are ink: primary buttons, pressed
  chips, a selected node, a progress bar. `--brand` is ink too: `:focus-visible` outlines and focused fields, the
  sidebar's current item, the selected terminal tab, the focused pane's header line, the session list's focused row. The
  brand mark is ink with a paper dot.
- **Colour means a state, nothing else**: `--run` slate for working, `--human` and `--warn` amber for waiting on you,
  `--bad` brick for failed, `--ok` and `--live` deep teal for done or live. Text on a solid state fill uses `--on-*`.
- **Identities are neutral**: a Mission's mark and its hero, project marks and avatars (`--a1`…`--a6`) are a warm grey with
  ink text, and so are the file-kind colours (`--t-spec`, `--t-diff`, `--t-html`, `--t-video`, `--t-doc`, `--t-audio`:
  #3d3933 / #d6d0c6), so no identity reads as a state. `--diff-add` and the small screens' `--term-ok` keep their green:
  they mean something.
- **Every state is a shape too**: working a solid slate dot that breathes (a still halo when the system asks for less
  motion), waiting an amber dot in a ring, idle a hollow grey ring (`--idle`, 3:1 or more on `--surface`), failed or
  exited a brick ×, done or live a teal check. A running *word* (a badge, a pane's state, a CI summary) is `--text` at
  weight 600 beside the slate dot: slate text would read as secondary text.
- **A focused field** (input, select, textarea) has a 2 px ink outline, 1 px off its border.
- **Dark is warm black**, not blue-black.
- Text is 4.5:1 or more on `--bg`, `--surface`, `--surface-2` and `--surface-3` and on its soft fill, in both themes:
  `--text-3` is #68625a / #9a9286 (the first prototype's #736d61 / #90887c fell short), and the light amber is #945600
  (palette A's #a35f00 is 3.87:1 on `--surface-3` and 4.07:1 on its soft fill).
- The terminal's 16 ANSI colours are program output, not chrome: they keep their warm hues (`public/term-theme.js`).

| token | light | dark | |
|---|---|---|---|
| `--bg` | #f5f3ee | #151311 | page |
| `--surface` | #fcfbf8 | #1c1916 | cards, sidebar |
| `--surface-2` | #efece5 | #24201c | |
| `--surface-3` | #e6e2d9 | #2d2924 | current item, hover |
| `--border` / `--border-strong` | #e3ded3 / #cfc8ba | #2f2a25 / #433c35 | |
| `--text` / `--text-2` / `--text-3` | #1c1a17 / #5a554c / #68625a | #ede8df / #b8b0a3 / #9a9286 | |
| `--accent` (= `--ink`), `--accent-text`, `--brand` | #1c1a17 | #ede8df | primary, selected, focused |
| `--accent-hover` / `--accent-soft` / `--on-accent` | #3a3631 / #e8e3d8 / #faf8f3 | #d6d0c5 / #332e28 / #171513 | |
| `--run` / `--run-soft` | #4f5b66 / #e3e6e8 | #a9b4be / #252a2e | working (slate) |
| `--warn`, `--human` / soft | #945600 / #f5e6cc | #e3a54f / #372814 | waiting on you (amber) |
| `--bad` / `--bad-soft` | #a3382a / #f3ddd7 | #ec8a78 / #3a1c17 | failed (brick) |
| `--ok`, `--live` / soft | #2f655e / #dce8e5 | #86c2b8 / #18302c | done, live (deep teal) |
| `--idle` | #857e71 | #857d72 | the idle ring (3.89:1 / 4.31:1 on `--surface`) |
| `--a1`…`--a6` (fill / text) | #ebe6dc / #3d3933 | #2d2924 / #d6d0c6 | Mission, project and avatar marks |
| `--t-*` (file kinds) | #3d3933 | #d6d0c6 | neutral |
| `--term-surface` | #fbfaf6 | #110f0d | the web terminal |
| `--term-bg` / `--term-fg` | #110f0d / #e5dfd5 | same | the small always-dark screens |

The web terminal's 16 ANSI colours, its dim forms and its selection are in `public/term-theme.js`
(docs/units/web-terminal.md, "Colours"), each at 4.5:1 on `--term-surface`.
