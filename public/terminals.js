// Web terminals (docs/units/web-terminal.md): #/terminals[/<id>], a "Terminals" tab in the Firstmate panel, and a
// "waiting for you" count on the sidebar's Firstmate item. Any agent CLI (or a command) runs in a real PTY in a folder its
// Mission knows (the list groups by Mission; a terminal of no Mission is Unfiled), NOT sandboxed: with this user's full permissions, as in the captain's own Terminal. xterm.js
// (public/vendor, pinned, loaded on first use) draws it. The Mac's page types, resizes, starts and stops; a phone only
// watches: its terminal has no input element and the page offers no control. Output arrives over one SSE stream per
// open terminal (GET /api/terminals/<id>/stream: a replay, then live); the list's changes come on the page's own stream
// ("terminals"). Loaded before backbone.js.
(() => {
const XV = "6.0.0", FITV = "0.11.0", U11V = "0.9.0", GLV = "0.19.0";
const TM = { closedIds: new Set(), arm: null, ctx: null, refused: new Map(), list: null, presets: [], missions: [], canWrite: false, err: null, panes: new Map(), prev: new Map(), busy: false, cmd: "", args: "", showNew: false, slQ: "",
  // the launcher's Mission and folder: the Mission the captain came from (?mission=), else the last one used
  mission: store.get("crew.term.mission", ""), cwd: store.get("crew.term.cwd", ""), pathPicker: false, picking: false, assign: null, tab: store.get("crew.chat.tab", "chat") };
window.crewTerminals = TM;
const getJ = async (u) => { const r = await fetch(u); const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { code: j.code, body: j }); return j; };
const sendJ = (method) => async (u, b) => { const r = await fetch(u, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(b ?? {}) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status, code: j.code }); return j; };
const postJ = sendJ("POST"), patchJ = sendJ("PATCH");
const STATE = { working: ["run", () => T("Working", "執行中")], waiting: ["human", () => T("Waiting for you", "等你")], done: ["ok", () => T("Done", "完成")], exited: ["bad", () => T("Exited", "已結束")] };
const badge = (t) => { const [c, l] = STATE[t.state] || STATE.working; const code = t.state === "exited" ? (t.signal ? ` ${t.signal}` : t.exitCode != null ? ` ${t.exitCode}` : "") : "";
  return h("span", { class: `badge ${c}`, "data-term-state": t.state, title: t.ask || "" }, h("span", { class: "d" }), l() + code); };
const waiting = () => (TM.list || []).filter((t) => t.running && t.state === "waiting");
const cur = () => (S.route?.name === "terminals" ? S.route.arg : null);
const onPage = () => S.route?.name === "terminals";
// a terminal in a pane of the tab on screen (the tabs and panes below)
const onScreen = (id) => cur() === id || panesOf(curTab()?.root).some((p) => p.term === id);

// ---------- data ----------
async function load() {
  try { const j = await getJ("/api/terminals"); TM.err = null; TM.canWrite = !!j.canWrite; TM.presets = j.presets || []; TM.missions = Array.isArray(j.missions) ? j.missions : []; TM.pathPicker = !!j.pathPicker; TM.sandboxes = Array.isArray(j.sandboxes) ? j.sandboxes : []; apply(j.terminals || []); restarted(j.boot, j.restartEnded); }
  catch (e) { TM.err = String(e.message || e); if (TM.list === null) TM.list = []; }
  pickDefaults();
  redraw();
}
TM.load = load;
// ---------- Missions: a terminal belongs to one (docs/units/web-terminal.md, "Missions") ----------
// the launcher's Mission is one that takes terminals (active or paused); its folder one that Mission knows
const usable = (id) => TM.missions.find((m) => m.id === id && m.status !== "done") || null;
function pickDefaults() {
  if (!usable(TM.mission)) TM.mission = TM.missions.find((m) => m.status !== "done")?.id || "";
  const fs = usable(TM.mission)?.folders || [];
  if (!fs.some((f) => f.path === TM.cwd)) TM.cwd = fs[0]?.path || "";
}
const missionOf = (t) => (t?.mission && TM.missions.find((m) => m.id === t.mission)) || null;
// the Mission's lead agent is "Lead agent" (主 agent) wherever it is named; a sandbox pane is its Task and round
const labelOf = (t) => (t?.role === "lead" ? T("Lead agent", "主 agent") : t?.label || "");
TM.labelOf = labelOf;
const baseName = (p) => String(p || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "";
// the folder's name as its Mission lists it (a repository's owner/repo, a folder material's title), else the folder's own
const folderName = (t) => { const cwd = String(t?.cwd || t?.project?.path || ""), own = missionOf(t);
  for (const m of own ? [own, ...TM.missions] : TM.missions) for (const f of m.folders || []) if (f.path === cwd) return f.label;
  return baseName(cwd) || t?.project?.name || ""; };
// where a terminal is, in a line: its Mission (or Unfiled) and folder
const placeText = (t) => `${missionOf(t)?.title || T("Unfiled", "未歸檔")} · ${folderName(t)}`;
// a Mission's mark: its emoji or initial on a neutral tile (the Missions pages' own, public/missions.css)
const hueOf = (id) => { const n = parseInt(String(id).replace(/\D/g, ""), 10); return `ms-c${Number.isFinite(n) && n > 0 ? ((n - 1) % 6) + 1 : 1}`; };
const missionMark = (m, cls = "") => h("span", { class: `pmark ms-mark wt-mm ${hueOf(m.id)} ${cls}`.trim(), "aria-hidden": "true" }, m.emoji || (m.title || "?").trim().slice(0, 1).toUpperCase());
// the Mission the captain came from: #/terminals?mission=M-01 (a Mission page's "Open a terminal") presets the launcher
// once, opens it, and leaves the address
function cameFrom() {
  const q = new URLSearchParams(location.hash.split("?")[1] || ""), id = q.get("mission"); if (!id) return false;
  q.delete("mission"); const rest = q.toString(); history.replaceState(null, "", location.hash.split("?")[0] + (rest ? `?${rest}` : ""));
  const pick = () => { TM.mission = id; TM.cwd = ""; pickDefaults(); };
  if (usable(id)) { pick(); freshMissions().then((ch) => { if (ch) relaunchAny(); }); return true; }
  // a Mission made (or reopened) since this page read the list: read the Missions again, then open the launcher on it
  freshMissions().then(() => { if (!usable(id)) { toast(T(`${id} takes no terminals now (done, or gone)`, `${id} 現在不能開終端機（已完成或不存在）`)); return; } pick(); showLauncher(); });
  return false;
}
// the Missions and their folders, read again (a Mission or a folder material added since the page loaded): answers whether
// anything changed; the launcher's choice is kept when it still holds
let missionsAt = 0;
async function freshMissions(force = true) {
  if (!force && Date.now() - missionsAt < 3000) return false; missionsAt = Date.now();
  try { const j = await getJ("/api/terminals"), was = JSON.stringify(TM.missions); TM.missions = Array.isArray(j.missions) ? j.missions : []; TM.pathPicker = !!j.pathPicker; pickDefaults();
    return JSON.stringify(TM.missions) !== was; } catch { return false; }
}
// the launcher, drawn again where it is (over the panes, or the empty area's own); not while the captain types a command
function relaunchAny() { const a = document.activeElement, nw = document.querySelector(".wt-new"); if (!nw || (nw.contains(a) && a?.tagName === "INPUT")) return;
  relaunch(!!document.querySelector(".wt-launchpop .wt-new"), nw.contains(a) && a?.id ? `#${a.id}` : null); }
// open the launcher: over the panes when one is open, else the empty area's own (its Mission select focused)
function showLauncher() {
  if (!TM.canWrite || !onPage()) return;
  if (!document.querySelector("[data-term-detail]")) { relaunch(false, "#termMission"); return; }
  TM.showNew = true; TM.openIn = "tab"; TM.popIn = false; render(); document.getElementById("termCmd")?.focus();
}
// file a terminal under a Mission (PATCH): it runs on, and moves from Unfiled to that Mission's group
async function fileUnder(id, mid) {
  try { await patchJ(`/api/terminals/${encodeURIComponent(id)}`, { mission: mid }); TM.assign = null; const m = TM.missions.find((x) => x.id === mid);
    toast(T(`Filed under ${m?.title || mid}`, `已加到「${m?.title || mid}」`)); await load(); }
  catch (e) { toast(String(e.message || e)); }
}
// the launcher's "Choose folder…": Finder, on the Mac; what is picked joins the Mission's materials and is chosen
async function pickFolder(pop) {
  if (TM.picking || !usable(TM.mission)) return; TM.picking = true; relaunch(pop);
  try { const j = await postJ("/api/terminals/pick-folder", { mission: TM.mission });
    if (!j.cancelled && j.mission) { TM.missions = TM.missions.map((m) => (m.id === j.mission.id ? j.mission : m)); TM.cwd = j.folders?.[0] || TM.cwd; store.set("crew.term.cwd", TM.cwd);
      toast(T(`Added to the Mission's materials: ${baseName(TM.cwd)}`, `已加進任務目標的資料：${baseName(TM.cwd)}`)); } }
  catch (e) { toast(String(e.message || e)); }
  finally { TM.picking = false; relaunch(pop, "#termFolder"); }
}
// the launcher drawn again in place (a Mission or folder chosen): the command typed so far is TM.cmd, kept
function relaunch(pop, focus) { const old = document.querySelector(pop ? ".wt-launchpop .wt-new" : ".wt-void .wt-new"); if (!old) return; const nw = launcher(pop); old.replaceWith(nw); if (focus) nw.querySelector(focus)?.focus(); }
function apply(list) {
  // "waiting for you": a toast here, a system notification when the page is in the background (the captain allowed it)
  for (const t of list) {
    const was = TM.prev.get(t.id);
    // not for a terminal on screen: a pane of this tab, or of the Mission page's dock
    if (was && was !== "waiting" && t.state === "waiting" && t.running && !(((onPage() && onScreen(t.id)) || (!onPage() && TM.dockIds?.has(t.id) && /^#\/mission\//.test(location.hash))) && !document.hidden)) {
      const msg = T(`${labelOf(t)} (${placeText(t)}) is waiting for you${t.ask ? `: ${t.ask}` : ""}`, `${placeText(t)} 的 ${labelOf(t)} 在等你${t.ask ? `：${t.ask}` : ""}`);
      toast(msg);
      try { if (document.hidden && window.Notification?.permission === "granted") new Notification("Crew Studio", { body: msg, tag: `term-${t.id}` }); } catch {}
    }
    TM.prev.set(t.id, t.state);
  }
  // a terminal this page closed stays off it, even on a list read before its process ended
  TM.list = TM.closedIds.size ? list.filter((t) => !TM.closedIds.has(t.id)) : list; seeRunning();
}
// Studio restarted since this window last saw it (a PTY cannot outlive Studio): the terminals that were running when
// this window last loaded the list, and are not running now, leave its tabs, and the page says once how many, rather
// than drawing a dead tab. A terminal that had already ended (an agent kept for Send for review) keeps its tab. What the
// window saw is its own (sessionStorage, which a reload of the same window keeps), so every open window cleans its own
// tabs; a new window starts from the last one any window saw (localStorage). A reload of the same run says nothing.
const SEEN = "crew.term.seen";
function seenBefore() { for (const s of [() => sessionStorage, () => localStorage]) { try { const v = JSON.parse(s().getItem(SEEN) || "null"); if (v && typeof v.boot === "string" && Array.isArray(v.running)) return v; } catch {} } return null; }
// a terminal seen running on the page's live stream (started in another window, say) counts as seen in this run too;
// a live list never removes one (after a restart the stream's first list comes before the run is known)
function seeRunning() {
  if (!TM.boot) return; const ids = TM.list.filter((t) => t.running).map((t) => t.id); if (!ids.length) return;
  for (const s of [() => sessionStorage, () => localStorage]) { try { const v = JSON.parse(s().getItem(SEEN) || "null");
    if (v && v.boot === TM.boot && Array.isArray(v.running) && ids.some((id) => !v.running.includes(id))) s().setItem(SEEN, JSON.stringify({ boot: v.boot, running: [...new Set([...v.running, ...ids])] })); } catch {} }
}
function restarted(boot, ended = []) {
  if (!boot) return; const was = seenBefore(); TM.boot = boot;
  const now = JSON.stringify({ boot, running: TM.list.filter((t) => t.running).map((t) => t.id) });
  for (const s of [() => sessionStorage, () => localStorage]) { try { s().setItem(SEEN, now); } catch {} }
  if (!was || was.boot === boot) return;
  // only those Studio's stop ended (their records say so): one that had ended on its own, while no window looked, keeps its tab
  const byStop = new Set(Array.isArray(ended) ? ended : []);
  const died = new Set(was.running.filter((id) => byStop.has(id) && !TM.list.some((t) => t.id === id && t.running))); let n = 0;
  for (const tab of [...TM.lay.tabs]) for (const pn of panesOf(tab.root)) if (died.has(pn.term)) { n++; detachPane(tab, pn); }
  if (!n) return;
  TM.autoOpened = true; // the tabs were the captain's: none is opened in their place
  // an address that names a terminal the restart ended (the window reopened where it was) is replaced, or the page would
  // reveal that tab again; opening it from the list later is a new address, and works as ever
  if (died.has(cur())) { history.replaceState(null, "", "#/terminals"); S.route.arg = null; TM.lastArg = null; }
  toast(T(`${n === 1 ? "A terminal session" : `${n} terminal sessions`} ended when Studio restarted`, `${n} 個工作階段在 Studio 重啟時結束`));
}
let redrawT = null;
function redraw() {
  badgeNav(); drawTab();
  // once a terminal is shown, its list and header are patched in place: a full re-render waits while any field has the focus
  // (the command field, the terminal), and a state change, an exit or a review row must not wait for a blur (live bug)
  if (onPage()) { clearTimeout(redrawT); redrawT = setTimeout(() => (document.querySelector("[data-term-detail]") ? patchPage() : soft()), 0); }
}
// the page's stream carries the phone-safe list (a folder by its name only): on the Mac each terminal keeps the folder this
// page already read from GET /api/terminals, and a terminal it has not read yet makes it read the list again
window.liveListen?.("terminals", (m) => { try { const d = JSON.parse(m.data), had = new Map((TM.list || []).map((t) => [t.id, t])); let fresh = false;
  const list = (d.terminals || []).map((t) => { const o = had.get(t.id); if (!TM.canWrite) return t; if (!o) { fresh = true; return t; } return { ...t, cwd: o.cwd, project: { ...t.project, path: o.project?.path ?? t.project?.path } }; });
  apply(list); redraw(); if (fresh) load(); } catch {} });
window.liveListen?.("hello", () => load());
addEventListener("focus", () => { if (TM.list) load(); });

// ---------- the sidebar's count and the Firstmate panel's tab ----------
function badgeNav() {
  const item = document.querySelector('.nav-item[data-view="terminals"]'); if (!item) return;
  let b = item.querySelector("#navTerms"); const n = waiting().length;
  if (!b) { b = h("span", { class: "count attn", id: "navTerms" }); item.append(b); }
  b.hidden = !n; b.textContent = n ? String(n) : ""; b.title = T(`${n} terminals waiting for you`, `${n} 個終端機在等你`);
}
function drawTab() {
  const chat = document.getElementById("chat"), head = chat?.querySelector(".chat-head"); if (!head) return;
  let bar = chat.querySelector(".chat-tabs"), pane = document.getElementById("chatTerms");
  if (!bar) {
    bar = h("div", { class: "chat-tabs", role: "tablist", "aria-label": T("Firstmate panel", "Firstmate 面板") });
    pane = h("div", { id: "chatTerms", class: "chat-terms", role: "tabpanel" });
    head.after(bar); bar.after(pane);
  }
  const tab = (id, label) => h("button", { type: "button", role: "tab", "data-chat-tab": id, "aria-selected": String(TM.tab === id), onclick: () => { TM.tab = id; store.set("crew.chat.tab", id); drawTab(); if (id === "terms") load(); } }, label);
  const n = waiting().length;
  bar.replaceChildren(tab("chat", T("Chat", "對話")), tab("terms", h("span", {}, T("Terminals", "終端機"), n ? h("span", { class: "count attn" }, String(n)) : null)));
  chat.classList.toggle("show-terms", TM.tab === "terms");
  pane.hidden = TM.tab !== "terms";
  if (TM.tab !== "terms") return;
  const rows = (TM.list || []).map((t) => h("a", { class: "ct-row", href: `#/terminals/${encodeURIComponent(t.id)}`, "data-term-row": t.id },
    h("span", { class: "ct-name" }, labelOf(t), h("span", { class: "faint" }, ` · ${placeText(t)}`)), badge(t), t.ask ? h("span", { class: "ct-ask" }, t.ask) : null));
  pane.replaceChildren(
    h("div", { class: "ct-head" }, h("b", {}, T("Terminals", "終端機")), h("a", { class: "btn sm", href: "#/terminals" }, TM.canWrite ? T("Open · new", "開啟 · 新增") : T("Open", "開啟"))),
    rows.length ? h("div", { class: "ct-list" }, rows) : h("p", { class: "faint" }, TM.canWrite ? T("No terminals yet. Start an agent from the Terminals page.", "還沒有終端機。到「終端機」頁啟動一個 agent。") : T("No terminals running.", "沒有執行中的終端機。")),
    TM.canWrite ? "" : h("p", { class: "faint ct-ro" }, T("View only on this device.", "此裝置只能檢視。")));
}

// ---------- xterm, loaded on first use ----------
let xtermP = null;
function xterm() {
  if (window.Terminal && window.FitAddon) return Promise.resolve();
  if (xtermP) return xtermP;
  const add = (tag, attrs) => new Promise((res, rej) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.onload = res; e.onerror = () => rej(new Error(`${attrs.src || attrs.href} did not load`)); document.head.append(e); });
  xtermP = Promise.all([add("link", { rel: "stylesheet", href: `/vendor/xterm-${XV}.css` }), add("script", { src: `/vendor/xterm-${XV}.min.js` }).then(() => Promise.all([add("script", { src: `/vendor/xterm-addon-fit-${FITV}.min.js` }), add("script", { src: `/vendor/xterm-addon-unicode11-${U11V}.min.js` }).catch(() => {}) /* widths only: the terminal works without it */,
    add("script", { src: `/vendor/xterm-addon-webgl-${GLV}.min.js` }).catch(() => {}) /* the GPU renderer: without it the DOM renderer draws */]))]).catch((e) => { xtermP = null; throw e; });
  return xtermP;
}
const css = (n, d) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d;
const b64bytes = (s) => { const b = atob(s), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; };
// The font: the Mac's own monospace for text, then the Nerd Fonts a shell prompt is drawn for (powerlevel10k, starship,
// oh-my-posh: Powerline separators U+E0A0-E0D4 and icons up to U+F8FF, in the private use area), so those glyphs come from the font
// the captain installed for them instead of drawing as empty boxes. The browser falls back glyph by glyph: text keeps the
// first font that has it. Unicode 11 widths (its addon): an emoji takes the two cells a program that measures it counts,
// not one with the next character drawn over it. Chinese and Japanese last, before the generic monospace: the Mac's
// PingFang and Hiragino (Noto Sans CJK elsewhere), Traditional first; left to the browser's own pick, CJK came out small and
// thin in its two cells, with wide gaps between characters.
const TERM_FONT = ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "'MesloLGS NF'", "'MesloLGS Nerd Font'", "'Symbols Nerd Font Mono'", "'Symbols Nerd Font'",
  "'JetBrainsMono Nerd Font'", "'JetBrainsMono NF'", "'FiraCode Nerd Font'", "'Hack Nerd Font'", "'CaskaydiaCove Nerd Font'", "'Powerline Symbols'",
  "'PingFang TC'", "'PingFang SC'", "'Hiragino Sans'", "'Noto Sans Mono CJK TC'", "'Noto Sans CJK TC'", "monospace"].join(", ");
function unicode11(term) {
  try { if (!window.Unicode11Addon || !term.unicode) return; term.loadAddon(new window.Unicode11Addon.Unicode11Addon()); term.unicode.activeVersion = "11"; } catch {}
}
// The wheel through the scrollback: as far as the wheel or trackpad moved, a row per row height of pixels (xterm.js 5.5.0's
// way). 6.0.0's scrollbar reads the deprecated wheelDelta instead, a fixed step per event whatever the distance, so a
// trackpad flick moved a line or two. In the capture phase, ahead of xterm, and only on the normal screen with no mouse
// reporting asked for: a full-screen program (vim, less, an agent's TUI) still gets the wheel from xterm as before.
function wheelRows(host, term) {
  let part = 0;
  host.addEventListener("wheel", (e) => {
    try {
      if (!e.deltaY || e.shiftKey || e.ctrlKey || term.buffer.active.type !== "normal" || term.modes.mouseTrackingMode !== "none") return;
      const rowPx = (term.element?.querySelector(".xterm-screen")?.clientHeight || 0) / term.rows; if (!(rowPx > 0)) return;
      part += e.deltaMode === 1 ? e.deltaY : e.deltaMode === 2 ? e.deltaY * term.rows : e.deltaY / rowPx;
      const n = Math.trunc(part); part -= n;
      if (n) term.scrollLines(n);
      e.preventDefault(); e.stopPropagation();
    } catch {}
  }, { capture: true, passive: false });
}
// The GPU renderer (xterm's WebGL addon). The DOM renderer lays every row out as spans: an agent's TUI repainting its screen
// 30-60 times a second kept the page's main thread half busy, and typing lagged behind it. The WebGL addon draws the same
// cells on one canvas. A page gets a few WebGL contexts (Chrome loses the oldest past 16), and the Terminals page may hold
// many terminals in its tabs: only a terminal on screen (its host in the page, with a size) holds one, at most GL_MAX at
// once. The others, one whose context was lost and one where WebGL is not to be had are drawn by the DOM renderer.
// Only where a GPU draws it: in software (no GPU, a blocklisted one; SwiftShader, llvmpipe) the canvas cost more than the
// DOM (measured: 780 ms of main thread a second against the DOM's 500, with long tasks), so there the DOM renderer stays.
const GL_MAX = 8; TM.gl = new Set();
const SOFT_GL = /swiftshader|llvmpipe|softpipe|software|basic render/i;
let gpuOk = null;
function gpu() {
  if (gpuOk !== null) return gpuOk;
  try { const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true }), info = gl?.getExtension("WEBGL_debug_renderer_info");
    gpuOk = !!gl && !SOFT_GL.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
    gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { gpuOk = false; }
  return gpuOk;
}
const allPanes = () => [...TM.panes.values(), ...TM.sbPanes.values()];
function glSync(p) {
  const want = !!(window.WebglAddon && p.term && !p.glOff && p.host.isConnected && p.host.clientWidth && gpu());
  if (want && !p.gl && TM.gl.size < GL_MAX) {
    try { const a = new window.WebglAddon.WebglAddon(); a.onContextLoss(() => { if (p.gl !== a) return; p.glOff = "lost"; glDrop(p); }); p.term.loadAddon(a); p.gl = a; TM.gl.add(p); refit(p); }
    catch { p.glOff = "failed"; p.gl = null; }
  } else if (!want && p.gl) glDrop(p);
}
/** back to the DOM renderer; the slot it frees goes to a terminal on screen that waits for one. The addon's dispose leaves
 *  its context to the garbage collector, and the browser counts it live until then: past 16 it evicted the oldest context,
 *  an idle terminal's on screen, which then fell back to the DOM for good. So the context is let go of here. */
function glDrop(p) {
  const a = p.gl; if (!a) return; p.gl = null; TM.gl.delete(p); const gl = a._renderer?._gl;
  try { a.dispose(); } catch {} try { gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch {} if (p.term) refit(p);
  for (const q of allPanes()) if (q !== p && !q.gl && TM.gl.size < GL_MAX) glSync(q);
}
const rendererOf = (p) => (p?.gl ? "webgl" : "dom");
TM.rendererOf = rendererOf;
// Dim text at AA on the GPU too (docs/units/web-terminal.md, "Colours"): the WebGL addon draws a dim cell at half opacity and
// no page CSS reaches its canvas, so as a program sets SGR 2 the cell's colour becomes its dim form (term-theme.js dimDrawn)
// and the dim flag comes off; SGR 22 or 0 (or another colour) brings back what the program asked for. xterm's own SGR runs
// first (its input handler, a private API of the pinned 6.0.0: anything of it missing, or a throw, and xterm handles SGR as
// ever). Inverse dim cells keep xterm's own dim. Both renderers draw what is in the buffer, so they agree.
// Which colours are such dim forms is kept per terminal ("colour|background|bold" of the cell as drawn -> the program's
// colour), so the attributes themselves say it: after a cursor save and restore (DECSC/DECRC) the next SGR still gives the
// program's colour back, and a theme switch draws every dim cell in the new theme's dim forms. A program's own truecolor that
// is exactly a dim form on the same background reads as dim.
const CM = 0x3000000, P16 = 0x1000000, P256 = 0x2000000, RGB = 0x3000000, BOLD = 0x8000000, INVERSE = 0x4000000, DIM = 0x8000000;
const COLOUR = CM | 0xffffff, BAKED_MAX = 4096;
let LOOK = null; // the theme and its dim forms now (retheme() reads them again)
const lookNow = () => (LOOK ||= window.crewTermTheme.themeFor(css("--term-surface", css("--surface-2", "#111111")), css("--text", "#dddddd"), css("--accent", "#6699ff")));
const side = (x) => { const m = x & CM; return m === RGB ? { mode: "rgb", v: x & 0xffffff } : m === P16 ? { mode: "p16", v: x & 0xff } : m === P256 ? { mode: "p256", v: x & 0xff } : { mode: "default", v: 0 }; };
const dimKey = (fg, bg) => `${fg & 0xffffff}|${bg & COLOUR}|${fg & BOLD ? 1 : 0}`;
/** the dim form of a program's colour on a background, as a cell's colour bits (RGB) */
const dimBits = (real, bg, bold, look) => RGB | parseInt(window.crewTermTheme.dimDrawn(side(real), side(bg), bold, look.theme, look.dim).slice(1), 16);
function dimAA(term) {
  const core = term._core, ih = core?._inputHandler, a0 = ih?._curAttrData;
  if (typeof ih?.charAttributes !== "function" || typeof ih._parser?.registerCsiHandler !== "function" || typeof a0?.fg !== "number" || typeof a0?.bg !== "number") return null;
  const baked = new Map(); let off = false;
  const remember = (fg, bg, real) => { baked.set(dimKey(fg, bg), real & COLOUR); if (baked.size > BAKED_MAX) baked.delete(baked.keys().next().value); };
  ih._parser.registerCsiHandler({ final: "m" }, (params) => {
    if (off) return false;
    try {
      const a = ih._curAttrData;
      if ((a.fg & CM) === RGB && !(a.bg & DIM)) { const real = baked.get(dimKey(a.fg, a.bg)); if (real !== undefined) { a.fg = (a.fg & ~COLOUR) | real; a.bg |= DIM; } }
      ih.charAttributes(params);
      if (a.bg & DIM && !(a.fg & INVERSE)) { const bg = a.bg & ~DIM, fg = (a.fg & ~COLOUR) | dimBits(a.fg, bg, !!(a.fg & BOLD), lookNow()); remember(fg, bg, a.fg); a.fg = fg; a.bg = bg; }
      return true;
    } catch { off = true; return false; } // xterm's own SGR runs next (SGR is idempotent: a second pass changes nothing)
  });
  /** the theme changed: every dim cell this hook drew (scrollback, both screens, the saved cursors, the pen) takes the new dim form */
  const retheme = (look) => {
    if (off || !baked.size) return;
    try {
      const next = new Map(), was = new Map(baked); baked.clear();
      for (const [k, real] of was) { const [, bg, bold] = k.split("|").map(Number), c = dimBits(real, bg, !!bold, look); next.set(k, c); baked.set(`${c & 0xffffff}|${bg}|${bold}`, real); }
      const fix = (fg, bg) => { if ((fg & CM) !== RGB) return fg; const c = next.get(dimKey(fg, bg)); return c === undefined ? fg : (fg & ~COLOUR) | c; };
      const buffers = core._bufferService?.buffers;
      for (const b of [buffers?.normal, buffers?.alt]) {
        if (!b) continue;
        for (let y = 0; y < b.lines.length; y++) { const d = b.lines.get(y)?._data; if (!d) continue; for (let i = 0; i + 2 < d.length; i += 3) d[i + 1] = fix(d[i + 1], d[i + 2]); }
        if (b.savedCurAttrData) b.savedCurAttrData.fg = fix(b.savedCurAttrData.fg, b.savedCurAttrData.bg);
      }
      ih._curAttrData.fg = fix(ih._curAttrData.fg, ih._curAttrData.bg);
      term.refresh(0, term.rows - 1);
    } catch { off = true; }
  };
  return { retheme, baked };
}
/** A terminal drawn into its host: fitted when the host's size changes, and on the GPU while on screen. */
function mount(p, term, fit) {
  term.open(p.host); p.term = term; p.fit = fit; unicode11(term); wheelRows(p.host, term); p.dim = dimAA(term);
  const sized = () => { try { glSync(p); if (p.term && p.host.isConnected && p.host.clientWidth) fit.fit(); } catch {} };
  try { p.ro = new ResizeObserver(sized); p.ro.observe(p.host); } catch {}
  sized();
}
// a renderer measures its cells itself (the canvas's font metrics are not the DOM's): fitted again once it has, a frame later
const refit = (p) => requestAnimationFrame(() => { try { if (p.term && p.host.isConnected && p.host.clientWidth) p.fit?.fit(); } catch {} });
/** the pane is done: its observer stops (a resize after this never loads an addon on a disposed terminal), its context goes */
function unmount(p) { try { p.ro?.disconnect(); } catch {} p.ro = null; glDrop(p); const t = p.term; p.term = null; p.dim = null; try { t?.dispose(); } catch {} }
function pane(t) {
  let p = TM.panes.get(t.id); if (p) return p;
  p = { host: h("div", { class: "wt-xterm", "data-term-host": t.id }), term: null, fit: null, queue: "", sending: Promise.resolve(), flushT: null, sizeT: null, err: null };
  TM.panes.set(t.id, p);
  xterm().then(() => {
    if (TM.panes.get(t.id) !== p) return; // closed (or restarted) while xterm loaded: nothing to draw into
    // colours that read (public/term-theme.js): the 16 ANSI colours and their dim forms at 4.5:1 on this background, and
    // xterm keeps any other colour a program asks for (256-colour, truecolor) at 4.5:1 too
    const TT = window.crewTermTheme, { theme, dim } = TT.themeFor(css("--term-surface", css("--surface-2", "#111111")), css("--text", "#dddddd"), css("--accent", "#6699ff"));
    p.dimEl = h("style", {}, TT.dimCss(`[data-term-host="${CSS.escape(t.id)}"]`, dim)); p.host.append(p.dimEl);
    // a right-click opens Studio's menu (ctxMenu) and copies what the captain selected, never a word it picked itself
    const term = new window.Terminal({ cursorBlink: TM.canWrite, disableStdin: !TM.canWrite, rightClickSelectsWord: false, scrollback: 5000, fontSize: 13, allowProposedApi: true, // term.unicode (Unicode 11 widths) is a proposed API
      fontFamily: TERM_FONT, theme, minimumContrastRatio: TT.AA });
    const fit = new window.FitAddon.FitAddon(); term.loadAddon(fit);
    if (TM.canWrite) {
      term.onData((d) => { p.queue += d; clearTimeout(p.flushT); p.flushT = setTimeout(() => flush(t.id, p), 8); });
      term.onResize(({ cols, rows }) => { clearTimeout(p.sizeT); p.sizeT = setTimeout(() => postJ(`/api/terminals/${t.id}/resize`, { cols, rows }).catch(() => {}), 120); });
    }
    mount(p, term, fit);
    // a phone watches: no input element at all, so a tap never opens a keyboard
    if (!TM.canWrite) p.host.querySelectorAll("textarea, input").forEach((e) => e.remove());
    // everything the shared stream brought for it so far, a tab drawn later or a pane unzoomed included
    const f = FEED.get(t.id); if (f) { if (f.trimmed) term.write(dropNote()); for (const c of f.log) term.write(c); }
    // never from the list search being typed in, nor from the launcher over the panes (opened from a Mission's page while
    // this terminal was still loading)
    // the Mission page's dock: the pane 開工 or a takeover just brought forward takes the keys once it is drawn
    if (TM.canWrite && !onPage() && TM.dockKeys === t.id && p.host.isConnected) { TM.dockKeys = null; term.focus(); }
    if (TM.canWrite && onPage() && focusPane()?.term === t.id && !sheetOpen() && !inField() && !(TM.showNew && document.querySelector(".wt-launchpop")) && !document.activeElement?.matches?.("[data-lt-q], [data-lt-fq], [data-sl-q]")) term.focus();
  }).catch((e) => { p.err = String(e.message || e); p.host.replaceChildren(h("p", { class: "faint" }, T(`The terminal view could not load: ${p.err}`, `終端機畫面無法載入：${p.err}`))); });
  return p;
}
// the theme changed (the sidebar's switch, or the system's while it follows the system): every terminal takes the new
// side's colours at once (warm paper or warm black, docs/units/web-terminal.md "Colours"), its scrollback kept
function retheme() {
  const TT = window.crewTermTheme; if (!TT) return;
  LOOK = null; const look = lookNow(), { theme, dim } = look;
  for (const [id, p] of [...TM.panes, ...TM.sbPanes]) { if (!p.term) continue; try { p.term.options.theme = theme; if (p.dimEl) p.dimEl.textContent = TT.dimCss(`[data-term-host="${CSS.escape(id)}"]`, dim); p.dim?.retheme(look); } catch {} }
}
try { new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] }); matchMedia("(prefers-color-scheme: dark)").addEventListener("change", retheme); } catch {}
// ---------- output: every pane's terminal on one stream (GET /api/terminals/mux) ----------
// A browser keeps at most six connections to Studio; one stream per pane would leave none for typing once five panes are
// open. The page holds one stream for all the terminals in its tabs, opened again when that set changes (each terminal
// replays, so nothing is lost), and closed for a terminal that leaves every tab.
const MUX = { es: null, key: "", retryT: null, retryMs: 3000 };
// Per terminal, what the stream has written (its log, bounded) and up to where (end, a position in its output). The stream
// carries every terminal in the tabs, drawn or not: a pane drawn later (another tab, after a reload, a pane unzoomed) is
// filled from the log. When the stream opens again (a pane added or closed), each terminal replays; one already shown up
// to some position gets only what follows, so a pane whose terminal stayed is never reset (its scrollback and selection stay).
const FEED = new Map(), LOG_CAP = 2 * 1024 * 1024;
TM.feed = FEED; TM.resets = 0; TM.gone = new Map();
const feedOf = (id) => { let f = FEED.get(id); if (!f) FEED.set(id, (f = { end: null, log: [], size: 0, trimmed: false, exited: false })); return f; };
const dropNote = (n) => `\x1b[2m${n ? T(`[earlier output dropped: ${n} bytes]`, `[較早的輸出已捨棄：${n} bytes]`) : T("[earlier output dropped]", "[較早的輸出已捨棄]")}\x1b[0m\r\n`;
function onOut(id, type, d) {
  const f = feedOf(id), term = TM.panes.get(id)?.term;
  const put = (c) => { f.log.push(c); f.size += c.length; while (f.size > LOG_CAP && f.log.length > 1) { f.size -= f.log.shift().length; f.trimmed = true; } term?.write(c); };
  const fresh = () => { const had = f.end !== null || f.log.length > 0; f.log = []; f.size = 0; f.trimmed = false; f.exited = false; f.end = null; if (term && had) { term.reset(); TM.resets++; } };
  if (type === "replay") {
    if (TM.gone.delete(id)) redraw();
    if (d.hidden === "remote-control") { fresh(); put(`\x1b[2m${T("Output is not shown on a phone once this terminal has shown a Claude Code session link. The state above stays live.", "這個終端機印過 Claude Code 的 session 連結，手機上就不再顯示輸出。上面的狀態照常更新。")}\x1b[0m\r\n`); return; }
    if (d.b64 !== undefined && Number.isFinite(d.end)) {
      const bytes = b64bytes(d.b64), start = d.end - bytes.length;
      if (f.end !== null && f.end >= start && f.end <= d.end) { if (f.end < d.end) put(bytes.subarray(f.end - start)); f.end = d.end; return; }
      fresh(); if (d.dropped) put(dropNote(d.dropped)); put(bytes); f.end = d.end; return;
    }
    // a phone's text (the link removed) has no positions: drawn again
    fresh(); if (d.dropped) put(dropNote(d.dropped)); if (d.b64 !== undefined) put(b64bytes(d.b64)); else if (d.text) put(d.text); return;
  }
  if (type === "out") {
    if (d.b64 === undefined) { if (d.text) put(d.text); return; }
    let bytes = b64bytes(d.b64);
    if (Number.isFinite(d.end) && f.end !== null) { const start = d.end - bytes.length; if (d.end <= f.end) return; if (start < f.end) bytes = bytes.subarray(f.end - start); }
    put(bytes); if (Number.isFinite(d.end)) f.end = d.end; return;
  }
  if (type === "exit" && !f.exited) { f.exited = true; put(`\r\n\x1b[2m${T(`[process ended: ${d.signal || `exit ${d.exitCode}`}]`, `[程序已結束：${d.signal || `exit ${d.exitCode}`}]`)}\x1b[0m\r\n`); load(); }
}
// a terminal the server would not show on this stream (too many views of it): the pane says so, and the stream is asked
// for again after a while, sooner with the pane's Retry; a terminal that is gone leaves with the next list
function retryMux() { clearTimeout(MUX.retryT); MUX.retryT = null; try { MUX.es?.close(); } catch {} MUX.es = null; MUX.key = ""; muxSync(); }
function onGone(d) {
  if (d.code === "gone") { load(); return; }
  TM.gone.set(d.id, d.code); redraw();
  if (!MUX.retryT) { MUX.retryT = setTimeout(retryMux, MUX.retryMs); MUX.retryMs = Math.min(30000, MUX.retryMs * 2); }
}
function muxSync() {
  if (!TM.list || TM.err) return; // a list that did not load says nothing about which terminals are gone
  const listed = new Set(TM.list.map((t) => t.id)), want = [...new Set([...TM.lay.tabs.flatMap((tab) => panesOf(tab.root).map((p) => p.term)), ...TM.dockIds])].filter((id) => listed.has(id)).sort();
  sbSync();
  for (const id of [...TM.panes.keys()]) if (!want.includes(id)) closePane(id);
  for (const id of [...FEED.keys()]) if (!want.includes(id)) { FEED.delete(id); TM.gone.delete(id); }
  const key = want.join(","); if (key === MUX.key && (MUX.es || !key)) return;
  try { MUX.es?.close(); } catch {} MUX.es = null; MUX.key = key; if (!key) return;
  const es = new EventSource(`/api/terminals/mux?ids=${encodeURIComponent(key)}`); MUX.es = es;
  for (const type of ["replay", "out", "exit"]) es.addEventListener(type, (m) => { const d = JSON.parse(m.data); onOut(d.id, type, d); });
  es.addEventListener("gone", (m) => onGone(JSON.parse(m.data)));
  es.addEventListener("replay", () => { if (!TM.gone.size) MUX.retryMs = 3000; });
  es.addEventListener("meta", (m) => { const v = JSON.parse(m.data); const i = (TM.list || []).findIndex((x) => x.id === v.id); if (i >= 0) { const before = TM.list[i]; TM.list[i] = v; if (before.state !== v.state) redraw(); } });
}
TM.retryMux = retryMux;
TM.mux = MUX;
function flush(id, p) { const d = p.queue; p.queue = ""; if (!d) return; p.sending = p.sending.then(() => postJ(`/api/terminals/${id}/input`, { data: d }).catch((e) => toast(String(e.message || e)))); }
function closePane(id) { const p = TM.panes.get(id); if (!p) return; TM.panes.delete(id); unmount(p); }

