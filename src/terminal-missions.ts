// What the web terminals know of Missions (docs/units/web-terminal.md, "Missions"): a terminal belongs to a Mission and
// runs in a folder that Mission knows. The folders a Mission knows are
//   - its folder materials (a path, or ~/ for the home folder), while they are folders on this Mac;
//   - the checkout of each repository its pull requests are in (linked PRs and PR materials, owner/repo#N), when a
//     registered project is that repository (its GitHub grant's repository, else its origin remote on github.com).
// A folder the captain picks in Finder for a terminal (the launcher's "Choose folder…") is added to the Mission's
// materials first, so it is one of the above from then on. Nothing here starts a terminal: src/terminals.ts checks a
// launch's folder against this list.
import { realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { git } from "./git";
import type { FolderPicker } from "./folder-picker";
import { MissionStore, nextMaterialId, type Mission } from "./missions";

export type MissionFolder = { path: string; label: string; kind: "folder" | "repo"; repo: string | null; project: string | null };
export type MissionInfo = { id: string; title: string; emoji: string | null; status: string; folders: MissionFolder[] };
/** What src/terminals.ts asks of Missions: the list (each with its folders), and adding a folder the captain picked. */
export type MissionPort = {
  list(): MissionInfo[];
  addFolders(id: string, paths: string[]): MissionInfo;
  picker?: Pick<FolderPicker, "supported" | "pickMany">;
};
export type TermProjectRef = { id: string; name: string; path: string; base?: string; repo?: string | null };

const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };
export const realOf = (p: string) => { try { return realpathSync(p); } catch { return null; } };
const trim = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") || "/" : p);
const base = (p: string) => trim(p).split("/").pop() || p;
/** a material's path on this Mac: absolute, or ~/ under the home folder; anything else is no folder */
export function expandPath(ref: string, home: string): string | null {
  if (typeof ref !== "string" || !ref || ref.includes("\0")) return null;
  if (ref === "~" || ref.startsWith("~/")) return trim(join(home, ref.slice(1)));
  return ref.startsWith("/") && !ref.startsWith("//") ? trim(ref) : null;
}
/** owner/repo of a pull request reference (owner/repo#N), lower case */
const repoOfPr = (ref: string) => { const m = /^([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)#\d+$/.exec(String(ref || "")); return m ? m[1] : null; };
/** a github.com remote's owner/repo (https, ssh or scp form), else null */
export function githubRepoOf(url: string): string | null {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/i.exec(String(url || "").trim());
  return m ? m[1] : null;
}

export function missionPort(o: { store: MissionStore; projects: () => TermProjectRef[]; home: string; picker?: Pick<FolderPicker, "supported" | "pickMany"> }): MissionPort {
  // a project's repository from its origin remote, read once a minute at most per folder (Studio's own git)
  const remotes = new Map<string, { at: number; repo: string | null }>();
  const repoOf = (p: TermProjectRef): string | null => {
    if (p.repo) return p.repo;
    const hit = remotes.get(p.path); if (hit && Date.now() - hit.at < 60_000) return hit.repo;
    let repo: string | null = null;
    if (isDir(p.path)) { const r = git(p.path, ["remote", "get-url", "origin"]); if (r.ok) repo = githubRepoOf(r.out); }
    remotes.set(p.path, { at: Date.now(), repo }); return repo;
  };
  function foldersOf(m: Mission): MissionFolder[] {
    const out: MissionFolder[] = [], seen = new Set<string>(), projects = o.projects();
    const projectAt = (real: string | null) => (real ? projects.find((p) => realOf(p.path) === real) ?? null : null);
    const add = (f: Omit<MissionFolder, "project">) => { const real = realOf(f.path); if (!real || seen.has(real) || !isDir(f.path)) return; seen.add(real); out.push({ ...f, project: projectAt(real)?.id ?? null }); };
    for (const x of m.materials) {
      if (x?.kind !== "folder") continue;
      const p = expandPath(x.ref, o.home); if (!p) continue;
      add({ path: p, label: x.title && x.title !== x.ref ? x.title : base(p), kind: "folder", repo: null });
    }
    const repos: string[] = [];
    for (const r of [...m.prs, ...m.materials.filter((x) => x?.kind === "pr").map((x) => x.ref)]) { const k = repoOfPr(r); if (k && !repos.some((y) => y.toLowerCase() === k.toLowerCase())) repos.push(k); }
    for (const repo of repos) {
      const p = projects.find((x) => repoOf(x)?.toLowerCase() === repo.toLowerCase()); if (!p) continue;
      const name = repoOf(p) ?? repo; // the repository's own spelling, whatever the case a PR reference used
      add({ path: trim(p.path), label: name, kind: "repo", repo: name });
    }
    return out;
  }
  const info = (m: Mission): MissionInfo => ({ id: m.id, title: m.title, emoji: m.emoji, status: m.status, folders: m.status === "done" ? [] : foldersOf(m) });
  return {
    picker: o.picker,
    list: () => o.store.list().map(info),
    addFolders(id, paths) {
      const now = new Date().toISOString();
      const m = o.store.update(id, (m) => {
        if (m.status === "done") throw new Error(`mission ${id} is done`);
        const have = new Set(m.materials.filter((x) => x?.kind === "folder").map((x) => realOf(expandPath(x.ref, o.home) ?? "") ?? expandPath(x.ref, o.home)));
        for (const p of paths) {
          const real = realOf(p); if (have.has(real ?? p)) continue; have.add(real ?? p);
          m.materials.push({ id: nextMaterialId(m), kind: "folder", title: base(p), ref: trim(p), source: "manual", addedAt: now });
        }
      });
      return info(m);
    },
  };
}
