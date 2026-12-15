// Missions (phase 1): a goal the captain is driving, with the Tasks, PRs, materials and asks that serve it. Studio opens here.
//   #/missions         the overview: one row per Mission, done ones folded; the Unfiled notice; the new-Mission form
//   #/mission/<id>     one Mission: title, status and done chips; Waiting on you first; Running (Tasks, PRs with their
//                      stage, what each waits on, its environments, a service a release may have missed); Materials; Asks
//   #/unfiled          the work no active or paused Mission claims, each with an "Add to Mission" picker
// A PR's words and chips are the Pull requests page's own (public/prs.js window.crewPrView), from the same PR watch row.
// Also the sidebar's Missions section (under the Missions item) and the Unfiled count. Data: GET /api/missions, /api/missions/<id>, /api/missions/unfiled
// (src/mission-routes.ts); writes POST there over the page's session. Every user value is a text child of h(), never markup.
// Freshness: the page's one stream (wrun, scard, prs), a room's events on a Mission page, the stream's (re)connect and the tab becoming visible refetch what is
// open, at most once a second. Loaded after projects.js, before backbone.js.
(() => {
const MS = { list: null, listErr: null, pages: new Map(), unfiled: null, unfiledErr: null, at: 0, timer: null, busy: false, again: false,
  draft: "", focusNew: false, newErr: null, open: new Map(), seen: new Set(), errs: new Map(), me: null, finishing: new Set(),
  mats: new Map(), want: null, roomDefault: new Map(), forms: new Map(), skills: null, explain: null };
const STAGES = ["review", "fix", "merge", "rolling", "live"];
const STAGE_WORD = { review: ["In review", "審查中"], fix: ["Needs a fix", "待修正"], merge: ["Ready to merge", "可合併"], rolling: ["Rolling out", "部署中"],
  live: ["Live", "已上線"], closed: ["Closed", "已關閉"], unknown: ["Stage unknown", "階段未知"] };
const RUN_WORD = { running: ["Running", "進行中", "run"], waiting: ["Waits on you", "等你處理", "human"], succeeded: ["Done", "完成", "ok"], failed: ["Failed", "失敗", "bad"],
  cancelled: ["Stopped", "已停止", ""], paused: ["Paused", "已暫停", "warn"], queued: ["Queued", "排隊中", ""] };
const ASK_WORD = { open: ["To ask", "待詢問"], asked: ["Asked", "已詢問"], answered: ["Answered", "已回覆"], confirmed: ["Confirmed", "已確認"] };
const STATUS_WORD = { active: ["Active", "進行中"], paused: ["Paused", "暫停"], done: ["Done", "完成"] };
const MAT_ICON = { link: "link", pr: "pr", file: "doc", artifact: "library", room: "monitor" };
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
const redraw = () => { drawSide(); if (mine()) keeping(soft); };
/** the page's own write or refusal draws at once: the focus has left the field (release), so nothing is held for it */
const own = () => { drawSide(); if (mine()) keeping(render); };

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
  const n = (MS.list?.missions || []).filter((m) => m.status !== "done").reduce((a, m) => a + (m.pending || 0), 0);
  const item = document.querySelector('.nav-item[data-view="missions"]');
  if (item) { let c = item.querySelector(".count"); if (!c) { c = h("span", { class: "count attn", "data-missions-count": "1" }); item.append(c); } c.hidden = !n; c.textContent = n ? String(n) : ""; }
  // Unfiled counts what the overview's one line counts: PRs not live yet, Tasks and cards in no Mission
  const u = MS.list?.unfiled, un = u ? (u.prsOpen || 0) + (u.tasks || 0) + (u.cards || 0) : 0, uc = document.getElementById("navUnfiled");
  if (uc) { uc.hidden = !un; uc.textContent = un ? String(un) : ""; }
}
function sideRow(m) {
  const cur = curId() === m.id;
  const line = m.status === "paused" ? T("Paused", "暫停") : m.done.total ? T(`${m.done.checked}/${m.done.total} done`, `完成 ${m.done.checked}/${m.done.total}`) : m.running ? T(`${m.running} running`, `${m.running} 進行中`) : T("Active", "進行中");
  return h("a", { class: `pj-item${m.status === "paused" ? " off" : ""}`, href: `#/mission/${enc(m.id)}`, "data-mission-nav": m.id, "data-tip": m.title, "aria-current": cur ? "page" : null },
    markOf(m), h("span", { class: "pn" }, m.title),
    m.pending ? h("span", { class: "count attn", title: T(`${m.pending} waiting on you`, `${m.pending} 件等你處理`) }, String(m.pending)) : h("span", { class: "count" }),
    h("span", { class: "ps" }, h("i", { class: `sdot ${m.pending ? "human" : m.running ? "run" : ""}`.trim() }), h("span", {}, line)));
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
function newForm(first) {
  if (ro()) return first ? h("div", { class: "card ms-first" }, h("span", { class: "ms-first-ic" }, icon("flag")), h("h2", {}, T("No Mission yet", "還沒有任務目標")), roNote()) : null;
  const input = h("input", { class: "input", id: "ms-new-title", type: "text", name: "title", maxlength: 120, autocomplete: "off", value: MS.draft,
    placeholder: first ? T("e.g. Payments migration", "例如：付款系統遷移") : T("Name a new Mission", "替新任務目標命名"), "aria-label": T("Mission title", "任務目標名稱"),
    oninput: (e) => { MS.draft = e.target.value; } });
  if (MS.focusNew) { MS.focusNew = false; refocus("[data-mission-new] input"); }
  const form = h("form", { class: "ms-newform", "data-mission-new": "1", onsubmit: async (e) => {
    e.preventDefault(); const title = MS.draft.trim(); if (!title) return;
    try { await postJ("/api/missions", { title }); MS.draft = ""; MS.newErr = null; release(); await after(null); }
    catch (err) { MS.newErr = err.message; release(); own(); refocus("[data-mission-new] input"); }
  } }, input, h("button", { class: "btn primary", type: "submit" }, icon("plus", "ic sm"), T("Start", "開始")));
  const err = MS.newErr ? h("div", { class: "err", role: "alert" }, MS.newErr) : null;
  if (first) return h("div", { class: "card ms-first" }, h("span", { class: "ms-first-ic" }, icon("flag")),
    h("h2", {}, T("Start your first Mission", "開始你的第一個任務目標")),
    h("p", { class: "faint" }, T("A Mission is a goal you are driving. Studio keeps its Tasks, PRs and notes together, and shows what waits on you first.", "任務目標是你正在推動的一件事。Studio 把它的任務、PR 和資料放在一起，先告訴你哪些在等你。")),
    form, err);
  return h("div", { class: "ms-card ms-new" }, h("b", {}, T("New Mission", "新任務目標")), form, err);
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
function hero(m, id) {
  const save = (field) => (e) => { const v = e.target.value.trim(); if (field === "title" && !v) { e.target.value = m.title; return; } if (v !== (m[field] || "")) act(id, "", { [field]: v }, "head"); };
  const r = ro();
  const title = h("input", { class: "ms-title-in", type: "text", value: m.title, maxlength: 120, "data-mission-title": "1", "aria-label": T("Mission title", "任務目標名稱"), readonly: r, onchange: r ? null : save("title"),
    onkeydown: (e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.target.value = m.title; e.target.blur(); } } });
  const goal = h("input", { class: "ms-goal-in", type: "text", value: m.goal || "", maxlength: 400, "data-mission-goal": "1", placeholder: T("What does done look like?", "做到什麼程度算完成？"), "aria-label": T("Goal", "目標"), readonly: r, onchange: r ? null : save("goal"),
    onkeydown: (e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.target.value = m.goal || ""; e.target.blur(); } } });
  // finishing while a PR is not in production asks once more, on the page: the captain decides, nothing is blocked
  const status = h("select", { class: "input ms-status", "data-mission-status": "1", "aria-label": T("Status", "狀態"), disabled: r, onchange: (e) => {
    if (e.target.value === "done" && openPrs(id).length) { e.target.value = m.status; MS.finishing.add(id); release(); own(); refocus("[data-finish-anyway]"); return; }
    MS.finishing.delete(id); act(id, "", { status: e.target.value }, "head"); } },
    ["active", "paused", "done"].map((s) => h("option", { value: s, selected: m.status === s }, W(STATUS_WORD[s]))));
  // a click says what the captain sees (set to the other state), so two stale tabs sending the same click agree
  const chips = m.done.map((d) => h("span", { class: "ms-cond-w", "data-done-item": d.id },
    h("button", { type: "button", class: `chip ms-cond${d.checked ? " on" : ""}`, "data-done-chip": d.id, "aria-pressed": String(d.checked), disabled: r,
      title: r ? null : d.checked ? T("Done. Click to undo.", "已完成，點一下取消。") : T("Click when this is true.", "成立時點一下。"), onclick: () => act(id, "done", { set: d.id, checked: !d.checked }, "done") },
      h("span", { class: "ms-box", "aria-hidden": "true" }, d.checked ? icon("check", "ic") : null), h("span", {}, d.text)),
    r ? null : h("button", { type: "button", class: "ms-cond-x", "data-done-remove": d.id, title: T("Remove", "移除"), "aria-label": `${T("Remove the done item", "移除完成條件")}: ${d.text}`,
      onclick: () => act(id, "done", { remove: d.id }, "done", "[data-done-add]") }, icon("x", "ic"))));
  const add = r ? null : h("form", { class: "ms-cond-add", onsubmit: (e) => { e.preventDefault(); const el = e.target.querySelector("input"), v = el.value.trim(); if (!v) return; act(id, "done", { add: v }, "done", "[data-done-add]"); } },
    h("input", { type: "text", maxlength: 200, autocomplete: "off", "data-done-add": "1", placeholder: T("+ Done when…", "+ 完成條件…"), "aria-label": T("Add a done item", "加一個完成條件") }));
  const d = m.done.length ? `${m.done.filter((x) => x.checked).length}/${m.done.length}` : null;
  return h("header", { class: `ms-hero ${hue(m.id)}` },
    h("div", { class: "ms-hero-row" }, markOf(m, "xl"), h("div", { class: "ms-hero-t" }, title, goal), status), r ? roNote() : null,
    h("div", { class: "ms-conds", "aria-label": T("Done when", "完成條件") }, h("span", { class: "ms-conds-h" }, T("Done when", "完成條件"), d ? h("b", {}, ` ${d}`) : null), chips, add),
    finishWarn(m, id), errBox(id, "head"), errBox(id, "done"));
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
function pendingSec(d, id) {
  const items = [...d.pending.cards.map((c) => ({ key: `c:${c.id}`, card: c })), ...d.pending.answers.map((a) => ({ key: `a:${a.id}`, ask: a }))];
  const openKey = items.some((x) => x.key === MS.open.get(id)) ? MS.open.get(id) : items[0]?.key;
  const toggle = (k) => () => { MS.open.set(id, k); own(); };
  const row = (x) => {
    const open = x.key === openKey;
    if (x.card) {
      const c = x.card, href = `#/run/${enc(c.run)}?card=${enc(c.id)}`;
      return h("div", { class: `ms-pend${open ? " open" : ""}`, "data-pending-card": c.id },
        h("div", { class: "ms-pend-h" }, h("button", { type: "button", class: "ms-plain", "aria-expanded": String(open), onclick: toggle(x.key) }, h("span", { class: "kind k-card" }, T("Card", "卡片")), h("span", { class: "ms-pend-t" }, LX(c.title) || c.id)),
          h("a", { class: `btn sm${open ? " primary" : ""}`, href }, T("Answer", "處理"))),
        open ? h("div", { class: "ms-pend-b" }, h("span", { class: "faint" }, T(`Task ${c.run} stopped here and waits for your answer.`, `任務 ${c.run} 停在這裡，等你回答。`))) : null);
    }
    const a = x.ask;
    const confirm = ro() ? null : h("button", { type: "button", class: `btn sm${open ? " primary" : ""}`, "data-ask-confirm": a.id, onclick: () => act(id, "asks", { id: a.id, status: "confirmed" }, "asks") }, T("Confirm", "確認"));
    return h("div", { class: `ms-pend${open ? " open" : ""}`, "data-pending-ask": a.id },
      h("div", { class: "ms-pend-h" }, h("button", { type: "button", class: "ms-plain", "aria-expanded": String(open), onclick: toggle(x.key) }, h("span", { class: "kind k-ans" }, T("Answer", "回覆")), h("span", { class: "ms-pend-t" }, a.who, T(" answered: ", " 回覆了："), a.what)), confirm),
      open ? h("div", { class: "ms-pend-b" }, a.answer ? (isUrl(a.answer) ? h("a", { href: a.answer, target: "_blank", rel: "noopener noreferrer" }, icon("link", "ic sm"), a.answer) : h("span", {}, a.answer)) : h("span", { class: "faint" }, T("Read the answer, then confirm it.", "看過回覆後確認。"))) : null);
  };
  return h("section", { class: "ms-sec", "data-sec": "pending", "aria-labelledby": "msPend" },
    h("div", { class: "sec-head" }, h("h2", { id: "msPend" }, T("Waiting on you", "等你處理")), items.length ? h("span", { class: "badge human" }, String(items.length)) : null),
    items.length ? h("div", { class: "ms-pends" }, items.map(row)) : h("div", { class: "ms-calm" }, icon("check", "ic sm"), T("Nothing waits on you. The crew is on it.", "沒有等你處理的事，船員在處理。")));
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
function runningSec(d, id) {
  const unlink = (kind, ref) => ro() ? null : h("button", { type: "button", class: "btn ghost icon ms-x", title: T("Take off this Mission", "從這個任務目標移除"), "aria-label": `${T("Take off this Mission", "從這個任務目標移除")}: ${ref}`, onclick: () => act(id, "link", { kind, ref, on: false }, "running") }, icon("x", "ic sm"));
  const taskRow = (t) => { const w = RUN_WORD[t.status] || [t.found ? (t.status || "") : "Not found", t.found ? (t.status || "") : "找不到", ""];
    return h("div", { class: "ms-row", "data-task-row": t.id }, icon("play", "ic sm"),
      h("a", { class: "ms-row-main", href: `#/run/${enc(t.id)}` }, h("span", { class: "ms-row-t" }, t.title), h("code", { class: "ms-id" }, t.id)),
      h("span", { class: `badge ${w[2]}`.trim() }, w[2] === "run" ? h("span", { class: "d pulse" }) : null, T(w[0], w[1])), unlink("task", t.id)); };
  const prRow = (p) => prRowView(p, unlink("pr", p.id), id);
  const link = ro() ? null : h("form", { class: "ms-inline", onsubmit: (e) => {
    e.preventDefault(); const v = e.target.querySelector("input").value.trim(); if (!v) return;
    const gh = /github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/i.exec(v);
    const ref = /^R-\d+$/i.test(v) ? { kind: "task", ref: v.toUpperCase() } : gh ? { kind: "pr", ref: `${gh[1]}/${gh[2]}#${gh[3]}` } : /^[\w.-]+\/[\w.-]+#\d+$/.test(v) ? { kind: "pr", ref: v } : null;
    if (!ref) { MS.errs.set(`${id}:running`, T("Paste a Task id (R-12), a pull request (owner/repo#12) or its GitHub link.", "貼上任務編號（R-12）、PR（owner/repo#12）或它的 GitHub 連結。")); release(); own(); refocus("[data-link-ref]"); return; }
    act(id, "link", { ...ref, on: true }, "running", "[data-link-ref]");
  } }, h("input", { class: "input", type: "text", autocomplete: "off", "data-link-ref": "1", placeholder: T("Add a Task (R-12) or a PR (owner/repo#12)", "加任務（R-12）或 PR（owner/repo#12）"), "aria-label": T("Task or pull request", "任務或 PR") }),
    h("button", { class: "btn", type: "submit" }, T("Add", "加入")));
  const empty = !d.tasks.length && !d.prs.length;
  return h("section", { class: "ms-sec", "data-sec": "running", "aria-labelledby": "msRun" },
    h("div", { class: "sec-head" }, h("h2", { id: "msRun" }, T("Running", "進行中")), h("span", { class: "x-grow" }), h("a", { class: "btn ghost sm", href: "#/unfiled" }, T("From Unfiled", "從未歸檔加入"))),
    h("div", { class: "card ms-list" }, empty ? h("div", { class: "ms-empty-row" }, T("No Tasks or PRs yet. Add one below, or file it from Unfiled.", "還沒有任務或 PR。在下面加，或從未歸檔加入。")) : null,
      d.tasks.map(taskRow), d.prs.map(prRow), h("div", { class: "ms-foot" }, link, errBox(id, "running"))));
}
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
  const f = x.facts, n = f?.answered || 0, u = ro() ? { busy: false } : matUi(id, x), state = x.understood ? "understood" : n ? "asked" : "none";
  const last = f?.last?.question || "";
  const line = u.busy ? T("Opening its room…", "正在開啟審查室…")
    : state === "understood" ? [T("✓ Got it", "✓ 懂了"), x.newer ? T(" · newer version since", " · 之後有新版本") : null]
    : state === "asked" ? [T(`${n} ${n === 1 ? "question" : "questions"} · not clear yet`, `已問 ${n} 題 · 還沒懂`), last ? T(" · last: ", " · 最後一問：") : null, last || null]
    : T("Not asked yet", "還沒問");
  const body = [icon(MAT_ICON[x.kind] || "doc", "ic sm"), h("span", { class: "ms-mat-b" }, h("span", { class: "ms-row-t" }, x.title),
    h("span", { class: `ms-mat-s ${state}`, title: state === "asked" ? last || null : null }, line),
    h("span", { class: "ms-mat-m" }, (f?.pages || []).map((v) => h("span", { class: "badge", "data-material-page": String(v.n) }, `v${v.n} ${pageSkill(v.skill)}`)),
      h("span", { class: "ms-mat-w" }, h("span", {}, W(SOURCE_WORD[x.source])), x.title !== x.ref ? h("code", { class: "ms-id" }, x.ref) : null)))];
  const main = !ro() ? h("button", { type: "button", class: "ms-plain ms-mat-open", "data-material-open": x.id, "aria-busy": u.busy ? "true" : null,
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
function materialsSec(d, id) {
  loadRoomChoices();
  const add = ro() ? null : h("form", { class: "ms-inline ms-mat-add", onsubmit: (e) => {
    e.preventDefault(); const ref = e.target.querySelector("[data-material-ref]").value.trim(), title = e.target.querySelector("[data-material-title]").value.trim(); if (!ref) return;
    const kind = isUrl(ref) ? "link" : ref.startsWith("/") || ref.startsWith("~/") ? "file" : /^[\w.-]+\/[\w.-]+#\d+$/.test(ref) ? "pr" : /^[\w.:-]+$/.test(ref) ? "artifact" : "note";
    addFrom(id, "materials", { kind, ref, ...(title ? { title } : {}) }, "[data-material-ref]");
  } }, h("input", { class: "input", type: "text", autocomplete: "off", "data-material-ref": "1", ...typed(id, "materials", "ref"), placeholder: T("Link, path or finding", "連結、路徑或發現"), "aria-label": T("Link, path or finding", "連結、路徑或發現") }),
    h("input", { class: "input", type: "text", autocomplete: "off", maxlength: 200, "data-material-title": "1", ...typed(id, "materials", "title"), placeholder: T("Title (optional)", "標題（選填）"), "aria-label": T("Title", "標題") }),
    h("button", { class: "btn", type: "submit" }, T("Add", "加入")));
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
  const st = MS.pages.get(id);
  if (!st) { MS.pages.set(id, {}); loadPage(id).then(redraw); }
  const back = h("a", { class: "ms-back", href: "#/missions" }, h("span", { "aria-hidden": "true" }, "←"), T("Missions", "任務目標"));
  if (!st?.data) {
    if (st?.err) return h("div", { class: "page ms-page", "data-mission-page": id, "data-mission-missing": st.err.status === 404 ? "1" : null }, back,
      h("div", { class: "card x-pad" }, h("div", { class: "err", role: "alert" }, st.err.status === 404 ? T("No such Mission.", "沒有這個任務目標。") : T("This Mission cannot be read right now.", "現在無法讀取這個任務目標。"))));
    return h("div", { class: "page ms-page", "data-mission-page": id, "data-loading": "1" }, back, h("div", { class: "skel", style: "height:140px;border-radius:14px" }), h("div", { class: "skel", style: "height:90px" }));
  }
  const d = st.data, m = d.mission, anim = enter(`mission/${id}`);
  const sec = (el) => { const a = anim(); if (a) { el.classList.add(a.class); el.style.cssText += a.style; } return el; };
  return h("div", { class: "page ms-page", "data-mission-page": id }, back, sec(hero(m, id)), sec(pendingSec(d, id)), sec(runningSec(d, id)),
    h("div", { class: "ms-cols" }, sec(materialsSec(d, id)), sec(asksSec(m, id))));
}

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
for (const t of ["wrun", "scard", "prs"]) window.liveListen?.(t, () => refresh());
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
window.crewMissions = { reload: () => refresh(true), state: MS, phone: ro, said };
})();
