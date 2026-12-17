import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// Mission-based terminals (src/terminal-missions.ts, src/terminals.ts; docs/units/web-terminal.md "Missions"), on
// temporary data with plain commands only:
//   the folders a Mission knows: its folder materials (~/ too), the checkout of each repository its PRs are in (a project's
//   GitHub grant, or its github.com origin), none for a done Mission, none that is not a folder;
//   a launch with {mission, cwd} runs there and carries its Mission, in the view and the record, and after a restart;
//   a cwd the Mission does not know is refused, a link to it too, and a link that leads to a known folder is that folder;
//   a done, missing or malformed Mission is refused; {from} opens where another terminal runs; the older {project} still
//   starts a terminal of no Mission (Unfiled);
//   PATCH /api/terminals/<id> {mission} files a terminal and takes it out again, desktop page only; a done or missing
//   Mission is refused;
//   GET /api/terminals lists the Missions (the folders only to the Mac); the launcher's Finder pick adds the folder to the
//   Mission's materials (files are left out, Cancel changes nothing, no Finder off macOS).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Terminals, terminalRoutes } from "../src/terminals";
import { missionPort, githubRepoOf, expandPath } from "../src/terminal-missions";
import { MissionStore } from "../src/missions";
import { checkedTempDir } from "./lib/git-hygiene.mjs";
process.env.CREW_TERMINAL_MAX = "30"; // several sleeping commands run at once below

let pass = 0, fail = 0;
const ok = (v: unknown, n: string, extra = "") => { if (v) { pass++; console.log("  ok    " + n); } else { fail++; console.log(("  FAIL  " + n + " " + extra).trimEnd()); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => any, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await sleep(50); } return null; };
const refused = async (f: () => unknown) => { try { await f(); return null; } catch (e: any) { return { status: e?.status, code: e?.code, msg: String(e?.message ?? e) }; } };

const root = realpathSync(mkdtempSync(join(tmpdir(), "crew-terminal-missions-"))), home = join(root, "home"), data = join(root, "data");
for (const d of [home, data]) mkdirSync(d, { recursive: true });
// repositories: ledger has a github.com origin, infra a GitHub grant's repository, notes is a plain folder under ~/
const ck = checkedTempDir("crew-terminal-missions-repos-"), G = ["-c", "user.name=T", "-c", "user.email=t@example.invalid"];
const repo = (name: string, remote?: string) => { const r = join(ck, name); mkdirSync(r, { recursive: true }); execFileSync("git", ["init", "-q", "-b", "main", r]); writeFileSync(join(r, "README.md"), `${name}\n`);
  execFileSync("git", [...G, "add", "README.md"], { cwd: r }); execFileSync("git", [...G, "commit", "-q", "-m", "init"], { cwd: r }); if (remote) execFileSync("git", ["remote", "add", "origin", remote], { cwd: r }); return r; };
const ledger = repo("ledger", "git@github.com:acme/ledger.git"), infra = repo("infra"), other = repo("other", "https://github.com/acme/other.git");
const notes = join(home, "notes"); mkdirSync(notes, { recursive: true });
const stranger = join(root, "stranger"); mkdirSync(stranger, { recursive: true });
const projects = () => [{ id: "ledger", name: "ledger", path: ledger, base: "main" }, { id: "infra", name: "infra", path: infra, base: "main", repo: "acme/infra" }, { id: "other", name: "other", path: other, base: "main" }];
const store = new MissionStore(data);
const m1 = store.create({ title: "Payments migration", prs: ["acme/ledger#212"], materials: [{ kind: "folder", ref: "~/notes", title: "notes" }, { kind: "pr", ref: "ACME/infra#77", title: "infra#77" }, { kind: "folder", ref: join(root, "gone"), title: "gone" }] });
const m2 = store.create({ title: "Search revamp" });
const m3 = store.create({ title: "Finished", materials: [{ kind: "folder", ref: notes, title: "notes" }] }); store.update(m3.id, (m) => { m.status = "done"; });
let picked: { paths: { path: string; folder: boolean }[] } | { cancelled: true } = { cancelled: true };
const picker = { supported: true, pickMany: async () => picked };
const port = missionPort({ store, projects, home, picker });