// ---------- actions ----------
// where the popover's launch opens it: a tab of its own, or beside the focused pane (the inline launcher has no pane beside)
TM.openIn = "tab";
const placeOf = (pop) => (pop && TM.openIn !== "tab" ? { split: TM.openIn === "right" ? "row" : "col" } : {});
async function start(body, place = {}) {
  if (TM.busy) return; TM.busy = true; redraw();
  try { if (window.Notification?.permission === "default") Notification.requestPermission().catch?.(() => {}); } catch {}
  const size = (() => { const p = [...TM.panes.values()].find((x) => x.term); return p ? { cols: p.term.cols, rows: p.term.rows } : { cols: 120, rows: 32 }; })();
  try { const j = await postJ("/api/terminals", { ...size, ...body }), id = j.terminal.id; TM.showNew = false; if (body.mission) store.set("crew.term.mission", body.mission); await load();
    // beside the focused pane (a split), else in a tab of its own
    const tab = curTab(), pn = focusPane(tab);
    if (place.split && tab && pn) { const nw = leaf(id), sp = { t: "split", id: nid("s"), dir: place.split, a: pn, b: nw, ratio: 0.5 }, par = parentOf(tab.root, pn);
      if (!par) tab.root = sp; else if (par.a === pn) par.a = sp; else par.b = sp; tab.focus = nw.id; tab.zoom = null; saveLay(); }
    else openTab(id);
    redo(); }
  catch (e) { toast(String(e.message || e)); } finally { TM.busy = false; redraw(); }
}
async function termOp(id, op) {
  if (op === "review") { TM.refused.delete(id); redraw(); }
  try { const j = await postJ(`/api/terminals/${id}/${op}`, {}); if (op === "restart") { closePane(id); const w = where(id); if (w) { w.pn.term = j.terminal.id; saveLay(); } await load(); location.hash = `#/terminals/${encodeURIComponent(j.terminal.id)}`; return; }
    if (op === "review") { toast(T(`Sent for review as ${j.terminal.review.run}`, `已送審：${j.terminal.review.run}`)); await load(); location.hash = `#/run/${j.terminal.review.run}`; return; }
    if (op === "dismiss") { closePane(id); TM.list = (TM.list || []).filter((t) => t.id !== id); location.hash = "#/terminals"; } await load(); }
  catch (e) { const msg = String(e.message || e); toast(msg); if (op === "review") { TM.refused.set(id, msg); redraw(); }
    // Restart of an ended lead while another lead of its Mission runs: refused, and the running one is shown instead
    if (op === "restart" && e.code === "leadLive" && e.body?.live && (TM.list || []).some((t) => t.id === e.body.live)) { await load(); choose(e.body.live); } }
}

// ---------- tabs and panes (docs/units/web-terminal.md, "Tabs, panes and keys") ----------
// The page's layout: tabs, each a binary tree of splits whose leaves are panes, each pane one terminal (its own PTY). It is
// this viewer's own arrangement, kept in localStorage (a convenience: losing it loses no terminal). Closing a pane or a tab
// (the ⋯ menu) takes the terminal off the screen, never stops it; Close (the pane's ×, ⌘W, the right-click menu) stops it
// and takes it off the list. The keys follow the platform (public/term-keys.js).
const K = window.crewTermKeys;
const plat = () => K.platformOf(navigator);
// a Studio window: opened by `crew-studio launch` or the page's button (Chrome --app, ?window=studio, kept for this window),
// installed as an app, or fullscreen. There the browser keeps no chord for itself
const studioWindow = () => { try { if (sessionStorage.getItem("crew.studioWindow") === "1") return true; } catch {}
  return ["standalone", "window-controls-overlay", "fullscreen"].some((m) => matchMedia(`(display-mode: ${m})`).matches) || !!document.fullscreenElement; };
