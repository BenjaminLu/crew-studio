import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// A Mission's lead agent comes back to its Claude Code conversation after Studio stops and starts again, and the Mission's
// PR tracking carries on (src/terminals.ts, src/missions.ts MissionLead, src/mission-autolink.ts; docs/units/web-terminal.md
// "Coming back after Studio restarts", docs/units/missions.md "PRs Studio links by itself"), on temporary data with a
// stand-in `claude` (a shell script: it records its arguments and its CREW_STUDIO_MISSION, and for a conversation marked
// gone replays Claude Code 2.1.351's recorded refusal byte for byte, tests/fixtures; no model is called, and HOME is a temporary folder, so nothing
// reaches the real ~/.claude or ~/.codex). Studio stopping and starting is Terminals.shutdown, then a new Terminals on the
// same data and its resumeLeads (what src/server.ts calls once it listens); a SIGKILL is a record left open.
//   the first start passes a new --session-id and the brief, and records the conversation on the Mission and the terminal;
//   Studio's stop, then its start: the lead comes back with --resume <the same id>, no brief, a new hook token, its
//   CREW_STUDIO_MISSION, a visible lead terminal of the Mission marked `resumed` until the captain sends a line; a record a
//   SIGKILL left open is resumed too;
//   a lead the captain stopped, one that exited by itself, and the leads of a paused, done or deleted Mission are not;
//   開工 on a Mission with a conversation resumes it; {fresh: true} starts a new one (new id, the brief), recorded, the
//   Mission's first lead start kept;
//   a conversation Claude Code cannot resume ends visibly (a line in the output, `resumeError`) and the next 開工 starts fresh;
//   the backstop and the hook take PRs (and branch activity) inside the intervals the Mission's leads ran (alive), an
//   earlier incarnation's included, never one the captain opened by hand while no lead ran;
//   PR watch's auto-follows and prs[].source survive the restart.
//      bun tests/mission-lead-resume.ts
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Terminals, terminalRoutes } from "../src/terminals";
import { missionPort } from "../src/terminal-missions";
import { MissionStore } from "../src/missions";
import { createMissionRoutes } from "../src/mission-routes";
import { createAutolink, type GitHubPort, type LeadRef, type Pull } from "../src/mission-autolink";
import { createPrWatch } from "../src/pr-watch";
import { GitHubPoller } from "../src/github-poller";
import { checkedTempDir } from "./lib/git-hygiene.mjs";

let pass = 0, fail = 0;
const ok = (v: unknown, n: string, extra = "") => { if (v) { pass++; console.log("  ok    " + n); } else { fail++; console.log(("  FAIL  " + n + " " + extra).trimEnd()); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => any, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await sleep(50); } return null; };

process.env.CREW_TERMINAL_MAX = "20"; process.env.CREW_PR_WATCH = "0";
const root = realpathSync(mkdtempSync(join(tmpdir(), "crew-lead-resume-"))), home = join(root, "home"), data = join(root, "data"), bin = join(root, "bin"), out = join(root, "out");
for (const d of [home, data, bin, out, join(home, ".claude"), join(home, ".codex")]) mkdirSync(d, { recursive: true });
const before = JSON.stringify(require("node:fs").readdirSync(join(home, ".claude")));
// the stand-in Claude Code, one record per Mission (its CREW_STUDIO_MISSION): its arguments, its Mission; `--resume` of a
// conversation marked gone says what Claude Code says and exits 1; a folder with .exit-now makes it end at once by itself
writeFileSync(join(bin, "claude"), `#!/bin/sh
M="$CREW_STUDIO_MISSION"; : > "${out}/args-$M"
for a in "$@"; do printf '%s\\000' "$a" >> "${out}/args-$M"; done
printf '%s' "$M" > "${out}/env-$M"
prev=""; for a in "$@"; do if [ "$prev" = "--resume" ] && [ -e "${out}/gone-$a" ]; then LC_ALL=C sed "s/11111111-2222-4333-8444-555555555555/$a/" "${join(import.meta.dir, "fixtures", "claude-2.1.351-resume-refused.bin")}"; exit 1; fi; prev="$a"; done
if [ -e "$PWD/.exit-now" ]; then printf 'all done\\n'; exit 0; fi
printf 'Lead agent ready\\n> '
while read line; do printf 'You said: %s\\n> ' "$line"; done
`);
chmodSync(join(bin, "claude"), 0o755);
const argsOf = (m: string) => { try { const t = readFileSync(join(out, `args-${m}`), "utf8"); return t ? t.split("\0").slice(0, -1) : null; } catch { return null; } };
const clearArgs = (m: string) => rmSync(join(out, `args-${m}`), { force: true });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// ---- the Missions, each with its own folder ----
let store = new MissionStore(data);
const folder = (n: string) => { const d = join(root, "f", n); mkdirSync(d, { recursive: true }); return d; };
const mk = (title: string, dir: string) => store.create({ title, materials: [{ kind: "folder", ref: dir, title }] as any });
const fA = folder("a"), fK = folder("k"), fB = folder("b"), fC = folder("c"), fP = folder("p"), fD = folder("d"), fX = folder("x"), fF = folder("f");
const mA = mk("Resumed after a stop", fA), mK = mk("Resumed after a SIGKILL", fK), mB = mk("Stopped by the captain", fB), mC = mk("Ended by itself", fC),
  mP = mk("Paused meanwhile", fP), mD = mk("Done meanwhile", fD), mX = mk("Deleted meanwhile", fX), mF = mk("Conversation gone", fF);
