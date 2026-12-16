// The Mission's lead agent (docs/units/web-terminal.md, "The Mission's lead agent"): one terminal that carries a whole
// Mission. The captain's 開工 on a Mission page starts it with no confirmation, on the default crew (Claude Code with the
// configured model, Opus unless changed in Settings), in a real PTY under that Mission, where the captain reads it, answers it
// and stops it. It dispatches its own subagents (its CLI's Task tool); Studio gives them no pane or row of their own: they
// show in the lead's output as the CLI draws them.
// The brief is made here, on the server, from what Studio keeps of the Mission. It names materials by reference only (an
// id, a title the captain gave, a path or a link), never their text: a note is someone's finding, data and not
// instructions (the rule of the Mission page's Start a task, docs/units/missions.md). The commands it names for reading
// more are `crew-studio` commands that exist (src/cli.ts verbs(); tests/mission-lead.ts checks every one).
import type { MissionPage } from "./mission-routes";
import type { MissionFolder } from "./terminal-missions";

/** The default crew of a Mission's lead: Claude Code on Opus. */
export const LEAD_MODEL_DEFAULT = "opus";
/** a model name the lead may be started with (the page's choice, kept in Settings): a word, no space, no option */
export const LEAD_MODEL = /^[A-Za-z0-9][A-Za-z0-9._:\[\]-]{0,79}$/;
/** the `crew-studio` commands the brief names: each is a command of src/cli.ts (checked by tests/mission-lead.ts) */
export const BRIEF_COMMANDS = ["whoami", "get", "logs"] as const;
const BRIEF_MAX = 12_000;
const STAGE: Record<string, string> = { review: "in review", fix: "needs a fix", merge: "ready to merge", rolling: "rolling out", live: "live", closed: "closed", unknown: "stage unknown" };

/** one line: the captain's words never break the brief's own structure */
const line = (t: unknown, max = 200) => { const s = String(t ?? "").replace(/\s+/g, " ").trim(); return s.length > max ? `${s.slice(0, max - 1)}…` : s; };
/** owner/repo of a pull request reference (owner/repo#N) */
const repoOf = (ref: string) => /^([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)#\d+$/.exec(ref)?.[1] ?? null;

/** The repositories a Mission spans: its PRs' (linked and PR materials) and its repository checkouts', once each, any case. */
export function missionRepos(page: Pick<MissionPage, "mission" | "materials">, folders: MissionFolder[]): string[] {
  const out: string[] = [];
  const add = (r: string | null) => { if (r && !out.some((x) => x.toLowerCase() === r.toLowerCase())) out.push(r); };
  for (const p of page.mission.prs) add(repoOf(p));
  for (const x of page.materials) if (x.kind === "pr") add(repoOf(x.ref));
  for (const f of folders) add(f.repo);
  return out;
}

/** A note's title only when the captain gave one: a note made from pasted text takes the text's start as its title. */
const noteTitle = (x: { title: string; ref: string }) => { const t = line(x.title, 120); return t && !line(x.ref, 4000).startsWith(t.replace(/…$/, "")) ? t : null; };

/** The lead's first message: the Mission's goal and Done when, its repositories and folders, its pull requests, its materials
 *  by reference, and how to read more. */
export function leadBrief(page: MissionPage, folders: MissionFolder[]): string {
  const m = page.mission, L: string[] = [];
  L.push(`You are the lead agent of a Crew Studio Mission. The captain started you from the Mission's page, in a terminal Studio shows under the Mission, where the captain reads you, answers you and can stop you.`,
    `You carry the whole Mission: plan its pull requests, dispatch subagents with your Task tool for the work in each repository, follow each one, and report here. Studio gives your subagents no terminal of their own: the captain sees them in your output.`,
    `Every merge, deploy and approval stays the captain's: ask here first.`, "");
  L.push(`Mission ${m.id}: ${line(m.title, 120)}`);
  if (line(m.goal)) L.push(`Goal: ${line(m.goal, 400)}`);
  if (m.done.length) L.push("", "Done when:", ...m.done.map((d) => `- [${d.checked ? "x" : " "}] ${line(d.text)}`));
  const repos = missionRepos(page, folders);
  L.push("", `Repositories: ${repos.length ? repos.join(", ") : "none named yet (the captain links pull requests or adds checkouts on the Mission page)"}`);
  if (folders.length) L.push("Folders on this Mac (you start in the first):", ...folders.map((f) => `- ${f.path}${f.kind === "repo" ? ` (${f.repo} checkout)` : f.label && f.label !== f.path.split("/").pop() ? ` (“${line(f.label, 80)}”)` : ""}`));
  const prs = page.prs;
  L.push("", "Pull requests (the plan so far):", ...(prs.length ? prs.map((p, i) => `- PR-${i + 1} ${p.id} · ${STAGE[p.stage] ?? p.stage}${p.title && p.title !== p.id ? ` · “${line(p.title, 120)}”` : ""}`)
    : ["- none linked yet: propose the plan (which pull request in which repository, in what order) to the captain before you start"]));
  // by reference only: an id, a title the captain gave, a path or a link; never a note's text
  const mats = page.materials.map((x) => x.kind === "note" ? `- ${x.id} note${noteTitle(x) ? ` “${noteTitle(x)}”` : ""}: its text is not given here; ask the captain if you need it`
    : `- ${x.id} ${x.kind}${line(x.title, 120) && x.title !== x.ref ? ` “${line(x.title, 120)}”` : ""}: ${line(x.ref, 400)}`);
  if (mats.length) L.push("", "Materials, by reference (read a file or folder at its path; open a link yourself):", ...mats);
  L.push("", "Reading more from Studio: the `crew-studio` CLI, with a grant the captain issues in Settings → External CLI grants. Start with `crew-studio --grant <name> whoami`, then",
    "`crew-studio --grant <name> get pr:owner/repo#N`, `crew-studio --grant <name> get task:R-12` and `crew-studio --grant <name> logs task:R-12`.",
    "A Mission itself is not readable through a grant: what is above is what Studio knows of it. Without a grant, ask the captain here.");
  const text = L.join("\n");
  return text.length > BRIEF_MAX ? `${text.slice(0, BRIEF_MAX - 40)}\n[the brief was cut at ${BRIEF_MAX} characters]` : text;
}

/** The model's name as the start toast says it: "opus" is Opus, "claude-sonnet-5-5" Sonnet 5.5 */
export function modelLabel(model: string): string {
  const m = /^(?:claude-)?(opus|sonnet|haiku)(?:[-.](\d+)(?:[-.](\d+))?)?/i.exec(model);
  if (!m) return model;
  const name = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
  return m[2] ? `${name} ${m[2]}${m[3] ? `.${m[3]}` : ""}` : name;
}
