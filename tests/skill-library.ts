import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
import { checkedTempDir } from "./lib/git-hygiene.mjs"; // temp folders only through the checked helper
// The built-in skill library (captain: "這裡沒有多個skill可以選" — the node panel had only plain-writing to pick):
//   - a new data folder and an existing one that holds only plain-writing both get every built-in skill (packs/*/skills),
//     each a short, principled text with a description and where it fits; seeding again adds nothing;
//   - the captain's own copy of a built-in skill (imported under the same name) is its next version, and a later seed
//     never puts the built-in back over it;
//   - skillFit suggests a skill for the roles and outputs its fits name, and refuses a node kind outside them;
//   - Firstmate chooses from the library: the draft contract lists it, a draft and studio_update_workflow_staffing take
//     a node's skills as ordered ids (pinned at the current version), and refuse an unknown id;
//   - importing from a skills home works with a temp HOME holding ~/.claude/skills/<name>/SKILL.md.
//      bun tests/skill-library.ts
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { Skills, skillFit, splitFrontmatter } from "../src/skills";
import { gateHarness } from "./gate-harness";
import { WORKFLOW_DRAFT_EXAMPLE } from "../src/workflow-draft-contract";

let pass = 0, fail = 0;
const ok = (v: any, name: string, detail = "") => { console.log(`${v ? "  ok   " : "  FAIL "} ${name}${v ? "" : " " + detail}`); v ? pass++ : fail++; };
const flows = { list: () => [], get: () => null, sourceSkill: () => null } as any;
const root = join(import.meta.dir, "..");
const builtins = readdirSync(join(root, "packs/core/skills")).filter((d) => existsSync(join(root, "packs/core/skills", d, "SKILL.md")));

// ---------- a new data folder ----------
const fresh = checkedTempDir("crew-skill-library-fresh-");
const lib = new Skills(fresh, flows).library();
ok(lib.length >= 10 && builtins.every((id) => lib.some((s) => s.id === id && s.sourceKind === "builtin" && s.current === 1)), "a new data folder gets every built-in skill (at least 10), each v1", JSON.stringify(lib.map((s) => s.id)));
ok(lib.every((s) => s.description.trim().length > 20 && s.fits && (s.fits.roles?.length ?? 0) > 0), "every built-in skill has a one-line description and says where it fits", JSON.stringify(lib.filter((s) => !s.fits || !s.description).map((s) => s.id)));
// plain-writing predates the rule; baton is upstream's text, vendored byte for byte (tests/review-baton.ts pins it)
const words = builtins.filter((id) => id !== "plain-writing" && id !== "studio-baton").map((id) => [id, splitFrontmatter(readFileSync(join(root, "packs/core/skills", id, "SKILL.md"), "utf8")).body.split(/\s+/).filter(Boolean).length] as const);
ok(words.length >= 10 && words.every(([, n]) => n <= 160), "the new built-in skills are short (about 150 words at most)", JSON.stringify(words));
ok(new Skills(fresh, flows).library().every((s) => s.current === 1 && s.versions.length === 1), "seeding again adds no version");

// ---------- an existing data folder with only plain-writing ----------
const old = checkedTempDir("crew-skill-library-old-");
{ const first = new Skills(old, flows).library(); const pw = first.find((s) => s.id === "plain-writing")!;
  for (const d of readdirSync(join(old, "skills", "_library"))) if (d !== "plain-writing") rmSync(join(old, "skills", "_library", d), { recursive: true, force: true });
  ok(readdirSync(join(old, "skills", "_library")).join() === "plain-writing", "the old folder holds only plain-writing");
  const now = new Skills(old, flows).library(); const pw2 = now.find((s) => s.id === "plain-writing")!;
  ok(now.length >= 10 && builtins.every((id) => now.some((s) => s.id === id)), "an existing data folder with only plain-writing gets the rest of the library on startup", JSON.stringify(now.map((s) => s.id)));
  ok(pw2.current === 1 && pw2.sha256 === pw.sha256 && pw2.versions.length === 1, "plain-writing keeps its v1 and hash (pins on it stay valid)"); }

