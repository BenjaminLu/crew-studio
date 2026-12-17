import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// The edges of a Mission's lead coming back to its conversation (src/terminals.ts; docs/units/web-terminal.md "Coming back
// after Studio restarts"), on temporary data with a stand-in `claude` (a shell script: it records its arguments, and for a
// conversation given a mode it behaves as that case does; no model is called, and HOME is a temporary folder, so nothing
// reaches the real ~/.claude or ~/.codex). Studio stopping and starting is Terminals.shutdown, then a new Terminals on the
// same data and its resumeLeads (what src/server.ts calls once it listens).
//   only Claude Code's own "No conversation found with session ID: <the same id>" line in its first output drops the
//   conversation: a wrapper that exits 127, another error that mentions a session not found, the captain's Ctrl-C, and the
//   old conversation's text saying "No conversation found" later all keep it;
//   Claude Code's folder trust prompt is said on the view (resumeTrust), and answering it leaves the lead waiting for the go;
//   a folder the Mission no longer knows: the conversation resumes in the Mission's first folder; no folder at all drops it;
//   each lead terminal's interval is recorded on the Mission (alive), closed when it ends, with Studio, and after a SIGKILL
//   at the time its files were last written;
//   a lead record whose Mission still holds its conversation is never pruned;
//   a write to the Mission answers without the session id or folder; a lead from before session ids says conversation false;
//   resumeLeads racing a 開工 makes one live lead; CREW_TERMINAL_MAX holds a resume back and keeps its conversation for
//   開工; Restart of a running resumed lead resumes the same conversation.
//      bun tests/mission-lead-resume-edges.ts
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as TERMINALS from "../src/terminals";
import { Terminals, terminalRoutes, type TermView } from "../src/terminals";
// read through the module, so a build without them fails these checks one by one instead of failing to load
const noConversation = (raw: string, id: string): unknown => (TERMINALS as any).noConversation?.(raw, id);
const trustPrompt = (raw: string): unknown => (TERMINALS as any).trustPrompt?.(raw);
import { stripAnsi } from "../src/terminal-state";
import { missionPort } from "../src/terminal-missions";
import { MissionStore } from "../src/missions";
import { createMissionRoutes } from "../src/mission-routes";

let pass = 0, fail = 0;
const ok = (v: unknown, n: string, extra = "") => { if (v) { pass++; console.log("  ok    " + n); } else { fail++; console.log(("  FAIL  " + n + " " + extra).trimEnd()); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => any, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await sleep(50); } return null; };

const root = realpathSync(mkdtempSync(join(tmpdir(), "crew-lead-edges-"))), home = join(root, "home"), bin = join(root, "bin"), out = join(root, "out");
for (const d of [home, bin, out, join(home, ".claude"), join(home, ".codex")]) mkdirSync(d, { recursive: true });
const before = JSON.stringify(require("node:fs").readdirSync(join(home, ".claude")));
// what Claude Code 2.1.351 printed, recorded byte for byte in a PTY at 120x32 (tests/fixtures): its refusal of
// `--resume <an unknown id>` in a trusted folder (exit 1), and its trust prompt in an untrusted one (the folder's path
// replaced by a placeholder of the same length; the refusal's id is FIXED, swapped for the id resumed)
const FIXED = "11111111-2222-4333-8444-555555555555", REFUSED = join(import.meta.dir, "fixtures", "claude-2.1.351-resume-refused.bin"), TRUST = join(import.meta.dir, "fixtures", "claude-2.1.351-trust-prompt.bin");
// the stand-in: its arguments by Mission; for `--resume <id>` with a mode file mode-<id>, that case (gone and trust replay
// the recorded bytes)
writeFileSync(join(bin, "claude"), `#!/bin/sh
M="$CREW_STUDIO_MISSION"; : > "${out}/args-$M"
for a in "$@"; do printf '%s\\000' "$a" >> "${out}/args-$M"; done
sid=""; prev=""; for a in "$@"; do [ "$prev" = "--resume" ] && sid="$a"; prev="$a"; done
mode=""; [ -n "$sid" ] && [ -e "${out}/mode-$sid" ] && mode=$(cat "${out}/mode-$sid")
case "$mode" in
  gone) LC_ALL=C sed "s/${FIXED}/$sid/" "${REFUSED}"; exit 1;;
  wrapper) printf 'env: node: No such file or directory\\n'; exit 127;;
  other) printf 'Error: session %s not found in the cache, retrying is not possible\\n' "$sid"; exit 1;;
  late) printf 'Resumed. Earlier in this conversation:\\n> '; sleep 6; printf '\\nNo conversation found with session ID: %s\\n' "$sid"; exit 1;;
  ctrlc) trap 'exit 130' INT;;
  trust) cat "${TRUST}"; read ans;;
esac
printf 'Lead agent ready\\n> '
while read line; do printf 'You said: %s\\n> ' "$line"; done
`);
chmodSync(join(bin, "claude"), 0o755);
const argsOf = (m: string) => { try { const t = readFileSync(join(out, `args-${m}`), "utf8"); return t ? t.split("\0").slice(0, -1) : null; } catch { return null; } };
const clearArgs = (m: string) => rmSync(join(out, `args-${m}`), { force: true });
const mode = (sid: string, m: string | null) => { const f = join(out, `mode-${sid}`); if (m) writeFileSync(f, m); else rmSync(f, { force: true }); };

