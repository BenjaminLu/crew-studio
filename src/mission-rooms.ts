// A Mission's material and its review room (docs/units/missions.md, "A material's room"): how each kind opens one, a local file
// read safely, the room kept on the material, and what its row shows of the room. The rooms themselves are the review room's
// (src/domain/review-room.ts); nothing here starts a page, asks a question or fetches an outside document.
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync, statSync } from "node:fs";
import { basename, extname, isAbsolute, join, sep } from "node:path";
import type { ArtifactStore } from "./artifacts";
import { DOC_EXTENSIONS, DOC_MAX_BYTES, docName, materialRoomId } from "./domain/review-doc";
import { ROOM_ID, parseDirUrl, parsePrUrl, type ReviewRoom, type RoomFacts } from "./domain/review-room";
import { materialsOfRoom, type Material, type Mission, type MissionStore } from "./missions";

export type RoomPlan = { via: "room"; room: string } | { via: "pr" | "dir"; url: string } | { via: "file"; path: string }
  | { via: "artifact"; id: string } | { via: "text"; title: string; text: string } | { via: "content"; title: string };
export type RoomsPort = Pick<ReviewRoom, "openPr" | "openDir" | "openDoc" | "facts" | "qa">;
export type MaterialRow = Material & { facts: RoomFacts | null; newer: boolean };
/** what the captain sends for a document Studio cannot open by itself */
export type Content = { name: string; base64: string } | { text: string };
export type Opened = { room: string; href: string; added: Awaited<ReturnType<ReviewRoom["openDoc"]>>["added"]; gone: string | null };

/** a refusal the captain reads; status when it is not a plain 400 */
export const refuse = (message: string, code: string, status?: number) => Object.assign(new Error(message), { code, ...(status ? { status } : {}) });
/** Studio's own refusals carry a lower-case code; a file system's or a program's error does not, and its text may name paths */
const isRefusal = (e: any) => !!e?.status || /^[a-z][a-z_-]*$/.test(String(e?.code ?? ""));
/** The GitHub adapter's read failures are plain Errors in these exact words (src/adapters/github.ts): the captain is told which.
 *  Any other error comes back as it is, its text never shown. */
function githubRefusal(e: any): any {
  if (isRefusal(e)) return e;
  // the review room's own time limit on the read aborts it
  const why = e?.name === "AbortError" ? "GitHub read failed or timed out" : /^GitHub (?:\d{3}(?: rate-limited)?|read failed or timed out|authentication is required)$/.exec(String(e?.message ?? ""))?.[0];
  return why ? refuse(`Studio could not read the pull request: ${why} / Studio 讀不到這個 pull request：${why}`, "github") : e;
}
/** what a refused or failed open answers */
export function openError(e: any): { status: number; error: string; code: string } {
  if (isRefusal(e)) return { status: e.status ?? (e.code === "not_found" ? 404 : 400), error: String(e.message), code: e.code };
  console.error(`a material's room could not be opened: ${e?.stack ?? e}`);
  return { status: 500, error: "Studio could not open this material's room / Studio 無法開啟這份資料的審查室", code: "failed" };
}

/** How a material becomes a room. Only a GitHub pull request or directory is read by its address; any other link is content the captain sends.
 *  A local folder opens none: it is refused (is_folder). */
export function roomPlan(m: Material): RoomPlan {
  // a folder on this Mac (the Finder dialog adds them) is no document: only one on GitHub opens a room, added by its address
  if (m.kind === "folder") throw isFolder();
  if (m.kind === "room") return { via: "room", room: m.ref };
  if (m.kind === "file") return { via: "file", path: m.ref };
  if (m.kind === "artifact") return { via: "artifact", id: m.ref };
  if (m.kind === "note") return { via: "text", title: m.title, text: m.ref };
  if (m.kind === "pr") return { via: "pr", url: `https://github.com/${m.ref.replace("#", "/pull/")}` };
  let u: URL | null = null; try { u = new URL(m.ref); } catch {}
  if (u && /^(www\.)?github\.com$/.test(u.host)) {
    // a tail (/files, ?x, #discussion_r1) is cut: the room is the pull request's
    const at = `https://github.com${u.pathname}`, pr = parsePrUrl(/^.*?\/pull\/\d+(?=\/|$)/.exec(at)?.[0]);
    if (pr) return { via: "pr", url: pr.url };
    if (parseDirUrl(at)) return { via: "dir", url: at };
  }
  return { via: "content", title: m.title };
}