const routesOf = () => createMissionRoutes({ dataDir: data, session: "s", runs: () => [], openCards: () => [], prRows: () => [], rooms: () => null, skills: () => [], artifactDoc: () => null } as any);
let routes = routesOf();
const portOf = () => missionPort({ store, projects: () => [], home, page: (id) => routes.read(id) });

// ---- a stand-in GitHub port: the captain is captain-dev ----
const PULLS = new Map<string, Pull>();
const github: GitHubPort = { me: async () => "captain-dev", pull: async (repo, n) => PULLS.get(`${repo}#${n}`) ?? null, pulls: async (repo) => [...PULLS.values()].filter((p) => p.repo === repo).sort((a, b) => b.createdAt - a.createdAt) };
const pull = (repo: string, number: number, createdAt: number, head = "x") => { const p: Pull = { repo, number, author: "captain-dev", createdAt, open: true, merged: false, head }; PULLS.set(`${repo}#${number}`, p); return p; };

// ---- Studio: terminals, PR watch, the autolink, the hook route (made again at each "start") ----
const pending: Promise<string[]>[] = [];
let svc: Terminals, pw: ReturnType<typeof createPrWatch>, autolink: ReturnType<typeof createAutolink>;
const leadsNow = (): LeadRef[] => svc.list().filter((t) => t.role === "lead").map((t) => ({ id: t.id, mission: t.mission, cwd: t.cwd, startedAt: t.startedAt, endedAt: t.endedAt, running: t.running }));
const studio = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (req) => (await terminalRoutes(svc, req, new URL(req.url), { kind: "desktop" }, req.method !== "GET", false)) ?? new Response("nf", { status: 404 }) });
const base = `http://127.0.0.1:${studio.port}`;
const startStudio = () => {
  store = new MissionStore(data); routes = routesOf();
  pw = createPrWatch({ dataDir: join(root, "pw"), poller: new GitHubPoller(), notify: () => {} });
  autolink = createAutolink({ store, github: () => github, leads: leadsNow, folders: (id) => svc.missions().find((m) => m.id === id)?.folders ?? [],
    follow: (id, m) => { pw.followPr(id, m); }, unfollow: (id, m) => { pw.unfollowPr(id, m); }, followed: () => pw.autoFollows(), live: () => new Set<string>() });
  svc = new Terminals({ dataDir: data, projects: () => [], missions: portOf(), transcripts: false, shell: "/bin/sh", hookUrl: () => base,
    onHook: (lead, payload) => { pending.push(autolink.hook(lead, payload)); },
    env: { PATH: `${bin}:/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin`, HOME: home, SHELL: "/bin/sh" } });
};
const page = { origin: base, "sec-fetch-site": "same-origin" };
const call = async (method: string, path: string, body: unknown, headers: Record<string, string> = page, cookie = true) => {
  const r = new Request(base + path, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = (await terminalRoutes(svc, r, new URL(r.url), { kind: "desktop" }, method !== "GET", cookie))!; return { status: res.status, j: await res.json().catch(() => null) as any };
};
const startLead = async (mission: string, extra: Record<string, unknown> = {}) => (await call("POST", "/api/terminals/lead", { mission, cols: 90, rows: 24, ...extra })).j;
const tokenOf = (id: string) => { try { return /x-crew-hook: ([0-9a-f]{64})/.exec(readFileSync(join(data, "terminals", "hooks", `${id}.curl`), "utf8"))?.[1] ?? ""; } catch { return ""; } };
const record = (id: string) => JSON.parse(readFileSync(join(data, "terminals", `${id}.json`), "utf8"));
const leadOf = (m: string) => svc.list().filter((t) => t.role === "lead" && t.mission === m).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null;
const bash = (command: string, stdout: string) => ({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command }, tool_response: { stdout, stderr: "" } });
const settle = async () => { await sleep(100); await Promise.all(pending); };

