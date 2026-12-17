import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// A skill imported from the captain's own skills folder follows that folder in the review room (docs/units/review-room.md,
// "A skill from your own skills folder"; src/skills.ts followLocal, src/domain/review-explain.ts follow). On a real
// code-firstmate Task stopped at its merge card, with a scripted stub provider, temporary data and a temporary HOME (never the
// operator's ~/.claude or ~/.codex):
//   - a changed folder is read before the next run: a new version (same id, next v, same source) that runs with no script
//     approval to make (a signed decision via local-skills-home, by the captain's own skills folder);
//   - a room whose saved pick names an older version runs the newest, and each run records the version and hashes it used;
//   - a folder that is gone keeps the newest recorded version, and the run's status says so;
//   - a skill imported from a folder elsewhere is a snapshot: its scripts still ask for the captain's decision.
//        bun tests/review-room-explain-local.ts
import { mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { harness, suite, until } from "./rt-harness";
const { ok, end } = suite("review-room-explain-local");
const root = join(import.meta.dir, "..");
const data = mkdtempSync(join(tmpdir(), "crew-room-explain-local-"));
const { prepareSandbox, registerSandbox } = await import("../src/sandbox-repo");
prepareSandbox(data); registerSandbox(data);
const { installCode } = await import("../src/domain/code");
const { Projects } = await import("../src/doors");
const { SkillPackages } = await import("../src/skillpkg");
const def = readFileSync(join(root, "packs/firstmate/workflows/code-firstmate.wf.yaml"), "utf8")
  .replace('- { id: reviewer, label: Reviewer, seat: reviewer, skill: "pack:firstmate/skills/reviewer.md" }', '- { id: reviewer, label: Reviewer, seat: reviewer, provider: tutor, model: t-1, skill: "pack:firstmate/skills/reviewer.md" }');
const H = await harness([def], { data, checkRoots: [] });
const E = H.engine;
installCode(E, { dataDir: data, projects: new Projects(data) });
E.policies.setProject("sandbox", { install: false });

// ---------- a made-up Task to its merge card ----------
const intent = ["Add a percent function to money-kit",
  "STUB_FILE src/percent.ts :: // A percent of an amount in cents, rounded to the cent.\\nexport function percent(amount: number, pct: number): number {\\n  return Math.round((amount * pct) / 100);\\n}\\n",
  'STUB_FILE test/percent.test.ts :: import { expect, test } from "bun:test";\\ntest("percent rounds to the cent", async () => { const { percent } = await import("../src/percent"); expect(percent(1999, 15)).toBe(300); });\\n'].join("\n");
const r = E.start({ workflow: "code-firstmate", text: intent, params: {} });
const waitCard = async (kind: string) => { await until(() => E.cards.list({ run: r.id, open: true }).some((c) => c.kind === kind) || ["succeeded", "failed"].includes(E.get(r.id)!.status), 120000); return E.cards.list({ run: r.id, open: true }).find((c) => c.kind === kind); };
await E.answer((await waitCard("dispatch"))!.id, { choice: "dispatch", by: "captain" });
const merge = (await waitCard("merge"))!;
if (!merge) { console.log(E.get(r.id)!.status, E.get(r.id)!.error); throw new Error("the Task never reached its merge card"); }
await until(() => E.get(r.id)!.nodes[merge.node].waiting === "card", 10000);
const room = E.reviewRoom!, X = room.explain, id = merge.id;
const pk = new SkillPackages({ dataDir: data, skills: E.skillLibrary(), brew: false, uv: false });
E.deps.skillPackages = pk;

// ---------- the captain's own skills folder, in a temporary HOME ----------
const home = mkdtempSync(join(tmpdir(), "crew-local-home-")), folder = join(home, ".claude", "skills", "page-local");
const put = (dir: string, rel: string, text: string) => { mkdirSync(join(dir, rel, ".."), { recursive: true }); writeFileSync(join(dir, rel), text); };
const writeSkill = (dir: string, name: string, marker: string) => {
  put(dir, "SKILL.md", `---\nname: ${name}\ndescription: A one-page explanation, checked by its own script.\n---\n# ${name}\n\nWrite index.html. ${marker}\n`);
  put(dir, "scripts/check.sh", `#!/bin/sh\n# ${marker}\ngrep -q '<h1>' "$1"\n`); };
writeSkill(folder, "page-local", "FIRST TEXT");
const S = E.skillLibrary(); (S as any).localHome = home;
S.importHome("claude", "page-local", "captain", home);
const libOf = (sid: string) => S.library().find((s: any) => s.id === sid) as any;
const v1 = libOf("page-local");
ok(v1?.current === 1 && v1.sourceKind === "home" && v1.source === "~/.claude/skills/page-local", "fixture: the skill is imported from the skills home at v1", JSON.stringify(v1 && { v: v1.current, kind: v1.sourceKind, source: v1.source }));
ok(v1?.local?.folder === "~/.claude/skills/page-local", "a skill from the captain's skills home follows its folder (the folder, home shortened)", JSON.stringify(v1?.local));

// ---------- a scripted provider: each round runs the next script, through the real tool route ----------
const script: any[][] = [], prompts: string[] = [];
const scripted = (pid: string, model: string) => ({ id: pid, model, sandboxFree: true, start(system: string, _tools: any[], ctx: any) {
  prompts.push(system);
  return { interrupt() {}, async *send(_text: string) {
    for (const [name, args] of script.shift() ?? []) {
      const res = await fetch(`${ctx.studioUrl}/api/tools/${name}`, { method: "POST", headers: { "content-type": "application/json", "x-crew-tool-token": ctx.token }, body: JSON.stringify(args) }); const j = await res.json();
      yield { type: "toolStart", id: name, name, args } as any; yield { type: "toolEnd", id: name, rows: null, error: j?.error ?? null, result: JSON.stringify(j) } as any; }
    yield { type: "turnEnd", status: "ok", usage: { usd: 0.1, inTokens: 10, outTokens: 5 } } as any; } }; } });
const baseProvider = E.deps.provider; E.deps.provider = (pid?: string, model?: string) => pid === "tutor" ? scripted(pid, model ?? "") : baseProvider(pid, model);
const refused = async (f: () => any) => { try { await f(); return null; } catch (e: any) { return e; } };
const waitRun = async (n: number, ms = 60000) => { await until(() => { const v = X.view(id); return v.running == null && v.runs.find((x: any) => x.n === n)?.status !== "running"; }, ms); return X.view(id).runs.find((x: any) => x.n === n); };
const page = (marker: string) => [["out_write", { path: "index.html", content: `<!doctype html><h1>${marker}</h1>` }], ["explain_done", { entry: "index.html", summary: marker }]];
const generate = async (sid: string) => { const e: any = await refused(() => X.generate(id, { skill: sid }, "captain")); return e?.offer ?? null; };

// ---------- the room picked the skill at v1; then the captain changed the folder ----------
X.select(id, "page-local");
ok(X.view(id).selected?.id === "page-local" && X.view(id).selected?.v === 1, "fixture: the room picked the skill at v1");
writeSkill(folder, "page-local", "SECOND TEXT");
const o2 = await generate("page-local");
const v2 = libOf("page-local");
ok(v2?.current === 2 && v2.versions.length === 2 && v2.source === v1.source && v2.sourceKind === "home" && v2.sha256 !== v1.sha256, "the next run reads the changed folder: a new version, same id and source", JSON.stringify(v2 && { v: v2.current, source: v2.source }));
ok(o2?.skill?.id === "page-local" && o2.skill.v === 2 && o2.local?.folder === "~/.claude/skills/page-local" && o2.local.state === "updated", "the confirmation names the new version and the folder it follows", JSON.stringify(o2 && { skill: o2.skill, local: o2.local }));
ok(o2?.decide?.state === "approved" && o2.decide.via === "local-skills-home", "its scripts need no approval: the decision is recorded by itself, via local-skills-home", JSON.stringify(o2?.decide));
const ap = pk.approvals.all("page-local").filter((a) => a.v === 2);
ok(ap.length === 1 && ap[0].v === 2 && ap[0].scripts === "approved" && ap[0].via === "local-skills-home" && ap[0].by === "captain's own skills folder" && ap[0].sha256 === v2.sha256 && ap[0].filesSha256 === v2.filesSha256,
  "one signed decision, bound to both hashes of the new version, by the captain's own skills folder", JSON.stringify(ap));
script.push(page("made by the second text"));
await X.generate(id, { skill: "page-local", confirm: o2?.hash }, "captain");
const run1 = await waitRun(1);
ok(run1?.status === "done" && run1.skill.id === "page-local" && run1.skill.v === 2 && run1.skill.sha256 === v2.sha256 && run1.skill.filesSha256 === v2.filesSha256, "a room whose pick named v1 ran the newest version, and the run records its version and both hashes", JSON.stringify(run1 && { status: run1.status, error: run1.error, skill: run1.skill }));
ok(run1?.local?.folder === "~/.claude/skills/page-local" && run1.local.state === "same" && run1.local.v === 2, "the run keeps what Studio found in the folder when it started (v2, read at the confirmation)", JSON.stringify(run1?.local));
ok(prompts.some((p) => p.includes("SECOND TEXT")) && !prompts.some((p) => p.includes("FIRST TEXT")), "the skill's text the run got is the folder as it is now");
const vw: any = X.view(id);
ok(vw.versions.at(-1)?.skill?.v === 2 && vw.selected?.v === 2, "the version made records the skill version; the room's pick is the newest", JSON.stringify({ ver: vw.versions.at(-1)?.skill, sel: vw.selected }));
ok(vw.skills.find((s: any) => s.id === "page-local")?.local === "~/.claude/skills/page-local", "the room's picker lists the folder the skill follows");
const ledger = E.trusted(r.id).entries.filter((x: any) => x.record === "review-room-explain-start") as any[];
ok(ledger.at(-1)?.data?.skill?.v === 2 && ledger.at(-1)?.data?.skill?.sha256 === v2.sha256 && ledger.at(-1)?.data?.local?.v === 2, "the ledger names the version, its hash and the folder read", JSON.stringify(ledger.at(-1)?.data?.skill));

// ---------- the same folder again: nothing new, nothing asked ----------
const decisions = pk.approvals.all("page-local").length;
const o3 = await generate("page-local");
ok(o3?.skill?.v === 2 && libOf("page-local").current === 2 && o3.local?.state === "same" && pk.approvals.all("page-local").length === decisions, "an unchanged folder adds no version and no decision", JSON.stringify(o3 && { v: o3.skill.v, local: o3.local }));

// ---------- the folder is gone: the newest recorded version runs, and the run says so ----------
renameSync(folder, `${folder}-moved`);
const o4 = await generate("page-local");
ok(o4?.skill?.v === 2 && o4.local?.state === "unavailable" && /no folder at ~\/\.claude\/skills\/page-local/.test(o4.local.reason ?? ""), "the confirmation says the folder could not be read and names the newest recorded version", JSON.stringify(o4?.local));
script.push(page("made while the folder was gone"));
await X.generate(id, { skill: "page-local", confirm: o4?.hash }, "captain");
const run2 = await waitRun(2);
ok(run2?.status === "done" && run2.skill.v === 2 && run2.local?.state === "unavailable" && run2.local.v === 2, "the run used the newest recorded version", JSON.stringify(run2 && { status: run2.status, error: run2.error, skill: run2.skill?.v, local: run2.local }));
ok(run2?.progress?.some((p: any) => p.local && /could not read ~\/\.claude\/skills\/page-local.*newest recorded version, v2/.test(p.text)), "its status says the folder could not be read and which version ran", JSON.stringify(run2?.progress?.map((p: any) => p.text)));
ok(!JSON.stringify(run2).includes(home), "the status names the folder with the home shortened, never the home path");
renameSync(`${folder}-moved`, folder);

// ---------- a skill from a folder elsewhere is a snapshot: its scripts ask, as before ----------
const elsewhere = join(mkdtempSync(join(tmpdir(), "crew-skill-elsewhere-")), "page-zip");
writeSkill(elsewhere, "page-zip", "ZIP TEXT");
S.importFolder(elsewhere, "captain");
const z = libOf("page-zip");
ok(z?.local === null && z.sourceKind === "folder", "a folder outside the skills homes is a snapshot (follows nothing)", JSON.stringify(z && { local: z.local, kind: z.sourceKind }));
writeSkill(elsewhere, "page-zip", "ZIP TEXT CHANGED");
const oz = await generate("page-zip");
ok(oz?.skill?.v === 1 && oz.decide?.state === "pending" && pk.approvals.all("page-zip").length === 0 && libOf("page-zip").current === 1, "its folder is not read again and its scripts still ask for the captain's decision", JSON.stringify(oz && { v: oz.skill?.v, decide: oz.decide?.state }));

H.stop();
end();
