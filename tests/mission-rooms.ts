import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
import { checkedTempDir, assertTempRepo } from "./lib/git-hygiene.mjs"; // repositories only in checked temp folders
// A Mission's materials and their rooms (docs/units/review-room.md, "A document by identity" and "What a room tells a Mission"):
// two files of one name are two rooms, one file with new text is its room's next version; a room keeps how the Mission that
// first opened it wants it to start, and its first page is made so; and what a Mission's row reads of a room (facts, qa) comes from Studio's own files: no
// git, no GitHub, nothing written, nothing marked read, no cost. Stub providers, a local bare repository, a stub GitHub
// adapter; temporary data only.        bun tests/mission-rooms.ts
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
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
const install = () => installReviewRoom(E, { dataDir: H.data, projects: new Projects(H.data), github: () => adapter, dirRemote: () => `file://${bare}`, ghToken: () => null });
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

  // ---------- integrity holds for a room by identity ----------
  writeFileSync(join(docs, `${B.id}-heads`, sha("# B, revised"), "text.md"), "# changed on disk\n"); script.push(baton("never")); const rt = await pageIn(B.id);
  ok(rt?.status === "failed" && /changed on disk since it was uploaded/.test(String(rt.error ?? "")), "a file changed on disk since it was opened fails the run", JSON.stringify(rt && [rt.status, rt.error]));
} finally { for (const r of E.list()) if (!["succeeded", "failed", "cancelled"].includes(r.status)) await E.cancel(r.id, "cleanup"); H.stop(); }
end();