// ---------- the captain's own version of a built-in skill ----------
{ const data = checkedTempDir("crew-skill-library-captain-"); const S = new Skills(data, flows); const before = S.library().find((s) => s.id === "code-review")!;
  const mine = join(checkedTempDir("crew-skill-library-src-"), "code-review"); mkdirSync(mine, { recursive: true });
  writeFileSync(join(mine, "SKILL.md"), "---\nname: code-review\ndescription: The captain's own review rules\n---\n\nCAPTAIN REVIEW RULES\n");
  let r: any = null, err = ""; try { r = S.importFolder(mine, "captain"); } catch (e: any) { err = e.message; }
  ok(r?.created && r.version.n === 2 && r.version.sourceKind === "folder", "importing the captain's own code-review makes v2 of the built-in (the captain's edit)", err || JSON.stringify(r?.version));
  const later = new Skills(data, flows).library().find((s) => s.id === "code-review")!;
  ok(later.current === 2 && later.sourceKind === "folder" && later.versions.length === 2 && later.versions[0].sha256 === before.sha256, "a later startup never puts the built-in back over the captain's version", JSON.stringify(later.versions));
  const S2 = new Skills(data, flows); ok(S2.body("code-review", 2, later.sha256).includes("CAPTAIN REVIEW RULES"), "the captain's version is the text a pin on v2 gets"); }

// ---------- fits: suggestions and the kind check ----------
{ const by = (id: string) => lib.find((s) => s.id === id)!.fits;
  ok(skillFit(by("code-review"), { kind: "agent", role: { id: "reviewer", label: "Reviewer" } }) >= 2 && skillFit(by("code-review"), { kind: "agent", role: { id: "designer", label: "Designer" } }) === 1,
    "code-review is suggested for a reviewer and only allowed for a designer");
  ok(skillFit(by("accessible-ui"), { kind: "agent", role: { id: "developer" }, format: "web" }) >= 3, "accessible-ui is suggested for a developer's web page (role and output)");
  ok(skillFit(by("film-direction"), { kind: "check" }) === 0 && skillFit(null, { kind: "agent" }) === 1, "a skill never fits a node kind outside its kinds; a skill with no fits goes on any agent node"); }

