// The review room (#/room/<merge card | Task | pull request | directory | document>; docs/units/review-room.md, src/domain/review-room.ts):
// one change explained by a skill's page (baton by default, public/review-explain.js): its versions on one line, the page in an
// isolated frame, and the room's own Q&A on the right, answered by the room's tutor. Every run is the captain's (a
// generation by itself on opening, per the captain's decision; a question confirmed once). Model text only ever goes into text
// nodes. A room from before keeps its whiteboard on disk: the page says so and offers it as a JSON file; Studio no longer draws it.
(() => {
const RR = { tutorMenu: null, rooms: new Map(), loading: new Set(), posting: new Set(), err: new Map(), poll: null, list: null, other: new Map(), note: new Map() };
const api = async (u) => { const r = await fetch(u); let j = {}; try { j = await r.json(); } catch {} if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { code: j.code }); return j; };
const postJ = async (u, b) => { const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b ?? {}) }); let j = {}; try { j = await r.json(); } catch {} if (!r.ok || j.error) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { code: j.code, offer: j.offer }); return j; };
const uiLang = () => (["zh-TW", "zh-CN"].includes(document.documentElement.lang) ? document.documentElement.lang : "en");
const onRoom = (id) => S.route?.name === "room" && S.route.arg === id;
const rerender = () => { if (S.route?.name === "room") render(); };
const redraw = (id) => { if (onRoom(id)) render(); };
const enc = encodeURIComponent;
const readOnly = () => !!window.crewRemote?.token?.(); // a paired phone reads only
const page = (title, sub, ...kids) => h("div", { class: "page rr-page" }, h("div", { class: "phead" }, h("div", {}, h("h1", {}, title), sub ? h("p", {}, sub) : null)), ...kids);
const SVGNS = "http://www.w3.org/2000/svg";
const sv = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v); for (const c of kids.flat()) if (c) e.append(c); return e; };
const ICO = { back: "M15 6l-6 6 6 6", msg: "M4 5h16v11H9l-5 4z", down: ["M12 4v11", "M7 10l5 5 5-5", "M5 20h14"] };
const ic = (n) => sv("svg", { viewBox: "0 0 24 24", class: "rr-ic", "aria-hidden": "true" }, ...[].concat(ICO[n]).map((d) => sv("path", { d })));
/** a saved room in the Library (#/room/lib:<artifact>[@n]): its pages as saved (each version, the skill, head and model), or an
 *  old whiteboard snapshot, offered as its JSON file */
const snapRoom = (id, snap, url) => { const old = snap.kind !== "review-room-pages", turns = old ? (snap.view?.turns || []).filter((t) => t.status === "done" || t.status === "interrupted" || t.status === "failed").length : 0;
  return { ...snap.view, card: { ...snap.view.card, id }, open: false, offer: null, running: null, oldBoard: old ? { turns, items: (snap.view?.board || []).length } : null,
    snapshot: { artifact: snap.artifact, n: snap.n, versions: snap.versions, savedAt: snap.savedAt, reason: snap.reason, url, room: snap.room || snap.subject?.room || null, pages: old ? null : snap.pages || [], cost: snap.cost || null, old: old ? null : snap.oldBoard || null, integrity: snap.integrity ?? null } }; };
const readLater = new Set();
async function load(id, open = false) {
  if (RR.loading.has(id)) return; RR.loading.add(id); const was = RR.rooms.get(id)?.running;
  try { const lib = /^lib:(room-[a-z0-9-]+)(?:@(\d+))?$/.exec(id), u = lib ? `/api/review-room/library/${lib[1]}${lib[2] ? `?v=${lib[2]}` : ""}` : null;
    RR.rooms.set(id, lib ? snapRoom(id, await api(u), u) : await api(`/api/review-room/${enc(id)}${open ? "?open=1" : ""}`)); RR.err.delete(id); }
  catch (e) { if (!RR.rooms.has(id)) RR.rooms.set(id, { error: e.message }); else RR.err.set(id, e.message); }
  finally { RR.loading.delete(id); redraw(id); schedule();
    // a run that ends with the captain on the room is read as an arrival (it does not wait for the room list); hidden, once back
    if (was != null && RR.rooms.get(id)?.running == null && onRoom(id)) { if (document.hidden) readLater.add(id); else load(id, true); } }
}
document.addEventListener("visibilitychange", () => { const id = S.route?.name === "room" ? S.route.arg : null; if (!document.hidden && id && readLater.delete(id)) load(id, true); });
function schedule() { clearTimeout(RR.poll); RR.poll = null; const id = S.route?.name === "room" ? S.route.arg : null, r = id && RR.rooms.get(id); if (r && r.running != null && !r.snapshot) RR.poll = setTimeout(() => { RR.poll = null; load(id); }, 2500); }
window.liveListen?.("review-room", (e) => { let d = {}; try { d = JSON.parse(e.data); } catch {} if (d.card && RR.rooms.has(d.card)) load(d.card);
  if (RR.list && onList()) { clearTimeout(RR.listPoll); RR.listPoll = setTimeout(() => { if (onList()) readList(); }, 800); } });

// ---------- the tutor: the captain picks it (this room's, else Studio's default, else Automatic); independence is information ----------
const LEVEL = { vendor: ["another vendor than the author", "和作者不同供應商"], model: ["same vendor as the author", "和作者同一個供應商"], same: ["the author's own model", "和作者同一個模型"] };
const HEAD_LEVEL = { vendor: ["Different vendor from the author", "和作者不同供應商"], model: ["Same vendor as the author, different model", "和作者同供應商、不同模型"], same: ["Same model as the author", "和作者同一個模型"] };
/** a model's independence from the author, as a dropdown row's muted suffix */
const SHORT_LEVEL = { vendor: ["other vendor", "另一家"], model: ["same vendor", "同一家"], same: ["author's own", "同作者"] };
/** the picker's own state, per place (a room's id, or "default" for Studio's): open (Studio's default), "Other model…" open, its search */
const PK = { open: new Set(), more: new Set(), q: new Map(), ta: { s: "", t: 0 } };
/** a re-render (the room read again, the explainer's state arriving) replaces the picker's elements: the keyboard's place in it
 *  is kept by what it was on (or, while the picker opens, where it is going), and given back when the focus fell to the page */
const PKF = { key: null };
addEventListener("focusin", (e) => { const t = e.target, box = t instanceof Element ? t.closest("[data-tutor-menu], [data-tutor-picker]") : null; if (!box) { PKF.key = null; return; }
  const a = ["data-tutor-pick", "data-tutor-search", "data-tutor-more", "data-tutor-back", "data-tutor-other-provider", "data-tutor-other-model", "data-tutor-other-use"].find((n) => t.hasAttribute(n));
  PKF.key = a ? `${box.hasAttribute("data-tutor-menu") ? "[data-tutor-menu]" : "[data-tutor-picker]"} ${t.closest("[data-tutor-all]") ? "[data-tutor-all] " : ""}[${a}="${CSS.escape(t.getAttribute(a))}"]` : null; });
/** the dropdown floats under its button (fixed: the page under it never moves), kept on the screen */
function placeDropdowns() {
  for (const m of document.querySelectorAll(".rr-dd")) { const a = document.querySelector(m.dataset.ddAnchor); if (!a) continue;
    const r = a.getBoundingClientRect(), w = Math.min(m.offsetWidth || 380, innerWidth - 16), left = Math.max(8, Math.min(r.left, innerWidth - w - 8));
    // below the button, or above it when it sits low (the chat's Ask) and there is more room there
    m.style.maxHeight = ""; const need = m.scrollHeight, below = innerHeight - r.bottom - 12, above = r.top - 12, up = need > below && above > below;
    const room = Math.max(160, up ? above : below);
    // above: held by its bottom edge, so it sits on the button whatever its height
    m.style.left = `${Math.round(left)}px`; m.style.top = up ? "auto" : `${Math.round(r.bottom + 4)}px`; m.style.bottom = up ? `${Math.round(innerHeight - r.top + 4)}px` : "auto";
    m.style.maxHeight = `${room}px`; m.dataset.ddSide = up ? "above" : "below"; m.style.visibility = ""; } }
addEventListener("resize", placeDropdowns); addEventListener("scroll", placeDropdowns, true);
// a microtask: it runs as soon as the redraw that called it has put the dropdown in the page, before anything else can run (a
// later task, a frame), so the focus is never left on the page between a redraw and its return
const keepFocus = () => { queueMicrotask(() => { placeDropdowns(); const a = document.activeElement; if (PKF.key && (!a || a === document.body)) document.querySelector(PKF.key)?.focus({ preventScroll: true }); });
  // and placed again once the page has its final layout (a redraw can fold or unfold the sidebar around it for an instant)
  requestAnimationFrame(placeDropdowns); setTimeout(placeDropdowns, 120); };
/** a click outside the dropdown and its button closes it */
addEventListener("pointerdown", (e) => { const t = e.target instanceof Element ? e.target : null; if (!t || t.closest(".rr-dd, [data-tutor-open], [data-tutor-default-open], [data-tutor-model]")) return;
  if (RR.tutorMenu) { RR.tutorMenu = null; RR.tutorAt = null; PK.more.clear(); rerender(); } if (PK.open.has("default")) { PK.open.delete("default"); PK.more.delete("default"); rerenderAny(); } });
const sameModel = (a, b) => !!a && !!b && a.provider === b.provider && a.model === b.model;
/** the tutor a room's next run is admitted with, as its buttons say it: the offer's provider · model (or, when it cannot run,
 *  the pick, else Automatic) */
const tutorWho = (r) => { const o = r.offer, src = r.tutorChoice?.source || "auto", pick = r.tutorChoice?.room || (src === "studio" ? r.tutorChoice?.studio : null);
  return o?.error ? (pick ? `${pick.provider} · ${pick.model}` : T("Automatic", "自動")) : `${o?.provider} · ${o?.model ?? T("default model", "預設模型")}`; };