const inTab = () => !studioWindow();
const LAYOUT = "crew.term.layout";
TM.lay = (() => { try { const v = JSON.parse(localStorage.getItem(LAYOUT) || "null"); if (v && Array.isArray(v.tabs) && Number.isInteger(v.uid)) return v; } catch {} return { tabs: [], cur: 0, uid: 0 }; })();
TM.ui = { picker: null, help: false, naming: null, menu: false };
const saveLay = () => { try { localStorage.setItem(LAYOUT, JSON.stringify(TM.lay)); } catch {} };
const nid = (p) => `${p}${++TM.lay.uid}`;
const leaf = (term) => ({ t: "pane", id: nid("p"), term });
const panesOf = (n, out = []) => { if (!n) return out; if (n.t === "pane") out.push(n); else { panesOf(n.a, out); panesOf(n.b, out); } return out; };
const parentOf = (n, child) => (!n || n.t !== "split" ? null : n.a === child || n.b === child ? n : parentOf(n.a, child) || parentOf(n.b, child));
const curTab = () => TM.lay.tabs[TM.lay.cur] || null;
const focusPane = (tab = curTab()) => (tab ? panesOf(tab.root).find((p) => p.id === tab.focus) || panesOf(tab.root)[0] || null : null);
const termOf = (pn) => (pn && ((TM.list || []).find((t) => t.id === pn.term) || sbTermOf(pn.term))) || null;
const where = (termId) => { for (const [i, tab] of TM.lay.tabs.entries()) { const pn = panesOf(tab.root).find((p) => p.term === termId); if (pn) return { i, tab, pn }; } return null; };
function openTab(termId) { const pn = leaf(termId); TM.lay.tabs.push({ id: nid("t"), name: null, root: pn, focus: pn.id, zoom: null }); TM.lay.cur = TM.lay.tabs.length - 1; saveLay(); }
function reveal(termId) { const w = where(termId); if (!w) return openTab(termId); TM.lay.cur = w.i; w.tab.focus = w.pn.id; if (w.tab.zoom && w.tab.zoom !== w.pn.id) w.tab.zoom = null; saveLay(); }
function closeTab(i) { TM.lay.tabs.splice(i, 1); TM.lay.cur = Math.max(0, Math.min(i < TM.lay.cur ? TM.lay.cur - 1 : TM.lay.cur, TM.lay.tabs.length - 1)); saveLay(); }
/** The pane leaves the screen (its terminal keeps running); the last pane of a tab closes the tab, as in iTerm2. */
function detachPane(tab, pn) {
  const par = parentOf(tab.root, pn);
  if (!par) return closeTab(TM.lay.tabs.indexOf(tab));
  const sib = par.a === pn ? par.b : par.a, g = parentOf(tab.root, par);
  if (!g) tab.root = sib; else if (g.a === par) g.a = sib; else g.b = sib;
  if (tab.focus === pn.id) tab.focus = panesOf(sib)[0].id; if (tab.zoom === pn.id) tab.zoom = null; saveLay();
}
/** A terminal no longer listed (removed, or gone with a restart) leaves its pane. */
function reconcile() { const known = new Set([...(TM.list || []).map((t) => t.id), ...TM.sandboxes.map((x) => x.id)]); for (const tab of [...TM.lay.tabs]) for (const pn of panesOf(tab.root)) if (!known.has(pn.term)) detachPane(tab, pn); }
// the address names the focused terminal; replaced in place, so moving between panes does not add history or re-route
function syncHash() { const t = termOf(focusPane()), q = location.hash.split("?")[1], want = (t ? `#/terminals/${encodeURIComponent(t.id)}` : "#/terminals") + (q ? `?${q}` : "");
  if (location.hash !== want) { history.replaceState(null, "", want); if (S.route?.name === "terminals") S.route.arg = t?.id ?? null; } TM.lastArg = t?.id ?? null; }
// asked again on the next frame: a sheet opened in between (a double-click's rename) keeps its field's focus
const sheetOpen = () => TM.ui.picker || TM.ui.naming || TM.ui.help || TM.ui.menu;
// the terminal never takes the focus from the list toolbar's search the captain is typing in (public/list-tools.js)
// and the second ask (the next frame) never takes it from a field that got it in between (the launcher's command field
// that ⌥⌘N just focused, the list's search): only from nowhere, a button or another terminal
const inField = () => { const a = document.activeElement; return !!a && (/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) || a.isContentEditable) && !a.classList.contains("xterm-helper-textarea"); };
function focusTerm() { if (!TM.canWrite || sheetOpen() || document.activeElement?.matches?.("[data-lt-q], [data-lt-fq], [data-sl-q]")) return; const id = focusPane()?.term, go = () => { if (!sheetOpen()) TM.panes.get(id)?.term?.focus(); }; go(); requestAnimationFrame(() => { if (!inField()) go(); }); }
// after a ⋯ item: the keys go back to the terminal, unless what it did took them (a sheet, the launcher's field, a link)
function keysBack() { const a = document.activeElement; if (!a || a === document.body || !a.isConnected || a.closest?.(".wt-more")) focusTerm(); }
const redo = () => { TM.showNew = false; saveLay(); syncHash(); render(); focusTerm(); };
// a click in a pane moves the focus without rebuilding the page (xterm keeps its focus and selection)
function markFocus() { syncHash(); const tab = curTab(), t = termOf(focusPane(tab)), sec = document.querySelector("[data-term-detail]"); if (!tab || !t || !sec) return;
  sec.dataset.termDetail = t.id; document.querySelectorAll(".wt-pane").forEach((e) => e.classList.toggle("focus", e.dataset.pane === tab.focus)); patchPage(); }
// each move answers whether it did anything: one that has nothing to move to leaves the key to the shell (Alt+← is a word back)
function moveFocus(dir, swap = false) {
  const tab = curTab(); if (!tab || tab.zoom) return false;
  const els = [...document.querySelectorAll(".wt-stage .wt-pane")], me = els.find((e) => e.dataset.pane === tab.focus); if (!me) return false;
  const r = me.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; let best = null, bd = Infinity;
  for (const e of els) { if (e === me) continue; const o = e.getBoundingClientRect();
    const fits = dir === "h" ? o.right <= r.left + 4 : dir === "l" ? o.left >= r.right - 4 : dir === "k" ? o.bottom <= r.top + 4 : o.top >= r.bottom - 4; if (!fits) continue;
    const overlap = dir === "h" || dir === "l" ? o.top < r.bottom && o.bottom > r.top : o.left < r.right && o.right > r.left;
    const d = Math.hypot(o.left + o.width / 2 - cx, o.top + o.height / 2 - cy) + (overlap ? 0 : 10000); if (d < bd) { bd = d; best = e; } }
  if (!best) return false;
  const all = panesOf(tab.root), a = all.find((p) => p.id === tab.focus), b = all.find((p) => p.id === best.dataset.pane);
  if (swap) [a.term, b.term] = [b.term, a.term]; // the terminal moves, and the focus goes with it
  tab.focus = b.id; return true;
}
function cyclePane(d) { const tab = curTab(); if (!tab || tab.zoom) return false; const ps = panesOf(tab.root); if (ps.length < 2) return false;
  const i = ps.findIndex((p) => p.id === tab.focus); tab.focus = ps[(i + d + ps.length) % ps.length].id; return true; }
function resizeSplit(dir) {
  const tab = curTab(); if (!tab || tab.zoom) return false; const want = dir === "h" || dir === "l" ? "row" : "col";
  let node = focusPane(tab), s = null; for (;;) { const p = parentOf(tab.root, node); if (!p) break; if (p.dir === want) { s = p; break; } node = p; }
  if (!s) return false; const r = Math.min(0.85, Math.max(0.15, s.ratio + (dir === "l" || dir === "j" ? 0.05 : -0.05)));
  if (r === s.ratio) return false; s.ratio = r; return true;
}
// a new tab or split runs a login shell where the focused terminal runs (its Mission and folder), as a terminal app opens one
// in its folder; with none focused, in the launcher's Mission and folder; with neither, the launcher opens
const startShell = (split) => { const t = termOf(focusPane()), place = split ? { split } : {};
  if (t?.sandbox) return t.sandbox.worktree && usable(t.mission) ? start({ mission: t.mission, round: t.sandbox.run, preset: "shell" }, place) : run("launch");
  if (t) return start({ from: t.id, preset: "shell" }, place);
  if (usable(TM.mission) && TM.cwd) return start({ mission: TM.mission, cwd: TM.cwd, preset: "shell" }, place);
  return run("launch"); };
/** What a key (or a toolbar button) asks; false: not on this page (copy mode, workspaces), or nothing to do (one pane, no
 * such tab), so the key goes to the terminal. */
function run(act, arg) {
  const tab = curTab(), pn = focusPane(tab), n = TM.lay.tabs.length, t = termOf(pn);
  switch (act) {
    // the ⋯ menu, drawn in place; its first item takes the focus, so the arrows and Enter are the menu's while it is open
    case "menu": TM.ui.menu = !TM.ui.menu; menuSync(TM.ui.menu ? 0 : null); if (!TM.ui.menu) focusTerm(); return true;
    // with a pane open: the launcher as a popover over the panes, and again closes it; with none: the empty area's own
    // launcher, its command field focused
    case "launch": { if (!TM.canWrite) return false; if (!document.querySelector("[data-term-detail]")) { TM.showNew = false; document.getElementById("termCmd")?.focus(); return true; }
      TM.showNew = !TM.showNew; if (TM.showNew) { TM.openIn = "tab"; TM.popIn = false; } render(); if (TM.showNew) { document.getElementById("termCmd")?.focus(); freshMissions().then((ch) => { if (ch) relaunchAny(); }); } else focusTerm(); return true; }
    case "kill": if (!TM.canWrite || !t?.running || t.sandbox) return false; termOp(t.id, "kill"); return true;
    // Close (⌘W): it stops and leaves the list; one at work asks twice (closeTerm)
    // a sandbox round (the workflow's) or a view-only page: ⌘W only takes the pane off the layout, as it did before Close; the
    // key is always the page's while a pane is focused (in a Studio window the browser would close the whole window)
    case "close": if (!tab || !pn) return false; if (!TM.canWrite || !t || t.sandbox) { detachPane(tab, pn); break; }
      closeTerm(t, { at: document.querySelector(`[data-pane-head="${CSS.escape(t.id)}"] [data-pane-act="close"]`) }); return true;
    // a terminal from before Studio restarted has no command to run again here: start a new one
    case "restart": if (!TM.canWrite || !t || t.restored || t.sandbox) return false; termOp(t.id, "restart"); return true;
    case "dismiss": if (!TM.canWrite || !t || t.running || t.sandbox) return false; termOp(t.id, "dismiss"); return true;
    case "review": { const rv = TM.canWrite && t && !t.sandbox && !t.review && reviewState(t); if (!rv) return false; if (rv.why) toast(rv.why); else termOp(t.id, "review"); return true; }
    case "retry": if (!TM.gone.size) return false; retryMux(); return true;
    case "appWindow": if (!TM.canWrite) return false; openStudioWindow(); return true;
    case "takeover": if (!TM.canWrite || !t?.sandbox?.worktree) return false; takeover(t.sandbox); return true;
    case "closeTab": if (!tab) return false; closeTab(TM.lay.cur); break;
    case "newTab": if (!TM.canWrite) return false; startShell(null); return true;
    case "splitRight": case "splitDown": if (!TM.canWrite || !pn) return false; startShell(act === "splitRight" ? "row" : "col"); return true;
    case "tabN": if (arg - 1 >= n) return false; TM.lay.cur = arg - 1; break;
    case "nextTab": case "prevTab": if (n < 2) return false; TM.lay.cur = (TM.lay.cur + (act === "nextTab" ? 1 : -1) + n) % n; break;
    case "renameTab": if (!tab) return false; TM.ui.naming = { tab: tab.id }; break;
    case "focus": if (!moveFocus(arg)) return false; break;
    case "swap": if (!moveFocus(arg, true)) return false; break;
    case "nextPane": if (!cyclePane(arg)) return false; break;
    case "resize": if (!resizeSplit(arg)) return false; break;
    case "zoom": if (!tab || (!tab.zoom && panesOf(tab.root).length < 2)) return false; tab.zoom = tab.zoom ? null : pn?.id ?? null; break;
    case "closePane": if (!tab || !pn) return false; detachPane(tab, pn); break;
    case "clear": { const x = TM.panes.get(pn?.term)?.term || TM.sbPanes.get(pn?.term)?.term; if (!x) return false; x.clear(); return true; }
    case "goto": TM.ui.picker = { q: "", sel: 0 }; break;
    case "sidebar": setSide(!document.body.classList.contains("side-collapsed")); return true;
    case "help": TM.ui.help = !TM.ui.help; break;
    default: return false;
  }
  redo(); return true;
}
TM.run = run;
// the Mission page's Terminals section draws its rows with these (public/missions.js)
Object.assign(TM, { markEl: (t) => markEl(t), stateText: (t) => stateText(t), folderName, branchOf: (t) => branchOf(t) });
const pickRows = () => { const q = (TM.ui.picker?.q || "").toLowerCase();
  return (TM.list || []).filter((t) => !q || `${labelOf(t)} ${t.label} ${missionOf(t)?.title || ""} ${folderName(t)} ${t.command}`.toLowerCase().includes(q)); };
