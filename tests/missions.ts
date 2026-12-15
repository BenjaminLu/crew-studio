import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// The Mission store and the pure views the pages read.          bun tests/missions.ts
import { existsSync, mkdtempSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MissionStore, materialsOfRoom, missionPending, missionSummary, prStage, unfiled, type CardRef, type Mission } from "../src/missions";
import { createMissionRoutes } from "../src/mission-routes";
import { suite } from "./rt-harness";
const { ok, end } = suite("missions");

const dir = mkdtempSync(join(tmpdir(), "crew-missions-"));
const S = new MissionStore(dir);
const a = S.create({ title: "Payments migration", goal: "Move to the new ledger", done: ["Ledger live", "Old path removed"] });
ok(a.id === "M-01", "first id is M-01", a.id);
ok(S.create({ title: "Docs refresh" }).id === "M-02", "second id is M-02");
ok(a.status === "active", "new mission is active");
ok(a.done.map((d) => d.id).join() === "d1,d2" && a.done.every((d) => !d.checked && d.evidence === null), "done items get d1, d2");
let err = ""; try { S.create({ title: "  " }); } catch (e: any) { err = e.message; }
ok(err === "title is required", "blank title throws", err);
ok(S.create({ title: "x".repeat(500) }).title.length === 120, "title capped at 120");
ok(new MissionStore(dir).create({ title: "after reopen" }).id === "M-04", "ids continue on a fresh instance");

const ask = (id: string, who: string) => ({ id, who, what: "q", status: "open" as const, answer: null, at: "t" });
S.update("M-01", (m) => { m.asks.push(ask("a1", "alice")); });
S.update("M-01", (m) => { m.asks.push(ask("a2", "bob")); });
ok(S.get("M-01")!.asks.map((x) => x.id).join() === "a1,a2", "back-to-back updates both land");
const A = new MissionStore(dir), B = new MissionStore(dir);
A.update("M-02", (m) => { m.asks.push(ask("a1", "alice")); });
const r = B.update("M-02", (m) => { m.asks.push(ask("a2", "bob")); });
ok(r.asks.length === 2 && r.asks[0].id === "a1", "a second instance's update sees the first's change");
const before = S.get("M-01")!;
err = ""; try { S.update("M-01", (m) => { (m as any).status = "weird"; }); } catch (e: any) { err = e.message; }
ok(err !== "" && S.get("M-01")!.status === "active", "unknown status refused, file unchanged", err);
S.update("M-01", (m) => { m.goal = "g".repeat(900); });
ok(S.get("M-01")!.goal.length === 400, "goal capped at 400");
ok(S.get("M-01")!.updatedAt >= before.updatedAt, "updatedAt bumped");
err = ""; try { S.update("M-99", () => {}); } catch (e: any) { err = e.message; }
ok(err !== "", "update of a missing mission throws");

writeFileSync(join(dir, "missions", "M-77.json"), "{");
const L = S.list();
ok(L.length === 4 && !L.some((m) => m.id === "M-77"), "corrupt file skipped", String(L.length));
S.update("M-02", (m) => { m.status = "done"; });
S.update("M-04", (m) => { m.status = "paused"; });
ok(S.list().map((m) => m.status).join() === "active,active,paused,done", "list sorted active, paused, done", S.list().map((m) => m.status).join());

const other = join(dir, "keep.txt"); writeFileSync(other, "x");
ok(S.remove("M-01") === true && S.get("M-01") === null, "remove deletes the mission");
ok(existsSync(other) && existsSync(join(dir, "missions", "M-02.json")), "remove touches nothing else");
ok(S.remove("M-01") === false, "removing twice is false");

