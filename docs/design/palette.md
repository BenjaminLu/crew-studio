# Palette: warm paper and ink

Studio's colours since 2026-12-16 (the approved prototype: "the colours and the Terminal look good"). The tokens live in
`public/styles.css`, light under `:root`, dark under the system preference and under `[data-theme="dark"]` (the sidebar's
Auto / Light / Dark switch). The existing token names stay; only their values moved, plus a few new tokens.

Rules:

- **Ink, not colour, marks what is primary or selected.** `--accent` is ink: primary buttons, pressed chips, a selected
  node, a progress bar. `--accent-text` is ink too.
- **Vermilion (`--brand`) only on the focus line, the current-page marker and the brand dot**: `:focus-visible` outlines
  and focused fields, the sidebar's current item, the selected terminal tab, the focused pane's header line, the session
  list's focused row, the brand mark's dot.
- **Colour means a state**: `--run` working, `--human` and `--warn` waiting on you, `--bad` failed, `--ok` and `--live`
  done or live. Text on a solid state fill uses `--on-*`.
- **Dark is warm black**, not blue-black.
- Text is 4.5:1 or more on `--bg`, `--surface` and `--surface-2` in both themes (`--text-3` was darkened from the
  prototype's #736d61 to #68625a, and lightened to #9a9286 in dark, for that; state text on its soft fill too, hence the
  darker `--run` and `--warn` in light).

| token | light | dark | |
|---|---|---|---|
| `--bg` | #f5f3ee | #151311 | page |
| `--surface` | #fcfbf8 | #1c1916 | cards, sidebar |
| `--surface-2` | #efece5 | #24201c | |
| `--surface-3` | #e6e2d9 | #2d2924 | current item, hover |
| `--border` / `--border-strong` | #e3ded3 / #cfc8ba | #2f2a25 / #433c35 | |
| `--text` / `--text-2` / `--text-3` | #1c1a17 / #5a554c / #68625a | #ede8df / #b8b0a3 / #9a9286 | |
| `--accent` (= `--ink`), `--accent-text` | #1c1a17 | #ede8df | primary, selected |
| `--accent-hover` / `--accent-soft` / `--on-accent` | #3a3631 / #e8e3d8 / #faf8f3 | #d6d0c5 / #332e28 / #171513 | |
| `--brand` / `--brand-soft` | #d64a2b / #f9e4dc | #f06a4a / #3a2018 | vermilion |
| `--run` / `--run-soft` | #386e34 / #e2ecd9 | #93c47d / #1f2c1c | working (new) |
| `--warn`, `--human` / soft | #975100 / #f6e7cf | #eaa64c / #372814 | waiting on you |
| `--bad` / `--bad-soft` | #b4271c / #f5dcd6 | #f2836f / #3a1c17 | failed |
| `--ok`, `--live` / soft | #1d6e66 / #d9ebe6 | #6fc2b5 / #15302b | done, live (`--live` new) |
| `--idle` | #9a9386 | #7a7268 | an idle mark (new) |
| `--term-surface` | #fbfaf6 | #110f0d | the web terminal (new) |
| `--term-bg` / `--term-fg` | #110f0d / #e5dfd5 | same | the small always-dark screens |
| `--a1`…`--a6` (fill / text) | #efe3cc #dfe8d6 #f2ddd3 #dde3e6 #f0dde0 #e7e5cf / #7a5515 #3f5f34 #8a3d22 #3c4f5a #82394a #5b5a20 | #3a2e1a #232f1f #3b2219 #222a2e #3a2026 #2f2e19 / #e8c88e #b4d0a4 #f0ad93 #b5c6cf #eeb0bd #d2d08f | marks |

The web terminal's 16 ANSI colours, its dim forms and its selection are in `public/term-theme.js`
(docs/units/web-terminal.md, "Colours"), each at 4.5:1 on `--term-surface`.