/** a Studio on its own data: Missions, routes, terminals; `max` is CREW_TERMINAL_MAX */
function studioOn(data: string) {
  const st: any = { store: new MissionStore(data), logs: [] as string[] };
  st.routes = createMissionRoutes({ dataDir: data, session: "s", runs: () => [], openCards: () => [], prRows: () => [], rooms: () => null, skills: () => [], artifactDoc: () => null } as any);
  st.start = (max = 20) => {
    process.env.CREW_TERMINAL_MAX = String(max);
    st.store = new MissionStore(data);
    st.svc = new Terminals({ dataDir: data, projects: () => [], transcripts: true, shell: "/bin/sh", log: (_t: string, summary: string) => st.logs.push(summary),
      missions: missionPort({ store: st.store, projects: () => [], home, page: (id) => st.routes.read(id) }),
      env: { PATH: `${bin}:/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin`, HOME: home, SHELL: "/bin/sh" } });
    return st.svc as Terminals;
  };
  st.lead = async (mission: string, extra: Record<string, unknown> = {}) => {
    const base = "http://127.0.0.1:4317", r = new Request(base + "/api/terminals/lead", { method: "POST", headers: { "content-type": "application/json", origin: base, "sec-fetch-site": "same-origin" }, body: JSON.stringify({ mission, cols: 90, rows: 24, ...extra }) });
    const res = (await terminalRoutes(st.svc, r, new URL(r.url), { kind: "desktop" }, true, true))!; return { status: res.status, j: await res.json() as any };
  };
  st.leadOf = (m: string): TermView | null => (st.svc as Terminals).list().filter((t) => t.role === "lead" && t.mission === m).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null;
  st.live = (m: string) => (st.svc as Terminals).list().filter((t) => t.role === "lead" && t.mission === m && t.running);
  return st;
}
const folder = (n: string) => { const d = join(root, "f", n); mkdirSync(d, { recursive: true }); return d; };
let all: any[] = [];
const sessionOf = async (m: string) => (await until(() => { const a = argsOf(m); const i = a?.indexOf("--session-id") ?? -1; return i >= 0 ? a![i + 1] : null; }))!;

