// Missions (phase 1): a goal the captain is driving, with the Tasks, PRs, materials and asks that serve it. Studio opens here.
//   #/missions         the overview: one row per Mission, done ones folded; the Unfiled notice; the new-Mission card (from a
//                      document by default: read, edit the draft, create; or just a name)
//   #/mission/<id>     one Mission, the roomy page: two header lines (title, ⋯; the goal and a fold with Done when and the
//                      repositories), one line only when something waits on the captain (amber) or it is paused (slate),
//                      then the dock to the window's foot (the Mission's live terminals, public/terminals.js TM.dockEl), its
//                      tab row carrying the Mission's PRs as chips and their popover; ⋯ 資料與詢問 a sheet with Tasks and links,
//                      Materials, Asks
//   #/unfiled          the work no active or paused Mission claims, each with an "Add to Mission" picker
// A PR's words and chips are the Pull requests page's own (public/prs.js window.crewPrView), from the same PR watch row.
// Also the sidebar's Missions section (under the Missions item) and the Unfiled count. Data: GET /api/missions, /api/missions/<id>, /api/missions/unfiled
// (src/mission-routes.ts); writes POST there over the page's session. Every user value is a text child of h(), never markup.
// Freshness: the page's one stream (wrun, scard, prs), a room's events on a Mission page, the stream's (re)connect and the tab becoming visible refetch what is
// open, at most once a second. Loaded after projects.js, before backbone.js.
(() => {
const MS = { list: null, listErr: null, pages: new Map(), unfiled: null, unfiledErr: null, at: 0, timer: null, busy: false, again: false,
  draft: "", focusNew: false, newErr: null, open: new Map(), seen: new Set(), errs: new Map(), me: null, finishing: new Set(), picking: null, deleting: null,
  intake: { ref: "", text: "", pasting: false, busy: null, err: null, draft: null, quick: false },
  mats: new Map(), want: null, roomDefault: new Map(), forms: new Map(), skills: null, explain: null, ui: new Map(), fresh: new Set(), held: false, sheet: false };
const STAGES = ["review", "fix", "merge", "rolling", "live"];
const STAGE_WORD = { review: ["In review", "審查中"], fix: ["Needs a fix", "待修正"], merge: ["Ready to merge", "可合併"], rolling: ["Rolling out", "部署中"],
  live: ["Live", "已上線"], closed: ["Closed", "已關閉"], unknown: ["Stage unknown", "階段未知"] };
const RUN_WORD = { running: ["Running", "進行中", "run"], waiting: ["Waits on you", "等你處理", "human"], succeeded: ["Done", "完成", "ok"], failed: ["Failed", "失敗", "bad"],
  cancelled: ["Stopped", "已停止", ""], paused: ["Paused", "已暫停", "warn"], queued: ["Queued", "排隊中", ""] };
const ASK_WORD = { open: ["To ask", "待詢問"], asked: ["Asked", "已詢問"], answered: ["Answered", "已回覆"], confirmed: ["Confirmed", "已確認"] };
const STATUS_WORD = { active: ["Active", "進行中"], paused: ["Paused", "暫停"], done: ["Done", "完成"] };
const MAT_ICON = { link: "link", pr: "pr", file: "doc", folder: "folder", artifact: "library", room: "monitor" };
const SOURCE_WORD = { manual: ["added by you", "你加的"], here: ["from Here", "來自 Here"], task: ["from a Task", "來自任務"], suggested: ["suggested", "建議"] };
const W = (pair) => (pair ? T(pair[0], pair[1]) : "");
const LX = (o) => (o ? T(o.en ?? "", o["zh-TW"] ?? o.tw ?? o.en ?? "") : "");
const enc = encodeURIComponent;
const getJ = async (u) => { const r = await fetch(u); let j = {}; try { j = await r.json(); } catch {} if (!r.ok) { const e = new Error(j.error || `HTTP ${r.status}`); e.status = r.status; throw e; } return j; };
const postJ = async (u, b) => { const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b ?? {}) }); let j = {}; try { j = await r.json(); } catch {} if (!r.ok || j.error) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { code: j.code, status: r.status }); return j; };
/** a refusal the server words twice ("English / 中文") in the page's language; any other text as it is */
const said = (t) => { const s = String(t ?? ""), cjk = /[\u3400-\u9fff]/; for (let at = s.lastIndexOf(" / "); at > 0; at = s.lastIndexOf(" / ", at - 1)) if (!cjk.test(s.slice(0, at))) return cjk.test(s.slice(at)) ? T(s.slice(0, at), s.slice(at + 3)) : s; return s; };
const mine = () => ["missions", "mission", "unfiled"].includes(S.route?.name);
/** a paired phone reads Missions but every write is the Mac's (the routes answer 403 desktopOnly): no write control is drawn */
const ro = () => MS.me?.kind === "phone";
const roNote = () => h("span", { class: "ms-ro", "data-mission-readonly": "1" }, icon("monitor", "ic sm"), " ", T("Read-only on a phone: make changes on the Mac.", "手機上只能看：要修改請在 Mac 上。"));
const curId = () => (S.route?.name === "mission" && S.route.arg ? S.route.arg : null);
/** a Mission's colour, from the avatar palette: M-01 is 1, M-07 is 1 again */
const hue = (id) => { const n = parseInt(String(id).replace(/\D/g, ""), 10); return `ms-c${Number.isFinite(n) && n > 0 ? ((n - 1) % 6) + 1 : 1}`; };
const markOf = (m, cls = "") => h("span", { class: `pmark ms-mark ${hue(m.id)} ${cls}`.trim(), "aria-hidden": "true" }, m.emoji || (m.title || "?").trim().slice(0, 1).toUpperCase());
const isUrl = (s) => /^https?:\/\//i.test(String(s || ""));
/** the row staggers in on the page's first draw after a navigation, and never on a refresh */
const enter = (key) => { if (MS.seen.has(key)) return () => null; MS.seen.add(key); let i = 0; return () => ({ class: "ms-in", style: `--i:${Math.min(i++, 6)}` }); };
const withIn = (attrs, anim) => { const a = anim(); if (!a) return attrs; return { ...attrs, class: `${attrs.class || ""} ${a.class}`.trim(), style: `${attrs.style ? attrs.style + ";" : ""}${a.style}` }; };
/** a write takes the focus out of the field it came from, so the redraw is not held for it (app.js soft) */
const inField = () => { const a = document.activeElement; return a && $("#view")?.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) ? a : null; };
const release = () => inField()?.blur();
/** not when the captain is in a field already: they went on to it while something was saved or opened (every write leaves its own first) */
const refocus = (sel) => requestAnimationFrame(() => { if (inField()) return; const el = document.querySelector(sel); if (el) el.focus({ preventScroll: true }); });
/** a redraw keeps the keyboard's place: the button or link it was on is found again by its key (app.js render) */
const keeping = (draw) => { render.restore = true; try { draw(); } finally { render.restore = false; } };
const redraw = () => { drawSide(); if (curId() && pressing) { MS.held ||= true; return; } if (curId() && paint(true)) return; if (mine()) keeping(soft); };
/** the page's own write or refusal draws at once: the focus has left the field (release), so nothing is held for it */
const own = () => { drawSide(); if (curId() && paint(false)) return; if (mine()) keeping(render); };

// ---------- reads ----------
/** an answer of another shape (an older server, a stub that answers {} to every /api path) reads as unreadable, never as a crash */
const shaped = (j, keys) => { if (!j || typeof j !== "object" || !keys.every((k) => Array.isArray(k.split(".").reduce((o, x) => o?.[x], j)))) throw new Error("unexpected answer"); return j; };
async function loadList() { try { MS.list = shaped(await getJ("/api/missions"), ["missions"]); MS.listErr = null; } catch (e) { MS.listErr = e; } }
async function loadPage(id) { const st = MS.pages.get(id) || {}; try { st.data = shaped(await getJ(`/api/missions/${enc(id)}`), ["tasks", "prs", "materials", "mission.done", "mission.asks", "pending.cards", "pending.answers"]); st.err = null; } catch (e) { st.err = e; } MS.pages.set(id, st); }
async function loadUnfiled() { try { MS.unfiled = shaped(await getJ("/api/missions/unfiled"), ["tasks", "prs", "cards"]); MS.unfiledErr = null; } catch (e) { MS.unfiledErr = e; } }
/** refetch the list and what is open; never more than once a second (a burst of events is one refetch) */
function refresh(now = false) {
  const wait = 1000 - (Date.now() - MS.at);
  if (!now && wait > 0) { if (!MS.timer) MS.timer = setTimeout(() => { MS.timer = null; refresh(true); }, wait); return; }
  if (MS.busy) { MS.again = true; return; }
  MS.busy = true; MS.at = Date.now();
  const id = curId(), jobs = [loadList()];
  if (id) jobs.push(loadPage(id));
  if (S.route?.name === "unfiled") jobs.push(loadUnfiled());
  Promise.all(jobs).finally(() => { MS.busy = false; redraw(); if (MS.again) { MS.again = false; refresh(); } });
}
/** after the page's own write: the list and the open page at once */
async function after(id) { MS.at = Date.now(); for (const k of [...MS.pages.keys()]) if (k !== id) MS.pages.delete(k); // another Mission may have changed: it loads afresh
  await Promise.all([loadList(), id ? loadPage(id) : null, S.route?.name === "unfiled" ? loadUnfiled() : null]); own(); }

// ---------- the sidebar section ----------
function drawSide() {
  const side = $(".side"), nav = $(".nav"); if (!side || !nav) return;
  // the section sits right under the Missions item (public/backbone.js keeps it there; before the item exists, first in the menu)
  let sec = side.querySelector("[data-missions-nav]");
  if (!sec) { sec = h("section", { class: "nav-proj nav-mis", "data-missions-nav": "1" }); const mi = nav.querySelector('.nav-item[data-view="missions"]'); if (mi) mi.after(sec); else nav.prepend(sec); }
  sec.setAttribute("aria-label", T("Missions", "任務目標"));
  // + New Mission closes the list, as in the approved design; never a .nav-item, so the sidebar never re-arranges for it
  const add = ro() ? null : h("button", { class: "nav-mis-add", type: "button", "data-mission-add": "1", "data-tip": T("New Mission", "新任務目標"), title: T("New Mission", "新任務目標"), onclick: openNew },
    icon("plus", "ic sm"), h("span", { class: "nl" }, T("New Mission", "新任務目標")));
  let body;
  if (MS.list === null && !MS.listErr) body = [h("div", { class: "skel pj-side-skel" })];
  else if (!MS.list) body = [h("div", { class: "pj-side-msg bad", role: "status" }, T("Missions unreadable", "無法讀取任務目標"))];
  else {
    const live = MS.list.missions.filter((m) => m.status !== "done");
    body = live.map(sideRow);
  }
  sec.hidden = !!MS.list && !MS.list.missions.some((m) => m.status !== "done");
  sec.replaceChildren(h("div", { class: "nav-proj-list" }, ...body), add);
  // the backbone item carries how much waits on the captain across Missions
  const n = (MS.list?.missions || []).filter((m) => m.status !== "done").reduce((a, m) => a + waitCount(m), 0);
  const item = document.querySelector('.nav-item[data-view="missions"]');
  if (item) { let c = item.querySelector(".count"); if (!c) { c = h("span", { class: "count attn", "data-missions-count": "1" }); item.append(c); } c.hidden = !n; c.textContent = n ? String(n) : ""; }
  // Unfiled counts what the overview's one line counts: PRs not live yet, Tasks and cards in no Mission
  const u = MS.list?.unfiled, un = u ? (u.prsOpen || 0) + (u.tasks || 0) + (u.cards || 0) : 0, uc = document.getElementById("navUnfiled");
  if (uc) { uc.hidden = !un; uc.textContent = un ? String(un) : ""; }
}
function sideRow(m) {
  const cur = curId() === m.id, n = waitCount(m);
  const line = m.status === "paused" ? T("Paused", "暫停") : m.done.total ? T(`${m.done.checked}/${m.done.total} done`, `完成 ${m.done.checked}/${m.done.total}`) : m.running ? T(`${m.running} running`, `${m.running} 進行中`) : T("Active", "進行中");
  return h("a", { class: `pj-item${m.status === "paused" ? " off" : ""}`, href: `#/mission/${enc(m.id)}`, "data-mission-nav": m.id, "data-tip": m.title, "aria-current": cur ? "page" : null },
    markOf(m), h("span", { class: "pn" }, m.title),
    n ? h("span", { class: "count attn", title: T(`${n} waiting on you`, `${n} 件等你處理`) }, String(n)) : h("span", { class: "count" }),
    h("span", { class: "ps" }, h("i", { class: `sdot ${n ? "human" : m.running ? "run" : ""}`.trim() }), h("span", {}, line)));
}
function openNew() { MS.focusNew = true; if (S.route?.name === "missions") { release(); own(); refocus("[data-mission-new] input"); } else location.hash = "#/missions"; }

// ---------- the overview ----------
/** what no active Mission follows, in one line at the top, to Unfiled: the PRs not live yet first, then Tasks and cards
 *  waiting on the captain, each only when there is any (a PR already live needs no following) */
