import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// Pull requests (docs/units/pr-watch.md "A service a release may have missed"): one repository's image runs as several
// services; a release moved some of them to a tag carrying a merge and left another, a background worker filling shared data
// the released ones read. Version skew alone is never flagged: only a service whose entry reaches a symbol the merge changed
// is a candidate, and a model (stubbed here; the real path through Agents and the stub provider too) judges only those.
// Against the fictional GitHub (tests/lib/pr-watch-github.ts addMissedLayout; every name invented).
//   bun tests/pr-watch-missed.ts
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { until, suite } from "./rt-harness";
import { GitHubPoller } from "../src/github-poller";
import { createPrWatch } from "../src/pr-watch";
import * as M from "../src/pr-watch-missed";
import { Agents } from "../src/agent";
import { stubProvider } from "../src/providers/stub";
import { prWatchGitHub, addMissedLayout, fixtureData } from "./lib/pr-watch-github";

const { ok, end } = suite("pr-watch-missed");
const J = (v: unknown) => JSON.stringify(v);

// ---------- the pure parts ----------
{
  const c = M.commandOf('containers:\n  - name: w\n    image: x:1\n    command: ["node", "dist/bin/writer.js"]\n    env:\n      - name: MODE\n        value: "b"\n      - name: TOKEN\n        valueFrom:\n          secretKeyRef: {name: s, key: k}\n');
  ok(J(c.argv) === J(["node", "dist/bin/writer.js"]) && J(c.env) === J([{ name: "MODE", value: "b" }, { name: "TOKEN", value: null }]), "a flow-list command and the env (a secret's value is not read)", J(c));
  const b = M.commandOf("      containers:\n        - name: r\n          command:\n            - node\n          args:\n            - --enable-source-maps\n            - dist/bin/reader.js\n");
  ok(J(b.argv) === J(["node", "--enable-source-maps", "dist/bin/reader.js"]), "block lists: command then args", J(b));
  ok(J(M.commandOf("image: x:1\n").argv) === "[]", "no command, no args: an empty argv");
  const tree = new Set(["bin/writer.ts", "src/items.ts", "cmd/sweeper/main.go", "go.mod", "app/main.js"]);
  ok(M.entryOf(["node", "dist/bin/writer.js"], tree).source === "bin/writer.ts" && M.entryOf(["node", "/srv/app/build/bin/writer.js"], tree).source === "bin/writer.ts", "node dist/bin/writer.js → bin/writer.ts (dist, build, out; an absolute path too)");
  ok(M.entryOf(["node", "app/main.js"], tree).source === "app/main.js", "a .js source that exists stays itself");
  ok(M.entryOf(["/usr/local/bin/sweeper"], tree).source === "cmd/sweeper" && M.entryOf(["/usr/local/bin/sweeper"], tree).lang === "go" && M.entryOf(["go", "run", "./cmd/sweeper"], tree).source === "cmd/sweeper", "a Go binary maps to cmd/<name>; go run ./cmd/<name> too");
  const root = M.entryOf(["go", "run", "."], tree), rootMain = M.entryOf(["go", "run", "main.go"], tree), pkgMain = M.entryOf(["go", "run", "./cmd/sweeper/main.go"], tree);
  ok(!root.source && !rootMain.source && root.lang === "go" && /not analysed/.test(root.why!.en) && pkgMain.source === "cmd/sweeper", "go run . and go run main.go (the module root): not analysed, said so; go run ./cmd/<name>/main.go → cmd/<name>", J([root, rootMain, pkgMain]));
  const empty = await M.analyse({ entry: M.entryOf(["go", "run", "./cmd/ghost"], tree), tree, changed: [], read: async (p) => p === "go.mod" ? "module example.test/acme/router\n" : null });
  ok(!empty.reach.length && /no source Studio could read/.test(empty.why?.en ?? ""), "an entry folder with no Go files: not analysed, never 'nothing reached'", J(empty));
  const none = M.entryOf([], tree), py = M.entryOf(["python", "-m", "exporter"], tree), lost = M.entryOf(["node", "dist/bin/gone.js"], tree), odd = M.entryOf(["/opt/thing"], tree);
  ok(!none.source && /names no container command or args/.test(none.why!.en) && !!none.why!.tw, "no command: not derivable, and why (in both languages)", J(none));
  ok(!py.source && py.lang === "python" && /not analysed/.test(py.why!.en), "python: named and not analysed", J(py));
  ok(!lost.source && /maps to no source file/.test(lost.why!.en) && !odd.source && /no cmd\/thing Go package/.test(odd.why!.en), "a script with no source, a binary with no cmd/<name>: not derivable, saying why");
  ok(J([...M.touchedLines("@@ -1,4 +1,5 @@\n a\n b\n+c\n d\n@@ -10,2 +11,1 @@\n x\n-y")].sort((a, b) => a - b)) === J([3, 11, 12]), "the lines a diff touches in the new file: added lines, and where a line was removed");
  const ds = M.declsOf('import x from "y";\n\nexport const LIST = [\n  1,\n];\nexport function f() {\n  return 1;\n}\nclass K {}\n', "ts");
  ok(J(ds) === J([{ name: "LIST", start: 3, end: 5 }, { name: "f", start: 6, end: 8 }, { name: "K", start: 9, end: 9 }]), "top-level TypeScript declarations with their line ranges", J(ds));
  const gd = M.declsOf("package model\n\nvar (\n\tMax = 3\n)\n\nfunc (c *Model) Levels() []int {\n\treturn nil\n}\n\nfunc New() *Model { return nil }\n", "go");
  ok(J(gd.map((d) => [d.name, d.start])) === J([["Max", 4], ["Model", 7], ["New", 11]]), "Go: a var block's names, a method under its receiver type, a function", J(gd));
  // Go: an entry package reaching a changed symbol of a module package
  const gtree = new Set(["go.mod", "cmd/sweeper/main.go", "internal/model/model.go", "internal/model/model_test.go", "internal/log/log.go"]);
  const gfiles: Record<string, string> = { "go.mod": "module example.test/acme/router\n\ngo 1.22\n", "cmd/sweeper/main.go": 'package main\n\nimport (\n\t"fmt"\n\tc "example.test/acme/router/internal/model"\n\t"example.test/acme/router/internal/log"\n)\n\nfunc main() {\n\tlog.Line("x")\n\tfmt.Println(c.New())\n}\n',
    "internal/model/model.go": "package model\n\ntype Model struct{}\n\nfunc New() *Model {\n\treturn &Model{}\n}\n", "internal/log/log.go": "package log\n\nfunc Line(s string) {}\n" };
  const ga = await M.analyse({ entry: M.entryOf(["/app/sweeper"], gtree), tree: gtree, changed: [{ path: "internal/model/model.go", patch: "@@ -5,3 +5,3 @@\n func New() *Model {\n-\treturn nil\n+\treturn &Model{}\n }", text: gfiles["internal/model/model.go"] }], read: async (p) => gfiles[p] ?? null });
  ok(ga.reach.length === 1 && ga.reach[0].symbol === "New" && J(ga.reach[0].chain.map((l) => `${l.path}:${l.line}`)) === J(["cmd/sweeper/main.go:1", "cmd/sweeper/main.go:5", "cmd/sweeper/main.go:11", "internal/model/model.go:5"]), "Go: the entry package imports the module package and uses the changed function (aliased import)", J(ga));
  const gb = await M.analyse({ entry: M.entryOf(["/app/sweeper"], gtree), tree: gtree, changed: [{ path: "internal/model/model.go", patch: "@@ -3,1 +3,1 @@\n-type Model struct{ a int }\n+type Model struct{}", text: gfiles["internal/model/model.go"] }], read: async (p) => gfiles[p] ?? null });
  ok(gb.reach.length === 1 && gb.reach[0].symbol === "Model", "Go: a type used by another declaration of its own package is reached", J(gb.reach));
  // co-release counts: over the commits that moved this service's tag
  const t = "image: r/app:{tag}", mv = (files: string[]) => ({ files: Object.fromEntries(files.map((f) => [f, ["image: r/app:1.0.1-abcdef1"]])) });
  const co = M.coRelease([mv(["w", "r"]), mv(["w", "r", "q"]), mv(["r"]), { files: { w: ["memory: 1Gi"] } }], { path: "w", template: t }, [{ service: "reader", path: "r", template: t }, { service: "scheduler", path: "q", template: t }]);
  ok(J(co) === J([{ with: "reader", together: 2, of: 2 }, { with: "scheduler", together: 1, of: 2 }]), "moved with reader in 2 of its 2 releases, with scheduler in 1 (a commit that moved no tag is no release)", J(co));
  // the judge's answer is checked; anything else is no verdict
  const allowed = ["https://github.com/acme/router/blob/abc/src/items.ts#L2"];
  ok(M.cleanVerdict({ verdict: "needs_update", reason: "It reads the list.", refs: [allowed[0], "https://elsewhere.example/x"] }, allowed, "t")?.refs.length === 1, "a valid verdict keeps only refs from the input");
  ok(M.cleanVerdict({ verdict: "maybe", reason: "x" }, allowed, "t") === null && M.cleanVerdict({ verdict: "not_needed", reason: "" }, allowed, "t") === null && M.cleanVerdict({ verdict: "not_needed", reason: "x".repeat(301) }, allowed, "t") === null && M.cleanVerdict(null, allowed, "t") === null,
    "an unknown verdict, no reason, a reason over one sentence's length, no answer: no verdict");
  ok(M.pinned("acme/router", "f".repeat(40), "src/a b.ts", 3) === `https://github.com/acme/router/blob/${"f".repeat(40)}/src/a%20b.ts#L3`, "links pinned to the merge commit");
}

