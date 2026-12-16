// A Mission on a test's temporary data, for the terminal suites: terminals are Mission-based (docs/units/web-terminal.md,
// "Missions"), so the launcher needs a Mission and a folder it knows. Each folder is a folder material; the first one is the
// launcher's default folder. Written as src/missions.ts keeps a Mission (data/missions/<id>.json).
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

export function seedMission(data, { id = "M-01", title = "Orbit launch", status = "active", folders = [], prs = [] } = {}) {
  const at = "2026-12-16T00:00:00.000Z";
  mkdirSync(join(data, "missions"), { recursive: true });
  const materials = folders.map((ref, i) => ({ id: `m${i + 1}`, kind: "folder", title: basename(ref), ref, source: "manual", addedAt: at }));
  writeFileSync(join(data, "missions", `${id}.json`), JSON.stringify({ schema: 1, id, title, goal: "", status, emoji: null, done: [], materials, tasks: [], prs, asks: [],
    createdAt: at, updatedAt: at, materialSeq: materials.length }));
  return id;
}