const row = (o: any) => ({ id: "acme/api#12", open: false, merged: false, next: null, envs: [], ...o });
ok(prStage(null) === "unknown", "prStage null");
ok(prStage(row({ open: true, next: "approve" })) === "review", "approve is review");
ok(prStage(row({ open: true, next: "fix" })) === "fix", "fix is fix");
for (const k of ["hold", "dependency", "deploy", "nudge", "test", "push"]) ok(prStage(row({ open: true, next: k })) === "review", `${k} is review`);
ok(prStage(row({ merged: true, live: true, envs: [] })) === "live", "merged with PR watch's live verdict is live");
ok(prStage(row({ merged: true, live: false, envs: [{ name: "prod", production: true, on: true }] })) === "live", "live:false falls back to the envs rule");
ok(prStage(row({ open: true, next: "merge" })) === "merge", "merge is merge");
ok(prStage(row({ open: true, next: null })) === "review", "open with no next is review");
ok(prStage(row({ merged: true, envs: [{ name: "prod", production: true, on: false }] })) === "rolling", "merged, prod off is rolling");
ok(prStage(row({ merged: true, envs: [{ name: "prod", production: true, on: true }] })) === "live", "merged, prod on is live");
ok(prStage(row({ merged: true, envs: [] })) === "rolling", "merged with no prod env is rolling");
ok(prStage(row({})) === "closed", "closed");

const card = (id: string, run: string): CardRef => ({ id, run, kind: "k", title: { en: "t", "zh-TW": "t" } });
const mk = (o: Partial<Mission>): Mission => ({ schema: 1, id: "M-1", title: "t", goal: "", status: "active", emoji: null, done: [], materials: [], tasks: [], prs: [], asks: [], createdAt: "t", updatedAt: "t", ...o });
const m1 = mk({ tasks: ["r1", "r2"], done: [{ id: "d1", text: "a", checked: true, evidence: null }, { id: "d2", text: "b", checked: false, evidence: null }],
  asks: [{ ...ask("a1", "x"), status: "answered" }, { ...ask("a2", "y"), status: "confirmed" }] });
const cards = [card("c1", "r1"), card("c2", "r9")];
const p = missionPending(m1, cards);
ok(p.cards.length === 1 && p.cards[0].id === "c1", "pending cards are the mission's runs'");
ok(p.answers.length === 1 && p.answers[0].id === "a1", "answered asks pending, confirmed not");
const sum = missionSummary(m1, cards, [{ id: "r1", status: "running" }, { id: "r2", status: "done" }, { id: "r9", status: "running" }]);
ok(sum.done.checked === 1 && sum.done.total === 2, "summary done counts");
ok(sum.running === 1, "running counts only the mission's runs");
ok(sum.pending === 2, "pending = cards + answered asks");

const missions = [mk({ id: "M-1", status: "active", tasks: ["r1"] }), mk({ id: "M-2", status: "done", tasks: ["r2"], prs: ["acme/api#1"] }), mk({ id: "M-3", status: "paused", prs: ["acme/api#2"] })];
const u = unfiled(missions, [{ id: "r1" }, { id: "r2" }, { id: "r3" }], ["acme/api#1", "acme/api#2", "acme/api#3"], [card("c1", "r1"), card("c2", "r2")]);
ok(u.tasks.join() === "r2,r3", "unfiled tasks: not in active/paused", u.tasks.join());
ok(u.prs.join() === "acme/api#1,acme/api#3", "unfiled prs: paused mission's is filed", u.prs.join());
ok(u.cards.join() === "c2", "unfiled cards: run in a mission is filed", u.cards.join());
{ // a reference matches whatever its case, as the page and the link route match it
  const ci = unfiled([mk({ id: "M-1", tasks: ["r-001"], prs: ["Acme/API#7"] })], [{ id: "R-001" }, { id: "R-002" }], ["acme/api#7", "acme/api#8"], [card("c1", "R-001")]);
  ok(ci.tasks.join() === "R-002" && ci.prs.join() === "acme/api#8" && ci.cards.join() === "", "unfiled matches Task and PR ids case-insensitively", JSON.stringify(ci));
  const cm = mk({ tasks: ["r-001"] });
  ok(missionPending(cm, [card("c1", "R-001")]).cards.length === 1 && missionSummary(cm, [], [{ id: "R-001", status: "running" }]).running === 1, "pending and running match Task ids case-insensitively"); }
// carried-over store fixes: a hand-edited file of the wrong shape is skipped; ids are validated before the lock
for (const [id, bad] of [["M-81", { done: "x" }], ["M-82", { materials: {} }], ["M-83", { tasks: null }], ["M-84", { prs: 1 }], ["M-85", { asks: "a" }], ["M-86", { title: 5 }]] as const) {
  writeFileSync(join(dir, "missions", `${id}.json`), JSON.stringify({ ...mk({ id }), ...bad }));
  ok(S.get(id) === null && !S.list().some((m) => m.id === id), `${id}: wrong-shaped file is skipped`);
}
err = ""; try { S.update("../x", () => {}); } catch (e: any) { err = e.message; }
ok(err !== "", "update with a path-like id throws", err);
ok(S.remove("../x") === false, "remove with a path-like id is false");

