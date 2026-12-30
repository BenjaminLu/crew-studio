import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
import { checkedTempDir, assertTempRepo } from "./lib/git-hygiene.mjs"; // repositories only in checked temp folders
// A pull request of a repository no registered project is connected to (docs/units/review-room.md, "A pull request"): its
// URL still opens its room, read only, as a directory is read. GitHub's API anonymously first (a public repository), else
// with the captain's gh login; a pull request neither can read is refused saying which. The room has no project: its id is
// the same PR-<repository hash>-<n> a connected project's room has, its pages run on the directory host (no crew), on the
// tutor the captain picked or Studio's Automatic pick. Nothing is written to GitHub. The GitHub simulator and a local bare
// repository stand in for GitHub; a scripted stub skill; temporary data only.        bun tests/review-room-pr-any.ts
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { harness, suite, until } from "./rt-harness";
import { githubSimulator } from "./lib/github-simulator";
const { ok, end } = suite("review-room-pr-any");
const { bundledText } = await import("../src/bundled");
const { installStaffingGuard, StaffingStore } = await import("../src/domain/staffing");
const { installReviewRoom, prRoomId } = await import("../src/domain/review-room");
const { Projects } = await import("../src/doors");
const { must, setGitHome } = await import("../src/git");

/** a stub provider that runs the scripted tool calls through Studio's real tool route, then ends its round */
function scriptedTutor(script: any[][]) {
  return (id: string, model: string) => ({ id, model, sandboxFree: true, start(_system: string, _tools: any[], ctx: any) {
    return { interrupt() {}, async *send(_text: string) {
      for (const [name, args] of script.shift() ?? []) {
        if (name === "msg") { yield { type: "delta", text: args } as any; yield { type: "message", text: args } as any; continue; }
        const res = await fetch(`${ctx.studioUrl}/api/tools/${name}`, { method: "POST", headers: { "content-type": "application/json", "x-crew-tool-token": ctx.token }, body: JSON.stringify(args) }); const j = await res.json();
        yield { type: "toolStart", id: name, name, args } as any; yield { type: "toolEnd", id: name, rows: null, error: j?.error ?? null, result: JSON.stringify(j) } as any; }
      yield { type: "turnEnd", status: "ok", usage: { usd: 0.01, inTokens: 1, outTokens: 1 } } as any; } }; } });
}
const refused = async (f: () => any) => { try { await f(); return null; } catch (e: any) { return e; } };
const baton = (t: string) => [["out_write", { path: ".baton/packet.json", content: "{}" }], ["out_write", { path: "index.html", content: `<!doctype html><title>${t}</title><h1>${t}</h1>` }], ["explain_done", { entry: "index.html", summary: t }], ["msg", "Done."]];

// ---------- "GitHub": a repository no project is registered for, with pull requests #7 (public) and #8 (needs a login) ----------
const tmp = checkedTempDir("crew-room-pr-any-"); setGitHome(join(tmp, "git-home"));
const bare = join(tmp, "lib.git"), work = join(tmp, "work"); mkdirSync(work); for (const d of [bare, work]) assertTempRepo(d);
const id = ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid"];
must(tmp, ["init", "-q", "--bare", bare]); must(work, ["init", "-qb", "main"]);
writeFileSync(join(work, "a.txt"), "one\ntwo\nthree\n"); must(work, ["add", "a.txt"]); must(work, [...id, "commit", "-qm", "base"]); must(work, ["push", "-q", bare, "main"]);
must(work, ["checkout", "-qb", "fix/x"]); writeFileSync(join(work, "a.txt"), "one\nTWO\nthree\n"); must(work, [...id, "commit", "-qam", "Shout the second line"]); must(work, ["push", "-q", bare, "fix/x"]);
const A = must(work, ["rev-parse", "HEAD"]); must(bare, ["update-ref", "refs/pull/7/head", A]); must(bare, ["update-ref", "refs/pull/8/head", A]);
const sim = githubSimulator(bare, "outside/lib");
const pull = (n: number) => ({ number: n, state: "open", draft: false, merged: false, title: `Shout the second line (#${n})`, body: "Please look.", html_url: `https://github.com/outside/lib/pull/${n}`, user: { login: "octo" }, head: { ref: "fix/x" }, base: { ref: "main" } });
sim.pulls.set(7, pull(7)); sim.pulls.set(8, pull(8));
for (const n of [7, 8]) { sim.expect("GET", `/pulls/${n}/reviews?per_page=100&page=1`, [{ id: 21, user: { login: "rita" }, state: "COMMENTED", body: "Why upper case?", commit_id: A, submitted_at: "2026-10-28T10:00:00Z" }]);
  sim.expect("GET", `/pulls/${n}/comments?per_page=100&page=1`, []); sim.expect("GET", `/issues/${n}/comments?per_page=100&page=1`, []);
  sim.expect("GET", `/pulls/${n}/files?per_page=100&page=1`, [{ filename: "a.txt", status: "modified", additions: 1, deletions: 1 }]); }
