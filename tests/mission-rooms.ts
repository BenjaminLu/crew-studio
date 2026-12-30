import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
import { checkedTempDir, assertTempRepo } from "./lib/git-hygiene.mjs"; // repositories only in checked temp folders
// A Mission's materials and their rooms (docs/units/review-room.md, "A document by identity" and "What a room tells a Mission"):
// two files of one name are two rooms, one file with new text is its room's next version; a room keeps how the Mission that
// first opened it wants it to start, and its first page is made so; and what a Mission's row reads of a room (facts, qa) comes from Studio's own files: no
// git, no GitHub, nothing written, nothing marked read, no cost. Stub providers, a local bare repository, a stub GitHub
// adapter; temporary data only.        bun tests/mission-rooms.ts
import { chmodSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { harness, suite, until } from "./rt-harness";
const { ok, end } = suite("mission-rooms");
const { bundledText } = await import("../src/bundled");
const { installStaffingGuard, StaffingStore } = await import("../src/domain/staffing");
const { installReviewRoom, ROOM_ID } = await import("../src/domain/review-room");
const { docRoomId, materialRoomId } = await import("../src/domain/review-doc");
const { BATON_PIN } = await import("../src/domain/review-baton");
const { Projects } = await import("../src/doors");
const { must, setGitHome } = await import("../src/git");

const b64 = (t: string) => Buffer.from(t).toString("base64");
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const refused = async (f: () => any) => { try { await f(); return null; } catch (e: any) { return e; } };
/** a stub provider that runs the scripted tool calls through Studio's real tool route, then ends its round */
function scriptedTutor(script: any[][]) {
  return (id: string, model: string) => ({ id, model, sandboxFree: true, start(_system: string, _tools: any[], ctx: any) {
    return { interrupt() {}, async *send(_text: string) {
      for (const [name, args] of script.shift() ?? []) {
        if (name === "msg") { yield { type: "delta", text: args } as any; yield { type: "message", text: args } as any; continue; }
        if (name === "wait") { await args; continue; }
        if (name === "fail") throw new Error(args);
        const res = await fetch(`${ctx.studioUrl}/api/tools/${name}`, { method: "POST", headers: { "content-type": "application/json", "x-crew-tool-token": ctx.token }, body: JSON.stringify(args) }); const j = await res.json();
        yield { type: "toolStart", id: name, name, args } as any; yield { type: "toolEnd", id: name, rows: null, error: j?.error ?? null, result: JSON.stringify(j) } as any; }
      yield { type: "turnEnd", status: "ok", usage: { usd: 0.02, inTokens: 1, outTokens: 1 } } as any; } }; } });
}
const baton = (t: string) => [["out_write", { path: ".baton/packet.json", content: "{}" }], ["out_write", { path: "index.html", content: `<!doctype html><title>${t}</title><h1>${t}</h1>` }], ["explain_done", { entry: "index.html", summary: t }], ["msg", "Done."]];
const answer = (t: string) => [["explain_answer", { answer: t, cites: [] }]];

// ---------- "GitHub": a bare repository for a directory, a stub adapter (GET only, no commits to fetch) for pull requests ----------
const tmp = checkedTempDir("crew-mission-rooms-"); setGitHome(join(tmp, "git-home"));
const bare = join(tmp, "kit.git"), work = join(tmp, "work"); mkdirSync(work); for (const d of [bare, work]) assertTempRepo(d);
must(tmp, ["init", "-q", "--bare", bare]); must(work, ["init", "-qb", "main"]); writeFileSync(join(work, "README.md"), "# kit\n");
must(work, ["add", "README.md"]); must(work, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "kit"]); must(work, ["branch", "plain"]); must(work, ["push", "-q", bare, "main", "plain"]);
const PULL: any = { number: 7, state: "open", merged: false, draft: false, title: "Retry once", body: "", html_url: "https://github.com/acme/kit/pull/7", user: { login: "octo" }, head: { sha: "a".repeat(40), ref: "retry" }, base: { ref: "main", repo: { full_name: "acme/kit" } } };
let asked = 0;
const adapter: any = { grant: { repository: "acme/kit" }, async remoteRead(kind: string) { asked++; return kind === "pull" ? { ...PULL } : []; }, async fetchPull() { asked++; throw new Error("offline"); } };

const H = await harness([bundledText("workflows/v2/review-room-doc-host.wf.yaml")!]), E = H.engine;
writeFileSync(join(H.data, "projects.json"), JSON.stringify([{ id: "kit", name: "kit", path: work, base: "main", sensitive: [], proposed: null, proposedAt: null, approvedAt: null, enabled: true, github: { mode: "simulator", repository: "acme/kit" } }]));
installStaffingGuard(E, new StaffingStore(H.data), (pid: string) => ({ namespace: "git" as const, id: pid, identity: `mission-${pid}` }));
// a repository no project is connected to is read read-only (tests/review-room-pr-any.ts): here GitHub hides every one, and there is no gh login
const hidden = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => Response.json({ message: "Not Found" }, { status: 404 }) });
const install = () => installReviewRoom(E, { dataDir: H.data, projects: new Projects(H.data), github: () => adapter, githubApi: `http://127.0.0.1:${hidden.port}`, dirRemote: () => `file://${bare}`, ghToken: () => null });
const RR = install(), X = RR.explain, script: any[][] = [], tutor = scriptedTutor(script);
E.deps.selectProvider = async (_x: any, p: any) => ({ ...tutor(p.provider, p.model), reasoningEffort: p.effort ?? null }) as any;
(E.deps as any).usableModels = () => [{ provider: "codex", model: "c-1", efforts: ["medium"], verified: true, runnable: true, isDefault: true }];
const waitRun = async (id: string, n: number) => { await until(() => !X.running(id) && X.view(id).runs.find((x: any) => x.n === n)?.status !== "running", 60000); return X.view(id).runs.find((x: any) => x.n === n); };
const pageIn = async (id: string) => { const o: any = X.offer(id, "studio-baton", "generate"); if (o.error) throw Object.assign(new Error(o.error), { code: o.code });
  const s: any = await X.generate(id, { skill: "studio-baton", confirm: o.hash, prompt: o.prompt.text }, "captain"); return waitRun(id, s.running ?? X.view(id).runs.at(-1)?.n); };
/** a question the captain confirms; started: its run going, not waited for */
const askStart = async (id: string, question: string) => { const q: any = await refused(() => X.ask(id, { question, version: 1 }, "captain")); const s: any = await X.ask(id, { question, version: 1, confirm: q.offer.hash }, "captain"); return s.running ?? X.view(id).runs.at(-1)?.n; };
const askIn = async (id: string, question: string) => waitRun(id, await askStart(id, question));
const docs = join(H.data, "review-room", "doc"), record = (dir: string, id: string) => JSON.parse(readFileSync(join(H.data, "review-room", dir, `${id}.json`), "utf8"));
/** every file under Studio's review-room folder, with its bytes and time: what a read may not change */
const snapshot = () => { const out: string[] = []; const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else out.push(`${p} ${statSync(p).mtimeMs} ${sha(readFileSync(p, "latin1"))}`); } };
  walk(join(H.data, "review-room")); return out.sort().join("\n"); };
