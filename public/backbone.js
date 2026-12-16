// The backbone sidebar (docs/units/backbone-nav.md, the Mission-centred design §5.2): Missions with its section (each
// Mission and + New Mission), then the pages that follow work (Unfiled, Pull requests, Review room, Terminals, and the
// Inbox only while it holds open cards), then Settings. Firstmate opens from the floating button (#chatFab) on every page,
// so it has no item. Board, Tasks, Library and Peers left the sidebar; Workflows,
// Crew, Skills, Projects and Doctor live in Settings. Every one of their routes and links still works. Everything else is
// a lab: hidden from the sidebar unless "Show labs" is on (Settings, or ?labs=1). A labs link without the flag shows a
// small roadmap panel instead of a 404. Loaded last, so every module has registered its routes.
(() => {
// Missions: Studio opens here (public/missions.js); its sidebar section sits right under the item
const MISSIONS = ["missions", "flag", "Missions", "任務目標"];
const WORK = [["unfiled", "box", "Unfiled", "未歸檔"], ["prs", "pr", "Pull requests", "Pull requests"], ["room", "monitor", "Review room", "審查室"],
  ["terminals", "terminal", "Terminals", "終端機"], ["inbox", "inbox", "Inbox", "收件匣"]];
const SETTINGS = ["settings", "gear", "Settings", "設定"];
const BACKBONE = [MISSIONS, ...WORK, SETTINGS];
// items that left the sidebar (index.html and older modules still add some): hidden, never moved into labs
const OFF = ["firstmate", "board", "runs", "library", "lan", "crew", "workflows", "skills", "projects", "doctor", "activity", "workflow"];
// planned work, by milestone: these routes are labs
const ROADMAP = [
  { id: "skins", routes: ["skins"], m: "M4/M5", en: "Skins: a sandboxed, read-only face over Studio (Voyage, Terminal).", tw: "外觀：在 Studio 之上的沙箱唯讀介面（Voyage、Terminal）。" },
  { id: "improve", routes: ["improve", "retro", "edit", "skill"], m: "M6", en: "Improve and retro: skill edits from chat, replay evals, retro proposals.", tw: "改進與回顧：從對話改 skill、重播評測、回顧提案。" },
  { id: "packs", routes: ["packs", "pack-draft", "pack"], m: "M7", en: "Domain packs and pack genesis: a new way of working, authored as a workflow.", tw: "領域套件與套件生成：用流程來撰寫新的工作方式。" },
  { id: "fileorg", routes: ["fileorg"], m: "M7", en: "File organization: a dry-run plan, review, apply with an undo log.", tw: "檔案整理：試跑計畫、審閱、帶復原紀錄地套用。" },
  { id: "docs", routes: ["docs", "doc"], m: "M8", en: "Documents: draft, annotate, revise, export (md, html, docx, pdf).", tw: "文件：草稿、標註、修訂、匯出（md、html、docx、pdf）。" },
  { id: "changes", routes: ["changes", "change", "gates"], m: "M3/gates", en: "Changes and the gates page: moving into Tasks and the workflow editor.", tw: "變更與閘門頁：正併入「任務」和流程編輯器。" },
  { id: "remote", routes: ["remote"], m: "M2.5", en: "Phone pairing: Studio on your phone over Wi-Fi or Tailscale.", tw: "手機配對：透過 Wi-Fi 或 Tailscale 在手機上用 Studio。" },
];
const LABS = new Map(ROADMAP.flatMap((r) => r.routes.map((x) => [x, r])));
// a page off the sidebar lights the item it now lives under: Firstmate, Board, Tasks and Library under Missions; Workflows,
// Crew, Skills, Projects and Doctor under Settings
const OWNED = { mission: "missions", firstmate: "missions", board: "missions", runs: "missions", run: "missions", review: "missions", compare: "missions", library: "missions", artifact: "missions",
  workflows: "settings", workflow: "settings", flow: "settings", crew: "settings", team: "settings", activity: "settings", task: "settings", event: "settings",
  skills: "settings", projects: "settings", project: "settings", doctor: "settings", roadmap: "settings" };
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} } };
if (/[?&]labs=1\b/.test(location.search)) store.set("crew.labs", "1");
const labsOn = () => store.get("crew.labs") === "1";
window.crewLabs = labsOn;