// ---------- a document on this Mac ----------
const real = (p: string) => realpathSync.native(p);
const within = (root: string, p: string) => p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);
const tooLarge = () => refuse(`The file is larger than ${DOC_MAX_BYTES() / 1024 ** 2} MB / 檔案超過 ${DOC_MAX_BYTES() / 1024 ** 2} MB`, "too_large");
const notDocument = () => refuse(`Only a document opens a room, and this is none: ${DOC_EXTENSIONS.join(", ")} / 這不是文件，只有文件能開審查室：${DOC_EXTENSIONS.join("、")}`, "bad_type");
const unreadable = () => refuse("Studio cannot read that file / Studio 讀不到這個檔案", "refused");
const isFolder = () => refuse("That is a folder: pick a file in it, or add the folder's GitHub address / 這是資料夾：請選裡面的檔案，或加入資料夾的 GitHub 網址", "is_folder");
/** The bytes of the regular file at `path` (a real path), its type and size checked on the file that was opened, before any is read */
function readOpened(path: string): Buffer {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const st = fstatSync(fd), max = DOC_MAX_BYTES(); if (!st.isFile()) throw notDocument(); if (st.size > max) throw tooLarge();
    // the path still leads to the file that is open: one swapped in after the checks is not read
    const now = statSync(path); if (real(path) !== path || now.ino !== st.ino || now.dev !== st.dev) throw refuse("That file changed while Studio opened it: try again / 開啟時檔案被換掉了：請再試一次", "refused");
    const b = Buffer.alloc(max + 1); let n = 0; for (let r = 1; r > 0 && n < b.length; n += r) r = readSync(fd, b, n, b.length - n, null);
    if (n > max) throw tooLarge(); // it grew while it was read
    return Buffer.from(b.subarray(0, n));
  } finally { closeSync(fd); }
}
/** A document on this Mac, by the path the captain gave. Its real path decides what it is and whether it may be read, never the
 *  path's own words; no refusal names where a link leads. real: its identity (file:<real path>). */
export function readLocalDocument(path: string, o: { home: string; dataDir: string }): { name: string; base64: string; real: string } {
  const at = path.startsWith("~/") ? join(o.home, path.slice(2)) : path; if (!isAbsolute(at)) throw unreadable();
  try {
    const p = real(at); let data = o.dataDir; try { data = real(o.dataDir); } catch {}
    if (within(data, p)) throw refuse("That is in Studio's own data folder: Studio does not open its own files as a document / 這在 Studio 自己的資料夾裡：Studio 不會把自己的檔案當文件開啟", "refused");
    const st = statSync(p), ext = extname(p);
    if (st.isDirectory()) throw isFolder();
    if (!st.isFile() || !DOC_EXTENSIONS.includes(ext.toLowerCase())) throw notDocument();
    // named as the captain named it, with the extension of the file it is
    return { name: basename(at, extname(at)) + ext, base64: readOpened(p).toString("base64"), real: p };
  } catch (e: any) {
    if (isRefusal(e)) throw e;
    if (e?.code === "ENOENT" || e?.code === "ENOTDIR") throw refuse("The file is no longer there / 檔案已經不在了", "gone");
    throw unreadable();
  }
}

/** A Library artifact as a room opens it: a saved review room is the room it was saved from; else its latest version's primary file, when that is a document */
export function artifactDocument(store: ArtifactStore, id: string): { room: string } | { name: string; base64: string } | null {
  const a = store.get(id); if (!a) return null;
  // its id is room-<the room's id in lower case>; only a room id's first letters are upper case
  if (a.source === "room") { const room = id.replace(/^room-/, "").replace(/^[a-z]+/, (x) => x.toUpperCase()); return ROOM_ID.test(room) ? { room } : null; }
  const v = store.latest(id), f = v?.primary && DOC_EXTENSIONS.includes(extname(v.primary).toLowerCase()) ? store.file(id, v.n, v.primary) : null; if (!f) return null;
  return { name: basename(f), base64: readOpened(real(f)).toString("base64") };
}

/** The request's content: null for {}, else {name, base64} or {text}, exactly one of them and nothing else */
export function contentOf(b: any): Content | null {
  const keys = b && typeof b === "object" && !Array.isArray(b) ? Object.keys(b).sort().join() : "?";
  if (keys === "") return null;
  if (keys === "text" && typeof b.text === "string") return { text: b.text };
  if (keys === "base64,name" && typeof b.name === "string" && typeof b.base64 === "string") return { name: b.name, base64: b.base64 };
  throw refuse("Send {}, {name, base64} or {text} / 請傳 {}、{name, base64} 或 {text}", "bad_request");
}
/** a material's title as a document's name: cut to what one may have; a title with nothing to name it by gets a plain one */
const titleOf = (t: string) => docName(t.slice(0, 150).toWellFormed(), false) ?? "Material";

/** A material with what its room says now; newer: the room's head moved after the captain's "Got it" */
export function materialRow(m: Material, rooms: RoomsPort | null): MaterialRow {
  const facts = m?.room && rooms ? rooms.facts(m.room) : null;
  return { ...m, facts, newer: !!m?.understood && !!facts?.head && facts.head !== m.understood.head };
}