// ---------- the folders a Mission knows ----------
{
  ok(githubRepoOf("git@github.com:acme/ledger.git") === "acme/ledger" && githubRepoOf("https://github.com/acme/x") === "acme/x" && githubRepoOf("ssh://git@github.com/acme/y.git") === "acme/y" && githubRepoOf("https://example.com/acme/z.git") === null,
    "a github.com origin gives owner/repo (https, ssh, scp form); another host gives none");
  ok(expandPath("~/notes", home) === notes && expandPath("/a/b/", home) === "/a/b" && expandPath("notes", home) === null && expandPath("//x", home) === null, "a material's path: ~/ under the home folder, absolute as it is, anything else none");
  const list = port.list(), a = list.find((m) => m.id === m1.id)!, b = list.find((m) => m.id === m2.id)!, c = list.find((m) => m.id === m3.id)!;
  const paths = a.folders.map((f) => f.path);
  ok(paths.includes(notes) && a.folders.find((f) => f.path === notes)?.kind === "folder", "a folder material (~/notes) is a folder the Mission knows", JSON.stringify(a.folders));
  ok(a.folders.find((f) => f.path === ledger)?.label === "acme/ledger" && a.folders.find((f) => f.path === ledger)?.kind === "repo" && a.folders.find((f) => f.path === ledger)?.project === "ledger",
    "a linked PR's repository (acme/ledger#212) is its checkout: the project whose origin is github.com/acme/ledger", JSON.stringify(a.folders));
  ok(a.folders.some((f) => f.path === infra && f.repo === "acme/infra"), "a PR material's repository (ACME/infra#77, any case) is the project whose GitHub grant names it");
  ok(!paths.includes(other) && !paths.includes(join(root, "gone")) && a.folders.length === 3, "a project no PR of the Mission is in, and a folder that is gone, are not among its folders", JSON.stringify(paths));
  ok(b.folders.length === 0 && c.folders.length === 0 && c.status === "done", "a Mission with no folders lists none; a done Mission lists none");
}
// a folder material that is a git checkout with a GitHub origin names its repository; a plain folder does not (the Mission
// page counts the first as a repo: docs/units/missions.md "UI")
{
  const lab = repo("lab", "https://github.com/acme/lab.git"), local = repo("local"), store2 = new MissionStore(join(root, "data2"));
  const sub = join(lab, "docs"); mkdirSync(sub, { recursive: true });
  const mf = store2.create({ title: "Folders", materials: [{ kind: "folder", ref: lab, title: "lab" }, { kind: "folder", ref: local, title: "local" }, { kind: "folder", ref: notes, title: "notes" }, { kind: "folder", ref: sub, title: "docs" }] });
  const fs = missionPort({ store: store2, projects: () => [], home, picker }).list().find((m) => m.id === mf.id)!.folders;
  ok(fs.find((f) => f.path === lab)?.repo === "acme/lab" && fs.find((f) => f.path === lab)?.kind === "folder", "a folder material that is a checkout of github.com/acme/lab names acme/lab", JSON.stringify(fs));
  ok(fs.find((f) => f.path === local)?.repo === null && fs.find((f) => f.path === notes)?.repo === null, "a git folder with no GitHub origin, and a plain folder, name none", JSON.stringify(fs));
  ok(fs.find((f) => f.path === sub)?.repo === null, "a folder inside a checkout (lab/docs) is no repository: only a checkout's own top folder is", JSON.stringify(fs));
}