/** which of a room's buttons the open dropdown hangs from: the header's tutor, or the model button beside Generate, Generate
 *  again or Ask (one dropdown, one pick: the room's tutor) */
const ANCHOR = (at) => !at || at === "head" ? "[data-tutor-open]" : `[data-tutor-model="${at}"]`;
const openTutor = (id, at) => { const open = !(RR.tutorMenu === id && RR.tutorAt === at); RR.tutorMenu = open ? id : null; RR.tutorAt = open ? at : null; PK.more.delete(id);
  PKF.key = open ? CUR_ROW("[data-tutor-menu]") : null; rerender(); if (!open) requestAnimationFrame(() => document.querySelector(ANCHOR(at))?.focus({ preventScroll: true })); };
/** the model a run will use, as a small button beside the action that starts it (Generate, Generate again, Ask), as open-slide
 *  and Specfit put theirs beside send: it opens the room's tutor dropdown; picking there sets the room's tutor and starts nothing */
function modelButton(r, at) {
  if (!r?.open || r.snapshot || readOnly()) return null; const id = r.card.id, who = tutorWho(r);
  return h("button", { type: "button", class: `rr-modelbtn${r.offer?.error ? " bad" : ""}`, "data-tutor-model": at, "aria-haspopup": "dialog", "aria-expanded": String(RR.tutorMenu === id && RR.tutorAt === at),
    title: T(`The model this run uses: ${who}. Change it (no run starts)`, `這次執行用的模型：${who}。點一下換模型（不會開始執行）`), onclick: () => openTutor(id, at) },
    h("span", { class: "rr-tutorwho" }, who), h("span", { class: "rr-tutorcaret", "aria-hidden": "true" }, "▾"));
}
window.crewTutorModel = modelButton;
/** the header's tutor: a button that says who it is and opens the dropdown (「導師：claude · claude-opus-5-5 ▾」), then how independent
 *  it is from the change's author (said, never enforced) */
function tutorButton(r) {
  const id = r.card.id, o = r.offer, src = r.tutorChoice?.source || "auto", who = tutorWho(r);
  const full = o?.error ? T(`Tutor: ${who} — cannot run now: ${o.error}`, `導師：${who}：現在不能用：${o.error}`) : T(`Tutor: ${who} — ${o?.independence?.en ?? ""}`, `導師：${who}：${o?.independence?.zh ?? ""}`);
  const level = o?.error ? null : o?.independence?.level;
  return [h("button", { type: "button", class: `rr-pill rr-tutor${o?.error ? " bad" : level === "same" || o?.warning ? " warn" : ""}`, "data-tutor-open": id, "data-tutor-warning": o?.warning ? "" : null, "data-independence": level ?? null, "data-tutor-source": src, "aria-expanded": String(RR.tutorMenu === id && (RR.tutorAt ?? "head") === "head"), "aria-haspopup": "dialog", title: `${full} ${T("Click to change the model.", "點一下換模型。")}`,
    // the keyboard follows: onto the current pick when it opens, back to the tutor's button when it closes
    onclick: () => openTutor(id, "head") },
    h("span", { class: "rr-tutorwho" }, T(`Tutor: ${who}`, `導師：${who}`)), h("span", { class: "rr-tutorcaret", "aria-hidden": "true" }, "▾")),
    level ? h("span", { class: `rr-pill${level === "vendor" ? "" : " warn"}`, "data-tutor-independence": level, title: full }, T(...HEAD_LEVEL[level])) : null];
}
/** where the keyboard lands when a dropdown opens: the current pick */
const CUR_ROW = (box) => `${box} [data-tutor-pick][aria-pressed="true"]`;
async function pickTutor(id, pick) {
  RR.posting.add(`${id}/tutor`); RR.err.delete(id); rerender();
  const back = ANCHOR(RR.tutorAt);
  try { RR.rooms.set(id, await postJ(`/api/review-room/${enc(id)}/tutor`, { pick })); RR.tutorMenu = null; RR.tutorAt = null; RR.other.delete(id); PK.more.delete(id); PK.q.delete(id); dropPasteOffers(); } catch (e) { RR.err.set(id, e.message); }
  finally { RR.posting.delete(`${id}/tutor`); redraw(id); if (!RR.tutorMenu) requestAnimationFrame(() => document.querySelector(back)?.focus({ preventScroll: true })); }
}
/** a model that may not run as it stands (held: out of quota, quota unreadable, its verification in its backoff; or not on this
 *  machine's list): its reason, a warning, never a lock. Stale facts and "not verified yet" are no hold (Studio verifies before the
 *  run): they are said once, quietly, at the foot of the dropdown (factsLine) */
const heldNote = (m) => !m.held || m.held === "not verified on this machine yet" ? null : h("span", { class: "rr-dd-hold", "data-tutor-held": "", title: m.held }, m.listed === false ? T("entered by hand", "手動輸入") : T(`may not run: ${m.held}`, `可能跑不了：${m.held}`));
/** one quiet line for the whole list: whose verification expired, whose models are not verified yet (Studio verifies before the run) */
function factsLine(tutors) {
  const stale = [...new Set(tutors.filter((m) => m.stale).map((m) => m.provider))];
  const unv = [...new Set(tutors.filter((m) => m.listed !== false && m.held === "not verified on this machine yet").map((m) => m.provider))].filter((p) => !stale.includes(p));
  if (!stale.length && !unv.length) return null;
  return h("p", { class: "rr-dd-foot", "data-tutor-facts": "" },
    stale.length ? h("span", { "data-tutor-stale": stale.join(" ") }, T(`Last verification expired (${stale.join(", ")}): Studio verifies the model again before it runs.`, `上次驗證已過期（${stale.join("、")}）：執行前 Studio 會再驗證一次。`)) : null,
    stale.length && unv.length ? " " : null,
    unv.length ? h("span", { "data-tutor-unverified": unv.join(" ") }, T(`Not verified on this machine yet (${unv.join(", ")}): Studio verifies a model before its first run.`, `這台機器還沒驗證過（${unv.join("、")}）：第一次執行前 Studio 會先驗證。`)) : null);
}
/** one row: a check mark on the current pick (aria-pressed), the model id (with its provider in the full list), its independence
 *  as a muted suffix when the author is known, a real hold */
const tutorRow = (m, c, full) => h("button", { type: "button", class: "rr-dd-row", "data-tutor-row": "", "data-tutor-pick": `${m.provider}|${m.model}`, "data-tutor-hay": `${m.provider} ${m.model}`.toLowerCase(), "data-tutor-label": m.model.toLowerCase(), "aria-pressed": String(sameModel(m, c.cur)), disabled: c.busy,
  onclick: () => c.onPick({ provider: m.provider, model: m.model }) },
  h("span", { class: "rr-dd-check", "aria-hidden": "true" }, sameModel(m, c.cur) ? "✓" : ""), h("span", { class: "rr-dd-name" }, full ? `${m.provider} · ${m.model}` : m.model),
  heldNote(m), m.level ? h("span", { class: "rr-dd-sub", "data-tutor-level": m.level, title: T(...LEVEL[m.level]) }, T(...SHORT_LEVEL[m.level])) : null);
const hayHit = (hay, q) => String(q || "").toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
/** "Other model…": every model id this machine lists, searchable, then any model entered by hand */
function allModels(where, tutors, c) {
  const q = PK.q.get(where) || "", total = tutors.length;
  const list = h("div", { class: "rr-tutorall", role: "group", "aria-label": T("Every model on this machine", "這台機器上的所有模型"), "data-tutor-all": where }, tutors.map((m) => tutorRow(m, c, true)));
  const count = h("span", { class: "rr-dd-foot", "data-tutor-count": where, "aria-live": "polite" });
  const filter = (v) => { let n = 0; for (const b of list.children) { const hit = hayHit(b.dataset.tutorHay, v); b.hidden = !hit; if (hit) n++; } count.textContent = v.trim() ? T(`${n} of ${total} models`, `${total} 個模型中有 ${n} 個符合`) : T(`${total} models`, `${total} 個模型`); };
  filter(q);
  return h("div", { class: "rr-tutorsearch", "data-tutor-other-list": where },
    h("input", { class: "input", type: "search", "data-tutor-row": "", "data-tutor-search": where, value: q, autocomplete: "off", spellcheck: "false", placeholder: T("Search every model id (e.g. opus, gpt-6)", "搜尋所有模型代號（例如 opus、gpt-6）"), "aria-label": T("Search every model id", "搜尋所有模型代號"),
      oninput: (e) => { PK.q.set(where, e.target.value); filter(e.target.value); } }),
    count, list);
}
/** "Other model…": any model of a provider Studio runs, entered by hand (where: the room's id, or "default" for Studio's) */
function otherModel(where, providers, busy, use) {
  const d = { provider: providers[0] || "", model: "", ...RR.other.get(where) }, now = () => ({ ...d, ...RR.other.get(where) }), model = d.model.trim();
  return h("form", { class: "rr-othermodel", "data-tutor-other": where, onsubmit: (e) => { e.preventDefault(); const c = now(), m = c.model.trim(); if (m && c.provider && !busy) use({ provider: c.provider, model: m }); } },
    h("span", {}, T("Not listed? Enter it:", "清單裡沒有？自己輸入：")),
    h("select", { class: "input", "data-tutor-other-provider": where, disabled: busy, "aria-label": T("Provider", "供應商"), onchange: (e) => RR.other.set(where, { ...now(), provider: e.target.value }) },
      providers.map((p) => h("option", { value: p, selected: p === d.provider }, p))),
    h("input", { class: "input", "data-tutor-other-model": where, disabled: busy, maxlength: 120, placeholder: T("model id", "模型代號"), value: d.model, "aria-label": T("Model id", "模型代號"),
      oninput: (e) => { RR.other.set(where, { ...now(), model: e.target.value }); const b = e.target.form?.querySelector("[data-tutor-other-use]"); if (b) b.disabled = busy || !e.target.value.trim(); } }),
    h("button", { type: "submit", class: "btn sm", "data-tutor-other-use": where, disabled: busy || !model || !d.provider }, T("Use it", "用這個")),
    h("p", { class: "faint" }, T("Studio passes the id to the vendor as given and does not check it first: the vendor decides, and if it rejects the id or is not signed in, the turn fails with its error.", "Studio 把代號原樣交給供應商，不會先檢查：由供應商決定；不接受這個代號或沒登入時，這一回合會失敗並顯示它的錯誤。")));
}
/** ↑/↓ move between the rows (the search field is one), Home/End to the ends; letters typed on a row jump to a model whose id
 *  starts with them (else holds them); Enter is the row's own click; Escape closes (the window's handler, below) */
