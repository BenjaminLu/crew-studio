// The Add local project form's "Choose folder…" and a Mission's "Choose in Finder…": a page cannot learn a file's or a
// folder's absolute path, so Studio asks the OS.
// On macOS it runs osascript's `choose folder` (argument vector, no shell; the prompt goes in as argv, never into the
// script text) and answers {path} with the trailing slash dropped, or {cancelled:true} when the captain cancels
// (AppleScript error -128). One dialog at a time; a dialog left open is closed after `timeoutMs`. Elsewhere it is
// unsupported and the page hides the button. `run` is injectable so tests never open a real dialog.
import { spawn } from "node:child_process";

/** `maxOut`: how much of stdout and stderr is kept, in characters (64,000 unless set; a Mission's document reads up to 2 MB) */
export type PickRun = (cmd: string, args: string[], o: { timeoutMs: number; signal?: AbortSignal; maxOut?: number }) =>
  Promise<{ code: number | null; stdout: string; stderr: string; timedOut?: boolean }>;
export type PickResult = { path: string } | { cancelled: true };
export type PickedPath = { path: string; folder: boolean };
export type PickManyResult = { paths: PickedPath[] } | { cancelled: true };
export class FolderPickerError extends Error {
  constructor(public code: "unsupported" | "busy" | "timeout" | "failed", public status: number, en: string, public tw: string) { super(en); }
}

// `tell me to activate` brings osascript's own dialog to the front: no other application is scripted, so no
// Automation (Apple Events) permission is asked for
const SCRIPT = ["on run argv", "tell me to activate", "return POSIX path of (choose folder with prompt (item 1 of argv))", "end run"];
const PROMPT = "Choose a local Git repository / 選擇本機 Git 儲存庫";
// A Mission's materials: files and folders, several at once. AppleScript's choose file / choose folder take one or the
// other, so this is AppKit's open panel through JavaScript for Automation (still osascript, still no other application
// scripted). It prints a JSON array of {p: path, d: is a folder}; Cancel prints nothing.
const MANY_SCRIPT = [
  "ObjC.import('AppKit');",
  "function run(argv) {",
  "  const app = $.NSApplication.sharedApplication;",
  "  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);",
  "  const p = $.NSOpenPanel.openPanel;",
  "  p.message = argv[0];",
  "  p.canChooseFiles = true; p.canChooseDirectories = true; p.allowsMultipleSelection = true; p.resolvesAliases = true;",
  "  app.activateIgnoringOtherApps(true);",
  "  if (p.runModal !== 1) return '';",
  "  const out = [], urls = p.URLs;",
  "  for (let i = 0; i < urls.count; i++) { const u = urls.objectAtIndex(i); out.push({ p: u.path.js, d: !!u.hasDirectoryPath }); }",
  "  return JSON.stringify(out);",
  "}",
];
const MANY_PROMPT = "Choose files or folders for this Mission / 選擇要加進任務目標的檔案或資料夾";
const MAX_PICKED = 100;

export const spawnRun: PickRun = (cmd, args, o) => new Promise((resolve) => {
  const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "", stderr = "", timedOut = false, done = false; const max = o.maxOut ?? 64_000;
  // decoded as a stream, so a character split across two chunks stays whole
  child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
  child.stdout.on("data", (b) => { if (stdout.length < max) stdout += b; });
  child.stderr.on("data", (b) => { if (stderr.length < max) stderr += b; });
  const kill = () => { try { child.kill("SIGTERM"); } catch {} };
  const timer = setTimeout(() => { timedOut = true; kill(); }, o.timeoutMs);
  o.signal?.addEventListener("abort", kill, { once: true });
  const end = (code: number | null) => { if (done) return; done = true; clearTimeout(timer); o.signal?.removeEventListener("abort", kill); resolve({ code, stdout, stderr, timedOut }); };
  child.on("error", (e) => { stderr += String(e?.message ?? e); end(null); });
  child.on("close", (code) => end(code));
});

