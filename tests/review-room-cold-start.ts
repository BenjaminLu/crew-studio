import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// A review room just after Studio starts, through the runtime's real routes: no vendor has been asked yet what it runs, one
// may be slow and one may fail. Offline: probes and the tutor are this test's own.
import { join } from "node:path";
import { createRuntime } from "../src/runtime/index";
import { installCode } from "../src/domain/code";
import { probeWithin, unreadRow } from "../src/providers/vendor-probes";
import { harness, sleep, suite, until } from "./rt-harness";
const { ok, end } = suite("review-room-cold-start");

// ---------- one vendor's probe ----------
ok(JSON.stringify(await probeWithin(async () => 7, 1000)) === '{"value":7}' && JSON.stringify(await probeWithin(async () => 7)) === '{"value":7}', "a probe that answers is its answer");
ok("unread" in await probeWithin(() => new Promise(() => {}), 20) && "unread" in await probeWithin(async () => { throw new Error("down"); }, 1000) && "unread" in await probeWithin(() => { throw new Error("down"); }, 1000), "one too slow for the page, or that fails, is unread");
ok(await probeWithin(async () => { throw new Error("down"); }).then(() => false, (e) => e.message === "down"), "a run that waits for every vendor still hears the error");

const H = await harness([]), sent: any[] = [];
const row = (provider: string, expires = Date.now() + 60_000) => ({ provider, support: "supported" as const, auth: "verified", quota: "available", expires, models: [{ id: `${provider}-model`, efforts: ["low"] }] });
let asked: any[] = [], codex: () => Promise<any> = async () => row("codex"), cursor: () => Promise<any> = async () => row("cursor");
/** as src/server.ts composes them: each vendor's row, or its unread row */
const facts = async (o?: any) => { asked.push(o); const w = o?.within && Math.min(o.within, 60);
  return Promise.all([["codex", codex], ["cursor", cursor]].map(async ([id, f]: any) => { const r: any = await probeWithin(f, w); return "unread" in r ? unreadRow(id, r.unread) : r.value; })); };
const boot = (f: any) => createRuntime({ dataDir: H.data, agents: H.agents, provider: H.engine.deps.provider, defaultProvider: () => ({ provider: "codex", model: "codex-model" }), log: H.engine.deps.log, send: (t: string, d: unknown) => sent.push([t, d]), fmRoot: join(import.meta.dir, ".."), protectedRoots: [], studioUrl: () => H.toolUrl, staffingFacts: f,
  install: [(engine: any, c: any) => { installCode(engine, { dataDir: c.dataDir, projects: c.projects }); }] } as any);
const caller = (rt: any) => async (path: string, body?: unknown, kind = "desktop") => { const url = new URL(`http://fixture${path}`);
  const r = await rt.handle(new Request(url, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), url, { kind } as any, body !== undefined); return { status: r!.status, body: await r!.json() as any }; };
const doc = async (call: any, name: string) => (await call("/api/review-room/open-doc", { title: name, text: `# ${name}\n\nA plan.\n` })).body.id as string;
const told = (id: string) => sent.filter(([t, d]) => t === "review-room" && d.card === id && d.run === null).length;
const runtimes: any[] = [];
try {
  // ---------- the page asks what its tutor is before anything read the models ----------
  { const rt = boot(facts), call = caller(rt); runtimes.push(rt); const id = await doc(call, "First plan"); sent.length = 0; asked = [];
    const v = await call(`/api/review-room/${id}`); ok(v.status === 200 && v.body.offer?.code === "no_tutor", "a room shown at once after a start is not held up by the vendors", JSON.stringify(v.body.offer));
    ok(await until(() => told(id) === 1, 3000) && (await call(`/api/review-room/${id}`)).body.offer?.provider === "codex", "once they are read the room is told, and has its tutor", JSON.stringify(sent));
    await call(`/api/review-room/${id}`); await sleep(100); ok(told(id) === 1 && asked.length === 1, "and reads them no more by being shown", JSON.stringify([told(id), asked.length]));
    const before = asked.length, p = await call(`/api/review-room/${id}/explain/attach`, { name: "a.png", base64: "AAAA" }, "phone"); ok(p.status === 403 && p.body.code === "desktopOnly" && asked.length === before, "a phone may not attach a picture to a question", JSON.stringify(p)); }
  // ---------- one vendor is slow, one fails ----------
  { codex = () => new Promise(() => {}); asked = []; const rt = boot(facts), call = caller(rt); runtimes.push(rt); const id = await doc(call, "Second plan"), t0 = Date.now();
    const o = await call(`/api/review-room/${id}/explain/offer?skill=studio-baton`);
    ok(o.body.provider === "cursor" && Date.now() - t0 < 3000 && asked[0]?.within > 0, "an offer waits for the first reading, and one vendor that never answers leaves the others", JSON.stringify(o.body).slice(0, 200));
    codex = async () => row("codex"); await rt.engine.deps.refreshUsable(); codex = async () => { throw new Error("down"); };
    const u: any = await rt.engine.deps.refreshUsable({ within: 1000 }); ok(u.some((x: any) => x.provider === "codex" && x.runnable), "a vendor that fails this time keeps what was last read of it", JSON.stringify(u)); }
  // ---------- nothing answers at all ----------
  { const rt = boot(() => new Promise(() => {})); runtimes.push(rt); const t0 = Date.now(); ok(await rt.engine.deps.refreshUsable({ within: 50 }) === null && Date.now() - t0 < 3000, "a reading that hangs never holds the page", String(Date.now() - t0)); }
  { const rt = boot(async () => { throw new Error("down"); }); runtimes.push(rt); const call = caller(rt), id = await doc(call, "Third plan"), o = await call(`/api/review-room/${id}/explain/offer?skill=studio-baton`); ok(o.body.code === "no_tutor", "a reading that fails is a room with no tutor yet, said as one", JSON.stringify(o)); }
} catch (e: any) { ok(false, "cold start", String(e?.stack ?? e)); }
finally { H.stop(); }
end();