// ---------- the module, against the fictional GitHub ----------
const gh = prWatchGitHub(fixtureData()), D = gh.data, X = addMissedLayout(D);
process.env.CREW_GITHUB_API = gh.origin; process.env.CREW_GITHUB_TOKEN = "fixture-token"; process.env.CREW_GH_NO_CLI = "1"; process.env.CREW_GH = "0"; delete process.env.CREW_PR_WATCH;
// the stubbed judge: a candidate whose env selects a module the chains never pass through does not need the update
const asked: string[] = []; let cand42: any = null;
const judge: M.JudgeFn = async (text, allowed) => { const input = JSON.parse(text.split("Input (JSON):\n")[1].split("\n\nThe merge's diff")[0]); asked.push(input.service);
  const sel = input.env.find((e: any) => e.name === "SCHEDULER_MODULE")?.value, chains: string[] = input.reachableChangedSymbols.flatMap((s: any) => s.chain);
  if (sel && !chains.some((l) => l.includes(`scheduler-${sel}`))) return { verdict: "not_needed", reason: `SCHEDULER_MODULE=${sel} selects scheduler-${sel}, which no chain passes through.`, refs: [], at: new Date().toISOString() };
  return { verdict: "needs_update", reason: `${input.service} runs code that uses the changed symbols.`, refs: allowed.slice(0, 1), at: new Date().toISOString() }; };
