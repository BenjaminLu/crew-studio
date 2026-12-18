import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// Web terminals (src/terminals.ts, docs/units/web-terminal.md) against a real Studio on temporary data, stub CLIs only:
//   a PTY round trip (create, attach with replay, input, resize, exit code), kill takes the process group, the child's env
//   carries no Studio internals, a phone may list and watch but never type, start, resize or stop, a script's
//   x-crew-session cannot type either, scrollback and transcript are bounded, Studio never turns Claude Code's Remote
//   Control on (no flag, nothing typed), a session link the captain's own Remote Control prints is removed from the
//   transcript, the lists and phones, Studio stopping kills every terminal, the routes live on the loopback listener only.
import { spawn } from "node:child_process";
import { request as httpRequest } from "node:http";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { freePort, waitUp } from "./boot.mjs";
import { LinkRedactor, Ring, SecretWindow, TermError, Terminals, findLink, terminalEnv, REMOTE_REMOVED } from "../src/terminals";
import { sessionCookieName } from "../src/csrf";
import { checkedTempDir, assertTempRepo } from "./lib/git-hygiene.mjs";

let pass = 0, fail = 0;
const ok = (v: unknown, n: string, extra = "") => { if (v) { pass++; console.log("  ok    " + n); } else { fail++; console.log(("  FAIL  " + n + " " + extra).trimEnd()); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => any, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await f(); if (v) return v; await sleep(50); } return null; };
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