const choose = (id) => { TM.ui.picker = null; reveal(id); redo(); };
// the keys: in the capture phase, ahead of xterm, so a chord that is Studio's never also reaches the shell; anything else
// (plain keys, Ctrl+C, an unmapped chord) is left alone and goes to the terminal or the field
addEventListener("keydown", (e) => {
  if (!onPage() || e.isComposing || !document.querySelector(".wt-full")) return;
  const ui = TM.ui, stop = () => { e.preventDefault(); e.stopPropagation(); };
  if (ui.naming) { if (e.key === "Escape") { stop(); ui.naming = null; redo(); }
    else if (e.key === "Enter") { stop(); const tab = TM.lay.tabs.find((x) => x.id === ui.naming.tab), v = document.getElementById("termName")?.value.trim(); if (tab) tab.name = v || null; ui.naming = null; redo(); } return; }
  if (ui.picker) { const list = pickRows();
    if (e.key === "Escape") { stop(); ui.picker = null; redo(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { stop(); ui.picker.sel = Math.max(0, Math.min(list.length - 1, ui.picker.sel + (e.key === "ArrowDown" ? 1 : -1))); render(); }
    else if (e.key === "Enter") { stop(); const r = list[ui.picker.sel]; if (r) choose(r.id); else { ui.picker = null; redo(); } }
    return; }
  const hit = K.lookup(e, plat(), inTab());
  if (ui.help) { if (e.key === "Escape" || hit?.act === "help") { stop(); ui.help = false; redo(); } return; }
  // the launcher's popover: Esc closes it and gives the keys back to the terminal
  if (TM.showNew && document.querySelector(".wt-launchpop")) {
    if (e.key === "Escape" && !hit) { stop(); TM.showNew = false; redo(); return; }
    if (e.key === "Tab") { const xs = [...document.querySelectorAll(".wt-launchpop :is(button, select, input):not([disabled])")], i = xs.indexOf(document.activeElement);
      if (xs.length && (i < 0 || (e.shiftKey && i === 0) || (!e.shiftKey && i === xs.length - 1))) { stop(); xs[e.shiftKey ? xs.length - 1 : 0].focus(); } return; }
  }
  // the open menu has the focus: arrows move through its items, Enter is the focused item's own, ? is the key table, Esc
  // gives the keys back to the terminal; a chord closes it and does what it says
  if (ui.menu && !document.activeElement?.closest?.(".wt-more")) menuClose(); // the focus left it (Tab): it closes
  if (ui.menu && !hit) {
    const xs = menuItemsOn(), i = xs.indexOf(document.activeElement);
    if (e.key === "Escape") { stop(); menuClose(true); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { stop(); xs[(i + (e.key === "ArrowDown" ? 1 : -1) + xs.length) % xs.length]?.focus(); }
    else if (e.key === "Home" || e.key === "End") { stop(); xs[e.key === "Home" ? 0 : xs.length - 1]?.focus(); }
    else if (e.key === "?") { stop(); menuClose(); run("help"); }
    return;
  }
  if (ui.menu && hit?.act !== "menu") menuClose();
  if (hit && run(hit.act, hit.arg)) stop();
}, true);
// A tab is its title and one dot: the state of what it shows (waiting first, then working, exited, done). Everything else a
// tab or a pane once carried as buttons (close, the pane's bar) is a key and an item of the ⋯ menu.
const RANK = ["waiting", "working", "exited", "done"];
// "waiting" also covers a shell or an agent idle at its own prompt: only one that asks (a question, a permission menu: its
// ask, reason "question") gets the ring and the tinted name, so the real "needs you" stands out among idle shells
const asking = (t) => !!t && t.running && t.state === "waiting" && (!!t.ask || t.reason === "question");
const stateText = (t) => { if (t.sandbox) return sbSays(t.sandbox); if (t.running && t.state === "waiting" && !asking(t)) return T("Idle at its prompt", "在提示字元閒置");
  const [, l] = STATE[t.state] || STATE.working; return l() + (t.state === "exited" ? (t.signal ? ` ${t.signal}` : t.exitCode != null ? ` ${t.exitCode}` : "") : ""); };
// ---------- the session list, the panes' headers and the status bar (docs/units/web-terminal.md, "The page") ----------
// Every terminal, grouped by Mission (the Unfiled ones, of no Mission, after them), each row with its folder and branch as
// small metadata; "waiting on you" first, the ended ones in no tab folded at the foot.
P.splitR ??= '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>';
P.splitD ??= '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 12h18"/>';
P.dots ??= '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>';
// a terminal's mark, read without colour too: working a filled dot, asking a dot in a ring, idle a plain grey dot, exited a
// hollow ring, done a check mark (the tabs' marks, .wt-dot)
const markOf = (t) => { const st = t.running || t.state !== "waiting" ? t.state : "done"; return st === "waiting" ? (asking(t) ? "waiting" : "idle") : st; };
const markEl = (t) => h("i", { class: `wt-dot ${markOf(t)}`, role: "img", "aria-label": stateText(t), title: stateText(t) });
const AGENT = { claude: ["✻", "Claude Code"], codex: ["◎", "Codex"], cursor: ["◇", "Cursor Agent"], aider: ["a", "aider"], opencode: ["o", "opencode"], gemini: ["✦", "Gemini CLI"], amp: ["≫", "Amp"], shell: ["$", "Shell"] };
const glyph = (t) => { if (t.kind === "sandbox") return h("span", { class: "wt-ag ag-sandbox", title: T("Workflow sandbox", "workflow 沙盒"), "aria-hidden": "true" }, icon("shield", "ic xs"));
  const a = AGENT[t.kind]; return h("span", { class: `wt-ag ag-${a ? t.kind : "custom"}`, title: a ? a[1] : T("Command", "指令"), "aria-hidden": "true" }, a ? a[0] : "▸"); };
const gitOf = (t) => t.git?.end || t.git?.start || null;
// the branch, or a detached head's short id; null outside a git checkout
const branchOf = (t) => { const g = gitOf(t); return !g ? null : g.branch || (g.head ? String(g.head).slice(0, 7) : null); };
const ageOf = (iso) => { const ms = Date.now() - Date.parse(iso || ""); if (!(ms >= 0)) return ""; const m = Math.floor(ms / 60000);
  return m < 1 ? T("now", "剛剛") : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`; };
// the pull request of a checkout's branch, when Studio follows one (GET /api/prs: the Pull requests page's own list, the
// server's last read of GitHub; nothing is asked of GitHub here): its number and what it waits for, in that page's words
TM.prs = null; TM.prsAt = 0;
async function loadPrs(force = false) {
  if (!force && Date.now() - TM.prsAt < 60000) return; TM.prsAt = Date.now();
  try { const r = await fetch("/api/prs"); if (!r.ok) return; const j = await r.json(); TM.prs = [...(j.rows || []), ...(j.merged || [])]; if (onPage()) redraw(); else if (/^#\/mission\//.test(location.hash)) TM.dockSoft?.(); } catch {}
}
// on a Mission page only while its PR popover is open and a PR there has no branch of its own (TM.needPrs)
window.liveListen?.("prs", () => { if (onPage() || (/^#\/mission\//.test(location.hash) && TM.needPrs?.())) loadPrs(true); });
// the Mission page reads the same: a terminal's mark and words, and the pull request list (its PR popover's branches)
TM.markEl = markEl; TM.stateText = stateText; TM.asking = asking; TM.loadPrs = loadPrs;
const prOf = (t, branch) => (!branch || !TM.prs ? null : TM.prs.find((r) => !!t.project?.id && r.project?.id === t.project.id && r.headRef === branch) || null);
function prChip(r) {
  const V = window.crewPrView, open = !!r.next, word = open ? V?.nextWord?.(r.next) || "" : r.tab === "live" ? T("Live", "已上線") : T("Merged", "已合併");
  const tone = open ? V?.tone?.(r.next.kind) || "" : r.tab === "live" ? "ok" : "";
  return h("a", { class: `wt-prchip ${tone}`.trim(), href: `#/prs?pr=${encodeURIComponent(r.id)}`, "data-sl-pr": r.id, title: `${r.id} · ${r.title || ""}${word ? `\n${word}` : ""}` },
    `#${r.number ?? String(r.id).split("#")[1] ?? ""}`, word ? h("span", {}, ` ${word}`) : null);
}
// a row of the list opens its terminal as Go to does (its tab, or a new one), and the keys go to it; a modified click is the browser's
const openRow = (t) => (e) => { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); choose(t.id); };
// the list's search: free words over a terminal's name, id, Mission, folder, command, branch and question; state:…,
// mission:… (its title or id; "unfiled" for none) and repo:… / folder:… (the folder's name) filter as the old list's facets
// did (the value matches from its start, in either Chinese script)
const STATE_WORDS = { working: ["working", "執行中"], waiting: ["waiting for you", "等你"], idle: ["idle", "閒置"], done: ["done", "完成", "ended", "已結束"], exited: ["exited", "已結束", "ended"] };
const UNFILED_WORDS = ["unfiled", "未歸檔", "none"];
function matches(t, q) {
  const LT = window.crewListTools; if (!q.trim() || !LT) return true;
  const { free, tok } = LT.parse(q, ["state", "mission", "repo", "folder"]), n = LT.norm, m = markOf(t), ms = missionOf(t), fld = folderName(t);
  const hay = n([labelOf(t), t.label, t.id, ms?.title, ms?.id, fld, baseName(t.cwd), t.command, branchOf(t), t.ask].filter(Boolean).join("\n"));
  const st = [t.state, m, ...(STATE_WORDS[m] || []), ...(STATE_WORDS[t.state] || [])].map(n);
  const mis = (ms ? [ms.title, ms.id] : UNFILED_WORDS).map(n), where = [fld, baseName(t.cwd), fld.split("/").pop()].filter(Boolean).map(n);
  return free.every((w) => hay.includes(w)) && (tok.state || []).every((w) => st.some((v) => v.startsWith(w))) && (tok.mission || []).every((w) => mis.some((v) => v.startsWith(w)))
    && [...(tok.repo || []), ...(tok.folder || [])].every((w) => where.some((v) => v.startsWith(w)));
}
// the ended terminals in no tab fold into one group at the foot of the list (open or folded, this browser's choice), so a
// long tail of ended shells never buries the live ones; one in a tab stays with its Mission, dimmed with its mark
const ENDK = "crew.term.ended";
TM.showEnded = (() => { try { return localStorage.getItem(ENDK) === "1"; } catch { return false; } })();
// "File under a Mission…" on an Unfiled row: the Missions that take terminals, each a button; Esc or a click elsewhere closes
function assignPop(t) {
  const ms = TM.missions.filter((m) => m.status !== "done");
  const close = () => { TM.assign = null; patchList(); document.querySelector(`[data-sl-assign="${CSS.escape(t.id)}"]`)?.focus(); };
  return h("div", { class: "wt-assign-pop", role: "menu", tabindex: "-1", "data-sl-assign-pop": t.id, "aria-label": T(`File ${t.label} under a Mission`, `把 ${t.label} 歸到任務目標`),
    onclick: (e) => e.stopPropagation(),
    onkeydown: (e) => { const xs = [...e.currentTarget.querySelectorAll("[role=menuitem]:not([disabled])")], i = xs.indexOf(document.activeElement);
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && xs.length) { e.preventDefault(); xs[(i + (e.key === "ArrowDown" ? 1 : -1) + xs.length) % xs.length]?.focus(); } } },
    h("div", { class: "wt-assign-h" }, T(`File “${t.label}” under which Mission?`, `「${t.label}」歸到哪個任務目標？`)),
    // only a Mission that knows this terminal's folder takes it (the server checks it again); the others say why
    ms.length ? ms.map((m) => { const knows = (m.folders || []).some((f) => f.path === t.cwd);
      return h("button", { type: "button", role: "menuitem", class: "wt-assign-m", "data-sl-assign-to": m.id, disabled: knows ? null : true,
        title: knows ? m.title : T(`${m.title} does not know ${folderName(t)}: add the folder to its materials first`, `${m.title} 還不認得 ${folderName(t)}：先把資料夾加到它的資料`), onclick: () => fileUnder(t.id, m.id) },
        missionMark(m), h("span", {}, m.title), knows ? null : h("small", { class: "wt-assign-no" }, T("not its folder", "不是它的資料夾"))); })
      : h("p", { class: "faint" }, T("No Mission yet. ", "還沒有任務目標。"), h("a", { href: "#/missions" }, T("Start one", "建立一個"))),
    h("p", { class: "faint wt-assign-f" }, T("It keeps running; it only moves from Unfiled to that Mission.", "terminal 照常執行，只是從「未歸檔」搬到任務目標底下。")));
}
addEventListener("pointerdown", (e) => { if (TM.assign && !e.target.closest?.("[data-sl-assign-pop], [data-sl-assign]")) { TM.assign = null; patchList(); } }, true);
function sessionBody(ft) {
  const all = TM.list || [], q = TM.slQ || "", list = all.filter((t) => matches(t, q)), tabNo = new Map(), shown = new Set(panesOf(curTab()?.root).map((pn) => pn.term));
  TM.lay.tabs.forEach((x, i) => panesOf(x.root).forEach((pn) => { if (!tabNo.has(pn.term)) tabNo.set(pn.term, i + 1); }));
  const right = (t) => (t.sandbox && !(tabNo.has(t.id) && !shown.has(t.id)) ? h("span", { class: "wt-sr", title: sbSays(t.sandbox) }, t.sandbox.live ? T(`round ${t.sandbox.round}`, `第 ${t.sandbox.round} 輪`) : sbSays(t.sandbox)) : tabNo.has(t.id) && !shown.has(t.id) ? h("span", { class: "wt-tabno", title: T(`In tab ${tabNo.get(t.id)}`, `在第 ${tabNo.get(t.id)} 個分頁`) }, String(tabNo.get(t.id)))
    : h("span", { class: "wt-sr" }, t.running ? (tabNo.has(t.id) ? ageOf(t.startedAt) : T("not shown", "未顯示")) : stateText(t)));
  // a row is a block, not a link: its link is the top line (the keyboard's stop; Enter opens), and the line under it holds the
  // folder and branch (an Unfiled row's "File under a Mission…" too), the one under that the pull request's own link, so no
  // link sits in another; a click anywhere on the row but those opens
  const row = (t, withMission) => { const b = branchOf(t), pr = prOf(t, gitOf(t)?.branch), fld = folderName(t), unf = !missionOf(t) && TM.canWrite && t.role !== "lead";
    return h("div", { class: `wt-srow${unf ? " unf" : ""}${ft?.id === t.id ? " cur" : ""}${tabNo.has(t.id) ? "" : " off"}${t.running ? "" : " ended"}${asking(t) ? " asks" : ""}`, "data-sl-row": t.id,
      onclick: (e) => { if (e.target.closest?.(".wt-prchip, .wt-assign, .wt-assign-pop")) return; openRow(t)(e); } },
      h("a", { class: "wt-slink", href: `#/terminals/${encodeURIComponent(t.id)}`, "data-term-row": t.id, "aria-current": ft?.id === t.id ? "true" : null,
        title: `${labelOf(t)} · ${stateText(t)}${tabNo.has(t.id) ? "" : T(" · in no tab", " · 沒在分頁裡")}\n${t.cwd || ""}${b ? ` · ${b}` : ""}\n${t.command}` },
        markEl(t), glyph(t), h("span", { class: "wt-st" }, labelOf(t)), right(t)),
      unf ? h("button", { type: "button", class: "wt-assign", "data-sl-assign": t.id, "aria-expanded": String(TM.assign === t.id), "aria-label": T(`File ${t.label} under a Mission…`, `把 ${t.label} 加到任務目標…`), title: T("File this terminal under a Mission", "把這個 terminal 歸到一個任務目標"),
        onclick: (e) => { e.stopPropagation(); TM.assign = TM.assign === t.id ? null : t.id; patchList(); if (TM.assign) (document.querySelector("[data-sl-assign-pop] [role=menuitem]:not([disabled])") || document.querySelector("[data-sl-assign-pop]"))?.focus(); } }, T("File under…", "加到任務目標…")) : null,
      h("div", { class: "wt-smeta", "data-sl-branch": b ?? "", "data-sl-folder": fld },
        fld ? h("span", { class: "wt-sf", title: t.cwd || "" }, fld) : null,
        b ? [fld ? h("span", { class: "wt-sdot", "aria-hidden": "true" }, "·") : null, icon("branch", "ic xs"), h("span", { class: "wt-sb", title: b }, b)] : null,
        t.restored ? h("span", { class: "wt-srest", "data-term-row-restored": t.id }, T(t.stopped ? "stopped by Studio's restart" : "before the restart", t.stopped ? "Studio 重啟時停掉" : "重啟前")) : null),
      unf && TM.assign === t.id ? assignPop(t) : null,
      // the line under it: the Mission (in the Ended group, which mixes Missions) and the pull request's chip
      withMission || pr ? h("div", { class: "wt-smeta wt-spr" }, withMission ? h("span", { class: "wt-sproj-n", "data-sl-row-mission": t.mission || "" }, missionOf(t)?.title || T("Unfiled", "未歸檔")) : null, pr ? prChip(pr) : null) : null); };
  const asks = list.filter(asking);
  const needs = asks.length ? h("div", { class: "wt-needs", "data-sl-needs": String(asks.length) },
    h("div", { class: "wt-sgrp" }, h("i", { class: "wt-dot waiting", "aria-hidden": "true" }), T(`Waiting on you · ${asks.length}`, `等你處理 · ${asks.length}`)),
    asks.map((t) => h("a", { class: "wt-nrow", href: `#/terminals/${encodeURIComponent(t.id)}`, "data-sl-ask": t.id, title: t.ask || "", onclick: openRow(t) },
      glyph(t), h("b", {}, `${missionOf(t)?.title || T("Unfiled", "未歸檔")} · ${labelOf(t)}`), h("span", { class: "wt-q" }, t.ask || T("Waiting for your answer", "等你回覆"))))) : null;
  // a search shows every match where it belongs; without one, the ended terminals in no tab are the folded group
  const folds = (t) => !q.trim() && !t.running && !tabNo.has(t.id), main = list.filter((t) => !folds(t)), ended = list.filter(folds);
  // a group per Mission, in the Missions' own order (active, paused, done; the latest first), its terminals the latest first;
  // a terminal of no Mission (or of one that is gone) is Unfiled
  const recent = (a, b) => String(b.startedAt || "").localeCompare(String(a.startedAt || ""));
  const groups = new Map(), unfiled = [];
  for (const t of main) { const m = missionOf(t); if (!m) { unfiled.push(t); continue; } if (!groups.has(m.id)) groups.set(m.id, []); groups.get(m.id).push(t); }
  // a Mission's workflow Tasks (read-only sandbox panes), shown with it whatever their state, as the search allows
  const sbOf = new Map();
  for (const sb of TM.sandboxes) { const t = sbTerm(sb); if (!missionOf(t) || !matches(t, q)) continue; if (!sbOf.has(sb.mission)) sbOf.set(sb.mission, []); sbOf.get(sb.mission).push(t); }
  const sbRow = (t) => { const sb = t.sandbox;
    return h("div", { class: `wt-srow wt-sbrow${ft?.id === t.id ? " cur" : ""}${tabNo.has(t.id) ? "" : " off"}${t.running ? "" : " ended"}`, "data-sl-row": t.id, "data-sl-sandbox": sb.run, onclick: (e) => { if (e.target.closest?.(".wt-prchip")) return; openRow(t)(e); } },
      h("a", { class: "wt-slink", href: `#/terminals/${encodeURIComponent(t.id)}`, "data-term-row": t.id, "aria-current": ft?.id === t.id ? "true" : null, title: `${labelOf(t)} · ${roWord()} · ${sbSays(sb)}\n${sb.worktree || ""}` },
        markEl(t), glyph(t), h("span", { class: "wt-st" }, labelOf(t), h("span", { class: "wt-rotag" }, ` · ${roWord()}`)), right(t)),
      h("div", { class: "wt-smeta", "data-sl-branch": branchOf(t) ?? "" }, sb.pr ? h("span", { class: "wt-sf", title: sb.pr }, sb.pr) : null,
        branchOf(t) ? [sb.pr ? h("span", { class: "wt-sdot", "aria-hidden": "true" }, "·") : null, icon("branch", "ic xs"), h("span", { class: "wt-sb", title: branchOf(t) }, branchOf(t))] : null)); };
  // in a Mission's group: its lead agent first (主 agent), then its sandbox panes, then its other terminals
  const mids = TM.missions.filter((m) => groups.has(m.id) || sbOf.has(m.id));
  const mgroups = mids.map((m) => { const ts = (groups.get(m.id) || []).sort(recent), leads = ts.filter((t) => t.role === "lead"), rest = ts.filter((t) => t.role !== "lead"), sbs = sbOf.get(m.id) || [];
    return h("div", { class: "wt-mgrp", "data-sl-mission": m.id },
      h("div", { class: "wt-mh" }, missionMark(m), h("span", { class: "wt-mt", title: m.title }, m.title), m.status === "done" ? h("span", { class: "badge ok wt-mdone", "data-sl-mission-done": m.id, title: T("This Mission is done: its terminals run on until you stop them", "這個任務目標已完成：它的 terminal 照常執行，直到你停掉") }, T("Done", "已完成")) : null, h("span", { class: "faint wt-mn" }, `· ${ts.length + sbs.length}`),
        h("a", { class: "wt-mgo", href: `#/mission/${encodeURIComponent(m.id)}`, "data-sl-mission-link": m.id, title: T(`Open the Mission: ${m.title}`, `打開任務目標：${m.title}`) }, T("Mission", "任務目標"), icon("chev", "ic xs"))),
      leads.map((t) => row(t)), sbs.map(sbRow), rest.length && (leads.length || sbs.length) ? h("div", { class: "wt-sother" }, T("Other terminals", "其他 terminal")) : null, rest.map((t) => row(t))); });
  const unf = unfiled.length ? h("div", { class: "wt-unf", "data-sl-unfiled": String(unfiled.length) },
    h("div", { class: "wt-uh" }, icon("box", "ic sm"), T(`Unfiled · ${unfiled.length}`, `未歸檔 · ${unfiled.length}`)),
    unfiled.sort(recent).map((t) => row(t))) : null;
  const endGroup = ended.length ? h("div", { class: "wt-sended", "data-sl-ended-group": String(ended.length) },
    h("button", { type: "button", class: "wt-sgrp wt-sended-t", "data-sl-ended": "1", "aria-expanded": String(TM.showEnded),
      onclick: (e) => { e.stopPropagation(); TM.showEnded = !TM.showEnded; try { localStorage.setItem(ENDK, TM.showEnded ? "1" : "0"); } catch {} patchList(); } },
      h("span", { class: "wt-chev", "aria-hidden": "true" }, TM.showEnded ? "▾" : "▸"), T(`Ended · ${ended.length}`, `已結束 · ${ended.length}`)),
    TM.showEnded ? ended.map((t) => row(t, true)) : null) : null;
  const none = !all.length ? h("p", { class: "faint wt-snone" }, T("No terminals yet.", "還沒有終端機。"))
    : !list.length ? h("p", { class: "faint wt-snone", "data-sl-nomatch": "1" }, T("No terminal matches.", "沒有符合的終端機。")) : null;
  return [needs, ...mgroups, unf, endGroup, none];
}
// the list's rows again, in place (the search box and the scroll stay)
function patchList() { const old = document.querySelector(".wt-sl-body"); if (!old) return; const nw = h("div", { class: "wt-sl-body" }, sessionBody(termOf(focusPane()))), top = old.scrollTop;
  old.replaceWith(nw); nw.scrollTop = top; }
function sessionList(ft) {
  const n = (TM.list || []).length, ended = (TM.list || []).filter((t) => !t.running).length, p = plat(), inT = inTab();
  // the search box: it filters the list as it is typed (state:, mission:, repo: or folder:); Enter opens the first match, Esc clears it
  const q = h("input", { type: "text", role: "searchbox", class: "wt-sl-q", "data-sl-q": "1", value: TM.slQ, autocomplete: "off", spellcheck: "false",
    "aria-label": T("Search terminals", "搜尋終端機"), placeholder: T("Search… state: mission: folder:", "搜尋…  state: mission: folder:"),
    title: T("Free words, or state:waiting, mission:<title>, repo:<name>, folder:<name>", "自由文字，或 state:waiting、mission:<任務目標>、repo:<名稱>、folder:<名稱>"),
    oninput: (e) => { if (!composing(e)) typed(e.target); },
    onkeydown: (e) => { if (composing(e)) return;
      if (e.key === "Escape" && TM.slQ) { e.preventDefault(); e.stopPropagation(); TM.slQ = ""; e.target.value = ""; patchList(); }
      else if (e.key === "Enter" && TM.slQ.trim()) { const first = document.querySelector(".wt-sl-body [data-sl-row]")?.dataset.slRow; if (first) { e.preventDefault(); choose(first); } } } });
  // while an input method composes (compositionstart … compositionend) the list does not filter, and Enter and Esc are the
  // input method's (list-tools.js's guard): the committed text filters once, on compositionend
  let composingNow = false; const composing = (e) => e.isComposing || e.keyCode === 229 || composingNow;
  const typed = (el) => { TM.slQ = el.value; patchList(); };
  q.addEventListener("compositionstart", () => { composingNow = true; });
  q.addEventListener("compositionend", (e) => { composingNow = false; typed(e.target); });
  q.addEventListener("blur", () => { composingNow = false; });
  return h("aside", { class: "wt-sl", "aria-label": T("Terminal sessions", "終端機 session") },
    h("div", { class: "wt-sl-h" }, h("h1", {}, T("Terminals", "終端機"), h("span", { class: "wt-sl-sub" }, T("by Mission", "依任務目標"))),
      h("button", { type: "button", class: "wt-tbtn", "data-sl-goto": "1", "aria-label": T("Go to any terminal", "跳到任一終端機"),
        title: `${T("Go to any terminal", "跳到任一終端機")} (${K.useNow("goto", p, inT)})`, onclick: () => run("goto") }, icon("search")),
      TM.canWrite ? h("button", { type: "button", class: "wt-tbtn", "data-sl-launch": "1", "aria-label": T("Launch an agent or a command", "啟動 agent 或指令"),
        title: `${T("Launch an agent or a command", "啟動 agent 或指令")} (${K.useNow("launch", p, inT)})`, onclick: () => run("launch") }, icon("plus")) : null),
    h("label", { class: "wt-sl-go" }, icon("search", "ic sm"), q),
    h("div", { class: "wt-sl-body" }, sessionBody(ft)),
    h("div", { class: "wt-sl-foot" }, T(`${n} session${n === 1 ? "" : "s"} · ${ended} ended`, `${n} 個 session · ${ended} 已結束`)));
}
// the list folds away and back (the strip's first button), in place: the terminals keep their focus and fit the new width
const LISTK = "crew.term.list";
TM.listOpen = (() => { try { return localStorage.getItem(LISTK) !== "0"; } catch { return true; } })();
function toggleList() { TM.listOpen = !TM.listOpen; try { localStorage.setItem(LISTK, TM.listOpen ? "1" : "0"); } catch {}
  document.querySelector(".wt-full")?.classList.toggle("no-list", !TM.listOpen); document.querySelector("[data-term-list]")?.setAttribute("aria-pressed", String(TM.listOpen)); }
const listButton = () => h("button", { type: "button", class: "wt-tbtn wt-ltog", "data-term-list": "1", "aria-pressed": String(TM.listOpen), "aria-label": T("Session list", "Session 列表"),
  title: T("Show / hide the session list", "顯示 / 隱藏 session 列表"), onclick: (e) => { e.stopPropagation(); toggleList(); focusTerm(); } }, icon("sidebar"));