// ---------- the sidebar ----------
const nav = $(".nav");
// counts: Pull requests (rows waiting on an approval or ready to merge, public/prs.js), Unfiled (public/missions.js)
const COUNT = { prs: ["count attn", "navPrs"], unfiled: ["count num", "navUnfiled"] };
const item = (view, ic, en, tw) => {
  let b = nav.querySelector(`.nav-item[data-view="${view}"]`);
  if (!b) { b = h("button", { class: "nav-item", "data-view": view, "data-tip": T(en, tw), id: view === "settings" ? "navSettings" : null }, icon(ic), h("span", { class: "nl" }, T(en, tw)),
    COUNT[view] ? h("span", { class: COUNT[view][0], id: COUNT[view][1], hidden: true }) : null); b.addEventListener("click", () => { location.hash = `#/${view}`; }); }
  else { b.dataset.tip = T(en, tw); const nl = b.querySelector(".nl"); if (nl) nl.textContent = T(en, tw); }
  b.dataset.backbone = "1"; return b;
};
const sep = () => h("div", { class: "nav-sep", role: "separator" });
const seps = [sep(), sep()];
const labsBody = h("div", { id: "navLabsBody", class: "nav-labs-body" });
const labsToggle = h("button", { type: "button", class: "nav-labs-h", "aria-controls": "navLabsBody", onclick: () => {
  store.set("crew.labsExpanded", labsToggle.getAttribute("aria-expanded") === "true" ? "0" : "1"); showLabs(false);
} }, T("Labs", "實驗中"));
const labsGroup = h("div", { class: "nav-labs", "data-labs": "1", hidden: true }, labsToggle, labsBody);
function showLabs(deepLink = true) {
  const active = LABS.has(S.route?.name);
  // Opening a deep link reveals its navigation, but never enables the Labs feature flag.
  labsGroup.hidden = !labsOn() && !active;
  const expanded = (deepLink && active) || store.get("crew.labsExpanded") === "1";
  labsToggle.setAttribute("aria-expanded", String(expanded)); labsBody.hidden = !expanded;
}
function arrange() {
  const [mis, ...work] = BACKBONE.map(([v, ic, en, tw]) => item(v, ic, en, tw)), gear = work.pop();
  const section = $(".side [data-missions-nav]");
  const others = [...nav.querySelectorAll(".nav-item")].filter((b) => !b.dataset.backbone);
  nav.replaceChildren(mis, ...(section ? [section] : []), seps[0], ...work, seps[1], gear, labsGroup);
  for (const b of others) { if (OFF.includes(b.dataset.view)) { b.hidden = true; labsGroup.after(b); continue; } b.dataset.lab = "1"; labsBody.append(b); }
  showLabs();
  // the Doctor's attention count rides on Settings, where the Doctor now lives
  const doc = document.getElementById("navDoctor"); if (doc && doc.parentElement !== gear) gear.append(doc);
}
arrange();
// a module that adds an item later lands in labs too; the observer stops watching while it rearranges, so it never re-triggers itself
const navObs = new MutationObserver((ms) => {
  if (!ms.some((m) => [...m.addedNodes].some((n) => n.classList?.contains("nav-item") && !n.dataset.backbone && !n.dataset.lab && !n.hidden))) return;
  navObs.disconnect(); try { arrange(); } finally { navObs.observe(nav, { childList: true, subtree: true }); }
});
navObs.observe(nav, { childList: true, subtree: true });
// every label follows the language switch: nothing is computed once at load
const relabel = () => { for (const [v, ic, en, tw] of BACKBONE) item(v, ic, en, tw); labsToggle.textContent = T("Labs", "實驗中"); };
relabel();
{ const prev = window.onLang; window.onLang = () => { prev?.(); relabel(); }; }

