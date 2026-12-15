// The HTTP layer for Missions (src/missions.ts). Desktop reads need Studio's session; a phone cannot write.
//   GET  /api/missions            summaries + how much work is unfiled
//   POST /api/missions            create
//   GET  /api/missions/unfiled    the work that belongs to no active or paused Mission
//   GET  /api/missions/<id>       one Mission with its tasks, PRs (stage) and what waits on the captain
//   POST /api/missions/<id>[/done|/link|/materials|/asks|/delete]
// A linked task or PR that Studio no longer knows is kept and shown with found:false. There are no cost fields.
import { hasSession } from "./csrf";
import { MissionStore, missionPending, missionSummary, prStage, unfiled, type CardRef, type Mission, type MissionStatus, type PrRow } from "./missions";

export type MissionDeps = { dataDir: string; session: string;
  runs: () => { id: string; title: string; status: string; workflow: string }[];
  openCards: () => CardRef[];
  prRows: () => (PrRow & { title: string; url: string; repo: string; number: number })[] | null;
  artifacts?: () => { id: string; title: string; url: string | null }[] };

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

export function createMissionRoutes(d: MissionDeps) {
  const store = new MissionStore(d.dataDir);
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  const rowsNow = () => { try { return d.prRows(); } catch { return null; } };
  const key = (s: string) => s.toLowerCase();

  const page = (m: Mission) => {
    const runs = d.runs(), rows = rowsNow(), cards = d.openCards();
    const rowOf = (id: string) => rows?.find((r) => key(r.id) === key(id)) ?? null;
    // a PR that is live ticks its done item for good: PR watch drops merged rows after a while, the tick must stay
    const liveIds = m.done.filter((x) => !x.checked && x.evidence?.kind === "pr-live" && prStage(rowOf(x.evidence.pr)) === "live").map((x) => x.id);
    if (liveIds.length) {
      try { m = store.update(m.id, (x) => { for (const it of x.done) if (liveIds.includes(it.id)) it.checked = true; }); }
      catch { m = { ...m, done: m.done.map((x) => liveIds.includes(x.id) ? { ...x, checked: true } : x) }; }
    }
    return { mission: m, pending: missionPending(m, cards),
      tasks: m.tasks.map((id) => { const r = runs.find((x) => key(x.id) === key(id)); return { id, title: r?.title ?? id, status: r?.status ?? null, found: !!r }; }),
      prs: m.prs.map((id) => { const r = rowOf(id); return { id, title: r?.title ?? id, url: r?.url ?? null, stage: prStage(r), found: !!r }; }),
      materials: m.materials };
  };
  const unfiledNow = () => {
    const runs = d.runs(), rows = rowsNow() ?? [], cards = d.openCards();
    const u = unfiled(store.list(), runs, rows.map((r) => r.id), cards);
    return { tasks: runs.filter((r) => u.tasks.includes(r.id)), prs: rows.filter((r) => u.prs.includes(r.id)), cards: cards.filter((c) => u.cards.includes(c.id)) };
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
        let n = m.materials.length + 1; while (m.materials.some((x) => x.id === `m${n}`)) n++;
        m.materials.push({ id: `m${n}`, kind: kind as any, title: String(b.add.title || ref), ref, source: "manual", addedAt: new Date().toISOString() });
      } else if (typeof b.remove === "string") {
        if (!m.materials.some((x) => x.id === b.remove)) throw new Bad("no such material");
        m.materials = m.materials.filter((x) => x.id !== b.remove);
      } else throw new Bad("add or remove");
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

  return { store, async handle(req: Request, url: URL, who: { kind: string }, writing: boolean): Promise<Response | null> {
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "api" || parts[1] !== "missions" || parts.length > 4) return null;
    const id = parts[2], sub = parts[3] ?? "";
    if (!["", "done", "link", "materials", "asks", "delete"].includes(sub)) return null;
    const write = req.method === "POST";
    if (!write && req.method !== "GET") return null;
    if (write) { if (who.kind !== "desktop") return json({ error: "do this on the Mac", code: "desktopOnly" }, 403); }
    else if (who.kind === "desktop" && !hasSession(req, d.session)) return json({ error: "open Studio with its session link", code: "session" }, 401);
    try {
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