startStudio();
try {
  // ---------- the first start: a new --session-id and the brief, recorded ----------
  const first: Record<string, any> = {};
  writeFileSync(join(fC, ".exit-now"), "");
  for (const m of [mA, mK, mB, mC, mP, mD, mX, mF]) { first[m.id] = await startLead(m.id); }
  const a0 = await until(() => argsOf(mA.id)?.length === 9 && argsOf(mA.id)), uA = a0?.[7];
  ok(Array.isArray(a0) && a0[0] === "--permission-mode" && a0[1] === "default" && a0[2] === "--settings" && a0[4] === "--model" && a0[5] === "opus" && a0[6] === "--session-id" && UUID.test(uA) && a0[8] === portOf().brief!(mA.id),
    "a first start passes a new --session-id (a UUID) and the brief last", JSON.stringify(a0)?.slice(0, 260));
  const recA = store.get(mA.id)!.lead;
  ok(recA?.session === uA && recA?.model === "opus" && recA?.cwd === fA && recA?.firstStartedAt === first[mA.id].terminal.startedAt && recA?.startedAt === first[mA.id].terminal.startedAt,
    "the Mission records the conversation: {session, model, cwd, firstStartedAt, startedAt}", JSON.stringify(recA));
  ok(record(first[mA.id].terminal.id).session === uA && first[mA.id].resumed === false && !("session" in first[mA.id].terminal), "the terminal's record keeps the session id; the view never shows it", JSON.stringify(first[mA.id].terminal).slice(0, 200));
  const mpage = await routes.read(mA.id)!;
  ok((mpage.mission as any).lead?.resumable === true && !JSON.stringify(mpage).includes(uA) && !("cwd" in (mpage.mission as any).lead), "the Mission's page says a conversation can be resumed, without its id or folder", JSON.stringify((mpage.mission as any).lead));
  const uOf: Record<string, string> = {};
  for (const m of [mK, mB, mC, mP, mD, mX, mF]) uOf[m.id] = (await until(() => argsOf(m.id)?.[7], 3000))!;
  uOf[mA.id] = uA;
  ok(new Set(Object.values(uOf)).size === 8 && Object.values(uOf).every((u) => UUID.test(u)), "each Mission's lead has its own session id");

  // the captain stops one; one ends by itself
  svc.kill(first[mB.id].terminal.id);
  ok(await until(() => !svc.get(first[mB.id].terminal.id)?.running && !svc.get(first[mC.id].terminal.id)?.running, 6000), "a lead the captain stopped and one that exited by itself have ended");
  ok(record(first[mB.id].terminal.id).stoppedBy === "captain" && !record(first[mC.id].terminal.id).stoppedBy, "a Stop by the captain is in its record");

  // a PR the lead opened (its hook) before Studio stops: linked, followed by PR watch
  const t0 = Date.parse(first[mA.id].terminal.startedAt);
  pull("acme/app", 11, t0 + 1000, "feat/one");
  const tokA = tokenOf(first[mA.id].terminal.id);
  ok((await call("POST", `/api/terminals/${first[mA.id].terminal.id}/hook`, bash("gh pr create --fill", "https://github.com/acme/app/pull/11"), { "x-crew-hook": tokA }, false)).status === 204, "the first lead's hook posts");
  await settle();
  ok(store.get(mA.id)!.prs.includes("acme/app#11") && JSON.stringify(pw.autoFollows()["acme/app#11"]) === JSON.stringify([mA.id]), "its PR is linked and PR watch follows it", JSON.stringify(pw.autoFollows()));

  // ---------- Studio stops (a SIGKILL for mK: its record is left open) ----------
  const kId = first[mK.id].terminal.id, kRec = readFileSync(join(data, "terminals", `${kId}.json`), "utf8");
  ok(JSON.parse(kRec).endedAt === null, "a running lead's record is open");
  try { process.kill(-svc.get(kId)!.proc.pid, "SIGKILL"); } catch {}
  await until(() => !svc.get(kId)?.running, 6000); writeFileSync(join(data, "terminals", `${kId}.json`), kRec, { mode: 0o600 }); // as a SIGKILL of Studio leaves it
  svc.shutdown(); await sleep(400);
  // meanwhile: one Mission paused, one done, one deleted; one conversation's file gone
  store.update(mP.id, (m) => { m.status = "paused"; }); store.update(mD.id, (m) => { m.status = "done"; }); rmSync(join(data, "missions", `${mX.id}.json`));
  writeFileSync(join(out, `gone-${uOf[mF.id]}`), "");
  for (const m of Object.keys(uOf)) clearArgs(m);

  // ---------- Studio starts again ----------
  startStudio();
  const resumed = await svc.resumeLeads();
  await sleep(600);
  const rA = leadOf(mA.id)!, aR = await until(() => argsOf(mA.id)?.length === 8 && argsOf(mA.id));
  ok(resumed.length === 3 && resumed.includes(rA.id) && rA.id !== first[mA.id].terminal.id, "Studio's start resumes the leads its stop ended (and the one a SIGKILL left open): three", JSON.stringify(resumed));
  ok(Array.isArray(aR) && aR.join(" ") === `--permission-mode default --settings ${join(data, "terminals", "hooks", `${rA.id}.settings.json`)} --model opus --resume ${uA}`,
    "it runs claude --permission-mode default --settings <a new hook file> --model opus --resume <the same id>: no brief, nothing sent", JSON.stringify(aR));
  const tokA2 = tokenOf(rA.id);
  ok(tokA2.length === 64 && tokA2 !== tokA && readFileSync(join(out, `env-${mA.id}`), "utf8") === mA.id, "with a new hook token and its CREW_STUDIO_MISSION");
  ok(rA.role === "lead" && rA.mission === mA.id && rA.running && rA.cwd === fA && rA.resumed === true && rA.label === "Lead agent", "a visible lead terminal of the Mission, in the folder it ran in, marked resumed", JSON.stringify(rA).slice(0, 300));
  ok(/--resume <the conversation of M-\d+>/.test(rA.command) && !rA.command.includes(uA), "the command line shown names the conversation, not its id", rA.command);
  ok(record(rA.id).resume === true && record(rA.id).session === uA, "its record says it resumed, with the session id");
  const rK = leadOf(mK.id)!;
  ok(rK?.running && rK.id !== kId && argsOf(mK.id)?.join(" ").endsWith(`--resume ${uOf[mK.id]}`), "a lead whose record a SIGKILL left open (closed as studio-stopped) is resumed", JSON.stringify(argsOf(mK.id)));
  ok((await call("GET", "/api/terminals", undefined)).j.terminals.find((t: any) => t.id === rA.id)?.resumed === true, "GET /api/terminals carries resumed: true for the page");

  // ---------- not resumed ----------
  for (const [m, why] of [[mB, "a lead the captain stopped"], [mC, "a lead that exited by itself"], [mP, "a paused Mission's lead"], [mD, "a done Mission's lead"], [mX, "a deleted Mission's lead"]] as const)
    ok(!svc.list().some((t) => t.mission === m.id && t.running) && argsOf(m.id) === null, `${why} is not resumed`);

  // ---------- a conversation Claude Code cannot resume ends visibly ----------
  const rF = await until(() => { const t = leadOf(mF.id); return t && !t.running && t.resumeError && t; }, 6000);
  ok(!!rF && /could not resume/.test(rF.resumeError) && rF.exitCode === 1, "a resume claude refuses ends, with a clear reason on the view", JSON.stringify(rF ? { e: rF.resumeError, x: rF.exitCode } : null));
  ok(/\[Crew Studio\] Claude Code could not resume/.test((svc.get(rF?.id ?? "") as any)?.tail ?? "") && record(rF?.id ?? "").resumeError, "and a line in its output, and its record, say so", (svc.get(rF?.id ?? "") as any)?.tail);
  ok(store.get(mF.id)!.lead?.session === null && typeof store.get(mF.id)!.lead?.firstStartedAt === "string", "the Mission's conversation is dropped (its first lead start kept)", JSON.stringify(store.get(mF.id)!.lead));
  clearArgs(mF.id);
  const fF2 = await startLead(mF.id), aF = await until(() => argsOf(mF.id)?.length === 9 && argsOf(mF.id));
  ok(fF2.resumed === false && aF?.[6] === "--session-id" && aF[7] !== uOf[mF.id] && UUID.test(aF[7]) && aF[8] === portOf().brief!(mF.id) && store.get(mF.id)!.lead?.session === aF[7], "the next 開工 starts a new conversation with the brief, and records it", JSON.stringify(aF)?.slice(0, 200));

  // ---------- the captain's line ends the waiting ----------
  svc.input(rA.id, "continue\r");
  ok(await until(() => svc.list().find((t) => t.id === rA.id)?.resumed === false) && await until(() => /You said: continue/.test((svc.get(rA.id) as any)?.tail ?? "")), "once the captain sends a line it is no longer waiting for the go");

  // ---------- 開工 resumes; fresh starts a new conversation ----------
  clearArgs(mB.id);
  const sB = await startLead(mB.id), aB = await until(() => argsOf(mB.id)?.length === 8 && argsOf(mB.id));
  ok(sB.existing === false && sB.resumed === true && sB.terminal.resumed === true && aB?.slice(-2).join(" ") === `--resume ${uOf[mB.id]}`, "開工 on a Mission with a recorded conversation resumes it", JSON.stringify(aB));
  ok((await startLead(mB.id, { fresh: true })).existing === true && leadOf(mB.id)?.id === sB.terminal.id, "fresh while a lead runs answers the running one: still one live lead");
  svc.kill(sB.terminal.id); await until(() => !svc.get(sB.terminal.id)?.running, 6000); clearArgs(mB.id);
  const firstB = store.get(mB.id)!.lead!.firstStartedAt;
  const nB = await startLead(mB.id, { fresh: true }), aN = await until(() => argsOf(mB.id)?.length === 9 && argsOf(mB.id));
  ok(nB.resumed === false && aN?.[6] === "--session-id" && aN[7] !== uOf[mB.id] && UUID.test(aN[7]) && aN[8] === portOf().brief!(mB.id), "{fresh: true} starts a new conversation: a new session id and the brief", JSON.stringify(aN)?.slice(0, 200));
  ok(store.get(mB.id)!.lead?.session === aN?.[7] && store.get(mB.id)!.lead?.firstStartedAt === firstB, "it is recorded; the Mission's first lead start stays", JSON.stringify(store.get(mB.id)!.lead));
  // Restart of an ended lead resumes the Mission's conversation
  svc.kill(nB.terminal.id); await until(() => !svc.get(nB.terminal.id)?.running, 6000); clearArgs(mB.id);
  const reB = await svc.restart(nB.terminal.id);
  ok(reB.role === "lead" && reB.resumed === true && (await until(() => argsOf(mB.id)?.slice(-2).join(" ") === `--resume ${aN?.[7]}`)), "Restart of an ended lead resumes its Mission's conversation", JSON.stringify(argsOf(mB.id)));

  // ---------- tracking carries over the restart ----------
  ok(JSON.stringify(pw.autoFollows()["acme/app#11"]) === JSON.stringify([mA.id]), "PR watch's auto-follow survives the restart", JSON.stringify(pw.autoFollows()));
  autolink.sweep();
  const pgA = routes.read(mA.id)!;
  ok(JSON.stringify(pw.autoFollows()["acme/app#11"]) === JSON.stringify([mA.id]) && pgA.prs.find((p) => p.id === "acme/app#11")?.source?.via === "lead-hook" && pgA.prs.find((p) => p.id === "acme/app#11")?.source?.terminal === first[mA.id].terminal.id,
    "after a sweep it is still followed, and prs[].source still says how it came in", JSON.stringify(pgA.prs));
  ok((await call("POST", `/api/terminals/${rA.id}/hook`, bash("gh pr create", "x"), { "x-crew-hook": tokA }, false)).status === 403, "the earlier incarnation's token opens nothing");
  pull("acme/app", 12, t0 + 2000, "feat/two"); // created between the first start and this incarnation's (with GitHub's skew)
  ok((await call("POST", `/api/terminals/${rA.id}/hook`, bash("gh pr create --fill", "https://github.com/acme/app/pull/12"), { "x-crew-hook": tokA2 }, false)).status === 204, "the resumed lead's own token posts");
  await settle();
  ok(store.get(mA.id)!.prs.includes("acme/app#12") && store.get(mA.id)!.prs.includes("acme/app#11"), "a PR the resumed lead's hook names is linked; the earlier one stays", JSON.stringify(store.get(mA.id)!.prs));
  ok(JSON.stringify(require("node:fs").readdirSync(join(home, ".claude"))) === before, "nothing was written to the (temporary) ~/.claude");
} catch (e: any) { ok(false, "mission-lead-resume threw", e?.stack ?? String(e)); }
finally { try { for (const t of svc!.list()) if (t.running) svc!.kill(t.id); await sleep(300); svc!.shutdown(); } catch {} }