const noMission = () => refuse("no such mission", "notFound", 404);
const noMaterial = () => refuse("no such material", "notFound", 404);
export function createMaterialRooms(d: { store: MissionStore; dataDir: string; home: string; rooms: () => RoomsPort | null;
  artifactDoc: (id: string) => { room: string } | { name: string; base64: string } | null }) {
  /** the opens of one material run one after another: two clicks at once are one room */
  const queue = new Map<string, Promise<Opened>>();
  async function openNow(mission: string, id: string, body: Content | null): Promise<Opened> {
    const m = d.store.get(mission); if (!m) throw noMission();
    const x = m.materials.find((v) => v?.id === id); if (!x) throw noMaterial();
    const rr = d.rooms(); if (!rr) throw refuse("The review room is not installed / 沒有安裝審查室", "not_installed", 404);
    const plan = roomPlan(x), start = m.roomDefault ? { mission, skill: m.roomDefault.skill, prompt: m.roomDefault.prompt } : undefined;
    if (body && plan.via !== "content") throw refuse("This material has its own source: Studio takes no text or file for it / 這份資料有自己的來源：不收另外貼上的文字或檔案", "content_not_taken");
    const has = x.room && rr.facts(x.room) ? x.room : null;
    const done = (room: string, added: Opened["added"] = null, gone: string | null = null): Opened => {
      if (x.room !== room && !d.store.get(mission)) throw noMission(); // deleted while its room opened
      if (x.room !== room) d.store.update(mission, (now) => {
        // removed while its room opened (or its id given to another since): nothing to keep the room on
        const y = now.materials.find((v) => v?.id === id && v.kind === x.kind && v.ref === x.ref && v.addedAt === x.addedAt); if (!y) throw noMaterial(); y.room = room; });
      return { room, href: `#/room/${room}`, added, gone }; };
    const doc = async (input: unknown, identity: string) => { const o = await rr.openDoc(input, "captain", { identity, start }); return done(o.id, o.added); };
    /** a room Studio has. A merge card's or a Task's may have no file before its first page: its own page says whether it opens */
    const existing = (room: string) => { if (!ROOM_ID.test(room) || !/^(SC|R)-/.test(room) && !rr.facts(room)) throw refuse("No such review room / 沒有這間審查室", "not_found"); return done(room); };

    if (plan.via === "file") {
      try {
        const f = readLocalDocument(plan.path, d), identity = `file:${f.real}`;
        // a link that leads elsewhere now (or a file moved behind one): another file's text never joins this room, nor does the material leave it
        if (has && materialRoomId(identity) !== has) return done(has, null, "This path now leads to another file: the room keeps the one it was opened with. Add it again to open the new one. / 這個路徑現在指向另一個檔案：審查室保留原本那份。要開新的請重新加入。");
        return await doc({ name: f.name, base64: f.base64 }, identity);
      } catch (e: any) {
        if (!isRefusal(e) || e.status) throw e; const why = e.code === "bad_type" ? notDocument() : e; // the checks' own text names the real file's type
        if (has) return done(has, null, why.message); throw why;
      }
    }
    if (has && !body) return done(has);
    if (plan.via === "room") return existing(plan.room);
    if (plan.via === "pr") { const o = await rr.openPr(plan.url, start).catch((e) => { throw githubRefusal(e); }); return done(o.id); }
    if (plan.via === "dir") return done((await rr.openDir(plan.url, start)).id);
    if (plan.via === "text") return doc({ title: titleOf(plan.title), text: plan.text }, `note:${mission}/${id}`);
    if (plan.via === "artifact") { const a = d.artifactDoc(plan.id); if (!a) throw notDocument(); return "room" in a ? existing(a.room) : doc(a, `artifact:${plan.id}`); }
    if (!body) throw refuse("Studio does not open this link: paste its text or choose a file / Studio 不會去讀這個連結：請貼上內容或選一個檔案", "needs_content", 409);
    return doc("text" in body ? { title: titleOf(plan.title), text: body.text } : body, `link:${x.ref}`);
  }
  return {
    open(mission: string, id: string, body: Content | null): Promise<Opened> {
      const key = `${mission}/${id}`, job = (queue.get(key) ?? Promise.resolve(null)).catch(() => null).then(() => openNow(mission, id, body));
      queue.set(key, job); return job.finally(() => { if (queue.get(key) === job) queue.delete(key); });
    },
    /** A note's room goes by its material's id (note:<mission>/<material>): an id whose room is still there is not given to another material */
    idTaken: (mission: string, id: string): boolean => !!d.rooms()?.facts(materialRoomId(`note:${mission}/${id}`)),
    /** The captain's "Got it" on a room, or taken back: on every material bound to it, in every Mission. Returns how many. */
    understood(room: string, on: boolean): number {
      const mark = on ? { at: new Date().toISOString(), head: d.rooms()?.facts(room)?.head ?? null } : null; let n = 0, failed: unknown = null;
      for (const id of new Set(materialsOfRoom(d.store.list(), room).map((x) => x.mission.id))) {
        let k = 0;
        // one Mission that cannot be written does not keep the others unmarked; it is said afterwards
        try { d.store.update(id, (m: Mission) => { for (const x of m.materials) if (x?.room === room) { x.understood = mark && { ...mark }; k++; } }); n += k; } catch (e) { if (d.store.get(id)) failed ??= e; }
      }
      if (failed) throw failed; return n;
    },
  };
}