// routes
const SESSION = "sess-token";
const rdir = mkdtempSync(join(tmpdir(), "crew-mroutes-"));
let prs: any[] | null = [{ id: "acme/api#12", open: false, merged: true, next: null, title: "Ledger", url: "https://example.com/pr/12", repo: "acme/api", number: 12, envs: [{ name: "prod", on: true, production: true }] }];
const R = createMissionRoutes({ dataDir: rdir, session: SESSION,
  runs: () => [{ id: "R-001", title: "Port ledger", status: "running", workflow: "w" }, { id: "R-002", title: "Docs", status: "succeeded", workflow: "w" }],
  openCards: () => [card("c1", "R-001")], prRows: () => prs, rooms: () => null, skills: () => [], artifactDoc: () => null });
const bodies: string[] = [];
const call = async (method: string, path: string, body?: unknown, o: { session?: boolean; kind?: string } = {}) => {
  const headers: Record<string, string> = { origin: "http://127.0.0.1" };
  if (o.session !== false) headers["x-crew-session"] = SESSION;
  if (body !== undefined) headers["content-type"] = "application/json";
  const req = new Request("http://127.0.0.1" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await R.handle(req, new URL(req.url), { kind: o.kind ?? "desktop" }, method !== "GET");
  if (!res) return { status: 0, j: null as any };
  const t = await res.text(); bodies.push(t);
  return { status: res.status, j: JSON.parse(t) };
};
ok((await call("GET", "/api/missions", undefined, { session: false })).status === 401, "no session is 401");
ok((await call("GET", "/api/elsewhere")).status === 0, "other paths are null");
let g = await call("GET", "/api/missions");
ok(g.status === 200 && g.j.missions.length === 0 && JSON.stringify(g.j.unfiled) === JSON.stringify({ tasks: 2, prs: 1, cards: 1 }), "empty overview", JSON.stringify(g.j));
let c = await call("POST", "/api/missions", { title: "Payments migration", goal: "g", done: ["Ledger live"] });
ok(c.status === 201 && c.j.id === "M-01", "create is 201", JSON.stringify(c.j));
ok((await call("POST", "/api/missions", { title: " " })).status === 400, "blank title is 400");
g = await call("GET", "/api/missions/M-01");
ok(g.status === 200 && g.j.tasks.length === 0 && g.j.mission.id === "M-01", "page of a new mission");
ok((await call("POST", "/api/missions/M-01/link", { kind: "task", ref: "R-001", on: true })).status === 200, "link task");
g = await call("GET", "/api/missions");
ok(g.j.unfiled.tasks === 1 && g.j.missions[0].running === 1, "link takes the task out of unfiled", JSON.stringify(g.j));
g = await call("GET", "/api/missions/M-01");
ok(g.j.tasks[0].found === true && g.j.tasks[0].title === "Port ledger" && g.j.pending.cards.length === 1, "task found, card pending");
ok((await call("POST", "/api/missions/M-01/link", { kind: "task", ref: "R-999", on: true })).status === 200, "link a task not in runs()");
g = await call("GET", "/api/missions/M-01");
ok(g.j.tasks.find((t: any) => t.id === "R-999").found === false, "missing task found:false");
ok((await call("POST", "/api/missions/M-01/link", { kind: "pr", ref: "acme/api#12", on: true })).status === 200, "link pr");
ok((await call("POST", "/api/missions/M-01/link", { kind: "nope", ref: "x", on: true })).status === 400, "bad link kind is 400");
g = await call("GET", "/api/missions/M-01");
ok(g.j.prs[0].stage === "live" && g.j.prs[0].found === true, "pr stage live", JSON.stringify(g.j.prs));
prs = null;
g = await call("GET", "/api/missions/M-01");
ok(g.j.prs[0].stage === "unknown" && g.j.prs[0].found === false, "prRows null is unknown", JSON.stringify(g.j.prs));
prs = [{ id: "acme/api#12", open: false, merged: true, next: null, title: "Ledger", url: "u", repo: "acme/api", number: 12, envs: [{ name: "prod", on: true, production: true }] }];
ok((await call("POST", "/api/missions/M-01/done", { evidence: { id: "d1", pr: "acme/api#12" } })).status === 200, "set evidence");
g = await call("GET", "/api/missions/M-01");
ok(g.j.mission.done[0].checked === true && S0().done[0].checked === true, "pr-live evidence reports checked and persists it");
function S0() { return new MissionStore(rdir).get("M-01")!; }
let t = await call("POST", "/api/missions/M-01/done", { set: "d1", checked: false });
ok(t.status === 200 && t.j.done[0].checked === false, "set checked:false clears the persisted tick");
t = await call("POST", "/api/missions/M-01/done", { set: "d1", checked: false });
ok(t.status === 200 && t.j.done[0].checked === false, "the same set twice (two stale tabs) stays cleared, never flips back");
t = await call("POST", "/api/missions/M-01/done", { set: "d1", checked: true });
ok(t.j.done[0].checked === true, "set checked:true ticks it");
ok((await call("POST", "/api/missions/M-01/done", { set: "d1" })).status === 400, "set without a boolean checked is 400");
ok((await call("POST", "/api/missions/M-01/done", { toggle: "d1" })).status === 400 && S0().done[0].checked === true, "toggle is gone: 400, the tick unchanged");
t = await call("POST", "/api/missions/M-01/done", { add: "Old path removed" });
ok(t.j.done.length === 2, "add done item");
t = await call("POST", "/api/missions/M-01/done", { remove: "d2" });
ok(t.j.done.length === 1, "remove done item");
ok((await call("POST", "/api/missions/M-01/materials", { add: { kind: "link", title: "x", ref: "javascript:alert(1)" } })).status === 400, "javascript: ref is 400");
ok((await call("POST", "/api/missions/M-01/materials", { add: { kind: "file", title: "x", ref: "rel/path" } })).status === 400, "relative file ref is 400");
t = await call("POST", "/api/missions/M-01/materials", { add: { kind: "link", title: "Spec", ref: "https://example.com/doc" } });
ok(t.status === 200 && t.j.materials.length === 1, "https link ok");
t = await call("POST", "/api/missions/M-01/materials", { remove: t.j.materials[0].id });
ok(t.j.materials.length === 0, "remove material");
t = await call("POST", "/api/missions/M-01/asks", { add: { who: "alice", what: "Is the ledger ready?" } });
ok(t.status === 200 && t.j.asks.length === 1, "add ask");
t = await call("POST", "/api/missions/M-01/asks", { id: t.j.asks[0].id, status: "answered", answer: "yes" });
ok(t.j.asks[0].status === "answered" && t.j.asks[0].answer === "yes", "answer ask");
g = await call("GET", "/api/missions/M-01");
ok(g.j.pending.answers.length === 1, "answered ask is pending");
t = await call("POST", "/api/missions/M-01/asks", { add: { who: "bob", what: "typo" } });
const typo = t.j.asks[1].id;
t = await call("POST", "/api/missions/M-01/asks", { remove: typo });
ok(t.status === 200 && t.j.asks.length === 1 && !t.j.asks.some((x: any) => x.id === typo), "remove an ask");
ok((await call("POST", "/api/missions/M-01/asks", { remove: typo })).status === 400, "removing an unknown ask is 400");
t = await call("POST", "/api/missions/M-01", { title: "Payments v2", status: "paused" });
ok(t.j.title === "Payments v2" && t.j.status === "paused", "update fields");
ok((await call("POST", "/api/missions/M-01", { status: "weird" })).status === 400, "bad status is 400");
g = await call("GET", "/api/missions/unfiled");
ok(g.status === 200 && g.j.tasks.length === 1 && g.j.tasks[0].id === "R-002" && g.j.cards.length === 0, "unfiled body", JSON.stringify(g.j));
ok((await call("POST", "/api/missions/M-01", { title: "x" }, { kind: "phone" })).status === 403, "phone write is 403");
ok((await call("POST", "/api/missions/M-01", { title: "x" }, { kind: "phone" })).j.code === "desktopOnly", "desktopOnly code");
ok((await call("GET", "/api/missions/M-77")).status === 404, "unknown id is 404");
ok((await call("POST", "/api/missions/M-77/done", { add: "x" })).status === 404, "write to unknown id is 404");
prs = null;
ok((await call("GET", "/api/missions/M-01")).j.mission.done[0].checked === true, "tick survives PR watch dropping the row");
for (const [kind, ref] of [["link", "data:text/html,x"], ["file", "javascript:alert(1)"], ["file", "//host/x"], ["pr", "javascript:alert(1)"], ["pr", "acme/api"], ["artifact", "javascript:alert(1)"], ["room", "a b"], ["artifact", "x".repeat(121)]])
  ok((await call("POST", "/api/missions/M-01/materials", { add: { kind, title: "t", ref } })).status === 400, `${kind} ref ${ref.slice(0, 20)} is 400`);
for (const [kind, ref] of [["file", "~/notes.md"], ["file", "/tmp/x"], ["pr", "acme/api#12"], ["artifact", "A-12"], ["room", "room:abc_1"]])
  ok((await call("POST", "/api/missions/M-01/materials", { add: { kind, title: "t", ref } })).status === 200, `${kind} ref ${ref} is 200`);
ok((await call("POST", "/api/missions/M-01/link", { kind: "task", ref: "R".repeat(201), on: true })).status === 400, "over-long ref is 400");
ok((await call("POST", "/api/missions/M-01/done", { evidence: { id: "d1", pr: "a".repeat(201) } })).status === 400, "over-long evidence pr is 400");
{ let n = 0, last = 200; for (let i = 0; i < 205 && last === 200; i++) { last = (await call("POST", "/api/missions/M-01/link", { kind: "pr", ref: `acme/api#${i + 100}`, on: true })).status; n++; }
  ok(last === 400 && n > 150 && n <= 201, "prs list is capped at 200", `${n} ${last}`); }
prRows_throws: { const T = createMissionRoutes({ dataDir: rdir, session: SESSION, runs: () => [], openCards: () => [], prRows: () => { throw new Error("boom"); }, rooms: () => null, skills: () => [], artifactDoc: () => null });
  const rq = new Request("http://127.0.0.1/api/missions", { headers: { "x-crew-session": SESSION } });
  const rs = await T.handle(rq, new URL(rq.url), { kind: "desktop" }, false);
  const rq2 = new Request("http://127.0.0.1/api/missions/M-01", { headers: { "x-crew-session": SESSION } });
  const rs2 = await T.handle(rq2, new URL(rq2.url), { kind: "desktop" }, false);
  const j2: any = await rs2!.json();
  ok(rs!.status === 200 && rs2!.status === 200 && j2.prs[0].stage === "unknown", "a throwing prRows never 500s", String(rs2!.status)); }
room_hosts: { const hosts = ["review-room-host", "review-room-dir-host", "review-room-doc-host"].map((workflow, i) => ({ id: `R-10${i}`, title: "Review room host", status: "succeeded", workflow }));
  const H = createMissionRoutes({ dataDir: mkdtempSync(join(tmpdir(), "crew-mhosts-")), session: SESSION, runs: () => [...hosts, { id: "R-200", title: "Docs", status: "running", workflow: "documents" }],
    openCards: () => [card("c9", "R-102")], prRows: () => null, rooms: () => null, skills: () => [], artifactDoc: () => null });
  const read = async (path: string): Promise<any> => { const rq = new Request(`http://127.0.0.1${path}`, { headers: { "x-crew-session": SESSION } }); return (await H.handle(rq, new URL(rq.url), { kind: "desktop" }, false))!.json(); };
  const o = await read("/api/missions"), l = await read("/api/missions/unfiled");
  ok(o.unfiled.tasks === 1 && l.tasks.map((x: any) => x.id).join() === "R-200", "the Task Studio makes to host a review room is not the captain's work: never unfiled", JSON.stringify([o.unfiled, l.tasks]));
  ok(o.unfiled.cards === 1 && l.cards.length === 1, "a card that waits on the captain is listed whatever Task it is on", JSON.stringify(l.cards)); }
for (const [ref, st] of [["a note, any text: javascript:x # !", 200], ["", 400], ["n".repeat(2001), 400]] as const)
  ok((await call("POST", "/api/missions/M-01/materials", { add: { kind: "note", title: "t", ref } })).status === st, `note text of ${ref.length} chars is ${st}`);
ok((await call("POST", "/api/missions/M-01/delete", {})).j.ok === true && (await call("GET", "/api/missions/M-01")).status === 404, "delete");
ok(!bodies.some((b) => /\bcost\b|\busd\b|price|token_?count/i.test(b)), "no cost fields in any payload");
// Mission data for rooms
{
const old = S.create({ title: "Old file" });
ok(S.get(old.id)!.roomDefault === undefined && S.list().some((m) => m.id === old.id), "a Mission without the new fields still reads");
S.update(old.id, (m) => { m.roomDefault = { skill: "baton", prompt: "p".repeat(3000) };
  m.materials.push({ id: "m1", kind: "note", title: "F3 duplicate submit", ref: "n".repeat(3000), source: "manual", addedAt: "t", room: "DOC-0123456789ab", understood: { at: "t", head: "h" } }); });
const g = S.get(old.id)!;
ok(g.roomDefault!.prompt.length === 2000 && g.materials[0].ref.length === 2000, "the default's instructions and a note are capped at 2000");
ok(materialsOfRoom(S.list(), "DOC-0123456789ab").map((x) => x.material.id).join() === "m1", "a room finds its materials");
ok(materialsOfRoom(S.list(), "doc-0123456789ab").length === 0, "room ids compare exactly");
let e2 = ""; try { S.update(old.id, (m) => { m.roomDefault = { skill: "../x", prompt: "" }; }); } catch (e: any) { e2 = e.message; }
ok(e2 === "unknown skill id", "a malformed skill id is refused", e2);
S.update(old.id, (m) => { m.roomDefault = null; m.materials[0].room = null; });
ok(S.get(old.id)!.roomDefault === null && S.get(old.id)!.materials[0].room === null, "null clears the default and the room");
e2 = ""; try { S.update(old.id, (m) => { m.materials[0].room = "r".repeat(121); }); } catch (e: any) { e2 = e.message; }
ok(e2 !== "", "a room id over 120 characters is refused", e2);
const keep = S.create({ title: "Untouched" });
ok(!("roomDefault" in JSON.parse(require("node:fs").readFileSync(join(dir, "missions", `${keep.id}.json`), "utf8"))), "a Mission file is not given fields it never had");
// a value of the wrong shape in a file reads as absent: the rest of the material stays, and reading rewrites nothing
const f = join(dir, "missions", "M-90.json"), mat = (o: any) => ({ id: "m1", kind: "note", title: "F3", ref: "text", source: "manual", addedAt: "t", ...o });
for (const bad of [{ understood: "yes" }, { understood: { at: 5, head: null } }, { understood: { at: "t" } }, { understood: ["t"] }, { room: 7 }, { room: "../../x" }, { room: "" }, { room: "r".repeat(500) }]) {
  const bytes = JSON.stringify(mk({ id: "M-90", materials: [mat({ ...bad }), mat({ id: "m2", room: "DOC-0123456789ab", understood: { at: "t", head: null } })] })); writeFileSync(f, bytes);
  const k = Object.keys(bad)[0], got = S.get("M-90")!;
  ok(!(k in got.materials[0]) && got.materials[0].ref === "text" && got.materials[1].room === "DOC-0123456789ab" && got.materials[1].understood!.at === "t" && require("node:fs").readFileSync(f, "utf8") === bytes, `${JSON.stringify(bad).slice(0, 50)} reads as absent`, JSON.stringify(got.materials[0]));
}
for (const bad of [{ skill: 5, prompt: "" }, { skill: "baton" }, "baton"]) { writeFileSync(f, JSON.stringify(mk({ id: "M-90", roomDefault: bad as any }))); ok(S.get("M-90")!.roomDefault === undefined && S.update("M-90", (m) => { m.goal = "g"; }).goal === "g", `a room default ${JSON.stringify(bad)} reads as absent and blocks no write`); }
writeFileSync(f, JSON.stringify(mk({ id: "M-90", materials: [null as any] }))); ok(materialsOfRoom(S.list(), "DOC-0123456789ab").every((x) => x.mission.id !== "M-90"), "an empty entry in a hand-edited file trips nothing");
}

end();