function unfiledNotice() {
  const u = MS.list?.unfiled; if (!u) return null;
  const prs = u.prsOpen || 0, tasks = u.tasks || 0, cards = u.cards || 0; if (!(prs + tasks + cards)) return null;
  const en = [prs ? (prs === 1 ? "1 PR not live yet" : `${prs} PRs not live yet`) : null, tasks ? (tasks === 1 ? "1 Task" : `${tasks} Tasks`) : null, cards ? (cards === 1 ? "1 card waiting on you" : `${cards} cards waiting on you`) : null].filter(Boolean);
  const tw = [prs ? `${prs} 個還沒上線的 PR` : null, tasks ? `${tasks} 個任務` : null, cards ? `${cards} 張等你處理的卡片` : null].filter(Boolean);
  const one = en.length === 1 && (prs === 1 || tasks === 1 || cards === 1);
  const enLine = `${en.length > 1 ? `${en.slice(0, -1).join(", ")} and ${en.at(-1)}` : en[0]} ${one ? "is" : "are"} in no Mission`;
  return h("a", { class: "ms-unfiled", href: "#/unfiled", "data-unfiled-notice": "1", "data-unfiled-prs": String(prs), "data-unfiled-tasks": String(tasks), "data-unfiled-cards": String(cards) },
    icon(prs ? "pr" : "inbox", "ic sm"), h("span", {}, T(enLine, `${tw.join("、")}${/[A-Za-z0-9]$/.test(tw.at(-1)) ? " " : ""}沒有歸到任何任務目標`)), icon("chev", "ic sm"));
}
// ---------- a new Mission: from a document by default, or just a name ----------
// The captain gives a GitHub issue or PR, a path (or Finder), pasted text or a link; Studio reads it and answers a draft
// (POST /api/missions/intake, which creates nothing). Every field of the draft is the captain's to change, any item can be
// left out, and Create sends it all in one write (POST /api/missions). Every edit is kept in MS.intake as it is typed, so a
// redraw never loses it. "Just a name" is the quick form as before.
const IN = () => MS.intake;
const GH_REF = /^[\w.-]+\/[\w.-]+#\d+$/, GH_URL = /^https?:\/\/(?:www\.)?github\.com\/[\w.-]+\/[\w.-]+\/(?:issues|pull)\/\d+/i;
/** what the field holds, as the intake route's source; null when it is none of them */
function sourceOf(v) {
  v = v.trim(); if (!v) return null;
  if (GH_REF.test(v) || GH_URL.test(v)) return { kind: "github", ref: v };
  if ((v.startsWith("/") && !v.startsWith("//")) || v.startsWith("~/")) return { kind: "file", path: v };
  if (isUrl(v)) return { kind: "url", url: v };
  return null;
}
const inErr = (en, tw) => { IN().err = T(en, tw); IN().busy = null; release(); own(); };
async function readSource(src) {
  const st = IN(); if (st.busy) return;
  st.busy = "read"; st.err = null; release(); own();
  try {
    const r = await fetch("/api/missions/intake", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ source: src }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(T(j.error || `HTTP ${r.status}`, j.tw || j.error || `HTTP ${r.status}`));
    const d = Array.isArray(j.done) && Array.isArray(j.materials) ? j : null; if (!d) throw new Error(T("Studio answered something unexpected.", "Studio 的回覆不對。"));
    st.draft = { from: j.from || { kind: src.kind, label: "" }, title: String(d.title || ""), goal: String(d.goal || ""), prs: Array.isArray(d.prs) ? d.prs : [],
      done: d.done.map((x) => ({ text: String(x.text || ""), checked: x.checked === true, keep: true })),
      materials: d.materials.map((x) => ({ kind: x.kind, ref: x.ref, title: x.title || x.ref, keep: true })),
      notes: Array.isArray(d.notes) ? d.notes : [], add: "" };
    st.busy = null; own(); refocus("[data-draft-title]");
  } catch (e) { st.busy = null; st.err = e.message; own(); refocus("[data-intake-ref]"); }
}
function readNow() {
  const st = IN();
  if (st.pasting && st.text.trim()) return readSource({ kind: "text", text: st.text });
  const src = sourceOf(st.ref);
  if (!src) return st.ref.trim() || !st.pasting ? inErr("Paste a GitHub issue or PR (owner/repo#12 or its link), a path (/… or ~/…) or a link, or paste the text.", "貼上 GitHub issue 或 PR（owner/repo#12 或它的連結）、路徑（/… 或 ~/…）或連結，或直接貼上文字。")
    : inErr("Paste the text first.", "請先貼上文字。");
  readSource(src);
}
/** Finder: the first thing chosen, which must be a file; it is read at once */
async function pickDoc() {
  const st = IN(); if (st.busy || MS.picking) return;
  st.busy = "pick"; st.err = null; own();
  try {
    const r = await fetch("/api/missions/pick-paths", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(T(j.error || `HTTP ${r.status}`, j.tw || j.error || `HTTP ${r.status}`));
    st.busy = null;
    if (j.cancelled || !Array.isArray(j.paths) || !j.paths.length) return own();
    const f = j.paths.find((x) => !x.folder);
    if (!f) return inErr("That is a folder. Choose one file.", "這是資料夾，請選一個檔案。");
    st.ref = f.path; st.pasting = false; readSource({ kind: "file", path: f.path });
  } catch (e) { st.busy = null; st.err = e.message; own(); }
}
async function createDraft() {
  const st = IN(), d = st.draft; if (!d || st.busy) return;
  const title = d.title.trim();
  if (!title) { st.err = T("Give the Mission a title.", "替任務目標取個名字。"); release(); own(); refocus("[data-draft-title]"); return; }
  const mats = d.materials.filter((x) => x.keep);
  // a PR is linked only while its material is kept
  const prs = d.prs.filter((p) => mats.some((x) => x.kind === "pr" && x.ref === p));
  st.busy = "create"; st.err = null; release(); own();
  try {
    const m = await postJ("/api/missions", { title, goal: d.goal.trim(), done: d.done.filter((x) => x.keep && x.text.trim()).map((x) => ({ text: x.text.trim(), checked: x.checked })),
      materials: mats.map((x) => ({ kind: x.kind, ref: x.ref, title: x.title })), prs });
    MS.intake = freshIntake(); await loadList(); location.hash = `#/mission/${enc(m.id)}`;
  } catch (e) { st.busy = null; st.err = e.message; own(); }
}
const freshIntake = () => ({ ref: "", text: "", pasting: false, busy: null, err: null, draft: null, quick: false });
const fromWord = (f) => (f.kind === "text" ? T("pasted text", "貼上的文字") : f.label);

function intakeForm() {
  const st = IN();
  const ref = h("input", { class: "input", type: "text", autocomplete: "off", spellcheck: "false", "data-intake-ref": "1", value: st.ref, maxlength: 2000,
    placeholder: T("Paste a GitHub issue or PR, a file path or a link", "貼上 GitHub issue/PR、檔案路徑或網址"), "aria-label": T("Document", "文件"),
    oninput: (e) => { st.ref = e.target.value; } });
  const pick = MS.list?.pathPicker ? h("button", { class: "btn", type: "button", "data-intake-pick": "1", disabled: !!st.busy, onclick: pickDoc },
    icon("folder", "ic sm"), st.busy === "pick" ? T("Choosing…", "選擇中…") : T("Finder", "Finder 選")) : null;
  const text = st.pasting ? h("textarea", { class: "input ms-intake-text", rows: 6, "data-intake-text": "1", "aria-label": T("Pasted text", "貼上的文字"),
    placeholder: T("Paste the page's text here (a Confluence page, a PRD, notes)", "把頁面的文字貼在這裡（Confluence 頁面、PRD、筆記）"), oninput: (e) => { st.text = e.target.value; } }, st.text) : null;
  if (text) text.value = st.text;
  const form = h("form", { class: "ms-intake", "data-intake-form": "1", onsubmit: (e) => { e.preventDefault(); readNow(); } },
    h("div", { class: "ms-intake-row" }, ref, pick),
    text,
    h("div", { class: "ms-intake-row ms-intake-foot" },
      h("button", { class: "btn ghost sm", type: "button", "data-intake-paste": "1", "aria-expanded": String(st.pasting),
        onclick: () => { st.pasting = !st.pasting; release(); own(); if (st.pasting) refocus("[data-intake-text]"); } }, st.pasting ? T("Hide the text box", "收起文字框") : T("or paste text…", "或 貼上文字…")),
      h("span", { class: "x-grow" }),
      h("button", { class: "btn primary", type: "submit", "data-intake-read": "1", disabled: !!st.busy }, icon("doc", "ic sm"), st.busy === "read" ? T("Reading…", "讀取中…") : T("Read", "讀取"))));
  return [form, st.err ? h("div", { class: "err", role: "alert", "data-intake-err": "1" }, st.err) : null,
    h("button", { class: "ms-quick-link", type: "button", "data-mission-quick": "1", onclick: () => { st.quick = true; st.err = null; release(); own(); refocus("[data-mission-name]"); } }, T("Just a name →", "只取個名字 →"))];
}
function quickForm() {
  const input = h("input", { class: "input", id: "ms-new-title", type: "text", name: "title", maxlength: 120, autocomplete: "off", value: MS.draft, "data-mission-name": "1",
    placeholder: T("e.g. Payments migration", "例如：付款系統遷移"), "aria-label": T("Mission title", "任務目標名稱"), oninput: (e) => { MS.draft = e.target.value; } });
  const form = h("form", { class: "ms-newform", "data-mission-quick-form": "1", onsubmit: async (e) => {
    e.preventDefault(); const title = MS.draft.trim(); if (!title) return;
    try { await postJ("/api/missions", { title }); MS.draft = ""; MS.newErr = null; release(); await after(null); }
    catch (err) { MS.newErr = err.message; release(); own(); refocus("[data-mission-name]"); }
  } }, input, h("button", { class: "btn primary", type: "submit" }, icon("plus", "ic sm"), T("Start", "開始")));
  return [form, MS.newErr ? h("div", { class: "err", role: "alert" }, MS.newErr) : null,
    h("button", { class: "ms-quick-link", type: "button", "data-intake-back": "1", onclick: () => { IN().quick = false; MS.newErr = null; release(); own(); refocus("[data-intake-ref]"); } }, T("← Start from a document", "← 從文件開始"))];
}
function draftView() {
  const st = IN(), d = st.draft, busy = !!st.busy;
  const keep = (x, attr, i, label) => h("input", { type: "checkbox", [attr]: String(i), checked: x.keep, "aria-label": label, onchange: (e) => { x.keep = e.target.checked; e.target.closest(".ms-dr-item")?.classList.toggle("off", !x.keep); } });
  const doneRows = d.done.map((x, i) => h("div", { class: `ms-dr-item${x.keep ? "" : " off"}`, "data-draft-done": String(i) },
    keep(x, "data-draft-done-keep", i, T("Keep this done item", "保留這條完成條件")),
    h("input", { class: "input", type: "text", maxlength: 200, value: x.text, "data-draft-done-text": String(i), "aria-label": T("Done item", "完成條件"), oninput: (e) => { x.text = e.target.value; } }),
    x.checked ? h("span", { class: "badge ok", title: T("Ticked in the document", "文件裡已打勾") }, T("done", "已完成")) : null));
  const addDone = h("input", { class: "input", type: "text", maxlength: 200, autocomplete: "off", value: d.add, "data-draft-done-add": "1", placeholder: T("+ Done when…", "+ 完成條件…"), "aria-label": T("Add a done item", "加一個完成條件"),
    oninput: (e) => { d.add = e.target.value; },
    onkeydown: (e) => { if (e.key !== "Enter") return; e.preventDefault(); const v = d.add.trim(); if (!v) return; d.done.push({ text: v, checked: false, keep: true }); d.add = ""; own(); refocus("[data-draft-done-add]"); } });
  const matRows = d.materials.map((x, i) => h("label", { class: `ms-dr-item ms-dr-mat${x.keep ? "" : " off"}`, "data-draft-mat": String(i) },
    keep(x, "data-draft-mat-keep", i, T("Keep this material", "保留這份資料")), icon(MAT_ICON[x.kind] || "doc", "ic sm"),
    h("span", { class: "ms-dr-mat-t" }, x.title), x.title !== x.ref ? h("code", { class: "ms-id" }, x.ref) : null));
  const sec = (label, ...kids) => h("div", { class: "ms-dr-sec" }, h("span", { class: "ms-dr-h" }, label), h("div", { class: "ms-dr-body" }, ...kids));
  return h("div", { class: "ms-draft", "data-intake-draft": "1" },
    h("div", { class: "ms-dr-head" }, h("b", {}, T("Draft", "草稿")), h("span", { class: "faint" }, " · ", T("from ", "來自 "), h("span", { "data-draft-from": "1" }, fromWord(d.from)))),
    sec(T("Title", "標題"), h("input", { class: "input", type: "text", maxlength: 120, value: d.title, "data-draft-title": "1", "aria-label": T("Mission title", "任務目標名稱"), oninput: (e) => { d.title = e.target.value; } })),
    sec(T("Goal", "目標"), (() => { const t = h("textarea", { class: "input", rows: 2, maxlength: 400, "data-draft-goal": "1", "aria-label": T("Goal", "目標"), placeholder: T("What does done look like?", "做到什麼程度算完成？"), oninput: (e) => { d.goal = e.target.value; } }); t.value = d.goal; return t; })()),
    sec(T("Done when", "完成條件"), ...doneRows, addDone),
    d.materials.length ? sec(T("Materials", "資料"), ...matRows) : null,
    d.notes.length ? h("ul", { class: "ms-dr-notes", "data-draft-notes": "1" }, d.notes.map((n) => h("li", { "data-note": n.code || "" }, icon("alert", "ic sm"), h("span", {}, T(n.en || "", n.tw || n.en || ""))))) : null,
    st.err ? h("div", { class: "err", role: "alert", "data-intake-err": "1" }, st.err) : null,
    h("div", { class: "ms-dr-acts" },
      h("button", { class: "btn ghost", type: "button", "data-draft-cancel": "1", disabled: busy, onclick: () => { MS.intake = { ...freshIntake(), ref: st.ref }; release(); own(); refocus("[data-intake-ref]"); } }, T("Cancel", "取消")),
      h("button", { class: "btn primary", type: "button", "data-draft-create": "1", disabled: busy, onclick: createDraft }, icon("flag", "ic sm"), st.busy === "create" ? T("Creating…", "建立中…") : T("Create Mission", "建立任務目標"))));
}
function newForm(first) {
  if (ro()) return first ? h("div", { class: "card ms-first" }, h("span", { class: "ms-first-ic" }, icon("flag")), h("h2", {}, T("No Mission yet", "還沒有任務目標")), roNote()) : null;
  const st = IN();
  if (MS.focusNew) { MS.focusNew = false; refocus("[data-mission-new] input"); }
  const body = st.draft ? draftView() : st.quick ? quickForm() : intakeForm();
  const lead = st.draft ? null : st.quick ? T("Name a new Mission", "替新任務目標命名") : T("Start from a document", "從文件開始");
  if (first && !st.draft) return h("div", { class: "card ms-first", "data-mission-new": "1" }, h("span", { class: "ms-first-ic" }, icon("flag")),
    h("h2", {}, T("Start your first Mission", "開始你的第一個任務目標")),
    h("p", { class: "faint" }, T("A Mission is a goal you are driving. Start it from the issue, PRD or notes that describe it: Studio drafts the title, goal and done items for you to check.", "任務目標是你正在推動的一件事。從描述它的 issue、PRD 或筆記開始：Studio 先起草標題、目標和完成條件，給你確認。")),
    h("div", { class: "ms-first-body" }, lead ? h("b", {}, lead) : null, body));
  return h("div", { class: `ms-card ms-new${st.draft ? " drafting" : ""}`, "data-mission-new": "1" }, h("b", {}, T("New Mission", "新任務目標")), lead && !first ? h("span", { class: "faint ms-new-lead" }, lead) : null, body);
}
function pips(m) {
  const d = m.done || { checked: 0, total: 0 };
  return h("div", { class: "ms-pips", "data-done-chips": "1", title: T(`${d.checked} of ${d.total} done`, `完成 ${d.checked}/${d.total}`) },
    Array.from({ length: d.total }, (_, i) => h("span", { class: `chip${i < d.checked ? " on" : ""}` })),
    h("span", { class: "ms-pips-n" }, d.total ? `${d.checked}/${d.total}` : T("no done items yet", "還沒有完成條件")));
}
// a Mission's PRs on its overview row: the non-zero stages, the ones that need the captain first and coloured
const PR_CATS = [["fix", "bad", (n) => T(n === 1 ? "1 needs a fix" : `${n} need a fix`, `${n} 待修正`)], ["merge", "ok", (n) => T(`${n} ready to merge`, `${n} 可合併`)],
  ["missed", "warn", (n) => T(`${n} may be missed by a release`, `${n} 個可能被 release 漏掉`)], ["review", "", (n) => T(`${n} in review`, `${n} 審查中`)],
  ["rolling", "", (n) => T(`${n} rolling out`, `${n} 部署中`)], ["unknown", "", (n) => T(`${n} stage unknown`, `${n} 階段未知`)], ["closed", "", (n) => T(`${n} closed`, `${n} 已關閉`)], ["live", "", (n) => T(`${n} live`, `${n} 已上線`)]];
function prLine(m) {
  const c = m.prs; if (!c || !c.total) return null;
  if (c.live === c.total && !c.missed) return h("div", { class: "ms-prs", "data-pr-line": "live" }, h("span", { class: "ms-prc ok", "data-pr-count": "all-live" }, icon("check", "ic sm"), T("All PRs live", "PR 全部上線")));
  const parts = PR_CATS.filter(([k]) => c[k] > 0).map(([k, tone, word]) => h("span", { class: `ms-prc ${tone}`.trim(), "data-pr-count": k }, word(c[k])));
  return h("div", { class: "ms-prs", "data-pr-line": "1" }, icon("pr", "ic sm"), ...parts.flatMap((x, i) => (i ? [h("span", { class: "ms-dot", "aria-hidden": "true" }, "·"), x] : [x])));
}
function missionCard(m, anim) {
  return h("a", withIn({ class: `ms-card ${hue(m.id)}${m.status === "paused" ? " paused" : ""}`, href: `#/mission/${enc(m.id)}`, "data-mission-row": m.id }, anim),
    h("div", { class: "ms-top" }, markOf(m, "lg"), h("div", { class: "ms-tt" }, h("h3", {}, m.title), m.goal ? h("p", {}, m.goal) : null),
      m.status === "paused" ? h("span", { class: "badge warn" }, T("Paused", "暫停")) : null),
    pips(m), prLine(m),
    h("div", { class: "ms-meta" },
      h("span", { class: m.pending ? "ms-you" : "faint", "data-pending-count": String(m.pending) }, m.pending ? T(`${m.pending} waiting on you`, `${m.pending} 件等你處理`) : T("nothing waiting on you", "沒有等你處理的事")),
      h("span", { class: "faint", "data-running-count": String(m.running) }, T(`${m.running} running`, `${m.running} 進行中`))));
}
function viewOverview() {
  if (MS.list === null && !MS.listErr) refresh(true);
  const head = h("div", { class: "phead" }, h("div", {}, h("h1", {}, T("Missions", "任務目標")), h("p", {}, T("What you are driving, and what waits on you.", "你正在推動的事，以及哪些在等你。"))));
  if (MS.list === null) {
    if (MS.listErr) return h("div", { class: "page ms-page", "data-missions": "1" }, head, h("div", { class: "card x-pad" }, h("div", { class: "err", role: "alert" }, T("Missions cannot be read right now.", "現在無法讀取任務目標。")), h("div", {}, h("button", { class: "btn", onclick: () => refresh(true) }, T("Try again", "重試")))));
    return h("div", { class: "page ms-page", "data-missions": "1", "data-loading": "1" }, head, h("div", { class: "ms-grid" }, [0, 1].map(() => h("div", { class: "skel", style: "height:150px;border-radius:14px" }))));
  }
  const all = MS.list.missions, live = all.filter((m) => m.status !== "done"), done = all.filter((m) => m.status === "done");
  if (!all.length && !MS.seen.has("missions:first")) { MS.seen.add("missions:first"); MS.focusNew = true; }
  const anim = enter("missions");
  // Studio opens here, so the first-run Firstmate welcome (public/takeover.js) greets the captain above the Missions too;
  // it is null once Firstmate is attached. takeover.js redraws only the Board when its state moves: welcomeWatch follows it here
  MS.welcomeSig = welcomeSig();
  return h("div", { class: "page ms-page", "data-missions": "1" }, window.crewFirstmateWelcome?.() || null, head, unfiledNotice(),
    !all.length ? newForm(true) : h("div", { class: "ms-grid" }, live.map((m) => missionCard(m, anim)), newForm(false)),
    done.length ? h("details", { class: "ms-done", "data-missions-done": "1" }, h("summary", {}, T(`Done (${done.length})`, `已完成（${done.length}）`)), h("div", { class: "ms-grid" }, done.map((m) => missionCard(m, () => null)))) : null);
}

// ---------- one Mission ----------
const errOf = (id, sec) => MS.errs.get(`${id}:${sec}`) || null;
const errBox = (id, sec) => { const e = errOf(id, sec); return e ? h("div", { class: "err", role: "alert", "data-err": sec }, e) : null; };
/** one write from the page: the error (400 {error}) shows inline in its section, the page refetches either way */
async function act(id, sub, body, sec, focus, saved) {
  release();
  try { await postJ(`/api/missions/${enc(id)}${sub ? `/${sub}` : ""}`, body); MS.errs.delete(`${id}:${sec}`); saved?.(); }
  catch (e) { MS.errs.set(`${id}:${sec}`, said(e.message)); }
  await after(id);
  if (focus) refocus(focus);
  return !MS.errs.has(`${id}:${sec}`);
}
/** What is typed in an add form with several fields, kept outside the form: a live refresh draws it anew when the first field
 *  is left (app.js soft). A refused add keeps it; one that went through empties it, unless more was typed meanwhile */
const formOf = (id, sec) => MS.forms.get(`${id}:${sec}`) || {};
const typed = (id, sec, key) => ({ value: formOf(id, sec)[key] || "", oninput: (e) => MS.forms.set(`${id}:${sec}`, { ...formOf(id, sec), [key]: e.target.value }) });
const addFrom = (id, sec, add, focus) => { const k = `${id}:${sec}`, sent = MS.forms.get(k); return act(id, sec, { add }, sec, focus, () => { if (MS.forms.get(k) !== sent) return; MS.forms.delete(k);
  for (const el of document.querySelectorAll(`[data-mission-page="${CSS.escape(id)}"] [data-sec="${sec}"] form.ms-inline input`)) el.value = ""; }); }; // the drawn ones too (a redraw carries a focused field's text over), on this Mission's page only: the captain may be typing on another
// ---------- one Mission: the roomy page (docs/units/missions.md "UI") ----------
// Two quiet header lines (the title and ⋯; the goal and a fold with the done items and repositories), one line only when
// something waits on the captain (amber) or the Mission is paused (slate), then the dock, which takes the rest of the
// window: the lead's terminal, its tab row carrying the Mission's PRs as chips. A sheet over the dock: Tasks and links,
// Materials, Asks. A redraw goes part by part in place (paint): the dock keeps its terminals, a live one never takes a
// field being typed in, and the control that had the focus has it again.
const uiOf = (id) => { let u = MS.ui.get(id); if (!u) MS.ui.set(id, u = { goal: null, menu: false, pop: false, hl: null, ret: null, more: false }); return u; };
/** before 開工 the done items and repositories are worth reading; once a lead has run, they fold */
const everLed = (id) => termsOf(id).some((t) => t.role === "lead");
const prNum = (p) => `#${String(p.id).split("#")[1] ?? ""}`;
const prRepo = (p) => /^([\w.-]+\/[\w.-]+)#/.exec(p.id)?.[1] || "";
const byYou = (xs) => [...xs.filter((x) => x.you), ...xs.filter((x) => !x.you)];
const handedTo = (d, p) => Object.entries(d.mission.taskPr || {}).filter(([, pr]) => String(pr).toLowerCase() === p.id.toLowerCase()).map(([r]) => r).at(-1) || null;
const sbOfRun = (run) => (window.crewTerminals?.sandboxes || []).find((x) => x.run === run) || null;
const stepOf = (sb) => (sb.chain || []).find((c) => c.outcome === "running")?.label || sb.nodeLabel || sb.node || "";
/** a time as hh:mm, with its day when it is not today */
const hm = (iso) => { const t = new Date(iso); if (Number.isNaN(+t)) return ""; const z = (n) => String(n).padStart(2, "0");
  return `${new Date().toDateString() === t.toDateString() ? "" : `${t.getMonth() + 1}/${t.getDate()} `}${z(t.getHours())}:${z(t.getMinutes())}`; };
const focusNow = (sel) => { if (!sel) return; const el = document.querySelector(sel); if (el) el.focus({ preventScroll: true }); };
/** a menu item that leads into the sheet: it scrolls there and the focus follows */
const reveal = (sel) => requestAnimationFrame(() => { const el = document.querySelector(sel); if (!el) return; el.scrollIntoView({ block: "center", behavior: "smooth" }); el.focus({ preventScroll: true }); });
/** the lead waits on the captain: it asks (a question, a menu: its ask) or sits quiet at its prompt (state waiting) */
function leadWait(id) { const l = liveLead(id); return l && (l.state === "waiting" || l.resumed) ? { lead: l, asks: !!l.ask || l.reason === "question", resumed: !!l.resumed } : null; }
/** the page's line about the lead, held while the captain types in the lead's terminal: each key makes Claude Code draw, so
 *  the lead turns working and back to waiting at every pause, and the line would come and go with it, moving the dock up and
 *  down under the keys (and resizing the terminal, which makes Claude Code redraw: an input method composing there stalls).
 *  Until HOLD_MS after the last key, composition or input in a dock terminal, the line stays as it was; then it follows the
 *  lead again. A key counts by any of those events: an input method may send no keydown of its own. */
const HOLD_MS = 5000;
let leadKeyAt = 0, leadKeyTimer = null;
const typedInDock = (e) => { if (!e.target?.closest?.("[data-dock-pane] .xterm")) return; leadKeyAt = Date.now();
  clearTimeout(leadKeyTimer); leadKeyTimer = setTimeout(() => { if (curId()) own(); }, HOLD_MS + 50); };
for (const ev of ["keydown", "compositionstart", "compositionupdate", "compositionend", "input"]) addEventListener(ev, typedInDock, true);
function heldLeadWait(id) {
  const u = uiOf(id), l = liveLead(id);
  const typing = l && Date.now() - leadKeyAt < HOLD_MS && document.activeElement?.closest?.(`[data-dock-pane="${CSS.escape(l.id)}"]`);
  if (typing && "leadWait" in u) return u.leadWait;
  return (u.leadWait = leadWait(id));
}
/** the sidebar's number for a Mission: its cards and answers, its PRs waiting on the captain, and its lead when it waits
 *  (a quiet lead only when nothing else does: it most likely waits on that) */
function waitCount(m) {
  const prs = (m.prs?.fix || 0) + (m.prs?.merge || 0) + (m.prs?.missed || 0), lw = m.status === "active" ? leadWait(m.id) : null, n = (m.pending || 0) + prs;
  return n + (lw && (lw.asks || !n) ? 1 : 0);
}
const saveField = (m, id) => (field) => (e) => { const v = e.target.value.trim(); if (field === "title" && !v) { e.target.value = m.title; return; } if (v !== (m[field] || "")) act(id, "", { [field]: v }, "head"); };

// ---------- the header ----------
function rmHead(d, id) {
  const m = d.mission, r = ro(), u = uiOf(id), open = u.goal ?? !everLed(id), save = saveField(m, id);
  const title = h("input", { class: "ms-title-in rm-title", type: "text", value: m.title, maxlength: 120, "data-mission-title": "1", "aria-label": T("Mission title", "任務目標名稱"), readonly: r, onchange: r ? null : save("title"),
    onkeydown: (e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.target.value = m.title; e.target.blur(); } } });
  const rs = missionRepos(d, id), nRepo = rs.filter((x) => x.repo).length, nDir = rs.length - nRepo, nd = m.done.filter((x) => x.checked).length;
  const word = m.status === "paused" ? T("Paused", "已暫停") : m.status === "done" ? T("Done", "已完成") : null;
  const sum = [m.done.length ? T(`Done when ${nd}/${m.done.length}`, `完成條件 ${nd}/${m.done.length}`) : T("Done when", "完成條件"),
    nRepo ? T(`${nRepo} repo${nRepo === 1 ? "" : "s"}`, `${nRepo} 個 repo`) : null, nDir ? T(`${nDir} folder${nDir === 1 ? "" : "s"}`, `${nDir} 個資料夾`) : null].filter(Boolean).join(" · ");
  const fold = h("button", { type: "button", class: "rm-dtog", "data-mission-fold": "1", "aria-expanded": String(open), "aria-controls": `rmDetail-${id}`, onclick: () => { u.goal = !open; own(); } },
    word ? h("b", { class: `rm-st${m.status === "done" ? " done" : ""}`, "data-mission-state": m.status }, `${word} · `) : null, sum, icon(open ? "up" : "down", "ic sm"));
  return h("header", { class: "rm-head", "data-rm": "head" }, markOf(m), title,
    h("div", { class: "rm-acts" }, h("button", { type: "button", class: "btn ghost sm rm-fm", "data-mission-firstmate": "1", onclick: () => document.getElementById("chatFab")?.click() }, icon("message", "ic sm"), "Firstmate"), menuOf(d, id)),
    h("div", { class: "rm-sub" }, !open && m.goal ? h("span", { class: "rm-goal1", title: m.goal }, m.goal) : h("span", { class: "rm-goal1" }), fold),
    open ? detailOf(d, id) : null);
}
/** the fold: the whole goal (editable), the done chips (each with ×) and their add field, the repositories and + folder */
function detailOf(d, id) {
  const m = d.mission, r = ro(), save = saveField(m, id);
  const goal = h("textarea", { class: "ms-goal-in rm-goal", rows: 1, maxlength: 400, "data-mission-goal": "1", placeholder: T("What does done look like?", "做到什麼程度算完成？"), "aria-label": T("Goal", "目標"), readonly: r, onchange: r ? null : save("goal"),
    onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.target.blur(); } if (e.key === "Escape") { e.target.value = m.goal || ""; e.target.blur(); } } });
  goal.value = m.goal || "";
  // a click says what the captain sees (set to the other state), so two stale tabs sending the same click agree
  const chips = m.done.map((x) => h("span", { class: "ms-cond-w", "data-done-item": x.id },
    h("button", { type: "button", class: `chip ms-cond${x.checked ? " on" : ""}`, "data-done-chip": x.id, "aria-pressed": String(x.checked), disabled: r,
      title: r ? null : x.checked ? T("Done. Click to undo.", "已完成，點一下取消。") : T("Click when this is true.", "成立時點一下。"), onclick: () => act(id, "done", { set: x.id, checked: !x.checked }, "done") },
      h("span", { class: "ms-box", "aria-hidden": "true" }, x.checked ? icon("check", "ic") : null), h("span", {}, x.text)),
    r ? null : h("button", { type: "button", class: "ms-cond-x", "data-done-remove": x.id, title: T("Remove", "移除"), "aria-label": `${T("Remove the done item", "移除完成條件")}: ${x.text}`,
      onclick: () => act(id, "done", { remove: x.id }, "done", "[data-done-add]") }, icon("x", "ic"))));
  const add = r ? null : h("form", { class: "ms-cond-add", onsubmit: (e) => { e.preventDefault(); const el = e.target.querySelector("input"), v = el.value.trim(); if (!v) return; act(id, "done", { add: v }, "done", "[data-done-add]"); } },
    h("input", { type: "text", maxlength: 200, autocomplete: "off", "data-done-add": "1", placeholder: T("+ Done when…", "+ 完成條件…"), "aria-label": T("Add a done item", "加一個完成條件") }));
  const nd = m.done.length ? `${m.done.filter((x) => x.checked).length}/${m.done.length}` : null;
  return h("div", { class: "rm-detail", id: `rmDetail-${id}` }, goal,
    h("div", { class: "ms-conds", "aria-label": T("Done when", "完成條件") }, h("span", { class: "ms-conds-h" }, T("Done when", "完成條件"), nd ? h("b", {}, ` ${nd}`) : null), chips, add),
    reposRow(d, id));
}
/** ⋯: the Mission's own actions, one menu (Studio's .fm-pop): the arrows move, Esc gives the focus back to ⋯ */
function menuOf(d, id) {
  const m = d.mission, u = uiOf(id), r = ro(), TM = window.crewTerminals, open = m.status !== "done";
  const lead = termsOf(id).filter((t) => t.role === "lead").sort((a, b) => String(b.startedAt || "").localeCompare(String(a.startedAt || "")))[0] || null;
  const nPanes = TM?.dockTerms?.(id)?.length || 0;
  const status = (s) => () => act(id, "", { status: s }, "head", "[data-mission-menu]");
  const items = [
    r ? null : m.status === "active" ? { k: "pause", ic: "pause", attrs: { "data-mission-set": "paused" }, l: T("Pause this Mission", "暫停這個任務目標"), go: status("paused") }
      : m.status === "paused" ? { k: "resume", ic: "play", attrs: { "data-mission-set": "active" }, l: T("Resume this Mission", "繼續這個任務目標"), go: status("active") }
      : { k: "reopen", ic: "play", attrs: { "data-mission-set": "active" }, l: T("Reopen this Mission", "重新打開這個任務目標"), go: status("active") },
    // finishing while a PR is not in production asks once more, on the page: the captain decides, nothing is blocked
    r || !open ? null : { k: "finish", ic: "check", attrs: { "data-mission-set": "done" }, l: T("Mark done", "標記完成"), go: () => { if (openPrs(id).length) { MS.finishing.add(id); own(); refocus("[data-finish-anyway]"); } else { MS.finishing.delete(id); act(id, "", { status: "done" }, "head"); } } },
    "-",
    !r && open && TM?.dockEl && !liveLead(id) && (lead || nPanes) ? { k: "lead", ic: "play", l: lead ? T("Start the lead agent again", "再開工（主 agent）") : T("Start the lead agent", "開工（主 agent）"), attrs: { "data-mission-start-lead": "menu", title: unsandboxed() }, go: () => startLead(id) } : null,
    !r && open && TM?.dockEl && !liveLead(id) && resumable(m, id) ? { k: "fresh", ic: "plus", l: T("New conversation (lead agent)", "開新對話（主 agent）"), attrs: { "data-mission-start-lead-fresh": "menu", title: T("Start the lead agent on a new conversation, with a new brief", "用新的 brief 讓主 agent 開一段新對話") }, go: () => startLead(id, true) } : null,
    !r && open && TM?.canWrite ? { k: "term", ic: "plus", attrs: { "data-mission-term-open": id }, l: T("Open a terminal", "開終端機"), href: `#/terminals?mission=${enc(id)}` } : null,
    nPanes > 1 && innerWidth > 760 ? { k: "layout", ic: "sidebar", attrs: { "data-dock-layout": TM.dockSt.layout === "grid" ? "one" : "grid" }, l: TM.dockSt.layout === "grid" ? T("Layout: single (one pane at a time)", "版面：單一（一次一個窗格）") : T("Layout: grid (panes side by side)", "版面：格狀（窗格並排）"),
      go: () => TM.dockLayout(TM.dockSt.layout === "grid" ? "one" : "grid") } : null,
    lead ? { k: "lead-term", ic: "expand", l: T("Open the lead agent on the Terminals page", "在「終端機」頁打開主 agent"), href: `#/terminals/${enc(lead.id)}` } : null,
    "-",
    !r && open && window.crewStart ? { k: "start", ic: "shield", l: T("Start a workflow Task…", "開 workflow 任務…"), go: () => { MS.sheet = true; openStart(d, id); reveal("[data-mission-start-wf]"); } } : null,
    r ? null : { k: "link", ic: "link", l: T("Link a Task or PR by hand…", "手動連結 Task 或 PR…"), go: () => { MS.sheet = true; own(); reveal("[data-link-ref]"); } },
    r ? null : { k: "unfiled", ic: "box", l: T("Add from Unfiled", "從未歸檔加入"), href: "#/unfiled" },
    { k: "more", ic: "doc", attrs: { "data-mission-more-open": "1" }, l: T("Materials and asks", "資料與詢問"), go: () => { MS.sheet = true; own(); focusNow("[data-more-close]"); } },
    "-",
    r ? null : { k: "delete", ic: "trash", l: T("Delete this Mission", "刪除這個任務目標"), danger: true, attrs: { "data-mission-delete": "1" }, go: () => { MS.deleting = id; own(); refocus("[data-delete-cancel]"); } },
  ].filter(Boolean).filter((x, i, a) => x !== "-" || (i > 0 && a[i - 1] !== "-" && i < a.length - 1));
  let i = 0;
  const item = (x) => { const attrs = { class: `fm-item${x.danger ? " rm-danger" : ""}`, role: "menuitem", "data-mi": String(i++), ...(x.attrs || {}) };
    const done = (e) => { e.stopPropagation(); u.menu = false; release(); };
    return x.href ? h("a", { ...attrs, href: x.href, onclick: (e) => { done(e); own(); } }, icon(x.ic, "ic sm"), x.l)
      : h("button", { ...attrs, type: "button", onclick: (e) => { done(e); own(); focusNow("[data-mission-menu]"); x.go(); } }, icon(x.ic, "ic sm"), x.l); };
  return h("div", { class: `rm-menu${u.menu ? " open" : ""}` },
    h("button", { type: "button", class: "btn ghost icon", "data-mission-menu": "1", "aria-label": T("More for this Mission", "這個任務目標的更多動作"), title: T("More for this Mission", "這個任務目標的更多動作"), "aria-haspopup": "menu", "aria-expanded": String(u.menu),
      onclick: (e) => { e.stopPropagation(); u.menu = !u.menu; u.pop = false; u.ret = "[data-mission-menu]"; own(); focusNow(u.menu ? '[data-mi="0"]' : "[data-mission-menu]"); } }, icon("dots")),
    u.menu ? h("div", { class: "fm-pop", role: "menu", "aria-label": T("More for this Mission", "這個任務目標的更多動作"), onclick: (e) => e.stopPropagation() },
      items.map((x) => x === "-" ? h("div", { class: "rm-msep", role: "separator" }) : item(x))) : null);
}
/** under the header: what the page asks or says once (finish anyway, delete, a refusal), and the phone's read-only note */
function rmNotes(d, id) {
  const m = d.mission;
  return h("div", { class: "rm-notes", "data-rm": "notes" }, ro() ? roNote() : null, finishWarn(m, id), deleteAsk(m, id), leadErr(id), errBox(id, "head"), errBox(id, "done"));
}