// ---------- Firstmate chooses from the library ----------
const h: any = gateHarness({ skills: true });
try {
  const contract = await h.tool("studio_workflow_draft_contract", {});
  ok(Array.isArray(contract.library) && contract.library.length >= 10 && contract.library.every((s: any) => s.id && s.v >= 1 && s.description) && contract.library.find((s: any) => s.id === "code-review")?.fits?.roles?.includes("reviewer"),
    "the draft contract lists the library with id, version, description and fits", JSON.stringify(contract.library?.slice?.(0, 2)));
  const draft = structuredClone(WORKFLOW_DRAFT_EXAMPLE) as any; draft.workflow.nodes[1].skills = ["web-interaction", "accessible-ui"];
  const d = await h.tool("studio_draft_workflow", draft);
  const make = d.draft ? h.rt.drafts.get(d.draft).def.nodes.find((n: any) => n.id === "make") : null;
  ok(JSON.stringify(make?.skills?.map((p: any) => `${p.id}@v${p.v}`)) === '["web-interaction@v1","accessible-ui@v1"]' && make.skills.every((p: any) => p.sha256 && p.sha256 === h.rt.defs.skillInfo(p.id, p.v)?.sha256),
    "a drafted node's skills are pinned in order at the library's current version", JSON.stringify(d).slice(0, 300) + JSON.stringify(make?.skills));
  const bad = structuredClone(WORKFLOW_DRAFT_EXAMPLE) as any; bad.workflow.nodes[1].skills = ["no-such-skill"];
  const refused = await h.tool("studio_draft_workflow", bad);
  ok(refused.code === "draft_invalid" && /not in the skill library/.test(JSON.stringify(refused)), "an unknown library skill id is refused", JSON.stringify(refused).slice(0, 300));
  const onCard = structuredClone(WORKFLOW_DRAFT_EXAMPLE) as any; onCard.workflow.nodes[0].skills = ["code-review"];
  ok((await h.tool("studio_draft_workflow", onCard)).code === "draft_invalid", "a card node takes no library skills");
  const saved = await h.tool("studio_save_workflow_draft", { draft: d.draft });
  const wf = saved.workflow; const read = await h.tool("studio_read_workflow", { workflow: wf });
  ok(Array.isArray(read.skillLibrary) && read.skillLibrary.length >= 10, "studio_read_workflow lists the library to choose from");
  const up = await h.tool("studio_update_workflow_staffing", { workflow: wf, base: read.workflow.version, nodes: [{ node: "make", skills: ["accessible-ui", "code-review"] }] });
  const after = h.rt.defs.get(wf).nodes.find((n: any) => n.id === "make");
  ok(up.status === "saved-no-task" && up.version === read.workflow.version + 1 && JSON.stringify(after.skills.map((p: any) => p.id)) === '["accessible-ui","code-review"]',
    "studio_update_workflow_staffing sets a node's library skills in order as a new version", JSON.stringify(up));
  ok(JSON.stringify(h.rt.defs.get(wf).diff?.skills) === JSON.stringify([{ node: "make", before: ["web-interaction@v1", "accessible-ui@v1"], after: ["accessible-ui@v1", "code-review@v1"] }]), "the new version's diff names the node's skill change", JSON.stringify(h.rt.defs.get(wf).diff));
  const off = await h.tool("studio_update_workflow_staffing", { workflow: wf, base: up.version, nodes: [{ node: "make", skills: [] }] });
  ok(off.status === "saved-no-task" && !h.rt.defs.get(wf).nodes.find((n: any) => n.id === "make").skills, "skills: [] turns a node's library skills off");
} catch (e: any) { ok(false, "firstmate library suite", e?.stack ?? String(e)); }