const dir = mkdtempSync(join(tmpdir(), "pr-watch-missed-")), W = createPrWatch({ dataDir: dir, poller: new GitHubPoller(), judge });
const call = async (path: string, body?: unknown) => { const url = new URL(`http://127.0.0.1${path}`), writing = body !== undefined;
  const r = await W.handle(new Request(url, writing ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}), url, { kind: "desktop" }, writing); return { status: r!.status, body: await r!.json() }; };
const refresh = async () => { const at = W.snapshot.at; await call("/api/prs/refresh", {}); await until(() => W.snapshot.at !== at && !W.view().refreshing, 15000); await W.judge(); };
const row = (id: string): any => W.view().merged.find((r: any) => r.id === id);
const svcs = (list: any[]) => (list ?? []).map((c: any) => c.service).sort();
try {
  await call("/api/prs/settings", { settings: X.settings });
  await call("/api/prs/watch", { url: `https://github.com/${X.app}` });
  await until(() => !!W.snapshot.at && !W.view().refreshing, 15000); await W.judge();
  const r41 = row(X.id41), prod = r41?.missed?.envs.find((e: any) => e.env === "production");
  ok(r41?.tab === "live" && r41.envs[0].on === true, "the anyOn rule is unchanged: reader and scheduler-a run #41, so production has it (live)", J(r41?.envs));
  ok(J(svcs(prod?.candidates)) === J(["scheduler-b", "writer"]), "writer and scheduler-b may be missed: their entries reach a symbol #41 changed", J(r41?.missed));
  ok(!J(r41?.missed).includes('"janitor"'), "janitor lags too, but nothing it reaches changed: skew only, never shown");
  const un = Object.fromEntries((prod?.unanalysed ?? []).map((u: any) => [u.service, u.why.en]));
  ok(/names no container command or args/.test(un.migrator ?? "") && /Python is not analysed/.test(un.exporter ?? ""), "migrator (no command) and exporter (Python) are listed as not analysed, with why, not as candidates", J(prod?.unanalysed));
  const w = prod?.candidates.find((c: any) => c.service === "writer"), qb = prod?.candidates.find((c: any) => c.service === "scheduler-b");
  ok(w?.entry.source === "bin/writer.ts" && J(w.entry.argv) === J(["node", "dist/bin/writer.js"]), "the writer's entry: node dist/bin/writer.js → bin/writer.ts", J(w?.entry));
  const items = w?.reach.find((x: any) => x.symbol === "EXCLUDED_ITEMS"), model = w?.reach.find((x: any) => x.symbol === "modelFor");
  ok(items && items.path === "src/items.ts" && items.line === 2 && J(items.chain.map((l: any) => `${l.path}:${l.line}`)) === J(["bin/writer.ts:1", "bin/writer.ts:2", "bin/writer.ts:8", "src/items.ts:2"]) && model?.path === "src/model.ts",
    "the chain: bin/writer.ts imports the list (line 2), uses it (line 8), declared at src/items.ts:2; the model module too", J(w?.reach));
  ok(items?.url === `https://github.com/${X.app}/blob/${D.merge(X.p41)}/src/items.ts#L2` && items.chain.every((l: any) => l.url.includes(`/blob/${D.merge(X.p41)}/`)), "every link is pinned to the merge commit", J(items));
  ok(qb && J(qb.reach.map((x: any) => x.symbol)) === J(["modelFor"]) && qb.reach[0].chain.some((l: any) => l.path === "src/scheduler-a.ts") && J(qb.envRefs) === J([{ name: "SCHEDULER_MODULE", value: "b" }]),
    "scheduler-b: bin/scheduler.ts reaches modelFor through scheduler-a (statically), its env selects b", J(qb));
  ok(J(w?.coRelease) === J([{ with: "reader", together: 14, of: 14 }, { with: "scheduler-a", together: 3, of: 14 }]) && J(qb?.coRelease) === J([{ with: "reader", together: 0, of: 5 }, { with: "scheduler-a", together: 5, of: 5 }]),
    "co-release: writer moved with reader in 14 of its 14 releases, with scheduler-a in 3; scheduler-b with scheduler-a in 5 of 5", J([w?.coRelease, qb?.coRelease]));
  ok(!J(r41?.missed).includes("README"), "a changed file that is not code is no symbol");
  // the judge, on the candidates only
  ok(J([...asked].sort()) === J(["scheduler-b", "writer", "writer"]), "the judge is asked about the candidates only (writer and scheduler-b for #41, writer for #42's deploy PR)", J(asked));
  const r41b = row(X.id41), wv = r41b.missed.envs[0].candidates.find((c: any) => c.service === "writer"), qv = r41b.missed.envs[0].candidates.find((c: any) => c.service === "scheduler-b");
  ok(wv?.verdict?.verdict === "needs_update" && qv?.verdict?.verdict === "not_needed" && /SCHEDULER_MODULE=b/.test(qv.verdict.reason), "the judge: writer needs the update, scheduler-b does not (its env selects scheduler-b)", J([wv?.verdict, qv?.verdict]));
  ok(wv?.reach.length && wv.entry && wv.coRelease.length, "the deterministic evidence stays beside the verdict");
  ok(r41b.lags === true && r41b.tab === "live", "a needs_update candidate: the row keeps 'a service still lags', and it stays live (the live rule is unchanged)");
  // preventive: the open deploy pull request moves reader and scheduler-a to a tag carrying #42 and leaves the others
  const r42 = row(X.id42), dep = r42?.missed?.deploys?.[0];
  ok(r42?.tab === "merged" && dep?.pr === `${X.cfg}#12` && J(dep.sets.map((x: any) => x.service).sort()) === J(["reader", "scheduler-a"]) && J(svcs(dep.candidates)) === J(["writer"]),
    "deploy PR #12 leaves writer behind (#42 changed the list the writer reads): flagged before it merges", J(r42?.missed));
  ok(!dep.candidates.some((c: any) => c.service === "scheduler-b"), "scheduler-b is left behind by #12 too, but #42 changed nothing it reaches: skew only, not flagged");
  cand42 = structuredClone(W.snapshot.merged!.find((r) => r.id === X.id42)!);
  ok(!r42.missed.envs.length && r42.lags === false, "#42 runs nowhere yet: no partial release, nothing lags", J(r42?.missed?.envs));
  ok(J(r42.missed.deploys[0].unanalysed.map((u: any) => u.service).sort()) === J(["exporter", "migrator"]), "the deploy PR's leftovers that cannot be analysed are said too");
  // the release brief lists the writer under Before going live
  const br = await call("/api/prs/brief", { prs: [X.id42] }), mops = (br.body.batches?.[0]?.ops ?? []).filter((o: any) => o.kind === "missed");
  ok(br.status === 200 && J(mops.map((o: any) => o.names[0])) === J(["writer"]) && mops[0].url.includes(`/blob/${D.merge(X.p42)}/`) && /uses the changed symbols/.test(mops[0].quote), "the brief's Before going live lists writer (needs_update), not scheduler-b (not_needed)", J(mops));
  // cached: another refresh asks the judge nothing
  const n0 = asked.length; await refresh();
  ok(asked.length === n0 && row(X.id41).missed.envs[0].candidates.every((c: any) => c.verdict), "a refresh with nothing new: every verdict from the cache, the judge not asked", J(asked));
  const reads = gh.calls.filter((c) => c.path.includes("/git/trees/") || c.path.includes(`/repos/${X.app}/contents/`)).length; const nr = gh.calls.length; await refresh();
  ok(gh.calls.slice(nr).filter((c) => c.path.includes("/git/trees/") || c.path.includes(`/repos/${X.app}/contents/`)).length === 0 && reads > 0, "the analysis of an entry at a merge commit is kept: a later refresh reads no tree and no source again");
  ok(J(Object.keys(JSON.parse(readFileSync(join(dir, "pr-watch", "missed.json"), "utf8")).verdicts).length) === "3", "the verdicts are kept in missed.json by (merge, service, tag, config file sha)");
  // the captain's "not needed" and its undo
  const bad = await call("/api/prs/missed/ok", { pr: X.id41, service: "janitor" });
  ok(bad.status === 400 && /not a service that may be missed/.test(bad.body.error), "a service that is no candidate cannot be marked", J(bad.body));
  const okd = await call("/api/prs/missed/ok", { pr: X.id41, service: "writer" });
  ok(okd.status === 200 && okd.body.merged.find((r: any) => r.id === X.id41).lags === false && okd.body.merged.find((r: any) => r.id === X.id41).missed.envs[0].candidates.find((c: any) => c.service === "writer").ok, "marked not needed: the line 'a service still lags' goes, the candidate shows the mark");
  ok(JSON.parse(readFileSync(join(dir, "pr-watch", "state.json"), "utf8")).missedOk?.[`${X.id41}|writer`.toLowerCase()]?.service === "writer", "the mark is in state.json, per merge and service");
  const W2 = createPrWatch({ dataDir: dir, poller: new GitHubPoller(), judge }); ok(W2.view().merged.find((r: any) => r.id === X.id41)?.lags === false, "a restart keeps the mark"); W2.stop();
  const undo = await call("/api/prs/missed/undo", { pr: X.id41, service: "writer" });
  ok(undo.status === 200 && undo.body.merged.find((r: any) => r.id === X.id41).lags === true, "undo: it lags again");
  ok((await call("/api/prs/missed/undo", { pr: X.id41, service: "writer" })).status === 400, "an undo of no mark is refused");
  // the deploy PR merged (reader, scheduler-a on 1.6.0), then the writer moves too: no longer a candidate
  D.files[X.manifestOf("writer")] = D.files[X.manifestOf("writer")].replace(X.tag(X.old, "1.4.0"), X.tag(X.v16, "1.6.0"));
  await refresh(); const moved = row(X.id41);
  ok(!(moved.missed?.envs ?? []).some((e: any) => e.candidates.some((c: any) => c.service === "writer")) && moved.lags === false && moved.missed.envs[0].candidates[0].released.includes("writer"), "the writer moved to a tag carrying #41: no longer may be missed, nothing lags", J(moved.missed));
  ok(!gh.calls.some((c) => c.method !== "GET" && c.path !== "/graphql"), "nothing written to GitHub");
} finally { W.stop(); }