function ddKeys(e) {
  const box = e.currentTarget, a = document.activeElement, rows = [...box.querySelectorAll("[data-tutor-row]")].filter((b) => !b.hidden && !b.disabled && b.getClientRects().length);
  const i = rows.indexOf(a), field = a?.matches?.("input, select, textarea"), search = a?.matches?.("[data-tutor-search]");
  const go = (n) => { const b = rows[Math.max(0, Math.min(rows.length - 1, n))]; if (b) { b.focus({ preventScroll: true }); b.scrollIntoView({ block: "nearest" }); } };
  if ((e.key === "ArrowDown" || e.key === "ArrowUp") && (!field || search)) { e.preventDefault(); go(i < 0 ? 0 : i + (e.key === "ArrowDown" ? 1 : -1)); return; }
  if ((e.key === "Home" || e.key === "End") && !field) { e.preventDefault(); go(e.key === "Home" ? 0 : rows.length - 1); return; }
  if (!field && e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault(); const now = Date.now(); PK.ta.s = (now - PK.ta.t < 800 ? PK.ta.s : "") + e.key.toLowerCase(); PK.ta.t = now;
    const named = rows.filter((b) => b.dataset.tutorLabel), from = Math.max(0, named.indexOf(a)), ring = [...named.slice(from + (PK.ta.s.length === 1 ? 1 : 0)), ...named.slice(0, from + (PK.ta.s.length === 1 ? 1 : 0))];
    const hit = ring.find((b) => b.dataset.tutorLabel.startsWith(PK.ta.s)) ?? ring.find((b) => b.dataset.tutorLabel.includes(PK.ta.s)); if (hit) go(rows.indexOf(hit)); }
}
/** the dropdown, the same in a room and for Studio's default: the top row (Automatic, or Studio's default in a room), then per
 *  provider only its main models (src/domain/model-shortlist.ts; the current pick always among them), "Other model…" last, and
 *  one quiet line on stale facts at its foot. "Other model…" turns it into a search over every model id and the hand-entry form. */
function dropdown(where, attrs, { anchor, tutors, providers, cur, top, busy, onPick, redrawIt, note }) {
  const c = { cur, busy, onPick }, more = PK.more.has(where), shown = tutors.filter((m) => m.main || sameModel(m, cur));
  // hidden at the top left, within the screen, until placed under (or over) its button the moment it is in the page
  // (placeDropdowns): a menu first drawn past the bottom would make the page scrollable for an instant, and it would move
  const style = "visibility:hidden;left:0;top:0;max-height:50vh";
  const toggle = () => { if (more) PK.more.delete(where); else PK.more.add(where); PKF.key = more ? `[data-tutor-more="${where}"]` : `[data-tutor-search="${where}"]`; redrawIt(); };
  const body = more ? [
    h("button", { type: "button", class: "rr-dd-row rr-dd-back", "data-tutor-row": "", "data-tutor-back": where, onclick: toggle }, h("span", { class: "rr-dd-check", "aria-hidden": "true" }, "‹"), h("span", { class: "rr-dd-name" }, T("Back to the short list", "回到常用模型"))),
    tutors.length ? allModels(where, tutors, c) : null,
    providers.length ? otherModel(where, providers, busy, onPick) : null]
  : [note,
    h("button", { type: "button", class: "rr-dd-row", "data-tutor-row": "", "data-tutor-pick": top.key, "aria-pressed": String(!cur), disabled: busy, onclick: () => onPick(null) },
      h("span", { class: "rr-dd-check", "aria-hidden": "true" }, !cur ? "✓" : ""), h("span", { class: "rr-dd-name" }, top.label), h("span", { class: "rr-dd-sub" }, top.sub)),
    ...[...new Set(shown.map((m) => m.provider))].flatMap((p) => [h("div", { class: "rr-dd-group", "data-tutor-provider": p, role: "presentation" }, p), ...shown.filter((m) => m.provider === p).map((m) => tutorRow(m, c, false))]),
    tutors.length ? null : h("p", { class: "rr-dd-foot", "data-tutor-none": "" }, T("Studio has no facts about this machine's models yet: the room uses its own pick.", "Studio 還沒有這台機器模型的資料：房間用自己的選擇。")),
    h("div", { class: "rr-dd-sep", role: "presentation" }),
    h("button", { type: "button", class: "rr-dd-row", "data-tutor-row": "", "data-tutor-more": where, "aria-expanded": "false", onclick: toggle },
      h("span", { class: "rr-dd-check", "aria-hidden": "true" }), h("span", { class: "rr-dd-name" }, T("Other model…", "其他模型…")), h("span", { class: "rr-dd-sub" }, T(`all ${tutors.length}, or by hand`, `全部 ${tutors.length} 個，或自己輸入`))),
    factsLine(tutors)];
  keepFocus();
  return h("div", { ...attrs, class: "rr-dd", role: "dialog", "data-dd-anchor": anchor, style, onkeydown: ddKeys }, ...body);
}
/** the room's dropdown: Studio's default (or Automatic), then the short list and "Other model…"; any model can be picked, one
 *  that is held says why (never swapped for another by itself); each says how independent it is from the change's author */