// ---------- one line when something waits on the captain (amber), or the Mission is paused (slate) ----------
/** what waits, most pressing first: the lead asking, a card, a PR waiting on the captain, an answer to confirm, and the
 *  lead quiet at its prompt when nothing else waits. Each has one action, named after what it does */
function waitItems(d, id) {
  const out = [], lw = heldLeadWait(id), TM = window.crewTerminals;
  const leadItem = lw && { attrs: { "data-pending-lead": lw.lead.id, ...(lw.lead.resumeTrust ? { "data-lead-trust": "1" } : lw.resumed ? { "data-lead-resumed": "1" } : {}) },
    text: lw.lead.resumeTrust ? [T("The lead agent waits for you to trust this folder", "主 agent 在等你確認信任這個資料夾")]
      : lw.resumed ? [T("The lead agent is back on its conversation, waiting for your go", "主 agent 已接回，等你說繼續")] : lw.lead.ask ? [T("The lead agent asks: ", "主 agent 在問："), lw.lead.ask] : [d.prs.length ? T("The lead agent waits for your answer", "主 agent 在等你回覆") : T("The lead agent waits for your answer on its plan", "主 agent 在等你回覆它的計畫")],
    act: () => h("button", { type: "button", class: "btn sm primary", "data-lead-reply": lw.lead.id, onclick: (e) => { e.stopPropagation(); TM?.dockFocus?.(lw.lead.id, true); } }, T("Reply", "回覆")) };
  if (leadItem && (lw.asks || lw.resumed)) out.push(leadItem);
  // a resume Claude Code refused: the next 開工 starts a new conversation (docs/units/web-terminal.md "Coming back after Studio restarts")
  const ll = !lw && lastLead(id);
  if (ll && !ll.running && ll.resumeError && !ro() && TM?.dockEl) out.push({ attrs: { "data-lead-resume-err": ll.id }, text: [T("The lead agent could not resume its last conversation: Start begins a new one", "主 agent 接不回上次的對話：開工會開新對話")],
    act: () => h("button", { type: "button", class: "btn sm primary", "data-lead-start-new": ll.id, onclick: (e) => { e.stopPropagation(); startLead(id); } }, T("Start", "開工")) });
  for (const c of d.pending.cards) out.push({ attrs: { "data-pending-card": c.id }, text: [h("span", { class: "kind k-card" }, T("Card", "卡片")), " ", LX(c.title) || c.id],
    act: () => h("a", { class: "btn sm primary", href: `#/run/${enc(c.run)}?card=${enc(c.id)}`, "data-pending-card-go": c.id }, T("Answer", "處理")) });
  for (const p of byYou(d.prs).filter((x) => x.you)) {
    const n = prNum(p), missed = p.missed?.length ? p.missed : null, w = p.watch;
    // ready to merge: what PR watch knows of it (its approvals all in, its CI green), else its title
    const why = p.stage === "merge" && w?.kind === "open" ? [w.approvals?.readable && !(w.approvals.missing || []).length ? T("reviewed", "已 review") : null, w.ci === "SUCCESS" ? T("CI green", "CI 綠") : null].filter(Boolean) : [];
    out.push({ attrs: { "data-pending-pr": p.id }, text: missed ? [h("b", {}, n), T(" a release may have missed ", " 的 release 可能漏掉 "), missed.join(", ")]
      : why.length ? [h("b", {}, n), " ", T(`${why.join(", ")}: waits on you to merge`, `${why.join("、")}，等你 merge`)]
      : [h("b", {}, n), " ", W(STAGE_WORD[p.stage]), p.title && p.title !== p.id ? [T(": ", "："), h("span", { class: "rm-wait-u" }, p.title)] : null],
      act: () => h("a", { class: "btn sm primary", href: `#/prs?pr=${enc(p.id)}`, "data-pending-pr-go": p.id }, p.stage === "merge" && !missed ? T(`Merge ${n}`, `合併 ${n}`) : T(`Open ${n}`, `看 ${n}`)) });
  }
  for (const a of d.pending.answers) out.push({ attrs: { "data-pending-ask": a.id }, text: [h("b", {}, a.who), T(" answered: ", " 回覆了："), a.what],
    act: () => ro() ? null : h("button", { type: "button", class: "btn sm primary", "data-ask-confirm": a.id, onclick: (e) => { e.stopPropagation(); act(id, "asks", { id: a.id, status: "confirmed" }, "asks"); } }, T("Confirm", "確認")) });
  if (leadItem && !lw.asks && !lw.resumed && !out.length) out.push(leadItem);
  return out;
}
function rmLine(d, id) {
  const m = d.mission, u = uiOf(id), none = () => h("div", { class: "rm-lines", "data-rm": "line" });
  if (m.status === "paused") return h("div", { class: "rm-lines", "data-rm": "line" }, h("div", { class: "rm-wait rm-paused", role: "status", "data-mission-paused-line": "1" }, icon("pause", "ic sm"),
    h("span", { class: "rm-wait-t" }, h("b", {}, T("Paused", "已暫停"))),
    ro() ? null : h("button", { type: "button", class: "btn sm primary", "data-mission-resume": "1", onclick: () => act(id, "", { status: "active" }, "head", "[data-mission-menu]") }, T("Resume", "繼續"))));
  if (m.status === "done") return none();
  const items = waitItems(d, id); if (!items.length) { u.more = false; return none(); }
  const line = (x, first) => h("div", { class: "rm-wait", ...x.attrs }, h("i", { class: "wt-dot waiting", "aria-hidden": "true" }), h("span", { class: "rm-wait-t" }, ...x.text),
    first && items.length > 1 ? h("button", { type: "button", class: "rm-wmore", "data-wait-more": "1", "aria-expanded": String(u.more), onclick: () => { u.more = !u.more; own(); } },
      u.more ? T("Fewer", "收起") : T(`${items.length - 1} more`, `還有 ${items.length - 1} 件`), icon(u.more ? "up" : "down", "ic sm")) : null,
    x.act());
  return h("div", { class: "rm-lines", "data-rm": "line", "data-sec": "pending", role: "status" }, line(items[0], true), u.more ? items.slice(1).map((x) => line(x, false)) : null);
}

