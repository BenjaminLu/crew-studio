// The HTTP layer for Missions (src/missions.ts). Desktop reads need Studio's session; a phone cannot write.
//   GET  /api/missions            summaries + how much work is unfiled
//   POST /api/missions            create
//   GET  /api/missions/unfiled    the work that belongs to no active or paused Mission
//   GET  /api/missions/<id>       one Mission with its tasks, PRs (stage) and what waits on the captain
//   POST /api/missions/<id>[/done|/link|/materials|/asks|/room-default|/delete]
//   POST /api/missions/<id>/materials/<mid>/room   open the material's review room (src/mission-rooms.ts)
//   GET  /api/missions/rooms/<room>                the materials bound to a room
//   POST /api/missions/rooms/<room>/understood     the captain's "Got it", on or off
// A linked task or PR that Studio no longer knows is kept and shown with found:false. There are no cost fields.
import { homedir } from "node:os";
import { hasSession } from "./csrf";
import { readDocumentBody } from "./domain/review-doc";
import { ROOM_ID } from "./domain/review-room";
import { contentOf, createMaterialRooms, materialRow, openError, type MaterialRow, type RoomsPort } from "./mission-rooms";
import { MissionStore, materialsOfRoom, missionPending, missionSummary, prStage, unfiled, type CardRef, type Mission, type MissionStatus, type PrRow, type PrStage } from "./missions";

export type MissionDeps = { dataDir: string; session: string;
  runs: () => { id: string; title: string; status: string; workflow: string }[];
  openCards: () => CardRef[];
  prRows: () => (PrRow & { title: string; url: string; repo: string; number: number })[] | null;
  artifacts?: () => { id: string; title: string; url: string | null }[];
  /** the review room (null: not installed), the skill library, and a Library artifact as a document or the room it was saved from */
  rooms: () => RoomsPort | null; skills: () => { id: string; name: string }[]; artifactDoc: (id: string) => { room: string } | { name: string; base64: string } | null;
  /** what ~/ is in a file material (tests) */
  home?: string };
export type MissionPage = { mission: Mission; pending: ReturnType<typeof missionPending>; tasks: { id: string; title: string; status: string | null; found: boolean }[];
  prs: { id: string; title: string; url: string | null; stage: PrStage; found: boolean }[]; materials: MaterialRow[] };

class Bad extends Error {}
const str = (v: unknown, what: string) => { if (typeof v !== "string" || !v.trim()) throw new Bad(`${what} is required`); return v; };
const KINDS = ["link", "pr", "file", "artifact", "room", "note"];