const mk = () => new Terminals({ dataDir: data, projects, missions: port, transcripts: false, shell: "/bin/sh", env: { PATH: "/usr/bin:/bin", HOME: home } });
let svc = mk();
const ended = (id: string) => until(() => svc.get(id)?.running === false, 6000);
try {
  // ---------- launching on a Mission ----------
  const t1 = await svc.create({ mission: m1.id, cwd: notes, command: "pwd; sleep 30" });
  ok(t1.mission === m1.id && t1.cwd === notes && t1.project.id === "" && t1.project.name === "notes", "a launch with {mission, cwd} carries its Mission and runs in that folder (no project there: a stand-in named after it)", JSON.stringify({ m: t1.mission, cwd: t1.cwd, p: t1.project }));
  ok(await until(() => (svc.get(t1.id) as any)?.tail?.includes(notes)), "the process runs in the folder");
  const rec = JSON.parse(readFileSync(join(data, "terminals", `${t1.id}.json`), "utf8"));
  ok(rec.mission === m1.id && rec.cwd === notes, "its record keeps the Mission and the folder", JSON.stringify({ m: rec.mission, cwd: rec.cwd }));
  const t2 = await svc.create({ mission: m1.id, cwd: ledger + "/", command: "exit 0" });
  ok(t2.mission === m1.id && t2.cwd === ledger && t2.project.id === "ledger" && t2.git.start?.branch === "main", "a repository checkout of the Mission: its project (Send for review needs one) and its branch", JSON.stringify({ cwd: t2.cwd, p: t2.project.id, git: t2.git.start }));
  // a link (inside a known folder) that leads elsewhere is where it leads; one that leads to a known folder is that folder
  const out = join(notes, "escape"); symlinkSync(stranger, out); const into = join(root, "to-ledger"); symlinkSync(ledger, into);
  const r1 = await refused(() => svc.create({ mission: m1.id, cwd: stranger, command: "true" }));
  ok(r1?.status === 403 && r1.code === "folderNotInMission", "a folder the Mission does not know is refused (403 folderNotInMission)", JSON.stringify(r1));
  ok((await refused(() => svc.create({ mission: m1.id, cwd: out, command: "true" })))?.code === "folderNotInMission", "a link inside a known folder that leads to another folder is refused");
  ok((await refused(() => svc.create({ mission: m1.id, cwd: join(notes, "sub"), command: "true" })))?.code === "folderNotInMission", "a folder inside a known one is not the known one: refused");
  const viaLink = await svc.create({ mission: m1.id, cwd: into, command: "exit 0" });
  ok(viaLink.cwd === ledger, "a link to a known folder runs in that folder, as the Mission lists it");
  ok((await refused(() => svc.create({ mission: m2.id, cwd: notes, command: "true" })))?.code === "folderNotInMission", "another Mission's folder is not this Mission's: refused");
  ok((await refused(() => svc.create({ mission: m3.id, cwd: notes, command: "true" })))?.code === "missionDone", "a done Mission takes no terminal (409 missionDone)");
  ok((await refused(() => svc.create({ mission: "M-99", cwd: notes, command: "true" })))?.status === 404, "a missing Mission is refused (404)");
  ok((await refused(() => svc.create({ mission: "../M-01", cwd: notes, command: "true" } as any)))?.status === 400 && (await refused(() => svc.create({ mission: m1.id, command: "true" } as any)))?.code === "cwd", "a malformed Mission id, or no cwd, is refused (400)");
  ok((await refused(() => svc.create({ cwd: notes, command: "true" } as any)))?.code === "mission", "a cwd without a Mission is refused: a folder alone says nothing about which Mission");
  // a new tab or a split: where another terminal runs, its Mission too
  const t3 = await svc.create({ from: t1.id, command: "exit 0" });
  ok(t3.mission === m1.id && t3.cwd === notes, "{from} opens in another terminal's folder, under its Mission");
  ok((await refused(() => svc.create({ from: "T-nope", command: "true" })))?.code === "from", "{from} a terminal that is not there is refused");
  // the older launch: a project's folder, no Mission (the page no longer sends it; a script or an older page may)
  const old = await svc.create({ project: "other", command: "exit 0" });
  ok(old.mission === null && old.cwd === other && old.project.id === "other", "the older {project} still starts a terminal: no Mission (Unfiled), in the project's folder");

  // ---------- filing a terminal under a Mission ----------
  // only a Mission that knows the terminal's folder takes it: Restart starts it again under that Mission, in that folder
  const nf = await refused(() => svc.setMission(old.id, m2.id));
  ok(nf?.status === 403 && nf.code === "folderNotInMission" && /Search revamp/.test(nf.msg) && svc.get(old.id)?.mission === null, "filing under a Mission that does not know the terminal's folder is refused (403), saying so; nothing changes", JSON.stringify(nf));
  port.addFolders(m2.id, [other]);
  const f1 = svc.setMission(old.id, m2.id);
  ok(f1.mission === m2.id && JSON.parse(readFileSync(join(data, "terminals", `${old.id}.json`), "utf8")).mission === m2.id, "a terminal is filed under a Mission, in its record too");
  ok(svc.setMission(old.id, null).mission === null, "and taken out again (null): Unfiled");
  ok((await refused(() => svc.setMission(old.id, m3.id)))?.code === "missionDone" && (await refused(() => svc.setMission(old.id, "M-77")))?.status === 404 && (await refused(() => svc.setMission(old.id, 7)))?.status === 400,
    "filing under a done, missing or malformed Mission is refused");
  ok((await refused(() => svc.setMission("T-nope", m1.id)))?.status === 404, "filing a terminal that is not there: 404");

  // ---------- the routes: PATCH from the Mac's page only ----------
  const base = "http://127.0.0.1:4173", desk = { kind: "desktop" }, phone = { kind: "phone", device: { id: "ph1" } };
  const req = (method: string, path: string, body?: unknown, h: Record<string, string> = { origin: base, "sec-fetch-site": "same-origin" }) =>
    new Request(base + path, { method, headers: { "content-type": "application/json", ...h }, body: body === undefined ? undefined : JSON.stringify(body) });
  const call = async (r: Request, who: any = desk, cookie = true) => { const res = (await terminalRoutes(svc, r, new URL(r.url), who, r.method !== "GET", cookie))!; return { status: res.status, j: await res.json().catch(() => null) as any }; };
  const p1 = await call(req("PATCH", `/api/terminals/${old.id}`, { mission: m2.id }));
  ok(p1.status === 200 && p1.j.terminal.mission === m2.id && svc.get(old.id)?.mission === m2.id, "PATCH /api/terminals/<id> {mission} files it", JSON.stringify(p1));
  const p0 = await call(req("PATCH", `/api/terminals/${old.id}`, { mission: m1.id }));
  ok(p0.status === 403 && p0.j.code === "folderNotInMission" && svc.get(old.id)?.mission === m2.id, "PATCH to a Mission that does not know its folder: 403, and it stays where it was", JSON.stringify(p0));
  ok((await call(req("PATCH", `/api/terminals/${old.id}`, { mission: null }), phone)).status === 403 && svc.get(old.id)?.mission === m2.id, "a phone cannot file one (403)");
  ok((await call(req("PATCH", `/api/terminals/${old.id}`, { mission: null }), desk, false)).j?.code === "pageOnly" && svc.get(old.id)?.mission === m2.id, "a script without the page's cookie cannot either (pageOnly)");
  ok((await call(req("PATCH", `/api/terminals/${old.id}`, { mission: null }, { origin: "http://evil.example", "sec-fetch-site": "cross-site" }))).j?.code === "pageOnly", "nor another site");
  ok((await call(req("PATCH", `/api/terminals/${old.id}`, { project: "x" }))).status === 400 && (await call(req("PATCH", `/api/terminals/${old.id}`, { mission: "M-77" }))).status === 404, "a body without {mission}, or a missing Mission: refused");
  ok((await call(req("POST", `/api/terminals/${old.id}`, { mission: null }))).status === 405 && svc.get(old.id)?.mission === m2.id, "only PATCH files a terminal");
  const lr = await call(req("POST", "/api/terminals", { mission: m1.id, cwd: stranger, command: "true" }));
  ok(lr.status === 403 && lr.j.code === "folderNotInMission", "POST /api/terminals refuses a folder the Mission does not know", JSON.stringify(lr));
  const gl = await call(new Request(base + "/api/terminals"), desk), gp = await call(new Request(base + "/api/terminals"), phone);
  const lm = gl.j.missions.find((m: any) => m.id === m1.id);
  ok(lm?.title === "Payments migration" && lm.folders.length === 3 && gl.j.pathPicker === true, "GET /api/terminals lists the Missions with their folders, and that Finder can pick (the Mac)");
  ok(gp.j.missions.length === 3 && gp.j.missions.every((m: any) => !("folders" in m)) && !("pathPicker" in gp.j), "a phone gets the Missions' names only, no folders");

  // ---------- the launcher's Finder pick ----------
  const fresh = join(root, "fresh"), file = join(root, "a.txt"); mkdirSync(fresh, { recursive: true }); writeFileSync(file, "x");
  picked = { paths: [{ path: fresh, folder: true }, { path: file, folder: false }] };
  const pk = await call(req("POST", "/api/terminals/pick-folder", { mission: m2.id }));
  const after = store.get(m2.id)!;
  ok(pk.status === 200 && JSON.stringify(pk.j.folders) === JSON.stringify([fresh]) && after.materials.some((x) => x.kind === "folder" && x.ref === fresh) && !after.materials.some((x) => x.ref === file),
    "a folder picked in Finder joins the Mission's materials (a file picked with it does not)", JSON.stringify({ pk, mats: after.materials }));
  ok(pk.j.mission.folders.some((f: any) => f.path === fresh) && (await svc.create({ mission: m2.id, cwd: fresh, command: "exit 0" })).cwd === fresh, "it is one of the Mission's folders at once: a launch there goes");
  await call(req("POST", "/api/terminals/pick-folder", { mission: m2.id }));
  ok(store.get(m2.id)!.materials.filter((x) => x.ref === fresh).length === 1, "picking it again adds it once");
  picked = { cancelled: true }; const n0 = store.get(m2.id)!.materials.length;
  ok((await call(req("POST", "/api/terminals/pick-folder", { mission: m2.id }))).j.cancelled === true && store.get(m2.id)!.materials.length === n0, "Cancel changes nothing");
  picked = { paths: [{ path: file, folder: false }] };
  ok((await call(req("POST", "/api/terminals/pick-folder", { mission: m2.id }))).j.code === "notFolder", "only files picked: refused (a file is no place to run in)");
  ok((await call(req("POST", "/api/terminals/pick-folder", { mission: m3.id }))).j.code === "missionDone" && (await call(req("POST", "/api/terminals/pick-folder", { mission: m2.id }), phone)).status === 403, "a done Mission, or a phone: refused");
  picker.supported = false;
  ok((await call(req("POST", "/api/terminals/pick-folder", { mission: m2.id }))).j.code === "unsupported", "no Finder off macOS (501 unsupported)");

  // ---------- Restart never loses a terminal; {from} is checked as a launch is ----------
  const running = (id: string) => svc.get(id)?.running === true;
  const stays = async (id: string, what: string, code: string) => { const r = await refused(() => svc.restart(id)); ok(r?.code === code && running(id) && svc.list().some((x) => x.id === id), what, JSON.stringify({ r, running: running(id) })); };
  // an older terminal of no Mission: a Mission that does not know its folder cannot take it, and Restart still works
  const rl = (await svc.create({ project: "other", command: "sleep 30" })).id;
  ok((await refused(() => svc.setMission(rl, m1.id)))?.code === "folderNotInMission" && svc.get(rl)?.mission === null, "an older terminal cannot be filed under a Mission that does not know its folder");
  const rl2 = await svc.restart(rl).catch((e) => ({ error: String(e?.message ?? e) } as any));
  ok(rl2.running && rl2.cwd === other && rl2.mission === null && !svc.get(rl), "and Restart starts it again where it ran", JSON.stringify({ cwd: rl2.cwd, m: rl2.mission, e: rl2.error }));
  // a Mission terminal taken out of its Mission (PATCH null): Restart starts it again in its folder, Unfiled
  const rm = (await svc.create({ mission: m1.id, cwd: notes, command: "sleep 30" })).id;
  try { svc.setMission(rm, null); } catch {}
  const rm2 = await refused(async () => svc.restart(rm)) ?? null;
  const again1 = svc.list().find((x) => x.id !== rm && x.cwd === notes && x.mission === null && x.running);
  ok(!rm2 && again1 && !svc.get(rm), "a Mission terminal taken out of its Mission restarts in its folder, Unfiled (no project lookup)", JSON.stringify({ rm2, again1: again1?.id }));
  // its Mission done, or deleted: Restart is refused before anything stops; the terminal stays, still running
  const rd = (await svc.create({ mission: m2.id, cwd: other, command: "sleep 30" })).id;
  store.update(m2.id, (m) => { m.status = "done"; });
  await stays(rd, "its Mission done: Restart is refused (409) and the terminal stays, running", "missionDone");
  ok((await refused(() => svc.create({ from: rd, command: "true" })))?.code === "missionDone", "{from} a terminal whose Mission is done is refused (409)");
  store.update(m2.id, (m) => { m.status = "active"; });
  const m4 = store.create({ title: "Short-lived", materials: [{ kind: "folder", ref: stranger, title: "stranger" }] });
  const rx = (await svc.create({ mission: m4.id, cwd: stranger, command: "sleep 30" })).id;
  store.remove(m4.id);
  await stays(rx, "its Mission deleted: Restart is refused (404) and the terminal stays, running", "mission");
  ok((await refused(() => svc.create({ from: rx, command: "true" })))?.status === 404, "{from} a terminal whose Mission is gone is refused (404)");
  // its Mission no longer knows the folder (the material removed): Restart and {from} are refused, the terminal stays
  const m5 = store.create({ title: "Folder goes", materials: [{ kind: "folder", ref: stranger, title: "stranger" }] });
  const ry = (await svc.create({ mission: m5.id, cwd: stranger, command: "sleep 30" })).id;
  store.update(m5.id, (m) => { m.materials = []; });
  await stays(ry, "its Mission no longer knows the folder: Restart is refused (403) and the terminal stays, running", "folderNotInMission");
  ok((await refused(() => svc.create({ from: ry, command: "true" })))?.code === "folderNotInMission", "{from} a terminal whose folder its Mission no longer knows is refused (403)");
  // a page cannot send {cwd} alone (only Studio's own Restart starts a terminal of no Mission again where it ran)
  ok((await call(req("POST", "/api/terminals", { cwd: stranger, command: "true" }))).j.code === "mission", "POST {cwd} alone is refused: a folder alone names no Mission");

  // ---------- a phone sees a folder's name only ----------
  const ph = (await call(new Request(base + "/api/terminals"), phone)).j.terminals, dk = (await call(new Request(base + "/api/terminals"), desk)).j.terminals;
  ok(ph.length > 0 && ph.every((x: any) => /^~\/…\/[^/]+$/.test(x.cwd) && /^~\/…\/[^/]+$/.test(x.project.path) && !JSON.stringify(x).includes(root)), "a phone gets each folder as ~/…/<name>, never where it is on the Mac", JSON.stringify(ph.map((x: any) => [x.cwd, x.project.path])));
  ok(dk.some((x: any) => x.cwd === notes) && svc.list(false).every((x) => x.cwd.startsWith("~/…/")), "the Mac's page gets the full folder; the page's own stream (shared with phones) the name only");
  for (const x of svc.list()) if (x.running) svc.kill(x.id);

  // ---------- after a restart ----------
  svc.kill(t1.id); await ended(t1.id); await ended(t2.id);
  svc.shutdown(); svc = mk();
  const back = svc.get(t1.id), back2 = svc.get(t2.id);
  ok(back?.mission === m1.id && back.cwd === notes && back.restored && back2?.mission === m1.id && back2.cwd === ledger, "after a restart a terminal is listed with its Mission and folder", JSON.stringify({ m: back?.mission, cwd: back?.cwd }));
  // a record from before terminals had Missions: Unfiled, in its project's folder
  writeFileSync(join(data, "terminals", "T-older-0001.json"), JSON.stringify({ id: "T-older-0001", project: { id: "other", name: "other", path: other, base: "main" }, preset: null, kind: "custom", label: "older", command: "true", by: "desktop",
    startedAt: "2026-12-01T00:00:00.000Z", endedAt: "2026-12-01T00:01:00.000Z", exitCode: 0, signal: null, cols: 80, rows: 24, git: null, review: null }));
  svc.shutdown(); svc = mk();
  const older = svc.get("T-older-0001");
  ok(older?.mission === null && older.cwd === other, "a record from before Missions: no Mission (Unfiled), its project's folder", JSON.stringify({ m: older?.mission, cwd: older?.cwd }));
} finally { try { svc.shutdown(); } catch {} }

console.log(`terminal-missions: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
