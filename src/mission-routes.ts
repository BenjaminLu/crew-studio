// The HTTP layer for Missions (src/missions.ts). Desktop reads need Studio's session; a phone cannot write.
//   GET  /api/missions            summaries (with each Mission's PRs by stage) + how much work is unfiled
//   POST /api/missions            create, in one write: title, goal, done items (text or {text, checked}), materials and
//                                 PRs; every part is checked first, so a refusal creates nothing
//   POST /api/missions/intake     (desktop) read a document (GitHub issue or PR, a file, pasted text, a link) and answer a
//                                 draft (src/mission-intake.ts); creates nothing
//   GET  /api/missions/unfiled    the work that belongs to no active or paused Mission (PRs not live first)
//   GET  /api/missions/<id>       one Mission with its tasks, PRs (stage, PR watch's row, missed services, how each came in:
//                                 source {via, at, terminal, branch}; the captain's first) and what waits on the captain
// Finishing (status done) is never refused; its answer lists the PRs not in production yet (notLive).
//   POST /api/missions/<id>[/done|/link|/materials|/asks|/room-default|/delete]
//   POST /api/missions/<id>/materials/<mid>/room   open the material's review room (src/mission-rooms.ts)
//   GET  /api/missions/rooms/<room>                the materials bound to a room
//   POST /api/missions/rooms/<room>/understood     the captain's "Got it", on or off
//   POST /api/missions/pick-paths (desktop, macOS) a Finder dialog for files and folders, several at once
//                                 (src/folder-picker.ts): answers {paths:[{path, folder}]} or {cancelled:true} and adds
//                                 nothing; the page then sends them to /materials as addMany. The overview's read and a
//                                 Mission's carry pathPicker: whether the page offers the button.
// A linked task or PR that Studio no longer knows is kept and shown with found:false. There are no cost fields.
import { homedir } from "node:os";
import { hasSession } from "./csrf";
import { readDocumentBody } from "./domain/review-doc";
import { ROOM_ID, isRoomHostWorkflow } from "./domain/review-room";
import { FolderPickerError, type FolderPicker } from "./folder-picker";
import { IntakeError, intake, type ReadDeps } from "./mission-intake";
import { contentOf, createMaterialRooms, materialRow, openError, type MaterialRow, type RoomsPort } from "./mission-rooms";
import { MissionStore, applyLive, byYouFirst, liveChanges, materialsOfRoom, missionPending, nextMaterialId, missionSummary, notLive, prEntry, prSource, recordedLive, unfiled, wasUnlinked, type CardRef, type Mission, type MissionStatus, type PrRow } from "./missions";

export type MissionDeps = { dataDir: string; session: string;
  runs: () => { id: string; title: string; status: string; workflow: string }[];
  openCards: () => CardRef[];
  prRows: () => (PrRow & { title: string; url: string; repo: string; number: number })[] | null;
  artifacts?: () => { id: string; title: string; url: string | null }[];
  /** the review room (null: not installed), the skill library, and a Library artifact as a document or the room it was saved from */
  rooms: () => RoomsPort | null; skills: () => { id: string; name: string }[]; artifactDoc: (id: string) => { room: string } | { name: string; base64: string } | null;
  /** what ~/ is in a file material (tests) */
  home?: string;
  /** shared with the Add local project form, so only one Finder dialog is ever open */
  picker?: Pick<FolderPicker, "supported" | "pickMany">;
  /** reading a document for a new Mission: GitHub's fetch and Studio's token (absent: GitHub "not connected"), the
   *  textutil runner, the platform; src/server.ts passes the real ones, tests stubs */
  intake?: Omit<ReadDeps, "signal"> };
export type MissionPage = { mission: Mission; pending: ReturnType<typeof missionPending>; tasks: { id: string; title: string; status: string | null; found: boolean }[];
  prs: (ReturnType<typeof prEntry> & { source: ReturnType<typeof prSource> })[]; materials: MaterialRow[] };

class Bad extends Error {}
const str = (v: unknown, what: string) => { if (typeof v !== "string" || !v.trim()) throw new Bad(`${what} is required`); return v; };
const KINDS = ["link", "pr", "file", "folder", "artifact", "room", "note"];
const MAX_ADD = 100;
/** one material as a write sends it: a known kind and a reference of that kind's shape */
const material = (a: any) => { if (!a || typeof a !== "object") throw new Bad("each material is an object"); const kind = String(a.kind), ref = str(a.ref, "ref");
  if (!KINDS.includes(kind)) throw new Bad("unknown material kind"); checkRef(kind, ref); return { kind, ref, title: a.title ? String(a.title) : ref }; };
