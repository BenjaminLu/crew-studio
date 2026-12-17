// The web terminal's colours (docs/units/web-terminal.md, "Colours"): every ANSI colour a program writes text in, and its
// dim (faint, SGR 2) form, reads at WCAG AA (4.5:1 or more) against the terminal's background (--term-surface: warm paper
// in Studio's light theme, warm black in its dark one). xterm.js's own palette (Tango) was made for a black background: on Studio's dark surface its black,
// bright black (the colour of hints and autosuggestions), blue and magenta fell to 1.3–3.5:1, and on the light one its
// yellow, cyan and whites under 2:1; dim text is drawn at half opacity, which halves the contrast again.
// Pure: no DOM (tests/terminal-theme.ts runs it under Bun). Loaded before terminals.js.
(() => {
const NAMES = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white",
  "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite"];
// black and white swap roles with the background: on a dark surface black is a grey you can read, on a light one white is
// warm, muted hues on the warm surfaces (the approved terminal look), each still 4.5:1 or more on its side
const DARK = ["#90887c", "#ef8270", "#9cc67f", "#e3b25c", "#8db4d6", "#d49cc5", "#7cc4ba", "#e5dfd5",
  "#a39b8f", "#f5a08f", "#b4d69c", "#efc77e", "#a9c8e3", "#e2b6d6", "#9ad3ca", "#f6f1e8"];
const LIGHT = ["#2a2622", "#b4352a", "#3b7a33", "#8a5c00", "#2e648c", "#8b467a", "#26706a", "#5a554c",
  "#6b6559", "#a02a20", "#2f6a29", "#7a5100", "#245a80", "#7a3a6a", "#1f625c", "#3d3934"];
const AA = 4.5, SEEN = 3; // text; what must be seen but is not text (the selection, the cursor: WCAG's non-text contrast)
// the selection, focused and not, and the text on it: 3:1 or more against the surface, the text at AA on both
// (warm greys: a selection is no state, so it carries no hue)
const SELECT = { dark: { background: "#b8ad9b", inactive: "#8f8576", text: "#110f0d" }, light: { background: "#5f574c", inactive: "#756b5f", text: "#ffffff" } };
const rgb = (hex) => { const h = String(hex).trim().replace(/^#/, ""); const f = h.length === 3 ? [...h].map((c) => c + c).join("") : h.slice(0, 6);
  return /^[0-9a-f]{6}$/i.test(f) ? [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)) : null; };
const hex = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** WCAG contrast ratio of two colours ("#rrggbb"). */
function contrast(a, b) { const x = lum(rgb(a)), y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
/** A colour's dim form: as far toward the background as half-opacity would take it, but never under AA (a colour already at AA stays). */
function dimOf(c, bg) { let lo = 0, hi = 0.5; if (contrast(mix(c, bg, hi), bg) >= AA) return mix(c, bg, hi);
  for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (contrast(mix(c, bg, m), bg) >= AA) lo = m; else hi = m; } return mix(c, bg, lo); }
/** Dim text on a cell's own background: its dim form there when the colour reads at AA on it, else the colour itself
 * (xterm's minimum contrast then moves it, inline, off a background it does not read on). */
const dimOn = (c, bg) => (contrast(c, bg) >= AA ? dimOf(c, bg) : c);
/** Dark when the background is darker than mid grey. */
const isDark = (bg) => lum(rgb(bg) || [0, 0, 0]) < 0.18;
/**
 * The xterm theme for a background and a foreground (Studio's --term-surface and --text): the 16 ANSI colours for that side,
 * the foreground raised to AA when a theme's own falls short, and each colour's dim form (dim, for terminals.js's CSS).
 */
function themeFor(bg, fg, cursor) {
  const b = rgb(bg) ? hex(rgb(bg)) : "#111111", dark = isDark(b), pal = dark ? DARK : LIGHT;
  let f = rgb(fg) ? hex(rgb(fg)) : dark ? "#ede8df" : "#1c1a17";
  if (contrast(f, b) < AA) f = dark ? "#ede8df" : "#1c1a17";
  // the cursor is the accent where it shows (3:1), else the foreground; the character under it is the background's colour
  const cur = rgb(cursor) && contrast(hex(rgb(cursor)), b) >= SEEN ? hex(rgb(cursor)) : f, sel = SELECT[dark ? "dark" : "light"];
  const theme = { background: b, foreground: f, cursor: cur, cursorAccent: b,
    selectionBackground: sel.background, selectionInactiveBackground: sel.inactive, selectionForeground: sel.text };
  NAMES.forEach((n, i) => { theme[n] = pal[i]; });
  // dim text on the terminal's background, and on each of the 16 ANSI backgrounds (on[fg][bg], fg 16 being the default)
  const dim = { foreground: dimOf(f, b), ansi: pal.map((c) => dimOf(c, b)), on: [...pal, f].map((c) => pal.map((x) => dimOn(c, x))) };
  return { theme, dim, dark };
}
/**
 * The CSS that draws dim text in those dim forms (xterm's own is half opacity, which halves the contrast), scoped to a
 * terminal's host: on the terminal's own background, and on each ANSI background (SGR 41–47, 100–107) against that
 * background. A cell with a truecolor background is xterm's. No !important: a colour xterm sets on a cell itself (inline,
 * its minimum contrast) wins; the rules win over xterm's half-opacity ones by being more specific.
 */
function dimCss(scope, dim) {
  const own = ':not([class*="xterm-bg-"]):not([style*="background"])', S = `${scope} .xterm .xterm-rows`;
  // the default colour's dim cells: one in a truecolor or 256-colour carries its own colour (inline, or a class above 15)
  const dflt = ':not([class*="xterm-fg-"]):not([style*="color"])';
  let css = `${S} .xterm-dim${dflt}${own}{color:${dim.foreground}}` + dim.ansi.map((c, i) => `${S} .xterm-fg-${i}.xterm-dim${own}{color:${c}}`).join("");
  (dim.on || []).forEach((row, i) => row.forEach((c, j) => { css += `${S} ${i < 16 ? `.xterm-fg-${i}` : ""}.xterm-bg-${j}.xterm-dim${i < 16 ? "" : dflt}{color:${c}}`; }));
  return css;
}
/** xterm's 256-colour table past the 16 ANSI colours: the 6x6x6 cube (16-231), then 24 greys (232-255). */
function xterm256(i) { if (i < 232) { const n = i - 16, v = (x) => (x ? 55 + x * 40 : 0); return hex([v(Math.floor(n / 36)), v(Math.floor(n / 6) % 6), v(n % 6)]); } return hex(Array(3).fill(8 + (i - 232) * 10)); }
/**
 * The colour a dim cell (SGR 2) is drawn in, for the GPU renderer: it draws dim text at half opacity with no hook for the
 * page's dim CSS, so terminals.js takes the dim flag off the cell and gives it this colour instead (the DOM renderer draws it
 * the same). fg and bg: { mode: "default" | "p16" | "p256" | "rgb", v } as the program set them; bold: a bold ANSI colour
 * 0-7 is drawn bright (xterm's drawBoldTextInBrightColors). The dim forms of themeFor() on the terminal's background and on
 * the 16 ANSI backgrounds, the same rule for any other colour; a colour that does not read on its background stays itself
 * there (xterm's minimum contrast then moves it). Answers "#rrggbb".
 */
function dimDrawn(fg, bg, bold, theme, dim) {
  const pal = NAMES.map((n) => theme[n]);
  let fi = fg.mode === "p16" || fg.mode === "p256" ? fg.v : -1; if (bold && fi >= 0 && fi < 8) fi += 8;
  const bi = bg.mode === "p16" || bg.mode === "p256" ? bg.v : -1;
  const colour = (mode, v, i, dflt) => (mode === "rgb" ? hex([(v >> 16) & 255, (v >> 8) & 255, v & 255]) : i >= 0 ? (i < 16 ? pal[i] : xterm256(i)) : dflt);
  if (bi < 0 && bg.mode !== "rgb") return fi >= 0 && fi < 16 ? dim.ansi[fi] : fg.mode === "default" ? dim.foreground : dimOf(colour(fg.mode, fg.v, fi), theme.background);
  if (bi >= 0 && bi < 16 && (fg.mode === "default" || (fi >= 0 && fi < 16))) return dim.on[fg.mode === "default" ? 16 : fi][bi];
  return dimOn(colour(fg.mode, fg.v, fi, theme.foreground), colour(bg.mode, bg.v, bi));
}
globalThis.crewTermTheme = { NAMES, DARK, LIGHT, AA, SEEN, contrast, dimOf, themeFor, dimCss, isDark, xterm256, dimDrawn };
})();