function checkRef(kind: string, ref: string) {
  if (kind === "link") { let u: URL; try { u = new URL(ref); } catch { throw new Bad("a link must be an http(s) URL"); } if (u.protocol !== "http:" && u.protocol !== "https:") throw new Bad("a link must be an http(s) URL"); }
  else if (kind === "file") { if (!((ref.startsWith("/") && !ref.startsWith("//")) || ref.startsWith("~/"))) throw new Bad("a file must be an absolute path or start with ~/"); }
  else if (kind === "pr") { if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+#\d+$/.test(ref)) throw new Bad("a pull request is owner/repo#N"); }
  else if (kind === "note") { if (ref.length > 2000) throw new Bad("a note is at most 2000 characters"); }
  else if (!/^[A-Za-z0-9._:-]{1,120}$/.test(ref)) throw new Bad(`a ${kind} reference is an id of letters, digits and . _ : -`);
}

/** the Task Studio makes by itself to run a review room (src/domain/review-room.ts): the room's own, nothing to file */
const ROOM_HOST = /^review-room(-dir|-doc)?-host$/;
export function createMissionRoutes(d: MissionDeps) {
  const store = new MissionStore(d.dataDir);
  const rooms = createMaterialRooms({ store, dataDir: d.dataDir, home: d.home ?? homedir(), rooms: d.rooms, artifactDoc: d.artifactDoc });
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  const rowsNow = () => { try { return d.prRows(); } catch { return null; } };
  const key = (s: string) => s.toLowerCase();

  /** save false: a done item that reads live is shown ticked, and the Mission's file is left alone */
  const page = (m: Mission, save = true): MissionPage => {
    const runs = d.runs(), rows = rowsNow(), cards = d.openCards(), rr = d.rooms();
    const rowOf = (id: string) => rows?.find((r) => key(r.id) === key(id)) ?? null;
    // a PR that is live ticks its done item for good: PR watch drops merged rows after a while, the tick must stay
    const liveIds = m.done.filter((x) => !x.checked && x.evidence?.kind === "pr-live" && prStage(rowOf(x.evidence.pr)) === "live").map((x) => x.id);
    if (liveIds.length) {
      const shown = { ...m, done: m.done.map((x) => liveIds.includes(x.id) ? { ...x, checked: true } : x) };
      try { m = save ? store.update(m.id, (x) => { for (const it of x.done) if (liveIds.includes(it.id)) it.checked = true; }) : shown; } catch { m = shown; }
    }
    return { mission: m, pending: missionPending(m, cards),
      tasks: m.tasks.map((id) => { const r = runs.find((x) => key(x.id) === key(id)); return { id, title: r?.title ?? id, status: r?.status ?? null, found: !!r }; }),
      prs: m.prs.map((id) => { const r = rowOf(id); return { id, title: r?.title ?? id, url: r?.url ?? null, stage: prStage(r), found: !!r }; }),
      materials: m.materials.map((x) => materialRow(x, rr)) };
  };
  const unfiledNow = () => {
    const runs = d.runs(), rows = rowsNow() ?? [], cards = d.openCards();
    const u = unfiled(store.list(), runs, rows.map((r) => r.id), cards);
    return { tasks: runs.filter((r) => u.tasks.includes(r.id) && !ROOM_HOST.test(r.workflow)), prs: rows.filter((r) => u.prs.includes(r.id)), cards: cards.filter((c) => u.cards.includes(c.id)) };
  };

  function edit(m: Mission, sub: string, b: any) {
    if (sub === "") {
      if (b.title !== undefined) m.title = String(b.title);
      if (b.goal !== undefined) m.goal = String(b.goal);
      if (b.emoji !== undefined) m.emoji = b.emoji === null ? null : String(b.emoji);
      if (b.status !== undefined) m.status = b.status as MissionStatus;
    } else if (sub === "done") {
      if (typeof b.add === "string") {
        if (!b.add.trim()) throw new Bad("text is required");
        let n = m.done.length + 1; while (m.done.some((x) => x.id === `d${n}`)) n++;
        m.done.push({ id: `d${n}`, text: b.add, checked: false, evidence: null });
      } else {
        // a tick is set, never flipped: two stale tabs sending the same click agree instead of cancelling out
        if (b.set === undefined && b.remove === undefined && b.evidence === undefined) throw new Bad("add, set, remove or evidence");
        const id = b.set ?? b.remove ?? b.evidence?.id, it = m.done.find((x) => x.id === id);
        if (!it) throw new Bad("no such done item");
        if (b.set !== undefined) { if (typeof b.checked !== "boolean") throw new Bad("checked is true or false"); it.checked = b.checked; }
        else if (b.remove !== undefined) m.done = m.done.filter((x) => x !== it);
        else it.evidence = { kind: "pr-live", pr: str(b.evidence.pr, "pr") };
      }
    } else if (sub === "link") {
      if (b.kind !== "task" && b.kind !== "pr") throw new Bad("kind is task or pr");
      const ref = str(b.ref, "ref"), list = b.kind === "task" ? m.tasks : m.prs, at = list.findIndex((x) => key(x) === key(ref));
      if (b.on === true && at < 0) list.push(ref); else if (b.on === false && at >= 0) list.splice(at, 1); else if (typeof b.on !== "boolean") throw new Bad("on is true or false");
    } else if (sub === "materials") {
      if (b.add) {
        const kind = String(b.add.kind), ref = str(b.add.ref, "ref");
        if (!KINDS.includes(kind)) throw new Bad("unknown material kind");
        checkRef(kind, ref);
        let n = m.materials.length + 1; while (m.materials.some((x) => x?.id === `m${n}`) || rooms.idTaken(m.id, `m${n}`)) n++;
        m.materials.push({ id: `m${n}`, kind: kind as any, title: String(b.add.title || ref), ref, source: "manual", addedAt: new Date().toISOString() });
      } else if (typeof b.remove === "string") {
        if (!m.materials.some((x) => x.id === b.remove)) throw new Bad("no such material");
        m.materials = m.materials.filter((x) => x.id !== b.remove);
      } else throw new Bad("add or remove");
    } else if (sub === "room-default") {
      if (b.clear === true && Object.keys(b).length === 1) m.roomDefault = null;
      else {
        if (typeof b.skill !== "string" || (b.prompt !== undefined && typeof b.prompt !== "string")) throw new Bad("send {skill, prompt} or {clear: true}");
        if (!d.skills().some((s) => s.id === b.skill)) throw new Bad("Pick a skill from Studio's skill library (the Skills page) / 請從 Studio 的技能庫（技能頁）挑一個技能");
        m.roomDefault = { skill: b.skill, prompt: b.prompt ?? "" };
      }
    } else if (sub === "asks") {
      if (b.add) {
        let n = m.asks.length + 1; while (m.asks.some((x) => x.id === `a${n}`)) n++;
        m.asks.push({ id: `a${n}`, who: str(b.add.who, "who"), what: str(b.add.what, "what"), status: "open", answer: null, at: new Date().toISOString() });
      } else if (b.remove !== undefined) {
        if (!m.asks.some((x) => x.id === b.remove)) throw new Bad("no such ask");
        m.asks = m.asks.filter((x) => x.id !== b.remove);
      } else {
        const a = m.asks.find((x) => x.id === b.id);
        if (!a) throw new Bad("no such ask");
        if (b.status !== undefined) { if (!["open", "asked", "answered", "confirmed"].includes(b.status)) throw new Bad("unknown ask status"); a.status = b.status; }
        if (b.answer !== undefined) a.answer = b.answer === null ? null : String(b.answer);
      }
    }
  }

  /** /api/missions/rooms/<room>[/understood] */
  async function ofRoom(req: Request, room: string, sub: string, write: boolean): Promise<Response | null> {
    if (write !== (sub === "understood") || (sub && sub !== "understood")) return null;
    if (!ROOM_ID.test(room)) return json({ error: "no such review room", code: "notFound" }, 404);
    if (!write) return json({ missions: materialsOfRoom(store.list(), room).map(({ mission: m, material: x }) => ({ id: m.id, title: m.title, emoji: m.emoji, material: { id: x.id, title: x.title, understood: x.understood ?? null } })) });
    const b: any = await req.json().catch(() => null);
    if (typeof b?.on !== "boolean") throw new Bad("on is true or false");
    let materials = 0;
    try { materials = rooms.understood(room, b.on); }
    catch (e: any) { console.error(`"Got it" could not be saved: ${e?.stack ?? e}`); return json({ error: "Studio could not save the Mission's file / Studio 沒有存到任務目標的檔案", code: "failed" }, 500); }
    return materials ? json({ materials }) : json({ error: "no material has this review room", code: "notFound" }, 404);
  }
  async function openRoom(req: Request, id: string, material: string): Promise<Response> {
    const r = await readDocumentBody(req); if ("refused" in r) return json(r.refused, r.status);
    try { return json(await rooms.open(id, material, contentOf(r.body))); }
    // what was sent being too large is 413, as POST /api/review-room/open-doc answers; a file on this Mac is the material's own fault: 400
    catch (e) { const { status, ...x } = openError(e); return json(x, x.code === "too_large" && Object.keys(r.body ?? {}).length ? 413 : status); }
  }

  return { store,
    /** what GET /api/missions/<id> answers, without saving a done tick; null: no such Mission */
    read(id: string): MissionPage | null { const m = store.get(id); return m ? page(m, false) : null; },
    async handle(req: Request, url: URL, who: { kind: string }, writing: boolean): Promise<Response | null> {
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "api" || parts[1] !== "missions" || parts.length > 6) return null;
    const id = parts[2], sub = parts[3] ?? "";
    const write = req.method === "POST", opens = write && parts.length === 6 && sub === "materials" && parts[5] === "room", inRooms = id === "rooms" && !!parts[3] && parts.length <= 5;
    if (!opens && !inRooms && (parts.length > 4 || !["", "done", "link", "materials", "asks", "room-default", "delete"].includes(sub))) return null;
    if (!write && req.method !== "GET") return null;
    if (write) { if (who.kind !== "desktop") return json({ error: "do this on the Mac", code: "desktopOnly" }, 403); }
    else if (who.kind === "desktop" && !hasSession(req, d.session)) return json({ error: "open Studio with its session link", code: "session" }, 401);
    try {
      if (inRooms) return await ofRoom(req, parts[3], parts[4] ?? "", write);
      if (id === "rooms") return null;
      if (opens) return await openRoom(req, id, parts[4]);
      if (!id) {
        if (!write) {
          const missions = store.list(), runs = d.runs(), cards = d.openCards(), u = unfiledNow();
          return json({ missions: missions.map((m) => missionSummary(m, cards, runs)), unfiled: { tasks: u.tasks.length, prs: u.prs.length, cards: u.cards.length } });
        }
        const b: any = await req.json().catch(() => null);
        if (!b || typeof b !== "object") throw new Bad("send a JSON object");
        const done = Array.isArray(b.done) ? b.done.filter((x: unknown) => typeof x === "string" && x.trim()) : [];
        try { return json(store.create({ title: String(b.title ?? ""), goal: b.goal === undefined ? undefined : String(b.goal), done, emoji: b.emoji ? String(b.emoji) : undefined }), 201); }
        catch (e: any) { throw new Bad(e.message); }
      }
      if (id === "unfiled" && !write && !sub) return json(unfiledNow());
      if (id === "unfiled") return null;
      const m = store.get(id);
      if (!m) return json({ error: "no such mission", code: "notFound" }, 404);
      if (!write) return sub ? null : json(page(m));
      if (sub === "delete") { store.remove(id); return json({ ok: true }); }
      const b: any = await req.json().catch(() => null);
      if (!b || typeof b !== "object") throw new Bad("send a JSON object");
      try { return json(store.update(id, (x) => edit(x, sub, b))); }
      catch (e: any) { if (e instanceof Bad) throw e; if (/^no such mission/.test(e.message)) return json({ error: e.message, code: "notFound" }, 404); throw new Bad(e.message); }
    } catch (e: any) {
      if (e instanceof Bad) return json({ error: e.message }, 400);
      return json({ error: "could not read missions" }, 500);
    }
  } };
}