const list = (v: unknown, what: string) => { if (v === undefined) return []; if (!Array.isArray(v)) throw new Bad(`${what} is a list`); return v; };
/** a create's body, every part checked before anything is written */
function createArgs(b: any) {
  const done = list(b.done, "done").map((x: any) => {
    if (typeof x === "string") return { text: x, checked: false };
    if (!x || typeof x !== "object" || typeof x.text !== "string") throw new Bad("each done item is text or {text, checked}");
    if (x.checked !== undefined && typeof x.checked !== "boolean") throw new Bad("checked is true or false");
    return { text: x.text, checked: x.checked === true };
  }).filter((x: { text: string }) => x.text.trim());
  if (done.length > 100) throw new Bad("too many done items (max 100)");
  const mats = list(b.materials, "materials"); if (mats.length > MAX_ADD) throw new Bad(`at most ${MAX_ADD} materials at once`);
  const materials: { kind: string; ref: string; title: string }[] = [];
  for (const x of mats.map(material)) if (!materials.some((y) => y.kind === x.kind && y.ref === x.ref)) materials.push(x);
  const prs: string[] = [];
  for (const r of list(b.prs, "prs")) { const ref = str(r, "pr"); checkRef("pr", ref); if (ref.length > 200) throw new Bad("a PR reference is longer than 200 characters"); if (!prs.some((y) => y.toLowerCase() === ref.toLowerCase())) prs.push(ref); }
  if (prs.length > 200) throw new Bad("too many prs (max 200)");
  return { title: String(b.title ?? ""), goal: b.goal === undefined ? undefined : String(b.goal), done, materials, prs, emoji: b.emoji ? String(b.emoji) : undefined };
}