try {
  // ======== one Studio, many Missions ========
  const S = studioOn(join(root, "data")); all.push(S); S.start();
  const mk = (title: string, dir: string | null) => S.store.create({ title, materials: dir ? [{ kind: "folder", ref: dir, title }] as any : [] });
  const fMoveOld = folder("move-old"), fMoveNew = folder("move-new");
  const M = { wrapper: mk("Wrapper exits 127", folder("w")), other: mk("Another error", folder("o")), late: mk("Old text later", folder("l")), ctrlc: mk("Ctrl-C", folder("c")),
    trust: mk("Trust prompt", folder("t")), move: mk("Folder moved", fMoveOld), none: mk("No folder left", folder("n")), race: mk("Race", folder("r")), kill: mk("SIGKILL", folder("k")), gone: mk("Gone", folder("g")) };
  const sid: Record<string, string> = {}, first: Record<string, TermView> = {};
  for (const [k, m] of Object.entries(M)) { first[k] = (await S.lead(m.id)).j.terminal; sid[k] = await sessionOf(m.id); }
  const alive0 = S.store.get(M.wrapper.id)!.lead?.alive;
  ok(Array.isArray(alive0) && alive0.length === 1 && alive0[0].terminal === first.wrapper.id && alive0[0].from === first.wrapper.startedAt && alive0[0].to === null, "a lead's start opens an interval on the Mission (alive)", JSON.stringify(alive0));
  ok(first.wrapper.conversation === true && first.wrapper.resumeTrust === false, "the view says the lead carries a conversation (conversation: true)", JSON.stringify(first.wrapper).slice(0, 120));
  // a write to the Mission answers without the session id or folder
  { const r = new Request(`http://x/api/missions/${M.wrapper.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Wrapper exits 127!" }) });
    const body = await (await S.routes.handle(r, new URL(r.url), { kind: "desktop" }, true))!.text();
    const lead = JSON.parse(body).lead;
    ok(body.includes("Wrapper exits 127!") && !body.includes(sid.wrapper) && lead?.resumable === true && !("cwd" in lead) && !("session" in lead) && !("alive" in lead), "a write to the Mission answers its lead as resumable, without the session id, folder or intervals", JSON.stringify(lead)); }

  // the SIGKILL case: its record and its interval are left open, its files last written at a known time
  const kId = first.kill.id, kRecFile = join(S.svc.dir, `${kId}.json`), kRec = readFileSync(kRecFile, "utf8");
  try { process.kill(-S.svc.get(kId)!.proc.pid, "SIGKILL"); } catch {}
  await until(() => !S.svc.get(kId)?.running, 6000);
  writeFileSync(kRecFile, kRec, { mode: 0o600 });
  S.store.update(M.kill.id, (x: any) => { x.lead.alive = (x.lead.alive ?? []).map((a: any) => ({ ...a, to: null })); });
  const seen = new Date(Date.parse(first.kill.startedAt) + 1000); for (const f of [kRecFile, join(S.svc.dir, `${kId}.log`)]) { try { utimesSync(f, seen, seen); } catch {} }

  S.svc.shutdown(); await sleep(400);
  const aliveW = S.store.get(M.wrapper.id)!.lead!.alive ?? [];
  ok(aliveW.length === 1 && typeof aliveW[0].to === "string" && aliveW[0].to >= aliveW[0].from, "Studio's stop closes the interval", JSON.stringify(aliveW));
  // what each case does on the next start
  mode(sid.wrapper, "wrapper"); mode(sid.other, "other"); mode(sid.late, "late"); mode(sid.ctrlc, "ctrlc"); mode(sid.trust, "trust"); mode(sid.gone, "gone");
  S.store.update(M.move.id, (x: any) => { x.materials = [{ id: "m9", kind: "folder", title: "move-new", ref: fMoveNew, source: "manual", addedAt: new Date().toISOString() }]; });
  S.store.update(M.none.id, (x: any) => { x.materials = []; });
  for (const k of Object.keys(M)) clearArgs((M as any)[k].id);

  // ======== Studio starts again; a 開工 races the resume ========
  S.start();
  const [ids, raced] = await Promise.all([S.svc.resumeLeads(), S.lead(M.race.id)]);
  await sleep(800);
  ok(S.live(M.race.id).length === 1 && (raced.j.existing === true || raced.j.resumed === true || raced.j.code === "starting"), "resumeLeads racing a 開工: one live lead", JSON.stringify({ live: S.live(M.race.id).map((t: TermView) => t.id), raced: raced.j.code ?? raced.j.existing }));
  // the SIGKILL interval closes when its files were last written
  const aliveK = S.store.get(M.kill.id)!.lead!.alive ?? [];
  ok(aliveK[0]?.to === seen.toISOString(), "an interval a SIGKILL left open closes when its files were last written", JSON.stringify({ alive: aliveK, seen: seen.toISOString() }));
  ok(aliveK.length === 2 && aliveK[1].to === null && S.live(M.kill.id).length === 1, "and the lead resumed after it opens a new one");

  // ---- only Claude Code's own line drops the conversation ----
  const ended = async (k: string, ms = 8000) => until(() => { const t = S.leadOf((M as any)[k].id); return t && t.id !== first[k].id && !t.running && t; }, ms);
  const g = await ended("gone");
  ok(g?.exitCode === 1 && /could not resume/.test(g.resumeError ?? "") && S.store.get(M.gone.id)!.lead!.session === null, "Claude Code's own line `No conversation found with session ID: <id>` drops the conversation", JSON.stringify({ e: g?.resumeError }));
  for (const [k, why, code] of [["wrapper", "a wrapper that exits 127 (claude never started)", 127], ["other", "another error that mentions a session not found", 1]] as const) {
    const t = await ended(k);
    ok(t?.exitCode === code && t.resumeError === null && S.store.get((M as any)[k].id)!.lead!.session === sid[k] && /env: node|retrying is not possible/.test((S.svc.get(t.id) as any)?.tail ?? ""), `${why}: it shows its error and keeps the conversation`, JSON.stringify({ x: t?.exitCode, e: t?.resumeError, s: S.store.get((M as any)[k].id)!.lead!.session }));
  }
  const c = await until(() => S.live(M.ctrlc.id)[0]);
  await until(() => /Lead agent ready/.test((S.svc.get(c?.id) as any)?.tail ?? ""));
  S.svc.input(c.id, "\x03");
  const cEnd = await ended("ctrlc");
  ok(cEnd?.exitCode === 130 && cEnd.resumeError === null && S.store.get(M.ctrlc.id)!.lead!.session === sid.ctrlc, "the captain's Ctrl-C (no Enter) right after the resume keeps the conversation", JSON.stringify({ x: cEnd?.exitCode, e: cEnd?.resumeError }));
  const l = await ended("late", 12000);
  ok(l?.exitCode === 1 && l.resumeError === null && S.store.get(M.late.id)!.lead!.session === sid.late, "the old conversation's text saying `No conversation found …` after the first seconds keeps it", JSON.stringify({ x: l?.exitCode, e: l?.resumeError }));
  mode(sid.wrapper, null); clearArgs(M.wrapper.id);
  const again = await S.lead(M.wrapper.id);
  ok(again.j.resumed === true && (await until(() => argsOf(M.wrapper.id)?.slice(-2).join(" ") === `--resume ${sid.wrapper}`)), "and the next 開工 resumes the same conversation", JSON.stringify(argsOf(M.wrapper.id)));

  // ---- the trust prompt ----
  const tr = await until(() => { const t = S.live(M.trust.id)[0]; return t?.resumeTrust && t; });
  ok(tr?.resumed === true && tr.resumeTrust === true, "a resume that stops at Claude Code's trust prompt says so on the view (resumeTrust)", JSON.stringify(tr && { r: tr.resumed, t: tr.resumeTrust }));
  try { S.svc.input((tr ?? S.live(M.trust.id)[0])!.id, "\r"); } catch {}
  const tr2 = await until(() => { const t = S.live(M.trust.id)[0]; return t && !t.resumeTrust && /Lead agent ready/.test((S.svc.get(t.id) as any)?.tail ?? "") && t; });
  ok(tr2?.resumed === true && tr2.resumeTrust === false, "answering it leaves the lead back on its conversation, waiting for the go", JSON.stringify(tr2 && { r: tr2.resumed, t: tr2.resumeTrust }));

  // ---- folders ----
  const mv = S.live(M.move.id)[0];
  ok(mv?.cwd === fMoveNew && argsOf(M.move.id)?.slice(-2).join(" ") === `--resume ${sid.move}` && S.store.get(M.move.id)!.lead!.cwd === fMoveNew, "a folder the Mission no longer knows: the conversation resumes in the Mission's first folder", JSON.stringify({ cwd: mv?.cwd, args: argsOf(M.move.id) }));
  ok(!S.live(M.none.id).length && argsOf(M.none.id) === null && S.store.get(M.none.id)!.lead!.session === null && S.logs.some((x: string) => x.includes(M.none.id) && /knows no folder/.test(x)), "a Mission with no folder at all: not resumed, its conversation dropped, the log says why");

  // ---- Restart of a running resumed lead ----
  clearArgs(M.move.id);
  let re: any = null; try { re = await S.svc.restart((mv ?? S.leadOf(M.move.id))!.id); } catch {}
  ok(re?.resumed === true && re.id !== mv?.id && (await until(() => argsOf(M.move.id)?.slice(-2).join(" ") === `--resume ${sid.move}`)) && S.live(M.move.id).length === 1 && !S.svc.get(mv?.id),
    "Restart of a running resumed lead resumes the same conversation: one live lead", JSON.stringify({ re: re?.id, live: S.live(M.move.id).map((t: TermView) => t.id) }));
  const aliveM = S.store.get(M.move.id)!.lead!.alive ?? [];
  ok(aliveM.length === 3 && aliveM.slice(0, 2).every((a) => typeof a.to === "string") && aliveM[2].to === null && aliveM[2].terminal === re?.id, "each incarnation has its interval; the ones that ended are closed", JSON.stringify(aliveM));
  for (const t of S.svc.list()) if (t.running) S.svc.kill(t.id);
  await until(() => S.svc.list().every((t: TermView) => !t.running), 6000); S.svc.shutdown();

  // ======== CREW_TERMINAL_MAX holds a resume back ========
  { const C = studioOn(join(root, "data-max")); all.push(C); C.start();
    const ms = [1, 2, 3].map((i) => C.store.create({ title: `Capped ${i}`, materials: [{ kind: "folder", ref: folder(`cap${i}`), title: `c${i}` }] as any }));
    const sids: string[] = [];
    for (const m of ms) { await C.lead(m.id); sids.push(await sessionOf(m.id)); await sleep(20); }
    C.svc.shutdown(); await sleep(300);
    C.start(2);
    const got = await C.svc.resumeLeads(); await sleep(300);
    const held = ms.find((m) => !C.live(m.id).length)!;
    ok(got.length === 2 && !!held && C.store.get(held.id)!.lead!.session === sids[ms.indexOf(held)] && C.logs.some((x: string) => x.includes(held.id) && /not resumed: at most 2 terminals/.test(x)),
      "with CREW_TERMINAL_MAX at 2, two leads resume; the third is logged and keeps its conversation", JSON.stringify({ got, logs: C.logs.filter((x: string) => /not resumed/.test(x)) }));
    const runningOne = C.svc.list().find((t: TermView) => t.running)!; C.svc.kill(runningOne.id); await until(() => !C.svc.get(runningOne.id)?.running, 6000);
    clearArgs(held.id);
    const r = await C.lead(held.id);
    ok(r.j.resumed === true && (await until(() => argsOf(held.id)?.slice(-2).join(" ") === `--resume ${sids[ms.indexOf(held)]}`)), "once a terminal is free, 開工 resumes it", JSON.stringify(r.j).slice(0, 160));
    for (const t of C.svc.list()) if (t.running) C.svc.kill(t.id);
    await until(() => C.svc.list().every((t: TermView) => !t.running), 6000); C.svc.shutdown(); }

  // ======== pruning keeps the lead record its Mission still holds; a lead from before session ids ========
  { const data = join(root, "data-prune"), P = studioOn(data); all.push(P); P.start();
    const m = P.store.create({ title: "Long lived", materials: [{ kind: "folder", ref: folder("long"), title: "long" }] as any });
    const pre = P.store.create({ title: "From before", materials: [{ kind: "folder", ref: folder("pre"), title: "pre" }] as any });
    const t0 = (await P.lead(m.id)).j.terminal; const s0 = await sessionOf(m.id);
    P.svc.kill(t0.id); await until(() => !P.svc.get(t0.id)?.running, 6000); P.svc.shutdown();
    // a lead record from before Studio gave session ids (an older build): ended, no session
    const old = { id: "T-0000old-aaaaaa", mission: pre.id, role: "lead", cwd: folder("pre"), project: { id: "", name: "pre", path: folder("pre") }, preset: "claude", kind: "claude", label: "Lead agent", command: "claude", by: "desktop",
      startedAt: new Date(Date.now() - 3600_000).toISOString(), endedAt: new Date(Date.now() - 3000_000).toISOString(), exitCode: 0, signal: null, cols: 80, rows: 24, git: { start: null, end: null }, review: null, transcript: null };
    writeFileSync(join(data, "terminals", `${old.id}.json`), JSON.stringify(old), { mode: 0o600 });
    // more than a hundred terminals opened since (their records only, newer by name)
    for (let i = 0; i < 105; i++) writeFileSync(join(data, "terminals", `T-zzzz${String(i).padStart(3, "0")}-abcdef.json`), JSON.stringify({ id: `T-zzzz${String(i).padStart(3, "0")}-abcdef`, endedAt: new Date().toISOString(), dismissed: true }), { mode: 0o600 });
    P.start();
    ok(existsSync(join(data, "terminals", `${t0.id}.json`)) && P.store.get(m.id)!.lead!.session === s0, "a lead record whose Mission still holds its conversation is never pruned", t0.id);
    ok(!existsSync(join(data, "terminals", `${old.id}.json`)), "a lead record with no conversation is pruned as ever");
    writeFileSync(join(data, "terminals", `${old.id}.json`), JSON.stringify(old), { mode: 0o600 });
    for (let i = 0; i < 105; i++) rmSync(join(data, "terminals", `T-zzzz${String(i).padStart(3, "0")}-abcdef.json`), { force: true });
    P.start();
    const listedOld = P.svc.list().find((t: TermView) => t.id === old.id);
    ok(listedOld?.conversation === false && P.svc.list().find((t: TermView) => t.id === t0.id)?.conversation === true, "a lead from before session ids says conversation: false (no 開新對話 for it); one with a session says true", JSON.stringify({ old: listedOld?.conversation }));
    P.svc.shutdown(); }
  ok(JSON.stringify(require("node:fs").readdirSync(join(home, ".claude"))) === before, "nothing was written to the (temporary) ~/.claude");
} catch (e: any) { ok(false, "mission-lead-resume-edges threw", e?.stack ?? String(e)); }
// ======== the recorded bytes themselves ========
try {
  const refused = readFileSync(REFUSED, "utf8"), trust = readFileSync(TRUST, "utf8");
  ok(stripAnsi(refused).startsWith("No conversation found with session ID: "), "stripAnsi takes ESC 7, ESC 8 and ESC ( B whole: the refusal's text starts its row", JSON.stringify(stripAnsi(refused).slice(0, 60)));
  ok(noConversation(refused, FIXED) === true && noConversation(refused, "11111111-2222-4333-8444-555555555556") === false, "Claude Code 2.1.351's recorded refusal is read as one, for its own id only");
  ok(trustPrompt(trust) === true && trustPrompt(refused) === false && noConversation(trust, FIXED) === false, "its recorded trust prompt (spaces drawn as cursor moves) is read as one; neither is read as the other");
} catch (e: any) { ok(false, "the recorded bytes threw", e?.stack ?? String(e)); }
finally { for (const st of all) { try { for (const t of st.svc.list()) if (t.running) st.svc.kill(t.id); st.svc.shutdown(); } catch {} } try { rmSync(root, { recursive: true, force: true }); } catch {} }
console.log(`\nmission-lead-resume-edges: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