const refsBefore = must(bare, ["for-each-ref"]);
// what reached the API, with or without the captain's login; pull request #8 is private: without a login GitHub says 404
const seen: { path: string; auth: string | null; method: string }[] = [], realFetch = globalThis.fetch;
globalThis.fetch = (async (x: any, i: any) => { const url = String(x?.url ?? x); if (url.startsWith(sim.origin)) { const auth = new Headers(i?.headers).get("authorization"), path = url.slice(sim.origin.length);
    seen.push({ path, auth, method: String(i?.method ?? "GET") }); if (/\/pulls\/8(\/|$)|\/issues\/8\//.test(path) && !auth) return Response.json({ message: "Not Found" }, { status: 404 }); }
  return realFetch(x, i); }) as any;

const H = await harness([bundledText("workflows/v2/review-room-dir-host.wf.yaml")!]), E = H.engine;
installStaffingGuard(E, new StaffingStore(H.data), (pid: string) => ({ namespace: "git" as const, id: pid, identity: `pr-${pid}` }));
let asked = 0, token: string | null = null;
const room = installReviewRoom(E, { dataDir: H.data, projects: new Projects(H.data), github: () => null, githubApi: sim.origin,
  dirRemote: (repo: string) => repo === "outside/lib" ? `file://${bare}` : `file://${join(tmp, "missing", repo.replace("/", "-"))}.git`, ghToken: () => { asked++; return token; } }), X = room.explain;
const script: any[][] = [], selects: any[] = [], tutor = scriptedTutor(script);
E.deps.selectProvider = async (x: any, p: any, c: any) => { selects.push({ run: x.run.id, adaptive: !!c?.adaptive, pick: p }); return { ...tutor(p.provider, p.model), reasoningEffort: p.effort ?? null } as any; };
(E.deps as any).usableModels = () => [{ provider: "codex", model: "c-1", efforts: ["medium"], verified: true, runnable: true, isDefault: true }];

try {
  // ---------- a public repository's pull request: no project, no login ----------
  const opened: any = await room.openPr("https://github.com/outside/lib/pull/7").catch((e: any) => ({ error: e?.message ?? String(e) })), pid = prRoomId("outside/lib", 7), v: any = (() => { try { return room.view(pid, true); } catch { return null; } })();
  ok(opened.id === pid && v?.subject.kind === "pr" && v.subject.project === null && v.subject.repository === "outside/lib" && v.subject.url === "https://github.com/outside/lib/pull/7" && v.head === A && v.prState?.state === "open",
    "a pull request of a repository no project is registered for opens its room, with no project, at its head (same PR-<hash>-<n> id)", JSON.stringify({ opened: opened.error ?? opened.id, subject: v?.subject, head: v?.head }));
  ok(asked === 0 && seen.length >= 5 && seen.every((x) => x.method === "GET" && !x.auth) && ["/pulls/7", "/pulls/7/reviews?per_page=100&page=1", "/pulls/7/files?per_page=100&page=1"].every((p) => seen.some((x) => x.path.endsWith(p))),
    "a public one is read anonymously, with GET only: the captain's gh login is not even asked", JSON.stringify({ asked, seen: seen.map((x) => `${x.method} ${x.path} ${x.auth ? "auth" : "anon"}`) }));
  ok(v.notes.some((x: any) => x.author === "rita" && x.body === "Why upper case?") && v.diffstat?.total?.files === 1, "its reviews and what changed are read into the room", JSON.stringify({ notes: v.notes, diffstat: v.diffstat?.total }));
  const caches = readdirSync(join(H.data, "review-room", "cache"));
  ok(caches.length === 1 && /^[0-9a-f]{16}\.git$/.test(caches[0]) && must(join(H.data, "review-room", "cache", caches[0]), ["cat-file", "-t", A]) === "commit",
    "its commits are fetched into the same kind of cache a connected project's pull request uses", JSON.stringify(caches));
  ok(v.offer?.provider === "codex" && v.offer.model === "c-1" && /no registered project/.test(v.offer.independence?.en ?? "") && v.task === null,
    "its tutor is Studio's Automatic pick (no crew needed), said so; no host Task until the first page", JSON.stringify({ offer: v.offer, task: v.task }));

  // ---------- a page: on the directory host (no project, no crew), the Automatic tutor's member ----------
  script.push(baton("Line two is upper case"));
  const o: any = X.offer(pid, "studio-baton", "generate"); const g: any = await X.generate(pid, { skill: "studio-baton", confirm: o.hash }, "captain");
  const n = g.running ?? X.view(pid).runs.at(-1)?.n; await until(() => !X.running(pid) && X.view(pid).runs.find((x: any) => x.n === n)?.status !== "running", 60000);
  const r = X.view(pid).runs.find((x: any) => x.n === n), v2: any = room.view(pid), host = v2.task ? E.get(v2.task.id) : null;
  ok(r?.status === "done" && X.view(pid).versions.length === 1, "the page is made from the pull request's real commits", JSON.stringify(r && [r.status, r.error]));
  ok(host?.workflow === "review-room-dir-host" && host.params?.room === pid && host.params?.dir === "https://github.com/outside/lib/pull/7" && v2.task.host === true && selects.at(-1)?.adaptive === true && selects.at(-1)?.pick?.provider === "codex" && room.taskEntry(host)?.href === `#/room/${pid}`,
    "its host is the directory host (no project, no crew), the run on the Automatic member; the host Task links back to the room", JSON.stringify({ host: host && [host.workflow, host.params], task: v2.task, select: selects.at(-1) }));
  const rec: any = host ? E.trusted(host.id).entries.filter((x: any) => x.record === "staffing-instructions").at(-1) : null, xRec: any = host ? E.trusted(host.id).entries.filter((x: any) => x.record === "review-room-explain").at(-1) : null;
  ok(rec?.data.pullRequest === true && rec.data.directory === undefined && rec.data.config === null && rec.data.provider === "codex" && xRec?.data.subject.kind === "pr" && xRec.data.subject.url === "https://github.com/outside/lib/pull/7" && xRec.data.subject.head === A,
    "staffing's receipt names the confirmed member, for a pull request with no crew; the run's ledger entry names the pull request and its head", JSON.stringify({ rec: rec?.data, subject: xRec?.data?.subject }));
  ok(must(bare, ["for-each-ref"]) === refsBefore && seen.every((x) => x.method === "GET"), "nothing was written to GitHub: no ref changed, every API call a GET");

  // ---------- a private one: refused without a login, saying so; read through the captain's gh login ----------
  const e0: any = await refused(() => room.openPr("https://github.com/outside/lib/pull/8"));
  ok(e0?.code === "no_access" && /not public/.test(e0.message) && /no GitHub login \(gh auth login\)/.test(e0.message) && /讀不到/.test(e0.message) && asked === 1,
    "a pull request GitHub hides without a login, and no gh login: refused, saying why (en and zh)", e0?.message);
  token = "gho_fixturetoken0123456789abcdef"; const at = seen.length;
  const o8: any = await room.openPr("https://github.com/outside/lib/pull/8"), v8: any = room.view(o8.id);
  const mine = seen.slice(at).filter((x) => /\/pulls\/8|\/issues\/8\//.test(x.path));
  ok(o8.id === prRoomId("outside/lib", 8) && v8.head === A && v8.subject.project === null && mine.length >= 5 && mine.slice(1).every((x) => x.auth === `Bearer ${token}`) && !mine[0].auth,
    "with the captain's gh login it opens: anonymous first, then every read with the login", JSON.stringify(mine.map((x) => `${x.path} ${x.auth ? "auth" : "anon"}`)));
  const e1: any = await refused(() => room.openPr("https://github.com/outside/lib/pull/9"));
  ok(e1?.code === "no_access" && /your GitHub login \(gh\) cannot read it either/.test(e1.message), "one the gh login cannot read either is refused, saying so", e1?.message);
} catch (e: any) { ok(false, "the test runs to its end", String(e?.message ?? e)); }
finally { globalThis.fetch = realFetch; H.stop(); sim.stop(); }
end();