function tutorMenu(r) {
  const id = r.card.id, c = r.tutorChoice || {}, o = r.offer;
  return dropdown(id, { "aria-label": T("The tutor for this room", "這間審查室的導師"), "data-tutor-menu": id, "data-tutor-at": RR.tutorAt || "head" }, { anchor: ANCHOR(RR.tutorAt), tutors: r.tutors || [], providers: r.tutorProviders || [], cur: c.room || null, busy: RR.posting.has(`${id}/tutor`), onPick: (p) => pickTutor(id, p), redrawIt: rerender,
    top: c.studio ? { key: "default", label: T(`Studio's default: ${c.studio.provider} · ${c.studio.model}`, `Studio 預設：${c.studio.provider} · ${c.studio.model}`), sub: "" } : { key: "default", label: T("Automatic", "自動"), sub: T("the most independent it can run", "挑能跑、最獨立的") },
    note: o?.error ? h("p", { class: "rr-dd-note rr-err", "data-tutor-now": "" }, T(`Cannot run now: ${o.error}`, `現在不能用：${o.error}`)) : null });
}
/** Studio's default for every room: a button that says it and opens the same dropdown under it */
function tutorDefault() {
  const list = RR.list?.tutors || [], cur = RR.list?.settings?.tutor || null, busy = RR.posting.has("default/tutor"), open = PK.open.has("default");
  const set = async (tutor) => { RR.posting.add("default/tutor"); rerenderAny(); try { const st = await postJ("/api/review-room/settings", { tutor }); if (RR.list) { RR.list.settings = st; readList(); } RR.other.delete("default"); PK.open.delete("default"); PK.more.delete("default"); PK.q.delete("default"); dropPasteOffers(); PR.err.delete("home");
      // every room kept on this page offered the old default: each is read again when it is next opened
      for (const [rid, rr] of [...RR.rooms]) if (!rr?.snapshot && rr?.running == null) RR.rooms.delete(rid); } catch (er) { PR.err.set("home", er.message); } finally { RR.posting.delete("default/tutor"); } rerenderAny();
    requestAnimationFrame(() => document.querySelector("[data-tutor-default-open]")?.focus({ preventScroll: true })); };
  const who = cur ? `${cur.provider} · ${cur.model}` : T("Automatic", "自動");
  return h("div", { class: "rr-tutordefaults", "data-tutor-default": cur ? `${cur.provider}|${cur.model}` : "auto" },
    h("div", { class: "rr-tutordefault" }, h("span", {}, T("Studio's default tutor for every room (a room can pick its own):", "每間審查室的預設導師（房間可以自己選）：")),
      h("button", { type: "button", class: "rr-pill rr-tutor", "data-tutor-default-open": "", "aria-expanded": String(open), "aria-haspopup": "dialog", disabled: busy, onclick: () => { if (open) PK.open.delete("default"); else PK.open.add("default"); PK.more.delete("default"); PKF.key = open ? null : CUR_ROW('[data-tutor-picker="default"]'); rerenderAny();
        if (open) requestAnimationFrame(() => document.querySelector("[data-tutor-default-open]")?.focus({ preventScroll: true })); } },
        h("span", { class: "rr-tutorwho" }, who), h("span", { class: "rr-tutorcaret", "aria-hidden": "true" }, "▾"))),
    open ? dropdown("default", { "aria-label": T("Studio's default tutor", "Studio 的預設導師"), "data-tutor-picker": "default" }, { anchor: "[data-tutor-default-open]", tutors: list, providers: RR.list?.providers || [], cur, busy, onPick: set, redrawIt: rerenderAny,
      top: { key: "auto", label: T("Automatic", "自動"), sub: T("the most independent it can run", "挑能跑、最獨立的") }, note: null }) : null);
}
// ---------- a pull request by its URL: Studio reads it on GitHub (GET only) for a project connected to GitHub ----------
const PR = { url: new Map(), busy: new Set(), err: new Map(), checking: new Set(), offer: new Map(), shown: new Map() };
/** a switch changed: what a paste starts is asked again */
const dropPasteOffers = () => { PR.offer.clear(); PR.shown.clear(); };
const PR_URL = /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+\/?$/;
/** a GitHub directory's address: a repository's page, or …/tree/<branch, tag or commit>/<path> */
const DIR_URL = /^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+(?:\/tree\/[^?#\s]+)?\/?$/;
const pastable = (u) => PR_URL.test(u) || DIR_URL.test(u);
/** the paste box's line: what opening the room starts (the room's default skill, by itself, once per head) */
function pasteLine() {
  return h("p", { class: "rr-paste-offer", "data-paste-offer": "baton" }, T("Opening the room starts baton by itself: one run on the room's tutor model, once per head. Studio only reads GitHub; nothing is written there.",
    "打開審查室就會自動用 baton 產生說明：用審查室導師的模型跑一次，每個 head 只一次。Studio 只讀 GitHub，不寫任何東西上去。"));
}
function prBox(where, repository) {
  const busy = PR.busy.has(where), err = PR.err.get(where);
  const go = async () => { const url = (PR.url.get(where) || "").trim(); if (!url || busy) return; PR.busy.add(where); PR.err.delete(where); rerenderAny();
    // a pull request's address, or (the home's box) a GitHub directory's
    try { const out = await postJ(PR_URL.test(url) || repository ? "/api/review-room/open-pr" : "/api/review-room/open-dir", { url, lang: uiLang() }); RR.rooms.set(out.id, out.room);
      PR.url.delete(where); location.hash = out.href; }
    catch (e) { PR.err.set(where, e.message); } finally { PR.busy.delete(where); rerenderAny(); } };
  return h("form", { class: "rr-prbox", "data-pr-box": where, onsubmit: (e) => { e.preventDefault(); go(); } },
    h("label", { class: "rr-prlabel" }, h("span", {}, repository ? T(`Review a pull request of ${repository}`, `審查 ${repository} 的 pull request`) : T("Review a pull request, or learn a directory of any GitHub repository", "審查一個 pull request，或學習任何 GitHub 儲存庫的一個目錄")),
      h("input", { class: "input", type: "url", "data-pr-url": where, required: true, disabled: busy, maxlength: 800, placeholder: repository ? `https://github.com/${repository}/pull/123` : "https://github.com/<owner>/<repo>/pull/<number>  ·  …/tree/<branch>/<path>", value: PR.url.get(where) || "",
        oninput: (e) => PR.url.set(where, e.target.value), "aria-label": repository ? T("Pull request URL", "Pull request 網址") : T("Pull request or directory URL", "Pull request 或目錄的網址") })),
    pasteLine((PR.url.get(where) || "").trim()),
    h("button", { type: "submit", class: "btn primary", "data-pr-open": where, disabled: busy }, busy ? T("Reading it on GitHub…", "正在讀取 GitHub…") : T("Open its review room", "開啟它的審查室")),
    h("p", { class: "faint" }, repository ? T("Only a pull request of a registered project connected to GitHub. Studio only reads it on GitHub and copies its commits into its own folder; nothing is written to GitHub or to your checkout.", "只限已註冊且連到 GitHub 的專案的 pull request。Studio 只在 GitHub 上讀取，並把它的 commit 複製到 Studio 自己的資料夾；不寫任何東西到 GitHub 或你的本機儲存庫。")
      : T("A pull request of a registered project connected to GitHub; or a directory of any GitHub repository (a public one as it is, a private one through your gh login), read at one commit. Studio only reads GitHub and copies the commits into its own folder; nothing is written to GitHub or to your checkout.", "已註冊且連到 GitHub 的專案的 pull request；或任何 GitHub 儲存庫的一個目錄（公開的直接讀，私人的用你的 gh 登入），固定在一個 commit。Studio 只讀 GitHub，並把 commit 複製到 Studio 自己的資料夾；不寫任何東西到 GitHub 或你的本機儲存庫。")),
    err ? h("p", { class: "rr-err", role: "alert", "data-pr-error": where }, err) : null);
}
const rerenderAny = () => { if (S.route?.name === "room" || S.route?.name === "project") render(); };
// ---------- a document by its file or its text: a proposal the captain uploads or pastes (Studio keeps it byte for byte) ----------
const DOC = { file: null, title: "", text: "", paste: false, busy: false, err: null };
const DOC_ACCEPT = ".md,.markdown,.txt,.text,.html,.htm,.pdf", DOC_MAX = 4 * 1024 * 1024;
const docSize = (n) => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
const DOC_TYPE = { markdown: ["Markdown", "Markdown"], text: ["Text", "純文字"], html: ["HTML page", "HTML 頁面"], baton: ["baton page", "baton 頁面"], pdf: ["PDF", "PDF"] };
const docType = (t) => T(...(DOC_TYPE[t] || [t, t]));
const docTooBig = (f) => f && f.size > DOC_MAX ? T(`The document is larger than ${docSize(DOC_MAX)}.`, `文件超過 ${docSize(DOC_MAX)}。`) : null;
/** the file's bytes as base64 (FileReader: the page never reads it as a page, and never shows it) */
const base64Of = (file) => new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).replace(/^data:[^,]*,/, "")); fr.onerror = () => no(fr.error || new Error("read failed")); fr.readAsDataURL(file); });
/** after a redraw, the focus goes back where the captain was (an error leaves it on the field to fix) */
const docFocus = () => requestAnimationFrame(() => document.querySelector(DOC.paste ? (DOC.title.trim() ? "[data-doc-text]" : "[data-doc-title]") : "[data-doc-pick]")?.focus({ preventScroll: true }));
function docBox() {
  const busy = DOC.busy, f = DOC.file;
  const go = async () => { if (DOC.busy) return; const f = DOC.file; DOC.err = null;
    if (DOC.paste ? !DOC.title.trim() || !DOC.text.trim() : !f) DOC.err = DOC.paste ? T("Give the text a title and paste the document first.", "請先填標題並貼上文件內容。") : T("Choose a file first.", "請先選一個檔案。");
    else DOC.err = docTooBig(DOC.paste ? new Blob([DOC.text]) : f);
    if (DOC.err) { rerenderAny(); return docFocus(); }
    DOC.busy = true; rerenderAny();
    try { const body = DOC.paste ? { title: DOC.title.trim(), text: DOC.text } : { name: f.name, base64: await base64Of(f) };
      const out = await postJ("/api/review-room/open-doc", body); RR.rooms.set(out.id, out.room);
      // an upload that went into a room already there says so once (the same name is the same document)
      const a = out.added; if (a?.existing) RR.note.set(out.id, a.again ? T(`This is version ${a.n} of ${a.of} of this document, uploaded before: the room shows it again.`, `這是這份文件之前上傳過的第 ${a.n} 版（共 ${a.of} 版）：審查室再顯示一次。`)
        : T(`Added as version ${a.n} of ${a.of}: a document with the same name already had this room. Rename the file to start a room of its own.`, `已加為第 ${a.n} 版（共 ${a.of} 版）：同名的文件已經有這間審查室。想另開一間，請改檔名。`));
      Object.assign(DOC, { file: null, title: "", text: "", err: null }); location.hash = out.href; }
    catch (e) { DOC.err = e.message; } finally { DOC.busy = false; rerenderAny(); if (DOC.err) docFocus(); } };
  const tab = (paste, en, zh) => h("button", { type: "button", "aria-pressed": String(DOC.paste === paste), "data-doc-mode": paste ? "paste" : "file", disabled: busy, onclick: () => { DOC.paste = paste; DOC.err = null; rerenderAny(); } }, T(en, zh));
  // the file control: Studio's own button over a hidden native input (a redraw never shows "No file chosen" beside a chosen file)
  const input = h("input", { type: "file", accept: DOC_ACCEPT, hidden: true, "data-doc-file": "", tabindex: "-1", onchange: (e) => { DOC.file = e.target.files?.[0] || null; DOC.err = docTooBig(DOC.file); rerenderAny(); docFocus(); } });
  return h("section", { class: "card x-pad", "data-doc-section": "" }, h("form", { class: "rr-prbox rr-docbox", "data-doc-box": "", "aria-labelledby": "rrDocH", onsubmit: (e) => { e.preventDefault(); go(); } },
    h("h2", { id: "rrDocH" }, T("Learn a proposal document", "學習一份提案文件")),
    h("p", { class: "faint" }, T("A design doc, a PRD or a spec: baton makes a page about it, and you ask the room's tutor about it.", "設計文件、PRD 或規格：baton 會做一頁說明，你可以在審查室裡追問導師。")),
    h("div", { class: "seg rr-docmode", role: "group", "aria-label": T("How to give the document", "文件從哪裡來") }, tab(false, "Upload a file", "上傳檔案"), tab(true, "Paste its text", "貼上文字")),
    DOC.paste ? [
      h("label", { class: "rr-prlabel" }, h("span", {}, T("Title", "標題")),
        h("input", { class: "input", "data-doc-title": "", maxlength: 160, disabled: busy, value: DOC.title, "aria-describedby": "rrDocHint", oninput: (e) => { DOC.title = e.target.value; } })),
      h("label", { class: "rr-prlabel" }, h("span", {}, T("The document's text (Markdown or plain text)", "文件內容（Markdown 或純文字）")),
        h("textarea", { class: "input", "data-doc-text": "", rows: 8, disabled: busy, oninput: (e) => { DOC.text = e.target.value; } }, DOC.text)),
      h("p", { class: "faint", id: "rrDocHint" }, T("Paste again under the same title to add a new version.", "用同一個標題再貼一次，就會成為新版本。"))]
    : h("div", { class: "rr-docpick" }, input,
        h("button", { type: "button", class: "btn", "data-doc-pick": "", disabled: busy, "aria-describedby": "rrDocChosen rrDocHint", onclick: () => input.click() }, T("Choose a file…", "選擇檔案…")),
        h("span", { class: "faint", id: "rrDocChosen", "data-doc-chosen": f ? "" : null }, f ? `${f.name} · ${docSize(f.size)}` : T("No file chosen", "還沒選檔案")),
        h("p", { class: "faint", id: "rrDocHint" }, T("Upload a changed file under the same name to add a new version.", "改過的檔案用同一個檔名再上傳，就會成為新版本。"))),
    h("p", { class: "rr-paste-offer", "data-paste-offer": "doc" }, T("Opening the room starts baton by itself: one run on the room's tutor model. A new version runs it again; earlier versions and their pages stay in the room.",
      "打開審查室就會自動用 baton 產生說明：用審查室導師的模型跑一次。上傳新版本會再跑一次；之前的版本和它們的頁面都會留在審查室裡。")),
    h("button", { type: "submit", class: "btn primary", "data-doc-open": "", disabled: busy || null, "aria-busy": busy ? "true" : null }, busy ? T("Reading the document…", "正在讀取文件…") : T("Open the document's room", "開啟文件的審查室")),
    h("p", { class: "faint" }, T(`Markdown, text, HTML (including a page baton made) or a PDF with text, up to ${docSize(DOC_MAX)}. Studio keeps a copy on this Mac and never opens the file as a page.`,
      `Markdown、純文字、HTML（包括 baton 做的頁面）或有文字的 PDF，最大 ${docSize(DOC_MAX)}。Studio 在這台 Mac 上保留一份副本，不會把檔案當網頁打開。`)),
    DOC.err ? h("p", { class: "rr-err", role: "alert", "data-doc-error": "" }, DOC.err) : null));
}
/** a Mission's material takes its document the same way (public/missions.js) */
window.crewReviewDoc = { accept: DOC_ACCEPT, tooBig: docTooBig, size: docSize, base64: base64Of };
window.crewReviewRoomPrBox = (project, repository) => h("section", { class: "card x-pad", "data-project-review-room": project }, prBox(`project:${project}`, repository));
async function checkNow(id) {
  if (PR.checking.has(id)) return; PR.checking.add(id); RR.err.delete(id); rerender();
  try { RR.rooms.set(id, await postJ(`/api/review-room/${enc(id)}/check`, {})); } catch (e) { RR.err.set(id, e.message); } finally { PR.checking.delete(id); redraw(id); }
}
/** The room's header: back, what the room is about (one line, cut), its state as pills (the pull request on GitHub, new
 *  commits since the captain last looked, the tutor and how independent it is), Check for new commits, GitHub, Firstmate */