// sub-pages light their section
const mark = () => {
  showLabs();
  // #/library/skills is the Skills list (its older link): Settings, like #/skills
  const n = S.route?.name; const o = n === "library" && S.route?.arg === "skills" ? "settings" : OWNED[n] ?? (LABS.get(n)?.id || n);
  $$(".nav-item").forEach((b) => (b.dataset.view === o ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
};
addEventListener("hashchange", () => setTimeout(mark, 0));

// ---------- labs routes: the real page with the flag, a roadmap panel without ----------
const roadmapPanel = (name) => { const r = LABS.get(name);
  return h("div", { class: "page" }, h("div", { class: "card x-pad bb-roadmap", "data-roadmap-panel": name },
    h("div", { class: "x-row wrap" }, h("span", { class: "badge" }, h("span", { class: "d" }), T("planned", "規劃中")), h("b", {}, T("This is on the roadmap", "這在路線圖上")), h("span", { class: "faint" }, r ? r.m : "")),
    h("p", {}, r ? T(r.en, r.tw) : ""),
    h("div", { class: "actions" }, h("button", { class: "btn", onclick: () => { store.set("crew.labs", "1"); labsGroup.hidden = false; route(); } }, T("Show labs", "顯示實驗功能")), h("a", { class: "btn ghost", href: "#/roadmap" }, T("Roadmap", "路線圖"))))); };
for (const name of LABS.keys()) { const orig = routes[name]; routes[name] = (arg) => (labsOn() && orig ? orig(arg) : roadmapPanel(name)); }

// ---------- backbone pages this file owns until their units land ----------
const page = (title, sub, ...kids) => h("div", { class: "page" }, h("div", { class: "phead" }, h("div", {}, h("h1", {}, title), sub ? h("p", {}, sub) : null)), ...kids);
routes.firstmate = routes.firstmate || (() => page(T("Firstmate", "Firstmate"), T("Chat with firstmate and take over its session.", "和 firstmate 對話，接手它的 session。"),
  h("div", { class: "card x-pad" }, h("p", {}, T("The chat drives firstmate's main session: ask how things stand, say what you want done, approve its permission prompts.", "對話會驅動 firstmate 的主 session：問進度、交代要做的事、核准它的權限請求。")),
    h("div", { class: "actions" }, h("button", { class: "btn primary", id: "openChat", onclick: () => { document.body.classList.remove("chat-closed"); $("#chatIn")?.focus(); } }, icon("message", "ic sm"), T("Open the chat", "開啟對話"))))));
// the UI language: English, 繁體中文 or 简体中文, each named in its own script. setLang (app.js)
// stores the choice the same way it always has (localStorage crew.lang) and re-renders this page.
const langPicker = () => h("div", { class: "bb-set bb-lang", "data-settings-lang": "1" }, icon("doc"),
  h("span", {}, h("b", { id: "settingsLangH" }, T("Language", "語言")), h("span", { class: "faint" }, T("Studio's own words, on this device. What models read does not change.", "Studio 介面上的文字，只在這台裝置。模型讀到的內容不變。")),
    h("div", { class: "seg", role: "radiogroup", "aria-labelledby": "settingsLangH", id: "settingsLang" }, window.crewI18n.LANGS.map((l) =>
      h("button", { type: "button", role: "radio", "data-lang-set": l, lang: l, "aria-checked": String(lang === l), "aria-pressed": String(lang === l), onclick: () => setLang(l) },
        h("span", { class: "keep" }, window.crewI18n.NAMES[l]))))));
// a Mission's lead agent: Claude Code on this model when 開工 starts it (public/missions.js; docs/units/web-terminal.md "The
// Mission's lead agent"), Opus by default, kept on this device. No confirmation asks for it: this is where it changes.
const LEAD_MODELS = [["opus", "Opus"], ["sonnet", "Sonnet"], ["haiku", "Haiku"]];
const leadPicker = () => { const cur = store.get("crew.lead.model", "opus") || "opus";
  return h("div", { class: "bb-set bb-lead", "data-settings-lead": "1" }, icon("terminal"),
    h("span", {}, h("b", { id: "settingsLeadH" }, T("A Mission's lead agent", "任務目標的主 agent")), h("span", { class: "faint" }, T("開工 starts it on this crew, with no confirmation: Claude Code on this model.", "開工時直接用這個 crew，不再確認：Claude Code 加這個模型。")),
      h("div", { class: "seg", role: "radiogroup", "aria-labelledby": "settingsLeadH" }, LEAD_MODELS.map(([k, l]) => h("button", { type: "button", role: "radio", "data-lead-model": k, "aria-checked": String(cur === k), "aria-pressed": String(cur === k),
        onclick: (e) => { store.set("crew.lead.model", k); e.currentTarget.parentElement.querySelectorAll("button").forEach((b) => { const on = b.dataset.leadModel === k; b.setAttribute("aria-checked", String(on)); b.setAttribute("aria-pressed", String(on)); }); toast(T(`A Mission's lead agent now starts on Claude Code · ${l}`, `任務目標的主 agent 之後用 Claude Code · ${l} 開工`)); } }, l))))); };
routes.settings = () => page(T("Settings", "設定"), T("Studio's workflows, crew, skills, projects and Doctor; language, phone pairing, the labs switch, and the operating rules every job gets.", "Studio 的流程、船員、技能、專案和健康檢查；語言、手機配對、實驗功能開關，以及每個工作都會收到的作業規則。"),
  studioSection(),
  h("div", { class: "card x-pad bb-settings" }, langPicker(), leadPicker(),
    h("a", { class: "bb-set", href: "#/remote" }, icon("monitor"), h("span", {}, h("b", {}, T("Phone pairing", "手機配對")), h("span", { class: "faint" }, T("Planned (labs).", "規劃中（實驗功能）。")))),
    h("a", { class: "bb-set", href: "#/roadmap" }, icon("target"), h("span", {}, h("b", {}, T("Roadmap", "路線圖")), h("span", { class: "faint" }, T("What is planned next, by milestone.", "接下來的規劃，依里程碑。")))),
    h("label", { class: "bb-set" }, h("input", { type: "checkbox", id: "labsToggle", checked: labsOn(), onchange: (e) => { store.set("crew.labs", e.target.checked ? "1" : null); showLabs(); } }),
      h("span", {}, h("b", {}, T("Show labs", "顯示實驗功能")), h("span", { class: "faint" }, T("Adds the planned pages to the sidebar. They work, but they are not the backbone.", "把規劃中的頁面加回側邊欄；可以用，但不是主幹功能。"))))),
  // what the captain is looking at, for Firstmate's studio_now (docs/units/observe.md "Focus"): on by default, just before the
  // grants (which never receive it)
  focusSharing(),
  cliGrants(), rulesEditor());
// Studio's own pages that left the sidebar: each with a line on what it holds and the status its sidebar item showed (the
// crew at work, each project's state and waiting cards, what the Doctor flags). Projects draws its rows into
// [data-settings-projects] (public/projects.js); the counts are filled in place while Settings is open, so a refresh never
// redraws the rules or grants below.
function fillStudio() {
  const crew = document.querySelector('[data-studio-status="crew"]'), doc = document.querySelector('[data-studio-status="doctor"]');
  if (crew) { const n = crewAtWork(); crew.hidden = !n; crew.textContent = n ? T(`${n} at work`, `${n} 位工作中`) : ""; }
  if (doc) { const n = window.crewDoctor?.attention() || 0; doc.hidden = !n; doc.textContent = n ? T(n === 1 ? "1 needs a look" : `${n} need a look`, `${n} 項要看`) : ""; }
}
function studioSection() {
  const entry = (view, href, ic, en, tw, den, dtw, status) => h("a", { class: "bb-set bb-studio-e", href, "data-studio-entry": view }, icon(ic),
    h("span", {}, h("b", {}, T(en, tw)), h("span", { class: "faint" }, T(den, dtw))), status || null);
  const status = (id, cls) => h("span", { class: `bb-studio-st ${cls}`, "data-studio-status": id, hidden: true });
  setTimeout(() => { fillStudio(); window.crewProjects?.draw?.(); window.crewProjects?.load?.(); }, 0);
  return h("section", { class: "card x-pad bb-studio", "data-settings-studio": "1", "aria-labelledby": "studioH" },
    h("h2", { id: "studioH" }, T("Studio", "Studio 管理")),
    h("div", { class: "bb-studio-list" },
      entry("workflows", "#/workflows", "workflow", "Workflows", "流程", "The workflows Studio runs, their editor and the starter catalog.", "Studio 執行的流程、流程編輯器和範本目錄。"),
      entry("crew", "#/team", "crew", "Crew", "船員", "Who runs each step, with which model and effort; the recent agent rounds.", "每個步驟由誰執行、用哪個模型和投入程度；最近的 agent 回合。", status("crew", "num")),
      entry("skills", "#/skills", "library", "Skills", "技能", "The skill library the crew draws on.", "船員取用的技能庫。"),
      h("div", { class: "bb-studio-proj" },
        entry("projects", "#/projects", "folder", "Projects", "專案", "The repositories Studio works in, and what each one is doing now.", "Studio 工作的儲存庫，以及它們現在在做什麼。"),
        h("button", { class: "btn ghost icon bb-studio-add", type: "button", "data-settings-add-project": "1", title: T("Add local project", "新增本機專案"), "aria-label": T("Add local project", "新增本機專案"), onclick: () => window.crewProjects?.add?.() }, icon("plus", "ic sm"))),
      h("div", { class: "bb-studio-rows", "data-settings-projects": "1" }),
      entry("doctor", "#/doctor", "tool", "Doctor", "健康檢查", "What works, what is missing, one-click installs, API keys.", "哪些可用、缺什麼、一鍵安裝、API 金鑰。", status("doctor", "attn"))));
}
setInterval(() => { if (S.route?.name === "settings" && !document.hidden) fillStudio(); }, 2000);
function focusSharing() {
  return h("section", { class: "card x-pad bb-focus", "data-focus-sharing": "" },
    h("h2", { style: "margin:0 0 8px;font-size:16px" }, "Firstmate"),
    h("label", { class: "bb-set" }, h("input", { type: "checkbox", id: "focusShare", checked: window.studioFocus?.sharing !== false, onchange: async (e) => { const on = await window.studioFocus?.setSharing(e.target.checked); e.target.checked = on !== false; window.onFocusLabel?.(); } }),
      h("span", {}, h("span", {}, h("b", {}, T("Share my current page and selection with Firstmate", "與 Firstmate 分享我目前的頁面與選取")), T(" (only the page and item names, never what I am typing or the screen)", "（只送頁面和項目名稱，不送輸入中的文字或畫面）")),
        h("span", { class: "faint" }, T("External CLI grants never receive this.", "外部 CLI 授權不會收到這項資訊。")))));
}
// External CLI grants (docs/units/cli-mcp-grant.md): the captain lets an agent CLI they opened themselves start and
// follow runs in one project over MCP, read and edit the pull request list, and read Studio (the kinds the captain picks: a
// preset or groups, never settings, grants, peers, terminals or what the captain looks at; external text only when ticked).
// Issued and revoked here only (this Mac's page session); no tool it reaches answers a card, so every decision stays on the board.
function cliGrants() {
  const box = h("section", { class: "card x-pad bb-grants", id: "cliGrants", "data-cli-grants": "1" });
  const req = async (u, b) => { const r = await fetch(u, b === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error(j.error || `HTTP ${r.status}`); return j; };
  const TTL = { "1h": T("1 hour", "1 小時"), "8h": T("8 hours", "8 小時"), eod: T("Until the end of today", "到今天結束") };
  const STATE = { active: T("active", "有效"), expired: T("expired", "已過期"), revoked: T("revoked", "已撤銷") };
  const SCOPE = { project: T("Runs in a project", "專案裡的 run"), prs: T("The pull request list", "PR 列表"), observe: T("Read Studio", "讀取 Studio") };
  const PRESET = { project: T("This project", "這個專案"), review: T("Review only", "只看 review"), custom: T("Custom…", "自訂…") };
  const when = (iso) => iso ? new Date(iso).toLocaleString(document.documentElement.lang || undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
  const kb = (n) => n < 1024 ? `${n} B` : `${Math.round(n / 1024)} KB`;
  // what the form holds between draws
  // custom: project "" is every project (the captain picks one, or none); the other presets never send a hidden choice
  const pick = { scopes: new Set(["project"]), preset: "project", kinds: new Set(), untrusted: false, project: null, customProject: "", name: "" };
  let data = null, fresh = null;
  const needsProject = () => pick.scopes.has("project") || (pick.scopes.has("observe") && pick.preset === "project");
  const mayPickProject = () => !needsProject() && pick.scopes.has("observe") && pick.preset === "custom";
  const kindName = (k) => { const l = data?.observe?.labels?.[k]; return l ? T(l.en, l.zh) : k; };
  const projName = (id) => (data?.projects ?? []).find((p) => p.id === id)?.name || id;
  const summary = (g) => { const sc = g.scopes || [g.scope || "project"]; return sc.map((x) => x === "observe"
    ? `${SCOPE.observe}: ${PRESET[g.observe?.preset] ?? ""}${g.observe?.preset === "custom" ? ` (${(g.observe.kinds ?? []).map(kindName).join(T(", ", "、"))})` : ""} · ${g.project ? projName(g.project) : T("every project", "所有專案")}${g.observe?.untrusted ? T(" + external text", "＋外部文字") : ""}`
    : x === "project" ? `${SCOPE.project} · ${projName(g.project)}` : T("Pull request list", "PR 列表")).join(" · "); };
  const budgetLine = (b) => b.usedUp ? T(`hourly budget used up; frees up at ${when(b.freesAt)}`, `本小時額度已用完，${when(b.freesAt)} 起恢復`)
    : T(`this hour: ${b.calls} of ${b.maxCalls} calls, ${kb(b.bytes)} of ${kb(b.maxBytes)}`, `這一小時：${b.calls}/${b.maxCalls} 次、${kb(b.bytes)}/${kb(b.maxBytes)}`);
  const draw = () => {
    const projects = data?.projects ?? [], grants = data?.grants ?? [], groups = data?.observe?.groups ?? [];
    const check = (scope) => h("label", { class: "bb-set bb-grant-pick" }, h("input", { type: "checkbox", name: "grantScope", value: scope, id: `grantScope-${scope}`, checked: pick.scopes.has(scope) || null,
      onchange: (e) => { e.target.checked ? pick.scopes.add(scope) : pick.scopes.delete(scope); draw(); } }), h("span", {}, SCOPE[scope]));
    const project = h("select", { id: "grantProject", "aria-label": T("Project", "專案"), onchange: () => { if (mayPickProject()) pick.customProject = project.value; else pick.project = project.value; } },
      mayPickProject() ? h("option", { value: "", selected: !pick.customProject || null }, T("Every project", "所有專案（不限）")) : null,
      projects.map((p) => h("option", { value: p.id, selected: (mayPickProject() ? pick.customProject : pick.project) === p.id || null }, p.name || p.id)));
    if (!mayPickProject() && !projects.some((p) => p.id === project.value) && projects.length) project.value = projects[0].id;
    const projLabel = h("label", { hidden: !(needsProject() || mayPickProject()) || null }, h("span", { class: "faint" }, T("Project", "專案")), project);
    const ttl = h("select", { id: "grantTtl", "aria-label": T("Expires", "有效期") }, (data?.ttls ?? ["8h", "1h", "eod"]).map((k) => h("option", { value: k, selected: k === "8h" || null }, TTL[k] ?? k)));
    // the name the crew-studio CLI calls it by (crew-studio --grant <name> …); empty: its id
    const name = h("input", { id: "grantName", class: "mono bb-grant-name", placeholder: T("e.g. review-bot", "例如 review-bot"), maxlength: "40", autocomplete: "off", spellcheck: "false", value: pick.name ?? "", "aria-label": T("Name", "名稱"),
      oninput: () => { pick.name = name.value.trim().toLowerCase(); } });
    const observe = !pick.scopes.has("observe") ? null : h("fieldset", { class: "bb-grant-observe", "data-grant-observe": "" },
      h("legend", { class: "faint" }, T("What it reads", "讀得到什麼")),
      h("div", { class: "bb-grant-presets", role: "radiogroup" }, ["project", "review", "custom"].map((p) => h("label", { class: "bb-set" },
        h("input", { type: "radio", name: "grantPreset", value: p, checked: pick.preset === p || null, onchange: () => { pick.preset = p; draw(); } }), h("span", {}, PRESET[p])))),
      pick.preset === "project" ? h("span", { class: "faint", "data-grant-wide": "" }, T("Tasks, cards, rooms, pull requests, artifacts and documents of this project; workflows, skills, the crew and Doctor are Studio-wide.", "這個專案的任務、卡片、審查室、PR、成品和文件；流程、技能、船員和健康檢查是整個 Studio 共用的。")) : null,
      pick.preset === "custom" ? h("div", { class: "bb-grant-groups" }, groups.map((g) => h("div", { class: "bb-grant-group", "data-grant-group": g.id },
        h("b", {}, T(g.en, g.zh)), h("div", {}, g.kinds.map((k) => h("label", { class: "bb-set" }, h("input", { type: "checkbox", name: "grantKind", value: k, checked: pick.kinds.has(k) || null, onchange: (e) => { e.target.checked ? pick.kinds.add(k) : pick.kinds.delete(k); draw(); } }), h("span", {}, kindName(k)))))))) : null,
      h("label", { class: "bb-set" }, h("input", { type: "checkbox", id: "grantUntrusted", checked: pick.untrusted || null, onchange: (e) => { pick.untrusted = e.target.checked; } }),
        h("span", {}, h("b", {}, T("Include external text", "包含外部文字")), h("span", { class: "faint" }, T(" (pull request text, reviewers' comments, models' answers; off: the CLI never sees them, nor finds them by searching)", "（PR 內文、reviewer 留言、模型的回答；不勾就讀不到，也搜不到）")))),
      h("span", { class: "faint" }, T("Missions, settings, grants, peers, terminals and what you are looking at are never shared.", "任務目標、設定、授權、peer、terminal 和你正在看的畫面永遠不會給。")));
    const ok = pick.scopes.size > 0 && (!needsProject() || projects.length) && (!(pick.scopes.has("observe") && pick.preset === "custom") || pick.kinds.size > 0);
    const issue = h("button", { class: "btn primary", id: "grantIssue", disabled: !ok || null, onclick: async () => { issue.disabled = true;
      const body = { scopes: [...pick.scopes], ttl: ttl.value, ...(pick.name ? { name: pick.name } : {}), ...(needsProject() || (mayPickProject() && project.value) ? { project: project.value } : {}),
        ...(pick.scopes.has("observe") ? { observe: { preset: pick.preset, untrusted: pick.untrusted, ...(pick.preset === "custom" ? { kinds: [...pick.kinds] } : {}) } } : {}) };
      try { fresh = (await req("/api/cli-grants", body)).grant.id; pick.name = ""; await load(); } catch (e) { toast(String(e.message || e)); issue.disabled = false; } } }, T("Issue grant", "發出授權"));
    const copy = (text) => { try { void navigator.clipboard.writeText(text); toast(T("Copied", "已複製")); } catch { toast(text); } };
    box.replaceChildren(
      h("h2", { style: "margin:0;font-size:16px" }, T("External CLI grants", "外部 CLI 授權")),
      h("p", { class: "faint", style: "margin:4px 0 10px" }, T("Let a claude or codex you opened yourself start runs in one project (each waits for your approval) and follow them; read and edit the pull request list (Studio's own list; nothing is written to GitHub); or read Studio. Approving cards, staffing and merging stay here. The token goes into a 0600 file, never on a command line.",
        "讓你自己開的 claude 或 codex 在一個專案裡發起 run（每個都等你核准）並追蹤；讀取、編輯 PR 列表（只改 Studio 自己的清單，不寫 GitHub）；或讀取 Studio。核准卡片、staffing、merge 都只能在這裡做。token 寫進 0600 檔案，不出現在指令列。")),
      h("div", { class: "bb-grant-scopes", "data-grant-scopes": "" }, h("span", { class: "faint" }, T("Reaches", "可以做")), check("project"), check("prs"), check("observe")),
      ...(observe ? [observe] : []),
      data?.cli && !data.cli.installed ? h("div", { class: "faint", "data-cli-missing": "1" }, T("The test line below needs the crew-studio CLI: install it from Doctor first (crew-studio CLI row).", "下面的測試指令需要 crew-studio CLI：請先到健康檢查（crew-studio CLI 那一列）安裝。"), " ", h("a", { href: "#/doctor" }, T("Open Doctor", "開啟健康檢查"))) : null,
      h("div", { class: "bb-grant-form" }, h("label", {}, h("span", { class: "faint" }, T("Name (optional: a-z, 0-9, -)", "名稱（可不填：a-z、0-9、-）")), name), projLabel, h("label", {}, h("span", { class: "faint" }, T("Expires", "有效期")), ttl), issue,
        !needsProject() || projects.length ? null : h("span", { class: "faint", "data-grant-need-project": "" }, T("Register a project first.", "請先登錄專案。"))),
      grants.length ? h("div", { class: "bb-grant-list" }, grants.map((g) => h("div", { class: `bb-grant st-${g.state}`, "data-grant": g.id, "data-grant-state": g.state },
        h("div", { class: "bb-grant-h" }, h("b", { class: "mono", "data-grant-name": g.name ?? g.id }, g.name ? `${g.name} · ${g.id}` : g.id), h("span", { class: `badge ${g.state === "active" ? "ok" : "neutral"}` }, STATE[g.state] ?? g.state),
          h("span", { class: "faint", "data-grant-scope": (g.scopes || [g.scope || "project"]).join(" ") }, `${summary(g)} · ${T("until", "到")} ${when(g.expiresAt)} · ${T("last used", "最後使用")} ${when(g.lastUsedAt)}`),
          g.budget && g.state === "active" ? h("span", { class: `faint${g.budget.usedUp ? " bb-grant-full" : ""}`, "data-grant-budget": g.budget.usedUp ? "used-up" : "" }, budgetLine(g.budget)) : null),
        g.state === "active" && g.cliTest ? [h("span", { class: "faint" }, T(`The crew-studio CLI finds it as ${g.cliName}. Test it in a terminal:`, `crew-studio CLI 用 ${g.cliName} 這個名稱找到它。在 terminal 測試：`)),
          h("pre", { class: "bb-grant-cmd mono", "data-grant-command": g.id, ...(g.id === fresh ? { "data-fresh": "1" } : {}) }, g.cliTest),
          h("div", { class: "actions" }, h("button", { class: "btn", "data-grant-copy": g.id, onclick: () => copy(g.cliTest) }, T("Copy command", "複製指令")),
            h("button", { class: "btn danger", "data-grant-revoke": g.id, onclick: async () => { try { await req(`/api/cli-grants/${g.id}/revoke`, {}); await load(); } catch (e) { toast(String(e.message || e)); } } }, T("Revoke", "撤銷授權")))] : null)))
        : h("div", { class: "empty" }, T("No external CLI grant yet.", "還沒有外部 CLI 授權。")));
  };
  const load = async () => { try { data = await req("/api/cli-grants"); } catch (e) { data = { grants: [], projects: [], error: String(e.message || e) }; } draw(); };
  draw(); void load();
  return box;
}
// The captain's operating rules: one Studio-wide text and one per project, sent to every
// worker, reviewer, judge, media job and Firstmate. Edited here only (this Mac's page session).
function rulesEditor() {
  const scope = h("select", { id: "rulesScope", "aria-label": T("Rules for", "規則適用於") }, h("option", { value: "" }, T("Studio-wide (every job)", "Studio 全域（所有工作）")));
  const text = h("textarea", { id: "rulesText", rows: 9, spellcheck: "false", maxlength: "8000", "aria-label": T("Operating rules", "作業規則"), placeholder: T("One rule per line, plain text.", "一行一條規則，純文字。") });
  const count = h("span", { class: "faint bb-rules-count" }), state = h("span", { class: "faint", id: "rulesState", role: "status" });
  const save = h("button", { class: "btn primary", id: "rulesSave", disabled: true }, T("Save rules", "儲存規則"));
  const reset = h("button", { class: "btn ghost", id: "rulesDefault", disabled: true }, T("Use the default text", "改用預設內容"));
  let data = null, loaded = "";
  const entry = () => !data ? null : scope.value ? data.projects.find((p) => p.id === scope.value) : data.studio;
  const meta = (e) => !e ? "" : e.unreadable ? T(`Could not read the stored rules (${e.unreadable}). Every prompt says the rules are unreadable until the file is fixed.`, `無法讀取已儲存的規則（${e.unreadable}）。修好檔案前，每個提示都會寫明規則無法讀取。`) : !e.text ? T("None set: prompts say so explicitly.", "未設定：提示中會明確寫出「未設定」。") : e.updatedAt ? T(`Saved ${new Date(e.updatedAt).toLocaleString(document.documentElement.lang || undefined)}${e.by === "studio-default" ? " (first-run default)" : ""}`, `已儲存於 ${new Date(e.updatedAt).toLocaleString(document.documentElement.lang || undefined)}${e.by === "studio-default" ? "（首次啟動預設）" : ""}`) : "";
  const def = () => !data ? "" : document.documentElement.lang === "zh-TW" && data.defaultsZhTW ? data.defaultsZhTW : data.defaults;
  const sync = () => { count.textContent = `${text.value.length} / ${data?.max ?? 8000}`; save.disabled = !data || text.value === loaded || !!entry()?.unreadable; reset.hidden = !!scope.value; reset.disabled = !data || text.value === def(); };
  let shown = "";
  const show = () => { const e = entry(); shown = scope.value; loaded = e?.text ?? ""; text.value = loaded; state.textContent = meta(e); state.classList.toggle("bb-rules-bad", !!e?.unreadable); sync(); };
  const fill = (d) => { data = d; const keep = scope.value; scope.replaceChildren(scope.firstChild, ...d.projects.map((p) => h("option", { value: p.id }, T(`Project: ${p.name}`, `專案：${p.name}`)))); scope.value = d.projects.some((p) => p.id === keep) ? keep : ""; show(); };
  // switching scope never drops an unsaved edit silently
  scope.onchange = () => { if (text.value !== loaded && !confirm(T("Discard your unsaved changes to these rules?", "要捨棄這份規則尚未儲存的修改嗎？"))) { scope.value = shown; return; } show(); };
  text.oninput = sync;
  reset.onclick = () => { text.value = def(); sync(); };
  save.onclick = async () => {
    save.disabled = true; state.textContent = T("Saving…", "儲存中…");
    try { const r = await fetch("/api/operating-rules", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: scope.value || null, text: text.value }) });
      const d = await r.json().catch(() => ({})); if (!r.ok) { state.textContent = d.error || T("Not saved", "未儲存"); sync(); return; }
      fill(d); state.textContent = T("Saved. The next job and the next round get this text.", "已儲存。下一個工作和下一回合會收到這份內容。"); }
    catch { state.textContent = T("Not saved", "未儲存"); sync(); }
  };
  fetch("/api/operating-rules").then((r) => r.ok ? r.json() : Promise.reject(r.status)).then(fill).catch(() => { state.textContent = T("The rules could not be read.", "無法讀取規則。"); });
  return h("section", { class: "card x-pad bb-rules", "data-operating-rules": "1" },
    h("div", { class: "bb-rules-head" }, h("h2", {}, T("Operating rules", "作業規則")),
      h("p", { class: "faint" }, T("Standing rules every job gets. Workers, reviewers, judges and image jobs receive them in their instructions, right after Studio's safety rules; Firstmate receives them in its first message, and again after a takeover, a resume, a compaction or an edit. Only you edit them, here on this Mac.", "每個工作都會收到的常設規則。worker、reviewer、judge 和圖片工作會在指示中收到，緊接在 Studio 安全規則之後；Firstmate 則在第一則訊息收到，接手、恢復、對話壓縮或規則修改後會再收到一次。只有你能在這台 Mac 上編輯。"))),
    h("label", { class: "field" }, h("span", { class: "lbl" }, T("Rules for", "規則適用於")), scope),
    h("label", { class: "field" }, h("span", { class: "lbl" }, T("Rules (plain text)", "規則（純文字）")), text),
    h("div", { class: "bb-rules-foot" }, count, state, h("span", { class: "x-grow" }), reset, save));
}
routes.roadmap = () => page(T("Roadmap", "路線圖"), T("Planned work outside the backbone. Each item is reachable with labs on.", "主幹之外的規劃。開啟實驗功能就能使用。"),
  h("div", { class: "card bb-roadmap-list" }, ROADMAP.map((r) => h("div", { class: "bb-rm", "data-roadmap": r.id }, h("span", { class: "badge" }, h("span", { class: "d" }), T("planned", "規劃中")), h("span", { class: "tid" }, r.m),
    h("span", { class: "bb-rm-t" }, T(r.en, r.tw)), h("a", { href: `#/${r.routes[0]}` }, `#/${r.routes[0]}`)))));
routes.runs = routes.runs || (() => page(T("Tasks", "任務"), T("Studio's workflow tasks, each with its live graph.", "Studio 的流程任務，每個都有即時流程圖。"), h("div", { class: "card x-pad faint", id: "runsEmpty" }, T("No tasks yet.", "還沒有任務。"))));
routes.workflows = routes.workflows || ((arg) => routes.workflow ? routes.workflow(arg) : page(T("Workflows", "流程"), ""));

// ---------- views embedded in a backbone page ----------
// An embedded view's own loader re-renders only its own route, so the host waits
// for that load and re-renders itself when the data arrives.
function embed(host, ready, load, build) {
  const orig = routes[host]; let pending = null;
  routes[host] = (arg) => { const v = orig(arg); if (arg) return v;
    if (!ready()) { pending ??= Promise.resolve(load()).catch(() => {}).finally(() => { pending = null; if (S.route?.name === host && !S.route.arg) render(); }); return v; }
    return [v, build()]; };
}
// Crew: the activity log folds in under the crew. It keeps its own, unfiltered
// list (never #/activity's filters, which it leaves alone), loads it again on
// every visit, and picks up new events while Crew is open.
const CA = { items: null, at: 0 };
const loadCrewActivity = async () => { try { const r = await fetch("/api/activity?limit=25"); CA.items = r.ok ? await r.json() : []; } catch { CA.items = []; } CA.at = Date.now(); };
const crewEvs = () => CA.items.length ? CA.items.slice(0, 25).map((e) => evRow(e)) : [h("div", { class: "empty" }, h("b", {}, T("No events yet", "還沒有事件")))];
// freshness decides when to refetch, never whether to render: a re-render always shows the last list, and a stale one refetches in the background
let caBusy = false;
const refreshCrewList = async () => { if (caBusy) return; caBusy = true; try { await loadCrewActivity(); const l = document.querySelector("[data-crew-evlist]"); if (l) l.replaceChildren(...crewEvs()); } finally { caBusy = false; } };
embed("crew", () => { if (CA.items !== null && Date.now() - CA.at > 3000) setTimeout(refreshCrewList, 0); return CA.items !== null; }, loadCrewActivity,
  () => h("div", { class: "page bb-activity", "data-crew-activity": "1" }, h("div", { class: "sec-head" }, h("h2", {}, T("Activity", "事件紀錄")), h("a", { href: "#/activity" }, T("Filter the log", "篩選紀錄"))),
    h("div", { class: "card evlist", "data-crew-evlist": "1" }, crewEvs())));
setInterval(() => { if (document.querySelector("[data-crew-evlist]") && S.route?.name === "crew" && !document.hidden) refreshCrewList(); }, 5000);

// ---------- home: Missions ----------
// without a session the page cannot load Studio's data at all (every /api and /files read needs it, so a sandboxed test run
// reaching this port still sees nothing): say how to start one (Studio's page never hands one out by itself)
fetch("/api/session").then((r) => r.json()).then((j) => { if (j.session) return;
  document.body.prepend(h("div", { class: "bb-nosession", role: "status", "data-no-session": "1" }, T("This page has no Studio session, so it cannot load or change anything here. Open Studio with its session link: run ", "這個頁面沒有 Studio session，所以無法在這裡載入或變更任何內容。請用 session 連結開啟 Studio：執行 "), h("code", {}, "bun run launch"), T(" (the binary: ", "（執行檔：") , h("code", {}, "./crew-studio launch"), ")")); }).catch(() => {});
const home = () => { if (!location.hash || location.hash === "#" || location.hash === "#/") location.replace("#/missions"); };
addEventListener("hashchange", home); home();
// Board is the first-run entry; existing workflow content remains the same.
{const board=routes.board;routes.board=(...args)=>{const page=board(...args),welcome=window.crewFirstmateWelcome?.();if(welcome)page.prepend(welcome);return page;};}
route(); setTimeout(mark, 0);
})();
