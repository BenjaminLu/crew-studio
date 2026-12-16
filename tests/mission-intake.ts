import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// A Mission from a document (docs/superpowers/specs/2026-12-16-mission-from-document-design.md): the drafting rules on
// fixed samples, the source parsing, and the routes with an injected GitHub fetch and textutil runner (no network, no
// real textutil).                                                                         bun tests/mission-intake.ts
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { draftFromText, htmlToText, mimeHtml, parseSource, IntakeError } from "../src/mission-intake";
import { createMissionRoutes } from "../src/mission-routes";
import type { PickRun } from "../src/folder-picker";
import { suite } from "./rt-harness";
const { ok, end } = suite("mission-intake");
const J = (v: unknown) => JSON.stringify(v);

// ---------- drafting: fixed samples ----------
// a GitHub issue with checkboxes (GitHub gives the title; the template's comment and a code block are not read)
{ const body = ["<!-- Describe the change. -->", "## Summary", "Move billing writes to the new ledger. Both paths run side by side first.", "",
    "### Tasks", "- [ ] Dual-write on", "- [x] Backfill done", "- [ ] dual-write on", "", "```", "- [ ] not a task, a code sample", "https://example.com/in-code", "```", "",
    "Runbook: [the runbook](https://example.com/runbook). Dashboard https://grafana.example.com/d/ledger.", "Same runbook again: https://example.com/runbook"].join("\n");
  const d = draftFromText({ text: body, title: "Ledger migration", source: { kind: "github", ref: "acme/api#12", url: "https://github.com/acme/api/issues/12", pr: false } });
  ok(d.title === "Ledger migration", "issue: GitHub's title wins", d.title);
  ok(d.goal === "Move billing writes to the new ledger. Both paths run side by side first.", "issue: the goal is the Summary's first paragraph", d.goal);
  ok(J(d.done) === J([{ text: "Dual-write on", checked: false }, { text: "Backfill done", checked: true }]), "issue: every checkbox, [x] ticked, a repeat dropped, none from the code block", J(d.done));
  ok(J(d.materials) === J([{ kind: "link", ref: "https://github.com/acme/api/issues/12", title: "acme/api#12 Ledger migration" }, { kind: "link", ref: "https://example.com/runbook", title: "the runbook" }, { kind: "link", ref: "https://grafana.example.com/d/ledger", title: "https://grafana.example.com/d/ledger" }]),
    "issue: the issue first, then each link once, titled by its text, trailing punctuation dropped, none from the code block", J(d.materials));
  ok(d.prs.length === 0 && d.notes.length === 0, "issue: no PR, no note", J(d)); }
// the same as a PR: a pr material and the PR linked
{ const d = draftFromText({ text: "- [ ] tests", title: "Port ledger", source: { kind: "github", ref: "acme/api#13", url: "https://github.com/acme/api/pull/13", pr: true } });
  ok(d.materials[0].kind === "pr" && d.materials[0].ref === "acme/api#13" && J(d.prs) === J(["acme/api#13"]), "PR: the first material is the PR, and it is linked", J(d)); }
// a Chinese PRD with an acceptance-criteria section
{ const prd = ["# 帐本迁移", "", "## 背景", "旧帐本写入太慢。新帐本要先和旧的并行一周，对账无差异再切换。", "", "## 方案", "- 双写", "- 回填", "",
    "## 验收条件", "1. 新路径上线", "2. 对账一周无差异", "- [x] 回填完成", "", "### 后端", "- 接口返回 201", "", "## 备注", "- 这条不是完成条件", "", "## 风险", "- 回填期间延迟升高"].join("\n");
  const d = draftFromText({ text: prd, source: { kind: "file", path: "/Users/you/docs/ledger-prd.md" } });
  ok(d.title === "帐本迁移", "PRD: the first # heading is the title", d.title);
  ok(d.goal === "旧帐本写入太慢。新帐本要先和旧的并行一周，对账无差异再切换。", "PRD: the goal is 背景's paragraph", d.goal);
  ok(J(d.done.map((x) => x.text)) === J(["新路径上线", "对账一周无差异", "回填完成", "接口返回 201"]) && d.done[2].checked, "PRD: the list under 验收条件 (numbered too, and its sub-heading's) with its checkbox; the next ## heading ends it", J(d.done));
  ok(J(d.materials) === J([{ kind: "file", ref: "/Users/you/docs/ledger-prd.md", title: "ledger-prd.md" }]), "PRD: the file is the first material, titled by its name", J(d.materials)); }