const S1 = { mission: "M-01", skill: "studio-baton", prompt: "Cite lines." }, S2 = { mission: "M-02", skill: "slides", prompt: "Ten slides." };

try {
  // ---------- a document's room by its identity ----------
  const idA = "file:/w/a/README.md", idB = "file:/w/b/README.md";
  const A: any = await RR.openDoc({ name: "README.md", base64: b64("# A") }, "captain", { identity: idA, start: S1 });
  const B: any = await RR.openDoc({ name: "README.md", base64: b64("# B") }, "captain", { identity: idB });
  ok(A.id !== B.id && A.id === materialRoomId(idA) && B.id === materialRoomId(idB) && ROOM_ID.test(A.id), "two files of one name are two rooms", JSON.stringify([A.id, B.id]));
  ok(A.id === `DOC-${sha(`material\0${idA}`).slice(0, 12)}` && materialRoomId("README.md") !== docRoomId("README.md"), "an identity's id is its own sha256, apart from a name's");
  const A2: any = await RR.openDoc({ name: "README.md", base64: b64("# A, revised") }, "captain", { identity: idA, start: S2 });
  ok(A2.id === A.id && A2.added.n === 2 && A2.added.of === 2 && A2.added.existing && !A2.added.again, "the same file with new text is the next version", JSON.stringify(A2.added));
  const again: any = await RR.openDoc({ name: "README.md", base64: b64("# A, revised") }, "captain", { identity: idA });
  ok(again.added.again && again.added.of === 2, "the same text again is no new version", JSON.stringify(again.added));
  const named: any = await RR.openDoc({ name: "README.md", base64: b64("# A") }, "captain"), blank: any = await RR.openDoc({ name: "README.md", base64: b64("# A") }, "captain", { identity: "" });
  ok(named.id === docRoomId("README.md") && blank.id === named.id, "an upload without identity keeps its old id");
  { const idC = "note:M-01/m1", both: any[] = await Promise.all(["# one", "# two"].map((t) => RR.openDoc({ title: "Note", text: t }, "captain", { identity: idC })));
    ok(both.map((x) => x.added.n).join() === "1,2" && record("doc", materialRoomId(idC)).docs.length === 2, "two uploads of one identity at once are two versions, neither lost", JSON.stringify(both.map((x) => x.added))); }

  // ---------- how a room starts: kept once, when the room is made ----------
  ok(JSON.stringify(record("doc", A.id).start) === JSON.stringify(S1), "a document room keeps the start of the Mission that made it; a second open with another start leaves the first", JSON.stringify(record("doc", A.id).start));
  ok(!("start" in record("doc", B.id)) && !("start" in record("doc", named.id)), "a room opened with no start has none");
  await RR.openDoc({ name: "README.md", base64: b64("# B, revised") }, "captain", { identity: idB, start: S1 });
  ok(!("start" in record("doc", B.id)), "a room already there never gains a start");
  const dirUrl = "https://github.com/acme/kit/tree/main", D: any = await RR.openDir(dirUrl, S1); await RR.openDir(dirUrl, S2);
  // its commit gone from Studio's copy: it is fetched again into the same room
  rmSync(join(H.data, "review-room", "cache"), { recursive: true, force: true }); await RR.openDir(dirUrl, S2);
  ok(JSON.stringify(record("dir", D.id).start) === JSON.stringify(S1), "a directory's room too, also when its commit is fetched again", JSON.stringify(record("dir", D.id).start));
  const P: any = await RR.openPr(PULL.html_url, S1); await RR.openPr(PULL.html_url, S2);
  ok(JSON.stringify(record("pr", P.id).start) === JSON.stringify(S1), "a pull request's room too", JSON.stringify(record("pr", P.id).start));
  ok(!("start" in record("dir", (await RR.openDir("https://github.com/acme/kit/tree/plain") as any).id)), "a directory opened by its address alone has none");

  // ---------- a room's facts ----------
  ok(RR.facts("DOC-ffffffffffff") === null && RR.facts("PR-ffffffffffff-1") === null && RR.facts("DIR-ffffffffffff-ffffffffffff") === null && RR.facts("SC-999") === null && RR.facts("R-999") === null, "no such room has no facts");
  ok(["", "../x", "M-01", null, undefined, 7, {}].every((x) => RR.facts(x as any) === null && RR.qa(x as any, 10).length === 0), "a malformed id gives null (and no questions), never an error");
  const f0 = RR.facts(A.id)!;
  ok(JSON.stringify(f0) === JSON.stringify({ id: A.id, kind: "doc", head: A2.room.head, open: true, running: false, archived: false, answered: 0, last: null, pages: [] }), "a room nothing ran in yet: no question, no page", JSON.stringify(f0));
  script.push(baton("A v1")); const p1 = await pageIn(A.id); ok(p1?.status === "done", "fixture: one page", p1?.error);
  const long = `Two options: ${"the reason. ".repeat(120)}end`;
  script.push(answer(long)); const q1 = await askIn(A.id, "Why two options?"); ok(q1?.status === "done", "fixture: one answered question", q1?.error);
  const before = snapshot(), asks0 = asked, f = RR.facts(A.id)!;
  ok(f.answered === 1 && f.last!.question === "Why two options?" && f.last!.status === "done" && f.last!.at === q1.at && f.pages.map((p) => p.n).join() === "1" && f.pages[0].skill === X.view(A.id).versions[0].skill.name && !!f.pages[0].at && f.head === A2.room.head, "facts: questions, the last one, pages, head", JSON.stringify(f));
  ok(!/usd|cost|token|price/i.test(JSON.stringify([f, RR.qa(A.id, 10)])), "facts and questions carry no cost");
  ok(RR.list().find((x: any) => x.id === A.id)?.zone === "waiting" && !record("doc", A.id).read, "reading facts does not mark the room's page read: it still waits for the captain");

  // ---------- no git, no GitHub, no write ----------
  const cache = join(H.data, "review-room", "cache"); renameSync(cache, `${cache}-away`);
  const fd = RR.facts(D.id), fp = RR.facts(P.id); renameSync(`${cache}-away`, cache);
  ok(fd?.kind === "dir" && fd.open && /^[0-9a-f]{40}$/.test(fd.head ?? "") && fp?.kind === "pr" && fp.open && fp.head === PULL.head.sha, "a directory's and a pull request's facts need no repository", JSON.stringify([fd, fp]));
  ok(asked === asks0 && snapshot() === before, "reading facts and questions asks GitHub nothing and writes nothing");
  PULL.state = "closed"; PULL.merged = true; await RR.openPr(PULL.html_url);
  ok(RR.facts(P.id)!.open === false, "a merged pull request's room is not open (it still takes runs)");

  // ---------- a question running, failed, long ----------
  let go = () => {}; script.push([["wait", new Promise<void>((r) => { go = r; })], ...answer("Second.")]);
  const n2 = await askStart(A.id, "And the third?"), mid = RR.facts(A.id)!; go(); await waitRun(A.id, n2);
  ok(mid.running && mid.answered === 1 && mid.last!.question === "And the third?" && mid.last!.status === "running" && !RR.facts(A.id)!.running, "a question being answered is the last one, not yet answered", JSON.stringify(mid));
  script.push([["fail", "the provider stopped"]]); const bad = await askIn(A.id, `Why ${"x".repeat(400)}`), g = RR.facts(A.id)!;
  ok(bad?.status === "failed" && g.answered === 2 && g.last!.status === "failed" && g.last!.question.length === 200, "a failed question is the last one, with its status, never counted as answered; the last question is cut at 200 characters", JSON.stringify({ s: bad?.status, a: g.answered, l: g.last }));
  const all = RR.qa(A.id, 10);
  ok(all.map((x) => x.question).join("|") === "Why two options?|And the third?" && all[0].answer === q1.answer && all[0].answer.length > 1000 && all[0].version === 1 && all[0].n === q1.n && all[0].at === q1.at, "qa: the answered questions, newest last, each with its whole answer and the version it was about", JSON.stringify(all.map((x) => [x.n, x.version, x.question, x.answer.length])));
  ok(RR.qa(A.id, 1).map((x) => x.question).join() === "And the third?" && RR.qa(A.id, 0).length === 0 && RR.qa(A.id, -1).length === 0 && RR.qa(B.id, 10).length === 0 && RR.qa("DOC-ffffffffffff", 10).length === 0, "qa's limit keeps the newest; none asked for, none asked, or no room: none");
  RR.archive(A.id, true, "captain"); ok(RR.facts(A.id)!.archived === true, "an archived room says so");

  // ---------- a Mission's default makes a new room's first page ----------
  const sk = join(tmp, "slides"); mkdirSync(sk); writeFileSync(join(sk, "SKILL.md"), "---\nname: slides\ndescription: A short deck about a document.\n---\n# Slides\n\nWrite index.html.\n");
  E.skillLibrary().importFolder(sk, "captain"); ok(E.skillLibrary().library().some((x: any) => x.id === "slides"), "fixture: slides is in Studio's library");
  const put = async (key: string, text: string, start?: any) => (await RR.openDoc({ name: `${key}.md`, base64: b64(text) }, "captain", { identity: `file:/w/${key}.md`, start }) as any).id as string;
  const auto = async (id: string, retry = false) => { const n = X.view(id).runs.length; await X.auto(id, "captain", retry); const run = X.view(id).runs.at(-1); return X.view(id).runs.length > n ? waitRun(id, run!.n) : null; };
  const FIRST = { mission: "M-01", skill: BATON_PIN.id, prompt: "Cite GitHub lines." };
  const r1 = await put("first", "# First", FIRST);
  ok(JSON.stringify(X.view(r1).first) === JSON.stringify({ mission: "M-01", skill: BATON_PIN.id, missing: false }) && X.view(r1).auto.due === true, "a room with no page says which Mission its first page is for", JSON.stringify([X.view(r1).first, X.view(r1).auto]));
  script.push(baton("first v1")); const a1 = await auto(r1);
  ok(a1?.opened === true && a1.status === "done" && X.view(r1).versions[0]?.prompt === "Cite GitHub lines.", "baton starts by itself with the Mission's instructions", JSON.stringify([a1?.status, a1?.error, a1?.prompt]));

  const r2 = await put("deck", "# Deck", { mission: "M-01", skill: "slides", prompt: "Ten slides." }), v2 = X.view(r2);
  ok(v2.selected?.id === "slides" && v2.auto.due === false && v2.auto.why === "unpinned" && (await auto(r2)) === null, "another skill is picked but does not start", JSON.stringify([v2.selected, v2.auto]));
  const o2: any = X.offer(r2, "slides", "generate", null);
  ok(o2.prompt.text === "Ten slides." && o2.prompt.source === "mission", "its confirmation is filled with the Mission's instructions", JSON.stringify(o2.prompt?.source));
  X.setDefaultPrompt({ skill: "slides", text: "My default." });
  ok((X.offer(r2, "slides", "generate") as any).prompt.source === "mission" && (X.offer(r2, "slides", "generate", undefined, "Mine.") as any).prompt.text === "Mine." && (X.offer(r2, "slides", "generate", undefined, "") as any).prompt.source === "given", "the Mission's come before the skill's default, and what the captain gives before both");
  const r4 = await put("blank", "# Blank", { mission: "M-01", skill: "slides", prompt: "  " }), o4 = () => (X.offer(r4, "slides", "generate") as any).prompt;
  ok(o4().text === "My default." && o4().source === "default", "a Mission with no instructions leaves the skill's default", JSON.stringify(o4()));
  X.setDefaultPrompt({ skill: "slides", text: "" }); ok(o4().source === "none", "and, with no default and no last text, none");

  X.select(r2, BATON_PIN.id);
  ok(X.view(r2).selected?.id === BATON_PIN.id && X.view(r2).auto.why === "picked" && (X.offer(r2, BATON_PIN.id, "generate") as any).prompt.source !== "mission" && (X.offer(r2, "slides", "generate") as any).prompt.source === "mission", "a skill the captain picks in the room wins, without the instructions meant for the Mission's skill", JSON.stringify(X.view(r2).auto));

  await put("first", "# First", { mission: "M-02", skill: "slides", prompt: "Ten slides." });
  ok(X.view(r1).first === null && X.view(r1).selected?.id === BATON_PIN.id, "a room that has a page keeps what it had");
  await put("first", "# First, revised"); script.push(baton("first v2")); const a2 = await auto(r1);
  ok(a2?.status === "done" && a2.prompt === "" && (X.offer(r1, BATON_PIN.id, "generate") as any).prompt.source !== "mission", "its next version, for a new head, is made without the Mission's instructions", JSON.stringify([a2?.status, a2?.prompt]));

  const r3 = await put("gone", "# Gone", { mission: "M-01", skill: "gone", prompt: "Draw it." }), v3 = X.view(r3);
  ok(v3.first?.missing === true && v3.first.skill === "gone" && v3.selected?.id === BATON_PIN.id, "a skill no longer there falls back to Studio's default", JSON.stringify([v3.first, v3.selected]));
  script.push(baton("gone v1")); const a3 = await auto(r3);
  ok(a3?.status === "done" && a3.prompt === "", "which starts as it does today, without instructions meant for the skill that is gone", JSON.stringify([a3?.status, a3?.prompt]));

  const r5 = await put("retry", "# Retry", FIRST); script.push([["fail", "the provider stopped"]]); const b1 = await auto(r5);
  ok(b1?.status === "failed" && X.view(r5).first?.mission === "M-01" && (X.offer(r5, BATON_PIN.id, "generate") as any).prompt.source === "mission" && (await auto(r5)) === null, "a first run that failed leaves the Mission's default in force, and is not retried by itself", JSON.stringify([b1?.status, X.view(r5).first]));
  script.push(baton("retry v1")); const b2 = await auto(r5, true);
  ok(b2?.status === "done" && b2.prompt === "Cite GitHub lines." && X.view(r5).first === null, "Try again uses the Mission's instructions", JSON.stringify([b2?.status, b2?.prompt]));

  const r6 = await put("other", "# Other", FIRST); X.setSettings({ autoRun: false });
  ok(X.view(r6).auto.why === "off" && (await auto(r6)) === null && X.view(r6).first?.skill === BATON_PIN.id, "with starting by itself off, a Mission's default starts nothing");
  X.setSettings({ autoRun: true, defaultSkill: "slides" }); script.push(baton("other v1")); const c1 = await auto(r6);
  ok(c1?.status === "done" && c1.prompt === "Cite GitHub lines." && c1.skill.id === BATON_PIN.id, "a Mission's baton starts by itself also when Studio's default is another skill", JSON.stringify([c1?.status, X.view(r6).auto]));
  await put("other", "# Other, revised"); ok(X.view(r6).auto.due === false && X.view(r6).auto.why === "picked", "once it has a page, Studio's own default decides again", JSON.stringify(X.view(r6).auto));
  X.setSettings({ defaultSkill: BATON_PIN.id });
  ok(X.view(B.id).first === null && X.view(B.id).selected?.id === BATON_PIN.id, "a room made by no Mission has no such default");

  // ---------- a Mission's instructions are its own: never another room's "last used" text ----------
  { const last = (skill: string) => (X.prompts() as any).skills[skill]?.last ?? "", fill = (id: string, skill: string) => (X.offer(id, skill, "generate") as any).prompt;
    /** the captain confirms a first page with this text (none given: the confirmation's own, unedited) */
    const confirm = async (id: string, skill: string, text?: string) => { const o: any = X.offer(id, skill, "generate", undefined, text ?? null); script.push(baton("page")); const s: any = await X.generate(id, { skill, confirm: o.hash, prompt: o.prompt.text }, "captain"); return waitRun(id, s.running ?? X.view(id).runs.at(-1)?.n); };
    const plain = await put("plain", "# Plain"), n1 = await confirm(plain, BATON_PIN.id, "My own words.");
    ok(n1?.status === "done" && last(BATON_PIN.id) === "My own words.", "fixture: what the captain typed is remembered", JSON.stringify([n1?.error, last(BATON_PIN.id)]));
    const m1 = await put("own-auto", "# Own", FIRST); script.push(baton("own v1")); const n2 = await auto(m1), other = await put("plain2", "# Plain 2");
    ok(n2?.status === "done" && n2.prompt === FIRST.prompt && fill(other, BATON_PIN.id).text === "My own words." && fill(other, BATON_PIN.id).source === "last", "a Mission's instructions, started by itself, do not fill another room: the text remembered before stays", JSON.stringify([n2?.prompt, fill(other, BATON_PIN.id).text]));
    const m2 = await put("own-deck", "# Deck 2", { mission: "M-01", skill: "slides", prompt: "Ten slides." }), n3 = await confirm(m2, "slides");
    ok(n3?.status === "done" && n3.prompt === "Ten slides." && last("slides") === "" && fill(other, "slides").source === "none", "nor when the captain confirmed them unedited", JSON.stringify([n3?.status, n3?.error, n3?.prompt, last("slides")]));
    const m3 = await put("own-edit", "# Deck 3", { mission: "M-01", skill: "slides", prompt: "Ten slides." }), n4 = await confirm(m3, "slides", "Ten slides, in two parts.");
    ok(n4?.status === "done" && fill(other, "slides").text === "Ten slides, in two parts." && fill(other, "slides").source === "last", "what the captain edited is remembered, in a Mission's room too", JSON.stringify([n4?.status, last("slides")]));
    const n5 = await confirm(m3, "slides", "Ten slides."); ok(n5?.status === "done" && last("slides") === "Ten slides.", "in a room that has a page the same words are the captain's, remembered as before", JSON.stringify([n5?.status, last("slides")])); }

  // ---------- an error that is no refusal is said once, never thrown ----------
  { const bid = await put("broken", "# Broken"), dir = join(docs, `${bid}-explain`); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, "state.json"), '{"schema":1}');
    const R = install(), said: string[] = [], err = console.error; console.error = (...a: any[]) => { said.push(a.map(String).join(" ")); };
    let got: any[] = []; try { got = [R.facts(bid), R.facts(bid), R.qa(bid, 5), R.facts("DOC-ffffffffffff"), R.facts("../x"), R.qa("SC-999", 5)]; } finally { console.error = err; }
    ok(got[0] === null && got[1] === null && got[2].length === 0 && said.length === 1 && said[0].includes(bid), "facts and qa of a room Studio cannot read: null and none, logged once for the room; no such room is not logged", JSON.stringify(said)); }

  // ---------- another Studio process reads the same files ----------
  const R2 = install(), h = R2.facts(A.id)!;
  ok(JSON.stringify(h) === JSON.stringify(RR.facts(A.id)) && R2.qa(A.id, 10).length === 2 && R2.explain.view(r2).first?.skill === "slides" && JSON.stringify(record("doc", A.id).start) === JSON.stringify(S1), "after a restart the facts, the questions and the start are the same", JSON.stringify(h));

  // ---------- a room's file Studio cannot read is never written over: an open says so ----------
  { const kinds: [string, string, (r: any) => Promise<any>][] = [["doc", A.id, (r) => r.openDoc({ name: "README.md", base64: b64("# A, a third time") }, "captain", { identity: idA })], ["dir", D.id, (r) => r.openDir(dirUrl)], ["pr", P.id, (r) => r.openPr(PULL.html_url)]];
    for (const [kind, id, open] of kinds) { const f = join(H.data, "review-room", kind, `${id}.json`), good = readFileSync(f);
      for (const bad of ['{"schema":1,"turns":[', "null", "[]", ""]) { writeFileSync(f, bad); const R = install(), tries: any[] = [];
        for (const go of [() => open(R), async () => R.view(id, true), async () => R.archive(id, true), async () => R.setTutor(id, null, "captain")]) tries.push(await refused(go));
        const heads = kind === "doc" ? readdirSync(join(docs, `${id}-heads`)).length : 2;
        ok(tries.every((e) => e?.code === "damaged" && / \/ .*[\u4e00-\u9fff]/.test(e.message) && !e.message.includes(tmp)) && readFileSync(f, "utf8") === bad && heads === 2, `${kind}: a room file that reads ${JSON.stringify(bad).slice(0, 14)}: refused with its reason, and left byte for byte`, JSON.stringify([tries.map((e) => [e?.code, e?.message]), readFileSync(f, "utf8").slice(0, 80), heads])); }
      writeFileSync(f, good); } }

  // ---------- integrity holds for a room by identity ----------
  writeFileSync(join(docs, `${B.id}-heads`, sha("# B, revised"), "text.md"), "# changed on disk\n"); script.push(baton("never")); const rt = await pageIn(B.id);
  ok(rt?.status === "failed" && /changed on disk since it was uploaded/.test(String(rt.error ?? "")), "a file changed on disk since it was opened fails the run", JSON.stringify(rt && [rt.status, rt.error]));

  // ---------- the Mission routes: any material opens its room (src/mission-rooms.ts), real review room, real files ----------
  { const { createMissionRoutes } = await import("../src/mission-routes"), { MissionStore } = await import("../src/missions"), { ArtifactStore } = await import("../src/artifacts");
    const MR: any = await import("../src/mission-rooms").catch(() => ({}));
    const SESSION = "sess", lib = new ArtifactStore(H.data), home = join(tmp, "home"), f = (...p: string[]) => join(tmp, "files", ...p);
    for (const d of [home, f("a"), f("b"), f("folder.md")]) mkdirSync(d, { recursive: true });
    const fileA = f("a", "README.md"); writeFileSync(fileA, "# A file"); writeFileSync(f("b", "README.md"), "# B file");
    writeFileSync(f("pic.png"), Buffer.from("89504e470d0a1a0a", "hex")); symlinkSync(f("pic.png"), f("notes.md")); writeFileSync(join(H.data, "inner.md"), "# inner");
    const deps = { dataDir: H.data, session: SESSION, home, runs: () => [], openCards: () => [], prRows: () => [{ id: "acme/kit#7", open: false, merged: true, live: true, next: null, envs: [], title: "Retry once", url: PULL.html_url, repo: "acme/kit", number: 7 }] as any,
      rooms: () => RR, skills: () => E.skillLibrary().library().map((s: any) => ({ id: s.id, name: s.name })), artifactDoc: (id: string) => MR.artifactDocument(lib, id) };
    const R: any = createMissionRoutes(deps as any), bodies: string[] = [];
    const call = async (method: string, path: string, body?: any, o: { session?: boolean; kind?: string; raw?: string } = {}) => {
      const req = new Request(`http://127.0.0.1${path}`, { method, headers: { "content-type": "application/json", ...(o.session === false ? {} : { "x-crew-session": SESSION }) }, body: method === "GET" ? undefined : o.raw ?? JSON.stringify(body ?? {}) });
      const res = await R.handle(req, new URL(req.url), { kind: o.kind ?? "desktop" }, method !== "GET"); if (!res) return { status: 404, json: {} as any };
      const t = await res.text(); bodies.push(t); return { status: res.status, json: JSON.parse(t) }; };
    const post = (p: string, b?: any) => call("POST", p, b), get = (p: string) => call("GET", p);
    const S = new MissionStore(H.data), mid = S.create({ title: "Payments migration" }).id, two = S.create({ title: "Docs refresh" }).id, missionFile = join(H.data, "missions", `${mid}.json`);
    const mat = async (kind: string, ref: string, title = "t", m = mid) => (await post(`/api/missions/${m}/materials`, { add: { kind, ref, title } })).json.materials.at(-1).id as string;
    const open = (id: string, body: any = {}, m = mid) => post(`/api/missions/${m}/materials/${id}/room`, body), kept = (id: string, m = mid) => S.get(m)!.materials.find((x) => x.id === id)!;
    const row = async (id: string, m = mid) => (await get(`/api/missions/${m}`)).json.materials.find((x: any) => x.id === id);
    const realFetch = globalThis.fetch, fetches: string[] = []; globalThis.fetch = (async (u: any, i: any) => { if (String(u?.url ?? u).startsWith(`http://127.0.0.1:${hidden.port}/`)) return realFetch(u, i); fetches.push(String(u)); throw new Error("no network"); }) as any;
    try {
      const m1 = await mat("file", fileA), m2 = await mat("file", f("b", "README.md")), m3 = await mat("link", "https://example.com/doc/spec", "Spec"), m4 = await mat("file", f("folder.md")), m5 = await mat("file", f("notes.md")), m6 = await mat("file", join(H.data, "inner.md"));
      const [x, y] = await Promise.all([open(m1), open(m1)]);
      ok(x.status === 200 && x.json.room === y.json.room && kept(m1).room === x.json.room && x.json.href === `#/room/${x.json.room}`, "two clicks at once: one room, kept on the material", JSON.stringify([x, y]));
      ok(RR.facts(x.json.room)?.kind === "doc" && x.json.added.n === 1 && y.json.added.again === true && x.json.gone === null && X.view(x.json.room).runs.length === 0, "the document is in it once, and opening starts no page and asks nothing", JSON.stringify([x.json, y.json]));
      ok((await open(m2)).json.room !== x.json.room, "the other README.md has its own room");
      const other = await mat("file", fileA, "same file", two); ok((await open(other, {}, two)).json.room === x.json.room, "the same file in another Mission is the same room");
      { const bytes = readFileSync(missionFile, "utf8"); await open(m1); ok(readFileSync(missionFile, "utf8") === bytes, "a later click does not write the Mission again"); }
      ok((await row(m1)).facts.id === x.json.room && (await row(m1)).newer === false && (await row(m3)).facts === null, "a row carries its room's facts; none without a room");

      { // its room's file damaged: the row says so, and the file stays
        const f2 = join(docs, `${(await open(m2)).json.room}.json`), good = readFileSync(f2); writeFileSync(f2, "{broken"); const R3: any = createMissionRoutes({ ...deps, rooms: () => fresh3 } as any), fresh3 = install();
        const u = `/api/missions/${mid}/materials/${m2}/room`, req = new Request(`http://127.0.0.1${u}`, { method: "POST", headers: { "content-type": "application/json", "x-crew-session": SESSION }, body: "{}" }), r = await R3.handle(req, new URL(req.url), { kind: "desktop" }, true), j: any = await r.json();
        ok(r.status === 400 && j.code === "damaged" && /cannot be read/.test(j.error) && readFileSync(f2, "utf8") === "{broken", "a material whose room's file is damaged: why, and nothing is written over it", JSON.stringify([r.status, j])); writeFileSync(f2, good); }

      // ---- Got it ----
      const un = `/api/missions/rooms/${x.json.room}/understood`;
      ok((await post(un, { on: true })).json.materials === 2 && kept(m1).understood!.head === RR.facts(x.json.room)!.head && !!kept(other, two).understood, "Got it marks the material in both Missions, at the room's head");
      writeFileSync(fileA, "# A file, revised"); const next = await open(m1);
      ok(next.json.room === x.json.room && next.json.added.n === 2, "changed bytes are the next version", JSON.stringify(next.json));
      ok((await row(m1)).understood && (await row(m1)).newer === true && (await row(other, two)).newer === true, "a newer version keeps Got it and says so");
      const uses = await get(`/api/missions/rooms/${x.json.room}`);
      ok(uses.status === 200 && uses.json.missions.length === 2 && uses.json.missions.every((v: any) => Object.keys(v).sort().join() === "emoji,id,material,title" && Object.keys(v.material).sort().join() === "id,title,understood" && v.material.understood.at), "a room names the Missions that use it", JSON.stringify(uses.json));
      ok((await post(un, { on: false })).json.materials === 2 && !kept(m1).understood && !kept(other, two).understood && (await row(m1)).newer === false, "and it is taken back in both");
      { const file = join(H.data, "missions"); chmodSync(file, 0o500); const no = await post(un, { on: true }); chmodSync(file, 0o700);
        ok(no.status === 500 && no.json.code === "failed" && /could not save/.test(no.json.error) && / \/ .*沒有/.test(no.json.error) && !kept(m1).understood, "a Mission that cannot be written: said as a save that failed, not a read", JSON.stringify(no)); }
      for (const b of [{}, { on: "yes" }, { on: 1 }]) ok((await post(un, b)).status === 400, `understood ${JSON.stringify(b)} is 400`);
      ok((await post("/api/missions/rooms/DOC-ffffffffffff/understood", { on: true })).status === 404 && (await get("/api/missions/rooms/DOC-ffffffffffff")).json.missions.length === 0, "a room no material has: nothing to mark, no Mission");
      { // the first one is the room's own choice of Mission: active ones first, then by id, whatever was changed last
        const a = S.create({ title: "Early" }).id, b = S.create({ title: "Later" }).id, r = x.json.room, ids = async () => (await get(`/api/missions/rooms/${r}`)).json.missions.map((m: any) => m.id).join();
        for (const m of [a, b]) await open(await mat("room", r, "t", m), {}, m); const all = (await ids()).split(","); ok(all.join() === [...all].sort().join() && all.includes(a) && all.includes(b), "a room's Missions are listed by id", all.join());
        await post(`/api/missions/rooms/${r}/understood`, { on: true }); await post(`/api/missions/${b}`, { goal: "x" }); ok(await ids() === all.join(), "Got it, or an edit, does not change their order", await ids());
        await post(`/api/missions/${all[0]}`, { status: "paused" }); ok(await ids() === [...all.slice(1), all[0]].join(), "a paused one comes after the active ones", await ids()); await post(`/api/missions/${all[0]}`, { status: "active" });
        await post(`/api/missions/rooms/${r}/understood`, { on: false }); for (const m of [a, b]) await post(`/api/missions/${m}/delete`); }
      for (const bad of ["M-01", "doc-0123456789ab", "..%2f..%2fx", "DOC-0123456789ab.json"]) ok((await get(`/api/missions/rooms/${bad}`)).status === 404 && (await post(`/api/missions/rooms/${bad}/understood`, { on: true })).status === 404, `${bad} is no room id: 404`);

      // ---- a file that cannot be read ----
      rmSync(fileA); const z = await open(m1);
      ok(z.status === 200 && z.json.room === x.json.room && /no longer there/.test(z.json.gone) && z.json.added === null && !z.json.gone.includes(tmp), "a deleted file still opens its room, and says so", JSON.stringify(z.json));
      symlinkSync(f("b", "README.md"), fileA); const moved = await open(m1);
      ok(moved.json.room === x.json.room && /another file/.test(moved.json.gone ?? "") && RR.facts(x.json.room)!.head === sha("# A file, revised"), "a path that now leads to another file keeps its own room, and gives neither room the other's text", JSON.stringify(moved.json));
      rmSync(fileA); writeFileSync(fileA, Buffer.from([0x23, 0, 1, 2])); const bin = await open(m1);
      ok(bin.status === 200 && bin.json.room === x.json.room && !!bin.json.gone, "a file that is no document any more still opens its room", JSON.stringify(bin.json));
      rmSync(fileA); const lost = await open(await mat("file", fileA)); ok(lost.status === 400 && lost.json.code === "gone", "a missing file with no room yet is refused: gone", JSON.stringify(lost));
      for (const [id, code] of [[m4, "is_folder"], [m5, "bad_type"], [m6, "refused"]]) { const r = await open(id); ok(r.status === 400 && r.json.code === code && / \/ /.test(r.json.error) && !r.json.error.includes(tmp) && !/png|inner/.test(r.json.error) && !kept(id).room, `${id} is refused: ${code}`, JSON.stringify(r)); }
      { const fo = await mat("folder", f("a")), r = await open(fo); // a folder on this Mac (the Finder dialog adds them) is no document
        ok(r.status === 400 && r.json.code === "is_folder" && / \/ /.test(r.json.error) && !r.json.error.includes(tmp) && !kept(fo).room, "a folder material opens no room: is_folder", JSON.stringify(r)); }
      writeFileSync(f("big.md"), "x".repeat(2048)); process.env.CREW_REVIEW_DOC_MB = "0.001"; const big = await open(await mat("file", f("big.md"))); delete process.env.CREW_REVIEW_DOC_MB;
      ok(big.status === 400 && big.json.code === "too_large", "a file over the cap is refused: too_large", JSON.stringify(big));
      writeFileSync(join(home, "plan.md"), "# Plan"); ok((await open(await mat("file", "~/plan.md"))).status === 200, "~/ is the captain's home");

      // ---- readLocalDocument: the real path decides ----
      const read = (p: string, dataDir = H.data) => { try { return MR.readLocalDocument(p, { home, dataDir }); } catch (e: any) { return { code: e.code }; } };
      symlinkSync(H.data, f("data-link")); symlinkSync(join(H.data, "inner.md"), f("into.md")); symlinkSync(f("b"), f("outer"));
      ok(read(join(f("data-link"), "inner.md")).code === "refused" && read(f("into.md")).code === "refused" && read(join(H.data, "inner.md"), f("data-link")).code === "refused" && read(H.data).code === "refused", "the data folder is refused through a link to it, a link into it, when it is itself reached by a link, and as a folder");
      ok(read(f("outer", "README.md")).base64 === b64("# B file") && read("b/README.md").code === "refused" && read(`${f("b")}/README.md/x.md`).code === "gone", "a linked folder elsewhere is read; a relative path never is");
      mkdirSync(`${H.data}-beside`); writeFileSync(`${H.data}-beside/x.md`, "# x"); ok(read(`${H.data}-beside/x.md`).name === "x.md", "a folder whose name only starts like the data folder's is not it"); rmSync(`${H.data}-beside`, { recursive: true });

      // ---- a link: its content comes from the captain ----
      const nc = await open(m3); ok(nc.status === 409 && nc.json.code === "needs_content" && !kept(m3).room, "an external link asks for its content", JSON.stringify(nc));
      const p1 = await open(m3, { text: "# Spec" }), p2 = await open(m3);
      ok(p1.status === 200 && p2.status === 200 && p2.json.room === p1.json.room && p2.json.added === null, "pasted once, it opens from then on");
      const p3 = await open(m3, { name: "spec-export.html", base64: b64("<h1>Spec</h1><p>two</p>") }); ok(p3.json.room === p1.json.room && p3.json.added.n === 2, "a file sent for it later is the next version", JSON.stringify(p3.json));
      for (const b of [{ text: "x", name: "a.md", base64: b64("x") }, { text: 5 }, { name: "a.md" }, { base64: b64("x") }, { text: "x", path: "/etc/hosts" }, [], null, { name: 1, base64: b64("x") }])
        ok((await call("POST", `/api/missions/${mid}/materials/${m3}/room`, null, { raw: JSON.stringify(b) })).status === 400, `a body ${JSON.stringify(b).slice(0, 40)} is 400`);
      ok((await call("POST", `/api/missions/${mid}/materials/${m3}/room`, null, { raw: "{" })).status === 400 && (await open(m3, { text: "" })).json.code === "empty" && RR.facts(p1.json.room)!.head === sha("<h1>Spec</h1><p>two</p>"), "a body that is no JSON, or empty text, is 400 and adds nothing");
      { const r = await open(m2, { text: "# not the file" }); ok(r.status === 400 && r.json.code === "content_not_taken", "content sent for a file is refused, never ignored", JSON.stringify(r)); }
      process.env.CREW_REVIEW_DOC_MB = "0.001"; const huge = await open(m3, { text: "x".repeat(400_000) }); delete process.env.CREW_REVIEW_DOC_MB; ok(huge.status === 413 && huge.json.code === "too_large", "a body over the cap is not read", JSON.stringify(huge));
      process.env.CREW_REVIEW_DOC_MB = "0.001"; const bigDoc = await open(m3, { text: "x".repeat(2000) }); delete process.env.CREW_REVIEW_DOC_MB; ok(bigDoc.status === 413 && bigDoc.json.code === "too_large", "nor is a sent document over the limit kept", JSON.stringify(bigDoc));
      ok((await open(await mat("link", "https://example.com/long", "T".repeat(200)), { text: "# long" })).status === 200 && (await open(await mat("link", "https://example.com/odd", "___"), { text: "# odd" })).status === 200, "a title too long for, or no use as, a document's name is no obstacle");

      // ---- notes, pull requests, directories, rooms, artifacts ----
      const n1 = await mat("note", "Submitting twice books twice.", "F3 duplicate submit"), nr = await open(n1); ok(nr.status === 200 && RR.facts(nr.json.room)?.kind === "doc" && (await open(n1)).json.room === nr.json.room, "a note opens as a document");
      await post(`/api/missions/${mid}/materials`, { remove: n1 }); const n2 = await mat("note", "Another finding.", "F4"), nr2 = await open(n2); ok(nr2.json.room !== nr.json.room && nr2.json.added.n === 1, "a note added after another was removed never takes over its room", JSON.stringify([n1, n2]));
      // the Finder's batch (addMany, from main's pickMany) gives no id whose note room is still there either
      { await post(`/api/missions/${mid}/materials`, { remove: n2 }); const many = (await post(`/api/missions/${mid}/materials`, { addMany: [{ kind: "note", ref: "A third finding.", title: "F5" }] })).json.materials.at(-1).id, nr3 = await open(many);
        ok(![n1, n2].includes(many) && ![nr.json.room, nr2.json.room].includes(nr3.json.room) && nr3.json.added.n === 1, "nor does a note added with addMany", JSON.stringify([n1, n2, many])); }
      // an open still running when its note is removed and another added: it makes the room after both, so the later note must not have the id
      { const gone = await mat("note", "A finding about to go.", "F6"); await post(`/api/missions/${mid}/materials`, { remove: gone });
        const later = await mat("note", "A later finding.", "F7");
        const stale = await RR.openDoc({ title: "F6", text: "A finding about to go." }, "captain", { identity: `note:${mid}/${gone}` }); // the open that was still running
        const lr = await open(later); ok(later !== gone && lr.json.room !== stale.id && lr.json.added.n === 1, "no material id is given twice: an open that ends after its note was removed passes its room to no later note", JSON.stringify([gone, later, stale.id, lr.json.room])); }
      const g0 = asked, pr = await open(await mat("pr", "acme/kit#7")), g1 = asked, prl = await mat("link", `${PULL.html_url}/files#diff-1`), prlr = await open(prl);
      ok(pr.json.room === P.id && prlr.json.room === P.id && g1 > g0, "a pull request and a link to one open its room", JSON.stringify([pr, prlr])); { const g = asked; await open(prl); ok(asked === g, "a later click asks GitHub nothing"); }
      ok((await open(await mat("link", "https://github.com/acme/kit/tree/main"))).json.room === D.id, "a link to a directory opens its room");
      { const r = await open(await mat("pr", "acme/other#1")); ok(r.status === 400 && r.json.code === "no_access", "a repository no project is connected to that GitHub hides, with no gh login: why, and its code", JSON.stringify(r)); }
      { // GitHub cannot be read at the first open: the captain is told why; any other error's text stays in Studio's log
        const read = adapter.remoteRead, err = console.error, said: string[] = []; console.error = (...a: any[]) => { said.push(a.map(String).join(" ")); };
        const failing = async (e: any) => { adapter.remoteRead = async () => { throw e; }; const id = await mat("pr", "acme/kit#8"), r = await open(id); return { ...r, bound: !!kept(id).room }; };
        try {
          for (const why of ["GitHub 403 rate-limited", "GitHub 404", "GitHub read failed or timed out", "GitHub authentication is required"]) { const r = await failing(new Error(why)); ok(r.status === 400 && r.json.code === "github" && r.json.error.includes(why) && / \/ /.test(r.json.error) && !r.bound, `"${why}" is said, with its code`, JSON.stringify(r)); }
          { const r = await failing(new DOMException("The operation was aborted.", "AbortError")); ok(r.status === 400 && r.json.code === "github" && /timed out/.test(r.json.error), "Studio's own time limit on the read is said as one", JSON.stringify(r)); }
          said.length = 0; for (const raw of [`git init: ${tmp}/x: denied`, `GitHub 404 at ${tmp}/x`, "GitHub 500\nsecret"]) { const r = await failing(new Error(raw)); ok(r.status === 500 && r.json.code === "failed" && !r.json.error.includes(tmp) && !r.json.error.includes("secret"), "an error that is not exactly the adapter's own stays a plain 500", JSON.stringify(r)); } ok(said.length === 3, "and is in the log");
        } finally { adapter.remoteRead = read; console.error = err; }
        renameSync(bare, `${bare}-away`); const off = await open(await mat("link", "https://github.com/acme/kit/tree/other")); renameSync(`${bare}-away`, bare);
        ok(off.status === 400 && off.json.code === "no_access", "a directory GitHub does not give already says why", JSON.stringify(off)); }
      ok((await open(await mat("room", P.id))).json.room === P.id && (await open(await mat("room", "DOC-ffffffffffff"))).status === 404 && (await open(await mat("room", "room:abc_1"))).status === 404, "a room material opens that room; no such room is 404");
      const put = (id: string, source: any, name: string, text: string) => { const d = join(tmp, `art-${id}`); mkdirSync(d); writeFileSync(join(d, name), text); if (!lib.get(id)) lib.create({ id, title: id, type: "doc", source }); lib.addVersion(id, { from: d, primary: name, createdBy: { kind: "host" } }); };
      put("brief", "file", "brief.md", "# Brief"); put("clip", "file", "clip.mp4", "x"); put(`room-${P.id.toLowerCase()}`, "room", "room.json", "{}");
      ok((await open(await mat("artifact", "brief"))).json.room === materialRoomId("artifact:brief") && (await open(await mat("artifact", `room-${P.id.toLowerCase()}`))).json.room === P.id, "a Library document has its room; a saved review room opens the room it came from");
      for (const id of ["clip", "nothing", "a:b"]) ok((await open(await mat("artifact", id))).json.code === "bad_type", `artifact ${id} is no document`);
      const plan = (kind: string, ref: string) => { const p = MR.roomPlan({ id: "m1", kind, ref, title: "T", source: "manual", addedAt: "t" }); return `${p.via}:${p.url ?? p.path ?? p.id ?? p.room ?? p.title}`; };
      for (const [ref, want] of [["https://github.com/acme/api/pull/12#discussion_r1", "pr:https://github.com/acme/api/pull/12"], ["https://github.com/acme/api/pull/12/commits/abc?x=1", "pr:https://github.com/acme/api/pull/12"], ["https://github.com/acme/api", "dir:https://github.com/acme/api"], ["https://github.com/acme/api/tree/main/docs?x=1", "dir:https://github.com/acme/api/tree/main/docs"],
        ["https://github.com/acme/api/blob/main/a.md", "content:T"], ["https://github.com/acme/api/pull/12abc", "content:T"], ["https://github.com.example.com/acme/api/pull/12", "content:T"], ["https://user@github.com:8443/acme/api/pull/1", "content:T"]]) ok(plan("link", ref) === want, `${ref} is ${want}`, plan("link", ref));
      ok(plan("pr", "acme/api#12") === "pr:https://github.com/acme/api/pull/12", "acme/api#12 is its GitHub address");
      ok((await open("m999")).status === 404 && (await open(m1, {}, "M-99")).status === 404, "no such material, no such Mission: 404");

      // ---- the Mission's default ----
      const rd = (b: any) => post(`/api/missions/${mid}/room-default`, b);
      ok((await rd({ skill: "nope", prompt: "" })).status === 400 && (await rd({ skill: "slides", prompt: 5 })).status === 400 && (await rd({})).status === 400 && !S.get(mid)!.roomDefault, "an unknown skill is refused");
      ok((await rd({ skill: "slides", prompt: "Ten slides." })).json.roomDefault.skill === "slides", "a skill of the library is kept");
      writeFileSync(f("new.md"), "# New"); const nd = await open(await mat("file", f("new.md"))), start = record("doc", nd.json.room).start;
      ok(JSON.stringify(start) === JSON.stringify({ mission: mid, skill: "slides", prompt: "Ten slides." }) && !("start" in record("doc", p1.json.room)) && X.view(nd.json.room).runs.length === 0, "a room made now starts the Mission's way; one already there does not", JSON.stringify(start));
      ok((await rd({ clear: true })).json.roomDefault == null, "and it can be cleared");

      // ---- gates, cost, read(), removal while opening ----
      for (const p of [`/api/missions/${mid}/materials/${m1}/room`, `/api/missions/${mid}/room-default`, un]) ok((await call("POST", p, { on: true }, { kind: "phone" })).json.code === "desktopOnly", `a phone may not write ${p.split("/").at(-1)}`);
      ok((await call("GET", `/api/missions/rooms/${P.id}`, undefined, { session: false })).status === 401 && (await call("GET", `/api/missions/rooms/${P.id}`, undefined, { kind: "phone" })).status === 200, "a read needs the session; a phone may read");
      S.update(mid, (m) => { m.done.push({ id: "d1", text: "Live", checked: false, evidence: { kind: "pr-live", pr: "acme/kit#7" } }); }); const bytes = readFileSync(missionFile, "utf8"), rp = R.read(mid);
      ok(rp.mission.done[0].checked === true && readFileSync(missionFile, "utf8") === bytes && R.read("M-99") === null, "read answers the page and saves no tick"); ok(JSON.stringify(rp.materials) === JSON.stringify((await get(`/api/missions/${mid}`)).json.materials) && S.get(mid)!.done[0].checked, "the same materials the page gets");
      { const gone = S.create({ title: "Short lived" }).id, id = await mat("pr", "acme/kit#7", "t", gone), job = open(id, {}, gone); await post(`/api/missions/${gone}/delete`); const r = await job; ok(r.status === 404 && !S.get(gone), "a Mission deleted while a material opens stays deleted", JSON.stringify(r)); }
      { const late = await mat("pr", "acme/kit#7"), job = open(late); await post(`/api/missions/${mid}/materials`, { remove: late }); const r = await job; ok(r.status === 404 || r.status === 200 && !S.get(mid)!.materials.some((v) => v.id === late), "a material removed while it opens does not come back", JSON.stringify(r)); }
      ok(!bodies.some((b) => /usd|cost|token|price/i.test(b)), "no cost in any answer", bodies.find((b) => /usd|cost|token|price/i.test(b))?.slice(0, 300)); ok(fetches.length === 0, "Studio fetched nothing", fetches.join());
      { // Firstmate reads the same through the mission kind, over the real rooms: nothing written, asked or marked read
        const { createObserve } = await import("../src/observe/tools"), m = await mat("room", A.id); await open(m); const files = snapshot(), file = readFileSync(missionFile, "utf8"), g0 = asked; (E as any).reviewRoom = RR; // as src/domain/code.ts installs it
        const O = createObserve({ engine: E, artifacts: () => lib, missions: () => ({ list: () => S.list(), read: (id: string) => R.read(id) }) } as any), g: any = await O.call("studio_get", { ref: `mission:${mid}`, depth: "full" }), x = g.data.materials.find((v: any) => v.id === m);
        ok(x?.qa?.at(-1).question === "And the third?" && x.qa[0].answer.untrusted === true && x.qa[0].answer.text.length === 600 && g.data.materials.every((v: any) => !v.withheld), "Firstmate reads a real room's questions from its Mission, an answer cut at 600 characters", JSON.stringify(x ?? g.data.materials).slice(0, 400));
        ok(snapshot() === files && readFileSync(missionFile, "utf8") === file && asked === g0, "and reading writes nothing and asks GitHub nothing"); }
      const none = createMissionRoutes({ ...deps, rooms: () => null } as any) as any; ok(none.read(mid).materials.every((v: any) => v.facts === null), "with no review room installed the page still reads");
    } finally { globalThis.fetch = realFetch; } }
} finally { for (const r of E.list()) if (!["succeeded", "failed", "cancelled"].includes(r.status)) await E.cancel(r.id, "cleanup"); H.stop(); hidden.stop(true); }
end();