function checkRef(kind: string, ref: string) {
  if (kind === "link") { let u: URL; try { u = new URL(ref); } catch { throw new Bad("a link must be an http(s) URL"); } if (u.protocol !== "http:" && u.protocol !== "https:") throw new Bad("a link must be an http(s) URL"); }
  else if (kind === "file" || kind === "folder") { if (!((ref.startsWith("/") && !ref.startsWith("//")) || ref.startsWith("~/"))) throw new Bad("a file must be an absolute path or start with ~/"); }
  else if (kind === "pr") { if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+#\d+$/.test(ref)) throw new Bad("a pull request is owner/repo#N"); }
  else if (kind === "note") { if (ref.length > 2000) throw new Bad("a note is at most 2000 characters"); }
  else if (!/^[A-Za-z0-9._:-]{1,120}$/.test(ref)) throw new Bad(`a ${kind} reference is an id of letters, digits and . _ : -`);
}

export function createMissionRoutes(d: MissionDeps) {
  const store = new MissionStore(d.dataDir);
  const rooms = createMaterialRooms({ store, dataDir: d.dataDir, home: d.home ?? homedir(), rooms: d.rooms, artifactDoc: d.artifactDoc });
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  // PR watch's rows; a throw or an answer of another shape reads as "PR watch unavailable" (every stage unknown), never a 500
  const rowsNow = () => { try { const r = d.prRows(); return Array.isArray(r) ? r.filter((x) => x && typeof x === "object" && typeof x.id === "string") : null; } catch { return null; } };
  const key = (s: string) => s.toLowerCase();
  const finder = (rows: ReturnType<typeof rowsNow>) => (id: string) => rows?.find((r) => key(r.id) === key(id)) ?? null;

  /** what a read learns for good, written under the Mission's lock: PR watch drops a live row 14 days later, so the live
   *  time and a pr-live tick must not depend on the row still being there. A write that fails still answers the read.
   *  save false: the answer shows what was learned, and the Mission's file is left alone */
  const remember = (m: Mission, rowOf: (id: string) => PrRow | null, save = true): Mission => {
    const ch = liveChanges(m, rowOf); if (!ch) return m;
    if (save) try { return store.update(m.id, (x) => applyLive(x, liveChanges(x, rowOf) ?? ch)); } catch { /* shown below all the same */ }
    const copy = structuredClone(m); applyLive(copy, ch); return copy;
  };
  const page = (m: Mission, save = true): MissionPage => {
    const runs = d.runs(), rows = rowsNow(), cards = d.openCards(), rr = d.rooms();
    const rowOf = finder(rows);
    m = remember(m, rowOf, save);
    // the lead's conversation as the page reads it: whether 開工 resumes one (and since when the Mission has had a lead),
    // never its session id or folder (src/terminals.ts keeps those for the server's own start)
    const { lead, ...rest } = m;
    const shown = lead ? { ...rest, lead: { resumable: !!lead.session, model: lead.model, firstStartedAt: lead.firstStartedAt, startedAt: lead.startedAt } } : rest;
    return { mission: shown as Mission, pending: missionPending(m, cards),
      tasks: m.tasks.map((id) => { const r = runs.find((x) => key(x.id) === key(id)); return { id, title: r?.title ?? id, status: r?.status ?? null, found: !!r }; }),
      // the PRs that wait on the captain (a fix, a merge, a service a release may have missed) come first
      // source: how the PR came in ({via: lead-hook | branch | run | manual, at, terminal, branch}; src/mission-autolink.ts)
      prs: byYouFirst(m.prs.map((id) => ({ ...prEntry(id, rowOf(id), recordedLive(m, id)), source: prSource(m, id) }))),
      materials: m.materials.map((x) => materialRow(x, rr)) };
  };
  const unfiledNow = (all = rowsNow()) => {
    const runs = d.runs(), rows = all ?? [], cards = d.openCards();
    const u = unfiled(store.list(), runs, rows.map((r) => r.id), cards);
    // each PR with its stage as a Mission page shows it; the ones not in production yet first
    const prs = rows.filter((r) => u.prs.includes(r.id)).map((r) => prEntry(r.id, r));
    // a review room's host Task is the room's own: nothing to file
    return { tasks: runs.filter((r) => u.tasks.includes(r.id) && !isRoomHostWorkflow(r.workflow)), prs: [...prs.filter((p) => notLive(p.stage)), ...prs.filter((p) => !notLive(p.stage))], cards: cards.filter((c) => u.cards.includes(c.id)) };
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
      if (b.on === true && at < 0) { list.push(ref); if (b.kind === "pr") m.prSource = { ...(m.prSource ?? {}), [ref]: { via: "manual", at: new Date().toISOString(), terminal: null, branch: null } }; } else if (b.on === false && at >= 0) list.splice(at, 1); else if (typeof b.on !== "boolean") throw new Bad("on is true or false");
      // a PR the captain unlinks is remembered: Studio never links it again by itself (src/mission-autolink.ts); linking it
      // again by hand takes it off that list (validate)
      if (b.kind === "pr" && b.on === false && !wasUnlinked(m, ref)) m.prUnlinked = [...(m.prUnlinked ?? []), ref];
    } else if (sub === "materials") {
      const one = material;
      const push = (x: { kind: string; ref: string; title: string }) => {
        // a note's room goes by its material's id: no id is given twice (src/missions.ts nextMaterialId)
        m.materials.push({ id: nextMaterialId(m, (id) => rooms.idTaken(m.id, id)), kind: x.kind as any, title: x.title, ref: x.ref, source: "manual", addedAt: new Date().toISOString() });
      };
      if (b.add) push(one(b.add));
      // several at once (the Finder dialog): every one is checked before any is added; a path already in the list is skipped
      else if (Array.isArray(b.addMany)) {
        if (!b.addMany.length || b.addMany.length > MAX_ADD) throw new Bad(`addMany takes 1 to ${MAX_ADD} materials`);
        const all = b.addMany.map(one);
        for (const x of all) if (!m.materials.some((y) => y?.kind === x.kind && y.ref === x.ref)) push(x);
      } else if (typeof b.remove === "string") {
        if (!m.materials.some((x) => x.id === b.remove)) throw new Bad("no such material");
        m.materials = m.materials.filter((x) => x.id !== b.remove);
      } else throw new Bad("add, addMany or remove");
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
    // active first, then by id: a mark or an edit changes no order, so a room opened from elsewhere keeps its Mission
    const order = ["active", "paused", "done"], place = (m: Mission) => order.indexOf(m.status);
    if (!write) return json({ missions: materialsOfRoom(store.list().sort((a, b) => place(a) - place(b) || a.id.localeCompare(b.id, "en", { numeric: true })), room).map(({ mission: m, material: x }) => ({ id: m.id, title: m.title, emoji: m.emoji, material: { id: x.id, title: x.title, understood: x.understood ?? null } })) });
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
    if (id === "pick-paths" && !sub) {
      if (req.method !== "POST") return json({ error: "use POST" }, 405);
      if (who.kind !== "desktop") return json({ error: "do this on the Mac", code: "desktopOnly" }, 403);
      if (!hasSession(req, d.session)) return json({ error: "Studio session required" }, 401);
      if (!d.picker) return json({ error: "Choosing files is available on macOS only. Paste the path instead.", tw: "只有 macOS 能從 Finder 選，請直接貼上路徑。", code: "unsupported" }, 501);
      try { return json(await d.picker.pickMany(req.signal)); }
      catch (e: any) { if (e instanceof FolderPickerError) return json({ error: e.message, tw: e.tw, code: e.code }, e.status);
        return json({ error: "The Finder dialog could not be opened. Paste the path instead.", tw: "無法開啟 Finder 選擇視窗，請直接貼上路徑。", code: "failed" }, 500); }
    }
    if (id === "intake" && !sub) {
      if (req.method !== "POST") return json({ error: "use POST" }, 405);
      if (who.kind !== "desktop") return json({ error: "do this on the Mac", code: "desktopOnly" }, 403);
      if (!hasSession(req, d.session)) return json({ error: "Studio session required" }, 401);
      const b: any = await req.json().catch(() => null);
      try { return json(await intake(b?.source, { ...d.intake, signal: req.signal })); }
      catch (e: any) { if (e instanceof IntakeError) return json({ error: e.message, tw: e.tw, code: e.code }, e.status);
        return json({ error: "Studio could not read that document.", tw: "Studio 讀不了這份文件。", code: "failed" }, 500); }
    }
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
          // PR watch read once for the whole answer
          const rows = rowsNow(), rowOf = finder(rows), runs = d.runs(), cards = d.openCards(), u = unfiledNow(rows);
          const missions = store.list().map((m) => remember(m, rowOf));
          // prsOpen: PRs no active Mission follows that are not in production yet
          return json({ missions: missions.map((m) => missionSummary(m, cards, runs, rowOf)),
            unfiled: { tasks: u.tasks.length, prs: u.prs.length, cards: u.cards.length, prsOpen: u.prs.filter((p) => notLive(p.stage)).length },
            pathPicker: !!d.picker?.supported && who.kind === "desktop" });
        }
        const b: any = await req.json().catch(() => null);
        if (!b || typeof b !== "object") throw new Bad("send a JSON object");
        const args = createArgs(b);
        try { return json(store.create(args), 201); }
        catch (e: any) { throw new Bad(e.message); }
      }
      if (id === "unfiled" && !write && !sub) return json(unfiledNow());
      if (id === "unfiled") return null;
      const m = store.get(id);
      if (!m) return json({ error: "no such mission", code: "notFound" }, 404);
      if (!write) return sub ? null : json({ ...page(m), pathPicker: !!d.picker?.supported && who.kind === "desktop" });
      if (sub === "delete") { store.remove(id); return json({ ok: true }); }
      const b: any = await req.json().catch(() => null);
      if (!b || typeof b !== "object") throw new Bad("send a JSON object");
      try {
        const saved = store.update(id, (x) => edit(x, sub, b));
        // finishing is the captain's call: the write goes through, and the answer names the PRs not in production yet
        if (sub === "" && b.status === "done") { const rowOf = finder(rowsNow());
          return json({ ...saved, notLive: saved.prs.map((p) => prEntry(p, rowOf(p), recordedLive(saved, p))).filter((p) => notLive(p.stage)).map((p) => ({ id: p.id, title: p.title, stage: p.stage })) }); }
        return json(saved);
      }
      catch (e: any) { if (e instanceof Bad) throw e; if (/^no such mission/.test(e.message)) return json({ error: e.message, code: "notFound" }, 404); throw new Bad(e.message); }
    } catch (e: any) {
      if (e instanceof Bad) return json({ error: e.message }, 400);
      return json({ error: "could not read missions" }, 500);
    }
  } };
}