// Specfit's handoff.md shape: title, what and why, the design in fences, acceptance criteria as checkboxes
{ const handoff = ["# Bookings API", "", "## What to build, and why", "Let guests book a table online instead of calling. Staff confirm each booking in the dashboard.", "", "## Out of scope", "- Payments", "",
    "## Design", "```mermaid", "sequenceDiagram", "  Guest->>API: POST /bookings", "```", "```dbml", "Table bookings { id int }", "```", "",
    "## Acceptance criteria", "- [ ] `POST /bookings` answers 201 with the booking", "- [ ] `POST /bookings` answers 409 when the slot is taken", "- [ ] the bookings table has a migration", "",
    "## Known limits", "⚠ 設計未完全確定", "", "Path: design/bookings.md, version 3"].join("\n");
  const d = draftFromText({ text: handoff, source: { kind: "file", path: "~/specs/handoff.md" } });
  ok(d.title === "Bookings API" && d.goal === "Let guests book a table online instead of calling. Staff confirm each booking in the dashboard.", "handoff.md: title and the what-and-why paragraph", J([d.title, d.goal]));
  ok(J(d.done.map((x) => x.text)) === J(["POST /bookings answers 201 with the booking", "POST /bookings answers 409 when the slot is taken", "the bookings table has a migration"]), "handoff.md: the acceptance criteria, code marks dropped; nothing from the fences or Out of scope", J(d.done));
  ok(d.materials.length === 1 && d.materials[0].ref === "~/specs/handoff.md", "handoff.md: only the file itself"); }
// one paragraph of text
{ const d = draftFromText({ text: "  Clean up the billing exports so finance gets one file a day.  ", source: { kind: "text" } });
  ok(d.title === "Clean up the billing exports so finance gets one file a day." && d.goal === "", "one short paragraph: it is the title; the goal is not a copy of it", J(d));
  ok(J(d.notes.map((n) => n.code)) === J(["noGoal", "noDone"]) && d.materials.length === 0 && d.notes.every((n) => n.en && n.tw), "it says no goal and no done items were found; pasted text is no material", J(d.notes));
  const long = "Move billing to the new ledger and run both paths side by side for a week. Then switch the reads over and remove the old path once nobody reads it.";
  const e = draftFromText({ text: long, source: { kind: "text" } });
  ok(e.title === "Move billing to the new ledger and run both paths side by side for a week." && e.goal === "Then switch the reads over and remove the old path once nobody reads it.", "a long paragraph: the title ends at a sentence, the rest is the goal", J([e.title, e.goal]));
  const run = "Move billing to the new ledger and keep both paths running side by side for one full week while finance compares every entry and then switch";
  const f = draftFromText({ text: run, source: { kind: "text" } });
  ok(f.title === run.slice(0, run.lastIndexOf(" ", 120)) && f.goal === run, "a first sentence over 120 characters: the title is cut between words, the goal is the whole paragraph", J([f.title, f.goal]));
  const two = draftFromText({ text: "Ledger migration\nMove billing to the new ledger.", source: { kind: "text" } });
  ok(two.title === "Ledger migration" && two.goal === "Move billing to the new ledger.", "a first line then more of the paragraph: the line is the title, the rest the goal", J(two)); }
// a goal longer than 400 characters ends at a sentence
{ const s = "This sentence is about forty characters. ".repeat(14);
  const d = draftFromText({ text: `# T\n\n## Goal\n${s}`, source: { kind: "text" } });
  ok(d.goal.length <= 400 && d.goal.endsWith(".") && d.goal.length > 300, "a long goal is cut at the last sentence end within 400", String(d.goal.length)); }
// caps: 30 done items, 20 links, 200 characters per item
{ const many = Array.from({ length: 35 }, (_, i) => `- [ ] item ${i} ${"x".repeat(i === 0 ? 300 : 0)}`).join("\n") + "\n" + Array.from({ length: 25 }, (_, i) => `https://example.com/${i}`).join("\n");
  const d = draftFromText({ text: `# Big\n${many}`, source: { kind: "text" } });
  ok(d.done.length === 30 && d.done[0].text.length === 200, "at most 30 done items, each at most 200 characters", J([d.done.length, d.done[0].text.length]));
  ok(d.materials.length === 20, "at most 20 links", String(d.materials.length));
  ok(J(d.notes.map((n) => n.code)) === J(["noGoal", "doneCapped", "linksCapped"]), "and it says what it left out", J(d.notes.map((n) => n.code))); }
// a link Studio does not read
{ const d = draftFromText({ text: "", source: { kind: "url", url: "https://wiki.example.com/display/ENG/Ledger" } });
  ok(d.title === "" && d.goal === "" && d.done.length === 0 && J(d.materials) === J([{ kind: "link", ref: "https://wiki.example.com/display/ENG/Ledger", title: "https://wiki.example.com/display/ENG/Ledger" }]), "a link: one link material, nothing invented", J(d));
  ok(d.notes[0].code === "urlNotRead" && /does not sign in/.test(d.notes[0].en), "and the first note asks for the page's text", J(d.notes)); }