// ---------- the Mission's PRs: chips in the dock's tab row, and their popover ----------
const STEP_LABEL = { review: ["review", "review"], fix: ["fix", "fix"], merge: ["merge", "merge"], rolling: ["deploy", "部署"], live: ["live", "上線"] };
const youWord = (p) => p.missed?.length ? T("a release may have missed a service", "release 可能漏掉服務") : p.stage === "merge" ? T("waits on you to merge", "等你 merge")
  : p.stage === "fix" ? T("waits on you for a fix", "等你修正") : T("waits on you", "等你處理");
/** a PR handed to a workflow Task whose round runs now: its chip names the Task and the step instead of the stage */
const chipRun = (d, p) => { if (p.you || !["review", "fix"].includes(p.stage)) return null; const run = handedTo(d, p), sb = run && sbOfRun(run); return sb?.live ? { run, step: stepOf(sb) } : null; };
const chipSays = (d, p) => { const r = chipRun(d, p); return r ? T(`${prNum(p)} handed to workflow ${r.run}, ${r.step} running`, `${prNum(p)} 交給 workflow ${r.run}，${r.step} 進行中`)
  : `${prNum(p)} ${W(STAGE_WORD[p.stage])}${p.you ? T(`, ${youWord(p)}`, `，${youWord(p)}`) : ""}`; };
const miniTrack = (stage) => { const at = STAGES.indexOf(stage); return h("span", { class: "rm-mt", "aria-hidden": "true" }, STAGES.map((s, i) => h("i", { class: at < 0 ? null : i < at || stage === "live" ? "done" : i === at ? "at" : null }))); };
/** the chips: none until a PR exists; the ones waiting on the captain first; folded into one when they do not all fit */
function prChips(d, id, folded = false) {
  const u = uiOf(id), list = byYou(d.prs); if (!list.length) return null;
  const nWait = list.filter((p) => p.you).length;
  const open = (pid, key) => (e) => { e.stopPropagation(); const again = u.pop && u.hl === pid; u.pop = !again; u.hl = pid; u.menu = false; u.ret = key; own();
    if (!u.pop) return focusNow(key); focusNow('[data-pop-i="0"]'); if (pid) document.querySelector(`.rm-pop [data-pr-row="${CSS.escape(pid)}"]`)?.scrollIntoView({ block: "nearest" }); };
  if (folded) return h("span", { class: "rm-prs", "data-collapsed": "1", role: "group", "aria-label": T("This Mission's PRs", "這個任務目標的 PR") },
    h("button", { type: "button", class: `rm-prc sum all${nWait ? " you" : ""}`, "data-pr-sum": "1", "aria-haspopup": "dialog", "aria-expanded": String(u.pop && !u.hl),
      "aria-label": T(`${list.length} PRs${nWait ? `, ${nWait} waiting on you` : ""}: show their progress`, `${list.length} 個 PR${nWait ? `，${nWait} 個等你` : ""}，看進度`), onclick: open(null, "[data-pr-sum]") },
      nWait ? h("i", { class: "wt-dot waiting", "aria-hidden": "true" }) : null, `PR ${list.length}`, nWait ? T(` · ${nWait} waiting on you`, ` · ${nWait} 等你`) : null, icon("down", "ic")));
  const chip = (p) => { const r = chipRun(d, p), key = `[data-pr-chip="${CSS.escape(p.id)}"]`;
    return h("button", { type: "button", class: `rm-prc${p.you ? " you" : ""}${MS.fresh.has(p.id.toLowerCase()) ? " new" : ""}`, "data-pr-chip": p.id, "data-stage": p.stage, "aria-haspopup": "dialog",
      "aria-expanded": String(u.pop && u.hl === p.id), "aria-label": chipSays(d, p), title: p.title || p.id, onclick: open(p.id, key) },
      p.you ? h("i", { class: "wt-dot waiting", "aria-hidden": "true" }) : null, prNum(p),
      r ? h("span", { class: "rm-wf" }, icon("shield", "ic"), `${r.run} ${r.step}`) : [miniTrack(p.stage), h("span", { class: "rm-w" }, W(STAGE_WORD[p.stage]))]); };
  return h("span", { class: "rm-prs", role: "group", "aria-label": T(`This Mission's PRs: ${list.length}`, `這個任務目標的 PR：${list.length} 個`) }, list.map(chip));
}
/** after layout: chips that do not fit beside the tabs fold into the one summary chip (the tabs keep their room) */
function fitChips() {
  const id = curId(), d = id && MS.pages.get(id)?.data; if (!d) return;
  const box = document.querySelector(`[data-mission-page="${CSS.escape(id)}"] .rm-prs:not([data-collapsed])`); if (!box || !box.children.length) return;
  const kids = [...box.children], gap = parseFloat(getComputedStyle(box).columnGap) || 0;
  if (kids.reduce((w, c) => w + c.getBoundingClientRect().width, 0) + gap * (kids.length - 1) <= box.clientWidth + 1) return;
  const had = box.contains(document.activeElement);
  box.replaceWith(prChips(d, id, true)); if (had) focusNow("[data-pr-sum]");
}
const labelledTrack = (p) => { const at = STAGES.indexOf(p.stage), words = STAGES.map((s) => W(STEP_LABEL[s]));
  return h("span", { class: "rm-lt", role: "img", "aria-label": at < 0 ? T(`Progress: ${words.join(", ")}; stage unknown`, `進度：${words.join("、")}，階段未知`) : T(`Progress: ${words.join(", ")}; now at ${words[at]}`, `進度：${words.join("、")}，目前在 ${words[at]}`) },
    STAGES.map((s, i) => h("span", { class: `rm-lt-s${at < 0 ? "" : i < at ? " done" : i === at ? ` at${p.you ? " you" : ""}${s === "live" ? " live" : ""}` : ""}`, "aria-hidden": "true" }, h("i"), h("small", {}, words[i])))); };
/** how Studio picked the PR up (its `source`: the lead's gh pr create, a branch of the Mission's folders, a workflow Task of
 *  the Mission, or the captain; none, an older link, is by hand), and the workflow it was handed to */
function provOf(d, p) {
  const s = p.source && typeof p.source === "object" ? p.source : { via: "manual", at: null }, at = s.at ? hm(s.at) : "", run = handedTo(d, p), code = (x) => h("code", {}, x);
  const how = s.via === "lead-hook" ? [T("Picked up when the lead agent ran ", "主 agent 執行 "), code("gh pr create"), T("", " 時自動加入")]
    : s.via === "branch" ? (s.branch ? (run ? [T(`Found on workflow ${run}'s branch `, `在 workflow ${run} 的分支 `), code(s.branch), T("", " 上找到")] : [T("Found on branch ", "在分支 "), code(s.branch), T("", " 上找到")]) : [T("Found on a branch of the Mission's folders", "在任務目標資料夾的分支上找到")])
    : s.via === "run" ? [T("Opened by a workflow Task of this Mission", "這個任務目標的 workflow 任務開的 PR")] : [T("Added by hand", "手動加入")];
  return h("div", { class: "rm-prov", "data-pr-source": ["lead-hook", "branch", "run"].includes(s.via) ? s.via : "manual" }, icon("eye", "ic"),
    h("span", {}, ...how, at ? ` · ${at}` : "", run ? [h("br"), T(`Handed to workflow ${run}`, `交給 workflow ${run}`)] : null));
}
/** one PR in the popover: its labelled track and what it waits on (PR watch's own words), its environments, a hand mark
 *  and a missed service (the Pull requests page's), its workflow's rounds and sandbox pane, and how it was picked up */
