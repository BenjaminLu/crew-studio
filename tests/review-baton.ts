import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// baton as the review room's built-in default skill (src/domain/review-baton.ts): Studio ships upstream baton byte for byte in
// packs/core/skills/studio-baton/, credited, with diagram-design's guidance beside it; the library seeds it as a built-in skill whose two
// hashes are exactly Studio's pin, each script and the OpenCC lockfile pinned by sha256; the adapter tells it to read the room's
// materials and never git, gh or a transcript.
//        bun tests/review-baton.ts
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkedTempDir } from "./lib/git-hygiene.mjs";
import { folderTools } from "../src/agent";
import { Skills } from "../src/skills";
import { withoutFontData } from "../src/domain/review-explain";
import { BATON_ADAPTER, BATON_PIN, batonUpstreamOf, isPinnedBaton } from "../src/domain/review-baton";

let pass = 0, fail = 0;
const ok = (v: any, name: string, detail = "") => { console.log(`${v ? "  ok   " : "  FAIL "} ${name}${v ? "" : " " + detail}`); v ? pass++ : fail++; };
const root = join(import.meta.dir, ".."), dir = join(root, "packs/core/skills/studio-baton");
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

const lib = new Skills(checkedTempDir("crew-baton-lib-"), { list: () => [], get: () => null, sourceSkill: () => null } as any);
const b = lib.library().find((s) => s.id === "studio-baton");
ok(b?.sourceKind === "builtin" && b.current === 1, "a new data folder gets baton as a built-in library skill of its own id (studio-baton), v1", JSON.stringify(b && { kind: b.sourceKind, v: b.current }));
ok(b?.sha256 === BATON_PIN.sha256 && b?.filesSha256 === BATON_PIN.filesSha256 && isPinnedBaton(b), "the seeded version is exactly Studio's pin (SKILL.md and every other file)",
  JSON.stringify({ sha256: b?.sha256, filesSha256: b?.filesSha256 }));
ok(!isPinnedBaton({ id: "studio-baton", sha256: BATON_PIN.sha256, filesSha256: "0".repeat(64) }) && !isPinnedBaton({ id: "baton", sha256: BATON_PIN.sha256, filesSha256: BATON_PIN.filesSha256 }) && !isPinnedBaton({ id: "other", sha256: BATON_PIN.sha256, filesSha256: BATON_PIN.filesSha256 }),
  "a changed file or another skill is not the pinned baton");
const pkg = lib.pkg("studio-baton", 1);
ok(!!pkg && pkg.scripts.length === 5 && pkg.scripts.every((s) => BATON_PIN.scripts[s.path] === s.sha256), "every script is pinned by its sha256", JSON.stringify(pkg?.scripts.map((s) => [s.path, s.sha256])));
ok(pkg?.python?.kind === "requirements" && pkg.python.files[0] === "requirements.txt" && sha(readFileSync(join(dir, "requirements.txt"))) === BATON_PIN.scripts["requirements.txt"],
  "the OpenCC lockfile is the package's Python lock and is pinned by sha256", JSON.stringify(pkg?.python));
{ const req = readFileSync(join(dir, "requirements.txt"), "utf8"), lines = req.split("\n").filter((l) => l.trim() && !l.startsWith("#")).join(" ");
  ok(/^opencc==\d+\.\d+\.\d+ /.test(lines) && (lines.match(/--hash=sha256:[a-f0-9]{64}/g) ?? []).length >= 10, "requirements.txt pins OpenCC to one version with a sha256 for every wheel", lines.slice(0, 120)); }
ok(!b?.files.some((f) => /__pycache__|\.pyc$|README\.md$|AGENTS\.md$/.test(f)) && b?.files.includes("templates/packet.html") && b?.files.includes("diagram-design/SKILL.md"),
  "the package: baton's skill files, its template and diagram-design's guidance; no cache and no contributor docs", JSON.stringify(b?.files));
ok(!!b?.fits?.roles?.includes("reviewer"), "baton says where it fits (a reviewer's or a tutor's seat)", JSON.stringify(b?.fits));

ok(["references/boundary-review.md", "references/components.md"].every((f) => b?.files.includes(f)), "baton v2's references (the boundary review, the components) are in the package", JSON.stringify(b?.files));