// a lead-in ("in:") before a code block is no goal; the paragraph after it is
{ const d = draftFromText({ text: "in:\n```js\na ?? b\n```\n\nThe ?? operator returns the wrong side.", title: "Fix ?? operator", source: { kind: "text" } });
  ok(d.goal === "The ?? operator returns the wrong side.", "a paragraph ending in a colon is a lead-in, not the goal", d.goal); }
// a Word document through textutil: its headings are plain lines; one that is only a section name is that heading
{ const d = draftFromText({ text: "Ledger migration\n\nSummary:\nMove billing to the new ledger.\n\nAcceptance criteria\n\t•\tNew path live\n- Old path removed\n\nRisks\n- Not a done item?", source: { kind: "file", path: "/Users/you/plan.docx" } });
  ok(d.title === "Ledger migration" && d.goal === "Move billing to the new ledger." && J(d.done.map((x) => x.text)) === J(["New path live", "Old path removed"]), "a plain line that is only a section name is its heading (textutil's bullets too)", J(d)); }
// an empty acceptance section: nothing is made up
{ const d = draftFromText({ text: "# Docs refresh\n\nRewrite the guides.\n\n## Acceptance criteria\n\nTBD\n", source: { kind: "text" } });
  ok(d.done.length === 0 && d.notes.some((n) => n.code === "noDone"), "an acceptance section with no list: no done item, a note says so", J(d)); }