// ---------- reads that fail or run out: "not analysed", never skew only, never a failed refresh ----------
{
  const fresh = async (limits: Record<string, number>, label: string) => { const dd = mkdtempSync(join(tmpdir(), `pr-watch-missed-${label}-`)), Wx = createPrWatch({ dataDir: dd, poller: new GitHubPoller(), judge, limits });
    const c = async (path: string, body: unknown) => { const url = new URL(`http://127.0.0.1${path}`); return (await Wx.handle(new Request(url, { method: "POST", body: JSON.stringify(body) }), url, { kind: "desktop" }, true))!.json(); };
    await c("/api/prs/settings", { settings: X.settings }); await c("/api/prs/watch", { url: `https://github.com/${X.app}` });
    await until(() => !!Wx.snapshot.at && !Wx.view().refreshing, 15000); return { Wx, dd, c }; };
  const wasWriter = D.files[X.manifestOf("writer")]; D.files[X.manifestOf("writer")] = wasWriter.replace(X.tag(X.v16, "1.6.0"), X.tag(X.old, "1.4.0"));
  // the writer's entry file answers 502 once: the writer is "not analysed this refresh", and that is not kept
  gh.knobs.contentsFail = `${X.app}/bin/writer.ts`;
  const a = await fresh({}, "502"), u41 = a.Wx.view().merged.find((r: any) => r.id === X.id41)?.missed?.envs[0];
  ok(!svcs(u41?.candidates).includes("writer") && /GitHub did not return a file/.test((u41?.unanalysed ?? []).find((x: any) => x.service === "writer")?.why.en ?? ""), "a 502 on the entry: writer is 'not analysed this refresh', not dropped as skew only", J(u41));
  ok(!Object.keys(JSON.parse(readFileSync(join(a.dd, "pr-watch", "missed.json"), "utf8")).analysis).some((k) => k.includes("writer")), "an analysis that hit a failed read is not kept");
  gh.knobs.contentsFail = null; const at0 = a.Wx.snapshot.at; await a.c("/api/prs/refresh", {}); await until(() => a.Wx.snapshot.at !== at0 && !a.Wx.view().refreshing, 15000);
  ok(svcs(a.Wx.view().merged.find((r: any) => r.id === X.id41)?.missed?.envs[0]?.candidates).includes("writer"), "the next refresh reads it again: writer is a candidate");
  a.Wx.stop();
  // the check's own read cap: past it, "not analysed"; the refresh itself completes with every row
  const b = await fresh({ missedReads: 2, judges: 0 }, "cap"), v = b.Wx.view(), m41 = v.merged.find((r: any) => r.id === X.id41);
  ok(!v.error && !!m41 && !!v.merged.find((r: any) => r.id === X.id42), "past the check's read cap the refresh still completes (no error, every merged row)", J([v.error, v.merged.length, v.rows?.length]));
  ok((m41?.missed?.envs[0]?.unanalysed ?? []).some((x: any) => /reads it may take were used/.test(x.why.en)), "and the services it could not read are 'not analysed this refresh'", J(m41?.missed));
  b.Wx.stop();
  // the check's reads spend their own budget: the smallest refresh budget that fits the list alone (measured: the
  // reads counted here + 1) still fits it with the check on, also when a deploy PR's tags carry no commit
  const n0 = gh.calls.length, c0 = await fresh({ judges: 0 }, "count"), listReads = gh.calls.slice(n0).filter((x) => !/\/git\/trees\/|\/contents\/(bin|src)\/|\/pulls\?state=open|\/pulls\/\d+\/files\?per_page=100|\/commits\?path=|\/commits\/[0-9a-f]{40}$/.test(x.path)).length; c0.Wx.stop();
  const d0 = await fresh({ judges: 0, reads: listReads + 1 }, "budget");
  ok(!d0.Wx.view().error && svcs(d0.Wx.view().merged.find((r: any) => r.id === X.id41)?.missed?.envs[0]?.candidates).includes("writer"), "the refresh's own budget is not spent by the check", J([listReads, d0.Wx.view().error]));
  d0.Wx.stop();
  // a deploy pull request whose tags carry no commit: the tag list and the compare are read on this check's budget too
  const dp = X.deployPr, patches1 = dp.patches, tags1 = D.tags[X.app];
  dp.patches = Object.fromEntries(Object.entries(patches1).map(([f, p]) => [f, String(p).replace(X.tag(X.v16, "1.6.0"), "1.6.0")]));
  D.tags[X.app] = [...(tags1 ?? []), { name: "1.6.0", sha: X.v16 }];
  const nt = gh.calls.length, t0 = await fresh({ judges: 0, reads: listReads + 1 }, "plaintag"), dep42 = t0.Wx.view().merged.find((r: any) => r.id === X.id42)?.missed?.deploys?.[0];
  ok(!t0.Wx.view().error && svcs(dep42?.candidates).includes("writer") && gh.calls.slice(nt).some((x) => x.path.includes(`/repos/${X.app}/tags`)), "a deploy PR with plain tags: read on the check's own budget, the refresh's is not spent, writer still flagged", J([t0.Wx.view().error, dep42]));
  t0.Wx.stop(); dp.patches = patches1; D.tags[X.app] = tags1 as any;
  // a changed file larger than GitHub hands over in one read (over 1 MB): a fixed answer, so the analysis is kept, not retried
  const pf = X.p41.files, pp = X.p41.patches; X.p41.files = [...pf, "src/big.ts"]; X.p41.patches = { ...pp, "src/big.ts": "@@ -1 +1 @@\n-export const big = 0;\n+export const big = 1;" };
  D.files[`${X.app}/src/big.ts`] = `export const big = 1;\n// ${"x".repeat(820_000)}\n`;
  const g0 = await fresh({ judges: 0 }, "big"), b41 = g0.Wx.view().merged.find((r: any) => r.id === X.id41)?.missed?.envs[0];
  ok(svcs(b41?.candidates).includes("writer") && !J(b41).includes("GitHub did not return") && Object.keys(JSON.parse(readFileSync(join(g0.dd, "pr-watch", "missed.json"), "utf8")).analysis).length > 0, "a changed file over 1 MB is skipped as too large (kept), never 'tried again' forever", J(b41?.unanalysed));
  g0.Wx.stop(); X.p41.files = pf; X.p41.patches = pp; delete D.files[`${X.app}/src/big.ts`];
  // more than 30 changed code files and nothing reached in the first 30: not analysed, not skew only
  const p41 = X.p41, files0 = p41.files, patches0 = p41.patches;
  p41.files = [...Array.from({ length: 31 }, (_, i) => `src/gen/f${i}.ts`), ...files0]; p41.patches = { ...patches0, ...Object.fromEntries(p41.files.slice(0, 31).map((f: string) => [f, "@@ -1 +1 @@\n-export const a = 1;\n+export const a = 2;"])) };
  for (const f of p41.files.slice(0, 31)) D.files[`${X.app}/${f}`] = "export const a = 2;\n";
  const e0 = await fresh({ judges: 0 }, "many"), j41 = e0.Wx.view().merged.find((r: any) => r.id === X.id41)?.missed?.envs[0];
  ok(/only the first 30 were analysed/.test((j41?.unanalysed ?? []).find((x: any) => x.service === "writer")?.why.en ?? ""), "33 changed code files, none of the first 30 reached: writer is 'not analysed' with why", J(j41));
  e0.Wx.stop(); p41.files = files0; p41.patches = patches0;
  D.files[X.manifestOf("writer")] = wasWriter;
}