export function createFolderPicker(o: { platform?: string; run?: PickRun; timeoutMs?: number } = {}) {
  const platform = o.platform ?? process.platform, run = o.run ?? spawnRun, timeoutMs = o.timeoutMs ?? 5 * 60_000;
  const supported = platform === "darwin";
  let busy = false;
  async function pick(signal?: AbortSignal): Promise<PickResult> {
    if (!supported) throw new FolderPickerError("unsupported", 501, "Choosing a folder is available on macOS only. Type the path instead.", "只有 macOS 能選擇資料夾，請直接輸入路徑。");
    if (busy) throw new FolderPickerError("busy", 409, "A folder dialog is already open. Finish or cancel it first.", "已經開著一個選擇資料夾的視窗，請先完成或取消。");
    busy = true;
    try {
      const r = await run("osascript", [...SCRIPT.flatMap((l) => ["-e", l]), "--", PROMPT], { timeoutMs, signal });
      if (r.timedOut) throw new FolderPickerError("timeout", 504, "The folder dialog was left open too long and was closed.", "選擇資料夾的視窗開太久，已關閉。");
      if (r.code !== 0 && /\(-128\)/.test(r.stderr)) return { cancelled: true };
      if (signal?.aborted) return { cancelled: true };
      const raw = r.stdout.replace(/\r?\n$/, "");
      if (r.code !== 0 || !raw.startsWith("/")) throw new FolderPickerError("failed", 500, "The folder dialog could not be opened. Type the path instead.", "無法開啟選擇資料夾的視窗，請直接輸入路徑。");
      return { path: raw.length > 1 ? raw.replace(/\/+$/, "") || "/" : raw };
    } finally { busy = false; }
  }
  /** files and folders, several at once; the same one-dialog-at-a-time slot as pick() */
  async function pickMany(signal?: AbortSignal): Promise<PickManyResult> {
    if (!supported) throw new FolderPickerError("unsupported", 501, "Choosing files is available on macOS only. Paste the path instead.", "只有 macOS 能從 Finder 選，請直接貼上路徑。");
    if (busy) throw new FolderPickerError("busy", 409, "A Finder dialog is already open. Finish or cancel it first.", "已經開著一個 Finder 選擇視窗，請先完成或取消。");
    busy = true;
    try {
      const r = await run("osascript", ["-l", "JavaScript", ...MANY_SCRIPT.flatMap((l) => ["-e", l]), "--", MANY_PROMPT], { timeoutMs, signal });
      if (r.timedOut) throw new FolderPickerError("timeout", 504, "The Finder dialog was left open too long and was closed.", "Finder 選擇視窗開太久，已關閉。");
      if (signal?.aborted) return { cancelled: true };
      const raw = r.stdout.trim();
      if (r.code === 0 && !raw) return { cancelled: true };
      let list: unknown = null; try { list = JSON.parse(raw); } catch {}
      const fail = () => new FolderPickerError("failed", 500, "The Finder dialog could not be opened. Paste the path instead.", "無法開啟 Finder 選擇視窗，請直接貼上路徑。");
      if (r.code !== 0 || !Array.isArray(list)) throw fail();
      const paths: PickedPath[] = [];
      for (const x of list as any[]) {
        if (!x || typeof x.p !== "string" || !x.p.startsWith("/") || x.p.startsWith("//") || x.p.length > 2000) throw fail();
        const path = x.p.length > 1 ? x.p.replace(/\/+$/, "") || "/" : x.p;
        if (!paths.some((y) => y.path === path)) paths.push({ path, folder: x.d === true });
      }
      if (!paths.length) return { cancelled: true };
      if (paths.length > MAX_PICKED) throw new FolderPickerError("failed", 400, `Choose at most ${MAX_PICKED} at a time.`, `一次最多選 ${MAX_PICKED} 個。`);
      return { paths };
    } finally { busy = false; }
  }
  return { supported, pick, pickMany };
}
export type FolderPicker = ReturnType<typeof createFolderPicker>;