// a pane's slim header: the agent, its name, its Mission (a chip that opens the Mission), where it runs (folder · branch), its
// state, and the pane's actions.
// Its buttons are split, zoom, ⋯ and × (Close: it stops the terminal and takes it off the list, and asks twice while the
// terminal works; view only, × only closes the pane). Stop and Remove stay in the ⋯ menu
function paneHead(t, n, tab) {
  if (t.sandbox) return sbHead(t, n, tab);
  const b = branchOf(t), p = plat(), inT = inTab(), many = panesOf(tab.root).length > 1;
  const act = (a, ic, en, zh) => { const key = K.useNow(a, p, inT);
    return h("button", { type: "button", class: "wt-pbtn", "data-pane-act": a, "aria-label": T(en, zh), title: key ? `${T(en, zh)} (${key})` : T(en, zh),
      onclick: (e) => { e.stopPropagation(); if (tab.focus !== n.id) { tab.focus = n.id; saveLay(); markFocus(); } run(a); if (a !== "menu") keysBack(); } }, icon(ic, "ic sm")); };
  const says = asking(t) && t.ask ? t.ask : stateText(t);
  return h("div", { class: "wt-ph", "data-pane-head": t.id },
    markEl(t), glyph(t), h("span", { class: "wt-pn" }, labelOf(t)),
    missionChip(t),
    h("span", { class: "wt-pw", title: t.cwd || "" }, folderName(t)),
    b ? h("span", { class: "wt-pb" }, h("span", { class: "wt-sdot", "aria-hidden": "true" }, "·"), icon("branch", "ic xs"), b) : null,
    h("span", { class: `wt-ps ${markOf(t)}`, title: says }, says),
    !t.running && TM.canWrite ? h("span", { class: "wt-pend", "data-pane-ended": t.id }, [!t.restored ? `${K.useNow("restart", plat(), inTab())} ${T("restart", "重新啟動")}` : null, `${K.useNow("dismiss", plat(), inTab())} ${T("remove", "移除")}`].filter(Boolean).join(" · ")) : null,
    tab.zoom === n.id ? h("span", { class: "wt-ptag" }, T("Zoomed", "已放大")) : null,
    h("span", { class: "wt-grow" }),
    h("span", { class: "wt-pa" },
      TM.canWrite ? act("splitRight", "splitR", "Split right", "向右分割") : null, TM.canWrite ? act("splitDown", "splitD", "Split down", "向下分割") : null,
      many || tab.zoom ? act("zoom", tab.zoom ? "collapse" : "expand", tab.zoom ? "Restore" : "Zoom", tab.zoom ? "還原" : "放大") : null,
      act("menu", "dots", "Terminal menu", "終端機選單"),
      TM.canWrite ? h("button", { type: "button", class: "wt-pbtn", "data-pane-act": "close", "aria-label": T(`Close ${labelOf(t)}`, `關閉 ${labelOf(t)}`),
        title: `${T("Close: stops it and takes it off the list", "關閉：停掉它並從列表移除")} (${K.useNow("close", p, inT)})`,
        onclick: (e) => { e.stopPropagation(); if (tab.focus !== n.id) { tab.focus = n.id; saveLay(); markFocus(); } closeTerm(t, { at: e.currentTarget }); } }, icon("x", "ic sm"))
        : act("closePane", "x", "Close pane (its terminal keeps running)", "關閉窗格（終端機照常執行）")));
}
// the pane's Mission: its mark and title, a link to its page; a terminal of no Mission says Unfiled
function missionChip(t) {
  const m = missionOf(t);
  if (!m) return h("span", { class: "wt-pm none", "data-pane-mission": "" }, T("Unfiled", "未歸檔"));
  return h("a", { class: "wt-pm", href: `#/mission/${encodeURIComponent(m.id)}`, "data-pane-mission": m.id, title: T(`Mission: ${m.title}`, `任務目標：${m.title}`),
    onclick: (e) => e.stopPropagation(), onmousedown: (e) => e.stopPropagation() }, missionMark(m), h("span", {}, m.title), m.status === "done" ? h("span", { class: "wt-pm-done" }, T(" · done", " · 已完成")) : null);
}
// the status bar: how many terminals are in each state, and the key table
function statusBar() {
  const c = { working: 0, waiting: 0, idle: 0, ended: 0 };
  for (const t of TM.list || []) { const m = markOf(t); if (m === "exited" || m === "done") c.ended++; else c[m] = (c[m] || 0) + 1; }
  const p = plat(), it = (k, mark, en, zh) => h("span", { "data-sb": k }, h("i", { class: `wt-dot ${mark}`, "aria-hidden": "true" }), T(en, zh));
  // the counts are the one live region, changed in place (patchChrome); the rest of the bar never changes under a reader
  return h("div", { class: "wt-sbar" },
    h("span", { class: "wt-sb-counts", "aria-live": "polite", "data-term-counts": `${c.working} ${c.waiting} ${c.idle} ${c.ended}` },
      it("working", "working", `${c.working} working`, `${c.working} 執行中`), it("waiting", "waiting", `${c.waiting} waiting on you`, `${c.waiting} 等你`),
      it("idle", "idle", `${c.idle} idle`, `${c.idle} 閒置`), it("ended", "exited", `${c.ended} ended`, `${c.ended} 已結束`)),
    h("span", { class: "wt-grow" }),
    p === "mac" ? h("span", { class: "wt-sb-hint" }, T("Keys go to the terminal; Studio's hold ⌘", "按鍵直接給終端機；Studio 的快捷鍵都帶 ⌘")) : null,
    h("button", { type: "button", class: "wt-sb-keys", "data-sb-keys": "1", onclick: () => run("help") }, icon("keyboard", "ic sm"), h("span", {}, T("Keys", "快捷鍵")), h("kbd", {}, K.useNow("help", p, inTab()))));
}
function tabEls() {
  return TM.lay.tabs.map((x, i) => { const ts = panesOf(x.root).map(termOf).filter(Boolean), ft = termOf(focusPane(x));
    const st = ts.map((t) => (t.running || t.state !== "waiting" ? t.state : "done")).sort((a, b) => RANK.indexOf(a) - RANK.indexOf(b))[0] || "working";
    const asks = ts.some(asking), mark = st === "waiting" ? (asks ? "waiting" : "idle") : st;
    const says = ts.map((t) => `${labelOf(t)} · ${placeText(t)} · ${stateText(t)}${t.ask && t.state === "waiting" ? `: ${t.ask}` : ""}`).join("\n");
    return h("div", { class: "wt-tab", role: "tab", "data-term-tab": x.id, "aria-selected": String(i === TM.lay.cur), title: says,
      onclick: () => { TM.lay.cur = i; redo(); }, ondblclick: () => { TM.ui.naming = { tab: x.id }; redo(); } },
      h("i", { class: `wt-dot ${mark}`, "data-term-state": st, "data-term-asks": asks ? "1" : null, role: "img", "aria-label": ts.map(stateText).join(", "), title: ts.map(stateText).join(", ") }), h("span", { class: "wt-tname" }, x.name || (ft ? labelOf(ft) : "") || "…"),
      i < 9 ? h("span", { class: "wt-tk", "aria-hidden": "true" }, K.show((K.KEYMAP.find((r) => r[1] === "tabN")[plat() === "mac" ? 3 : 4][0] || ""), plat()).replace("1–9", String(i + 1))) : null); });
}
// more tabs than the strip shows: its right edge fades and says how many are past it
function tabsOver() {
  const el = document.querySelector(".wt-tabs"); if (!el) return;
  const r = el.getBoundingClientRect(), past = [...el.children].filter((c) => c.getBoundingClientRect().right > r.right + 1).length;
  el.classList.toggle("over", past > 0); el.parentElement.dataset.more = past ? `+${past}` : "";
  el.title = past ? T(`${past} more tab(s): scroll, ⌘1–9 or Go to`, `還有 ${past} 個分頁：捲動、⌘1–9 或「跳到」`) : "";
}
addEventListener("resize", () => { if (onPage()) tabsOver(); });
// a terminal Studio will not show on this stream right now: a quiet line over its pane (Retry is in the ⋯ menu, ⌥⌘G)
const goneNote = (t) => (TM.gone.has(t.id) ? h("div", { class: "wt-gone", role: "status", "data-term-gone": t.id }, T("Open in too many places: its output waits. Retrying…", "開著的地方太多，輸出暫停，正在重試…")) : null);
function drawNode(n, tab) {
  if (n.t === "pane") { const t = termOf(n); if (!t) return h("div", { class: "wt-pane" });
    return h("div", { class: `wt-pane${n.id === tab.focus ? " focus" : ""}${t.sandbox ? " ro" : ""}`, "data-pane": n.id, "data-term-pane": t.id,
      onmousedown: () => { if (tab.focus !== n.id) { tab.focus = n.id; saveLay(); markFocus(); } },
      // a click on the pane around the terminal (its frame, its notice) gives the keys back to the terminal: left to the
      // browser the focus stayed on the page, and Tab then moved it to the next button instead of completing in the shell.
      // The first button only, and not after a drag that selected text
      onclick: (e) => { if (e.button !== 0 || e.target.closest?.(".xterm, button, a, input, select, textarea")) return;
        if (String(window.getSelection?.() ?? "")) return; focusTerm(); } }, paneHead(t, n, tab), goneNote(t), t.sandbox ? sbPane(t.sandbox).host : pane(t).host); }
  const wrap = h("div", { class: `wt-split ${n.dir}` });
  const a = h("div", { class: "wt-slot", style: `flex:${n.ratio} 1 0` }, drawNode(n.a, tab)), b = h("div", { class: "wt-slot", style: `flex:${1 - n.ratio} 1 0` }, drawNode(n.b, tab));
  const d = h("div", { class: "wt-div", role: "separator", "aria-orientation": n.dir === "row" ? "vertical" : "horizontal", "data-split": n.id });
  d.addEventListener("pointerdown", (ev) => { ev.preventDefault(); d.setPointerCapture(ev.pointerId); d.classList.add("drag"); const r = wrap.getBoundingClientRect();
    const move = (m) => { const v = n.dir === "row" ? (m.clientX - r.left) / r.width : (m.clientY - r.top) / r.height; n.ratio = Math.min(0.85, Math.max(0.15, v)); a.style.flex = `${n.ratio} 1 0`; b.style.flex = `${1 - n.ratio} 1 0`; };
    const up = () => { d.removeEventListener("pointermove", move); d.removeEventListener("pointerup", up); d.classList.remove("drag"); saveLay(); };
    d.addEventListener("pointermove", move); d.addEventListener("pointerup", up); });
  wrap.append(a, d, b); return wrap;
}
async function openStudioWindow() {
  try { const j = await postJ("/api/terminals/app-window", {}); toast(T(`Opened Studio in its own window (${j.used}). You can close this tab.`, `已在獨立的 Studio 視窗開啟（${j.used}）。這個分頁可以關了。`)); }
  catch (e) { toast(String(e.message || e)); }
}
// ---------- the ⋯ menu: every action the page once had a button for, each with its key ----------
// What the focused terminal is (its command, folder, question, branch) is the menu's head, not a header over the terminal.
function menuInfo(t) {
  if (!t) return null;
  const rv = reviewState(t);
  return h("div", { class: "wt-minfo" },
    h("div", { class: "wt-mtitle" }, h("b", {}, labelOf(t)), h("span", { class: "faint" }, ` · ${missionOf(t)?.title || T("Unfiled", "未歸檔")}`), badge(t)),
    h("div", { class: "faint wt-cmd", title: `${t.command}\n${t.cwd}` }, h("code", {}, t.command), T(` in ${t.cwd}`, ` 於 ${t.cwd}`)),
    restoredNote(t),
    t.ask && t.state === "waiting" ? h("div", { class: "wt-ask", "data-term-ask": "1" }, T("Asks: ", "問你："), t.ask) : null,
    rv ? h("div", { class: "faint wt-review", "data-term-review": t.id }, rv.where, rv.why ? h("span", {}, rv.why) : null) : null,
    TM.canWrite ? null : h("div", { class: "faint", "data-term-readonly": "1" }, T("View only: typing, starting and stopping happen on the Mac.", "只能檢視：輸入、啟動和停止要在 Mac 上做。")));
}
function menuItems(t, tab) {
  const w = TM.canWrite, p = plat(), inT = inTab(), rv = t && reviewState(t), showNew = !!TM.showNew;
  const it = (act, en, zh, more = {}) => ({ act, en, zh, ...more });
  // the harmless first (the menu opens on its first item: ⌘. ↓ ↩ must never stop an agent); Stop and Remove last, apart
  return [
    [w && it("newTab", "New tab", "新分頁"), w && t && it("splitRight", "Split right", "向右分割"), w && t && it("splitDown", "Split down", "向下分割"),
      it("goto", "Go to a terminal…", "跳到終端機…"),
      tab && t && it("zoom", "Zoom", "放大", { attrs: { role: "menuitemcheckbox", "aria-checked": String(!!tab.zoom) }, disabled: !tab.zoom && panesOf(tab.root).length < 2 }),
      t && it("clear", "Clear the screen", "清畫面"), tab && t && it("renameTab", "Rename tab…", "分頁改名…"), tab && t && it("closePane", "Close pane", "關閉窗格"), tab && t && it("closeTab", "Close tab", "關閉分頁")],
    [w && it("launch", "Launch…", "啟動…", { attrs: { "data-term-new": "1", role: "menuitemcheckbox", "aria-checked": String(!!showNew) } }),
      w && rv && !t.review && it("review", "Send for review", "送審", { attrs: { "data-term-send": t.id }, disabled: !!rv.why }),
      t?.review && it("inReview", `In review: ${t.review.run}`, `審查中：${t.review.run}`, { href: `#/run/${encodeURIComponent(t.review.run)}`, attrs: { "data-term-review-run": t.review.run } }),
      TM.gone.size && it("retry", "Retry the output that waits", "重試暫停的輸出", { attrs: { "data-term-gone-retry": [...TM.gone.keys()].join(" ") } }),
      w && t && !t.restored && !t.sandbox && it("restart", "Restart", "重新啟動", { attrs: { "data-term-restart": t.id } }),
      w && t?.sandbox?.worktree && it("takeover", "Take over in Terminal", "在 Terminal 接手", { attrs: { "data-term-takeover": t.sandbox.run } })],
    [w && inT && it("appWindow", "Open in a Studio window", "用 Studio 視窗開"), it("sidebar", "Show / hide the sidebar", "顯示 / 隱藏側欄"),
      it("help", "Keyboard shortcuts", "快捷鍵", { key: "?", attrs: { "data-term-keys": "1" } })],
    [w && t?.running && !t.sandbox && it("kill", "Stop", "停止", { attrs: { "data-term-kill": t.id } }),
      w && t && !t.running && !t.sandbox && it("dismiss", "Remove", "移除", { attrs: { "data-term-dismiss": t.id } })],
  ].map((g) => g.filter(Boolean)).filter((g) => g.length).map((g) => g.map((x) => ({ ...x, chord: x.key ? `? · ${K.useNow(x.act, p, inT)}` : K.KEYMAP.some((r) => r[1] === x.act) ? K.useNow(x.act, p, inT) : "" })));
}
function menuEl(t, tab) {
  const open = !!TM.ui.menu;
  // something waits in the menu for the focused terminal (Send for review is ready): a dot on ⋯
  const rv = t && TM.canWrite && !t.review && reviewState(t), ready = rv && !rv.why ? "review" : null;
  const says = ready === "review" ? T("Send for review is ready", "可以送審了") : "";
  const btn = h("button", { type: "button", class: "btn ghost sm wt-mbtn", "data-term-menu": "1", "aria-haspopup": "menu", "aria-expanded": String(open),
    "aria-label": T("Terminal menu", "終端機選單") + (says ? ` · ${says}` : ""), title: `${T("Menu", "選單")} (${K.useNow("menu", plat(), inTab())})${says ? ` · ${says}` : ""}`, onclick: (e) => { e.stopPropagation(); run("menu"); } },
    "⋯", ready ? h("i", { class: "wt-mready", "data-term-menu-ready": ready }) : null);
  if (!open) return h("div", { class: "wt-more" }, btn);
  const groups = menuItems(t, tab), kids = [menuInfo(t)];
  for (const g of groups) { kids.push(h("div", { class: "wt-msep", role: "separator" }));
    for (const x of g) { const label = [h("span", { class: "wt-ml" }, T(x.en, x.zh)), x.chord ? h("kbd", {}, x.chord) : null];
      kids.push(x.href ? h("a", { class: "fm-item", role: "menuitem", "data-term-mi": x.act, href: x.href, ...x.attrs, onclick: () => menuClose() }, label)
        : h("button", { type: "button", class: "fm-item", role: "menuitem", "data-term-mi": x.act, disabled: x.disabled || null, ...x.attrs, onclick: (e) => { e.stopPropagation(); menuClose(); run(x.act); keysBack(); } }, label)); } }
  return h("div", { class: "wt-more" }, btn, h("div", { class: "fm-pop wt-pop", role: "menu", "aria-label": T("Terminal menu", "終端機選單"), "data-term-menu-pop": "1" }, kids));
}
const menuItemsOn = () => [...document.querySelectorAll(".wt-pop [role^=menuitem]:not([disabled])")];
/** The menu is drawn in place (never a full render: the terminals keep their focus and selection). */
function menuSync(focusIdx) {
  const old = document.querySelector(".wt-bar .wt-more"); if (!old) return;
  const tab = curTab(), nw = menuEl(termOf(focusPane(tab)), tab); old.replaceWith(nw);
  if (TM.ui.menu && focusIdx != null) { const xs = menuItemsOn(); xs[Math.max(0, Math.min(focusIdx, xs.length - 1))]?.focus(); }
}
function menuClose(back = false) { if (!TM.ui.menu) return; TM.ui.menu = false; menuSync(); if (back) focusTerm(); }
addEventListener("pointerdown", (e) => { if (TM.ui.menu && !e.target.closest?.(".wt-more")) menuClose(); }, true);
// Tab out of the open menu (or any focus that lands outside it) closes it, so its keys never act from elsewhere
addEventListener("focusin", (e) => { if (TM.ui.menu && !e.target.closest?.(".wt-more")) menuClose(); });
// a focus that lands outside the launcher's popover (a click in the list, the strip, a field) closes it, in place
// (only once the focus has been in it: while the page draws it, a terminal may take the focus back for a moment)
addEventListener("focusin", (e) => { if (!TM.showNew) return; if (e.target.closest?.(".wt-launchpop")) { TM.popIn = true; return; } const pop = document.querySelector(".wt-launchpop"); if (!pop || !TM.popIn) return;
  TM.showNew = false; pop.remove(); document.querySelector("[data-term-menu-pop] [data-term-new]")?.setAttribute("aria-checked", "false"); });
function helpSheet() {
  const p = TM.ui.helpPlat || plat(), tab = inTab(); let group = null; const kids = [];
  for (const [g, act, label, mac, win] of K.KEYMAP) {
    if (!["newWs", "copy"].includes(act)) { // not on this page: no workspaces, xterm selects and copies by itself
      if (g[0] !== group) { kids.push(h("h3", {}, T(...g))); group = g[0]; }
      const specs = p === "mac" ? mac : win;
      kids.push(h("div", { "data-help-act": act }, h("span", {}, T(...label)), h("span", {}, specs[0] ? h("kbd", { class: tab && specs[1] ? "off" : null }, K.show(specs[0], p)) : null, specs[1] ? [" ", h("kbd", { class: tab ? null : "off" }, K.show(specs[1], p))] : null)));
    }
  }
  return h("div", { class: "wt-veil", "data-term-help": p, onclick: (e) => { if (e.target === e.currentTarget) { TM.ui.help = false; redo(); } } },
    h("div", { class: "card wt-sheet", role: "dialog", "aria-label": T("Keys", "快捷鍵") },
      h("div", { class: "wt-sh" }, h("b", {}, T("Keys", "快捷鍵")), h("span", { class: "wt-seg" }, [["mac", "macOS"], ["win", "Windows / Linux"]].map(([k, l]) => h("button", { type: "button", "aria-pressed": String(p === k), onclick: () => { TM.ui.helpPlat = k; render(); } }, l))), h("kbd", {}, "Esc")),
      h("div", { class: "wt-help" }, kids),
      h("p", { class: "faint wt-note" }, T("Mac follows iTerm2, Windows and Linux follow Windows Terminal, chosen by your computer. Where an action has two keys, a browser tab takes the first (new, close, next tab, new window) and the second works; in a Studio window or fullscreen the first works. The struck-out one is the one that does not work here. Closing a pane or a tab never stops its terminal: Close (⌘W, the pane's ×) stops it and takes it off the list.",
        "Mac 照 iTerm2，Windows 和 Linux 照 Windows Terminal，依你的電腦自動切換。有兩個鍵的那幾項，第一個在瀏覽器分頁裡會被瀏覽器拿走（新分頁、關分頁、切分頁、新視窗），這時第二個生效；在 Studio 視窗或全螢幕裡第一個就能用。劃掉的是現在用不到的那個。關掉窗格或分頁不會停掉終端機；「關閉」（⌘W、窗格的 ×）會停掉它並從列表移除。"))));
}
function pickerSheet() {
  const list = pickRows(), sel = Math.min(TM.ui.picker.sel, Math.max(0, list.length - 1));
  setTimeout(() => { const q = document.getElementById("termPickQ"); if (q && document.activeElement !== q) q.focus(); }, 0);
  return h("div", { class: "wt-veil", "data-term-picker": "1", onclick: (e) => { if (e.target === e.currentTarget) { TM.ui.picker = null; redo(); } } },
    h("div", { class: "card wt-sheet", role: "dialog", "aria-label": T("Go to a terminal", "跳到終端機") },
      h("div", { class: "wt-sh" }, h("input", { id: "termPickQ", type: "text", autocomplete: "off", spellcheck: "false", value: TM.ui.picker.q, placeholder: T("Find a terminal: agent, Mission, folder, command", "找終端機：agent、任務目標、資料夾、指令"),
        oninput: (e) => { TM.ui.picker.q = e.target.value; TM.ui.picker.sel = 0; render(); } })),
      h("div", { class: "wt-pick" }, list.length ? list.map((t, i) => h("div", { class: `wt-prow${i === sel ? " sel" : ""}`, "data-pick": t.id, onclick: () => choose(t.id) },
        h("b", {}, labelOf(t)), h("span", { class: "faint" }, placeText(t)), badge(t))) : h("p", { class: "faint" }, T("No terminal matches.", "沒有符合的終端機。")))));
}
function namingSheet() {
  const tab = TM.lay.tabs.find((x) => x.id === TM.ui.naming.tab); if (!tab) { TM.ui.naming = null; return null; }
  const input = h("input", { id: "termName", type: "text", autocomplete: "off", value: tab.name || termOf(focusPane(tab))?.label || "" });
  setTimeout(() => { if (document.activeElement !== input) { input.focus(); input.select(); } }, 0);
  return h("div", { class: "wt-veil", "data-term-naming": tab.id }, h("div", { class: "card wt-sheet", role: "dialog", "aria-label": T("Tab name", "分頁名稱") },
    h("div", { class: "wt-sh" }, h("span", { class: "faint" }, T("Tab name", "分頁名稱")), input), h("p", { class: "faint wt-note" }, T("Enter to keep, Esc to cancel", "Enter 確定 · Esc 取消"))));
}
function focusView(arg) {
  if (!TM.err) reconcile(); // a list that did not load says nothing about which terminals are gone: the saved tabs stay
  const gone = !!arg && !TM.list.some((t) => t.id === arg) && !TM.sandboxes.some((x) => x.id === arg); // a link to a terminal that is gone says so, in the pane area
  if (!gone && arg !== TM.lastArg) { TM.lastArg = arg; if (arg) reveal(arg); }
  // a first visit (this browser has no tabs saved: another profile, a cleared one) opens a tab for every running terminal;
  // with none running, the pane area is the launcher and the list holds every ended terminal
  if (!TM.lay.tabs.length && !TM.autoOpened && !arg) TM.list.filter((t) => t.running).forEach((t) => openTab(t.id));
  TM.autoOpened = true;
  const tab = gone ? null : curTab(), t = termOf(focusPane(tab)), open = !!(tab && t);
  // from a Mission's page (?mission=): the launcher, preset to that Mission (over the panes, or the empty area's own)
  const came = TM.canWrite && cameFrom();
  if (came) { if (open) { TM.showNew = true; TM.openIn = "tab"; TM.popIn = false; } setTimeout(() => document.getElementById(open ? "termCmd" : "termMission")?.focus(), 0); }
  if (!gone) queueMicrotask(syncHash);
  if (!open) TM.showNew = false;
  // the empty area's launcher is open: the Missions read again (at most every few seconds), so one made since shows
  if (!open && TM.canWrite) freshMissions(false).then((ch) => { if (ch) relaunchAny(); });
  queueMicrotask(tabsOver);
  queueMicrotask(() => loadPrs());
  // one layout in every state: the session list beside the work area (the strip: the list's button, the tabs, a new tab,
  // ⋯; the panes, or with none open the empty area and its launcher; the status bar)
  return h("div", { class: `page wt-page wt-full${TM.listOpen ? "" : " no-list"}`, "data-term-focus": open ? t.id : "" },
    sessionList(t),
    h("div", { class: "wt-work" },
      h("div", { class: "wt-bar" }, listButton(),
        h("div", { class: "wt-tabs", role: "tablist", "aria-label": T("Terminal tabs", "終端機分頁"), onscroll: tabsOver }, tabEls()),
        TM.canWrite ? h("button", { type: "button", class: "wt-tbtn wt-newtab", "data-term-newtab": "1", "aria-label": T("New tab", "新分頁"), title: `${T("New tab", "新分頁")} (${K.useNow("newTab", plat(), inTab())})`,
          onclick: (e) => { e.stopPropagation(); run("newTab"); } }, icon("plus")) : null,
        h("span", { class: "wt-grow wt-bar-gap" }),
        h("button", { type: "button", class: "wt-tbtn wt-goto", "data-term-goto": "1", "aria-label": T("Go to any terminal", "跳到任一終端機"), title: `${T("Go to any terminal", "跳到任一終端機")} (${K.useNow("goto", plat(), inTab())})`,
          onclick: (e) => { e.stopPropagation(); run("goto"); } }, icon("search")),
        h("button", { type: "button", class: "wt-tbtn wt-keys", "data-term-keys-btn": "1", "aria-label": T("Keyboard shortcuts", "快捷鍵"), title: `${T("Keyboard shortcuts", "快捷鍵")} (${K.useNow("help", plat(), inTab())})`,
          onclick: (e) => { e.stopPropagation(); run("help"); } }, h("b", {}, "?")),
        menuEl(t, tab)),
      TM.err ? h("p", { class: "faint wt-err" }, TM.err) : null,
      open ? h("section", { class: "wt-detail", "data-term-detail": t.id }, ...detailHead(t), h("div", { class: "wt-stage" }, drawNode(tab.zoom ? panesOf(tab.root).find((p) => p.id === tab.zoom) || tab.root : tab.root, tab)))
        : voidArea(gone),
      TM.canWrite && open && TM.showNew ? h("div", { class: "wt-launchpop", "data-term-launchpop": "1", role: "dialog", "aria-modal": "true", "aria-label": T("Launch an agent or a command", "啟動 agent 或指令"), onclick: (e) => { if (e.target === e.currentTarget) { TM.showNew = false; redo(); } } }, launcher(true)) : null,
      statusBar()),
    TM.ui.help ? helpSheet() : null, TM.ui.picker ? pickerSheet() : null, TM.ui.naming ? namingSheet() : null);
}
// no pane open (nothing has run here yet, every terminal ended, every tab closed, or a link to a terminal that is gone): the
// pane area says so and holds the launcher itself
function voidArea(gone) {
  const n = (TM.list || []).length, running = (TM.list || []).filter((x) => x.running).length;
  return h("section", { class: "wt-void", "data-term-void": gone ? "gone" : "1" },
    h("div", { class: "wt-void-in" },
      h("div", { class: "wt-void-t" }, h("b", {}, gone ? T("This terminal is gone (Studio restarted, or it was removed).", "這個終端機已不在（Studio 重新啟動過，或已移除）。") : T("No terminal open", "沒有開著的終端機")),
        h("p", { class: "faint" }, !n ? T("Start an agent or a command.", "啟動一個 agent 或指令。")
          : running ? T(`${running} running in the background: open one from the session list or Go to, or start another.`, `${running} 個在背景執行：從 session 列表或「跳到」打開，或再啟動一個。`)
          : T("Every terminal has ended; they stay in the session list. Start another.", "終端機都已結束，仍留在 session 列表裡。再啟動一個吧。"))),
      launcher(false)));
}

