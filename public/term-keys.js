// The terminal page's keys (docs/units/web-terminal.md, "Tabs, panes and keys"): each platform's own terminal habits.
// Mac follows iTerm2 (⌘), Windows and Linux follow Windows Terminal (Ctrl+Shift, Alt). A browser tab keeps a few chords for
// itself (new, close and restore tab, new window, next and previous tab); a Studio window (Chrome --app, or the installed
// app) and fullscreen keep none, so there the first chord works. Every action whose first chord a tab takes has a second
// chord the browser never takes; both always work, and the hints show the one that works where the page is now.
// Chords are matched on KeyboardEvent.code (the physical key), so a keyboard layout or an input method does not move them.
// Pure: no DOM, no page state (tests/terminal-keys.ts runs it under Bun). Loaded before terminals.js.
(() => {
// [group, action, label, mac [chord, chord-in-a-tab], win [chord, chord-in-a-tab]]
const KEYMAP = [
  // the terminal itself (what its header's buttons did): ⌥⌘ on a Mac, Ctrl+Alt+Shift elsewhere, chords no shell or
  // full-screen program takes and no browser keeps (⌥⌘W, ⌥⌘M and ⌥⌘U are macOS's or Chrome's, so they are not used)
  [["Terminal", "終端機"], "menu", ["The ⋯ menu", "⋯ 選單"], ["Meta+Period"], ["Ctrl+Shift+Period"]],
  [["Terminal", "終端機"], "launch", ["Launch an agent or a command…", "啟動 agent 或指令…"], ["Alt+Meta+KeyN"], ["Ctrl+Alt+Shift+KeyN"]],
  [["Terminal", "終端機"], "kill", ["Stop the terminal", "停止終端機"], ["Alt+Meta+KeyX"], ["Ctrl+Alt+Shift+KeyX"]],
  // Close: the terminal stops and leaves the list, as closing a tab does in iTerm2 or VS Code (one at work asks twice); ⌘W,
  // the chord closing a tab has everywhere. Close pane and Close tab (below) only change the layout
  [["Terminal", "終端機"], "close", ["Close the terminal (stops it)", "關閉終端機（會停掉它）"], ["Meta+KeyW", "Alt+KeyW"], ["Ctrl+Shift+KeyW", "Ctrl+Alt+KeyW"]],
  [["Terminal", "終端機"], "restart", ["Restart it", "重新啟動"], ["Alt+Meta+KeyR"], ["Ctrl+Alt+Shift+KeyR"]],
  [["Terminal", "終端機"], "dismiss", ["Remove an ended terminal", "移除已結束的終端機"], ["Alt+Meta+Backspace"], ["Ctrl+Alt+Shift+Backspace"]],
  [["Terminal", "終端機"], "review", ["Send for review", "送審"], ["Alt+Meta+KeyS"], ["Ctrl+Alt+Shift+KeyS"]],
  [["Terminal", "終端機"], "retry", ["Retry its output stream", "重試輸出串流"], ["Alt+Meta+KeyG"], ["Ctrl+Alt+Shift+KeyG"]],
  [["Tabs", "分頁"], "newTab", ["New tab", "新分頁"], ["Meta+KeyT", "Alt+KeyT"], ["Ctrl+Shift+KeyT", "Ctrl+Alt+KeyT"]],
  [["Tabs", "分頁"], "tabN", ["Go to tab 1–9", "跳到第 1–9 個分頁"], ["Meta+Digit"], ["Ctrl+Alt+Digit"]],
  [["Tabs", "分頁"], "nextTab", ["Next tab", "下一個分頁"], ["Shift+Meta+BracketRight", "Alt+Shift+BracketRight"], ["Ctrl+Tab", "Ctrl+Alt+PageDown"]],
  [["Tabs", "分頁"], "prevTab", ["Previous tab", "上一個分頁"], ["Shift+Meta+BracketLeft", "Alt+Shift+BracketLeft"], ["Ctrl+Shift+Tab", "Ctrl+Alt+PageUp"]],
  // no key: F1 and F2 are full-screen programs' own (htop, mc); a tab is renamed by double-clicking it
  [["Tabs", "分頁"], "renameTab", ["Rename tab (double-click it)", "分頁改名（雙擊分頁）"], [], []],
  [["Tabs", "分頁"], "closeTab", ["Close tab (its terminals keep running)", "關閉分頁（終端機照常執行）"], ["Alt+Shift+Meta+KeyW"], ["Ctrl+Alt+Shift+KeyW"]],
  [["Panes", "窗格"], "splitRight", ["Split right", "向右分割"], ["Meta+KeyD"], ["Alt+Shift+Equal"]],
  [["Panes", "窗格"], "splitDown", ["Split down", "向下分割"], ["Shift+Meta+KeyD"], ["Alt+Shift+Minus"]],
  [["Panes", "窗格"], "focus", ["Move to the pane in a direction", "往某個方向換窗格"], ["Alt+Meta+Arrow", "Ctrl+Alt+Arrow"], ["Alt+Arrow"]],
  [["Panes", "窗格"], "nextPane", ["Next / previous pane", "下一個 / 上一個窗格"], ["Meta+Bracket"], ["Ctrl+Alt+Bracket"]],
  [["Panes", "窗格"], "swap", ["Swap with the pane beside", "和旁邊的窗格交換"], ["Alt+Shift+Meta+Arrow"], ["Ctrl+Alt+Shift+Arrow"]],
  [["Panes", "窗格"], "resize", ["Resize", "調整大小"], ["Ctrl+Meta+Arrow"], ["Alt+Shift+Arrow"]],
  [["Panes", "窗格"], "zoom", ["Zoom / restore", "放大 / 還原"], ["Shift+Meta+Enter"], ["Ctrl+Shift+Enter"]],
  [["Panes", "窗格"], "closePane", ["Close pane (its terminal keeps running; the last one closes the tab)", "關閉窗格（終端機照常執行；最後一個就關分頁）"], [], []],
  [["Panes", "窗格"], "clear", ["Clear the screen", "清畫面"], ["Meta+KeyK"], ["Ctrl+Shift+KeyK"]],
  [["Panes", "窗格"], "copy", ["Copy mode", "複製模式"], ["Shift+Meta+KeyC"], ["Ctrl+Shift+KeyM"]],
  [["Workspaces", "工作區"], "newWs", ["New workspace", "新工作區"], ["Meta+KeyN", "Alt+KeyN"], ["Ctrl+Shift+KeyN", "Ctrl+Alt+KeyN"]],
  [["Workspaces", "工作區"], "goto", ["Go to any terminal", "跳到任一終端機"], ["Shift+Meta+KeyO"], ["Ctrl+Shift+KeyP"]],
  [["Workspaces", "工作區"], "sidebar", ["Show / hide the sidebar", "顯示 / 隱藏側欄"], ["Meta+KeyB"], ["Ctrl+Shift+KeyB"]],
  [["Workspaces", "工作區"], "appWindow", ["Open in a Studio window (every key the terminal's)", "用 Studio 視窗開（按鍵全歸終端機）"], ["Alt+Meta+KeyO"], ["Ctrl+Alt+Shift+KeyO"]],
  [["Workspaces", "工作區"], "help", ["This table", "這張表"], ["Meta+Slash"], ["Ctrl+Shift+Slash"]],
];
const ARROW = { ArrowLeft: "h", ArrowDown: "j", ArrowUp: "k", ArrowRight: "l" };
/** The chord a keydown is: modifiers in a fixed order, then the key's code; arrows, digits and brackets carry their argument. */
function chordOf(e) {
  let k = e.code, arg = null;
  if (ARROW[k]) { arg = ARROW[k]; k = "Arrow"; }
  else if (/^Digit[1-9]$/.test(k)) { arg = +k.slice(5); k = "Digit"; }
  else if (k === "BracketLeft" || k === "BracketRight") { arg = k === "BracketRight" ? 1 : -1; }
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Meta"].filter(Boolean);
  return { full: [...mods, k].join("+"), loose: [...mods, k.replace(/^Bracket(Left|Right)$/, "Bracket")].join("+"), arg };
}
// what a key types with no modifier and with Shift on a US layout: a Ctrl+Alt keydown that types anything else is AltGr
// (Windows reports AltGr as Ctrl+Alt), the character a German or French layout puts there ({ [ ] } ~ | \ @ #): it is text
const BASE = { BracketLeft: "[{", BracketRight: "]}", Equal: "=+", Minus: "-_", Slash: "/?", Backslash: "\\|", Backquote: "`~", Semicolon: ";:", Quote: "'\"", Comma: ",<", Period: ".>", Space: " ",
  Digit1: "1!", Digit2: "2@", Digit3: "3#", Digit4: "4$", Digit5: "5%", Digit6: "6^", Digit7: "7&", Digit8: "8*", Digit9: "9(", Digit0: "0)" };
function altGr(e) {
  if (!(e.ctrlKey && e.altKey)) return false;
  if (e.getModifierState?.("AltGraph")) return true;
  const k = e.key; if (typeof k !== "string" || [...k].length !== 1) return false; // a named key (an arrow, PageDown, Tab)
  // a letter key types another letter on another layout (AZERTY's W key is z, Russian's T is е): not AltGr by itself
  if (/^Key[A-Z]$/.test(e.code)) return false;
  const b = BASE[e.code]; return !b || k !== (e.shiftKey && b.length > 1 ? b[1] : b[0]);
}
/**
 * The action a keydown asks for on this platform ("mac" | "win"), or null (the key goes to the terminal). The second chord
 * of an action counts only in a browser tab (inTab), where the browser keeps the first: in a Studio window ⌥T, ⌥W and ⌥⇧]
 * are Option-as-Meta (M-t, M-w) and the characters they type (’ ”), the shell's.
 */
function lookup(e, plat, inTab = true) {
  if (altGr(e)) return null;
  const c = chordOf(e);
  for (const row of KEYMAP) { const specs = row[plat === "mac" ? 3 : 4].slice(0, inTab ? 2 : 1); if (specs.includes(c.full) || specs.includes(c.loose)) return { act: row[1], arg: c.arg }; }
  return null;
}
const KEYNAME = { Arrow: "←↑↓→", Digit: "1–9", BracketRight: "]", BracketLeft: "[", Bracket: "] / [", Equal: "=", Minus: "-", Slash: "/", Period: ".", PageDown: "PgDn", PageUp: "PgUp" };
/** How a chord is written on a platform: ⇧⌘D on a Mac, Alt+Shift+= elsewhere. */
function show(spec, plat) {
  const parts = spec.split("+"), key = parts.pop(), name = KEYNAME[key] ?? (key.startsWith("Key") ? key.slice(3) : key === "Enter" ? (plat === "mac" ? "↩" : "Enter") : key === "Backspace" ? (plat === "mac" ? "⌫" : "Backspace") : key);
  if (plat === "mac") return ["Ctrl", "Alt", "Shift", "Meta"].filter((m) => parts.includes(m)).map((m) => ({ Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Meta: "⌘" })[m]).join("") + name;
  return [...parts, name].join("+");
}
const row = (act) => KEYMAP.find((r) => r[1] === act);
/** The chord that works where the page is now: the second one while a browser tab keeps the first. */
function chordNow(act, plat, inTab) { const specs = row(act)[plat === "mac" ? 3 : 4]; return inTab && specs[1] ? specs[1] : specs[0]; }
const useNow = (act, plat, inTab) => { const c = chordNow(act, plat, inTab); return c ? show(c, plat) : ""; };
/** "mac" on a Mac (and iPad, iPhone), else "win" (Windows, Linux, ChromeOS: Windows Terminal's keys). */
const platformOf = (nav) => (/Mac|iPhone|iPad/i.test(nav?.userAgentData?.platform || nav?.platform || nav?.userAgent || "") ? "mac" : "win");
globalThis.crewTermKeys = { KEYMAP, chordOf, lookup, show, chordNow, useNow, platformOf };
})();