// credit and license
const notice = readFileSync(join(dir, "NOTICE.md"), "utf8"), third = readFileSync(join(root, "THIRD_PARTY_NOTICES.md"), "utf8");
ok(/MIT License/.test(notice) && notice.includes(BATON_PIN.upstream.commit) && /Cathryn Lavery/.test(notice) && existsSync(join(dir, "diagram-design/LICENSE")),
  "NOTICE.md credits baton (its commit, MIT) and diagram-design (its LICENSE beside it)");
ok(third.includes("packs/core/skills/studio-baton/") && third.includes(BATON_PIN.upstream.commit), "THIRD_PARTY_NOTICES.md names the vendored copy and its commit");

// the adapter
ok(/never run or imitate git or gh/.test(BATON_ADAPTER) && /mat_list, mat_read, mat_search/.test(BATON_ADAPTER) && /transcript/.test(BATON_ADAPTER) && /diagram-design\/SKILL\.md/.test(BATON_ADAPTER)
  && /explain_done \{entry: "index\.html"/.test(BATON_ADAPTER) && /no network/.test(BATON_ADAPTER),
  "the adapter: the room's materials, never git, gh or a transcript; diagram-design from the folder; nothing loaded from a URL; index.html as the entry");
ok(/scripts\/render\.py \["\.baton\/packet\.json", "-o", "index\.html"\]/.test(BATON_ADAPTER) && /scripts\/verify\.py/.test(BATON_ADAPTER) && /scripts\/snapshot\.py/.test(BATON_ADAPTER),
  "the adapter runs baton's own scripts (render, verify, snapshot) through skill_run");

ok(/checks\.md \(where baton says "gh pr checks"/.test(BATON_ADAPTER) && /You run no test here/.test(BATON_ADAPTER) && /code-only/.test(BATON_ADAPTER),
  "the adapter: review proof comes from the room's record (CI from checks.md), and no test run is claimed");
ok(/references\/boundary-review\.md/.test(BATON_ADAPTER) && /You never post\s+them/.test(BATON_ADAPTER) && /nothing in this run posts to GitHub/.test(BATON_ADAPTER),
  "the adapter: the boundary review's PR comments stay in the context; nothing is posted");
ok(/references\/components\.md/.test(BATON_ADAPTER) && /cannot fetch a library's source/.test(BATON_ADAPTER),
  "the adapter: the components reference, and a library fact the materials cannot show is unverified (no network)");

// a proof chip's state is upstream's own rule since ba68615 (verify.py fails a chip without one, the page draws "state not
// given"), so the adapter no longer repeats it
ok(!/proof chip/.test(BATON_ADAPTER) && /no default; a chip without one fails `verify\.py`/.test(readFileSync(join(dir, "SKILL.md"), "utf8")),
  "a proof chip's missing state is upstream baton's rule now, not the adapter's");
// each version names the built-in's upstream commit by its hashes, the shipped pins only
ok(batonUpstreamOf(BATON_PIN) === BATON_PIN.upstream.commit
  && batonUpstreamOf({ id: "studio-baton", sha256: "9eef584142c1dd243fe8b2395cf03482e7d3c5dcefd5d1b44bbb8e220fe828f1", filesSha256: "7688fcaa6672ed7d483f8b299dce2cebc7debfd5ccdef91bbf4ba179020d6ae9" }) === "c382464ab02a14ad3dda364143c74bff58ddbcfc"
  && batonUpstreamOf({ id: "studio-baton", sha256: "96d3ca8f0dc741e1fd308ed6d6d3496f8618aa8f9f12de03031ab7bf5b721cb4", filesSha256: "745774aad1f9aded7229689dc0d1c273659d4bbaf45d0e050d001d1ea9e9937b" }) === "e74aeed230ce8126b7b5be5c42d1dcb202d93a40"
  && batonUpstreamOf({ id: "studio-baton", sha256: "ee3a9f5221a1c77e10e2f8d3954d7ce558fc50ca3edd403e5a087d5ab2afce4a", filesSha256: "b9e6622e7a06ee1d9674f7d589c93f9e4d6054fec7bf43647df28e4e2c1ffe06" }) === "ba68615428b9c366eb5339778683e67b9b6c31c7"
  && batonUpstreamOf({ id: "studio-baton", sha256: "092c6eb38310ccf2384d9a84772daacd2bc95dbebd8dded215eb5e2bd1337dcb", filesSha256: "cfb08291b4fcba2feabd21d6a10d5496e1b2f87ecfc111ef08f1f849fa5d3d50" }) === "2d7f9b9c87f16a738008e7635f5d2f23a7546d3c"
  && batonUpstreamOf({ id: "studio-baton", sha256: BATON_PIN.sha256, filesSha256: "0".repeat(64) }) === null && batonUpstreamOf({ id: "baton", sha256: BATON_PIN.sha256, filesSha256: BATON_PIN.filesSha256 }) === null,
  "the upstream commit of a built-in version, by both hashes: the current pin, 2d7f9b9, ba68615, e74aeed and c382464; a changed file or another skill has none");

// 2d7f9b9: the failure-mode table under the boundary map (the runbook), one system map drawn everywhere, full-text search. The
// adapter says what upstream now requires and how the room does what upstream does with git; each rule it names is upstream's
// own (the vendored verify.py holds it), so none is idle. tests/review-baton-page-ui.mjs runs verify.py on a packet so shaped.
{ const vp = readFileSync(join(dir, "scripts/verify.py"), "utf8"), br = readFileSync(join(dir, "references/boundary-review.md"), "utf8"), sk = readFileSync(join(dir, "SKILL.md"), "utf8");
  ok(/the boundary map has no `failures`/.test(vp) && /register == "engineer"/.test(vp) && /`handled` needs `ref`/.test(vp) && /not pinned to a commit/.test(vp) && /def check_system_map/.test(vp),
    "upstream verify.py requires the failure modes on the engineer register, evidence for a handled row, commit-pinned GitHub links and one system map");
  ok(/git grep -n/.test(br) && /git cat-file -e/.test(br) && /`#q=<code>`/.test(sk),
    "upstream checks a row's ref with git grep and git cat-file, and its page has #q= deep links (the room has no git: the adapter says what stands in)"); }
ok(/failure-mode table/.test(BATON_ADAPTER) && /It is required: on the engineer register verify\.py fails a map that crosses a boundary\s+with no `failures`/.test(BATON_ADAPTER)
  && /`runbook` section, never a compare or a matrix/.test(BATON_ADAPTER) && /runbook, compare, matrix/.test(BATON_ADAPTER),
  "the adapter: the failure-mode table is required under the map; error codes go in a runbook section (listed among the components)");
ok(/Head commit pull-request\.md names, the full 40-hex sha/.test(BATON_ADAPTER) && /blob\/<sha>\/<path>#La-Lb/.test(BATON_ADAPTER) && /lines found in head\/<path>/.test(BATON_ADAPTER)
  && /in place of baton's git grep and git cat-file/.test(BATON_ADAPTER) && /never a URL you were given or guessed/.test(BATON_ADAPTER),
  "the adapter: a row's ref is a permalink at the room's head commit, its lines found in head/ (in place of git grep and git cat-file)");
ok(/The table stays exhaustive: a mode is listed even when its handling is not in the materials/.test(BATON_ADAPTER) && /Then it is never `handled`: no `ref`/.test(BATON_ADAPTER)
  && /among the open questions/.test(BATON_ADAPTER) && /`detect` names a signal the materials show/.test(BATON_ADAPTER) && /`"failures": \[\]` only when no mode applies/.test(BATON_ADAPTER),
  "the adapter: the table stays exhaustive (upstream's rule), but a mode whose handling is outside the materials is never handled and is an open question");
ok(/each with its source sentence \(`source`\) and no\s+`ref` \(there is no commit here\)/.test(BATON_ADAPTER) && /Set `planned` where the document itself says that part is still to be built/.test(BATON_ADAPTER),
  "the adapter: a document room's failure modes cite the document's sentence, no ref; planned only where the document says it is to be built");
ok(/one system map \(`systems`/.test(BATON_ADAPTER) && /says its `view` and `state`/.test(BATON_ADAPTER),
  "the adapter: one system map, and every figure with edges says its view and state");
// the old blanket rule is gone: upstream now asks for links (a row's evidence, spec.md's code links), all head-commit permalinks; nothing on the page may load from a URL
ok(!/No external URL anywhere on the page/.test(BATON_ADAPTER) && /Nothing on the page loads from a URL/.test(BATON_ADAPTER) && /a failure row's `ref` and\s+the code links references\/spec\.md asks for; never another URL/.test(BATON_ADAPTER)
  && /Code links — clickable/.test(readFileSync(join(dir, "references/spec.md"), "utf8")),
  "the adapter: nothing loads from a URL; links are head-commit permalinks (a row's ref, spec.md's code links), never another URL");
ok(/except a failure row's `action`: write its hans by hand/.test(BATON_ADAPTER) && /Write `hans` for `action` by hand/.test(readFileSync(join(dir, "references/boundary-review.md"), "utf8")),
  "the adapter: a failure row's action carries its own hans (upstream: OpenCC mistranslates on-call paging)");

// b85ec1f: figures drawn from data, the page cap, embedded fonts. The adapter says which figures need no SVG and what their
// evidence is here; the cap and the evidence rule are upstream's own (the vendored verify.py holds them).
{ const vp = readFileSync(join(dir, "scripts/verify.py"), "utf8"), co = readFileSync(join(dir, "references/components.md"), "utf8");
  ok(/def check_drawn/.test(vp) && /def check_page_size/.test(vp) && /Drawn from data/.test(co) && existsSync(join(dir, "examples/packet.json")),
    "upstream checks the drawn figures and the page size, and has the reference and the example the adapter names"); }
ok(/drawn from data/.test(BATON_ADAPTER) && /write no SVG/.test(BATON_ADAPTER) && /An edge's `evidence` names the file and lines/.test(BATON_ADAPTER) && /In a document room a step has no `ref`/.test(BATON_ADAPTER)
  && /When the code is not in the\s+materials, the step has no `ref`/.test(BATON_ADAPTER) && /A copy of baton without that section is older/.test(BATON_ADAPTER)
  && /architecture, sequence,\s+lifecycle, tables, chain/.test(BATON_ADAPTER),
  "the adapter: architecture, sequence, lifecycle and tables come from data, each step's evidence from the materials");
ok(/One page, one conclusion, one picture/.test(BATON_ADAPTER) && /never drop a failure mode, a finding or a proof to fit/.test(BATON_ADAPTER),
  "the adapter: a full page is split or folded behind a click, never cut");
ok(["templates/fonts/Geist-Variable.woff2", "templates/fonts/GeistMono-Variable.woff2", "templates/fonts/OFL.txt"].every((f) => b?.files.includes(f)) && /SIL Open Font License/.test(notice) && /SIL Open Font License/.test(third),
  "the page's fonts are in the package with their license, credited in NOTICE.md and THIRD_PARTY_NOTICES.md");

// the room's file tools read a page without its embedded font data, and refuse to write such a reading back over the font; the
// shared folder tools (a code worker's, a deliverable's) read a file exactly as it is
{ const d = checkedTempDir("baton-read-"), font = "A".repeat(90_000), page = join(d, "index.html"), src = `<style>@font-face{src:url(data:font/woff2;base64,${font})}</style>\n<p>words</p>`; writeFileSync(page, src);
  const shared = folderTools(d, () => {}, "out"), room = withoutFontData(shared), call = (ts: typeof room, n: string, a: any): any => ts.find((t) => t.name === n)!.run(a, undefined as any);
  const r = await call(room, "out_read", { path: "index.html" }), raw = await call(shared, "out_read", { path: "index.html" });
  ok(r.text.length < 400 && /90000 characters of font data left out/.test(r.text) && /<p>words<\/p>/.test(r.text) && raw.text.includes(font),
    "the room reads a page without its font data; the shared folder tools read it whole", String(r.text).slice(0, 200));
  const back = r.text.split("\n").map((l: string) => l.replace(/^\d+\t/, "")).join("\n");
  const w = await call(room, "out_write", { path: "index.html", content: back }), p = await call(room, "out_replace", { path: "index.html", old: "words", new: back }), kept = readFileSync(page, "utf8") === src;
  const fine = await call(room, "out_replace", { path: "index.html", old: "words", new: "text" });
  ok(/would destroy the font/.test(w.error ?? "") && /would destroy the font/.test(p.error ?? "") && kept && fine.ok === true && readFileSync(page, "utf8").includes(font),
    "writing such a reading back is refused and the file keeps its font; a plain edit still works", JSON.stringify({ w, p, kept, fine })); }

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
