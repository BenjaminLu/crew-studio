// The review room's Mission (docs/units/missions.md, "In the room"): the link back to the Mission the captain came from, and
// "Got it", their own judgement of the room's subject. GET /api/missions/rooms/<room> says which materials are bound to the
// room; "Got it" reads pressed only when every one of them is marked, and one click marks, or takes back, all of them. Nothing
// here sets a mark without that click. The address names the Mission (#/room/<id>?mission=M-01), so a reload keeps it; from
// anywhere else it is the first active one. Each part sits in a slot of its own in the room (public/review-room.js), and only a
// slot whose content changed is drawn again: an answer never redraws the room under a question being typed.
(() => {
const RM = new Map();
const enc = encodeURIComponent, said = (t) => window.crewMissions?.said?.(t) ?? String(t ?? "");
const stOf = (id) => { let s = RM.get(id); if (!s) RM.set(id, s = { missions: null, err: null, readErr: null, busy: false, pick: null, seq: 0, reading: false }); return s; };
const current = () => (S.route?.name === "room" && S.route.arg && !S.route.arg.startsWith("lib:") ? S.route.arg : null);
const readOnly = () => !!window.crewRemote?.token?.() || !!window.crewMissions?.phone?.();
async function call(url, body) {
  const r = await fetch(url, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok || j.error) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status });
  return j;
}
/** what the room is bound to, read again; an answer older than a click is dropped. A failed read keeps what was known */
async function read(id) {
  const st = stOf(id), n = ++st.seq; st.reading = true;
  let got = null, err = null; try { const j = await call(`/api/missions/rooms/${enc(id)}`); got = Array.isArray(j.missions) ? j.missions : []; } catch (e) { err = e; }
  if (st.seq !== n) return; st.reading = false;
  if (got) { st.missions = got; st.readErr = null; } else if (err.status === 404) st.missions ??= []; else st.readErr = err.message;
  paint(id);
}
const marked = (st) => !!st.missions?.length && st.missions.every((m) => m.material?.understood);
/** the Mission the address names, else the one already shown here (its status may have changed meanwhile), else the first: active ones come first */
function missionOf(id, st) {
  const by = (x) => x && st.missions?.find((m) => m.id === x), m = (current() === id && by(S.route.query?.get("mission"))) || by(st.pick) || st.missions?.[0] || null;
  st.pick = m?.id ?? null; return m;
}
/** the captain's click: marks the rest, or takes all back. The button changes once Studio has kept it */
async function toggle(id) {
  const st = stOf(id); if (st.busy || !st.missions?.length) return;
  const on = !marked(st); st.seq++; st.reading = false; st.busy = true; st.err = null; paint(id);
  try { await call(`/api/missions/rooms/${enc(id)}/understood`, { on }); const at = new Date().toISOString();
    if (st.missions) st.missions = st.missions.map((m) => ({ ...m, material: { ...m.material, understood: on ? m.material?.understood ?? { at, head: null } : null } })); }
  catch (e) { st.err = { on, why: e.status === 404 ? T("No Mission uses this room any more.", "已經沒有任務目標使用這間審查室。") : said(e.message) }; }
  st.busy = false; paint(id); if (on && !st.err && current() === id) firework();
  read(id); // also after a refusal: some of several Missions may have been written
}
/** one burst over the button, on the page itself so that a redraw of the room does not cut it; none under reduced motion */
function firework() {
  const b = document.querySelector("button[data-room-understood]")?.getBoundingClientRect(); if (!b?.width || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const el = h("i", { class: "rr-firework", "data-room-firework": "", "aria-hidden": "true", style: `left:${b.left + b.width / 2}px;top:${b.top + b.height / 2}px` }), off = () => el.remove();
  el.addEventListener("animationend", off); setTimeout(off, 1000); document.body.append(el);
}

// ---------- the slots ----------
const crumbOf = (id, st) => { const m = missionOf(id, st); if (!m) return [];
  return [h("a", { class: "rr-mission", href: `#/mission/${enc(m.id)}`, "data-room-mission": m.id, title: `${T("Back to the Mission", "回到任務目標")}: ${m.title}` }, m.emoji ? `${m.emoji} ` : null, m.title), h("span", { class: "rr-msep" }, " › ")]; };
function buttonOf(id, st) {
  if (!st.missions?.length) return [];
  const on = marked(st), some = st.missions.filter((m) => m.material?.understood).length, all = st.missions.length, word = T("Got it", "我懂了");
  const part = !on && some ? T(`Marked on ${some} of the ${all} materials that open this room. Click to mark the rest.`, `開這間審查室的 ${all} 份資料中有 ${some} 份已標記，點一下標記其餘的。`) : null;
  if (readOnly()) return [h("span", { class: `rr-pill${on ? " ok" : ""}`, "data-room-understood": on ? "on" : "off" }, on ? T("✓ Got it", "✓ 懂了") : T("Not clear yet", "還沒懂"))];
  return [h("button", { type: "button", class: "rr-back rr-got", "data-room-understood": id, "aria-pressed": String(on), "aria-busy": st.busy ? "true" : null,
    title: part || (on ? T("You understood this. Click to take it back.", "你已經懂了，點一下取消。") : T("Click when you understand this. Its Mission shows it.", "懂了就點一下，任務目標會顯示。")), onclick: () => toggle(id) }, on ? icon("check", "ic sm") : null, word)];
}
function noteOf(id, st) {
  const line = (text, attrs) => h("p", { class: "rr-err", role: "alert", ...attrs }, text);
  return [st.err ? line(`${st.err.on ? T("“Got it” was not saved", "「我懂了」沒有存到") : T("“Got it” was not taken back", "「我懂了」沒有取消")}${T(": ", "：")}${st.err.why}`, { "data-room-understood-error": "" }) : null,
    st.readErr && !st.missions ? line(`${T("Studio could not read which Mission uses this room", "Studio 讀不到這間審查室屬於哪個任務目標")}${T(": ", "：")}${said(st.readErr)}`, { "data-room-mission-error": "" }) : null,
    window.crewRoomExplain?.state?.(id)?.first?.missing === true ? h("p", { class: "rr-paste-offer", role: "note", "data-room-first-missing": "" }, T("The Mission's default skill is gone from the library, so this room uses Studio's default.", "任務目標預設的 skill 已經不在技能庫，這間審查室改用 Studio 的預設。")) : null].filter(Boolean);
}
/** the header's way back where no Task of the captain's made the room: its Mission, else the rooms */
const backOf = (id, st) => { const m = missionOf(id, st), to = m ? `${T("Back to the Mission", "回到任務目標")}: ${m.title}` : T("Back to the rooms", "回到審查室列表");
  return [h("a", { class: "rr-back", href: m ? `#/mission/${enc(m.id)}` : "#/room", "data-room-back": m?.id ?? "", title: to, "aria-label": to }, icon("roomback", "rr-ic"), h("span", {}, m ? T("Mission", "任務目標") : T("Rooms", "審查室")))]; };
const SLOTS = { back: backOf, crumb: crumbOf, button: buttonOf, note: noteOf };
/** a link or button that had the keyboard keeps it when it is drawn again */
function keepFocus(kids) {
  const a = document.activeElement, key = ["data-room-back", "data-room-mission", "data-room-understood"].find((k) => a?.hasAttribute?.(k)), el = key && kids.find((x) => x.hasAttribute(key) && x.tagName === a.tagName);
  if (el) queueMicrotask(() => { if (el.isConnected && (document.activeElement === document.body || !document.activeElement)) el.focus({ preventScroll: true }); });
  return kids;
}
const fill = (id, name) => { const kids = SLOTS[name](id, stOf(id)); return { kids, sig: kids.map((x) => x.outerHTML).join("") }; };
function slot(r, name) {
  const id = r.card.id, st = stOf(id); if (r.snapshot) return null;
  if (st.missions === null && !st.reading && !st.readErr) read(id);
  const { kids, sig } = fill(id, name), el = h("span", { class: "rr-mslot", "data-mission-slot": name }, keepFocus(kids)); el.missionSig = sig; return el;
}
function paint(id = current()) {
  if (!id || current() !== id) return;
  for (const el of document.querySelectorAll(`[data-review-room="${CSS.escape(id)}"] [data-mission-slot]`)) {
    const { kids, sig } = fill(id, el.dataset.missionSlot); if (sig === el.missionSig) continue;
    keepFocus(kids); el.replaceChildren(...kids); el.missionSig = sig; }
}

// a Mission may have changed while the captain was elsewhere: what a room knew and said is dropped once they leave it
addEventListener("hashchange", () => setTimeout(() => { const id = current(); for (const [k, st] of RM) if (k !== id) Object.assign(st, { missions: null, err: null, readErr: null, pick: null }); if (id && !stOf(id).reading && !stOf(id).busy) read(id); }, 0));
const again = () => { const id = current(); if (id && !stOf(id).busy) read(id); };
addEventListener("crew:live", again); document.addEventListener("visibilitychange", () => { if (!document.hidden) again(); });
window.crewRoomMission = { back: (r) => slot(r, "back"), crumb: (r) => slot(r, "crumb"), button: (r) => slot(r, "button"), note: (r) => slot(r, "note"), paint };
})();