function popRow(d, id, p, k) {
  const u = uiOf(id), w = p.watch, V = window.crewPrView, TM = window.crewTerminals, run = handedTo(d, p), sb = run && sbOfRun(run), num = String(p.id).split("#")[1];
  const url = /^https:\/\/github\.com\//.test(p.url || "") ? p.url : prRepo(p) ? `https://github.com/${prRepo(p)}/pull/${num}` : null;
  const branch = p.source?.branch || TM?.prs?.find((x) => String(x.id).toLowerCase() === p.id.toLowerCase())?.headRef || null;
  const envs = w && V && w.envs.length ? h("span", { class: "pw-envs ms-envs", "data-pr-envs": "1" }, V.envChips(w, w.kind === "open")) : null;
  const manual = w?.kind === "merged" && w.ship?.manual ? h("span", { class: "ms-manual" }, h("span", { class: "badge human", "data-pr-manual": p.id, title: w.ship.manual.at ? new Date(w.ship.manual.at).toLocaleString() : "" }, T("Marked by hand", "手動標記")),
    ro() ? null : h("button", { type: "button", class: "btn sm", "data-pr-undo-live": p.id, "data-pop-i": String(k.i++), title: T("Put it back on Merged, not live (the Pull requests page's Undo)", "放回「已合併未上線」（同 Pull requests 頁的撤銷）"),
      onclick: async () => { release(); try { await postJ("/api/prs/ship/undo", { pr: p.id }); } catch (e) { MS.errs.set(`${id}:running`, e.message); } await after(id); } }, T("Undo", "撤銷"))) : null;
  const missed = p.missed?.length ? h("a", { class: "ms-missed", href: `#/prs?pr=${enc(p.id)}`, "data-pr-missed": p.missed.join(","), "data-pop-i": String(k.i++) }, icon("alert", "ic sm"),
    T(`A release may have missed ${p.missed.join(", ")} — see it on Pull requests`, `release 可能漏掉 ${p.missed.join("、")} — 到 Pull requests 看`)) : null;
  const gone = p.gone ? h("span", { class: "ms-gone faint", "data-pr-gone": p.id, title: p.liveAt ? new Date(p.liveAt).toLocaleString() : "" }, T("No longer followed by Pull requests", "Pull requests 已不再追蹤")) : null;
  const OK = new Set(["passed", "chosen"]), BAD = new Set(["failed", "error", "interrupted"]), cs = sb?.chain || [];
  const chain = cs.length ? h("div", { class: "ms-chain", "data-pr-chain": run, role: "img", "aria-label": `workflow ${run}: ${cs.map((c) => `${c.label} ${c.outcome}`).join(", ")}` },
    cs.flatMap((c, i) => [i ? h("span", { class: "ms-chain-a", "aria-hidden": "true" }, "→") : null,
      h("span", { class: `ms-chain-c${OK.has(c.outcome) ? " ok" : BAD.has(c.outcome) ? " bad" : c.outcome === "running" ? " run" : ""}`, title: `${c.label} · ${T(`round ${c.round}`, `第 ${c.round} 輪`)} · ${c.outcome}` },
        `${c.label}${c.round > 1 ? ` ${c.round}` : ""}${OK.has(c.outcome) ? " ✓" : BAD.has(c.outcome) ? " ✗" : ""}`)])) : null;
  // 交給 workflow: the same start as Start a task, with this PR (the Task is filed under it)
  const hand = ro() || d.mission.status === "done" || !window.crewStart ? null : h("button", { type: "button", class: "btn ghost icon ms-hand", "data-pr-hand": p.id, "data-pop-i": "",
    title: T("Hand to a workflow: start a workflow Task on this PR, its round in the workflow's sandbox", "交給 workflow：在這個 PR 開 workflow 任務，回合在 workflow 的沙盒裡跑"), "aria-label": T(`Hand ${p.id} to a workflow`, `把 ${p.id} 交給 workflow`),
    onclick: (e) => { e.stopPropagation(); u.pop = false; MS.sheet = true; openStart(d, id, p); reveal("[data-mission-start-wf]"); } }, icon("shield", "ic sm"));
  const unlink = ro() ? null : h("button", { type: "button", class: "btn ghost icon ms-x", "data-pr-unlink": p.id, "data-pop-i": String(k.i++), title: T("Take off this Mission", "從這個任務目標移除"), "aria-label": `${T("Take off this Mission", "從這個任務目標移除")}: ${p.id}`,
    onclick: () => act(id, "link", { kind: "pr", ref: p.id, on: false }, "running") }, icon("x", "ic sm"));
  return h("div", { class: `rm-pr${p.you ? " you" : ""}${u.hl === p.id ? " hl" : ""}`, "data-pr-row": p.id, "data-stage": p.stage },
    h("div", { class: "rm-pr-t" }, h("code", {}, prNum(p)), h("a", { class: "rm-pr-n", href: `#/prs?pr=${enc(p.id)}`, "data-pop-i": String(k.i++), title: T("On the Pull requests page", "在 Pull requests 頁") }, p.title || p.id),
      url ? h("a", { class: "btn ghost sm", href: url, target: "_blank", rel: "noopener noreferrer", "data-pop-i": String(k.i++), "data-pr-open": p.id, "aria-label": T(`Open ${p.id} on GitHub`, `在 GitHub 打開 ${p.id}`) }, T("Open PR", "開 PR"), icon("ext", "ic sm")) : null, hand, unlink),
    h("div", { class: "rm-pr-w" }, icon("github", "ic"), h("code", { title: prRepo(p) }, prRepo(p).split("/")[1] || prRepo(p)), branch ? [h("span", { class: "wt-sdot", "aria-hidden": "true" }, "·"), icon("branch", "ic"), h("code", { title: branch }, branch)] : null),
    h("div", { class: "rm-pr-s" }, labelledTrack(p), h("span", { class: `ms-stage-w s-${p.stage}` }, W(STAGE_WORD[p.stage])), prWaits(p) || gone || (p.you ? h("span", { class: "t-human", "data-pr-you": "1" }, youWord(p)) : null)),
    envs || manual ? h("div", { class: "rm-pr-s" }, envs, manual) : null, missed,
    chain ? h("div", { class: "rm-pr-s" }, chain, sb ? h("button", { type: "button", class: "btn sm", "data-pr-sandbox": run, "data-pop-i": String(k.i++),
      onclick: (e) => { e.stopPropagation(); u.pop = false; TM?.dockFocus?.(sb.id, false); own(); focusNow(`[data-dock-tab="${CSS.escape(sb.id)}"]`); } }, icon("shield", "ic sm"), T("Show the sandbox pane", "看沙盒窗格")) : null) : null,
    provOf(d, p));
}
function popover(d, id) {
  const u = uiOf(id), list = byYou(d.prs); if (!u.pop || !list.length) return null; const k = { i: 0 };
  // a PR whose branch Studio was not told: the Pull requests page's own list has it (read once, then on its own events)
  if (list.some((p) => !p.source?.branch) && window.crewTerminals?.prs === null) window.crewTerminals.loadPrs?.();
  const el = h("div", { class: "rm-pop", role: "dialog", "aria-label": T("This Mission's PRs", "這個任務目標的 PR"), "data-pr-pop": "1", onclick: (e) => e.stopPropagation() },
    h("div", { class: "rm-pop-h" }, h("b", {}, `PR · ${list.length}`), h("span", { class: "faint" }, T("Followed by itself: PRs the lead agent opens, PRs on the branches of the Mission's folders", "自動追蹤：主 agent 開的 PR、任務資料夾分支上的 PR")),
      h("button", { type: "button", class: "btn ghost icon", "data-pop-x": "1", "aria-label": T("Close", "關閉"), onclick: () => { u.pop = false; own(); focusNow(u.ret); } }, icon("x", "ic sm"))),
    list.map((p) => popRow(d, id, p, k)));
  el.querySelectorAll("[data-pop-i]").forEach((x, i) => { x.dataset.popI = String(i); }); // the arrows go in the order they are read
  return el;
}
// the menu and the popover close on Esc (the focus back on what opened them) and on a click elsewhere; arrows move in them
addEventListener("click", (e) => { const u = curId() && MS.ui.get(curId()); if (!u || !(u.menu || u.pop) || e.target.closest?.(".rm-menu, .rm-pop, .rm-prs")) return; u.menu = false; u.pop = false; own(); });
// Tab out of the menu or the popover closes it at once, the focus going where it went: they are taken off the page in place
// (no redraw while the focus moves)
document.addEventListener("focusout", (e) => {
  const u = curId() && MS.ui.get(curId()), to = e.relatedTarget; if (!u || !(u.menu || u.pop) || !to || to.closest?.(".rm-menu, .rm-pop, .rm-prs")) return;
  u.menu = false; u.pop = false;
  for (const m of document.querySelectorAll(".rm-menu.open")) { m.classList.remove("open"); m.querySelector(':scope > [role="menu"]')?.remove(); m.querySelector("[data-mission-menu]")?.setAttribute("aria-expanded", "false"); }
  document.querySelectorAll(".rm-pop").forEach((x) => x.remove());
  document.querySelectorAll('[data-pr-chip][aria-expanded="true"], [data-pr-sum][aria-expanded="true"]').forEach((x) => x.setAttribute("aria-expanded", "false"));
}, true);
addEventListener("keydown", (e) => {
  const u = curId() && MS.ui.get(curId()); if (!u || !(u.menu || u.pop)) return;
  if (document.activeElement?.closest?.(".xterm")) return; // a terminal's Esc is its program's (it interrupts Claude Code)
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); u.menu = false; u.pop = false; own(); focusNow(u.ret); return; }
  const box = document.activeElement?.closest?.('.rm-menu [role="menu"], .rm-pop');
  if (!box || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  const xs = [...box.querySelectorAll(box.matches(".rm-pop") ? "[data-pop-i]" : '[role="menuitem"]')], i = xs.indexOf(document.activeElement);
  const j = e.key === "Home" ? 0 : e.key === "End" ? xs.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + xs.length) % xs.length;
  e.preventDefault(); e.stopPropagation(); xs[j]?.focus();
}, true);
/** deleting asks once, on the page (never a browser dialog): its Tasks and PRs are not touched and go back to Unfiled */
function deleteAsk(m, id) {
  if (MS.deleting !== id) return null;
  const nt = m.tasks.length, np = m.prs.length;
  const kept = nt || np ? T(`Its ${[nt ? `${nt} Task${nt > 1 ? "s" : ""}` : "", np ? `${np} PR${np > 1 ? "s" : ""}` : ""].filter(Boolean).join(" and ")} stay as they are and go back to Unfiled.`, `它的${[nt ? `${nt} 個任務` : "", np ? `${np} 個 PR` : ""].filter(Boolean).join("和")}不會被刪除，會回到「未歸檔」。`) : null;
  return h("div", { class: "ms-finish ms-delete", role: "alert", "data-delete-ask": "1" },
    h("div", { class: "ms-finish-t" }, icon("trash", "ic sm"), h("b", {}, T(`Delete “${m.title}”?`, `刪除「${m.title}」？`))),
    h("div", {}, [kept, T("Its done items, materials and asks are deleted with it.", "完成條件、資料和問題會一起刪除。")].filter(Boolean).join(" ")),
    h("div", { class: "ms-finish-a" },
      h("button", { type: "button", class: "btn danger", "data-delete-confirm": "1", onclick: async () => {
        release();
        try { await postJ(`/api/missions/${enc(id)}/delete`, {}); }
        catch (e) { MS.errs.set(`${id}:head`, e.message); MS.deleting = null; own(); return; }
        MS.deleting = null; MS.pages.delete(id); MS.at = Date.now(); await loadList();
        toast(T("Mission deleted", "已刪除任務目標")); location.hash = "#/missions"; own();
      } }, T("Delete", "刪除")),
      h("button", { type: "button", class: "btn ghost", "data-delete-cancel": "1", onclick: () => { MS.deleting = null; own(); } }, T("Cancel", "取消"))));
}
/** the Mission's PRs not in production yet (unknown counts: Studio cannot say it is live) */
const openPrs = (id) => (MS.pages.get(id)?.data?.prs || []).filter((p) => p.stage !== "live" && p.stage !== "closed");
function finishWarn(m, id) {
  if (!MS.finishing.has(id) || m.status === "done") return null;
  const left = openPrs(id); if (!left.length) { MS.finishing.delete(id); return null; }
  const n = left.length;
  return h("div", { class: "ms-finish", role: "alert", "data-finish-warn": String(n) },
    h("div", { class: "ms-finish-t" }, icon("alert", "ic sm"), h("b", {}, T(n === 1 ? "1 PR is not live yet:" : `${n} PRs are not live yet:`, `還有 ${n} 個 PR 還沒上線：`))),
    h("ul", { class: "ms-finish-l" }, left.map((p) => h("li", { "data-finish-pr": p.id }, h("a", { href: `#/prs?pr=${enc(p.id)}` }, p.title !== p.id ? `${p.id} ${p.title}` : p.id), " · ", h("span", { class: `ms-stage-w s-${p.stage}` }, W(STAGE_WORD[p.stage]))))),
    h("div", { class: "ms-finish-a" },
      h("button", { type: "button", class: "btn", "data-finish-anyway": "1", onclick: () => { MS.finishing.delete(id); act(id, "", { status: "done" }, "head"); } }, T("Finish anyway", "仍然完成")),
      h("button", { type: "button", class: "btn ghost", "data-finish-cancel": "1", onclick: () => { MS.finishing.delete(id); own(); } }, T("Keep it going", "繼續進行"))));
}
function track(stage) {
  const at = STAGES.indexOf(stage);
  return h("span", { class: "ms-track", "aria-hidden": "true" }, STAGES.map((s, i) => h("i", { class: at < 0 ? null : i < at ? "done" : i === at ? (stage === "live" ? "done at" : "at") : null, title: W(STAGE_WORD[s]) })));
}
/** what PR watch says a PR waits on, in the Pull requests page's own words: an open PR's next step and who; a merged
 *  one not in production yet, the environment it waits on */
function prWaits(p) {
  const w = p.watch, V = window.crewPrView; if (!w || !V) return null;
  try {
    if (w.kind === "open" && w.next) return h("span", { class: "ms-waits", "data-pr-waits": "1" }, h("b", { class: `t-${V.tone(w.next.kind)}`, "data-pr-next": w.next.rule }, V.nextWord(w.next)), " · ", h("span", { "data-pr-who": "1" }, V.openWaits(w)));
    if (w.kind === "merged" && w.ship && !w.ship.live) { const n = V.shipNext(w); return h("span", { class: "ms-waits", "data-pr-waits": "1" }, h("span", { "data-pr-who": "1" }, n.waits)); }
  } catch { /* a row of another shape: the stage word says enough */ }
  return null;
}
/** a PR on a Mission page or Unfiled: the stage track and word, what it waits on, its environments (the Pull requests
 *  page's chips), the hand mark, and a service a release may have missed */
function prRowView(p, tail, missionId, attrs = {}) {
  const w = p.watch, V = window.crewPrView, href = `#/prs?pr=${enc(p.id)}`;
  const chips = w && V && w.envs.length ? h("span", { class: "pw-envs ms-envs", "data-pr-envs": "1" }, V.envChips(w, w.kind === "open")) : null;
  const manual = w?.kind === "merged" && w.ship?.manual ? h("span", { class: "ms-manual" }, h("span", { class: "badge human", "data-pr-manual": p.id, title: w.ship.manual.at ? new Date(w.ship.manual.at).toLocaleString() : "" }, T("Marked by hand", "手動標記")),
    ro() ? null : h("button", { type: "button", class: "btn sm", "data-pr-undo-live": p.id, title: T("Put it back on Merged, not live (the Pull requests page's Undo)", "放回「已合併未上線」（同 Pull requests 頁的撤銷）"),
      onclick: async () => { release(); try { await postJ("/api/prs/ship/undo", { pr: p.id }); } catch (e) { MS.errs.set(missionId ? `${missionId}:running` : "unfiled", e.message); } await after(missionId); } }, T("Undo", "撤銷"))) : null;
  const missed = p.missed?.length ? h("a", { class: "ms-missed", href, "data-pr-missed": p.missed.join(",") }, icon("alert", "ic sm"),
    T(`A release may have missed ${p.missed.join(", ")} — see it on Pull requests`, `release 可能漏掉 ${p.missed.join("、")} — 到 Pull requests 看`)) : null;
  // seen live, then dropped by PR watch (14 days after it went live): still live, no longer followed there
  const gone = p.gone ? h("span", { class: "ms-gone faint", "data-pr-gone": p.id, title: p.liveAt ? new Date(p.liveAt).toLocaleString() : "" }, T("No longer followed by Pull requests", "Pull requests 已不再追蹤")) : null;
  const sub = prWaits(p) || gone, extra = sub || chips || manual || missed;
  return h("div", { class: `ms-row ms-pr${p.you ? " you" : ""}`, "data-pr-row": p.id, "data-stage": p.stage, ...attrs }, icon("pr", "ic sm"),
    h("a", { class: "ms-row-main", href }, h("span", { class: "ms-row-t" }, p.title), p.title !== p.id ? h("code", { class: "ms-id" }, p.id) : null),
    h("span", { class: "ms-stage" }, track(p.stage), h("span", { class: `ms-stage-w s-${p.stage}` }, W(STAGE_WORD[p.stage]))), tail,
    extra ? h("div", { class: "ms-pr-sub" }, sub, chips, manual) : null, missed);
}
/** in the sheet: the Mission's Tasks (the lead's workflow Tasks join on their own), a Task or PR linked by hand, Start a
 *  task (the Tasks page's start, on this Mission) and From Unfiled */
function tasksSec(d, id) {
  const unlink = (kind, ref) => ro() ? null : h("button", { type: "button", class: "btn ghost icon ms-x", title: T("Take off this Mission", "從這個任務目標移除"), "aria-label": `${T("Take off this Mission", "從這個任務目標移除")}: ${ref}`, onclick: () => act(id, "link", { kind, ref, on: false }, "running") }, icon("x", "ic sm"));
  const taskRow = (t) => { const w = RUN_WORD[t.status] || [t.found ? (t.status || "") : "Not found", t.found ? (t.status || "") : "找不到", ""];
    return h("div", { class: "ms-row", "data-task-row": t.id }, icon("play", "ic sm"),
      h("a", { class: "ms-row-main", href: `#/run/${enc(t.id)}` }, h("span", { class: "ms-row-t" }, t.title), h("code", { class: "ms-id" }, t.id)),
      h("span", { class: `badge ${w[2]}`.trim() }, w[2] === "run" ? h("span", { class: "d pulse" }) : null, T(w[0], w[1])), unlink("task", t.id)); };
  const link = ro() ? null : h("form", { class: "ms-inline", onsubmit: (e) => {
    e.preventDefault(); const v = e.target.querySelector("input").value.trim(); if (!v) return;
    const gh = /github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/i.exec(v);
    const ref = /^R-\d+$/i.test(v) ? { kind: "task", ref: v.toUpperCase() } : gh ? { kind: "pr", ref: `${gh[1]}/${gh[2]}#${gh[3]}` } : /^[\w.-]+\/[\w.-]+#\d+$/.test(v) ? { kind: "pr", ref: v } : null;
    if (!ref) { MS.errs.set(`${id}:running`, T("Paste a Task id (R-12), a pull request (owner/repo#12) or its GitHub link.", "貼上任務編號（R-12）、PR（owner/repo#12）或它的 GitHub 連結。")); release(); own(); refocus("[data-link-ref]"); return; }
    act(id, "link", { ...ref, on: true }, "running", "[data-link-ref]");
  } }, h("input", { class: "input", type: "text", autocomplete: "off", "data-link-ref": "1", placeholder: T("Link a Task (R-12) or a PR (owner/repo#12) by hand", "手動連結任務（R-12）或 PR（owner/repo#12）"), "aria-label": T("Task or pull request", "任務或 PR") }),
    h("button", { class: "btn", type: "submit" }, T("Link", "連結")));
  return h("section", { class: "ms-sec", "data-sec": "running", "aria-labelledby": "msRun" },
    h("div", { class: "sec-head" }, h("h2", { id: "msRun" }, T("Tasks and links", "任務與連結")), d.tasks.length ? h("span", { class: "badge" }, String(d.tasks.length)) : null),
    startPanel(d, id),
    h("div", { class: "card ms-list" }, d.tasks.length ? d.tasks.map(taskRow) : h("div", { class: "ms-empty-row" }, T("No Tasks yet. The workflow Tasks the lead agent starts show here and in the dock. Its PRs are the chips above the terminal.", "還沒有任務。主 agent 開的 workflow 任務會出現在這裡和終端機；它開的 PR 是終端機上方的標籤。")),
      h("div", { class: "ms-foot" }, link, h("div", { class: "ms-plan-acts" }, startButton(d, id), h("a", { class: "btn ghost sm", href: "#/unfiled" }, T("From Unfiled", "從未歸檔加入"))), errBox(id, "running"))));
}
/** Tasks and links, Materials, Asks: a sheet over the dock's panes (below its tab row), opened from ⋯ 資料與詢問 (and by
 *  link by hand, 開 workflow 任務… and 交給 workflow), so the page never scrolls past its first screen. It stays open across
 *  the Mission pages of this tab until closed (×, or Esc outside a field) */
