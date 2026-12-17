import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// The web terminal's colours (public/term-theme.js, docs/units/web-terminal.md "Colours"): against the background Studio
// gives the terminal (--term-surface, read from public/styles.css) in its light theme and its dark one, the foreground, all 16
// ANSI colours and the dim form of each reach WCAG AA (4.5:1); the page builds xterm with that theme and asks xterm to
// keep any other colour (256-colour, truecolor) at 4.5:1 too.
import { readFileSync } from "node:fs";
import { join } from "node:path";
await import("../public/term-theme.js");
const TT = (globalThis as any).crewTermTheme;
let pass = 0, fail = 0;
const ok = (c: unknown, name: string, detail = "") => { if (c) { pass++; console.log(`  ok    ${name}`); } else { fail++; console.log(`  FAIL  ${name} ${detail}`); } };
const root = join(import.meta.dir, "..");
const css = readFileSync(join(root, "public/styles.css"), "utf8");
// a theme's block in styles.css: :root (light), the dark media query's, and [data-theme="dark"]'s
const vars = (block: string) => { const v = (n: string) => block.match(new RegExp(`--${n}:\\s*(#[0-9a-fA-F]{3,8})`))?.[1]; return { bg: v("term-surface"), fg: v("text"), accent: v("accent") }; };
const lightBlock = css.slice(css.indexOf(":root"), css.indexOf("}", css.indexOf(":root")));
const darkAt = css.indexOf('[data-theme="dark"]'), darkBlock = css.slice(darkAt, css.indexOf("}", darkAt));
const sides = { light: vars(lightBlock), dark: vars(darkBlock) };
ok(sides.light.bg && sides.light.fg && sides.dark.bg && sides.dark.fg && sides.light.bg !== sides.dark.bg, "styles.css gives the terminal a background and a text colour in both themes", JSON.stringify(sides));
ok(sides.light.bg?.toLowerCase() === "#fbfaf6" && sides.dark.bg?.toLowerCase() === "#110f0d", "the terminal is warm paper in the light theme and warm black in the dark one", JSON.stringify(sides));