// ---------- a Mission's workflow Tasks as read-only sandbox panes (docs/units/web-terminal.md, "Workflow rounds") ----------
// GET /api/terminals lists each of a Mission's Tasks that ran an agent round (`sandboxes`): its run, its latest agent round
// (node and number), its pull request, its Task worktree. Its pane is the real xterm, read only (created without input and
// its input element removed), fed the round's transcript as the Task's round page reads it: GET /api/node-runs/<run>/<node>/
// <round>/transcript?after=N, polled every 1.5 s while the server says the round runs (src/transcripts.ts). A newer round
// continues in the same pane under a rule. The sandbox stays the workflow's: Studio only shows it. "Take over in Terminal"
// (在 Terminal 接手) opens a login shell in the Task's worktree, under the Mission (POST /api/terminals {mission, round}).
TM.sandboxes = []; TM.sbPanes = new Map(); TM.dockIds = new Set();
const SB_WORD = { running: ["Running", "執行中"], queued: ["Queued", "排隊中"], waiting: ["Waits on a card", "等卡片"], paused: ["Paused", "已暫停"], succeeded: ["Done", "完成"], failed: ["Failed", "失敗"], cancelled: ["Stopped", "已停止"] };
const sbSays = (sb) => { const w = SB_WORD[sb.status] || [sb.status || "", sb.status || ""]; return sb.live ? T(`Round ${sb.round} · ${w[0]}`, `第 ${sb.round} 輪 · ${w[1]}`) : T(w[0], w[1]); };
const roWord = () => T("sandbox · read only", "沙盒 · 唯讀");
function sbTerm(sb) {
  const state = sb.live ? (sb.status === "waiting" || sb.status === "paused" ? "waiting" : "working") : sb.status === "succeeded" ? "done" : "exited";
  return { id: sb.id, sandbox: sb, mission: sb.mission, role: null, kind: "sandbox", label: `${sb.run} · ${sb.nodeLabel}`, running: !!sb.live, state, reason: "", ask: null,
    cwd: sb.worktree || "", git: { start: sb.branch ? { branch: sb.branch } : null, end: null }, startedAt: sb.startedAt || "", endedAt: sb.endedAt || null, exitCode: null, signal: null, command: "", project: { id: "", name: "" }, review: null };
}
function sbTermOf(id) { const sb = TM.sandboxes.find((x) => x.id === id); return sb ? sbTerm(sb) : null; }
TM.sbTerm = sbTerm; TM.sbSays = sbSays;
/** the round's words as text only: no control character from the transcript reaches xterm as an escape */
const plain = (s, n = 400) => { const t = String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, ""); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const argsText = (a) => { if (!a || typeof a !== "object") return plain(a, 80); const v = a.command ?? a.path ?? a.file_path ?? a.pattern ?? a.description ?? Object.values(a).find((x) => typeof x === "string"); return plain(Array.isArray(v) ? v.join(" ") : v ?? "", 90); };
function sbLine(e, sb) {
  if (e.kind === "text") { const ls = String(e.text ?? "").split("\n").map((l) => plain(l, 300)).filter((l) => l.trim()).slice(0, 40); return ls.length ? `\x1b[1m[${plain(sb.nodeLabel, 40)}]\x1b[0m ${ls.join("\r\n  ")}\r\n` : ""; }
  if (e.kind === "tool") return `\x1b[36m●\x1b[0m ${plain(e.name, 40)}(${argsText(e.args)})\r\n`;
  if (e.kind === "toolResult") { const first = String(e.body ?? "").split("\n").find((l) => l.trim()) ?? ""; return `  \x1b[2m⎿  ${plain(first, 200)}\x1b[0m${e.isError ? " \x1b[31m✗\x1b[0m" : ""}\r\n`; }
  if (e.kind === "error") return `\x1b[31m✗ ${plain(e.text, 300)}\x1b[0m\r\n`;
  if (e.kind === "result") return `\x1b[32m✓\x1b[0m ${plain(e.text, 300)}\r\n`;
  return e.text ? `\x1b[2m${plain(e.text, 300)}\x1b[0m\r\n` : "";
}
const sbWrite = (p, s) => { if (!s) return; if (p.term) p.term.write(s); else p.queue.push(s); };
function sbPane(sb) {
  let p = TM.sbPanes.get(sb.id); if (p) return p;
  // the host takes the focus on a press (tabindex -1): a terminal that had the keys loses them, so nothing typed while
  // looking at a sandbox reaches another agent
  p = { host: h("div", { class: "wt-xterm wt-ro", tabindex: "-1", "data-term-host": sb.id, "data-sb-host": sb.run, onmousedown: (e) => { e.currentTarget.focus({ preventScroll: true }); } }), term: null, fit: null, key: null, next: 0, timer: null, gen: 0, queue: [], busy: false };
  TM.sbPanes.set(sb.id, p);
  xterm().then(() => {
    if (TM.sbPanes.get(sb.id) !== p) return;
    const TT = window.crewTermTheme, { theme, dim } = TT.themeFor(css("--term-surface", css("--surface-2", "#111111")), css("--text", "#dddddd"), css("--accent", "#6699ff"));
    p.dimEl = h("style", {}, TT.dimCss(`[data-term-host="${CSS.escape(sb.id)}"]`, dim)); p.host.append(p.dimEl);
    const term = new window.Terminal({ cursorBlink: false, disableStdin: true, cursorInactiveStyle: "none", scrollback: 5000, fontSize: 13, allowProposedApi: true, fontFamily: TERM_FONT, theme, minimumContrastRatio: TT.AA });
    const fit = new window.FitAddon.FitAddon(); term.loadAddon(fit); mount(p, term, fit);
    // read only: no input element at all, so nothing typed reaches it (and a tap opens no keyboard)
    p.host.querySelectorAll("textarea, input").forEach((e) => e.remove());
    for (const c of p.queue) term.write(c); p.queue = [];
  }).catch((e) => { p.host.replaceChildren(h("p", { class: "faint" }, T(`The round's view could not load: ${e.message || e}`, `這一輪的畫面無法載入：${e.message || e}`))); });
  sbFollow(sb);
  return p;
}
/** the pane follows the Task's latest agent round: a newer one goes on under a rule */
function sbFollow(sb) {
  const p = TM.sbPanes.get(sb.id); if (!p) return; const key = `${sb.run}/${sb.node}/${sb.round}`;
  if (p.key === key) { if (sb.live && !p.timer && !p.busy) sbTail(sb.id); return; }
  const first = p.key === null; p.key = key; p.next = 0; p.gen++; clearTimeout(p.timer); p.timer = null;
  sbWrite(p, first ? `\x1b[2m${T(`${sb.run} runs in the workflow's sandbox. Read only: to work on it yourself, use Take over in Terminal.`, `${sb.run} 在 workflow 的沙盒裡跑。唯讀：要自己動手，按「在 Terminal 接手」。`)}\x1b[0m\r\n`
    : `\r\n\x1b[2m── ${T(`round ${sb.round} · ${plain(sb.nodeLabel, 40)}`, `第 ${sb.round} 輪 · ${plain(sb.nodeLabel, 40)}`)} ──\x1b[0m\r\n`);
  sbTail(sb.id);
}
async function sbTail(id) {
  const p = TM.sbPanes.get(id), sb = TM.sandboxes.find((x) => x.id === id); if (!p || !sb || !p.key) return;
  const gen = p.gen, [run, node, round] = p.key.split("/"), e = encodeURIComponent; let live = false;
  p.busy = true;
  try {
    const r = await fetch(`/api/node-runs/${e(run)}/${e(node)}/${e(round)}/transcript?after=${e(p.next)}`), j = r.ok ? await r.json() : null;
    if (gen !== p.gen || TM.sbPanes.get(id) !== p) return;
    if (j?.phone) { if (!p.phoneSaid) { p.phoneSaid = true; sbWrite(p, `\x1b[2m${T("On a phone a round's output is not shown; its state above stays live.", "手機上不顯示這一輪的輸出；上面的狀態照常更新。")}\x1b[0m\r\n`); } }
    else if (j) for (const x of j.entries || []) sbWrite(p, sbLine(x, sb));
    if (j && j.next !== undefined) p.next = j.next; live = j?.live === true;
  } catch {} finally { if (gen === p.gen) p.busy = false; }
  if (gen === p.gen && TM.sbPanes.get(id) === p && (live || TM.sandboxes.find((x) => x.id === id)?.live)) p.timer = setTimeout(() => { p.timer = null; sbTail(id); }, 1500);
}
/** the sandbox panes shown somewhere (a tab of the Terminals page, a Mission's dock) follow their Task; the others go */
function sbSync() {
  const want = new Set([...TM.lay.tabs.flatMap((tab) => panesOf(tab.root).map((p) => p.term)), ...TM.dockIds].filter((id) => TM.sandboxes.some((x) => x.id === id)));
  for (const [id, p] of [...TM.sbPanes]) if (!want.has(id)) { p.gen++; clearTimeout(p.timer); TM.sbPanes.delete(id); unmount(p); }
  for (const sb of TM.sandboxes) if (TM.sbPanes.has(sb.id)) sbFollow(sb);
}
// a Task started, moved on a round or ended: the sandboxes are read again (at most every 1.5 s) where they show
let sbT = null;
window.liveListen?.("wrun", () => { if (sbT || !(onPage() || /^#\/mission\//.test(location.hash))) return; sbT = setTimeout(() => { sbT = null; load().then(() => { if (!onPage()) TM.dockSoft?.(); }); }, 1500); });
async function takeover(sb) {
  if (!TM.canWrite || !sb?.worktree) return;
  try { const j = await postJ("/api/terminals", { mission: sb.mission, round: sb.run, preset: "shell", cols: 100, rows: 30 }), id = j.terminal.id;
    toast(T(`A terminal in ${sb.run}'s worktree: the sandbox goes on; what you change there, the next round sees`, `已在 ${sb.run} 的 worktree 開 terminal：沙盒照常跑，你在那裡的修改下一輪看得到`));
    await load();
    if (onPage()) { openTab(id); redo(); } else { TM.dockSt.focus = id; TM.dockRedraw?.(); } }
  catch (e) { toast(String(e.message || e)); }
}
TM.takeover = takeover;
// a sandbox pane's header: its Task and round, "sandbox · read only", its Mission, its worktree and branch, its state, and
// Take over in Terminal; never Stop (the workflow's own controls are its Task page's)
function sbHead(t, n, tab) {
  const sb = t.sandbox, b = branchOf(t);
  const act = (a, ic, en, zh) => h("button", { type: "button", class: "wt-pbtn", "data-pane-act": a, "aria-label": T(en, zh), title: T(en, zh),
    onclick: (e) => { e.stopPropagation(); if (tab && tab.focus !== n.id) { tab.focus = n.id; saveLay(); markFocus(); } run(a); } }, icon(ic, "ic sm"));
  return h("div", { class: "wt-ph", "data-pane-head": t.id },
    markEl(t), glyph(t), h("span", { class: "wt-pn" }, labelOf(t)), h("span", { class: "wt-rotag", title: T("The workflow runs this round in its sandbox; this pane only shows it", "workflow 在它的沙盒裡跑這一輪；這個窗格只是顯示") }, icon("shield", "ic xs"), roWord()),
    missionChip(t), sb.worktree ? h("span", { class: "wt-pw", title: sb.worktree }, baseName(sb.worktree)) : null,
    b ? h("span", { class: "wt-pb" }, h("span", { class: "wt-sdot", "aria-hidden": "true" }, "·"), icon("branch", "ic xs"), b) : null,
    h("span", { class: `wt-ps ${markOf(t)}`, title: sbSays(sb) }, sbSays(sb)),
    h("span", { class: "wt-grow" }),
    h("span", { class: "wt-pa" },
      TM.canWrite && sb.worktree ? h("button", { type: "button", class: "btn sm wt-takeover", "data-sb-takeover": sb.run, "aria-label": T("Take over in Terminal", "在 Terminal 接手"), title: T("Open a terminal in this Task's worktree (not sandboxed)", "在這個任務的 worktree 開 terminal（不在沙箱內）"),
        onclick: (e) => { e.stopPropagation(); takeover(sb); } }, icon("terminal", "ic xs"), h("span", { class: "wt-tk-t" }, T("Take over in Terminal", "在 Terminal 接手"))) : null,
      h("a", { class: "wt-pbtn", href: `#/run/${encodeURIComponent(sb.run)}`, "data-sb-task": sb.run, title: T(`Open ${sb.run}`, `打開 ${sb.run}`), "aria-label": T(`Open ${sb.run}`, `打開 ${sb.run}`), onclick: (e) => e.stopPropagation() }, icon("workflow", "ic sm")),
      tab && (panesOf(tab.root).length > 1 || tab.zoom) ? act("zoom", tab.zoom ? "collapse" : "expand", tab.zoom ? "Restore" : "Zoom", tab.zoom ? "還原" : "放大") : null,
      tab ? act("closePane", "x", "Close pane (the Task runs on)", "關閉窗格（任務照常執行）") : null));
}

// ---------- the Mission page's dock (public/missions.js): the Mission's live terminals, Orca-like ----------
// The lead first, then its workflow Tasks' sandbox panes, then the Mission's other running terminals, each the real xterm
// (the same pane, stream and input as the Terminals page: one stream for every terminal shown, docs/units/web-terminal.md
// "Wire"). Single (one pane, the tabs choose; the default) or Grid (every pane at once, the lead across the top), chosen
// in the Mission's ⋯ menu. The tab row also carries the page's PR chips (o.chips) and + (a shell in the lead's folder, here);
// there is no title row and no status bar. A tab's × (and Grid's pane ×, and Close in the right-click menu) closes its
// terminal as the Terminals page does: it stops and leaves the list (a sandbox round has none: the workflow owns it).
TM.dockSt = { layout: store.get("crew.dock.layout", "one") === "grid" ? "grid" : "one", focus: null };
// a dock tab's own name (Rename… in its right-click menu): this browser's, as the Terminals page's tab names are
TM.dockNames = (() => { try { const v = JSON.parse(localStorage.getItem("crew.dock.names") || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } })();
const dockName = (t) => (typeof TM.dockNames[t.id] === "string" && TM.dockNames[t.id]) || labelOf(t);
TM.dockLayout = (k) => { TM.dockSt.layout = k === "grid" ? "grid" : "one"; store.set("crew.dock.layout", TM.dockSt.layout); TM.dockRedraw?.(); };
const recentFirst = (a, b) => String(b.startedAt || "").localeCompare(String(a.startedAt || ""));
function dockTerms(mid) {
  const mine = (TM.list || []).filter((t) => t.mission === mid), leads = mine.filter((t) => t.role === "lead").sort(recentFirst);
  const lead = leads.find((t) => t.running) || leads[0] || null;
  const sbs = TM.sandboxes.filter((x) => x.mission === mid).sort((a, b) => (b.live ? 1 : 0) - (a.live ? 1 : 0) || recentFirst(a, b)).slice(0, 4).map(sbTerm);
  const others = mine.filter((t) => t.role !== "lead" && t.running).sort(recentFirst);
  return [lead, ...sbs, ...others].filter(Boolean);
}
TM.dockTerms = dockTerms;
/** the lead takes the top row when the rest then fill rows of two; the last pane takes any cell left */
const dockSpans = (n, cols) => { const span = Array(n).fill(1); if (cols < 2 || n < 2) return span; const wide = (n - 1) % cols === 0; if (wide) span[0] = cols;
  const m = wide ? n - 1 : n, rem = m % cols; if (rem) span[n - 1] = cols - rem + 1; return span; };
function dockFocus(id, keys = true) {
  TM.dockSt.focus = id;
  const el = document.querySelector(`[data-dock-pane="${CSS.escape(id)}"]`);
  if (!el || TM.dockSt.layout === "one") TM.dockRedraw?.();
  requestAnimationFrame(() => {
    document.querySelectorAll("[data-dock-pane]").forEach((x) => x.classList.toggle("focus", x.dataset.dockPane === id));
    document.querySelectorAll("[data-dock-tab]").forEach((x) => x.setAttribute("aria-selected", String(x.dataset.dockTab === id)));
    const pe = document.querySelector(`[data-dock-pane="${CSS.escape(id)}"]`); pe?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    if (keys && TM.canWrite) { const x = TM.panes.get(id)?.term; if (x) x.focus(); else TM.dockKeys = id; }
  });
}
TM.dockFocus = dockFocus;
/** A pane's header. Single: a thin line of what the tab does not say (its state, folder and branch); Grid: its mark and
 *  name first. A sandbox pane keeps "sandbox · read only" and Take over in Terminal either way. */
function dockHead(t, grid) {
  const b = branchOf(t), sb = t.sandbox;
  return h("div", { class: "wt-ph", "data-dock-head": t.id },
    grid ? [markEl(t), glyph(t), h("span", { class: "wt-pn" }, labelOf(t))] : null,
    sb ? h("span", { class: "wt-rotag", title: T("The workflow runs this round in its sandbox; this pane only shows it", "workflow 在它的沙盒裡跑這一輪；這個窗格只是顯示") }, icon("shield", "ic xs"), roWord()) : null,
    h("span", { class: `wt-ps ${markOf(t)}`, title: sb ? sbSays(sb) : asking(t) && t.ask ? t.ask : stateText(t) }, sb ? sbSays(sb) : asking(t) && t.ask ? t.ask : stateText(t)),
    h("span", { class: "wt-pw", title: t.cwd || "" }, sb ? (sb.pr || baseName(sb.worktree || "")) : folderName(t)),
    b ? h("span", { class: "wt-pb" }, h("span", { class: "wt-sdot", "aria-hidden": "true" }, "·"), icon("branch", "ic xs"), b) : null,
    h("span", { class: "wt-grow" }),
    h("span", { class: "wt-pa" },
      sb && TM.canWrite && sb.worktree ? h("button", { type: "button", class: "btn sm wt-takeover", "data-sb-takeover": sb.run, "aria-label": T("Take over in Terminal", "在 Terminal 接手"), title: T("Open a terminal in this Task's worktree (not sandboxed)", "在這個任務的 worktree 開 terminal（不在沙箱內）"),
        onclick: (e) => { e.stopPropagation(); takeover(sb); } }, icon("terminal", "ic xs"), h("span", { class: "wt-tk-t" }, T("Take over in Terminal", "在 Terminal 接手"))) : null,
      h("a", { class: "wt-pbtn", href: sb ? `#/run/${encodeURIComponent(sb.run)}` : `#/terminals/${encodeURIComponent(t.id)}`, "data-dock-open": t.id, onclick: (e) => e.stopPropagation(),
        title: sb ? T(`Open ${sb.run}`, `打開 ${sb.run}`) : T("Open on the Terminals page", "在「終端機」頁打開"), "aria-label": sb ? T(`Open ${sb.run}`, `打開 ${sb.run}`) : T("Open on the Terminals page", "在「終端機」頁打開") }, icon(sb ? "workflow" : "expand", "ic sm")),
      grid && !sb && TM.canWrite ? h("button", { type: "button", class: "wt-pbtn", "data-dock-close": t.id, title: T("Close: stops it and takes it off the list", "關閉：停掉它並從列表移除"), "aria-label": T(`Close ${labelOf(t)}`, `關閉 ${labelOf(t)}`),
        onclick: (e) => { e.stopPropagation(); closeTerm(t, { at: e.currentTarget, mid: midOf(e.currentTarget) }); } }, icon("x", "ic sm")) : null));
}
/** what the dock holds and how: the same key, and a redraw only changes its headers, never a pane's terminal. A lead the
 *  page says waits on the captain (o.leadWaits: quiet at its prompt, the page's waiting line names it) is marked asking. */
function dockNow(mid, o = {}) {
  const ts = dockTerms(mid).map((t) => o.leadWaits && t.role === "lead" && t.running && t.state === "waiting" && !asking(t) ? { ...t, reason: "question" } : t);
  // the pane shown in Single is held by id: a terminal added, ended or moved in the tab order never changes it
  if (ts.length && !ts.some((t) => t.id === TM.dockSt.focus)) TM.dockSt.focus = ts[0].id;
  const focus = ts.length ? TM.dockSt.focus : null, grid = TM.dockSt.layout === "grid" && ts.length > 1 && innerWidth > 760;
  return { ts, focus, grid };
}
/** the tab row: the tabs (they keep their width; each but a sandbox round's with its ×), + (a shell here), then the page's PR chips */
function dockRow(mid, now, o) {
  const tabs = h("div", { class: "ms-dock-tabs", role: "tablist", "aria-label": T("The Mission's terminals", "任務目標的終端機") },
    now.ts.map((t, i) => { const says = t.sandbox ? sbSays(t.sandbox) : stateText(t), name = dockName(t);
      return h("span", { class: "ms-dtab-w", "data-dock-tab-w": t.id },
        h("button", { type: "button", role: "tab", class: "ms-dtab", "data-dock-tab": t.id, "data-mission-term": t.id, "aria-selected": String(t.id === now.focus), title: `${name} · ${says}\n${t.cwd || ""}`,
          "aria-label": T(`${name}, ${says}`, `${name}，${says}`), onclick: () => dockFocus(t.id) },
          h("span", { class: "ms-dtab-n", "aria-hidden": "true" }, String(i + 1)), markEl(t), glyph(t), h("span", { class: "ms-row-t" }, name),
          t.sandbox ? null : h("code", { class: "ms-term-f", title: t.cwd || "" }, folderName(t))),
        t.sandbox || !TM.canWrite ? null : h("button", { type: "button", class: "ms-dtab-x", "data-dock-tab-close": t.id, "aria-label": T(`Close ${name}`, `關閉 ${name}`), title: T("Close: stops it and takes it off the list", "關閉：停掉它並從列表移除"),
          onclick: (e) => { e.stopPropagation(); closeTerm(t, { at: e.currentTarget, mid }); } }, icon("x", "ic xs"))); }));
  // + opens a shell on the dock itself, in the lead's folder (the folder of the terminal shown, with no lead), and gives it the keys
  const plus = o.canStart && TM.canWrite ? h("button", { type: "button", class: "wt-tbtn ms-dock-plus", "data-mission-term-open": mid, disabled: TM.busy || null,
    title: T("A new shell on this Mission, in the lead agent's folder", "在這個任務目標開新的 shell（主 agent 的資料夾）"), "aria-label": T("Open a terminal", "開終端機"),
    onclick: (e) => { e.stopPropagation(); dockShell(mid); } }, icon("plus", "ic sm")) : null;
  return h("div", { class: "ms-dock-h" }, tabs, plus, o.chips?.() || null);
}
/** replace `old` with `nw`; a control that had the focus in it gets it back in the new one (found by its first data- attribute) */
function swapKeep(old, nw) {
  const a = document.activeElement, had = a && a !== document.body && old.contains(a) ? a : null;
  const attr = had && [...had.attributes].find((x) => x.name.startsWith("data-")), key = attr ? `${had.tagName.toLowerCase()}[${attr.name}="${CSS.escape(attr.value)}"]` : null;
  const sel = had && /^(INPUT|TEXTAREA)$/.test(had.tagName) ? [had.selectionStart, had.selectionEnd] : null;
  old.replaceWith(nw);
  if (!key || (document.activeElement && document.activeElement !== document.body && document.activeElement.isConnected)) return;
  const el = nw.matches?.(key) ? nw : nw.querySelector?.(key); if (!el) return;
  try { el.focus({ preventScroll: true }); if (sel && el.setSelectionRange) el.setSelectionRange(...sel); } catch {}
}
TM.swap = swapKeep;
/** The dock for Mission `mid`. o.start: 開工 (its lead) when it has none; o.canStart: the Mission takes one now; o.chips: the
 *  PR chips for the tab row; o.pop: the PR popover, drawn over the panes. */
TM.dockEl = (mid, o = {}) => {
  if (TM.list === null && !TM.loading) { TM.loading = true; load().finally(() => { TM.loading = false; TM.dockRedraw?.(); }); }
  const now = dockNow(mid, o), { ts, focus, grid } = now;
  TM.dockIds = new Set(ts.map((t) => t.id)); queueMicrotask(muxSync);
  const sec = (...kids) => h("section", { class: "ms-sec ms-dock", "data-sec": "terminals", "data-mission-dock": mid, "aria-label": T("Terminals", "終端機") }, ...kids);
  // no terminal yet: the PR chips (PRs linked before 開工) still have their row, over the empty dock
  const chips = !ts.length ? o.chips?.() || null : null;
  if (!ts.length) return sec(chips ? h("div", { class: "ms-dock-h" }, h("span", { class: "x-grow" }), chips) : null,
    h("div", { class: "ms-dock-empty", "data-mission-term-none": "1" }, o.canStart && TM.canWrite && o.start
      ? h("div", {}, h("b", {}, T("Once you start, the lead agent's terminal is here", "開工後，主 agent 的 terminal 在這裡")),
        h("p", { class: "faint" }, T("It agrees the approach with you before it starts; Studio follows each PR it opens until it is live. It is not sandboxed: it runs with your user's permissions.",
          "它先跟你談好怎麼做再動手；它開的 PR，Studio 會自己追蹤到上線。它不在沙箱內，以你的使用者權限執行。")),
        h("button", { type: "button", class: "btn primary", "data-mission-start-lead": "dock", onclick: o.start }, icon("play", "ic sm"), T("Start", "開工")))
      : h("p", { class: "faint" }, T("No terminal on this Mission now.", "這個任務目標現在沒有終端機。"))), chips ? o.pop?.() || null : null);
  let body;
  if (grid) { const cols = ts.length === 2 ? 1 : 2, span = dockSpans(ts.length, cols); body = h("div", { class: `ms-dock-panes grid${ts.length === 2 ? " lead2" : ""}`, style: `--cols:${cols}` }, ts.map((t, i) => dockPane(t, span[i], now))); }
  else body = h("div", { class: "ms-dock-panes one" }, dockPane(ts.find((t) => t.id === focus) || ts[0], 1, now));
  return sec(dockRow(mid, now, o), body, o.pop?.() || null);
};
/** one pane of the dock: its header and its terminal's host (the same element for as long as the terminal is shown) */
function dockPane(t, span, now) {
  return h("div", { class: `wt-pane ms-dpane${t.id === now.focus ? " focus" : ""}${t.sandbox ? " ro" : ""}`, "data-dock-pane": t.id, role: "tabpanel", "aria-label": labelOf(t),
    style: span > 1 ? `grid-column:span ${span}` : null,
    onmousedown: () => { if (TM.dockSt.focus !== t.id) { TM.dockSt.focus = t.id; document.querySelectorAll("[data-dock-pane]").forEach((x) => x.classList.toggle("focus", x === document.querySelector(`[data-dock-pane="${CSS.escape(t.id)}"]`)));
      document.querySelectorAll("[data-dock-tab]").forEach((x) => x.setAttribute("aria-selected", String(x.dataset.dockTab === t.id))); } } },
    dockHead(t, now.grid), t.sandbox ? sbPane(t.sandbox).host : pane0(t).host);
}
/** A redraw of the dock that never moves, rebuilds or refits the terminal that has the keys. Single: the tab row is drawn
 *  anew (a terminal added, ended or moved in the order is a tab), and the one pane only when the pane shown changes (a tab
 *  chosen, or its terminal gone). Grid: a pane is added or taken off in place, and the others are put in the tab order
 *  around the one that has the keys (it never moves), so the reading order is the screen's. Always: the tab row, the pane
 *  headers, the focus mark and the popover (TM.dockChrome). false: the dock changed kind (empty, Single or Grid) and the
 *  caller draws it anew (or, while a terminal has the keys, only its chrome: TM.dockChrome). */
TM.dockPatch = (secEl, mid, o = {}) => {
  const now = dockNow(mid, o), body = secEl.querySelector(":scope > .ms-dock-panes");
  if (!now.ts.length || !body || body.classList.contains("grid") !== now.grid) return false;
  const ids = now.ts.map((t) => t.id);
  if (ids.length !== TM.dockIds.size || ids.some((id) => !TM.dockIds.has(id))) { TM.dockIds = new Set(ids); queueMicrotask(muxSync); }
  if (now.grid) {
    const cols = ids.length === 2 ? 1 : 2, span = dockSpans(ids.length, cols);
    body.style.setProperty("--cols", String(cols)); body.classList.toggle("lead2", ids.length === 2);
    for (const el of [...body.children]) if (!ids.includes(el.dataset.dockPane)) el.remove();
    const want = now.ts.map((t, i) => { const el = body.querySelector(`:scope > [data-dock-pane="${CSS.escape(t.id)}"]`) || dockPane(t, span[i], now); el.style.gridColumn = span[i] > 1 ? `span ${span[i]}` : ""; return el; });
    // the DOM order is the tab order; the pane that has the keys stays where it is and the others are placed around it
    const a = document.activeElement, keep = want.find((el) => el.isConnected && el.contains(a)), k = keep ? want.indexOf(keep) : -1;
    if (k < 0) { let prev = null; for (const el of want) { const at = prev ? prev.nextElementSibling : body.firstElementChild; if (at !== el) body.insertBefore(el, at); prev = el; } }
    else {
      let next = keep; for (let j = k - 1; j >= 0; j--) { if (want[j].nextElementSibling !== next || !want[j].isConnected) body.insertBefore(want[j], next); next = want[j]; }
      let prev = keep; for (let j = k + 1; j < want.length; j++) { if (prev.nextElementSibling !== want[j]) prev.after(want[j]); prev = want[j]; }
    }
  } else {
    const shown = body.firstElementChild, want = now.ts.find((t) => t.id === now.focus) || now.ts[0];
    if (shown?.dataset.dockPane !== want.id) { const nw = dockPane(want, 1, now); if (shown) shown.replaceWith(nw); else body.append(nw); }
  }
  dockChrome(secEl, mid, o, now);
  return true;
};
/** The dock's chrome drawn anew, its panes as they are: the tab row, each shown pane's header (in the style its panes are
 *  drawn in), the focus mark and the popover. Also what a dock waiting to change kind gets meanwhile. */
function dockChrome(secEl, mid, o = {}, now = dockNow(mid, o)) {
  const body = secEl.querySelector(":scope > .ms-dock-panes"), grid = !!body?.classList.contains("grid");
  const row = secEl.querySelector(":scope > .ms-dock-h"); if (row && now.ts.length) swapKeep(row, dockRow(mid, now, o));
  for (const t of now.ts) {
    const pe = body?.querySelector(`:scope > [data-dock-pane="${CSS.escape(t.id)}"]`); if (!pe) continue;
    pe.classList.toggle("focus", t.id === now.focus);
    const old = pe.querySelector(":scope > .wt-ph"); if (old) swapKeep(old, dockHead(t, grid));
  }
  const op = secEl.querySelector(":scope > .rm-pop"), np = o.pop?.() || null;
  if (op && np) swapKeep(op, np); else if (op) op.remove(); else if (np) secEl.append(np);
}
TM.dockChrome = (secEl, mid, o = {}) => dockChrome(secEl, mid, o);
// the dock's panes are the Terminals page's own (pane() below the fold of this file is that one)
const pane0 = (t) => pane(t);
// leaving the Mission page: the dock's terminals leave the shared stream unless a tab shows them
addEventListener("hashchange", () => setTimeout(() => { if (!/^#\/mission\//.test(location.hash) && TM.dockIds.size) { TM.dockIds = new Set(); if (TM.list) muxSync(); } }, 0));

// ---------- Close, and the right-click menu (docs/units/web-terminal.md, "Closing a terminal") ----------
// Close stops a terminal and takes it off the list (POST /api/terminals/<id>/close), from wherever it is shown: a pane's ×,
// ⌘W, a dock tab's ×, Close in the right-click menu. One at work (running, "working") asks twice: the first Close arms it
// and the control says so, a second Close of the same terminal within ARM_MS stops it; never a browser confirm(). A lead's
// conversation stays with its Mission (開工 resumes it). A sandbox round and a phone have no Close.
const ARM_MS = 4000;
const atWork = (t) => !!t?.running && t.state === "working";
const armedFor = (t) => !!t && TM.arm?.id === t.id && Date.now() < TM.arm.until;
const armWord = () => T("Still running: Close again to stop it", "還在執行：再按一次「關閉」就會停掉它");
const midOf = (el) => el?.closest?.("[data-mission-dock]")?.dataset.missionDock || null;
/** Close (or arm): "armed", "closed", "failed" or "no" (nothing to close here). o.at: the control used; o.mid: the dock's Mission */
async function closeTerm(t, o = {}) {
  // the terminal as the page knows it now, not as it was when its × was drawn (it may have started working since)
  t = (t && (TM.list || []).find((x) => x.id === t.id)) || t;
  if (!TM.canWrite || !t || t.sandbox) return "no";
  if (atWork(t) && !armedFor(t)) { TM.arm = { id: t.id, until: Date.now() + ARM_MS }; armShow(t, o.at); return "armed"; }
  TM.arm = null; armHide();
  // gone already (a shell that ended well leaves by itself, another window closed it): what Close asked for, so no error
  try { await postJ(`/api/terminals/${encodeURIComponent(t.id)}/close`, {}); }
  catch (e) { if (e.status !== 404) { toast(String(e.message || e)); return "failed"; } } // refused: the tab stays, the page says why
  goneHere([t.id], o.mid || midOf(o.at));
  toast(T(`Closed ${labelOf(t)}`, `已關閉 ${labelOf(t)}`));
  return "closed";
}
TM.closeTerm = closeTerm;
/** closed terminals leave this page at once: their panes (nothing typed is sent after), tabs, dock tabs and list rows; the
 *  next tab, or the dock's next terminal, gets the keys */
function goneHere(ids, mid) {
  for (const id of ids) { TM.closedIds.add(id); const p = TM.panes.get(id); if (p) { clearTimeout(p.flushT); p.queue = ""; } closePane(id); TM.dockIds.delete(id); }
  TM.list = (TM.list || []).filter((t) => !TM.closedIds.has(t.id));
  for (const tab of [...TM.lay.tabs]) for (const pn of panesOf(tab.root)) if (ids.includes(pn.term)) detachPane(tab, pn);
  saveLay();
  if (onPage()) redo();
  // the dock: the terminal shown stays shown (the first one when it was the one closed) and has the keys
  else if (mid) { if (ids.includes(TM.dockSt.focus)) TM.dockSt.focus = null; TM.dockRedraw?.(); const ts = dockTerms(mid), nx = ts.find((t) => t.id === TM.dockSt.focus) || ts[0]; if (nx) dockFocus(nx.id); }
  load();
}
/** the armed Close says so where it was asked: in the open menu's item, or in a small note by the × (⌘W: by the pane's ×) */
function armShow(t, at) {
  armHide();
  if (at?.isConnected && at.closest(".wt-ctx")) { at.dataset.armed = "1"; const l = at.querySelector(".wt-ml"); if (l) l.textContent = armWord(); at.focus(); }
  else {
    const el = h("div", { class: "wt-armpop", role: "status", "data-term-armed": t.id }, armWord()); document.body.append(el); TM.armEl = el;
    const r = at?.isConnected ? at.getBoundingClientRect() : null, w = el.offsetWidth, hh = el.offsetHeight;
    const left = r ? Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) : Math.max(8, (innerWidth - w) / 2), top = r ? (r.bottom + 6 + hh > innerHeight - 8 ? r.top - hh - 6 : r.bottom + 6) : 64;
    el.style.left = `${left}px`; el.style.top = `${Math.max(8, top)}px`;
  }
  TM.armT = setTimeout(armHide, ARM_MS);
}
function armHide() {
  clearTimeout(TM.armT); TM.armEl?.remove(); TM.armEl = null;
  for (const el of document.querySelectorAll(".wt-ctx [data-armed]")) { delete el.dataset.armed; const l = el.querySelector(".wt-ml"); if (l) l.textContent = T("Close", "關閉"); }
}
const termById = (id) => (TM.list || []).find((t) => t.id === id) || sbTermOf(id);
const xtermOf = (id) => (TM.panes.get(id) || TM.sbPanes.get(id))?.term || null;
async function copyText(s) {
  try { await navigator.clipboard.writeText(s); return true; } catch {}
  try { const ta = h("textarea", { style: "position:fixed;left:-9999px;opacity:0" }); ta.value = s; document.body.append(ta); ta.select(); const done = document.execCommand("copy"); ta.remove(); return done; } catch { return false; }
}
/** the right-click menu's items: one model for the Terminals page and a Mission's dock (o.dock), built as the ⋯ menu's are */
function ctxItems(t, where, o = {}) {
  const w = TM.canWrite, sb = !!t.sandbox, it = (act, en, zh, more = {}) => ({ act, en, zh, ...more });
  const ended = (TM.list || []).filter((x) => !x.running && (!o.dock || x.mission === o.mid));
  const close = w && !sb && it("close", "Close", "關閉", { attrs: { "data-term-close": t.id } });
  const groups = where === "tab" ? [
    [it("renameTab", "Rename…", "改名…"), t.cwd ? it("copyPath", "Copy folder path", "複製資料夾路徑") : null,
      o.dock ? it("openPage", "Open on the Terminals page", "在「終端機」頁打開", { href: `#/terminals/${encodeURIComponent(t.id)}` }) : null],
    [w && !t.restored && !sb && it("restart", "Restart", "重新啟動")],
    [close, w && ended.length && it("closeEnded", `Close the ended ones (${ended.length})`, `關閉已結束的（${ended.length}）`)],
  ] : [
    [it("copy", "Copy", "複製", { disabled: !o.sel, nokey: true }), w && !sb && it("paste", "Paste", "貼上"), it("selectAll", "Select all", "全選"), it("clear", "Clear the screen", "清畫面")],
    [w && it("newTab", "New tab in this folder", "在這個資料夾開新分頁"), w && !o.dock && it("splitRight", "Split right", "向右分割"), w && !o.dock && it("splitDown", "Split down", "向下分割")],
    [close],
  ];
  // a chord only where one works: the Terminals page's keys (term-keys.js); on the dock only New tab and Close
  const p = plat(), inT = inTab();
  return groups.map((g) => g.filter(Boolean)).filter((g) => g.length)
    .map((g) => g.map((x) => ({ ...x, chord: (o.dock && x.act !== "newTab" && x.act !== "close") || x.nokey || !K.KEYMAP.some((r) => r[1] === x.act) ? "" : K.useNow(x.act, p, inT) })));
}
/** Opens the right-click menu at the pointer for a terminal's tab or its body (where), on its first item; ↑ ↓ ↩ Esc as the ⋯
 *  menu. o.dock / o.mid: a Mission's dock; o.tab: the Terminals page's tab */
function ctxMenu(e, t, where, o = {}) {
  e.preventDefault(); e.stopPropagation(); ctxClose();
  const sel = where === "body" ? xtermOf(t.id)?.getSelection?.() || "" : "", c = { t, where, o: { ...o, sel }, back: document.activeElement };
  const kids = where === "tab" ? [h("div", { class: "wt-ctx-h", "data-term-ctx-head": t.id, title: t.cwd || "" }, `${o.dock ? dockName(t) : labelOf(t)} · ${folderName(t)} · ${stateText(t)}`)] : [];
  ctxItems(t, where, c.o).forEach((g, i) => { if (i || kids.length) kids.push(h("div", { class: "wt-msep", role: "separator" }));
    for (const x of g) { const label = [h("span", { class: "wt-ml" }, T(x.en, x.zh)), x.chord ? h("kbd", {}, x.chord) : null];
      kids.push(x.href ? h("a", { class: "fm-item", role: "menuitem", "data-term-ctx-mi": x.act, href: x.href, onclick: () => ctxClose() }, label)
        : h("button", { type: "button", class: "fm-item", role: "menuitem", "data-term-ctx-mi": x.act, disabled: x.disabled || null, ...x.attrs, onclick: (ev) => { ev.stopPropagation(); ctxDo(x.act, ev.currentTarget); } }, label)); } });
  const el = h("div", { class: "fm-pop wt-pop wt-ctx", role: "menu", "data-term-ctx": where, "data-term-ctx-for": t.id, "aria-label": T(`${labelOf(t)}: menu`, `${labelOf(t)}：選單`),
    onkeydown: (ev) => { const xs = [...el.querySelectorAll("[role=menuitem]:not([disabled])")], i = xs.indexOf(document.activeElement);
      if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); ctxClose(true); }
      else if (ev.key === "ArrowDown" || ev.key === "ArrowUp") { ev.preventDefault(); ev.stopPropagation(); xs[(i + (ev.key === "ArrowDown" ? 1 : -1) + xs.length) % xs.length]?.focus(); }
      else if (ev.key === "Home" || ev.key === "End") { ev.preventDefault(); ev.stopPropagation(); xs[ev.key === "Home" ? 0 : xs.length - 1]?.focus(); }
      else if (ev.key === "Tab") { ev.preventDefault(); ctxClose(true); } } }, kids);
  document.body.append(el); c.el = el; TM.ctx = c;
  // at the pointer, inside the window
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(8, Math.min(e.clientX, innerWidth - r.width - 8))}px`; el.style.top = `${Math.max(8, Math.min(e.clientY, innerHeight - r.height - 8))}px`;
  el.querySelector("[role=menuitem]:not([disabled])")?.focus({ preventScroll: true });
}
TM.ctxMenu = ctxMenu;
/** the menu goes; back: the keys go back where they were (the terminal, most often) */
function ctxClose(back = false) {
  const c = TM.ctx; if (!c) return; TM.ctx = null; c.el?.remove();
  if (!back) return;
  // a terminal or a tab that had the focus gets it back; else (a right-click left it on the page) the terminal shown does
  if (c.back?.isConnected && c.back.closest?.(".xterm, [data-dock-tab]")) c.back.focus({ preventScroll: true }); else if (onPage()) focusTerm(); else xtermOf(TM.dockSt.focus)?.focus();
}
async function ctxDo(act, el) {
  const c = TM.ctx; if (!c) return; const { t, o } = c, x = xtermOf(t.id), keys = () => { if (onPage()) focusTerm(); else xtermOf(TM.dockSt.focus)?.focus(); };
  if (act === "close") { const r = await closeTerm(t, { at: el, mid: o.mid }); if (r !== "armed") ctxClose(r === "failed"); return; }
  ctxClose();
  switch (act) {
    case "copy": if (!(await copyText(o.sel))) toast(T("The browser did not allow copying: use ⌘C", "瀏覽器不允許複製：請按 ⌘C")); keys(); break;
    case "paste": { let s = null; try { s = await navigator.clipboard.readText(); } catch {}
      if (s == null) toast(T("The browser did not allow reading the clipboard: use ⌘V", "瀏覽器不允許讀取剪貼簿：請按 ⌘V")); else if (s) x?.paste(s); keys(); break; }
    case "selectAll": x?.selectAll(); x?.focus(); break;
    case "clear": x?.clear(); keys(); break;
    case "copyPath": toast(await copyText(t.cwd || "") ? T(`Copied ${t.cwd}`, `已複製 ${t.cwd}`) : T("The browser did not allow copying", "瀏覽器不允許複製")); keys(); break;
    case "renameTab": if (o.dock) dockRename(t); else if (o.tab) { TM.ui.naming = { tab: o.tab.id }; redo(); } break;
    case "restart": if (o.dock) dockRestart(t); else termOp(t.id, "restart"); break;
    case "closeEnded": closeEnded(o); break;
    case "newTab": case "splitRight": case "splitDown": if (o.dock) dockShell(o.mid, t); else run(act); break;
  }
}
/** "Close the ended ones": every ended terminal (the dock: of its Mission) leaves the list */
async function closeEnded(o) {
  const ts = (TM.list || []).filter((x) => !x.running && !x.sandbox && (!o.dock || x.mission === o.mid)), done = [];
  for (const t of ts) { try { await postJ(`/api/terminals/${encodeURIComponent(t.id)}/close`, {}); done.push(t.id); } catch (e) { if (e.status === 404) done.push(t.id); else toast(String(e.message || e)); } }
  if (done.length) { goneHere(done, o.mid); toast(T(`Closed ${done.length} ended terminal${done.length === 1 ? "" : "s"}`, `已關閉 ${done.length} 個已結束的終端機`)); }
}
// a right-click on a tab or a terminal (this page's, a dock's) opens the menu; in the capture phase, ahead of xterm, whose own
// handler would move its input element under the pointer for the browser's menu
addEventListener("contextmenu", (e) => {
  const el = e.target?.closest ? e.target : null; if (!el || e.shiftKey) return; // Shift+right-click: the browser's own menu
  const dock = el.closest("[data-mission-dock]"), host = el.closest("[data-term-host]");
  if (dock) { const mid = dock.dataset.missionDock, tb = el.closest("[data-dock-tab-w]"), id = tb?.dataset.dockTabW || host?.dataset.termHost, t = id && termById(id);
    if (t && (tb || host)) ctxMenu(e, t, tb ? "tab" : "body", { dock: true, mid }); return; }
  if (!onPage() || !el.closest(".wt-full")) return;
  const tb = el.closest(".wt-tabs [data-term-tab]");
  if (tb) { const tab = TM.lay.tabs.find((x) => x.id === tb.dataset.termTab), t = termOf(focusPane(tab)); if (t) ctxMenu(e, t, "tab", { tab }); return; }
  const pe = host?.closest(".wt-pane[data-pane]"), tab = curTab(), pn = pe && panesOf(tab?.root).find((x) => x.id === pe.dataset.pane), t = termOf(pn);
  if (!t) return;
  if (tab.focus !== pn.id) { tab.focus = pn.id; saveLay(); markFocus(); }
  ctxMenu(e, t, "body", { tab });
}, true);
// a press anywhere but a Close control (or the menu) puts the armed Close down again
addEventListener("pointerdown", (e) => { if (TM.ctx && !e.target.closest?.(".wt-ctx")) ctxClose(); if (TM.arm && !e.target.closest?.("[data-pane-act=close], [data-dock-tab-close], [data-dock-close], .wt-ctx")) { TM.arm = null; armHide(); } }, true);
addEventListener("focusin", (e) => { if (TM.ctx && !e.target.closest?.(".wt-ctx")) ctxClose(); });
addEventListener("hashchange", () => { ctxClose(); armHide(); });
// the Mission page's dock has two of the Terminals page's keys: New tab (⌘T; ⌥T in a browser tab) opens a shell there, as its
// +, from anywhere on the page; Close (⌘W; ⌥W) closes the terminal the dock shows, as its ×, while the focus is in the dock
// (a working one asks twice, closeTerm). Capture phase, ahead of xterm, so the chord never also reaches the shell.
addEventListener("keydown", (e) => {
  if (onPage() || e.isComposing || !TM.canWrite) return;
  const dock = document.querySelector("[data-mission-dock]"), mid = dock?.dataset.missionDock; if (!mid) return;
  const hit = K.lookup(e, plat(), inTab()); if (hit?.act !== "newTab" && hit?.act !== "close") return;
  if (hit.act === "close" && !dock.contains(document.activeElement)) return;
  e.preventDefault(); e.stopPropagation();
  if (hit.act === "newTab") { dockShell(mid); return; }
  const t = dockTerms(mid).find((x) => x.id === TM.dockSt.focus);
  if (t && !t.sandbox) closeTerm(t, { at: document.querySelector(`[data-dock-tab="${CSS.escape(t.id)}"]`), mid });
}, true);
/** + on the dock (and New tab in this folder there): a shell in the lead's folder (or the given terminal's), on this
 *  Mission, opened on the dock with the keys; no jump to the Terminals page */
async function dockShell(mid, from = null) {
  if (!TM.canWrite || TM.busy) return;
  const lead = dockTerms(mid).find((t) => t.role === "lead"), src = from || lead || dockTerms(mid).find((t) => !t.sandbox) || null;
  const folder = TM.missions.find((m) => m.id === mid)?.folders?.[0]?.path;
  const body = src?.sandbox ? (src.sandbox.worktree ? { mission: mid, round: src.sandbox.run } : folder ? { mission: mid, cwd: folder } : null) : src ? { from: src.id } : folder ? { mission: mid, cwd: folder } : null;
  if (!body) { location.hash = `#/terminals?mission=${encodeURIComponent(mid)}`; return; } // no folder known here: the launcher says what to do
  const shown = xtermOf(TM.dockSt.focus), size = shown ? { cols: shown.cols, rows: shown.rows } : { cols: 120, rows: 32 };
  TM.busy = true;
  try { const j = await postJ("/api/terminals", { ...size, ...body, preset: "shell" }); await load(); dockFocus(j.terminal.id); }
  catch (e) { toast(String(e.message || e)); } finally { TM.busy = false; }
}
async function dockRestart(t) {
  try { const j = await postJ(`/api/terminals/${encodeURIComponent(t.id)}/restart`, {}); await load(); dockFocus(j.terminal.id); }
  catch (e) { toast(String(e.message || e)); }
}
/** Rename… on a dock tab: a field by the tab; Enter keeps (an empty name goes back to the terminal's own), Esc cancels */
function dockRename(t) {
  const tb = document.querySelector(`[data-dock-tab="${CSS.escape(t.id)}"]`), r = tb?.getBoundingClientRect(); if (!r) return;
  document.querySelector("[data-dock-naming]")?.remove();
  let done = false;
  const end = (keep) => { if (done) return; done = true; if (keep) { const v = input.value.trim(); if (v && v !== labelOf(t)) TM.dockNames[t.id] = v; else delete TM.dockNames[t.id];
      try { localStorage.setItem("crew.dock.names", JSON.stringify(TM.dockNames)); } catch {} }
    box.remove(); TM.dockRedraw?.(); requestAnimationFrame(() => document.querySelector(`[data-dock-tab="${CSS.escape(t.id)}"]`)?.focus()); };
  const input = h("input", { type: "text", autocomplete: "off", spellcheck: "false", value: dockName(t), "aria-label": T("Tab name", "分頁名稱"),
    onkeydown: (e) => { if (e.isComposing) return; if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); end(true); } else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(false); } },
    onblur: () => end(true) });
  const box = h("div", { class: "fm-pop wt-ctx wt-dname", "data-dock-naming": t.id, style: `left:${Math.max(8, Math.min(r.left, innerWidth - 248))}px;top:${r.bottom + 4}px` }, input);
  document.body.append(box); input.focus(); input.select();
}

// ---------- the page ----------
const warnText = (path) => T(`Not sandboxed: runs with your user's full permissions in ${path}`, `不在沙箱內：以你的使用者完整權限在 ${path} 執行`);
// The launcher (the prototype's new-session flow, as far as Studio has the data): the Mission first (a terminal belongs to
// one), then the folder (one the Mission knows: its folders and its PRs' repository checkouts, or one chosen in Finder now,
// which joins its materials), the agent presets as one compact row, the sandbox warning naming the folder as one quiet line,
// and a command of the captain's own. Inline in the empty pane area, and the same as a popover over the panes (Launch…, ⌥⌘N)
function launcher(pop) {
  if (!TM.canWrite) return h("div", { class: "card x-pad wt-ro", "data-term-readonly": "1" }, h("b", {}, T("View only", "只能檢視")),
    h("p", { class: "faint" }, T("On a phone you can watch terminals and their state. Typing, starting and stopping happen on the Mac.", "手機上可以看終端機與狀態；輸入、啟動和停止要在 Mac 上做。")));
  const ms = TM.missions.filter((m) => m.status !== "done"), m = usable(TM.mission), fs = m?.folders || [], ready = !!(m && TM.cwd && fs.some((f) => f.path === TM.cwd));
  const msel = h("select", { id: "termMission", "aria-label": T("Mission", "任務目標"), onchange: (e) => { TM.mission = e.target.value; store.set("crew.term.mission", TM.mission); TM.cwd = ""; pickDefaults(); relaunch(pop, "#termMission"); } },
    ms.map((x) => h("option", { value: x.id, selected: x.id === TM.mission }, `${x.emoji ? `${x.emoji} ` : ""}${x.title}`)));
  const fsel = h("select", { id: "termFolder", "aria-label": T("Folder", "資料夾"), disabled: !fs.length, onchange: (e) => { TM.cwd = e.target.value; store.set("crew.term.cwd", TM.cwd);
      // the warning follows the folder in place: a re-render now would replace a command field the captain is typing in
      const w = document.querySelector("[data-term-warning]"); if (w) { w.textContent = warnText(TM.cwd); w.title = warnText(TM.cwd); } } },
    fs.length ? fs.map((f) => h("option", { value: f.path, selected: f.path === TM.cwd, title: f.path, "data-folder-kind": f.kind }, f.kind === "repo" ? `${f.label} · ${baseName(f.path)}` : f.label))
      : h("option", { value: "" }, T("No folder yet", "還沒有資料夾")));
  const pick = TM.pathPicker && m ? h("button", { type: "button", class: "btn", "data-term-pick": "1", disabled: TM.picking || null, title: T("Choose a folder in Finder: it joins the Mission's materials", "在 Finder 選資料夾：它會加進任務目標的資料"),
    onclick: () => pickFolder(pop) }, icon("folder", "ic sm"), TM.picking ? T("Choosing…", "選擇中…") : T("Choose folder…", "選資料夾…")) : null;
  const cmd = h("input", { id: "termCmd", type: "text", placeholder: T("Custom command, e.g. npm run dev", "自訂指令，例如 npm run dev"), value: TM.cmd, autocomplete: "off", spellcheck: "false",
    oninput: (e) => { TM.cmd = e.target.value; }, onkeydown: (e) => { if (e.key === "Enter" && TM.cmd.trim() && ready) { e.preventDefault(); start({ mission: TM.mission, cwd: TM.cwd, command: TM.cmd }, placeOf(pop)); } } });
  const lbl = (en, zh, f) => h(f ? "label" : "div", { class: "wt-lab", for: f || null }, T(en, zh));
  return h("div", { class: `card wt-new${pop ? " wt-popped" : ""}`, "aria-label": T("Launch an agent or a command", "啟動 agent 或指令") },
    h("div", { class: "wt-new-h" }, icon("play", "ic sm"), h("b", {}, T("Launch an agent or a command", "啟動 agent 或指令")), h("kbd", {}, K.useNow("launch", plat(), inTab()))),
    lbl("Mission", "任務目標", ms.length ? "termMission" : null),
    ms.length ? h("div", { class: "wt-row" }, m ? missionMark(m) : null, msel)
      : h("p", { class: "wt-hint", "data-term-nomission": "1" }, T("A terminal belongs to a Mission. Start one first: ", "終端機屬於任務目標，先建立一個："), h("a", { href: "#/missions" }, T("New Mission", "新任務目標"))),
    m ? [lbl("Folder", "資料夾", "termFolder"), h("div", { class: "wt-row" }, fsel, pick),
      fs.length ? null : h("p", { class: "wt-hint", "data-term-nofolder": "1" }, pick ? T("This Mission knows no folder yet: choose one in Finder, or add one to its materials.", "這個任務目標還沒有資料夾：在 Finder 選一個，或加到它的資料。")
        : [T("This Mission knows no folder yet: add one to its ", "這個任務目標還沒有資料夾：加一個到它的"), h("a", { href: `#/mission/${encodeURIComponent(m.id)}` }, T("materials", "資料")), T(" (a path ending in /).", "（以 / 結尾的路徑）。")])] : null,
    lbl("Agent", "Agent"),
    h("div", { class: "wt-presets" }, TM.presets.map((p) => { const a = AGENT[p.kind] || AGENT[p.id] || AGENT[String(p.id).split("-")[0]];
      return h("button", { type: "button", class: "wt-preset", "data-preset": p.id, disabled: TM.busy || !ready, title: p.path, onclick: () => start({ mission: TM.mission, cwd: TM.cwd, preset: p.id }, placeOf(pop)) },
        h("span", { class: "wt-ag", "aria-hidden": "true" }, a ? a[0] : "▸"), p.label); })),
    ready ? h("p", { class: "wt-warn", "data-term-warning": "1", title: warnText(TM.cwd) }, warnText(TM.cwd)) : null,
    lbl("Command", "指令", "termCmd"),
    h("div", { class: "wt-row" }, cmd, h("button", { type: "button", class: "btn primary", "data-term-run": "1", disabled: TM.busy || !ready, onclick: () => TM.cmd.trim() && start({ mission: TM.mission, cwd: TM.cwd, command: TM.cmd }, placeOf(pop)) }, T("Run", "執行"))),
    pop ? [lbl("Open in", "開在"), h("div", { class: "seg wt-openin", role: "group", "aria-label": T("Open in", "開在") },
      [["tab", "New tab", "新分頁"], ["right", "Split right", "向右分割"], ["down", "Split down", "向下分割"]].map(([k, en, zh]) => h("button", { type: "button", "data-open-in": k, "aria-pressed": String(TM.openIn === k),
        onclick: (e) => { TM.openIn = k; e.currentTarget.parentElement.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.openIn === k))); } }, T(en, zh)))),
      h("div", { class: "wt-new-f" }, h("span", { class: "faint" }, T("Closing a pane never stops it: it stays in the session list.", "關掉窗格不會停掉它；它會留在 session 列表。")),
        h("button", { type: "button", class: "btn ghost", "data-term-launch-cancel": "1", onclick: () => { TM.showNew = false; redo(); } }, T("Cancel", "取消")))] : null);
}
// while the captain types in a terminal the page is not rebuilt (that would take the focus away): the list and the
// terminal's header are patched in place, the terminal itself stays where it is
function patchPage() {
  // the launcher (busy, presets), unless the captain is in it, and the list beside it
  const nw = document.querySelector(".wt-new"); if (nw && !nw.contains(document.activeElement)) nw.replaceWith(launcher(nw.classList.contains("wt-popped")));
  const tab = curTab(), t = termOf(focusPane(tab));
  // the list under its toolbar takes the new rows in place (public/list-tools.js): its search box is never replaced
  const sec = document.querySelector("[data-term-detail]"), stage = sec?.querySelector(":scope > .wt-stage");
  // a pane whose terminal went (a shell that exited leaves the list) or left the tabs (a restart ended it): drawn again
  // now, unless the captain is typing in a field (another terminal, the go-to picker, a tab's name, the command field:
  // the app's own deferral, soft(), waits for its blur); the gone terminal's own input is no field to keep
  const inTabs = new Set(TM.lay.tabs.flatMap((x) => panesOf(x.root).map((pn) => pn.term)));
  if (sec && (!tab || panesOf(tab.root).some((pn) => !termOf(pn)) || [...sec.querySelectorAll(".wt-pane[data-term-pane]")].some((e) => !inTabs.has(e.dataset.termPane)))) {
    const a = document.activeElement, own = a && [...TM.panes.entries()].some(([id, pn]) => pn.host.contains(a) && (!inTabs.has(id) || !TM.list.some((x) => x.id === id)));
    const editing = a && !own && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable);
    if (!editing) { redo(); return; }
    // soft() waits for an input, a textarea or a select; a contenteditable (none on this page today) waits here
    if (a.isContentEditable && !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { a.addEventListener("blur", () => redraw(), { once: true }); return; }
    return soft();
  }
  // a focus the page does not show: the page is drawn again
  if (!sec || !stage || !t || sec.dataset.termDetail !== t.id || panesOf(tab.root).some((pn) => !termOf(pn))) return soft();
  const tabs = document.querySelector(".wt-tabs"); if (tabs) { tabs.replaceChildren(...tabEls()); tabsOver(); }
  patchChrome(tab, t);
  for (const k of [...sec.children]) if (k !== stage) k.remove();
  for (const k of detailHead(t)) if (k) sec.insertBefore(k, stage);
  // a pane's notice is replaced only when it says something new
  for (const el of stage.querySelectorAll(".wt-pane[data-pane]")) { const tt = termOf(panesOf(tab.root).find((x) => x.id === el.dataset.pane)); if (!tt) continue;
    const was = el.querySelector(":scope > .wt-gone"), nb = goneNote(tt); if (was && nb) { if (!was.isEqualNode(nb)) was.replaceWith(nb); } else if (was) was.remove(); else if (nb) el.prepend(nb); }
  // the ⋯ menu follows the focused terminal (Stop becomes Remove, Send for review becomes ready), keeping the item in focus
  const xs = menuItemsOn(), at = xs.indexOf(document.activeElement); menuSync(TM.ui.menu && at >= 0 ? at : null);
}
// the session list, the panes' headers and the status bar follow the list in place, each only when it says something new
// (a header's button is never swapped under a click), the list keeping its scroll and the row that has the keyboard
function patchChrome(tab, ft) {
  const swap = (old, nw) => { if (!old || old.isEqualNode(nw)) return; const a = document.activeElement, had = old.contains(a) && a !== old ? [...old.querySelectorAll("a, button")].indexOf(a) : -1, top = old.scrollTop;
    old.replaceWith(nw); nw.scrollTop = top; if (had >= 0) nw.querySelectorAll("a, button")[had]?.focus({ preventScroll: true }); };
  swap(document.querySelector(".wt-sl-body"), h("div", { class: "wt-sl-body" }, sessionBody(ft)));
  const foot = document.querySelector(".wt-sl-foot"), nf = sessionList(ft).querySelector(".wt-sl-foot"); swap(foot, nf);
  const counts = document.querySelector(".wt-sb-counts"), nc = statusBar().querySelector(".wt-sb-counts");
  if (counts && counts.dataset.termCounts !== nc.dataset.termCounts) { counts.dataset.termCounts = nc.dataset.termCounts; counts.replaceChildren(...nc.childNodes); }
  for (const el of document.querySelectorAll(".wt-stage .wt-pane[data-pane]")) { const pn = panesOf(tab.root).find((x) => x.id === el.dataset.pane), tt = termOf(pn); if (!tt) continue;
    swap(el.querySelector(":scope > .wt-ph"), paneHead(tt, pn, tab)); }
}
// Send for review (docs/units/branch-intake.md): a finished terminal whose checkout is a branch with commits beyond base
// goes to code-firstmate's "From existing branch": spec card, scope, checks at base and head, review, fixes, merge card.
// Where its checkout is and why it cannot go yet are the ⋯ menu's (its head and its item); null: nothing to send.
function reviewState(t) {
  // nothing to say while there is nothing to send: no commit beyond the base known (a running agent's end is not known yet)
  const g = t.git?.end || t.git?.start; if (!t.review && !(g?.commits > 0)) return null;
  const where = g ? h("span", {}, g.branch ? `${g.branch} · ` : "", g.commits != null ? T(`${g.commits} commit(s) beyond ${g.base}`, `比 ${g.base} 多 ${g.commits} 個 commit`) : String(g.head ?? "").slice(0, 10)) : null;
  const why = t.review || !TM.canWrite ? null : t.running ? T("Send for review once the agent has finished", "agent 做完後才能送審")
    : !t.git?.end && t.stopped ? T("Studio stopped this terminal and did not record where its checkout ended: start a new terminal", "Studio 停掉這個終端機時沒記下 checkout 停在哪：請開新的終端機")
    : !t.git?.end?.commits ? T("No commits beyond the base to review: commit the work on a branch", "沒有比 base 新的 commit 可送審：先在 branch 上 commit") : null;
  return { where, why };
}
// a refusal stays over the terminal, in the captain's language, until the next try (a toast alone passed unseen on the
// live board): the one line the page adds above a terminal, and only then
function refusedLine(t) {
  const refused = TM.refused.get(t.id); if (!refused) return null; const [en, zh] = refused.split(" / ");
  return h("p", { class: "wt-refused", role: "alert", "data-term-review-error": t.id }, T("Send for review was refused: ", "送審被拒："), T(en, zh || en));
}
// a terminal listed from its record after Studio restarted: nothing re-attached; Studio stopped it, or it had ended before
const restoredNote = (t) => !t.restored ? null : h("p", { class: "faint wt-restored", "data-term-restored": t.stopped || "ended" },
  t.stopped === "studio-stopped" ? T("From before Studio restarted: Studio stopped it while it ran. Its output is the transcript.", "Studio 重新啟動前的終端機：它還在跑時被 Studio 停掉了。輸出是它的紀錄。")
    : T("From before Studio restarted: it had ended. Its output is the transcript.", "Studio 重新啟動前的終端機：它已經結束了。輸出是它的紀錄。"));
// over the terminal only what needs the captain now: a refused Send for review. Its name, command, state, question,
// and branch are the ⋯ menu's; Stop, Restart and Remove are its items and keys
const detailHead = (t) => [refusedLine(t)];
function viewTerminals(arg) {
  if (TM.list === null) { load(); return h("div", { class: "page" }, h("div", { class: "skel", style: "height:240px" })); }
  // a terminal no longer listed loses its stream
  queueMicrotask(muxSync);
  // the terminal page takes the window (body[data-focus="terminal"], app.js pageFocus): one layout in every state
  return focusView(arg);
}
routes.terminals = viewTerminals;
viewTerminals.focus = "terminal"; // app.js pageFocus: the rail, no chat panel, the terminal takes the window
load();
})();