// ---------- the backstop and the hook count only inside the leads' time ----------
{
  const repo = checkedTempDir("crew-lead-resume-repo-");
  // a reflog entry takes its time from the committer date: branches made at chosen times, as if made then
  const g = (at: number | null, ...a: string[]) => { const r = Bun.spawnSync(["git", "-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { stdout: "pipe", stderr: "pipe",
    env: { ...process.env, ...(at ? { GIT_COMMITTER_DATE: `@${Math.floor(at / 1000)} +0000` } : {}) } }); if (!r.success) throw new Error(`git ${a.join(" ")}: ${r.stderr}`); };
  g(null, "init", "-q", "-b", "main"); g(null, "commit", "-q", "--allow-empty", "-m", "init"); g(null, "remote", "add", "origin", "https://github.com/acme/lib.git");
  const now = Date.now(), M = 60_000;
  // the first incarnation ran from -60 min to -40 min; the Mission was then paused; this incarnation started -5 min ago
  const first = { from: now - 60 * M, to: now - 40 * M }, current = now - 5 * M;
  g(first.from + 10 * M, "branch", "feat/earlier");            // made by the earlier incarnation
  g(now - 20 * M, "branch", "feat/by-hand");                   // made by the captain while no lead ran
  const s2 = new MissionStore(join(root, "data2"));
  const m = s2.create({ title: "Backstop", materials: [{ kind: "folder", ref: repo, title: "lib" }] as any });
  s2.update(m.id, (x) => { x.lead = { session: "00000000-0000-4000-8000-000000000001", model: "opus", cwd: repo, firstStartedAt: new Date(first.from).toISOString(), startedAt: new Date(current).toISOString(),
    alive: [{ terminal: "T-first", from: new Date(first.from).toISOString(), to: new Date(first.to).toISOString() }, { terminal: "T-now", from: new Date(current).toISOString(), to: null }] }; });
  const lead: LeadRef = { id: "T-now", mission: m.id, cwd: repo, startedAt: new Date(current).toISOString(), endedAt: null, running: true };
  PULLS.clear();
  pull("acme/lib", 7, first.from + 12 * M, "feat/earlier");    // opened by the earlier incarnation
  pull("acme/lib", 10, now - 19 * M, "feat/by-hand");          // the captain's, by hand, while paused
  pull("acme/lib", 11, now - 25 * M, "feat/earlier");          // on the earlier branch, but opened while paused
  pull("acme/lib", 8, first.from + 15 * M, "feat/hooked");      // named by the hook below: opened by the earlier incarnation
  pull("acme/lib", 12, now - 30 * M, "feat/x");                 // named by the hook below: opened while paused
  const al = createAutolink({ store: s2, github: () => github, leads: () => [lead], folders: () => [{ path: repo, label: "lib", kind: "folder", repo: null, project: null }] });
  const got = await al.poll();
  ok(got.includes("acme/lib#7") && s2.get(m.id)!.prSource?.["acme/lib#7"]?.via === "branch" && s2.get(m.id)!.prSource?.["acme/lib#7"]?.terminal === "T-now",
    "the backstop links a PR an earlier incarnation opened, on a branch it made", JSON.stringify({ got, src: s2.get(m.id)!.prSource }));
  ok(!got.includes("acme/lib#10") && !got.includes("acme/lib#11"), "but not a PR the captain opened by hand while no lead ran, on a branch made then or on the earlier one", JSON.stringify(got));
  const hooked = await al.hook(lead, bash("gh pr create --fill", "https://github.com/acme/lib/pull/8 https://github.com/acme/lib/pull/12"));
  ok(hooked.includes("acme/lib#8") && !hooked.includes("acme/lib#12"), "the hook accepts a PR created while an earlier incarnation ran, not one created while none did", JSON.stringify(hooked));
  s2.update(m.id, (x) => { delete x.lead; }); PULLS.set("acme/lib#9", { repo: "acme/lib", number: 9, author: "captain-dev", createdAt: current - 2 * M, open: true, merged: false, head: "feat/x" });
  ok((await al.hook(lead, bash("gh pr create", "https://github.com/acme/lib/pull/9"))).length === 0, "with no intervals recorded, a PR from before this lead's start is still refused");
  rmSync(repo, { recursive: true, force: true });
}
try { studio.stop(true); rmSync(root, { recursive: true, force: true }); } catch {}
console.log(`\nmission-lead-resume: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