// ---------- HTML ----------
// a Confluence export (generic content): headings, lists, the task list's ticks, a table, links, entities
{ const html = `<html><head><title>Export</title><style>p{color:red}</style></head><body>
  <h1 id="x">Search&nbsp;v2 launch</h1><p>Ship the new <strong>ranking</strong> to everyone &amp; retire the old one.</p>
  <h2>Done when</h2><ul><li>p95 latency under 200&nbsp;ms</li><li>The <a href="https://dash.example.com/search">dashboard</a> is green for a week</li></ul>
  <ul class="inline-task-list"><li data-inline-task-id="1" class="checked">Index built</li><li data-inline-task-id="2">Traffic cut over</li></ul>
  <ul><li><input type="checkbox" checked> Docs updated</li></ul>
  <table><tr><th>Owner</th><th>Team</th></tr><tr><td>Search</td><td>Core</td></tr></table>
  <script>alert(1)</script><p>Contact: <a href="mailto:team@example.com">team</a></p></body></html>`;
  const t = htmlToText(html);
  ok(/^# Search v2 launch$/m.test(t) && /^## Done when$/m.test(t), "HTML: headings become # lines", t);
  ok(/^- p95 latency under 200 ms$/m.test(t) && /^- The \[dashboard\]\(https:\/\/dash\.example\.com\/search\) is green for a week$/m.test(t), "HTML: list items and links", t);
  ok(/^- \[x\] Index built$/m.test(t) && /^- \[ \] Traffic cut over$/m.test(t) && /^- \[x\] Docs updated$/m.test(t), "HTML: a Confluence task list and a checkbox input keep their ticks", t);
  ok(!/alert|color:red|Export/.test(t) && /Ship the new ranking to everyone & retire the old one\./.test(t) && !/mailto/.test(t), "HTML: script, style and head dropped; entities decoded; a mailto link stays text", t);
  const d = draftFromText({ text: t, source: { kind: "file", path: "/Users/you/Search.html" } });
  ok(d.title === "Search v2 launch" && d.goal === "Ship the new ranking to everyone & retire the old one.", "HTML draft: title and goal", J([d.title, d.goal]));
  ok(J(d.done) === J([{ text: "p95 latency under 200 ms", checked: false }, { text: "The dashboard is green for a week", checked: false }, { text: "Index built", checked: true }, { text: "Traffic cut over", checked: false }, { text: "Docs updated", checked: true }]), "HTML draft: the Done when items and every checkbox", J(d.done));
  ok(d.materials.map((m) => m.ref).join() === "/Users/you/Search.html,https://dash.example.com/search" && d.materials[1].title === "dashboard", "HTML draft: the file, then the link titled by its text", J(d.materials)); }
// Confluence's "Export to Word" .doc: MIME, quoted-printable HTML
{ const mime = ["MIME-Version: 1.0", "Content-Type: multipart/related; boundary=\"b\"", "", "--b", "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: quoted-printable", "",
    "<html xmlns:o=3D\"urn:x\"><body><h1>Ledger =E5=B8=B3=E6=9C=AC</h1><p>A long para=", "graph.</p></body></html>", "--b--"].join("\r\n");
  const t = htmlToText(mimeHtml(mime));
  ok(/^# Ledger 帳本$/m.test(t) && /A long paragraph\./.test(t) && !/MIME|boundary/.test(t), "a MIME .doc: its HTML part, quoted-printable decoded (UTF-8, soft breaks)", t);
  ok(mimeHtml("<html><body>x</body></html>") === "<html><body>x</body></html>", "plain HTML passes through"); }

// ---------- sources ----------
{ const P = (s: unknown) => { try { return parseSource(s); } catch (e) { return e as IntakeError; } };
  ok(J(P({ kind: "github", ref: "acme/api#12" })) === J({ kind: "github", owner: "acme", repo: "api", number: 12 }), "owner/repo#N");
  ok(J(P({ kind: "github", ref: "https://github.com/acme/api/pull/7/files" })) === J({ kind: "github", owner: "acme", repo: "api", number: 7 }), "a PR link, with a tail");
  ok(J(P({ kind: "url", url: "https://github.com/acme/api/issues/3" })) === J({ kind: "github", owner: "acme", repo: "api", number: 3 }), "an issue link sent as a url is read as GitHub");
  ok((P({ kind: "url", url: "https://github.com/acme/api/blob/main/README.md" }) as any).kind === "url", "another github.com link stays a link");
  ok((P({ kind: "file", path: "~/notes/plan.md" }) as any).path === "~/notes/plan.md" && (P({ kind: "file", path: "/x/y.md" }) as any).kind === "file", "a path: absolute or ~/");
  for (const bad of [null, "acme/api#1", {}, { kind: "github", ref: "acme/api" }, { kind: "file", path: "rel/x.md" }, { kind: "file", path: "//host/x" }, { kind: "url", url: "javascript:alert(1)" }, { kind: "url", url: "ftp://x" }, { kind: "text", text: "  " }, { kind: "nope" }])
    { const r = P(bad); ok(r instanceof IntakeError && r.status === 400, `refused (400): ${J(bad)}`); }
  const big = P({ kind: "text", text: "x".repeat(2 * 1024 * 1024 + 1) });
  ok(big instanceof IntakeError && big.status === 413, "pasted text over 2 MB: 413"); }

// ---------- routes ----------
const SESSION = "intake-session", data = mkdtempSync(join(tmpdir(), "crew-intake-")), docs = join(data, "docs"); mkdirSync(docs, { recursive: true });
type Fetched = { url: string; auth: string | null };
let fetched: Fetched[] = [], answer: () => Promise<Response> = async () => new Response("{}"), token: string | null = "ghp_test", runs: { cmd: string; args: string[] }[] = [];
let runAnswer: Awaited<ReturnType<PickRun>> = { code: 0, stdout: "Ledger plan\n\nKeep both ledgers for a week.\n", stderr: "" }, platform = "darwin";
const run: PickRun = async (cmd, args) => { runs.push({ cmd, args }); return runAnswer; };
const routes = (o: { picker?: boolean } = {}) => createMissionRoutes({ dataDir: data, session: SESSION, runs: () => [], openCards: () => [], prRows: () => [], rooms: () => null, skills: () => [], artifactDoc: () => null,
  ...(o.picker ? { picker: { supported: true, pickMany: async () => ({ cancelled: true as const }) } } : {}),
  intake: { fetch: async (url, init) => { fetched.push({ url, auth: new Headers(init.headers).get("authorization") }); return answer(); }, token: () => token, run, get platform() { return platform; }, home: data } as any });
let R = routes();
const call = async (method: string, path: string, body?: unknown, o: { session?: boolean; kind?: string } = {}) => {
  const headers: Record<string, string> = { "content-type": "application/json" }; if (o.session !== false) headers["x-crew-session"] = SESSION;
  const req = new Request("http://127.0.0.1" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await R.handle(req, new URL(req.url), { kind: o.kind ?? "desktop" }, method !== "GET");
  return { status: res?.status ?? 0, j: res ? await res.json() : null };
};
const read = (source: unknown, o?: { session?: boolean; kind?: string }) => call("POST", "/api/missions/intake", { source }, o);
const missions = () => call("GET", "/api/missions").then((r) => r.j.missions.length as number);

// GitHub, through the injected fetch with Studio's token
answer = async () => Response.json({ title: "Ledger migration", body: "## Goal\nOne ledger.\n\n- [ ] Cut over", html_url: "https://github.com/acme/api/issues/12" });
let a = await read({ kind: "github", ref: "acme/api#12" });
ok(a.status === 200 && a.j.title === "Ledger migration" && a.j.goal === "One ledger." && a.j.done.length === 1 && a.j.from.label === "acme/api#12" && a.j.materials[0].kind === "link", "an issue: 200 with its draft", J(a.j));
ok(fetched.length === 1 && fetched[0].url === "https://api.github.com/repos/acme/api/issues/12" && fetched[0].auth === "Bearer ghp_test", "it calls GitHub's issues endpoint with Studio's token", J(fetched));
ok(await missions() === 0, "reading creates nothing");
answer = async () => Response.json({ title: "Port ledger", body: null, html_url: "https://github.com/acme/api/pull/13", pull_request: { url: "x" } });
a = await read({ kind: "github", ref: "https://github.com/acme/api/pull/13" });
ok(a.status === 200 && J(a.j.prs) === J(["acme/api#13"]) && a.j.materials[0].kind === "pr" && a.j.notes.some((n: any) => n.code === "noDone"), "a PR (an empty body): the PR as material and linked; a note says no done items", J(a.j));
answer = async () => new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
a = await read({ kind: "github", ref: "acme/api#999" }); ok(a.status === 404 && a.j.code === "notFound", "a missing issue: 404", J(a.j));
answer = async () => new Response("secret upstream detail ghp_leak", { status: 500 });
a = await read({ kind: "github", ref: "acme/api#12" }); ok(a.status === 502 && a.j.code === "githubFailed" && !/upstream|ghp_/.test(J(a.j)), "GitHub failing: 502 with fixed words, never its output", J(a.j));
answer = async () => new Response("{}", { status: 403 });
a = await read({ kind: "github", ref: "acme/api#12" }); ok(a.status === 502, "GitHub refusing (403, rate limit): 502");
answer = async () => { throw new Error("ECONNRESET"); };
a = await read({ kind: "github", ref: "acme/api#12" }); ok(a.status === 502 && !/ECONNRESET/.test(J(a.j)), "a network error: 502");
answer = async () => new Response("<html>not json</html>");
a = await read({ kind: "github", ref: "acme/api#12" }); ok(a.status === 502, "an answer that is not an issue: 502");
token = null; fetched = [];
a = await read({ kind: "github", ref: "acme/api#12" }); ok(a.status === 503 && a.j.code === "notConnected" && fetched.length === 0 && a.j.tw, "no token: GitHub not connected, nothing fetched", J(a.j));
token = "ghp_test";
{ const bare = createMissionRoutes({ dataDir: data, session: SESSION, runs: () => [], openCards: () => [], prRows: () => [], rooms: () => null, skills: () => [], artifactDoc: () => null });
  const req = new Request("http://127.0.0.1/api/missions/intake", { method: "POST", headers: { "content-type": "application/json", "x-crew-session": SESSION }, body: J({ source: { kind: "github", ref: "acme/api#1" } }) });
  const res = await bare.handle(req, new URL(req.url), { kind: "desktop" }, true);
  ok(res?.status === 503, "routes made without a fetch never reach the network: not connected"); }

// files
writeFileSync(join(docs, "plan.md"), "# Ledger plan\n\nKeep both ledgers for a week.\n\n## Acceptance criteria\n- Cut over\n");
a = await read({ kind: "file", path: join(docs, "plan.md") });
ok(a.status === 200 && a.j.title === "Ledger plan" && a.j.done[0].text === "Cut over" && a.j.materials[0].kind === "file" && a.j.materials[0].title === "plan.md", "a Markdown file", J(a.j));
a = await read({ kind: "file", path: "~/docs/plan.md" }); ok(a.status === 200 && a.j.title === "Ledger plan" && a.j.materials[0].ref === "~/docs/plan.md", "~/ is the home folder; the material keeps the path as given", J(a.j));
writeFileSync(join(docs, "page.html"), "<h1>Search v2</h1><ul><li><input type=checkbox> Index built</li></ul>");
a = await read({ kind: "file", path: join(docs, "page.html") }); ok(a.status === 200 && a.j.title === "Search v2" && a.j.done[0].text === "Index built", "an HTML file", J(a.j));
a = await read({ kind: "file", path: join(docs, "none.md") }); ok(a.status === 404 && a.j.code === "notFound", "no such file: 404");
a = await read({ kind: "file", path: docs }); ok(a.status === 400 && a.j.code === "folder", "a folder: 400, choose a file", J(a.j));
writeFileSync(join(docs, "big.md"), "x".repeat(2 * 1024 * 1024 + 10));
a = await read({ kind: "file", path: join(docs, "big.md") }); ok(a.status === 413, "a file over 2 MB: 413");
writeFileSync(join(docs, "spec.pdf"), "%PDF-1.4");
a = await read({ kind: "file", path: join(docs, "spec.pdf") }); ok(a.status === 400 && /PDF/.test(a.j.error), "a PDF: 400, paste its text", J(a.j));
writeFileSync(join(docs, "run.sh"), "echo hi");
a = await read({ kind: "file", path: join(docs, "run.sh") }); ok(a.status === 400 && a.j.code === "unsupportedType", "another type: 400 with the types Studio reads", J(a.j));
// .docx through textutil: an argument vector, never a shell
writeFileSync(join(docs, "Ledger plan; rm -rf ~.docx"), "PK fake");
runs = [];
a = await read({ kind: "file", path: join(docs, "Ledger plan; rm -rf ~.docx") });
ok(a.status === 200 && a.j.title === "Ledger plan" && a.j.goal === "Keep both ledgers for a week.", "a .docx through textutil", J(a.j));
ok(runs.length === 1 && runs[0].cmd === "textutil" && J(runs[0].args.slice(0, 5)) === J(["-noload", "-nostore", "-convert", "txt", "-stdout"]) && runs[0].args.length === 6,
  "textutil -noload -nostore -convert txt -stdout <path>: it loads nothing a document points at, the path one argument", J(runs));
ok(String(runs[0]?.args[5] ?? "").endsWith(".docx") && runs[0]?.args.length === 6 && runs[0].args[5] !== join(docs, "Ledger plan; rm -rf ~.docx"), "textutil reads Studio's own copy of the bytes it checked, never the captain's path again", runs[0].args[5]);
runAnswer = { code: 1, stdout: "", stderr: "textutil: error reading" };
a = await read({ kind: "file", path: join(docs, "Ledger plan; rm -rf ~.docx") }); ok(a.status === 400 && a.j.code === "unreadable" && !/error reading/.test(J(a.j)), "textutil failing: 400, its output not passed on", J(a.j));
writeFileSync(join(docs, "export.doc"), "MIME-Version: 1.0\r\nContent-Type: text/html\r\n\r\n<html><body><h1>Wiki export</h1><p>From the wiki.</p></body></html>");
runs = [];
a = await read({ kind: "file", path: join(docs, "export.doc") }); ok(a.status === 200 && a.j.title === "Wiki export" && runs.length === 0, "a Confluence .doc (HTML inside) is read as HTML", J(a.j));
platform = "linux"; runs = [];
a = await read({ kind: "file", path: join(docs, "Ledger plan; rm -rf ~.docx") }); ok(a.status === 501 && a.j.code === "unsupported" && /macOS only/.test(a.j.error) && runs.length === 0, "off macOS a .docx is 501 macOS only, textutil not run", J(a.j));
a = await read({ kind: "file", path: join(docs, "export.doc") }); ok(a.status === 200 && a.j.title === "Wiki export", "off macOS an HTML .doc still reads");
platform = "darwin"; runAnswer = { code: 0, stdout: "Ledger plan\n", stderr: "" };

// text and links
a = await read({ kind: "text", text: "# Pasted\n\n- [ ] one" }); ok(a.status === 200 && a.j.title === "Pasted" && a.j.materials.length === 0 && a.j.from.kind === "text", "pasted text", J(a.j));
a = await read({ kind: "url", url: "https://wiki.example.com/x" }); fetched = [];
ok(a.status === 200 && a.j.notes[0].code === "urlNotRead" && a.j.materials[0].ref === "https://wiki.example.com/x" && fetched.length === 0, "a link: not fetched, one link material and a note", J(a.j));
a = await read({ kind: "text", text: "x".repeat(2 * 1024 * 1024 + 1) }); ok(a.status === 413, "pasted text over 2 MB: 413");
a = await read({ kind: "mystery" }); ok(a.status === 400 && a.j.error && a.j.tw, "an unknown source: 400 in both languages", J(a.j));
a = await call("POST", "/api/missions/intake", undefined); ok(a.status === 400, "no body: 400");

// who may read
runs = []; fetched = [];
ok((await call("GET", "/api/missions/intake")).status === 405, "a GET: 405");
a = await read({ kind: "github", ref: "acme/api#12" }, { session: false }); ok(a.status === 401, "no session: 401");
a = await read({ kind: "github", ref: "acme/api#12" }, { kind: "phone" }); ok(a.status === 403 && a.j.code === "desktopOnly", "a phone: 403 desktopOnly");
ok(fetched.length === 0 && runs.length === 0, "a refused request reads nothing");

// the overview tells the page whether to offer Finder
ok((await call("GET", "/api/missions")).j.pathPicker === false, "the overview without a picker: pathPicker false");
R = routes({ picker: true });
ok((await call("GET", "/api/missions")).j.pathPicker === true, "with one on the Mac: true");
ok((await call("GET", "/api/missions", undefined, { kind: "phone" })).j.pathPicker === false, "on a phone: false");

// create, in one write
let c = await call("POST", "/api/missions", { title: "Ledger cutover", goal: "One ledger.", done: ["Cut over", { text: "Backfill done", checked: true }, { text: "  " }, ""],
  materials: [{ kind: "pr", ref: "acme/api#13", title: "acme/api#13 Port ledger" }, { kind: "link", ref: "https://example.com/runbook", title: "Runbook" }, { kind: "link", ref: "https://example.com/runbook" }, { kind: "file", ref: "~/docs/plan.md", title: "plan.md" }],
  prs: ["acme/api#13", "ACME/api#13"] });
ok(c.status === 201 && c.j.id === "M-01", "create with done objects, materials and PRs: 201", J(c.j));
ok(J(c.j.done.map((d: any) => [d.id, d.text, d.checked])) === J([["d1", "Cut over", false], ["d2", "Backfill done", true]]), "done items: text or {text, checked}; blank ones skipped", J(c.j.done));
ok(J(c.j.materials.map((m: any) => [m.id, m.kind, m.ref, m.title, m.source])) === J([["m1", "pr", "acme/api#13", "acme/api#13 Port ledger", "manual"], ["m2", "link", "https://example.com/runbook", "Runbook", "manual"], ["m3", "file", "~/docs/plan.md", "plan.md", "manual"]]), "materials: checked, a repeat dropped", J(c.j.materials));
ok(J(c.j.prs) === J(["acme/api#13"]), "PRs: linked once, whatever the case", J(c.j.prs));
for (const [body, what] of [
  [{ title: "x", materials: [{ kind: "link", ref: "https://example.com/ok" }, { kind: "link", ref: "javascript:alert(1)" }] }, "one bad material"],
  [{ title: "x", materials: [{ kind: "file", ref: "relative/path" }] }, "a relative file"],
  [{ title: "x", materials: [{ kind: "nope", ref: "a" }] }, "an unknown material kind"],
  [{ title: "x", prs: ["acme/api"] }, "a PR that is not owner/repo#N"],
  [{ title: "x", prs: "acme/api#1" }, "prs that is not a list"],
  [{ title: "x", materials: {} }, "materials that is not a list"],
  [{ title: "x", done: [{ text: "a", checked: "yes" }] }, "checked that is not true or false"],
  [{ title: "x", done: [42] }, "a done item that is neither text nor {text}"],
  [{ title: "x", done: Array.from({ length: 101 }, (_, i) => `d${i}`) }, "101 done items"],
  [{ title: "x", materials: Array.from({ length: 101 }, (_, i) => ({ kind: "file", ref: `/x/${i}` })) }, "101 materials"],
  [{ title: " ", done: ["a"] }, "a blank title"],
] as [unknown, string][]) { const r = await call("POST", "/api/missions", body); ok(r.status === 400 && typeof r.j.error === "string", `create refuses ${what} (400)`, J(r.j)); }
ok(await missions() === 1, "and a refused create creates nothing");
ok((await call("POST", "/api/missions", { title: "Next" })).j.id === "M-02", "no id was used up by a refused create (the next is M-02)");
ok((await call("POST", "/api/missions", { title: "Plain", goal: "g", done: ["a"] })).status === 201, "the old body still creates");
// ---------- hostile input: drafting stays fast, a file read never blocks ----------
// each timing runs in its own process, so a slow regular expression fails here instead of hanging the suite
const timed = (expr: string) => {
  const code = `import { draftFromText } from ${J(join(import.meta.dir, "../src/mission-intake.ts"))}; const text = ${expr}; const t = performance.now(); draftFromText({ text, source: { kind: "text" } }); console.log(performance.now() - t);`;
  const r = spawnSync("bun", ["-e", code], { encoding: "utf8", timeout: 15_000 });
  // a run killed at the timeout prints nothing: Infinity, never 0
  const last = (r.stdout ?? "").trim().split("\n").pop() ?? "", ms = /^\d+(\.\d+)?$/.test(last) ? Number(last) : Infinity; return ms;
};
for (const [expr, what] of [
  [`"# a" + " ".repeat(65000) + "x"`, "a 65k heading line of spaces"],
  [`"[".repeat(65000)`, "a 65k line of ["],
  [`"![".repeat(32000)`, "a 65k line of !["],
  [`"[a](" + "b".repeat(65000)`, "a link that never closes"],
  [`"https://example.com/" + ".".repeat(65000) + "x"`, "a 65k link with a punctuation run"],
  [`"see https://example.com/a" + ")".repeat(65000) + " end"`, "a link followed by 65k brackets"],
  [`"**".repeat(32000) + "x"`, "a 65k line of **"],
  [`"Acceptance criteria" + ".".repeat(65000) + "x"`, "a 65k section-name line of dots"],
  [`"- ".repeat(32000) + "x"`, "a 65k line of - -"],
  [`("# a" + " ".repeat(2000) + "x\\n").repeat(500)`, "500 heading lines of 2k spaces"],
  // under LONG_LINE (8 KB), where the bounded patterns themselves run
  [`("[".repeat(8000) + "\\n").repeat(8)`, "8 lines of 8k ["],
  [`("![".repeat(4000) + "\\n").repeat(8)`, "8 lines of 4k !["],
  [`("https://example.com/a" + ".".repeat(7000) + "x\\n").repeat(8)`, "8 links each with a 7k punctuation run"],
  [`("Acceptance criteria" + ".".repeat(7000) + "x\\n").repeat(8)`, "8 section-name lines of 7k dots"],
] as [string, string][]) { const ms = timed(expr); ok(ms < 200, `${what} drafts in under 200 ms`, `${ms} ms`); }
for (const [html, what] of [['<a href="https://example.com/x">', "links"], ["<script>", "scripts"], ["<!--", "comments"], ["<li class='", "list items"], ["<input ", "inputs"], ["<a ", "anchors"], ["<", "brackets"]] as [string, string][]) {
  const t = performance.now(); htmlToText(html.repeat(65000)); const ms = performance.now() - t; ok(ms < 200, `HTML with 65k unclosed ${what} converts in under 200 ms`, `${ms} ms`); }
{ const t = performance.now(); draftFromText({ text: "<!--".repeat(65000), source: { kind: "text" } }); const ms = performance.now() - t; ok(ms < 200, "a 65k run of unclosed comments drafts in under 200 ms", `${ms} ms`); }
// an unclosed link ends at the next block, list item or heading; link text broken over lines keeps its text and a bare URL
{ const t = htmlToText('<p>See <a href="https://example.com/r">runbook</p><h2>Done when</h2><ul><li>One</li><li>Two</li></ul>');
  const d = draftFromText({ text: t, source: { kind: "text" } });
  ok(J(d.done.map((x) => x.text)) === J(["One", "Two"]) && /\[runbook\]\(https:\/\/example\.com\/r\)/.test(t), "an unclosed <a> ends at the next block: the list after it is untouched", J([t, d.done]));
  const u = htmlToText('<a href="https://example.com/r">one<br>two</a>');
  ok(!/\]\(/.test(u) && /one/.test(u) && /two/.test(u) && /https:\/\/example\.com\/r/.test(u), "link text over two lines: the text and the bare URL, no [..](..)", u);
  ok(htmlToText('<td><a href="https://example.com/c">cell</td><td>next</td>').includes("[cell](https://example.com/c)") && !/next\]/.test(htmlToText('<td><a href="https://example.com/c">cell</td><td>next</td>')), "an unclosed link in a table cell ends with the cell"); }
// a script or style closed with a space or a newline before ">" is still dropped; </scripts> does not close it
for (const close of ["</script >", "</script\n>", "</SCRIPT\t>", "</script foo>"]) { const t = htmlToText(`<p>Before</p><script>var secret = 1;${close}<p>After</p>`); ok(!/secret/.test(t) && /Before/.test(t) && /After/.test(t), `a script closed by ${J(close)} is dropped`, t); }
ok(htmlToText("<style>x{}</styles><p>Kept</p>").includes("x{}"), "</styles> does not close a <style> (an unclosed one is kept)");
ok(/^Site$/m.test(htmlToText("<head><title>x</title></head><header>Site</header><p>Body</p>")) && /Body/.test(htmlToText("<header>Site</header><p>Body</p>")), "<header> is not <head>: its text stays");

// a FIFO answers at once (a read would wait for a writer forever); a symlink is read only when its target's type is allowed
{ const fifo = join(docs, "pipe.md"); spawnSync("mkfifo", [fifo]);
  const t = performance.now(), race = await Promise.race([read({ kind: "file", path: fifo }), new Promise<null>((r) => setTimeout(() => r(null), 3000))]);
  ok(race !== null && race.status === 400 && race.j.code === "notAFile" && performance.now() - t < 1000, "a FIFO named .md: 400 notAFile at once", J(race)); }
// the extension is checked on the link's target before anything is opened: a link to a device is never opened
symlinkSync("/dev/zero", join(docs, "zero.md"));
a = await read({ kind: "file", path: join(docs, "zero.md") }); ok(a.status === 400 && a.j.code === "unsupportedType", "a symlink x.md to /dev/zero is refused by its target's type, before any open", J(a.j));
symlinkSync("/etc/hosts", join(docs, "hosts.md"));
a = await read({ kind: "file", path: join(docs, "hosts.md") });
ok(a.status === 400 && a.j.code === "unsupportedType" && !/localhost/.test(J(a.j)), "a symlink x.md to /etc/hosts is refused: its target's type is not one Studio reads", J(a.j));
writeFileSync(join(docs, "real-notes.md"), "# Linked notes\n");
symlinkSync(join(docs, "real-notes.md"), join(docs, "alias.md"));
a = await read({ kind: "file", path: join(docs, "alias.md") }); ok(a.status === 200 && a.j.title === "Linked notes", "a symlink to a Markdown file reads its target", J(a.j));
symlinkSync(join(docs, "real-notes.md"), join(docs, "alias.txt.docx"));
runs = [];
a = await read({ kind: "file", path: join(docs, "alias.txt.docx") }); ok(a.status === 200 && runs.length === 0 && a.j.title === "Linked notes", "a symlink is read by its target's type (a .docx name over a .md file is read as Markdown)", J(a.j));
ok(readFileSync(join(docs, "real-notes.md"), "utf8") === "# Linked notes\n", "reading changes nothing");
end();