// ---------- the judge fails or answers badly: cannot_tell, never a guess; the real model path ----------
{
  const fails: M.JudgeFn = async () => { throw new Error("the provider is not signed in"); };
  const dir2 = mkdtempSync(join(tmpdir(), "pr-watch-missed-fail-")), W3 = createPrWatch({ dataDir: dir2, poller: new GitHubPoller(), judge: fails, limits: { judges: 1 } });
  D.files[X.manifestOf("writer")] = D.files[X.manifestOf("writer")].replace(X.tag(X.v16, "1.6.0"), X.tag(X.old, "1.4.0"));
  const call3 = async (path: string, body: unknown) => { const url = new URL(`http://127.0.0.1${path}`); return (await W3.handle(new Request(url, { method: "POST", body: JSON.stringify(body) }), url, { kind: "desktop" }, true))!.json(); };
  await call3("/api/prs/settings", { settings: X.settings }); await call3("/api/prs/watch", { url: `https://github.com/${X.app}` });
  await until(() => !!W3.snapshot.at && !W3.view().refreshing, 15000);
  await until(() => (W3.view().merged.find((r: any) => r.id === X.id41)?.missed?.envs[0]?.candidates ?? []).some((c: any) => c.verdict), 10000); await new Promise((r) => setTimeout(r, 300));
  const cs = W3.view().merged.find((r: any) => r.id === X.id41)?.missed?.envs[0]?.candidates ?? [], judged = cs.filter((c: any) => c.verdict);
  ok(judged.length === 1 && judged[0].verdict.verdict === "cannot_tell" && judged[0].verdict.failed && /not signed in/.test(judged[0].verdict.reason), "a failed judge: cannot_tell with the reason, never guessed", J(cs.map((c: any) => c.verdict)));
  ok(cs.some((c: any) => !c.verdict && c.judging), "at most the set number of judges a refresh: the rest wait for the next one", J(cs.map((c: any) => [c.service, c.verdict, c.judging])));
  ok(W3.view().merged.find((r: any) => r.id === X.id41)?.lags === false, "cannot_tell keeps no 'still lags' line");
  W3.stop();
  // the real path: Agents.run with the stub provider and the missed_verdict tool (its tool calls go to Agents.callTool)
  const agents = new Agents(mkdtempSync(join(tmpdir(), "pr-watch-missed-agents-")), () => "http://127.0.0.1:9");
  const viaAgents = stubProvider(async (url, init) => { const name = String(url).split("/api/tools/")[1], token = String((init.headers as any)["x-crew-tool-token"]);
    return new Response(JSON.stringify(await agents.callTool(token, name, JSON.parse(String(init.body))))); });
  const real = M.modelJudge(() => agents, () => viaAgents);
  const r42 = cand42, cand = r42.missed.deploys[0].candidates.find((c: any) => c.service === "writer");
  const allowed = M.refsOf(cand, r42.repo, r42.mergeSha), text = M.judgeText(cand, r42, r42.missed!.diff);
  ok(text.startsWith("MISSED SERVICE") && text.length <= 24000 && text.includes("bin/writer.ts") && text.includes("moved with reader in 14 of its 14 releases") && text.includes("releasedServices"), "the judge's input: the entry, the chains, the co-release counts and the released services, bounded", text.slice(0, 300));
  const v = await real(text, allowed);
  ok(v.verdict === "needs_update" && v.refs.length === 1 && allowed.includes(v.refs[0]) && !v.failed, "through Studio's model path (Agents.run, one tool): a checked verdict", J(v));
  const job = [...agents.jobs.values()].find((x) => x.kind === "pr-missed-judge");
  ok(!!job?.operatingRules?.hash && job.status === "done", "the judge's turn carries Studio's operating rules, as every Agents.run does", J(job?.operatingRules));
  const silent = await real(`${text}\nSTUB_MISSED_NONE`, allowed);
  ok(silent.verdict === "cannot_tell" && silent.failed && /gave no verdict/.test(silent.reason), "a model that gives no verdict: cannot_tell", J(silent));
  const refused = await M.modelJudge(() => agents, () => { throw new Error("unknown provider identity: nope"); })(text, allowed);
  ok(refused.verdict === "cannot_tell" && /unknown provider identity/.test(refused.reason), "a provider that cannot be made: cannot_tell", J(refused));
}
gh.stop();
end();