function header(r) {
  const id = r.card.id, ps = r.prState, mv = r.moved, kind = r.subject?.kind || "merge", offer = r.offer, ds = r.diffstat?.total;
  const title = T(r.card.title?.en || r.card.id, r.card.title?.["zh-TW"] || r.card.title?.en || r.card.id);
  const sub = kind === "merge" ? T(`${r.task.title} · ${r.card.id}${r.pr?.id ? ` · PR #${r.pr.id}` : ""} · head ${String(r.head || "").slice(0, 8)}. The tutor reads only; the room never answers the merge card.`, `${r.task.title} · ${r.card.id}${r.pr?.id ? ` · PR #${r.pr.id}` : ""} · head ${String(r.head || "").slice(0, 8)}。導師只讀；審查室不會回覆合併卡。`)
    : kind === "branch" ? T(`${r.task?.title || r.card.id} · its branch · head ${String(r.head || "").slice(0, 8)}. The tutor reads only; the room changes nothing about the Task.`, `${r.task?.title || r.card.id} · 它的分支 · head ${String(r.head || "").slice(0, 8)}。導師只讀；審查室不改變任務的任何事。`)
    : kind === "doc" ? T(`${r.doc?.name || r.subject?.name || ""} · sha256 ${String(r.head || "").slice(0, 8)}. The tutor reads only; the document stays on this Mac.`, `${r.doc?.name || r.subject?.name || ""} · sha256 ${String(r.head || "").slice(0, 8)}。導師只讀；文件留在這台 Mac 上。`)
    : kind === "dir" ? T(`${r.dir?.repository || r.subject?.repository || ""}${r.dir?.path ? `/${r.dir.path}` : ""} @ ${r.dir?.ref || ""} · pinned at ${String(r.dir?.sha || "").slice(0, 8)}. The tutor reads only; nothing is written to GitHub.`, `${r.dir?.repository || r.subject?.repository || ""}${r.dir?.path ? `/${r.dir.path}` : ""} @ ${r.dir?.ref || ""} · 固定在 ${String(r.dir?.sha || "").slice(0, 8)}。導師只讀；不寫任何東西到 GitHub。`)
    : T(`${r.subject?.repository || ""} #${r.subject?.number || ""} · head ${String(r.head || "").slice(0, 8)}. Studio only reads GitHub; the room never comments, reviews or merges.`, `${r.subject?.repository || ""} #${r.subject?.number || ""} · head ${String(r.head || "").slice(0, 8)}。Studio 只讀 GitHub；審查室不留言、不審查、不合併。`);
  const verdicts = ps?.verdicts?.length ? ps.verdicts.map((v) => `${v.author}: ${v.state === "APPROVED" ? T("approved", "核准") : v.state === "CHANGES_REQUESTED" ? T("changes requested", "要求修改") : T("dismissed", "撤銷")}${v.current ? "" : T(" (an older head)", "（較舊的 head）")}`).join(" · ") : null;
  const pill = (attrs, ...kids) => h("span", { ...attrs, class: `rr-pill ${attrs.class || ""}`, title: attrs.title ?? kids.flat().map((k) => typeof k === "string" ? k : k?.textContent || "").join("") }, ...kids);
  // a Task the captain started is the way back; one Studio made to run this room is no page to go to (public/review-mission.js)
  const back = r.snapshot ? h("a", { class: "rr-back", href: `#/artifact/${enc(r.snapshot.artifact)}` }, ic("back"), h("span", {}, T("Library", "成品庫"))) : r.task?.id && !r.task.host ? h("a", { class: "rr-back", href: `#/run/${enc(r.task.id)}`, "data-room-task": "" }, ic("back"), h("span", {}, T("Task", "任務"))) : window.crewRoomMission?.back(r) ?? h("a", { class: "rr-back", href: "#/room" }, ic("back"), h("span", {}, T("Rooms", "審查室")));
  return h("header", { class: "rr-head", "data-room-subject": kind },
    back, kind === "merge" ? h("a", { class: "rr-back", href: `#/inbox/${enc(r.card.id)}` }, T("The merge card", "合併卡")) : null,
    h("div", { class: "rr-htitle" }, h("span", { class: "rr-crumb" }, window.crewRoomMission?.crumb(r), h("a", { href: "#/room", "data-room-home": "" }, T("Review room", "審查室")), " › "), h("b", { title }, title), h("span", { title: sub }, sub)),
    h("div", { class: "rr-pills" },
      ps ? pill({ class: ps.state === "merged" ? "ok" : ps.state === "closed" ? "bad" : ps.approved ? "ok" : "", "data-pr-state": ps.state, "data-pr-approved": String(!!ps.approved) }, h("span", {}, ps.state === "merged" ? T("Merged on GitHub", "已在 GitHub 合併") : ps.state === "closed" ? T("Closed on GitHub", "已在 GitHub 關閉") : ps.approved ? T("Open · approved at this head", "開啟中 · 已在這個 head 核准") : ps.draft ? T("Open · draft", "開啟中 · 草稿") : T("Open", "開啟中")),
        " · ", ps.headRepo && r.subject?.repository && ps.headRepo.toLowerCase() !== r.subject.repository.toLowerCase() ? T(`from the fork ${ps.headRepo} · `, `來自 fork ${ps.headRepo} · `) : "", verdicts ? h("span", { "data-pr-verdicts": "" }, verdicts) : T("No reviewer verdict yet", "還沒有審查者的結論"),
        h("span", { class: "faint" }, T(` · read on GitHub ${String(ps.checkedAt || "").slice(0, 16).replace("T", " ")}`, ` · ${String(ps.checkedAt || "").slice(0, 16).replace("T", " ")} 讀取自 GitHub`))) : null,
      r.stale ? pill({ class: "bad", role: "status", "data-pr-stale": "" }, T(`GitHub shows newer commits (${String(r.stale.head).slice(0, 8)}) Studio could not fetch yet: ${r.stale.error}. The room shows the last head it has; check again before asking.`, `GitHub 上有較新的 commit（${String(r.stale.head).slice(0, 8)}），Studio 還沒抓到：${r.stale.error}。審查室顯示它手上最後的 head；提問前請再檢查一次。`)) : null,
      kind === "branch" ? pill({ class: r.reviewed ? "ok" : "", "data-branch-state": r.reviewed ? "reviewed" : "not-reviewed" }, r.reviewed ? T(`Reviewed by Studio at ${String(r.head || "").slice(0, 8)}${r.local ? " · ready on its local branch, not published" : ""}`, `Studio 已在 ${String(r.head || "").slice(0, 8)} 審查通過${r.local ? " · 在本機分支上就緒，不會發布" : ""}`) : T("Studio's review has not passed at this head yet.", "Studio 的審查還沒在這個 head 通過。")) : null,
      mv ? pill({ class: "warn", role: "status", "data-room-moved": mv.commits ?? "rewritten" }, mv.commits != null ? T(`${mv.commits} new commit${mv.commits === 1 ? "" : "s"} since the last page (${mv.from.slice(0, 8)} → ${mv.to.slice(0, 8)}).`, `上一頁之後有 ${mv.commits} 個新 commit（${mv.from.slice(0, 8)} → ${mv.to.slice(0, 8)}）。`)
        : T(`The branch was rewritten since the last page (${mv.from.slice(0, 8)} → ${mv.to.slice(0, 8)}).`, `上一頁之後分支被改寫了（${mv.from.slice(0, 8)} → ${mv.to.slice(0, 8)}）。`)) : null,
      // a directory: where it is pinned (its citations open that commit, it never moves), and whether it is private
      kind === "dir" && r.dir ? pill({ "data-dir-pin": r.dir.sha, title: T(`Read at ${r.dir.ref}, pinned at commit ${r.dir.sha}`, `讀的是 ${r.dir.ref}，固定在 commit ${r.dir.sha}`) }, T(`Pinned at ${String(r.dir.sha).slice(0, 8)} · ${r.dir.files} files`, `固定在 ${String(r.dir.sha).slice(0, 8)} · ${r.dir.files} 個檔案`), r.dir.private ? T(" · private", " · 私人") : "") : null,
      // a document: its version (the head is its sha256), what it is and its size; a newer version since the last page
      kind === "doc" && r.doc ? pill({ "data-doc-version": r.doc.n, title: T(`sha256 ${r.doc.sha256} · uploaded ${String(r.doc.at || "").slice(0, 16).replace("T", " ")}`, `sha256 ${r.doc.sha256} · 上傳於 ${String(r.doc.at || "").slice(0, 16).replace("T", " ")}`) },
        T(`Version ${r.doc.n} of ${r.doc.versions?.length || 1} · ${docType(r.doc.type)} · ${docSize(r.doc.bytes)}`, `第 ${r.doc.n} 版，共 ${r.doc.versions?.length || 1} 版 · ${docType(r.doc.type)} · ${docSize(r.doc.bytes)}`), r.doc.pages ? T(` · ${r.doc.pages} pages`, ` · ${r.doc.pages} 頁`) : "") : null,
      kind === "doc" && r.doc?.newer ? pill({ class: "warn", "data-doc-newer": "", title: `sha256 ${r.doc.newer.from.slice(0, 12)} → ${r.doc.newer.to.slice(0, 12)}` }, T(`Version ${r.doc.n} is newer than the last page`, `第 ${r.doc.n} 版比上一頁新`)) : null,
      ds ? pill({ "data-room-diffstat": "" }, h("b", { class: "add" }, `+${ds.added}`), " ", h("b", { class: "del" }, `−${ds.removed}`), T(` · ${ds.files} file${ds.files === 1 ? "" : "s"}`, ` · ${ds.files} 個檔案`)) : null,
      // who the tutor is and how independent it is from the author (another vendor, another model of the same vendor, or the same model)
      // a room that takes turns: the pill is the tutor picker (this room's pick, Studio's default, or Automatic)
      r.open && !r.snapshot && !readOnly() ? tutorButton(r) : offer?.independence ? pill({ class: offer.independence.level === "same" ? "warn" : "", "data-independence": offer.independence.level }, T(`Tutor: ${offer.provider} · ${offer.model ?? "default model"} — ${offer.independence.en}`, `導師：${offer.provider} · ${offer.model ?? "預設模型"}：${offer.independence.zh}`)) : null),
    RR.tutorMenu === id && r.open && !r.snapshot ? tutorMenu(r) : null,
    kind === "pr" && !r.snapshot ? h("button", { type: "button", class: "rr-back", "data-room-check": id, disabled: PR.checking.has(id) || r.checking || null, onclick: () => checkNow(id) }, PR.checking.has(id) || r.checking ? T("Reading GitHub…", "正在讀取 GitHub…") : T("Check for new commits", "檢查新的 commit")) : null,
    kind === "pr" && /^https:\/\/github\.com\//.test(r.subject?.url || "") ? h("a", { class: "rr-back", href: r.subject.url, target: "_blank", rel: "noopener noreferrer", "data-room-github": "" }, T("Open on GitHub", "在 GitHub 開啟")) : null,
    kind === "dir" && r.dir?.sha && /^[\w.-]+\/[\w.-]+$/.test(r.dir.repository || "") ? h("a", { class: "rr-back", href: `https://github.com/${r.dir.repository}/tree/${r.dir.sha}${r.dir.path ? `/${r.dir.path.split("/").map(encodeURIComponent).join("/")}` : ""}`, target: "_blank", rel: "noopener noreferrer", "data-room-github": "" }, T("Open on GitHub", "在 GitHub 開啟")) : null,
    // the Library: save the room (any time; an ended room is saved by Studio), or, in a saved room, its versions
    r.snapshot ? h("span", { class: "rr-pill", "data-room-snapshot": `${r.snapshot.artifact}@${r.snapshot.n}`, title: r.snapshot.reason || "" }, T(`Saved ${String(r.snapshot.savedAt || "").slice(0, 16).replace("T", " ")} · read-only`, `存於 ${String(r.snapshot.savedAt || "").slice(0, 16).replace("T", " ")} · 唯讀`)) : null,
    r.snapshot && r.snapshot.versions?.length > 1 ? h("span", { class: "rr-vers", role: "group", "aria-label": T("Saved versions", "存過的版本") }, r.snapshot.versions.map((v) => h("a", { class: "rr-ver", href: `#/room/lib:${r.snapshot.artifact}@${v.n}`, "data-snapshot-version": v.n, "aria-current": v.n === r.snapshot.n ? "page" : null }, `v${v.n}`))) : null,
    r.library && !r.snapshot ? h("a", { class: "rr-back", href: `#/room/lib:${r.library.artifact}`, "data-room-library": r.library.artifact }, T(`Library v${r.library.versions.at(-1)?.n}`, `成品庫 v${r.library.versions.at(-1)?.n}`)) : null,
    // the captain's "Got it", when a Mission uses this room (public/review-mission.js)
    window.crewRoomMission?.button(r),
    // 封存: the room stays whole and keeps working; this only moves it on the room list
    !r.snapshot && r.archived ? pill({ "data-room-archived": "" }, T("Archived", "已封存")) : null,
    !r.snapshot ? archiveBtn({ id, zone: r.archived ? "archived" : null }) : null,
    // "Explain with": the built-in tutor or one of the captain's own skills (public/review-explain.js), at the header's right end
    !r.snapshot ? window.crewRoomExplain?.picker(r) : null,
    // Firstmate opens over the room as a sheet, never a column beside the board
    h("button", { type: "button", class: "rr-back", "data-room-firstmate": "", "aria-label": T("Firstmate (over the room)", "Firstmate（疊在審查室上）"), onclick: () => (document.body.classList.contains("chat-closed") ? document.getElementById("chatFab") : document.getElementById("chatClose"))?.click() }, ic("msg"), h("span", {}, "Firstmate")));
}
const onList = () => S.route?.name === "room" && !S.route.arg;
/** the list read again. Only the rows are drawn again when they are there (public/list-tools.js ltItems): the search box stays the
 *  same element, a composition in it unbroken */
function readList() { if (!RR.list) return; RR.list.fresh = true; api("/api/review-room").then((j) => { RR.list = { rooms: j.rooms || [], settings: j.settings || null, tutors: j.tutors || [], providers: j.providers || [], fresh: true }; if (!onList()) return;
  const list = document.querySelector('[data-lt="room"]'); if (!list?.ltItems || !RR.list.rooms.length) return render(); list.ltItems(RR.list.rooms); document.querySelector("[data-room-list]")?.setAttribute("data-room-list", RR.list.rooms.length); }).catch(() => {}); }
/** the room list's zones, in order (src/domain/review-room.ts ROOM_ZONES decides which one a room is in) */
const ZONES = [["waiting", "Waiting for me", "等我看"], ["reviewing", "In review", "審查中"], ["concluded", "Concluded", "已結論"], ["archived", "Archived", "封存"]];
/** a row's archive or restore button: the captain, on this Mac (a phone reads the list) */
function archiveBtn(x) { if (readOnly()) return null; const off = x.zone === "archived";
  return h("button", { type: "button", class: "rr-back rr-rowact", [off ? "data-room-restore" : "data-room-archive"]: x.id, disabled: RR.posting.has(`${x.id}/archive`), onclick: () => setArchived(x.id, !off) }, off ? T("Restore", "還原") : T("Archive", "封存")); }
async function setArchived(id, on) { RR.posting.add(`${id}/archive`); rerender();
  try { const out = await postJ(`/api/review-room/${enc(id)}/archive`, { archived: on });
    // restoring in the room is not arriving: the captain was never shown this plan, so nothing paid starts by itself ("Teach me" still does)
    if (out?.view?.card) RR.rooms.set(id, out.view);
    if (RR.list) { const x = RR.list.rooms.find((y) => y.id === id); if (x && out?.zone) x.zone = out.zone; RR.list.err = null; if (onList()) readList(); else RR.list.fresh = false; } }
  catch (e) { if (onRoom(id)) RR.err.set(id, e.message); else if (RR.list) RR.list.err = e.message; }
  finally { RR.posting.delete(`${id}/archive`); rerender(); } }
/** a row's counts as the list reads them: the room's page versions, its questions, an old whiteboard kept */
const roomCounts = (x) => { const v = Number(x.versions) || 0, q = Number(x.questions) || 0, ob = x.oldBoard?.turns || 0;
  return [T(`${v} version${v === 1 ? "" : "s"}`, `${v} 個版本`), q ? T(`${q} question${q === 1 ? "" : "s"}`, `${q} 個問題`) : null, ob ? T(`old whiteboard (${ob} turn${ob === 1 ? "" : "s"})`, `舊白板（${ob} 個回合）`) : null].filter(Boolean).join(" · "); };
const roomRow = (x, mark = (t) => t) => h("li", { "data-room-row": x.id },
  h("a", { href: `#/room/${enc(x.id)}`, "data-room-link": x.id }, h("b", {}, mark(T(x.title, x.titleZh || x.title)))), " ",
  h("span", { class: `rr-pill${x.open ? " ok" : ""}` }, x.running ? T("generating", "產生中") : x.open ? T("open", "開啟中") : T("read-only", "唯讀")),
  h("span", { class: "faint", "data-room-counts": "" }, ` · ${roomCounts(x)} · ${String(x.updatedAt || "").slice(0, 16).replace("T", " ")}`), archiveBtn(x));
/** a zone's rooms under their repositories, by name; rooms with none last. A repository's letter case does not split it */
function repoGroups(rooms, mark) { const by = new Map(); for (const x of rooms) { const k = String(x.repository || "").toLowerCase(); if (!by.has(k)) by.set(k, { name: x.repository, rooms: [] }); by.get(k).rooms.push(x); }
  return [...by.entries()].sort(([a], [b]) => !a - !b || a.localeCompare(b)).map(([k, g]) => h("div", { class: "rr-repo", "data-room-repo": k },
    h("h4", {}, g.name || T("No repository", "沒有儲存庫")), h("ul", { class: "rr-roomlist" }, g.rooms.map((x) => roomRow(x, mark))))); }
const zoneOf = (x) => x.zone || "reviewing";
const repoKey = (x) => String(x.repository || "").toLowerCase();
/** the rooms under the list toolbar (public/list-tools.js). Its search covers all four zones, 封存 included (it opens while
 *  filtering). Sorted by zone (the default), a page of rooms is drawn in its zones and repositories, each zone counting
 *  all its matching rooms; sorted by time, as one list */
function roomsList(rooms) {
  const zi = (x) => ZONES.findIndex(([id]) => id === zoneOf(x));
  return window.crewListTools.list({ id: "room", route: "room", title: T("review rooms", "審查室"), noun: ["review room", "審查室"], items: rooms,
    placeholder: T("Search every zone: title, repository, room…  or type zone:waiting", "搜尋所有區：標題、儲存庫、審查室…  也可以打 zone:等我看"),
    inputAttrs: { "data-room-search": "", "aria-label": T("Search the review rooms", "搜尋審查室") }, emptyAttrs: { "data-room-nomatch": "" },
    text: (x) => [x.title, x.titleZh, x.repository, x.id],
    facets: [{ key: "zone", name: T("Zone", "區"), value: zoneOf, show: (z) => { const r = ZONES.find(([id]) => id === z); return r ? T(r[1], r[2]) : z; } },
      { key: "repo", name: T("Repository", "儲存庫"), value: (x) => x.repository || null },
      { key: "state", name: T("State", "狀態"), value: (x) => (x.running ? "running" : x.open ? "open" : "readonly"), show: (k) => ({ running: T("a turn is running", "有一回合在跑"), open: T("open", "開啟中"), readonly: T("read-only", "唯讀") })[k] || k }],
    sorts: [{ key: "zone", label: T("By zone", "按區"), cmp: (a, b) => zi(a) - zi(b) || (!repoKey(a) - !repoKey(b)) || repoKey(a).localeCompare(repoKey(b)) || String(b.updatedAt).localeCompare(String(a.updatedAt)) },
      { key: "new", label: T("Newest first", "最新的在上"), cmp: (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) }],
    rows: (page, ctx) => {
      if (ctx.sort !== "zone") return h("div", { "data-room-zones": "" }, h("ul", { class: "rr-roomlist" }, page.map((x) => roomRow(x, ctx.mark))));
      const zones = ZONES.map(([id, en, zh]) => { const inPage = page.filter((x) => zoneOf(x) === id), all = ctx.matched.filter((x) => zoneOf(x) === id).length;
        // a zone with nothing in it says so, on the first page of the unfiltered list; otherwise only the zones this page holds
        if (!inPage.length && (ctx.filtered || ctx.page > 1 || all)) return null;
        const head = [T(en, zh), h("span", { class: "rr-zonecount" }, String(all))];
        const body = inPage.length ? repoGroups(inPage, ctx.mark) : h("p", { class: "faint" }, T("Nothing here.", "這裡沒有審查室。"));
        if (id !== "archived") return h("section", { class: "rr-zone", "data-room-zone": id }, h("h3", {}, head), body);
        return h("details", { class: "rr-zone", "data-room-zone": id, open: ctx.filtered || !!RR.listArchived, ontoggle: (e) => { if (!ctx.filtered) RR.listArchived = e.target.open; } }, h("summary", {}, h("h3", {}, head)), body); });
      return h("div", { "data-room-zones": "" }, zones);
    } });
}
/** a room from before: its whiteboard turns stay on disk; Studio no longer draws them, and offers the whole record as a file
 *  (on this Mac only: a paired phone reads the notice, never the file) */
function oldBoard(r) {
  const ob = r.oldBoard; if (!ob || (!ob.turns && !ob.items)) return null; const turns = ob.turns || 0;
  const href = r.snapshot ? r.snapshot.url : `/api/review-room/${enc(r.card.id)}/export`;
  return h("div", { class: "rr-oldboard", role: "note", "data-old-board": turns },
    h("span", { class: "rr-oldboard-ic", "aria-hidden": "true" }, "▤"),
    h("div", {}, h("b", {}, r.snapshot ? T("A saved whiteboard", "存下來的舊白板") : T(`This room has ${turns} whiteboard turn${turns === 1 ? "" : "s"} from before`, `這間審查室有 ${turns} 個舊白板回合`)),
      h("p", {}, r.snapshot ? T("Studio no longer shows the board. The saved snapshot is kept as it was: download it as a file.", "Studio 已經不再顯示白板。存下來的快照原封不動保留，可以下載成檔案。")
        : T("Studio no longer shows the board: baton explains the room instead. Nothing was deleted; the old turns and drawings are in the room's record.", "Studio 已經不再顯示白板，改由 baton 說明這間審查室。什麼都沒刪：舊的回合和圖都還在房間的紀錄裡。"),
        readOnly() ? h("span", { class: "faint", "data-old-board-desktop": "" }, " ", T("The file downloads on the Mac running Studio.", "檔案要在執行 Studio 的 Mac 上下載。")) : null)),
    readOnly() ? null : h("a", { class: "btn sm", href, download: `${r.card.id.replace(/^lib:/, "")}.json`, "data-old-board-download": "" }, ic("down"), " ", T("Download the old board (JSON)", "下載舊白板（JSON）")));
}
/** a Library save of a room's pages: each version as saved (its skill, head and model); the pages are read in the room */
function savedPages(r) {
  const sp = r.snapshot?.pages; if (!sp) return null; const room = r.snapshot.room;
  return h("section", { class: "card x-pad rr-saved", "data-saved-pages": sp.length },
    h("h2", {}, T(`${sp.length} page version${sp.length === 1 ? "" : "s"} saved`, `存了 ${sp.length} 個頁面版本`)),
    Array.isArray(r.snapshot.integrity) && r.snapshot.integrity.length ? h("p", { class: "rr-err", role: "alert", "data-saved-integrity": "bad" }, T("These files changed since they were saved.", "這些檔案存下來之後被改過。")) : null,
    r.snapshot.old?.turns ? h("p", { class: "faint", "data-saved-oldboard": r.snapshot.old.turns }, T(`The room also had an old whiteboard: ${r.snapshot.old.turns} turn${r.snapshot.old.turns === 1 ? "" : "s"}.`, `這間審查室還有舊白板：${r.snapshot.old.turns} 個回合。`)) : null,
    h("ol", { class: "rr-saved-list" }, sp.map((v) => h("li", { "data-saved-page": v.n },
      h("b", {}, `v${v.n}`), " ", v.skill?.id === "studio-baton" ? T("baton (built in)", "baton（內建）") : (v.skill?.name || ""),
      h("span", { class: "faint" }, ` · ${String(v.at || "").slice(0, 16).replace("T", " ")}${v.head ? ` · ${String(v.head).slice(0, 8)}` : ""}${v.model ? ` · ${v.model}` : ""}`),
      v.summary ? h("div", { class: "faint" }, v.summary) : null,
      // the version as saved, as a file (on this Mac only); a file changed since the save is refused, nothing saved
      readOnly() ? null : h("button", { type: "button", class: "btn sm rr-saved-dl", "data-saved-download": v.n, "aria-label": T(`Download v${v.n}`, `下載 v${v.n}`),
        onclick: async (e) => { const b = e.currentTarget, li = b.closest("li"); li?.querySelector("[data-saved-dl-error]")?.remove();
          const err = await window.crewPageDownload?.(`/api/review-room/library/${enc(r.snapshot.artifact)}/${r.snapshot.n}/page/${v.n}/download`, b);
          if (err && li) li.append(h("p", { class: "rr-err", role: "alert", "data-saved-dl-error": v.n }, err)); } },
        ic("down"), " ", T("Download", "下載"))))),
    readOnly() ? h("p", { class: "faint", "data-saved-dl-desktop": "" }, T("Page files download on the Mac running Studio.", "頁面檔案要在執行 Studio 的 Mac 上下載。")) : null,
    room ? h("a", { class: "btn sm", href: `#/room/${enc(room)}`, "data-saved-open-room": room }, T("Read the pages in the review room", "到審查室看這些頁面")) : null);
}
routes.room = (arg) => {
  if (!arg) { if (!RR.list) { RR.list = { rooms: [], loading: true }; api("/api/review-room").then((j) => { RR.list = { rooms: j.rooms || [], settings: j.settings || null, tutors: j.tutors || [], providers: j.providers || [] }; }).catch((e) => { RR.list = { rooms: [], error: e.message }; }).finally(() => { if (onList()) render(); }); }
    else if (!RR.list.loading && !RR.list.fresh) readList();
    const rooms = RR.list.rooms || [];
    return page(T("Review room", "審查室"), T("Open a review room from a merge card, from a Task whose branch passed Studio's review, paste a pull request's URL or a GitHub directory's, or upload a proposal document.", "可以從合併卡、從通過 Studio 審查的任務分支開啟審查室，貼上 pull request 或 GitHub 目錄的網址，或上傳一份提案文件。"),
      h("section", { class: "card x-pad", "data-room-list": rooms.length, "data-room-list-loading": RR.list.loading ? "" : null }, h("h2", {}, T("Your review rooms", "你的審查室")),
        RR.list.loading ? h("p", { class: "faint" }, T("Loading…", "載入中…")) : rooms.length ? [
          RR.list.err ? h("p", { class: "rr-err", role: "alert", "data-room-list-err": "" }, RR.list.err) : null, roomsList(rooms)] : h("p", { class: "faint" }, T("No review room yet.", "還沒有審查室。"))),
      h("section", { class: "card x-pad", "data-review-home": "" }, prBox("home", null), tutorDefault()), readOnly() ? null : docBox()); }
  const r = RR.rooms.get(arg);
  if (!r) { load(arg, true); return page(T("Review room", "審查室"), "", h("div", { class: "card x-pad faint" }, T("Loading…", "載入中…"))); }
  if (r.error) return page(T("Review room", "審查室"), "", h("div", { class: "card x-pad rr-err", "data-room-error": "" }, r.error));
  const err = RR.err.get(arg), XP = window.crewRoomExplain;
  // a saved snapshot: read only, its pages listed (or an old board offered as its file)
  if (r.snapshot) return h("div", { class: "rr-room rx-room", "data-review-room": r.card.id }, header(r), savedPages(r), oldBoard(r));
  XP?.ensure(arg);
  const note = RR.note.get(arg);
  return h("div", { class: "rr-room rx-room", "data-review-room": r.card.id }, header(r), window.crewRoomMission?.note(r), oldBoard(r),
    note ? h("p", { class: "rr-paste-offer", "data-doc-added": "" }, note, " ", h("button", { type: "button", class: "btn sm", onclick: () => { RR.note.delete(arg); rerender(); } }, T("OK", "知道了"))) : null,
    err ? h("p", { class: "rr-err", role: "alert", "data-room-err": "" }, err) : null,
    XP ? XP.view(r) : h("div", { class: "card x-pad faint" }, T("Loading…", "載入中…")));
};
routes.room.focus = (arg) => (arg && RR.rooms.has(arg) && !RR.rooms.get(arg).error ? "room" : null);
window.crewReviewRoomData = (id) => RR.rooms.get(id) || null;
// the header's tutor picker closes on Escape, its button taking the focus back (Studio's default's too)
addEventListener("keydown", (e) => { if (e.key !== "Escape" || S.route?.name !== "room") return;
  // Studio's default, on the room list: its picker closes the same way
  if (!S.route.arg && PK.open.has("default")) { PK.open.delete("default"); PK.more.delete("default"); e.preventDefault(); rerenderAny(); requestAnimationFrame(() => document.querySelector("[data-tutor-default-open]")?.focus({ preventScroll: true })); return; }
  if (!S.route.arg || RR.tutorMenu !== S.route.arg) return;
  const back = ANCHOR(RR.tutorAt); RR.tutorMenu = null; RR.tutorAt = null; PK.more.clear(); e.preventDefault(); rerender(); requestAnimationFrame(() => document.querySelector(back)?.focus({ preventScroll: true })); });
// back in any live room (the room list, a link): read it again as an arrival (?open=1), so a head that moved since is seen
addEventListener("hashchange", () => { if (RR.list && !(S.route?.name === "room" && !S.route.arg)) RR.list.fresh = false;
  const id = S.route?.name === "room" ? S.route.arg : null, r = id && RR.rooms.get(id); if (r && !r.snapshot && !r.error) load(id, r.running == null); });
})();
// The splitter between the room's main area and its right-hand pane (the board's conversation, the skill's chat): dragged, or
// focused and moved with the arrow keys (Shift for bigger steps, Home and End for the bounds); a double-click or Enter goes back
// to the default width. The width is kept per view on this browser (localStorage) as a property on the page's root, so a redraw
// of the room keeps it; the CSS clamps it again to the room's width (review-room.css .rr-split).
// The separator's value is the main area's width (the panel before it): ← lowers it and widens the pane.
(() => {
const MIN = { explain: 320 }, MAX = 720, STEP = 16, root = document.documentElement;
const keepOf = () => 0;
const key = (v) => `crew.roomPane.${v}`, prop = (v) => `--rr-pane-${v}`;
const read = (v) => { try { const n = Number(localStorage.getItem(key(v))); return n > 0 ? n : null; } catch { return null; } };
const keep = (v, n) => { try { if (n == null) localStorage.removeItem(key(v)); else localStorage.setItem(key(v), String(n)); } catch {} };
const apply = (v, n) => { if (n == null) root.style.removeProperty(prop(v)); else root.style.setProperty(prop(v), `${n}px`); };
for (const v of Object.keys(MIN)) apply(v, read(v));
const box = () => document.querySelector(".rx-body");
const paneOf = (v) => box(v)?.querySelector(":scope > .rx-chat");
const mainOf = (v) => box(v)?.querySelector(":scope > .rx-stage");
const bounds = (v) => { const w = box(v)?.clientWidth || innerWidth; return [MIN[v], Math.max(MIN[v], Math.min(MAX, Math.floor(w * 0.55), keepOf(v) ? w - keepOf(v) : Infinity))]; };
const width = (v) => Math.round(paneOf(v)?.getBoundingClientRect().width || 0);
/** the pane's width when it is not on the page: the captain's, else the CSS default (review-room.css) */
const guess = (v) => read(v) ?? Math.round(Math.min(560, Math.max(360, innerWidth * 0.32)));
function sync(el) { const v = el.dataset.paneSplit, [lo, hi] = bounds(v), m = Math.round(mainOf(v)?.getBoundingClientRect().width || 0), all = m + width(v);
  el.setAttribute("aria-valuemin", String(all - hi)); el.setAttribute("aria-valuemax", String(all - lo)); el.setAttribute("aria-valuenow", String(m)); }
/** the pane's width, within its bounds (null: back to the default); kept unless a drag is still moving it */
function set(v, n, save = true) { const [lo, hi] = bounds(v), w = n == null ? null : Math.round(Math.min(hi, Math.max(lo, n))); apply(v, w);
  requestAnimationFrame(() => document.querySelectorAll(`[data-pane-split="${v}"]`).forEach(sync));
  if (save) keep(v, w); }
let drag = null;
// the grab's offset from the pane's edge, so the pane never jumps when the splitter is taken
function down(e) { if (e.button !== 0) return; e.preventDefault(); const el = e.currentTarget, v = el.dataset.paneSplit, b = box(v)?.getBoundingClientRect();
  drag = { v, off: b ? width(v) - (b.right - e.clientX) : 0, n: null }; el.classList.add("drag"); root.classList.add("rr-splitting"); el.focus({ preventScroll: true }); }
addEventListener("pointermove", (e) => { if (!drag) return; const b = box(drag.v)?.getBoundingClientRect(); if (b) { drag.n = b.right - e.clientX + drag.off; set(drag.v, drag.n, false); } });
const up = () => { if (!drag) return; const { v, n } = drag; drag = null; root.classList.remove("rr-splitting"); document.querySelectorAll(`[data-pane-split="${v}"]`).forEach((x) => x.classList.remove("drag")); if (n != null) set(v, n); };
addEventListener("resize", () => requestAnimationFrame(() => document.querySelectorAll("[data-pane-split]").forEach(sync)));
addEventListener("pointerup", up); addEventListener("pointercancel", up); addEventListener("blur", up);
function keydown(e) { const v = e.currentTarget.dataset.paneSplit, cur = width(v), d = e.shiftKey ? STEP * 4 : STEP, [lo, hi] = bounds(v);
  const n = { ArrowLeft: cur + d, ArrowRight: cur - d, Home: hi, End: lo }[e.key];
  if (n != null) { e.preventDefault(); set(v, n); } else if (e.key === "Enter") { e.preventDefault(); set(v, null); } }
/** the splitter between the output and the chat */
function handle(v) {
  const el = h("div", { class: "rr-split", role: "separator", tabindex: "0", "aria-orientation": "vertical", "data-pane-split": v,
    "aria-label": T("Resize the output and the chat", "調整產出和問答欄的寬度"),
    title: T("Drag, or use ← →, to resize · double-click to reset", "拖拉或用 ← → 調整寬度 · 雙擊回到預設"),
    onpointerdown: down, onkeydown: keydown, ondblclick: () => set(v, null) });
  // a redraw of the room replaces the splitter: one that had the keyboard (or a drag) keeps it
  const had = document.activeElement?.dataset?.paneSplit === v;
  if (drag?.v === v) el.classList.add("drag");
  if (had) { queueMicrotask(() => { if (el.isConnected) el.focus({ preventScroll: true }); }); requestAnimationFrame(() => { if (el.isConnected && document.activeElement !== el && (document.activeElement === document.body || !document.activeElement || document.activeElement.closest?.(".rx-stage"))) el.focus({ preventScroll: true }); }); }
  requestAnimationFrame(() => sync(el));
  return el;
}
window.crewRoomPane = { handle, set, width, guess };
})();