// ---------- import from a skills home with a temp HOME ----------
{ const home = checkedTempDir("crew-skill-library-home-"); const dir = join(home, ".claude", "skills", "my-notes"); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), "---\nname: my-notes\ndescription: The captain's own note rules\n---\n\nNOTES BODY\n");
  const S = new Skills(checkedTempDir("crew-skill-library-homedata-"), flows);
  const listed = S.homes(home).find((x) => x.id === "claude");
  ok(listed?.exists && listed.skills.some((s) => s.dir === "my-notes" && s.description === "The captain's own note rules"), "the ~/.claude/skills home lists the fake skill", JSON.stringify(listed));
  const r = S.importHome("claude", "my-notes", "captain", home);
  ok(r.created && r.version.sourceKind === "home" && r.version.source === "~/.claude/skills/my-notes" && S.library().some((s) => s.id === "my-notes") && S.library().length >= 11, "importing from ~/.claude/skills adds it beside the built-in library", JSON.stringify(r.version));
  // it follows its folder (src/skills.ts followLocal): read again, a changed folder is the next version under the same id and
  // source (even with another name in its frontmatter); the same folder adds nothing; a folder that is gone keeps the newest
  (S as any).localHome = home;
  const lib0 = () => S.library().find((s) => s.id === "my-notes") as any;
  ok(lib0()?.local?.folder === "~/.claude/skills/my-notes", "a skills-home import follows its folder", JSON.stringify(lib0()?.local));
  writeFileSync(join(dir, "SKILL.md"), "---\nname: renamed-notes\ndescription: The captain's own note rules, changed\n---\n\nNOTES BODY CHANGED\n");
  const f1 = (S as any).followLocal?.("my-notes"), f2 = (S as any).followLocal?.("my-notes");
  ok(f1?.state === "updated" && f1.v === 2 && f1.from === 1 && f2?.state === "same" && f2.v === 2 && lib0()?.current === 2 && lib0()?.source === "~/.claude/skills/my-notes" && !S.library().some((s) => s.id === "renamed-notes")
    && S.body("my-notes", 2, lib0().sha256).includes("NOTES BODY CHANGED"), "a changed folder is the next version (same id and source); read again unchanged, nothing new", JSON.stringify({ f1, f2 }));
  rmSync(dir, { recursive: true, force: true });
  const f3 = (S as any).followLocal?.("my-notes");
  ok(f3?.state === "unavailable" && f3.v === 2 && /no folder at ~\/\.claude\/skills\/my-notes/.test(f3.reason) && lib0()?.current === 2, "a folder that is gone keeps the newest recorded version, with the reason", JSON.stringify(f3));
  // a folder import of a folder directly in a skills home follows it too; a folder elsewhere, or nested deeper, is a snapshot
  const direct = join(home, ".codex", "skills", "codex-notes"), deeper = join(home, ".codex", "skills", "group", "deep-notes"), other = join(checkedTempDir("crew-skill-library-other-"), "other-notes");
  for (const [d, n] of [[direct, "codex-notes"], [deeper, "deep-notes"], [other, "other-notes"]]) { mkdirSync(d, { recursive: true }); writeFileSync(join(d, "SKILL.md"), `---\nname: ${n}\ndescription: notes\n---\n\n${n}\n`); S.importFolder(d, "captain"); }
  const loc = (id: string) => (S.library().find((s) => s.id === id) as any)?.local ?? null;
  ok(loc("codex-notes")?.folder === "~/.codex/skills/codex-notes" && loc("deep-notes") === null && loc("other-notes") === null && (S as any).followLocal?.("other-notes") === null,
    "a folder directly in ~/.codex/skills follows it; a nested folder or one elsewhere is a snapshot", JSON.stringify([loc("codex-notes"), loc("deep-notes"), loc("other-notes")]));
  // a folder given with a trailing slash is the same folder
  const slash = join(home, ".claude", "skills", "slash-notes"); mkdirSync(slash, { recursive: true }); writeFileSync(join(slash, "SKILL.md"), "---\nname: slash-notes\ndescription: notes\n---\n\nslash\n");
  S.importFolder(`${slash}/`, "captain");
  ok(loc("slash-notes")?.folder === "~/.claude/skills/slash-notes", "a folder import given as ~/.claude/skills/<name>/ (a trailing slash) follows it", JSON.stringify(loc("slash-notes")));
  // a folder written while Studio reads it: the copy is checked against the folder after it and read once more, so a version
  // is never part old, part new; written on every read, nothing is recorded and the reason says so
  const race = join(home, ".claude", "skills", "race-notes"); mkdirSync(join(race, "refs"), { recursive: true });
  writeFileSync(join(race, "SKILL.md"), "---\nname: race-notes\ndescription: notes\n---\n\nrace one\n"); writeFileSync(join(race, "refs", "a.md"), "A ONE\n");
  S.importHome("claude", "race-notes", "captain", home);
  writeFileSync(join(race, "SKILL.md"), "---\nname: race-notes\ndescription: notes\n---\n\nrace two\n");
  let hits = 0; (S as any).onStaged = () => { if (++hits === 1) writeFileSync(join(race, "refs", "a.md"), "A TWO\n"); };
  const fr = (S as any).followLocal?.("race-notes"), rv = S.library().find((s) => s.id === "race-notes") as any;
  const got = rv ? readFileSync(join(S.libVersion("race-notes", rv.current)!.dir, "files", "refs", "a.md"), "utf8") : "";
  ok(fr?.state === "updated" && hits === 2 && rv.current === 2 && got === "A TWO\n" && S.body("race-notes", 2, rv.sha256).includes("race two"), "a file written mid-read: read once more, the version is the folder as it then is (never half old)", JSON.stringify({ fr, hits, got }));
  (S as any).onStaged = () => writeFileSync(join(race, "refs", "a.md"), `A ${Math.random()}\n`);
  writeFileSync(join(race, "SKILL.md"), "---\nname: race-notes\ndescription: notes\n---\n\nrace three\n");
  const fr2 = (S as any).followLocal?.("race-notes");
  ok(fr2?.state === "unavailable" && fr2.v === 2 && /changed while Studio read it/.test(fr2.reason ?? "") && (S.library().find((s) => s.id === "race-notes") as any).current === 2, "written on every read: nothing recorded, the newest version kept, and why", JSON.stringify(fr2));
  (S as any).onStaged = null;
  // a confirmation's look (peekLocal) reads the folder by the import's rules, so same / changed / unavailable is what the start
  // will do: a link inside the folder is left out as the copy leaves it; a native binary is refused as the import refuses it
  const peekN = join(home, ".claude", "skills", "peek-notes"); mkdirSync(join(peekN, "refs"), { recursive: true });
  writeFileSync(join(peekN, "SKILL.md"), "---\nname: peek-notes\ndescription: notes\n---\n\npeek one\n"); writeFileSync(join(peekN, "refs", "a.md"), "AAAA\n");
  S.importHome("claude", "peek-notes", "captain", home);
  const peek = () => (S as any).peekLocal?.("peek-notes");
  ok(peek()?.state === "same", "fixture: the folder is the newest version", JSON.stringify(peek()));
  symlinkSync("refs/a.md", join(peekN, "inside-link.md"));
  ok(peek()?.state === "same", "a link inside the folder is left out of the comparison, as the import's copy leaves it out", JSON.stringify(peek()));
  rmSync(join(peekN, "inside-link.md"));
  writeFileSync(join(peekN, "tool.bin"), Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0, 0, 0, 0]));
  const nat = peek();
  ok(nat?.state === "unavailable" && /tool\.bin is a native binary/.test(nat.reason ?? ""), "a native binary makes the folder unavailable, as the import refuses it", JSON.stringify(nat));
  rmSync(join(peekN, "tool.bin"));
  // the comparison is redone when a file changes in place, even with its size and time put back (its change time moves)
  ok(peek()?.state === "same", "fixture: the folder is the newest version again");
  const fa = join(peekN, "refs", "a.md"), ref = join(checkedTempDir("crew-skill-library-ref-"), "times"); writeFileSync(ref, "");
  const touchR = (from: string, to: string) => execFileSync("/usr/bin/touch", ["-r", from, to]);
  touchR(fa, ref); const before = statSync(fa); writeFileSync(fa, "BBBB\n"); touchR(ref, fa); const after = statSync(fa);
  ok(after.mtimeMs === before.mtimeMs && after.size === before.size && after.ino === before.ino, "fixture: the rewritten file keeps its size, time and inode", JSON.stringify([before.mtimeMs, after.mtimeMs]));
  ok(peek()?.state === "changed", "a file rewritten in place with its size and time restored is seen as changed", JSON.stringify(peek()));
  // a skill folder that is a link to a folder elsewhere: a reason never shows that folder's real path either
  const away = join(checkedTempDir("crew-skill-library-away-"), "away-notes"); mkdirSync(away, { recursive: true });
  writeFileSync(join(away, "SKILL.md"), "---\nname: away-notes\ndescription: notes\n---\n\naway\n");
  symlinkSync(away, join(home, ".claude", "skills", "away-notes"));
  S.importHome("claude", "away-notes", "captain", home);
  writeFileSync(join(away, "SKILL.md"), "---\nname: away-notes\ndescription: notes\n---\n\naway two\n");
  (S as any).onStaged = (root: string) => { throw new Error(`could not read ${root}/SKILL.md`); };
  const fa2 = (S as any).followLocal?.("away-notes"); (S as any).onStaged = null;
  ok(fa2?.state === "unavailable" && fa2.reason === "could not read ~/.claude/skills/away-notes/SKILL.md" && !fa2.reason.includes(realpathSync(away)), "a reason names the folder by its skills-home name, never the real path it links to", JSON.stringify(fa2)); }

console.log(`\nskill-library: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