// ---------- the parts, alone ----------
{
  const r = new Ring(10); r.push(new Uint8Array([1, 2, 3, 4, 5, 6])); r.push(new Uint8Array([7, 8, 9, 10, 11, 12]));
  ok(r.size === 10 && r.bytes().join() === "3,4,5,6,7,8,9,10,11,12" && r.dropped === 2, "the ring keeps the newest bytes and counts what it dropped");
  r.push(new Uint8Array(25).fill(9)); ok(r.size === 10 && r.bytes().every((b) => b === 9), "a chunk larger than the ring keeps only its end");
  const red = new LinkRedactor(); const parts = ["Remote Control: htt", "ps://claude.ai/co", "de/session_ABC123", "\r\nnext line"];
  const out = parts.map((p) => red.push(p)).join("") + red.flush();
  ok(!out.includes("session_ABC123") && out.includes(REMOTE_REMOVED) && out.includes("next line"), "a link split over four chunks is still removed", JSON.stringify(out));
  ok(new LinkRedactor().push("plain text http-ish but no link") === "plain text http-ish but no link", "ordinary text passes untouched");
  // each way a terminal can print the link (review B2): wrapped by Ink at the width, an escape inside it, upper case,
  // percent-encoded, the session id alone later; and the phone/transcript window holds everything until the link is known
  const URL_ = "https://claude.ai/code/rc-LEAKTEST0123456789abcdefghij?env=w";
  const wrapped = `Remote Control active · ${URL_.slice(0, 30)}\x1b[1m${URL_.slice(30, 50)}\x1b[22m\r\n  ${URL_.slice(50)}\r\nnext\r\n`;
  ok(findLink(wrapped, 74) === URL_, "a link Ink wrapped at the terminal's width, with an escape inside it, is found whole", String(findLink(wrapped, 74)));
  ok(findLink("go to HTTPS://CLAUDE.AI/code/rc-UPPERCASE0123456789 now\r\n", 120) === "HTTPS://CLAUDE.AI/code/rc-UPPERCASE0123456789", "an upper-case link is found");
  // review S1: a link that merely ends near the width, followed by prose, or on a line longer than the terminal, is not glued
  const L1 = "https://claude.ai/code/rc-NEARWIDTH0123456789";
  ok(findLink(`${"x".repeat(80 - 2 - L1.length - 1)} ${L1}\r\nand then it continues\r\n`, 80) === L1, "a link ending near the width, then a line of prose: the prose is not part of it", String(findLink(`${"x".repeat(80 - 2 - L1.length - 1)} ${L1}\r\nand then it continues\r\n`, 80)));
  ok(findLink(`${"y".repeat(120)} ${L1}\r\ntail\r\n`, 80) === L1, "a line longer than the terminal was not wrapped by it: nothing is glued");
  ok(findLink(`see ${L1}).\r\n`, 80) === L1 && findLink(`open ${L1}?\r\n`, 80) === L1, "trailing punctuation is not part of the link");
  const w = new SecretWindow(true); let wout = w.push(wrapped.slice(0, 40)) + w.push(wrapped.slice(40));
  ok(wout === "", "with Remote Control on, nothing leaves the window before the link is known");
  w.know(URL_);
  wout += w.push("") + w.push(`id again: rc-LEAKTEST0123456789abcdefghij\r\nHTTPS://CLAUDE.AI/CODE/RC-LEAKTEST0123456789ABCDEFGHIJ?ENV=W\r\n`)
    + w.push(`encoded: https%3A%2F%2Fclaude.ai%2Fcode%2Frc-LEAKTEST0123456789abcdefghij%3Fenv%3Dw\r\nmoved: rc-LEAK\x1b[3Ctest0123456789\x1b[0mabcdefghij\r\nend\r\n`) + w.flush();
  ok(!/LEAKTEST|leaktest|0123456789abcdefghij/i.test(wout.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")) && wout.includes("next") && wout.includes("end") && (wout.match(/\[remote-control link removed\]/g) ?? []).length >= 5,
    "wrapped, escaped, upper-case, percent-encoded and the bare session id: none survives", JSON.stringify(wout));
  const env = terminalEnv({ PATH: "/bin", HOME: "/h", CREW_SESSION_TOKEN: "s".repeat(24), CREW_DATA: "/d", FM_IN_ROUND: "1", COPY: "secret-session-value-xyz", MINE: "kept" }, ["secret-session-value-xyz"]);
  ok(env.PATH === "/bin" && env.MINE === "kept" && !("CREW_SESSION_TOKEN" in env) && !("CREW_DATA" in env) && !("FM_IN_ROUND" in env) && !("COPY" in env) && env.TERM === "xterm-256color", "terminalEnv drops CREW_*, FM_* and Studio's secret values under any name", JSON.stringify(env));
  // a Studio started without a locale: the shell gets a UTF-8 one (zsh otherwise echoes 中文 as <00ad><0096><0087>)
  ok(/UTF-8$/.test(env.LC_CTYPE ?? "") && !("LANG" in env) && !("LC_ALL" in env), "with no locale set, terminalEnv makes only the encoding UTF-8 (LC_CTYPE)", JSON.stringify(env.LC_CTYPE));
  ok(terminalEnv({ LANG: "zh_TW.UTF-8" }).LANG === "zh_TW.UTF-8" && !("LC_CTYPE" in terminalEnv({ LANG: "zh_TW.UTF-8" })), "the user's own LANG is kept");
  const chosen = terminalEnv({ LC_ALL: "C" }); ok(chosen.LC_ALL === "C" && !("LC_CTYPE" in chosen), "a locale the user chose (LC_ALL) is left alone, nothing added");
  const ctype = terminalEnv({ LC_CTYPE: "UTF-8" }); ok(ctype.LC_CTYPE === "UTF-8" && Object.keys(ctype).filter((k) => /^(LANG|LC_)/.test(k)).length === 1, "LC_CTYPE alone (as ssh from a Mac sets it) is left alone");
  // and in a real PTY: zsh with no locale in Studio's environment echoes 中文 typed at its prompt as 中文
  const zsh = ["/bin/zsh", "/usr/bin/zsh"].find((z) => existsSync(z));
  if (zsh) {
    const d = mkdtempSync(join(tmpdir(), "crew-terminals-locale-")), pr = join(d, "p"); mkdirSync(pr);
    const svc = new Terminals({ dataDir: d, projects: () => [{ id: "p", name: "P", path: pr }], transcripts: false, shell: zsh, env: { PATH: "/usr/bin:/bin", HOME: d } });
    const v = await svc.create({ project: "p", command: `${zsh} -f -i` });
    const out = () => new TextDecoder().decode(svc.get(v.id)!.ring.bytes());
    for (let i = 0; i < 50 && !/%\s*$/.test(out()); i++) await new Promise((r) => setTimeout(r, 100));
    svc.input(v.id, "echo 中文é\r");
    for (let i = 0; i < 50 && !/\n中文é/.test(out()); i++) await new Promise((r) => setTimeout(r, 100));
    ok(/echo 中文é/.test(out()) && /\n中文é/.test(out()) && !/<00/.test(out()), "zsh started with no locale in Studio's environment echoes 中文é intact", JSON.stringify(out().slice(-200)));
    svc.kill?.(v.id); await svc.shutdown?.(); rmSync(d, { recursive: true, force: true });
  } else console.log("skip zsh locale check: no zsh");
}

// ---------- transcripts off; the records folder is private ----------
{
  const d = mkdtempSync(join(tmpdir(), "crew-terminals-off-")), pr = join(d, "p"); mkdirSync(pr); mkdirSync(join(d, "terminals"), { mode: 0o755 }); chmodSync(join(d, "terminals"), 0o755);
  const svc = new Terminals({ dataDir: d, projects: () => [{ id: "p", name: "P", path: pr }], transcripts: false, shell: "/bin/sh", env: { PATH: "/usr/bin:/bin" } });
  ok((statSync(join(d, "terminals")).mode & 0o777) === 0o700, "an existing records folder is made private (0700) on start");
  const v = await svc.create({ project: "p", command: "echo hello" });
  await until(() => svc.get(v.id)?.running === false, 5000);
  const meta = JSON.parse(readFileSync(join(d, "terminals", `${v.id}.json`), "utf8"));
  ok(!existsSync(join(d, "terminals", `${v.id}.log`)) && meta.transcript === null && meta.exitCode === 0, "transcripts off: no transcript file, the record stays", JSON.stringify(meta));
  // the last lines of a screen, as studio_logs gives them when the captain asks (src/observe/kinds/terminal.ts): plain text
  const t = await svc.tail(v.id, 3);
  ok(!!t && t.at(-1)?.trim() === "hello" && t.every((l) => !/\x1b/.test(l)) && (await svc.tail("T-none", 3)) === null, "tail(): a screen's last non-empty lines, no escape codes; none for an unknown terminal", JSON.stringify(t));
  // a full-screen program (it moves the cursor) reads as the screen it leaves, redacted after it is drawn
  { const secret = "ghp_" + "Q1w2E3r4T5y6U7i8O9p0A1s2D3f4G5h6J7k8";
    const tv = await svc.create({ project: "p", command: `printf '\033[?1049h\033[2J\033[1;1Hstatus: ok\033[3;5Hkey ${secret} end\033[5;1Hrow five\033[1;9HOK'; sleep 1` });
    await until(async () => ((await svc.tail(tv.id, 10)) ?? []).some((l) => l.includes("row five")), 5000);
    const sc = (await svc.tail(tv.id, 10)) ?? [];
    ok(sc[0] === "status: OK" && sc[1] === "    key [credential removed] end" && sc[2] === "row five" && !sc.join("\n").includes(secret), "tail(): a full-screen program reads as its screen (rows, cursor moves), the secret it drew removed", JSON.stringify(sc));
    await until(() => svc.get(tv.id)?.running === false, 5000); }
  rmSync(d, { recursive: true, force: true });
}

// ---------- Studio stopping: a shell with nothing to review stays dismissed, even when its exit is seen after ----------
// shutdown() kills and records at once; Studio then waits for other services, so the shell's own exit (seen ~60 ms later)
// can run before the process ends: it must not write the record again without the dismissal
{
  const d = mkdtempSync(join(tmpdir(), "crew-terminals-shutdown-")), pr = join(d, "plain"); mkdirSync(pr);
  const mk = () => new Terminals({ dataDir: d, projects: () => [{ id: "p", name: "P", path: pr, base: "main" }], shell: "/bin/sh", env: { PATH: "/usr/bin:/bin" } });
  const a = mk(), sh = await a.create({ project: "p", preset: "shell" });
  await sleep(300);
  a.shutdown();
  await sleep(600); // the exit callback has run by now
  const rec = JSON.parse(readFileSync(join(d, "terminals", `${sh.id}.json`), "utf8"));
  ok(rec.dismissed === true && rec.reason === "studio-stopped", "a shell Studio stopped, with nothing to review, keeps its dismissal after its exit is seen", JSON.stringify({ dismissed: rec.dismissed, reason: rec.reason }));
  ok(!mk().list().some((t) => t.id === sh.id), "and is not listed after the restart");
  // a terminal the captain closed that ignores SIGHUP (still waiting out its SIGKILL) when Studio stops: it stays off the list
  const b = mk(), hup = await b.create({ project: "p", command: "trap '' HUP; sleep 60" });
  await sleep(300); b.close(hup.id); b.shutdown();
  // read at once: Studio may be gone before the process's exit is seen
  const rec2 = JSON.parse(readFileSync(join(d, "terminals", `${hup.id}.json`), "utf8"));
  ok(rec2.dismissed === true && !mk().list().some((t) => t.id === hup.id), "a terminal being closed when Studio stops is not listed after the restart", JSON.stringify({ dismissed: rec2.dismissed, reason: rec2.reason }));
  await sleep(600);
  rmSync(d, { recursive: true, force: true });
}

// ---------- a restart: ended terminals are listed again from their records, and Send for review still works ----------
// Running terminals are killed when Studio stops and never re-attached; a finished one comes back from data/terminals/<id>.json,
// marked as from before the restart, with its git end and review state. One that was running at shutdown comes back as
// studio-stopped, and the guard against a checkout that moved since still applies to it.
{
  const d = checkedTempDir("crew-terminals-restart-"), pr = join(d, "p"); mkdirSync(pr); assertTempRepo(pr);
  const G = (...a: string[]) => { const r = Bun.spawnSync(["git", "-c", "user.name=Agent", "-c", "user.email=agent@example.invalid", "-c", "commit.gpgsign=false", ...a], { cwd: pr, stdout: "pipe", stderr: "pipe" }); if (!r.success) throw new Error(r.stderr.toString()); return r.stdout.toString().trim(); };
  G("init", "-qb", "main"); writeFileSync(join(pr, "a.txt"), "a\n"); G("add", "a.txt"); G("commit", "-qm", "base"); G("checkout", "-qb", "agent/work");
  const reviews: any[] = []; let reviewDelay = 0;
  const mk = () => new Terminals({ dataDir: d, projects: () => [{ id: "p", name: "P", path: pr, base: "main" }], shell: "/bin/sh", env: { PATH: "/usr/bin:/bin" },
    review: async (r) => { reviews.push(r); const n = reviews.length; if (reviewDelay) await sleep(reviewDelay); return { run: `R-${n}` }; } });
  const replayOf = async (svc: Terminals, id: string) => { const rd = svc.attach(id, false).body!.getReader(); let s = "";
    while (!/event: exit/.test(s)) { const { value, done } = await rd.read(); if (done) break; s += new TextDecoder().decode(value); } rd.cancel().catch(() => {});
    return Buffer.from(JSON.parse(/event: replay\ndata: (.*)\n/.exec(s)?.[1] ?? "{}").b64 ?? "", "base64").toString(); };
  const a = mk();
  const v = await a.create({ project: "p", command: "git -c user.name=Agent -c user.email=agent@example.invalid -c commit.gpgsign=false commit -q --allow-empty -m work && echo WORK-DONE" });
  await until(() => a.get(v.id)?.running === false, 8000);
  const run = await a.create({ project: "p", command: "echo STILL-RUNNING; sleep 30" });
  await until(() => a.get(run.id)?.sawOutput, 5000);
  const gone = await a.create({ project: "p", command: "echo bye" }); await until(() => a.get(gone.id)?.running === false, 5000); a.dismiss(gone.id);
  a.shutdown(); // Studio stops: the running one is killed, nothing more
  const b = mk(), L = b.list();
  const ended = L.find((t) => t.id === v.id), stopped = L.find((t) => t.id === run.id);
  ok(L.every((t) => !t.running) && !L.some((t) => t.id === gone.id), "after a restart nothing runs, and a removed terminal stays removed", JSON.stringify(L.map((t) => [t.id, t.running])));
  ok(!!ended && ended.restored === true && ended.state === "done" && ended.exitCode === 0 && ended.git.end?.branch === "agent/work" && ended.git.end?.commits === 1 && ended.review === null,
    "a terminal that ended cleanly is listed again, marked as from before the restart, with its git end", JSON.stringify(ended));
  ok(!!stopped && stopped.restored === true && stopped.stopped === "studio-stopped" && stopped.state === "exited" && !!stopped.endedAt, "a terminal that was running at shutdown is listed as studio-stopped", JSON.stringify(stopped));
  const replay = await replayOf(b, v.id);
  ok(replay.includes("WORK-DONE"), "its replay is its transcript", replay.slice(0, 300));
  let restartRefused = ""; try { await b.restart(v.id); } catch (e: any) { restartRefused = e.code; }
  ok(restartRefused === "restored", "a terminal from before the restart is not restarted in place (start a new one)", restartRefused);
  const sent = await b.sendForReview(v.id);
  ok(sent.review?.run === "R-1" && reviews[0]?.commit === ended?.git.end?.head && reviews[0]?.branch === "agent/work", "Send for review works on it after the restart", JSON.stringify(reviews));
  const c = mk(); ok(c.list().find((t) => t.id === v.id)?.review?.run === "R-1", "its review state survives the next restart too");
  ok((await replayOf(c, v.id)).includes("WORK-DONE") && JSON.parse(readFileSync(join(d, "terminals", `${v.id}.json`), "utf8")).transcript === `${v.id}.log`,
    "after Send for review and a second restart its record still names its transcript, and the replay is still there");
  let again = ""; try { await c.sendForReview(v.id); } catch (e: any) { again = e.code; } ok(again === "sent", "and it is not sent twice", again);
  // the checkout moves after the restart: the studio-stopped terminal's guard refuses it
  G("commit", "-q", "--allow-empty", "-m", "someone else");
  let moved = ""; try { await c.sendForReview(run.id); } catch (e: any) { moved = e.code; }
  ok(moved === "moved" && reviews.length === 1, "a studio-stopped terminal whose checkout moved since is refused (N2)", moved);
  // two Send for review at once on one terminal: one Task, the second is refused while the first is in flight
  const w = await c.create({ project: "p", command: "echo again" }); await until(() => c.get(w.id)?.running === false, 5000);
  reviewDelay = 300;
  const both = await Promise.allSettled([c.sendForReview(w.id), c.sendForReview(w.id)]); reviewDelay = 0;
  ok(reviews.length === 2 && both.filter((x) => x.status === "fulfilled").length === 1 && both.some((x) => x.status === "rejected" && (x.reason as any)?.code === "pending"),
    "two concurrent sends start one review; the other is refused as pending", JSON.stringify(both.map((x) => x.status === "rejected" ? (x.reason as any)?.code : "ok")));
  // a malformed record (a head that is not a commit id) is listed without a git end, and Send for review refuses it cleanly
  writeFileSync(join(d, "terminals", "T-malformed-0001.json"), JSON.stringify({ id: "T-malformed-0001", project: { id: "p", name: "P", path: pr, base: "main" }, kind: "custom", label: "bad", command: "x",
    startedAt: "2026-10-20T10:00:00.000Z", endedAt: "2026-10-20T10:01:00.000Z", exitCode: 0, git: { start: { head: 7, branch: "x" }, end: { head: { not: "a sha" }, branch: "agent/work", commits: 1 } }, review: null, transcript: null }));
  const m = mk(), bad = m.list().find((t) => t.id === "T-malformed-0001");
  let badCode = ""; try { await m.sendForReview("T-malformed-0001"); } catch (e: any) { badCode = e instanceof TermError ? e.code : `untyped: ${e?.message}`; }
  ok(!!bad && bad.git.end === null && bad.git.start === null && badCode === "noGit", "a malformed record's git facts are dropped, and Send for review refuses it with a typed error", `${JSON.stringify(bad?.git)} ${badCode}`);
  rmSync(d, { recursive: true, force: true });
}

// ---------- a real Studio ----------
const tmp = mkdtempSync(join(tmpdir(), "crew-terminals-"));
const home = join(tmp, "home"), proj = join(tmp, "proj"), state = join(tmp, "state"), data = join(tmp, "data"), bin = join(tmp, "bin");
for (const d of [home, proj, state, data, bin, join(home, ".codex")]) mkdirSync(d, { recursive: true });
writeFileSync(join(data, "projects.json"), JSON.stringify([{ id: "demo", name: "Demo", path: proj, base: "main", sensitive: [], proposed: null, proposedAt: null, approvedAt: null, enabled: true },
  { id: "off", name: "Off", path: proj, base: "main", sensitive: [], proposed: null, proposedAt: null, approvedAt: null, enabled: false }]));
// a stub Claude Code: --help lists --remote-control only when ./mode says "flag"; at start it prints ./print when there
// is one (Remote Control the captain turned on in its own settings), and a fake Remote Control link when it reads
// /remote-control (the captain typing it); it logs its arguments and every line it reads
writeFileSync(join(bin, "claude"), `#!/bin/sh
d=$(dirname "$0")
if [ "$1" = "--help" ]; then if [ "$(cat "$d/mode")" = flag ]; then echo "  --remote-control [name]   Start an interactive session with Remote Control enabled"; else echo "  -p, --print"; fi; exit 0; fi
echo "$$ start: $*" >> "$d/calls.log"
[ -f "$d/print" ] && cat "$d/print"
while :; do printf '\\r\\n> '; IFS= read -r line || exit 0; echo "$$ input: $line" >> "$d/calls.log"
  case "$line" in /remote-control*) printf '/remote-control is active \\302\\267 Continue here, on your phone, or at https://claude.ai/code/rc-FAKESLASH456\\r\\n';; quit) exit 0;; *) printf 'you said %s\\r\\n' "$line";; esac; done
`); chmodSync(join(bin, "claude"), 0o755); writeFileSync(join(bin, "mode"), "flag");
const TOKEN = "terminals-test-session-token", TAILNET = "studio.tail-term.ts.net";
const env: any = { ...process.env }; for (const k of ["GITHUB_TOKEN", "GH_TOKEN", "CREW_GITHUB_TOKEN", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR"]) delete env[k];
const serverEnv = (port: number) => ({ ...env, HOME: home, CODEX_HOME: join(home, ".codex"), PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`, SHELL: "/bin/sh",
  CREW_SESSION_TOKEN: TOKEN, CREW_PORT: String(port), CREW_DATA: data, CREW_FM_STATE: state, CREW_MAIN_PROJECT: proj, CREW_GH: "0", CREW_GH_NO_CLI: "1",
  CREW_CHAT_PROVIDER: "stub", CREW_INSTALL_RUNNER: "mock", CREW_NO_REAL_INSTALL: "1", CREW_SANDBOX: "0", CREW_TAILNET_NAME: TAILNET,
  CREW_TERMINAL_SCROLLBACK: "65536", CREW_TERMINAL_TRANSCRIPT: "100000", CREW_TERMINAL_IDLE_MS: "400", CREW_TERMINAL_MAX: "6",
  FM_SECRET_THING: "fm-internal", STUDIO_COPY_OF_TOKEN: TOKEN, MY_OWN_VAR: "mine-visible",
  CREW_HOST_CODEX_BIN: join(import.meta.dir, "stub-host-codex.mjs"), CREW_HOST_CLAUDE_BIN: join(import.meta.dir, "stub-host-claude.mjs"), CREW_HOST_CLAUDE_PROJECTS: join(home, ".claude/projects") });
const cookie = `${sessionCookieName(TOKEN)}=${TOKEN}`;
let port = 0, app: any = null;
type Who = { as?: "page" | "script" | "phone" | "none"; token?: string; host?: string; headers?: Record<string, string> };
const hdrs = (o: Who) => ({ host: o.host ?? (o.as === "phone" ? TAILNET : `127.0.0.1:${port}`),
  ...(o.as === "phone" ? { authorization: `Bearer ${o.token}` } : o.as === "script" ? { "x-crew-session": TOKEN } : o.as === "none" ? {} : { cookie, origin: `http://127.0.0.1:${port}`, "sec-fetch-site": "same-origin" }), ...(o.headers ?? {}) });
const raw = (method: string, path: string, body?: unknown, o: Who = {}) => new Promise<{ status: number; body: any }>((resolve) => {
  const d = method === "GET" ? undefined : JSON.stringify(body ?? {});
  const r = httpRequest({ host: "127.0.0.1", port, method, path, agent: false, headers: { ...hdrs(o), ...(d ? { "content-type": "application/json", "content-length": Buffer.byteLength(d) } : {}) } }, (res) => {
    const parts: Buffer[] = []; res.on("data", (c) => parts.push(c)); res.on("end", () => { let j = null; try { j = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch {} resolve({ status: res.statusCode ?? 0, body: j }); }); });
  r.on("error", (e) => resolve({ status: 0, body: { error: String(e) } })); if (d) r.write(d); r.end();
});
/** An SSE reader: every event, the output as text (desktop b64 decoded, phone text), the last meta, the exit. */
function attach(id: string, o: Who = {}) {
  const s = { events: [] as { ev: string; data: any }[], out: "", replay: "", meta: null as any, exit: null as any, status: 0, close: () => {} };
  const dec = new TextDecoder(); let buf = "";
  const r = httpRequest({ host: "127.0.0.1", port, method: "GET", path: `/api/terminals/${id}/stream${o.as === "phone" ? `?token=${o.token}` : ""}`, agent: false, headers: hdrs({ ...o, as: o.as === "phone" ? "none" : o.as, host: o.as === "phone" ? TAILNET : undefined }) }, (res) => {
    s.status = res.statusCode ?? 0;
    res.on("data", (c: Buffer) => { buf += c.toString("utf8"); let i; while ((i = buf.indexOf("\n\n")) >= 0) { const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = /^event: (.*)$/m.exec(block)?.[1] ?? "message", dl = /^data: (.*)$/m.exec(block)?.[1]; const data = dl ? JSON.parse(dl) : null; s.events.push({ ev, data });
      const text = data?.b64 !== undefined ? dec.decode(Buffer.from(data.b64, "base64")) : data?.text ?? "";
      if (ev === "replay") { s.replay = text; s.out += text; } if (ev === "out") s.out += text; if (ev === "meta") s.meta = data; if (ev === "exit") s.exit = data; } });
  });
  r.on("error", () => {}); r.end(); s.close = () => r.destroy();
  return s;
}
const list = async (o: Who = {}) => (await raw("GET", "/api/terminals", undefined, o)).body;
const term = async (id: string, o: Who = {}) => (await list(o))?.terminals?.find((t: any) => t.id === id);
const create = async (b: any, o: Who = {}) => raw("POST", "/api/terminals", { project: "demo", cols: 90, rows: 25, ...b }, o);
const calls = () => { try { return readFileSync(join(bin, "calls.log"), "utf8"); } catch { return ""; } };
async function boot() { port = await freePort(); app = spawn(process.execPath, ["src/server.ts"], { cwd: join(import.meta.dir, ".."), stdio: ["ignore", "pipe", "pipe"], env: serverEnv(port) }); app.stdout.resume(); await waitUp(`http://127.0.0.1:${port}`, app); }

try {
  await boot();
  // ---------- what the page sees ----------
  const L = await list();
  ok(L?.canWrite === true && L.presets?.some((p: any) => p.id === "claude" && !("remoteControl" in p)) && L.presets.some((p: any) => p.id === "shell"), "the page lists the presets on PATH (the stub claude, with no Remote Control setting) and the shell", JSON.stringify(L?.presets));
  ok(L.presets.every((p: any) => p.id !== "codex" || existsSync(p.path)) && !L.presets.some((p: any) => p.id === "aider"), "a CLI that is not on PATH is not offered");
  ok(L.projects?.some((p: any) => p.id === "demo" && p.path === proj) && !L.projects.some((p: any) => p.id === "off"), "registered, enabled projects only");
  ok((await create({ project: "off", command: "true" })).body?.code === "project", "a disabled project cannot host a terminal");
  ok((await create({ preset: "aider" })).body?.code === "preset", "a preset that is not installed is refused");

  // ---------- the round trip ----------
  const c1 = await create({ command: "stty size; printf '\\303\\251 \\033[31mred\\033[0m\\n'; read x; echo got:$x; stty size; pwd; exit 3" });
  const id1 = c1.body?.terminal?.id; ok(c1.status === 200 && id1 && c1.body.terminal.state === "working", "create: a custom command starts in a PTY", JSON.stringify(c1.body));
  ok(c1.body.terminal.project.path === proj && c1.body.terminal.by === "desktop", "it runs in the project's folder, started by the desktop page");
  const s1 = attach(id1);
  ok(await until(() => s1.out.includes("25 90")), "the PTY has the size the page asked for", JSON.stringify(s1.out));
  ok(s1.out.includes("é") && s1.out.includes("\x1b[31mred"), "UTF-8 and colour come through untouched");
  ok((await raw("POST", `/api/terminals/${id1}/resize`, { cols: 120, rows: 40 })).body?.terminal?.cols === 120, "resize");
  ok((await raw("POST", `/api/terminals/${id1}/input`, { data: "hello\r" })).body?.ok === true, "input");
  ok(await until(() => s1.exit), "the exit arrives on the stream");
  ok(s1.out.includes("got:hello") && s1.out.includes("40 120") && s1.out.includes(proj.split("/").pop()!), "the input reached the program, the resize reached the PTY, cwd is the project", JSON.stringify(s1.out.slice(-200)));
  ok(s1.exit?.exitCode === 3 && (await term(id1))?.state === "exited", "exit code 3: exited", JSON.stringify(s1.exit));
  const late = attach(id1); ok(await until(() => late.replay.includes("got:hello") && late.exit), "attaching after the end replays the output and the exit"); late.close(); s1.close();
  ok((await raw("POST", `/api/terminals/${id1}/input`, { data: "x" })).body?.code === "ended", "input to an ended terminal is refused");
  const meta1 = JSON.parse(readFileSync(join(data, "terminals", `${id1}.json`), "utf8"));
  ok(meta1.exitCode === 3 && meta1.project.id === "demo" && meta1.by === "desktop" && meta1.sandboxed === false && meta1.evidence === false && meta1.endedAt, "the record keeps who, project, command, end and exit code; unsandboxed, not evidence", JSON.stringify(meta1));
  ok((statSync(join(data, "terminals", `${id1}.log`)).mode & 0o777) === 0o600 && readFileSync(join(data, "terminals", `${id1}.log`), "utf8").includes("got:hello"), "the transcript is a 0600 file under Studio's data");
  const ev = readFileSync(join(data, "events.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.data?.id === id1);
  ok(ev.some((e) => e.type === "terminal.start" && e.data.unsandboxed === true) && ev.some((e) => e.type === "terminal.exit" && e.data.exitCode === 3), "Studio's activity log has the start and the exit");
  ok((await raw("POST", `/api/terminals/${id1}/dismiss`, {})).body?.ok && !(await term(id1)), "an ended terminal can be dismissed from the list");

  // ---------- kill takes the whole process group ----------
  const c2 = await create({ command: "sh -c 'sleep 300 & echo $! > child.pid; wait'; echo never" }); const id2 = c2.body.terminal.id;
  const childPid = Number(await until(() => { try { return readFileSync(join(proj, "child.pid"), "utf8").trim(); } catch { return ""; } }));
  ok(childPid > 0 && alive(childPid), "a background grandchild is running");
  ok((await raw("POST", `/api/terminals/${id2}/kill`, {})).status === 200, "kill");
  ok(await until(async () => (await term(id2))?.running === false), "the terminal ends");
  ok(await until(() => !alive(childPid), 4000), "its background grandchild is gone too");
  rmSync(join(proj, "child.pid"), { force: true });

  // ---------- close: stop it and take it off the list, whatever its kind ----------
  const cc = await create({ command: "sh -c 'sleep 60 & echo $! > close.pid; wait'" }); const idc = cc.body.terminal.id;
  const closePid = Number(await until(() => { try { return readFileSync(join(proj, "close.pid"), "utf8").trim(); } catch { return ""; } }));
  const cr = await raw("POST", `/api/terminals/${idc}/close`, {});
  ok(cr.status === 200 && cr.body?.terminal?.id === idc, "close on a running terminal answers with its view", JSON.stringify(cr));
  ok(await until(async () => !(await term(idc)), 4000), "a closed running terminal leaves the list once it has ended");
  ok(await until(() => !alive(closePid), 4000), "its process group is gone");
  ok(JSON.parse(readFileSync(join(data, "terminals", `${idc}.json`), "utf8")).dismissed === true, "its record says it was taken off the list");
  rmSync(join(proj, "close.pid"), { force: true });
  const ce = await create({ command: "exit 4" }); const ide = ce.body.terminal.id;
  await until(async () => (await term(ide))?.running === false);
  const er = await raw("POST", `/api/terminals/${ide}/close`, {});
  ok(er.status === 200 && er.body?.ok === true && !(await term(ide)), "close on an ended terminal takes it off the list at once", JSON.stringify(er));
  ok((await raw("POST", "/api/terminals/no-such-terminal/close", {})).status === 404, "close on an unknown terminal is 404");

  // ---------- the child's environment ----------
  const c3 = await create({ command: "env; echo ENV_END" }); const s3 = attach(c3.body.terminal.id);
  await until(() => s3.out.includes("ENV_END") && s3.exit); s3.close();
  ok(s3.out.includes("MY_OWN_VAR=mine-visible") && s3.out.includes("TERM=xterm-256color"), "the user's own variables reach the child, with a terminal type");
  ok(!/\bCREW_[A-Z_]*=/.test(s3.out) && !/\bFM_[A-Z_]*=/.test(s3.out), "no CREW_* or FM_* variable reaches the child", (s3.out.match(/\b(?:CREW|FM)_[A-Z_]*=/g) ?? []).join(","));
  ok(!s3.out.includes(TOKEN) && !s3.out.includes("STUDIO_COPY_OF_TOKEN"), "Studio's session token reaches it under no name");

  // ---------- a phone watches, never drives; a script cannot type ----------
  const code = (await raw("POST", "/api/remote/pair/start", {}, { as: "script" })).body?.code;
  const ptok = (await raw("POST", "/api/remote/pair", { code, name: "Pixel" }, { as: "none", host: TAILNET })).body?.token;
  ok(typeof ptok === "string" && ptok.length > 10, "a phone pairs");
  await raw("POST", "/api/remote/settings", { allowDrive: true }, { as: "script" });
  const c4 = await create({ command: "printf 'Proceed with deploy? [y/N] '; read a; echo answer:$a" }); const id4 = c4.body.terminal.id;
  const PL = await list({ as: "phone", token: ptok });
  ok(PL?.canWrite === false && PL.terminals?.some((t: any) => t.id === id4) && !("presets" in PL) && !("projects" in PL), "a phone lists the terminals, read only, without presets or project paths", JSON.stringify(PL)?.slice(0, 300));
  const ps = attach(id4, { as: "phone", token: ptok });
  ok(await until(() => ps.status === 200 && ps.out.includes("Proceed with deploy?")), "a phone attaches and watches the output", `${ps.status} ${JSON.stringify(ps.out)}`);
  const st4 = await until(async () => { const t = await term(id4, { as: "phone", token: ptok }); return t?.state === "waiting" && t; });
  ok(st4?.reason === "question" && st4.ask === "Proceed with deploy? [y/N]", "the phone sees the same state: waiting for you, with the question", JSON.stringify(st4));
  for (const [path, body] of [["/api/terminals", { project: "demo", command: "true" }], [`/api/terminals/${id4}/input`, { data: "y\r" }], [`/api/terminals/${id4}/resize`, { cols: 50, rows: 10 }], [`/api/terminals/${id4}/kill`, {}], [`/api/terminals/${id4}/close`, {}], [`/api/terminals/${id4}/restart`, {}]] as const) {
    const r = await raw("POST", path, body, { as: "phone", token: ptok });
    ok(r.status === 403 && r.body?.code === "desktopOnly", `a phone (even allowed to drive Firstmate) is refused: ${path.split("/").pop()}`, JSON.stringify(r));
  }
  const sc = await raw("POST", `/api/terminals/${id4}/input`, { data: "y\r" }, { as: "script" });
  ok(sc.status === 403 && sc.body?.code === "pageOnly", "a script with x-crew-session cannot type (the page's cookie only)", JSON.stringify(sc));
  ok((await raw("POST", "/api/terminals", { project: "demo", command: "true" }, { as: "script" })).body?.code === "pageOnly", "nor start a terminal");
  ok((await raw("POST", `/api/terminals/${id4}/input`, { data: "y\r" }, { headers: { "sec-fetch-site": "" } })).body?.code === "pageOnly", "the cookie without the browser's same-origin mark is refused too");
  ok((await raw("POST", `/api/terminals/${id4}/input`, { data: "y\r" }, { headers: { origin: "https://evil.example" } })).body?.code === "crossSite", "a cross-site page carrying the cookie is refused");
  ok((await raw("GET", "/api/terminals", undefined, { as: "none" })).status === 401 && (await raw("GET", `/api/terminals/${id4}/stream`, undefined, { as: "none" })).status === 401, "no session: no list, no stream");
  ok((await raw("POST", `/api/terminals/${id4}/input`, { data: "y\r" })).body?.ok, "the desktop page answers the question");
  ok(await until(() => ps.out.includes("answer:y") && ps.exit), "the phone sees the answer and the end"); ps.close();
  ok(readFileSync(join(data, "terminals", `${id4}.log`), "utf8").includes("answer:y") && !calls().includes("y\r"), "phone attach did not disturb the transcript");
  ok(!existsSync(join(data, "terminals", `${id4}.inputs.json`)), "what is typed into a command (an answer, maybe a password) is never kept");

  // ---------- bounds ----------
  const c5 = await create({ command: "head -c 300000 /dev/zero | tr '\\000' 'a'; echo; echo TAIL_MARK" }); const id5 = c5.body.terminal.id;
  await until(async () => (await term(id5))?.running === false);
  const s5 = attach(id5); await until(() => s5.exit); s5.close();
  const rep = s5.events.find((e) => e.ev === "replay")!.data; const repBytes = Buffer.from(rep.b64, "base64");
  ok(repBytes.length <= 65536 && repBytes.toString().includes("TAIL_MARK") && rep.dropped > 200000, "the replay is bounded by the scrollback ring (64 KiB here) and keeps the end", `${repBytes.length} dropped=${rep.dropped}`);
  const log5 = readFileSync(join(data, "terminals", `${id5}.log`), "utf8");
  ok(Buffer.byteLength(log5) <= 100000 + 100 && log5.includes("[transcript stopped at 100000 bytes]") && (await term(id5))?.transcriptTruncated, "the transcript stops at its cap and says so", String(Buffer.byteLength(log5)));
  const many = []; for (let i = 0; i < 7; i++) many.push(await create({ command: "sleep 30" }));
  ok(many.filter((r) => r.status === 200).length === 6 && many.some((r) => r.body?.code === "tooMany"), "at most CREW_TERMINAL_MAX run at once", many.map((r) => r.body?.code ?? r.status).join(","));
  for (const r of many) if (r.body?.terminal) await raw("POST", `/api/terminals/${r.body.terminal.id}/kill`, {});
  await until(async () => (await list()).terminals.every((t: any) => !t.running));

  // ---------- Claude Code's Remote Control: Studio never turns it on; the link of one the captain turns on is removed ----------
  writeFileSync(join(bin, "calls.log"), "");
  writeFileSync(join(bin, "print"), "/remote-control is active \u00b7 Continue here, on your phone, or at https://claude.ai/code/rc-FAKEFLAG123?env=x\r\n");
  const c6 = await create({ preset: "claude" }); const id6 = c6.body.terminal.id;
  ok(!c6.body.terminal.command.includes("--remote-control") && !("remote" in c6.body.terminal), "the Claude preset starts without Remote Control, even when its --help lists the flag", JSON.stringify(c6.body.terminal));
  ok(await until(() => /start: *$/m.test(calls())) && !calls().includes("--remote-control"), "it was started with no arguments", calls());
  await until(async () => (await term(id6))?.state === "waiting");
  ok(!JSON.stringify(await term(id6)).includes("FAKEFLAG") && !JSON.stringify(await list()).includes("FAKEFLAG"), "the link the captain's Remote Control printed is in no list or view");
  const pw = attach(id6, { as: "phone", token: ptok }); await until(() => pw.events.some((e) => e.ev === "replay")); await sleep(600); pw.close();
  ok(pw.events.find((e) => e.ev === "replay")?.data?.hidden === "remote-control" && pw.out === "" && !pw.events.some((e) => e.ev === "out") && pw.events.some((e) => e.ev === "meta"), "once it printed a session link, a phone gets the states and no output at all", JSON.stringify(pw.events.map((e) => e.ev)));
  const views = [1, 2, 3, 4].map(() => attach(id6)); await sleep(400);
  const fifth = await raw("GET", `/api/terminals/${id6}/stream`); views.forEach((v) => v.close());
  ok(fifth.status === 429 && fifth.body?.code === "tooManyViews", "at most four views of one terminal at once", JSON.stringify(fifth));
  // review N3: one slot is the Mac's; phones share the rest, and the Mac's page takes the oldest phone's when all are taken
  await sleep(300);
  const ph3 = [1, 2, 3].map(() => attach(id6, { as: "phone", token: ptok })); await sleep(400);
  const ph4 = await raw("GET", `/api/terminals/${id6}/stream?token=${ptok}`, undefined, { as: "none", host: TAILNET });
  ok(ph4.status === 429 && ph4.body?.code === "tooManyViews", "a fourth phone view is refused: one slot stays the Mac's", JSON.stringify(ph4));
  const mac1 = attach(id6), mac2 = attach(id6); await sleep(500);
  ok(mac1.status === 200 && mac2.status === 200 && ph3.filter((x) => x.status === 200).length === 3, "with three phones watching, the Mac still opens its view, and another (the oldest phone's slot goes)", `${mac1.status} ${mac2.status}`);
  [...ph3, mac1, mac2].forEach((v) => v.close());
  // review N1: a shell that prints a Remote Control link (claude started by hand): hidden from phones from then on, redacted
  const c11 = await create({ command: "sleep 1; printf 'started https://claude.ai/code/rc-SHELLLINK0123456789abc\\r\\n'; sleep 1; echo after-the-link; sleep 2" }); const id11 = c11.body.terminal.id;
  const p11 = attach(id11, { as: "phone", token: ptok });
  await until(async () => !(await term(id11))?.running, 8000); await sleep(300); p11.close();
  ok(!/SHELLLINK/i.test(p11.out) && !p11.out.includes("after-the-link") && !("remote" in ((await term(id11)) ?? {})), "a shell that prints a link: the phone gets none of it and nothing after it", JSON.stringify(p11.out));
  ok(!/SHELLLINK/i.test(readFileSync(join(data, "terminals", `${id11}.log`), "utf8")) && readFileSync(join(data, "terminals", `${id11}.log`), "utf8").includes("after-the-link"), "and its transcript keeps the output without the link");
  ok(await until(async () => (await term(id6))?.state === "waiting" && (await term(id6)).reason === "prompt"), "Claude at its prompt: waiting (prompt)");
  await sleep(900);
  ok(!calls().includes("input: /remote-control"), "Studio types no /remote-control at the prompt");
  // what the captain types at the agent's own prompt is kept (for Send for review's spec writer), redacted, as data
  await raw("POST", `/api/terminals/${id6}/input`, { data: "add a percent() helper" }); await raw("POST", `/api/terminals/${id6}/input`, { data: "\x7f\x7f with a test\r" });
  await sleep(300); await until(async () => (await term(id6))?.reason === "prompt");
  await raw("POST", `/api/terminals/${id6}/input`, { data: "token ghp_" + "a".repeat(36) + "\r" });
  const inputs6 = await until(() => { try { const v = JSON.parse(readFileSync(join(data, "terminals", `${id6}.inputs.json`), "utf8")); return v.lines.length === 2 && v; } catch { return null; } });
  ok(inputs6?.lines?.[0] === "add a percent() help with a test" && inputs6.lines.length === 2 && !JSON.stringify(inputs6).includes("a".repeat(36)) && (statSync(join(data, "terminals", `${id6}.inputs.json`)).mode & 0o777) === 0o600,
    "lines typed at the agent's prompt are kept (backspace applied, a token removed, 0600)", JSON.stringify(inputs6));
  await raw("POST", `/api/terminals/${id6}/kill`, {}); await until(async () => !(await term(id6))?.running);
  const log6 = readFileSync(join(data, "terminals", `${id6}.log`), "utf8");
  ok(!log6.includes("FAKEFLAG123") && log6.includes(REMOTE_REMOVED), "the stored transcript has the link removed", JSON.stringify(log6.slice(0, 200)));
  ok(!readFileSync(join(data, "terminals", `${id6}.json`), "utf8").includes("FAKEFLAG") && !readFileSync(join(data, "events.jsonl"), "utf8").includes("FAKEFLAG"), "the record and the activity log never hold the link");

  // B1: a question that carries the link; B2: the link wrapped, coloured, upper-case, encoded, and the id alone, in a real PTY
  await sleep(300);
  const W90 = "https://claude.ai/code/rc-PTYLEAK0123456789abcdefghijkl?env=pty";
  writeFileSync(join(bin, "print"), `/remote-control is active \u00b7 Continue here, on your phone, or at ${W90.slice(0, 40)}\x1b[1m${W90.slice(40, 62)}\x1b[22m\r\n  ${W90.slice(62)}\r\n` +
    `session: rc-PTYLEAK0123456789abcdefghijkl\r\nHTTPS://CLAUDE.AI/code/rc-PTYLEAK0123456789abcdefghijkl\r\nhttps%3A%2F%2Fclaude.ai%2Fcode%2Frc-PTYLEAK0123456789abcdefghijkl\r\n` +
    `Open ${W90} now? [y/N] `);
  // the banner (64 columns) and 62 characters of the link fill the line, so the terminal wraps it there
  const cw = await create({ preset: "claude", cols: 126 }); const idw = cw.body.terminal.id;
  const askW = await until(async () => { const t = await term(idw, { as: "phone", token: ptok }); return t?.state === "waiting" && t; });
  const phoneView = JSON.stringify(await list({ as: "phone", token: ptok }));
  ok(askW?.reason === "question" && /^Open \[remote-control link removed\] now\? \[y\/N\]$/.test(askW.ask ?? "") && !/PTYLEAK|claude\.ai/i.test(phoneView), "a question whose own line carries the link reaches the phone's list without it", `${askW?.ask} ${phoneView.slice(0, 300)}`);
  ok(/\[remote-control link removed\]/.test((await term(idw))?.ask ?? "") && !/PTYLEAK/i.test((await term(idw))?.ask ?? ""), "and the Mac's list shows the question without it too");
  const pm = attach(idw, { as: "phone", token: ptok }); await until(() => pm.meta); await sleep(300); pm.close();
  ok(!/PTYLEAK|claude\.ai/i.test(JSON.stringify(pm.events)), "nor in the phone's stream (meta or output)");
  await raw("POST", `/api/terminals/${idw}/kill`, {}); await until(async () => !(await term(idw))?.running);
  const logW = readFileSync(join(data, "terminals", `${idw}.log`), "utf8");
  ok(!/PTYLEAK/i.test(logW.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")) && logW.includes(REMOTE_REMOVED), "the transcript has every form of the link removed", JSON.stringify(logW.slice(0, 400)));
  rmSync(join(bin, "print"), { force: true });

  // an older Claude Code without the flag: nothing is typed either; /remote-control the captain types prints a link that is
  // removed from the transcript
  writeFileSync(join(bin, "mode"), "slash"); const later = new Date(Date.now() + 5000); utimesSync(join(bin, "claude"), later, later); writeFileSync(join(bin, "calls.log"), "");
  const c7 = await create({ preset: "claude" }); const id7 = c7.body.terminal.id;
  await until(async () => (await term(id7))?.state === "waiting"); await sleep(1500);
  ok(!calls().includes("input: /remote-control") && !calls().includes("--remote-control"), "an older Claude Code: no flag and no /remote-control typed", calls());
  await raw("POST", `/api/terminals/${id7}/input`, { data: "/remote-control\r" });
  ok(await until(() => calls().includes("input: /remote-control")), "the captain types /remote-control by hand");
  await sleep(800); await raw("POST", `/api/terminals/${id7}/kill`, {}); await until(async () => !(await term(id7))?.running);
  const log7 = readFileSync(join(data, "terminals", `${id7}.log`), "utf8");
  ok(!log7.includes("FAKESLASH456") && log7.includes(REMOTE_REMOVED), "the link it printed is removed from the transcript", JSON.stringify(log7.slice(-300)));
  // an older page still sends remoteControl: true; it is ignored
  writeFileSync(join(bin, "mode"), "flag"); writeFileSync(join(bin, "calls.log"), "");
  const c8 = await create({ preset: "claude", remoteControl: true } as any); const id8 = c8.body.terminal.id;
  await until(async () => (await term(id8))?.state === "waiting"); await sleep(1200);
  ok(c8.status === 200 && !/--remote-control|input: \/remote-control/.test(calls()) && !("remote" in (await term(id8))), "an older page's remoteControl: true is ignored: no flag, nothing typed", calls());
  await raw("POST", `/api/terminals/${id8}/kill`, {});

  // ---------- loopback only; Studio stopping kills every terminal ----------
  ok((await raw("GET", "/api/terminals", undefined, { host: "192.168.1.50:4210" })).status === 421, "an unknown Host (another interface's name) is refused");
  const src = readFileSync(join(import.meta.dir, "..", "src", "terminals.ts"), "utf8");
  ok(!/Bun\.serve|\.listen\(|createServer/.test(src), "the terminal service opens no listener of its own (it is served on Studio's loopback port)");
  ok(/Bun\.serve\(\{ port: PORT, hostname: "127\.0\.0\.1"/.test(readFileSync(join(import.meta.dir, "..", "src", "server.ts"), "utf8")), "Studio's main listener is bound to 127.0.0.1");
  const c10 = await create({ command: "echo $$ > leader.pid; sleep 300" }); const id10 = c10.body.terminal.id;
  const leader = Number(await until(() => { try { return readFileSync(join(proj, "leader.pid"), "utf8").trim(); } catch { return ""; } }));
  ok(leader > 0 && alive(leader), "a long-running terminal");
  app.kill("SIGTERM"); await until(() => app.exitCode !== null, 10000);
  ok(await until(() => !alive(leader), 4000), "Studio stopping killed it");
  ok(JSON.parse(readFileSync(join(data, "terminals", `${id10}.json`), "utf8")).reason === "studio-stopped", "its record says Studio stopped it");
  await boot();
  const after = (await list()).terminals;
  ok(after.length > 0 && after.every((t: any) => !t.running && t.restored === true) && after.find((t: any) => t.id === id10)?.stopped === "studio-stopped",
    "after a restart nothing is re-attached: the ended terminals are listed from their records, the one Studio stopped as studio-stopped", JSON.stringify(after.map((t: any) => [t.id, t.running, t.restored, t.stopped])));
  ok(readdirSync(join(data, "terminals")).filter((f) => /^T-[\w-]+\.json$/.test(f) && !f.endsWith(".inputs.json")).every((f) => JSON.parse(readFileSync(join(data, "terminals", f), "utf8")).endedAt), "every record from before the restart is closed");
} finally {
  try { app?.kill("SIGTERM"); } catch {}
  await sleep(300); rmSync(tmp, { recursive: true, force: true });
}
console.log(`terminals: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