function rmMore(d, id) {
  if (!MS.sheet) return h("div", { class: "rm-more", "data-rm": "more" });
  const close = () => { MS.sheet = false; release(); own(); focusNow("[data-mission-menu]"); };
  return h("div", { class: "rm-more rm-sheet", "data-rm": "more", "data-mission-more": "1", role: "dialog", "aria-labelledby": "rmSheetH" },
    h("div", { class: "rm-sheet-h" }, h("b", { id: "rmSheetH" }, T("Materials and asks", "資料與詢問")), h("span", { class: "faint" }, T("Tasks and links, materials, asks", "任務與連結、資料、詢問")),
      h("button", { type: "button", class: "btn ghost icon", "data-more-close": "1", "aria-label": T("Close", "關閉"), title: T("Close", "關閉"), onclick: close }, icon("x", "ic sm"))),
    tasksSec(d, id), h("div", { class: "ms-cols" }, materialsSec(d, id), asksSec(d.mission, id)));
}
/** the sheet starts under the dock's tab row (the tabs and PR chips stay in reach), and ends with the dock */
function placeSheet() {
  const page = curId() && document.querySelector(`#view > [data-mission-page="${CSS.escape(curId())}"]`), sheet = page?.querySelector(".rm-sheet"); if (!sheet) return;
  const scr = page.querySelector(".rm-screen"), dock = page.querySelector("[data-mission-dock]"), row = dock?.querySelector(":scope > .ms-dock-h");
  if (!scr || !dock) return;
  sheet.style.top = `${Math.round((row || dock).getBoundingClientRect()[row ? "bottom" : "top"] - scr.getBoundingClientRect().top)}px`;
}
// Esc closes the sheet, unless a field or a box of its own has it (the material content box's Esc is its own)
addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !MS.sheet || !curId() || e.defaultPrevented) return;
  const a = document.activeElement; if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.closest?.(".xterm, .rm-pop, .rm-menu"))) return;
  e.preventDefault(); MS.sheet = false; own(); focusNow("[data-mission-menu]");
});
/** the built-in baton's name carries "(built in)" beside the captain's own baton: a chip has no room for it */
const pageSkill = (name) => String(name || "").replace(/ \(built in\)$/, "");
const BATON = "studio-baton";
/** what the desktop's Materials need: the skill library (the room default's list, read again each time that opens) and the review room's own default */
function loadRoomChoices(again = false) {
  if (MS.skills && !again || ro()) return; MS.skills ||= [];
  Promise.all([getJ("/api/skills").then((j) => { MS.skills = Array.isArray(j.skills) ? j.skills : []; }), getJ("/api/review-room/explain/settings").then((j) => { MS.explain = j; })].map((x) => x.catch(() => {}))).then(redraw);
}
/** opening it makes a first page by itself: no page yet, and baton is what the Mission (else Studio) starts a room with */
const makesFirst = (x, m) => !x.facts?.pages?.length && x.facts?.open !== false && !x.facts?.archived && !!MS.explain?.autoRun && (m.roomDefault?.skill ?? MS.explain.defaultSkill) === BATON;
/** a file is read again on each opening, and a changed one gets a page by itself where baton made the last one */
const makesNext = (x) => x.kind === "file" && x.facts?.pages?.at(-1)?.skill === "baton (built in)" && x.facts.open && !x.facts.archived && !!MS.explain?.autoRun && MS.explain.defaultSkill === BATON;
/** a row's own state: opening, why it was refused, the box for a link's content with what was typed. Kept outside the row: the page redraws it */
const matKey = (id, x) => `${id}/${x.id}/${x.addedAt}`;
const matUi = (id, x) => { const k = matKey(id, x); let u = MS.mats.get(k); if (!u) MS.mats.set(k, u = { busy: false, err: null, code: null, box: false, text: "", file: null }); return u; };
/** A row whose open ended while the captain was at another one: drawn anew by itself, since a page redraw waits while they type
 *  (app.js soft), often in the other row's box; the page then reads what the open changed */
function settled(id, x) {
  const d = MS.pages.get(id)?.data, now = d?.materials.find((y) => y.id === x.id), el = document.querySelector(`[data-material="${CSS.escape(x.id)}"]`);
  if (now && el) { if (el.contains(document.activeElement)) own(); else el.replaceWith(materialRow(now, d.mission, id)); }
  refresh();
}
/** the room knows the Mission it was opened from by its address: a reload keeps it (public/review-mission.js) */
const roomHref = (room, id) => `#/room/${enc(room)}?mission=${enc(id)}`;
/** Open a material's room. The captain is taken there only when this is still the page, and the row, they are waiting on */
async function openMaterial(id, x, body) {
  const key = matKey(id, x), u = matUi(id, x); if (u.busy) return;
  const row = `[data-material-open="${CSS.escape(x.id)}"]`, text = `[data-material-text="${CSS.escape(x.id)}"]`, send = `[data-material-send="${CSS.escape(x.id)}"]`;
  const here = () => curId() === id, focus = (sel) => { if (here() && MS.want === key) refocus(sel); };
  const refused = (err, code = null) => Object.assign(u, { err, code });
  MS.want = key; refused(null); release(); u.busy = true; own(); focus(u.box ? send : row);
  try {
    const content = !body ? {} : body.file ? { name: body.file.name, base64: await window.crewReviewDoc.base64(body.file) } : { text: body.text };
    const out = await postJ(`/api/missions/${enc(id)}/materials/${enc(x.id)}/room`, content);
    Object.assign(u, { busy: false, box: false, text: "", file: null }); if (out.gone) refused(said(out.gone));
    if (here() && MS.want === key) { if (out.gone) toast(said(out.gone)); location.hash = roomHref(out.room, id); }
    else if (here()) settled(id, x);
  } catch (e) {
    u.busy = false;
    if (e.code === "needs_content") { u.box = true; own(); return focus(text); }
    refused(said(e.message), e.code);
    if (e.status !== 404 || e.code !== "notFound") { own(); return focus(u.box && !u.file ? text : u.box ? send : row); }
    // the material, or its Mission, was removed while its room opened: there may be no row left to say it under
    const st = MS.pages.get(id); await loadPage(id); const now = MS.pages.get(id);
    if (now?.err?.status === 404) { delete now.data; toast(T("This Mission was deleted.", "這個任務目標已經被刪除。")); }
    else { refused(T("This material is no longer on this Mission.", "這份資料已經不在這個任務目標裡。")); if (!st?.data?.materials || !now?.data?.materials.some((y) => y.id === x.id)) { MS.errs.set(`${id}:materials`, u.err); MS.mats.delete(key); } }
    await loadList(); own();
  }
}
function contentBox(x, u, id) {
  const close = () => { Object.assign(u, { box: false, err: null }); release(); own(); refocus(`[data-material-open="${CSS.escape(x.id)}"]`); };
  const go = () => { const none = u.file ? false : !u.text.trim(), err = none ? T("Paste the text or choose a file first.", "請先貼上內容或選一個檔案。") : window.crewReviewDoc.tooBig(u.file || new Blob([u.text]));
    if (!err) return openMaterial(id, x, u.file ? { file: u.file } : { text: u.text });
    Object.assign(u, { err, code: null }); release(); own(); refocus(u.file ? `[data-material-send="${CSS.escape(x.id)}"]` : `[data-material-text="${CSS.escape(x.id)}"]`); };
  const file = h("input", { type: "file", hidden: true, tabindex: "-1", accept: window.crewReviewDoc.accept, onchange: (e) => { const f = e.target.files?.[0]; if (!f) return; Object.assign(u, { file: f, err: null }); own(); refocus(`[data-material-send="${CSS.escape(x.id)}"]`); } });
  return h("form", { class: "ms-content", "data-material-content": x.id, "aria-label": `${T("The content of", "內容")}: ${x.title}`, onsubmit: (e) => { e.preventDefault(); go(); }, onkeydown: (e) => { if (e.key === "Escape" && !e.isComposing && !u.busy) { e.stopPropagation(); close(); } } },
    h("p", { class: "faint" }, T("The page needs your sign-in, so Studio does not open it.", "這份文件要登入才看得到，Studio 不會去讀。")), file,
    u.file ? h("div", { class: "ms-content-f" }, icon("doc", "ic sm"), h("span", {}, `${u.file.name} · ${window.crewReviewDoc.size(u.file.size)}`), h("button", { type: "button", class: "btn ghost sm", "data-material-nofile": x.id, disabled: u.busy, onclick: () => { Object.assign(u, { file: null, err: null }); own(); refocus(`[data-material-text="${CSS.escape(x.id)}"]`); } }, T("Paste the text instead", "改用貼上")))
      : h("textarea", { class: "input", rows: 5, "data-material-text": x.id, readonly: u.busy, placeholder: T("Paste its text here", "把內容貼在這裡"), "aria-label": T("The document's text", "文件內容"), oninput: (e) => { u.text = e.target.value; } }, u.text),
    h("div", { class: "ms-content-b" }, h("button", { type: "submit", class: "btn primary sm", "data-material-send": x.id, "aria-busy": u.busy ? "true" : null }, u.busy ? T("Opening…", "開啟中…") : T("Open its room", "開啟審查室")),
      u.file ? null : h("button", { type: "button", class: "btn sm", "data-material-pick": x.id, disabled: u.busy, onclick: () => file.click() }, T("Choose a file…", "選擇檔案…")),
      h("button", { type: "button", class: "btn ghost sm", "data-material-cancel": x.id, disabled: u.busy, onclick: close }, T("Cancel", "取消"))));
}
function materialRow(x, m, id) {
  // a folder on this Mac opens no room (the server refuses it, is_folder): its row only lists it
  const folder = x.kind === "folder";
  const f = x.facts, n = f?.answered || 0, u = ro() ? { busy: false } : matUi(id, x), state = x.understood ? "understood" : n ? "asked" : "none";
  const last = f?.last?.question || "";
  const line = u.busy ? T("Opening its room…", "正在開啟審查室…")
    : state === "understood" ? [T("✓ Got it", "✓ 懂了"), x.newer ? T(" · newer version since", " · 之後有新版本") : null]
    : state === "asked" ? [T(`${n} ${n === 1 ? "question" : "questions"} · not clear yet`, `已問 ${n} 題 · 還沒懂`), last ? T(" · last: ", " · 最後一問：") : null, last || null]
    : folder ? T("A folder: add a file in it to ask about it", "資料夾：加入裡面的檔案才能提問")
    : T("Not asked yet", "還沒問");
  const body = [icon(MAT_ICON[x.kind] || "doc", "ic sm"), h("span", { class: "ms-mat-b" }, h("span", { class: "ms-row-t" }, x.title),
    h("span", { class: `ms-mat-s ${state}`, title: state === "asked" ? last || null : null }, line),
    h("span", { class: "ms-mat-m" }, (f?.pages || []).map((v) => h("span", { class: "badge", "data-material-page": String(v.n) }, `v${v.n} ${pageSkill(v.skill)}`)),
      h("span", { class: "ms-mat-w" }, h("span", {}, W(SOURCE_WORD[x.source])), x.title !== x.ref ? h("code", { class: "ms-id" }, x.ref) : null)))];
  const main = !ro() && !folder ? h("button", { type: "button", class: "ms-plain ms-mat-open", "data-material-open": x.id, "aria-busy": u.busy ? "true" : null,
      title: makesFirst(x, m) ? T("Opens its room and makes a first page", "開啟審查室，並先做一份說明頁") : makesNext(x) ? T("Opens its room; a changed file gets a new page", "開啟審查室；檔案有變動時會再做一頁") : T("Open its review room", "開啟它的審查室"), onclick: () => openMaterial(id, x) }, body)
    : x.room ? h("a", { class: "ms-plain ms-mat-open", "data-material-open": x.id, href: roomHref(x.room, id) }, body)
    : h("div", { class: "ms-mat-open" }, body);
  const href = x.kind === "link" && isUrl(x.ref) ? x.ref : x.kind === "pr" ? `#/prs?pr=${enc(x.ref)}` : null, orig = T("Open the original", "開啟原件");
  return h("div", { class: "ms-mat", "data-material": x.id, "data-material-state": state }, h("div", { class: "ms-row" }, main,
      href ? h("a", { class: "btn ghost icon ms-orig", href, ...(x.kind === "link" ? { target: "_blank", rel: "noopener noreferrer" } : {}), "data-material-original": x.id, title: orig, "aria-label": `${orig}: ${x.title}` }, icon("link", "ic sm")) : null,
      ro() ? null : h("button", { type: "button", class: "btn ghost icon ms-x", "data-material-remove": x.id, title: T("Remove", "移除"), "aria-label": `${T("Remove", "移除")}: ${x.title}`, onclick: () => { MS.mats.delete(matKey(id, x));
        // the keyboard goes on to the next row (the last one: the row before it), and to the add field when none is left
        const all = MS.pages.get(id)?.data?.materials || [], i = all.findIndex((y) => y.id === x.id), next = all[i + 1] || all[i - 1];
        act(id, "materials", { remove: x.id }, "materials", next ? `[data-material-remove="${CSS.escape(next.id)}"]` : "[data-material-ref]"); } }, icon("x", "ic sm"))),
    u.box ? contentBox(x, u, id) : null,
    u.err ? h("div", { class: "err ms-mat-err", role: "alert", "data-material-error": x.id }, u.err, u.code === "not_connected" ? [" ", h("a", { href: "#/projects" }, T("Open Projects", "開啟專案"))] : null) : null);
}
/** The skill and instructions this Mission's new rooms start with. What is typed is kept until it is saved */
function roomDefaultBox(m, id) {
  if (ro()) return null;
  const st = MS.roomDefault.get(id) || { open: false, draft: null }; MS.roomDefault.set(id, st);
  const cur = { skill: m.roomDefault?.skill || "", prompt: m.roomDefault?.prompt || "" }, v = st.draft || cur, skills = MS.skills || [];
  const nameOf = (sid) => { const s = skills.find((k) => k.id === sid); return sid === BATON ? T("baton (built in)", "baton（內建）") : s?.name || sid; };
  const edit = (x) => { st.draft = { ...(st.draft || cur), ...x }; };
  const prompt = h("textarea", { class: "input", rows: 3, maxlength: 2000, "data-room-default-prompt": id, disabled: !v.skill, placeholder: T("e.g. Link every claim to its line on GitHub.", "例如：每個說法都連到 GitHub 的那一行。"), oninput: (e) => edit({ prompt: e.target.value }) }, v.prompt);
  const pick = h("select", { class: "input", "data-room-default-skill": id, onchange: (e) => { edit({ skill: e.target.value }); prompt.disabled = !e.target.value; } },
    h("option", { value: "", selected: !v.skill }, T("Studio's own default", "Studio 的預設")),
    v.skill && !skills.some((s) => s.id === v.skill) ? h("option", { value: v.skill, selected: true }, nameOf(v.skill)) : null,
    skills.map((s) => h("option", { value: s.id, selected: s.id === v.skill }, nameOf(s.id))));
  const save = async (e) => { e.preventDefault(); const sent = st.draft || cur;
    if (await act(id, "room-default", sent.skill ? { skill: sent.skill, prompt: sent.prompt } : { clear: true }, "room-default", "[data-room-default-save]")) { if (st.draft === sent) st.draft = null; own(); toast(T("Room default saved", "已儲存審查室預設")); } };
  return h("details", { class: "ms-rd", "data-room-default": id, open: st.open, ontoggle: (e) => { if (st.open === e.target.open) return; st.open = e.target.open; if (st.open) loadRoomChoices(true); } },
    h("summary", { "data-room-default-toggle": id }, T("Room default", "審查室預設"), h("span", { class: "faint" }, ` · ${cur.skill ? nameOf(cur.skill) : T("Studio's own default", "Studio 的預設")}`)),
    h("form", { onsubmit: save },
      h("p", { class: "faint" }, T("A room opened from this Mission starts with this. Rooms already there stay as they are.", "從這個任務目標新開的審查室會照這個開始，已有的審查室不變。")),
      h("label", {}, h("span", {}, T("Skill", "技能")), pick), h("label", {}, h("span", {}, T("Instructions", "指示")), prompt),
      h("button", { type: "submit", class: "btn sm", "data-room-default-save": id }, T("Save", "儲存"))), errBox(id, "room-default"));
}
// ---------- Start a task: the Tasks page's start, on this Mission ----------
// The workflow list, the project picker, the declared inputs and Start are runtime's own (window.crewStart, public/runtime.js),
// so the staffing confirmation shows as it does everywhere and nothing here decides who works or where. The start carries
// `mission`: the server links the Task in the same request (POST /api/wruns), so it never lands in Unfiled. The brief is the
// Mission's title, goal, done items not ticked yet and materials, the captain's to change. No control on a phone.
const freshStart = (id) => ({ id, open: false, wfs: null, wfErr: null, wf: "", now: "", brief: "", busy: false, err: null, pr: null });
MS.start = freshStart(null);
function missionBrief(d) {
  // only Studio's labels go through T(): the captain's words reach the agent as typed (no 简体 conversion of a title or goal)
  const m = d.mission, lines = [T("Mission: ", "任務目標：") + m.title];
  if ((m.goal || "").trim()) lines.push(T("Goal: ", "目標：") + m.goal.trim());
  const open = m.done.filter((x) => !x.checked);
  if (open.length) lines.push("", T("Not done yet:", "還沒完成："), ...open.map((x) => `- ${x.text}`));
  const prs = m.prs.filter((p) => !d.materials.some((x) => x.kind === "pr" && x.ref.toLowerCase() === p.toLowerCase()));
  // one line each: the captain's words never break the brief's own structure. A note is named, never quoted: its text is
  // someone's finding (data, not instructions; a review room fences it as untrusted), so the brief points at the Mission's material
  const line = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
  const noteTitle = (x) => { const t = line(x.title); return t && !line(x.ref).startsWith(t) ? t.slice(0, 120) : null; };
  const mats = [...d.materials.map((x) => x.kind === "note" ? `- ${T("Note", "筆記")}${noteTitle(x) ? ` “${noteTitle(x)}”` : ""} (${m.id} ${x.id})`
    : line(x.title) && x.title !== x.ref ? `- ${line(x.title)}: ${line(x.ref)}` : `- ${line(x.ref)}`), ...prs.map((p) => `- ${p}`)];
  if (mats.length) lines.push("", T("Materials:", "資料："), ...mats);
  return lines.join("\n");
}
/** a redraw the runtime helpers ask for (a project chosen, its crew read). A choice just made in a select is drawn at once
 *  and keeps the focus; while a text field has it, the page's soft redraw waits, so no caret, selection or IME input moves. */