const fmt = (n: number) => n.toFixed(2);
const dark = (side: string) => side === "dark";
for (const [side, v] of Object.entries(sides)) {
  const { theme, dim, dark } = TT.themeFor(v.bg, v.fg, v.accent);
  ok(dark === (side === "dark"), `${side}: the palette for a ${side} background is chosen`);
  ok(theme.background === v.bg.toLowerCase(), `${side}: the terminal's background is Studio's --term-surface (${v.bg})`);
  const fgc = TT.contrast(theme.foreground, theme.background);
  ok(fgc >= TT.AA, `${side}: the foreground ${theme.foreground} is ${fmt(fgc)}:1`);
  const dfc = TT.contrast(dim.foreground, theme.background);
  ok(dfc >= TT.AA, `${side}: dim text in the default colour ${dim.foreground} is ${fmt(dfc)}:1`);
  TT.NAMES.forEach((n: string, i: number) => {
    const c = TT.contrast(theme[n], theme.background), d = TT.contrast(dim.ansi[i], theme.background);
    ok(c >= TT.AA, `${side}: ${n} ${theme[n]} is ${fmt(c)}:1`);
    ok(d >= TT.AA, `${side}: dim ${n} ${dim.ansi[i]} is ${fmt(d)}:1`);
  });
  // dim still looks dimmer where there is room: a colour well above AA moves toward the background
  const roomy = TT.NAMES.filter((n: string, i: number) => TT.contrast(theme[n], theme.background) >= 7 && dim.ansi[i] === theme[n]);
  ok(!roomy.length, `${side}: a colour with room above AA has a dimmer dim form`, roomy.join(","));
  ok(TT.contrast(dim.foreground, theme.background) < fgc, `${side}: dim default text is dimmer than the foreground`);
  // the selection and the cursor are seen: 3:1 against the background (WCAG's non-text contrast), and selected text reads
  const r = (a: string, b: string) => (a && b ? TT.contrast(a, b) : 0);
  ok(r(theme.selectionBackground, theme.background) >= 3, `${side}: the selection ${theme.selectionBackground} is ${fmt(r(theme.selectionBackground, theme.background))}:1 against the background`);
  ok(r(theme.selectionInactiveBackground, theme.background) >= 3, `${side}: the selection in an unfocused terminal ${theme.selectionInactiveBackground} is ${fmt(r(theme.selectionInactiveBackground, theme.background))}:1`);
  ok(r(theme.selectionForeground, theme.selectionBackground) >= TT.AA && r(theme.selectionForeground, theme.selectionInactiveBackground) >= TT.AA,
    `${side}: selected text ${theme.selectionForeground} reads on both selections (${fmt(r(theme.selectionForeground, theme.selectionBackground))}:1, ${fmt(r(theme.selectionForeground, theme.selectionInactiveBackground))}:1)`);
  ok(r(theme.cursor, theme.background) >= 3 && r(theme.cursorAccent, theme.cursor) >= 3, `${side}: the cursor ${theme.cursor} is ${fmt(r(theme.cursor, theme.background))}:1, the character under it ${fmt(r(theme.cursorAccent, theme.cursor))}:1`);
  const weak = TT.themeFor(v.bg, v.fg, v.bg).theme; // an accent no one can see on this surface
  ok(r(weak.cursor, weak.background) >= 3, `${side}: an accent that does not show on the surface gives way to a cursor that does`, weak.cursor);
}
// what xterm 5.5.0 drew before (its built-in Tango palette, dim at half opacity) fails on Studio's dark surface: the check bites
{
  const tango = ["#2e3436", "#cc0000", "#4e9a06", "#c4a000", "#3465a4", "#75507b", "#06989a", "#d3d7cf", "#555753", "#ef2929", "#8ae234", "#fce94f", "#729fcf", "#ad7fa8", "#34e2e2", "#eeeeec"];
  const low = tango.filter((c) => TT.contrast(c, sides.dark.bg!) < TT.AA);
  ok(low.length >= 4 && low.includes("#555753") && low.includes("#3465a4"), "xterm's own palette has colours under AA on the dark surface (bright black, blue among them)", low.join(","));
}
// the CSS for dim: each ANSI colour's dim form, and the default colour's, scoped to the terminal; not truecolor cells
{
  const { dim } = TT.themeFor(sides.dark.bg, sides.dark.fg, sides.dark.accent), s = TT.dimCss(".wt-xterm", dim);
  ok(s.includes(`.wt-xterm .xterm .xterm-rows .xterm-fg-8.xterm-dim:not([class*="xterm-bg-"]):not([style*="background"]){color:${dim.ansi[8]}}`) && s.includes(`:not([style*="color"]):not([class*="xterm-bg-"]):not([style*="background"]){color:${dim.foreground}}`), "the dim CSS draws each colour's dim form on the terminal's own background only, and leaves a cell with its own colour alone");
  // dim text on each ANSI background: where the colour reads at AA on that background, its dim form there still does
  for (const [side, v] of Object.entries(sides)) {
    const { theme, dim } = TT.themeFor(v.bg, v.fg, v.accent), fgs = [...TT.NAMES.map((n: string) => theme[n]), theme.foreground], bad: string[] = [];
    fgs.forEach((c: string, i: number) => TT.NAMES.forEach((bn: string, j: number) => { const full = TT.contrast(c, theme[bn]), d = TT.contrast(dim.on[i][j], theme[bn]);
      if (d + 1e-9 < Math.min(TT.AA, full)) bad.push(`${i}/${bn}:${d.toFixed(2)}<${Math.min(TT.AA, full).toFixed(2)}`); }));
    ok(dim.on.length === 17 && dim.on.every((r: string[]) => r.length === 16) && !bad.length, `${side}: dim text on each ANSI background keeps AA where the colour has it there (else stays the colour itself)`, bad.join(" "));
  }
  ok(!s.includes("!important"), "the dim CSS never overrides a colour xterm sets on a cell itself (no !important)");
}
// a dim cell's colour for the GPU renderer (dimDrawn): the dim forms above for ANSI and default colours, AA for any other
// colour that reads at AA on its background, the colour itself where it does not (xterm's minimum contrast moves it)
{
  ok(TT.xterm256(16) === "#000000" && TT.xterm256(196) === "#ff0000" && TT.xterm256(231) === "#ffffff" && TT.xterm256(244) === "#808080", "xterm's 256-colour table: the cube and the greys");
  for (const [side, v] of Object.entries(sides)) {
    const { theme, dim } = TT.themeFor(v.bg, v.fg, v.accent), D = (fg: any, bg: any, bold = false) => TT.dimDrawn(fg, bg, bold, theme, dim), dflt = { mode: "default", v: 0 };
    ok(D(dflt, dflt) === dim.foreground && D({ mode: "p16", v: 4 }, dflt) === dim.ansi[4] && D({ mode: "p16", v: 1 }, dflt, true) === dim.ansi[9], `${side}: dim default, blue and bold red take their dim forms`);
    ok(D({ mode: "p16", v: 2 }, { mode: "p16", v: 5 }) === dim.on[2][5] && D(dflt, { mode: "p16", v: 3 }) === dim.on[16][3], `${side}: on an ANSI background, the dim form against that background`);
    const greys = [232, 240, 250, 255].map((i) => D({ mode: "p256", v: i }, dflt)), rgb = D({ mode: "rgb", v: dark(side) ? 0xd0d0d0 : 0x303030 }, dflt);
    ok([...greys, rgb].every((c: string, i: number) => { const src = i < 4 ? TT.xterm256([232, 240, 250, 255][i]) : (dark(side) ? "#d0d0d0" : "#303030"); return TT.contrast(src, theme.background) >= TT.AA ? TT.contrast(c, theme.background) >= TT.AA : c === src; }),
      `${side}: a 256-colour or truecolor dim cell keeps AA where its colour has it, else stays the colour`, JSON.stringify([...greys, rgb]));
  }
}
// the page uses it: terminals.js builds xterm from themeFor, with minimumContrastRatio 4.5 for every other colour
{
  const js = readFileSync(join(root, "public/terminals.js"), "utf8"), html = readFileSync(join(root, "public/index.html"), "utf8");
  ok(/window\.crewTermTheme/.test(js) && /TT\.themeFor\(/.test(js) && /minimumContrastRatio:\s*TT\.AA|minimumContrastRatio:\s*4\.5/.test(js) && /dimCss\(/.test(js), "terminals.js builds xterm from themeFor, with a minimum contrast of 4.5 and the dim CSS");
  ok(html.indexOf(`src="/term-theme.js"`) > 0 && html.indexOf(`src="/term-theme.js"`) < html.indexOf(`src="/terminals.js"`), "index.html loads term-theme.js before terminals.js");
}
console.log(`terminal-theme: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
