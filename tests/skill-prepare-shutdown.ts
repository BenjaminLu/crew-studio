import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// A skill env being prepared (data/envs: npm ci, python -m venv, pip) runs detached in its own process group, so it would
// outlive the Studio that started it and keep writing under the data folder (2026-12-02: the built-in baton's venv, prepared
// at every start, made a UI test's cleanup fail with ENOTEMPTY after the server had exited). Studio's stop aborts it and
// waits for it: once Studio has exited, nothing of its prepare runs and nothing is left half-built.
//                                                                                        bun tests/skill-prepare-shutdown.ts
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { suite, sleep } from "./rt-harness";
import { checkedTempDir } from "./lib/git-hygiene.mjs";
import { freePort, waitUp } from "./boot.mjs";
import { Skills } from "../src/skills";
import { SkillPackages } from "../src/skillpkg/index";
import { resolveBin } from "../src/skillpkg/recipes";
import { roundExec } from "../src/runtime/checks";
import { skillFolder, startRegistry } from "./lib/skill-fixtures";
import { pidAlive } from "../src/parent-watch";
const { ok, end } = suite("skill-prepare-shutdown");
const root = checkedTempDir("skill-prepare-shutdown-");
const until = async (f: () => boolean, ms: number) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await sleep(50); } return f(); };
/** processes whose command line names this folder (a prepare's venv or pip names its env) */
const holders = (dir: string) => Bun.spawnSync(["/bin/ps", "-Aww", "-o", "pid=,command="]).stdout.toString().split("\n").filter((l) => l.includes(dir) && !l.includes("/bin/ps"));
const fx = startRegistry();
try {
  // ---------- SkillPackages.stop(): a prepare in flight is killed and waited for, and nothing is recorded ----------
  let pid = 0;
  try { const data = join(root, "unit", "data"), bin = join(root, "tools", "bin"); mkdirSync(data, { recursive: true }); mkdirSync(bin, { recursive: true });
    const node = Bun.which("node"), npm = Bun.which("npm"); if (!node || !npm) throw new Error("fixture requires host node/npm");
    symlinkSync(node, join(bin, "node"));
    // `npm -v` answers; `npm ci` records its pid in the env it is building and hangs there, as a slow install would
    writeFileSync(join(bin, "npm"), `#!/bin/sh\nif [ "$1" = "-v" ]; then exec '${npm}' "$@"; fi\necho $$ > npm.pid\nexec /bin/sleep 120\n`, { mode: 0o755 });
    const skills = new Skills(data, { list: () => [], get: () => null, sourceSkill: () => null } as any);
    skills.importFolder(skillFolder(join(root, "unit"), fx, { name: "slow-npm", python: false }), "captain");
    const pk = new SkillPackages({ dataDir: data, skills, path: bin, brew: false, uv: false, inUse: () => new Set(["slow-npm@v1"]) });
    pk.decide("slow-npm", 1, "approved", "captain", "test");
    const pidFile = () => { const envs = join(data, "envs"); if (!existsSync(envs)) return null; for (const d of readdirSync(envs)) { const f = join(envs, d, "node", "npm.pid"); if (existsSync(f) && readFileSync(f, "utf8").trim()) return f; } return null; };
    ok(await until(() => !!pidFile(), 20000), "the approved version's npm ci is running", JSON.stringify(pk.status("slow-npm", 1).reasons));
    pid = Number(readFileSync(pidFile() ?? "/dev/null", "utf8").trim());
    ok(pidAlive(pid), "and its process is alive before Studio stops", String(pid));
    const t0 = Date.now(); await pk.stop(); const took = Date.now() - t0;
    ok(took < 5000, "stop() returns once the prepare has ended, without waiting for the install", `${took} ms`);
    ok(!pidAlive(pid), "the prepare's process is gone when stop() returns", String(pid));
    const left = existsSync(join(data, "envs")) ? readdirSync(join(data, "envs")) : [];
    ok(left.length === 0, "no partial env and no package cache are left under data/envs", left.join(", "));
    ok(!existsSync(join(data, "skillpkg", "status", "slow-npm@v1.json")), "a prepare cut short by the stop records no result (the next start prepares it again)");
    const after = await pk.ensure("slow-npm", 1);
    await sleep(300);
    ok(after.state === "preparing" && !pidFile() && !(existsSync(join(data, "envs")) && readdirSync(join(data, "envs")).length), "a stopped service starts no new prepare", after.state); }
  catch (e) { ok(false, String((e as any)?.stack ?? e)); }
  finally { if (pid > 1 && pidAlive(pid)) try { process.kill(pid, "SIGKILL"); } catch {} } // this test's own stub, whatever the outcome

  // ---------- the real server: SIGTERM while the built-in baton's env is prepared, then nothing writes under data ----------
  { const dir = join(root, "server"), data = join(dir, "data"); for (const d of ["home", "data", "project"]) mkdirSync(join(dir, d), { recursive: true });
    const port = await freePort(), base = `http://127.0.0.1:${port}`;
    const app = spawn(process.execPath, ["src/server.ts"], { cwd: join(import.meta.dir, ".."), stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, CREW_DATA: data, CREW_PORT: String(port), CREW_SESSION_TOKEN: "prepare-shutdown", CREW_GH: "0", CREW_GH_NO_CLI: "1", CREW_CHAT_PROVIDER: "stub",
        CREW_RETRO_AUTO: "0", CREW_INSTALL_RUNNER: "mock", HOME: join(dir, "home"), CREW_MAIN_PROJECT: join(dir, "project") } });
    let log = ""; app.stdout!.on("data", (b) => { log += b; }); app.stderr!.on("data", (b) => { log += b; });
    const exited = new Promise((r) => app.once("exit", r));
    try {
      await waitUp(base, app);
      // Studio preapproves the built-in baton at start and prepares its Python env by itself (src/domain/review-explain.ts)
      const seen = await until(() => holders(join(data, "envs")).length > 0, 30000);
      ok(seen, "the server prepares the built-in baton's env at start (python -m venv / pip under data/envs)", log.slice(-1500));
      app.kill("SIGTERM"); await exited;
      const left = holders(data);
      ok(seen && left.length === 0, "once the server has exited, no process of its prepare is still running", left.join("\n"));
      const envs = join(data, "envs"), partial = existsSync(envs) ? readdirSync(envs).filter((d) => d.startsWith(".cache-") || !existsSync(join(envs, d, "env.json"))) : [];
      ok(partial.length === 0, "and nothing half-built is left under data/envs", partial.join(", "));
      let removed = true; try { rmSync(dir, { recursive: true }); } catch (e) { removed = false; ok(false, "the data folder is removed in one go", String(e)); }
      ok(removed, "the data folder is removed in one go"); }
    finally { if (app.exitCode === null && app.signalCode === null) { app.kill("SIGTERM"); await exited; } }
  }
  // ---------- every step takes the abort: a Homebrew install (not sandboxed, not roundExec) ends with Studio ----------
  { const prefix = join(root, "brew"), bin = join(prefix, "bin"), data = join(root, "brew-data"); mkdirSync(bin, { recursive: true }); mkdirSync(data, { recursive: true });
    writeFileSync(join(bin, "brew"), `#!/bin/sh\necho $$ > '${join(root, "brew.pid")}'\nexec /bin/sleep 120\n`, { mode: 0o755 });
    const stop = new AbortController(), t0 = Date.now();
    const got = resolveBin("fakebin", { dataDir: data, path: "/nonexistent", brew: join(bin, "brew"), recipes: [{ id: "fakebin", version: "1", bins: { fakebin: "bin/fakebin" }, sources: [], brew: "fakebin" }], signal: stop.signal });
    ok(await until(() => existsSync(join(root, "brew.pid")), 5000), "the brew install is running");
    stop.abort(); const r = await got, took = Date.now() - t0, bp = Number(readFileSync(join(root, "brew.pid"), "utf8").trim());
    ok(took < 5000 && r.state === "missing" && /stopped with Studio/.test(r.reason?.en ?? ""), "Studio's stop ends a brew install at once and says so", JSON.stringify([took, r]));
    ok(await until(() => !pidAlive(bp), 3000), "and the brew process is gone", String(bp)); }
  // ---------- a step that ends by itself lets go of Studio's stop signal ----------
  // the signal lives as long as Studio: an abort listener left on it would keep each finished step's closure (stdout, stderr)
  { const work = join(root, "listener"), tmp = join(root, "listener-tmp"); mkdirSync(work, { recursive: true });
    const stop = new AbortController(), sig = stop.signal, live = new Set<unknown>(); let added = 0;
    const add = sig.addEventListener.bind(sig), remove = sig.removeEventListener.bind(sig);
    sig.addEventListener = ((type: string, l: any, opt?: any) => { if (type === "abort") { added++; live.add(l); } return add(type, l, opt); }) as typeof sig.addEventListener;
    sig.removeEventListener = ((type: string, l: any, opt?: any) => { if (type === "abort") live.delete(l); return remove(type, l, opt); }) as typeof sig.removeEventListener;
    const r = await roundExec(["/bin/echo", "done"], { cwd: work, writes: [work], tmp, timeoutS: 20, signal: sig });
    ok(r.code === 0 && r.stdout.trim() === "done" && added === 1, "a step listens for Studio's stop while it runs", JSON.stringify({ r, added }));
    ok(live.size === 0, "and removes that listener once it has finished normally", `${live.size} left`); }
  // ---------- stop() is bounded: a prepare that never ends does not hold Studio's shutdown ----------
  { const data = join(root, "cap", "data"); mkdirSync(data, { recursive: true });
    const skills = new Skills(data, { list: () => [], get: () => null, sourceSkill: () => null } as any);
    const pk = new SkillPackages({ dataDir: data, skills, brew: false, uv: false });
    (pk as any).running.set("stuck@v1", new Promise(() => {}));
    const t0 = Date.now(); await pk.stop(300); const took = Date.now() - t0;
    ok(took >= 250 && took < 2000, "stop() with a prepare that never settles returns at its bound", `${took} ms`); }
} catch (e) {
  ok(false, String((e as any)?.stack ?? e));
} finally { fx.stop(); rmSync(root, { recursive: true, force: true }); }
end();