function startRedraw() {
  const st = MS.start; if (!st.open || curId() !== st.id) { window.crewStart?.release(); return; }
  const a = document.activeElement, sel = a && a.tagName === "SELECT" && $("#view")?.contains(a) ? ["data-mission-start-wf", "data-run-project", "data-run-param"].find((k) => a.hasAttribute(k)) : null;
  if (!sel) return redraw();
  own(); refocus(`[${sel}="${CSS.escape(a.getAttribute(sel))}"]`);
}
/** the panel closes: runtime's helpers no longer redraw this page */
const closeStart = () => { MS.start.open = false; window.crewStart?.release(); };
async function openStart(d, id, pr = null) {
  // 交給 workflow on a PR's row: the same panel and start, with that PR named (the Task is filed under it: missionPr)
  const fresh = MS.start.id !== id || (pr ? MS.start.pr !== pr.id : !!MS.start.pr);
  const st = fresh ? (MS.start = freshStart(id)) : MS.start;
  if (pr && fresh) { st.pr = pr.id; st.now = `${pr.id}${pr.title && pr.title !== pr.id ? `: ${pr.title}` : ""}`.slice(0, 200); st.brief = `${T("Pull request: ", "Pull request：")}${pr.id}\n\n${missionBrief(d)}`; }
  st.open = true; st.err = null; if (!st.brief) st.brief = missionBrief(d);
  release(); own(); refocus("[data-mission-start-wf]");
  if (st.wfs || !window.crewStart) return;
  try { st.wfs = await window.crewStart.workflows(); st.wfErr = null; } catch (e) { st.wfErr = e.message; }
  startRedraw();
}
async function goStart(e, d, id) {
  const st = MS.start; if (st.busy) return;
  const text = [st.now.trim(), st.brief.trim()].filter(Boolean).join("\n\n"), jump = e.metaKey || e.ctrlKey;
  const say = (en, tw, sel) => { st.err = T(en, tw); release(); own(); refocus(sel); };
  if (!st.wf) return say("Choose a workflow first.", "請先選擇流程。", "[data-mission-start-wf]");
  if (!text) return say("Say what this Task should do.", "寫下這個任務要做什麼。", "[data-mission-start-now]");
  st.busy = true; st.err = null; release(); own();
  try {
    // a one-line ask names the Task; without one the Task takes the Mission's title
    const r = await window.crewStart.start({ workflow: st.wf, text, mission: id, ...(st.pr ? { missionPr: st.pr } : {}), ...(st.now.trim() ? {} : { title: d.mission.title }) });
    st.busy = false;
    if (!r) { own(); return; } // the staffing confirmation was cancelled: nothing started, the panel stays as it was
    MS.start = freshStart(id); window.crewStart?.release();
    if (r.missionLinked === false) MS.errs.set(`${id}:running`, T(`${r.id} started, but it could not be added to this Mission. Add it below.`, `${r.id} 已開始，但沒能加進這個任務目標，請在下面加入。`));
    else toast(T(`Started ${r.id}`, `已開始 ${r.id}`));
    if (jump) { location.hash = `#/run/${enc(r.id)}`; return; }
    await after(id);
  } catch (err) { st.busy = false; st.err = err.message; own(); }
}
function startButton(d, id) {
  if (ro() || d.mission.status === "done" || !window.crewStart) return null;
  const open = MS.start.open && MS.start.id === id;
  return h("button", { class: `btn sm${open ? " ghost" : ""}`, type: "button", "data-mission-start-open": "1", "aria-expanded": String(open),
    onclick: () => { if (open) { closeStart(); release(); own(); } else openStart(d, id); } }, icon("play", "ic sm"), T("Start a task", "開任務"));
}
function startPanel(d, id) {
  const st = MS.start, cs = window.crewStart;
  if (ro() || !cs || !st.open || st.id !== id || d.mission.status === "done") return null;
  const lbl = (en, tw, el) => h("label", { class: "ms-start-f" }, h("span", { class: "ms-start-l" }, T(en, tw)), el);
  const wf = h("select", { class: "input", "data-mission-start-wf": "1", disabled: !st.wfs || st.busy || null, onchange: (e) => { st.wf = e.target.value; st.err = null; startRedraw(); } },
    h("option", { value: "" }, st.wfs ? T("Choose a workflow", "選擇流程") : st.wfErr ? T("Workflows unreadable", "無法讀取流程") : T("Loading workflows…", "正在載入流程…")),
    (st.wfs || []).map((w) => h("option", { value: w.id, selected: st.wf === w.id || null }, w.name)));
  const about = st.wf ? (st.wfs || []).find((w) => w.id === st.wf)?.description : "";
  const now = h("input", { class: "input", type: "text", maxlength: 200, autocomplete: "off", "data-mission-start-now": "1", value: st.now,
    placeholder: T("What should this Task do? One line", "這次要做什麼？一句話"), oninput: (e) => { st.now = e.target.value; } });
  const brief = h("textarea", { class: "input ms-start-brief", rows: 8, "data-mission-start-brief": "1", oninput: (e) => { st.brief = e.target.value; } }); brief.value = st.brief;
  return h("div", { class: "card ms-start", "data-mission-start": id },
    h("div", { class: "ms-start-h" }, h("b", { "data-mission-start-pr": st.pr || null }, st.pr ? T(`Hand ${st.pr} to a workflow`, `把 ${st.pr} 交給 workflow`) : T("Start a task on this Mission", "在這個任務目標開任務")),
      h("span", { class: "faint" }, T("The same start as the Tasks page: its inputs, crew confirmation and sandbox.", "跟「任務」頁同一個開始：輸入、船員確認與沙盒都一樣。"))),
    lbl("Workflow", "流程", wf), about ? h("p", { class: "faint ms-start-about" }, about.slice(0, 220)) : null,
    st.wf ? h("div", { class: "ms-start-fields", "data-mission-start-fields": st.wf }, cs.fields(st.wf, startRedraw)) : null,
    lbl("This time", "這次", now), lbl("Brief, from this Mission", "說明（取自這個任務目標）", brief),
    st.err || st.wfErr ? h("div", { class: "err", role: "alert", "data-mission-start-err": "1" }, st.err || st.wfErr) : null,
    h("div", { class: "ms-start-acts" },
      h("button", { class: "btn", type: "button", "data-mission-start-cancel": "1", onclick: () => { closeStart(); st.err = null; release(); own(); refocus("[data-mission-start-open]"); } }, T("Cancel", "取消")),
      h("button", { class: "btn primary", type: "button", "data-mission-start-go": "1", disabled: st.busy || cs.blocked(st.wf) || null, title: T("⌘-click: open the Task once it starts", "按住 ⌘ 點：開始後打開這個任務"),
        onclick: (e) => goStart(e, d, id) }, icon("play", "ic sm"), st.busy ? T("Starting…", "開始中…") : T("Start", "開始"))));
}
// another page: runtime's helpers redraw only their own pages again (the panel draws its fields, and so the hook, anew on return)
addEventListener("hashchange", () => { if (curId() !== MS.start.id) window.crewStart?.release(); });
/** "Choose in Finder…": files and folders, several at once (POST /api/missions/pick-paths), then one addMany write.
 *  A path already in the list is skipped and said so; Cancel changes nothing. */
const baseName = (p) => p.replace(/\/+$/, "").split("/").pop() || p;
async function pickPaths(id) {
  if (MS.picking) return;
  MS.picking = id; MS.errs.delete(`${id}:materials`); own();
  try {
    const r = await fetch("/api/missions/pick-paths", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(T(j.error || `HTTP ${r.status}`, j.tw || j.error || `HTTP ${r.status}`));
    if (j.cancelled || !Array.isArray(j.paths) || !j.paths.length) return;
    const had = new Set((MS.pages.get(id)?.data?.materials || []).map((x) => `${x.kind}\n${x.ref}`));
    const items = j.paths.map((x) => ({ kind: x.folder ? "folder" : "file", ref: x.path, title: baseName(x.path) }));
    const fresh = items.filter((x) => !had.has(`${x.kind}\n${x.ref}`)).length, dup = items.length - fresh;
    if (await act(id, "materials", { addMany: items }, "materials")) {
      toast(fresh && dup ? T(`Added ${fresh}; ${dup} already listed`, `加入 ${fresh} 筆；${dup} 筆已經在資料裡`) : fresh ? T(`Added ${fresh}`, `加入 ${fresh} 筆`) : T("Already listed", "都已經在資料裡"));
    }
  } catch (e) { MS.errs.set(`${id}:materials`, e.message); }
  finally { MS.picking = null; own(); }
}
// ---------- the lead agent and the dock (docs/units/web-terminal.md, "The Mission's lead agent") ----------
// 開工: one click starts the Mission's lead agent (POST /api/terminals/lead): no confirmation, the default crew (Claude Code on
// the model Settings names, Opus by default), a toast says so. A Mission with a live lead focuses it instead. The lead's
// terminal is the dock's first pane: the real xterm, typed into, answered and stopped as on the Terminals page.
P.ext ??= '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>';
const LEAD_KEY = "crew.lead.model";
/** the lead is a terminal: not sandboxed, as the launcher says of every terminal (docs/units/web-terminal.md) */
const unsandboxed = () => T("Not sandboxed: runs with your user's full permissions", "不在沙箱內：以你的使用者完整權限執行");
const leadModel = () => store.get(LEAD_KEY, "opus") || "opus";
const termsOf = (id) => (window.crewTerminals?.list || []).filter((t) => t.mission === id);
const liveLead = (id) => termsOf(id).find((t) => t.role === "lead" && t.running) || null;
/** the newest lead terminal of the Mission, running or not */
const lastLead = (id) => termsOf(id).filter((t) => t.role === "lead").sort((a, b) => String(b.startedAt || "").localeCompare(String(a.startedAt || "")))[0] || null;
/** 開工 would resume the lead's last conversation: a session really exists. The Mission says so; its newest lead listed,
 *  when there is one, carries one that did not fail to resume (a lead from before session ids carries none). With no lead
 *  listed (ended long ago, removed), the Mission's word stands */
const resumable = (m, id) => { const l = lastLead(id); return l ? (m.lead ? !!m.lead.resumable : true) && !!l.conversation && !l.resumeError : !!m.lead?.resumable; };
// A Mission whose lead had a conversation gets it back on 開工 (the server resumes it); 開新對話 (fresh) starts a new one.
async function startLead(id, fresh = false) {
  if (MS.leading) return; MS.leading = id; MS.errs.delete(`${id}:lead`); release(); own();
  const TM = window.crewTerminals;
  try {
    const r = await fetch("/api/terminals/lead", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mission: id, model: leadModel(), cols: 120, rows: 32, ...(fresh ? { fresh: true } : {}) }) });
    const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { code: j.code });
    toast(j.existing ? T("The lead agent is already running: here it is.", "主 agent 已經在跑：在這裡。")
      : j.resumed ? h("span", { "data-lead-toast": "1" }, h("span", { "data-lead-toast-main": "1" }, T(`Back on the lead agent's last conversation: Claude Code · ${j.label}`, `接回主 agent 上次的對話：Claude Code · ${j.label}`)))
      : h("span", { "data-lead-toast": "1" }, h("span", { "data-lead-toast-main": "1" }, T(`Started on the default crew: Claude Code · ${j.label} (change it in Settings)`, `用預設 crew 開工：Claude Code · ${j.label}（可在設定改）`)),
        h("br"), h("span", { class: "ms-unsb", "data-lead-toast-unsandboxed": "1" }, unsandboxed())));
    MS.leading = null; await TM?.load?.(); TM?.dockFocus?.(j.terminal.id);
  } catch (e) {
    MS.errs.set(`${id}:lead`, e.code === "noFolder" ? T("This Mission knows no folder on this Mac yet: add a folder (or a pull request of a repository you have here) to its materials, then start.", "這個任務目標在這台 Mac 上還沒有資料夾：先在「資料」加一個資料夾（或一個本機有 checkout 的 repo 的 PR），再開工。")
      : e.code === "preset" ? T("Claude Code (claude) is not on this Mac's PATH.", "這台 Mac 的 PATH 上找不到 Claude Code（claude）。") : said(e.message));
  } finally { MS.leading = null; own(); }
}
const leadErr = (id) => { const e = MS.errs.get(`${id}:lead`); if (!e) return null;
  return h("div", { class: "err ms-lead-err", role: "alert", "data-mission-lead-err": "1" }, e, MS.pages.get(id)?.data?.pathPicker && !ro() ? h("button", { class: "btn sm", type: "button", "data-pick-paths": "lead", onclick: () => pickPaths(id) }, icon("folder", "ic sm"), T("Choose in Finder…", "從 Finder 選…")) : null); };
/** the repositories the Mission spans: its PRs' (linked and PR materials) and its checkouts', each marked when this Mac has no
 *  checkout of it; and its folder materials. No project registration is asked for: a folder joins the materials */
function missionRepos(d, id) {
  const fs = (window.crewTerminals?.missions || []).find((x) => x.id === id)?.folders || [], out = [];
  const add = (name, f) => { const k = name.toLowerCase(); const had = out.find((x) => x.name.toLowerCase() === k); if (had) { had.path ||= f?.path || null; return; } out.push({ name, path: f?.path || null, repo: true }); };
  for (const p of [...d.mission.prs, ...d.materials.filter((x) => x.kind === "pr").map((x) => x.ref)]) { const r = /^([\w.-]+\/[\w.-]+)#\d+$/.exec(p)?.[1]; if (r) add(r, fs.find((f) => f.repo && f.repo.toLowerCase() === r.toLowerCase())); }
  // a checkout (a project, or a folder material whose origin is on GitHub) is its repository; a plain folder stays a folder
  for (const f of fs) if (f.repo) add(f.repo, f); else if (f.kind === "folder") out.push({ name: f.label, path: f.path, repo: false });
  return out;
}
function reposRow(d, id) {
  const rs = missionRepos(d, id);
  const add = ro() || d.mission.status === "done" || !d.pathPicker ? null : h("button", { type: "button", class: "chip ms-repo-add", "data-repo-add": "1", disabled: !!MS.picking || null, title: T("Add a folder or a checkout from Finder: it joins the materials, no registration", "從 Finder 加資料夾或 checkout：加進資料，不用註冊"), onclick: () => pickPaths(id) }, icon("plus", "ic xs"), T("folder", "資料夾"));
  if (!rs.length && !add) return null;
  return h("div", { class: "ms-repos", "data-mission-repos": String(rs.length) }, h("span", { class: "ms-conds-h" }, T("Repos", "Repos")),
    rs.map((r) => h("span", { class: `chip ms-repo${r.path ? "" : " off"}`, "data-repo": r.name, title: r.path ? r.path : T("No checkout of it on this Mac yet", "這台 Mac 上還沒有它的 checkout") }, icon(r.repo ? "github" : "folder", "ic xs"), h("code", {}, r.name))), add);
}
const dockOpts = (d, id) => ({ canStart: !ro() && d.mission.status !== "done", start: () => startLead(id), chips: () => prChips(d, id), pop: () => popover(d, id),
  leadWaits: d.mission.status === "active" && waitItems(d, id).some((x) => x.attrs["data-pending-lead"]) });
function terminalsSec(d, id) {
  const TM = window.crewTerminals; if (!TM?.dockEl) return null;
  TM.dockRedraw = () => { if (curId() === id) own(); };
  TM.dockSoft = () => { if (curId() === id) redraw(); }; // the list read again behind the page (a Task moved on): no focus is taken
  TM.needPrs = () => { const u = MS.ui.get(id); return curId() === id && !!u?.pop && (MS.pages.get(id)?.data?.prs || []).some((p) => !p.source?.branch); };
  return TM.dockEl(id, dockOpts(d, id));
}
function materialsSec(d, id) {
  loadRoomChoices();
  const add = ro() ? null : h("form", { class: "ms-inline ms-mat-add", onsubmit: (e) => {
    e.preventDefault(); const ref = e.target.querySelector("[data-material-ref]").value.trim(), title = e.target.querySelector("[data-material-title]").value.trim(); if (!ref) return;
    const kind = isUrl(ref) ? "link" : ref.startsWith("/") || ref.startsWith("~/") ? (ref.length > 1 && ref.endsWith("/") ? "folder" : "file") : /^[\w.-]+\/[\w.-]+#\d+$/.test(ref) ? "pr" : /^[\w.:-]+$/.test(ref) ? "artifact" : "note";
    addFrom(id, "materials", { kind, ref, ...(title ? { title } : {}) }, "[data-material-ref]");
  } }, h("input", { class: "input", type: "text", autocomplete: "off", "data-material-ref": "1", ...typed(id, "materials", "ref"), placeholder: T("Link, path or finding", "連結、路徑或發現"), "aria-label": T("Link, path or finding", "連結、路徑或發現") }),
    h("input", { class: "input", type: "text", autocomplete: "off", maxlength: 200, "data-material-title": "1", ...typed(id, "materials", "title"), placeholder: T("Title (optional)", "標題（選填）"), "aria-label": T("Title", "標題") }),
    h("button", { class: "btn", type: "submit" }, T("Add", "加入")),
    d.pathPicker ? h("button", { class: "btn", type: "button", "data-pick-paths": "1", disabled: !!MS.picking, title: T("Files and folders, several at once", "檔案和資料夾都能選，可以多選"),
      onclick: () => pickPaths(id) }, icon("folder", "ic sm"), MS.picking === id ? T("Choosing…", "選擇中…") : T("Choose in Finder…", "從 Finder 選…")) : null);
  return h("section", { class: "ms-sec", "data-sec": "materials", "aria-labelledby": "msMat" },
    h("div", { class: "sec-head" }, h("h2", { id: "msMat" }, T("Materials", "資料")), d.materials.length ? h("span", { class: "badge" }, String(d.materials.length)) : null), roomDefaultBox(d.mission, id),
    h("div", { class: "card ms-list" }, d.materials.length ? d.materials.map((x) => materialRow(x, d.mission, id)) : h("div", { class: "ms-empty-row" }, T("Links, files and PRs that help this Mission.", "對這個任務目標有用的連結、檔案和 PR。")),
      h("div", { class: "ms-foot" }, add, errBox(id, "materials"))));
}
function asksSec(m, id) {
  const row = (a) => h("div", { class: "ms-ask", "data-ask": a.id },
    h("div", { class: "ms-ask-t" }, h("b", {}, a.who), h("span", {}, a.what)),
    h("div", { class: "ms-ask-st" },
      h("select", { class: "input", "data-ask-status": "1", "aria-label": T("Status", "狀態"), disabled: ro(), onchange: (e) => act(id, "asks", { id: a.id, status: e.target.value }, "asks") },
        Object.keys(ASK_WORD).map((s) => h("option", { value: s, selected: a.status === s }, W(ASK_WORD[s])))),
      ro() ? null : h("button", { type: "button", class: "btn ghost icon ms-x", "data-ask-remove": a.id, title: T("Remove", "移除"), "aria-label": `${T("Remove the ask", "移除詢問")}: ${a.who}`,
        onclick: () => act(id, "asks", { remove: a.id }, "asks", "[data-ask-who]") }, icon("x", "ic sm"))),
    h("div", { class: "ms-ask-a" }, h("input", { class: "input", type: "text", value: a.answer || "", maxlength: 2000, "data-ask-answer": "1", placeholder: T("Answer or a link to it", "回覆或它的連結"), "aria-label": T("Answer", "回覆"), readonly: ro(),
      onchange: ro() ? null : (e) => act(id, "asks", { id: a.id, answer: e.target.value.trim() || null }, "asks") }),
      a.answer && isUrl(a.answer) ? h("a", { class: "btn ghost icon", href: a.answer, target: "_blank", rel: "noopener noreferrer", title: T("Open the answer", "開啟回覆"), "aria-label": T("Open the answer", "開啟回覆") }, icon("link", "ic sm")) : null));
  const add = ro() ? null : h("form", { class: "ms-inline ms-ask-add", onsubmit: (e) => {
    e.preventDefault(); const who = e.target.querySelector("[data-ask-who]").value.trim(), what = e.target.querySelector("[data-ask-what]").value.trim();
    if (!who || !what) { MS.errs.set(`${id}:asks`, T("Say who you ask and what.", "寫下問誰、問什麼。")); release(); own(); refocus("[data-ask-who]"); return; }
    addFrom(id, "asks", { who, what }, "[data-ask-who]");
  } }, h("input", { class: "input ms-who", type: "text", autocomplete: "off", maxlength: 80, "data-ask-who": "1", ...typed(id, "asks", "who"), placeholder: T("Who", "問誰"), "aria-label": T("Who", "問誰") }),
    h("input", { class: "input", type: "text", autocomplete: "off", maxlength: 400, "data-ask-what": "1", ...typed(id, "asks", "what"), placeholder: T("What you need from them", "需要對方什麼"), "aria-label": T("What", "問什麼") }),
    h("button", { class: "btn", type: "submit" }, T("Add", "加入")));
  return h("section", { class: "ms-sec", "data-sec": "asks", "aria-labelledby": "msAsk" },
    h("div", { class: "sec-head" }, h("h2", { id: "msAsk" }, T("Asks", "詢問")), m.asks.length ? h("span", { class: "badge" }, String(m.asks.length)) : null),
    h("div", { class: "card ms-list" }, m.asks.length ? m.asks.map(row) : h("div", { class: "ms-empty-row" }, T("Questions you sent to people, and what they said.", "你問別人的問題，以及他們的回覆。")),
      h("div", { class: "ms-foot" }, add, errBox(id, "asks"))));
}
function viewMission(id) {
  document.body.classList.add("ms-roomy");
  const st = MS.pages.get(id);
  if (!st) { MS.pages.set(id, {}); loadPage(id).then(redraw); }
  if (!st?.data) {
    const back = h("a", { class: "ms-back", href: "#/missions" }, h("span", { "aria-hidden": "true" }, "←"), T("Missions", "任務目標"));
    if (st?.err) return h("div", { class: "page ms-page", "data-mission-page": id, "data-mission-missing": st.err.status === 404 ? "1" : null }, back,
      h("div", { class: "card x-pad" }, h("div", { class: "err", role: "alert" }, st.err.status === 404 ? T("No such Mission.", "沒有這個任務目標。") : T("This Mission cannot be read right now.", "現在無法讀取這個任務目標。"))));
    return h("div", { class: "page ms-page rm-page", "data-mission-page": id, "data-loading": "1" }, h("div", { class: "rm-screen" }, h("div", { class: "skel", style: "height:52px;border-radius:10px" }), h("div", { class: "skel", style: "flex:1;border-radius:12px" })));
  }
  const d = st.data;
  queueMicrotask(() => { fitChips(); placeSheet(); });
  return h("div", { class: "page ms-page rm-page", "data-mission-page": id },
    h("div", { class: "rm-screen" }, rmHead(d, id), rmNotes(d, id), rmLine(d, id), terminalsSec(d, id), rmMore(d, id)));
}
/** A redraw of a drawn Mission page, part by part: the header, the notes, the waiting line and the sheet are
 *  drawn anew (the focused control found again by its key); the dock only changes its headers, chips and popover while it
 *  holds the same panes (public/terminals.js TM.dockPatch), so no terminal is moved, rebuilt or refitted. A live one leaves
 *  a part with a field being typed in as it is, until that field is left. false: no such page drawn (the caller renders). */
function paint(live) {
  const id = curId(), d = id && MS.pages.get(id)?.data, page = d && document.querySelector(`#view > [data-mission-page="${CSS.escape(id)}"].rm-page:not([data-loading])`);
  if (!page) return false;
  const TM = window.crewTerminals, swap = TM?.swap || ((a, b) => a.replaceWith(b)), was = focusKey();
  const parts = { head: () => rmHead(d, id), notes: () => rmNotes(d, id), line: () => rmLine(d, id), more: () => rmMore(d, id) };
  for (const [k, make] of Object.entries(parts)) {
    const old = page.querySelector(`[data-rm="${k}"]`); if (!old) return false;
    const a = document.activeElement;
    // held for the field being typed in: drawn once it is left, wherever the focus went (that control gets it back)
    if (live && a && old.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { if (!old.dataset.held) { old.dataset.held = "1"; old.addEventListener("focusout", () => setTimeout(() => { if (curId() !== id) return; if (pressing) MS.held = "own"; else own(); }, 0), { once: true }); } continue; }
    swap(old, make());
  }
  const dock = page.querySelector("[data-mission-dock]");
  if (dock && TM?.dockEl && !TM.dockPatch(dock, id, dockOpts(d, id))) {
    // the dock changes kind (Single, Grid, empty): drawn anew, but a live update waits while one of its terminals has the keys
    const typing = document.activeElement?.closest?.(".xterm") && dock.contains(document.activeElement);
    // meanwhile its chrome (tabs, PR chips, pane headers, popover) is drawn as usual; only its panes wait. Each focus that
    // leaves a terminal tries again (into another terminal of the dock, it waits on that one)
    if (live && typing) { TM.dockChrome(dock, id, dockOpts(d, id));
      if (!dock.dataset.held) { dock.dataset.held = "1"; dock.addEventListener("focusout", () => { delete dock.dataset.held; setTimeout(() => { if (curId() === id) redraw(); }, 0); }, { once: true }); } }
    else swap(dock, terminalsSec(d, id));
  }
  fitChips(); placeSheet();
  // a control that lost the focus to the redraw gets it back; the PR chips folded or unfolded meanwhile: the other form of them
  const a = document.activeElement;
  if (was && (!a || a === document.body || !a.isConnected)) (document.querySelector(was) || (/data-pr-(sum|chip)/.test(was) ? document.querySelector("[data-pr-sum], [data-pr-chip]") : null))?.focus({ preventScroll: true });
  return true;
}
/** the focused control's key (its first data- attribute), outside a terminal */
function focusKey() { const a = document.activeElement; if (!a || a === document.body || a.closest?.(".xterm")) return null; const at = [...a.attributes].find((x) => x.name.startsWith("data-"));
  return at ? `${a.tagName.toLowerCase()}[${at.name}="${CSS.escape(at.value)}"]` : null; }
// a press in progress: a redraw now would replace the pressed button before its click, so a live one waits for its end
let pressing = false;
addEventListener("pointerdown", () => { pressing = true; }, true);
for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => { if (!pressing) return; pressing = false; if (MS.held) { const mine = MS.held === "own"; MS.held = false; setTimeout(() => (mine ? own() : redraw()), 0); } }, true);
// leaving a Mission page: the page's own layout goes with it
addEventListener("hashchange", () => { if (!/^#\/mission\//.test(location.hash)) document.body.classList.remove("ms-roomy"); });
let fitT = null;
addEventListener("resize", () => { if (!curId()) return; clearTimeout(fitT); fitT = setTimeout(() => paint(true), 120); });

// ---------- Unfiled ----------
function viewUnfiled() {
  if (MS.unfiled === null && !MS.unfiledErr) refresh(true);
  const head = h("div", { class: "phead" }, h("div", {}, h("a", { class: "ms-back", href: "#/missions" }, h("span", { "aria-hidden": "true" }, "←"), T("Missions", "任務目標")),
    h("h1", {}, T("Unfiled", "未歸檔")), h("p", {}, T("Work no Mission claims yet. Add each piece to the Mission it serves.", "還沒有歸到任何任務目標的工作。把它們加到所服務的任務目標。"))));
  if (MS.unfiled === null) return h("div", { class: "page ms-page", "data-unfiled": "1", "data-loading": MS.unfiledErr ? null : "1" }, head,
    MS.unfiledErr ? h("div", { class: "card x-pad" }, h("div", { class: "err", role: "alert" }, T("Unfiled work cannot be read right now.", "現在無法讀取未歸檔的工作。"))) : h("div", { class: "skel", style: "height:120px" }));
  const targets = (MS.list?.missions || []).filter((m) => m.status !== "done");
  const picker = (kind, ref) => ro() ? null : h("select", { class: "input ms-pick", "data-file-to": `${kind}:${ref}`, "aria-label": `${T("Add to a Mission", "加到任務目標")}: ${ref}`, disabled: !targets.length,
    onchange: async (e) => { const to = e.target.value; if (!to) return; release();
      try { await postJ(`/api/missions/${enc(to)}/link`, { kind, ref, on: true }); MS.errs.delete("unfiled"); toast(T("Added to the Mission", "已加到任務目標")); }
      catch (err) { MS.errs.set("unfiled", err.message); }
      await after(null); } },
    h("option", { value: "" }, targets.length ? T("Add to Mission…", "加到任務目標…") : T("No Mission yet", "還沒有任務目標")),
    targets.map((m) => h("option", { value: m.id }, `${m.emoji ? m.emoji + " " : ""}${m.title}`)));
  const u = MS.unfiled, anim = enter("unfiled");
  const runOf = (id) => u.tasks.find((t) => t.id === id);
  const group = (title, n, rows, emptyEn, emptyTw) => h("section", { class: "ms-sec" }, h("div", { class: "sec-head" }, h("h2", {}, title), n ? h("span", { class: "badge" }, String(n)) : null),
    h("div", { class: "card ms-list" }, rows.length ? rows : h("div", { class: "ms-empty-row" }, T(emptyEn, emptyTw))));
  const taskRows = u.tasks.map((t) => { const w = RUN_WORD[t.status] || [t.status || "", t.status || "", ""];
    return h("div", withIn({ class: "ms-row", "data-unfiled-task": t.id }, anim), icon("play", "ic sm"),
      h("a", { class: "ms-row-main", href: `#/run/${enc(t.id)}` }, h("span", { class: "ms-row-t" }, t.title), h("code", { class: "ms-id" }, t.id)),
      h("span", { class: `badge ${w[2]}`.trim() }, T(w[0], w[1])), picker("task", t.id)); });
  // each PR as a Mission page shows it (stage, what it waits on, environments), the ones not live first (the server's order)
  const prRows = u.prs.map((p) => { const a = anim(); return prRowView(p, picker("pr", p.id), null, { "data-unfiled-pr": p.id, ...(a ? { class: `ms-row ms-pr${p.you ? " you" : ""} ${a.class}`, style: a.style } : {}) }); });
  // a card belongs to its Task: filing the card files the Task
  const cardRows = u.cards.map((c) => h("div", withIn({ class: "ms-row", "data-unfiled-card": c.id }, anim), icon("human", "ic sm"),
    h("a", { class: "ms-row-main", href: `#/run/${enc(c.run)}?card=${enc(c.id)}` }, h("span", { class: "ms-row-t" }, LX(c.title) || c.id), h("code", { class: "ms-id" }, runOf(c.run) ? c.run : `${c.run}`)), picker("task", c.run)));
  const e = MS.errs.get("unfiled");
  return h("div", { class: "page ms-page", "data-unfiled": "1" }, head, e ? h("div", { class: "err", role: "alert" }, e) : null,
    ro() ? roNote() : !targets.length ? h("div", { class: "ms-unfiled" }, icon("flag", "ic sm"), h("a", { href: "#/missions", onclick: () => { MS.focusNew = true; } }, T("Start a Mission first, then file work into it.", "先開始一個任務目標，再把工作歸進去。"))) : null,
    group(T("Cards waiting on you", "等你處理的卡片"), u.cards.length, cardRows, "No card waits outside a Mission.", "沒有在任務目標之外等你的卡片。"),
    group(T("Tasks", "任務"), u.tasks.length, taskRows, "Every Task belongs to a Mission.", "每個任務都已歸到任務目標。"),
    group(T("Pull requests", "Pull requests"), u.prs.length, prRows, "No unfiled PR (PR watch lists them when it is on).", "沒有未歸檔的 PR（PR 追蹤開啟時會列出）。"));
}

const welcomeSig = () => { try { return JSON.stringify(window.crewFirstmateWelcomeSignature?.() ?? null); } catch { return null; } };
// while the overview shows, a change in what the welcome would show (account, workspace loaded, Firstmate attached) redraws
// the welcome alone, in place: a page redraw would wait while the new-Mission field has the focus (app.js soft)
setInterval(() => {
  if (S.route?.name !== "missions" || document.hidden || welcomeSig() === MS.welcomeSig) return;
  const page = document.querySelector("[data-missions]"); if (!page) return;
  MS.welcomeSig = welcomeSig();
  const next = window.crewFirstmateWelcome?.() || null, cur = page.querySelector(":scope > [data-firstmate-welcome]");
  if (cur && next) cur.replaceWith(next); else if (cur) cur.remove(); else if (next) page.prepend(next);
}, 600);

routes.missions = viewOverview;
routes.mission = (arg) => (arg ? viewMission(arg) : viewOverview());
routes.unfiled = viewUnfiled;

// ---------- freshness ----------
// mission-pr-linked: Studio linked a PR to a Mission by itself (src/mission-autolink.ts): the page reads the Mission again
for (const t of ["wrun", "scard", "prs", "mission-pr-linked"]) window.liveListen?.(t, () => refresh());
// a terminal started, filed, ended or removed: the Mission page's Terminals section (public/terminals.js takes the list first)
window.liveListen?.("terminals", () => setTimeout(() => { if (curId()) redraw(); else drawSide(); }, 0));
// a PR the Mission now follows by itself (the lead's gh pr create, a branch of its folders, a workflow Task of it): its page
// says so in a raised toast (above the terminal's input line) and its chip pulses; the keys stay where they are
window.liveListen?.("mission-pr-linked", (ev) => {
  let x = null; try { x = JSON.parse(ev.data); } catch {} // the refetch is the stream list's above
  if (!x || typeof x.pr !== "string" || x.mission !== curId()) return;
  const n = `#${x.pr.split("#")[1] ?? ""}`, s = x.source && typeof x.source === "object" ? x.source : {}, key = x.pr.toLowerCase();
  const why = s.via === "lead-hook" ? [T(" (the lead agent just opened it)", "（主 agent 剛開的 PR）")]
    : s.via === "branch" && s.branch ? [T(" (found on branch ", "（在分支 "), h("code", {}, s.branch), T(")", " 上找到）")]
    : s.via === "run" ? [T(" (a workflow Task of this Mission opened it)", "（這個任務目標的 workflow 任務開的 PR）")] : [];
  toast(h("span", { "data-pr-linked-toast": x.pr }, T(`${n} is now followed`, `${n} 已加入追蹤`), ...why));
  [...document.querySelectorAll("body > .toast")].at(-1)?.classList.add("x-toast");
  MS.fresh.add(key); setTimeout(() => { MS.fresh.delete(key); }, 3400);
});
// a question answered or a page made in a room changes its material's row
for (const t of ["review-room", "review-explain"]) window.liveListen?.(t, () => { if (curId()) refresh(); });
addEventListener("crew:live", () => refresh());
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
// a page opened again shows what it had at once and refetches behind it (route() has set S.route by then)
addEventListener("hashchange", () => { MS.seen.clear(); setTimeout(() => { drawSide(); if (mine()) refresh(); }, 0); });
{ const prev = window.onLang; window.onLang = () => { prev?.(); drawSide(); }; }
// who is viewing: a paired phone gets the page without its write controls
fetch("/api/remote/me").then((r) => (r.ok ? r.json() : null)).then((m) => { if (!m) return; MS.me = m; if (ro()) { own(); window.crewRoomMission?.paint(); } }).catch(() => {});
drawSide(); refresh(true);
window.crewMissions = { reload: () => refresh(true), state: MS, phone: ro, said, paint };
})();
