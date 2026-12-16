// Starting a Mission from a document (docs/superpowers/specs/2026-12-16-mission-from-document-design.md): a GitHub issue
// or PR, a file on this Mac, pasted text, or another link. Studio reads it and drafts a title, a goal, done items and
// materials by fixed rules (no model); the captain edits the draft and only then creates the Mission. Reading and
// drafting change nothing.
//   parseSource   what the page sent → one of four sources, or 400
//   readSource    the text of a source: GitHub through an injected fetch and Studio's token, a file (Markdown, text, HTML,
//                 or .docx/.doc/.rtf/.odt through macOS textutil, an argument vector run by an injected runner), at most 2 MB
//   draftFromText the pure drafting rules (spec §4); htmlToText keeps headings, list items, checkboxes and links
import { closeSync, constants, fstatSync, mkdtempSync, openSync, readSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import { spawnRun, type PickRun } from "./folder-picker";
import { githubHeaders } from "./github";

export const MAX_BYTES = 2 * 1024 * 1024;
const MAX_DONE = 30, MAX_LINKS = 20, GOAL_MAX = 400, TITLE_MAX = 120, DONE_MAX = 200, MAT_TITLE_MAX = 200, REF_MAX = 2000;

export type DraftSource =
  | { kind: "github"; ref: string; url: string; pr: boolean }
  | { kind: "file"; path: string }
  | { kind: "text" }
  | { kind: "url"; url: string };
export type DraftMaterial = { kind: "link" | "pr" | "file"; ref: string; title: string };
export type Note = { code: "noDone" | "noGoal" | "noTitle" | "urlNotRead" | "doneCapped" | "linksCapped"; en: string; tw: string };
export type Draft = { title: string; goal: string; done: { text: string; checked: boolean }[]; materials: DraftMaterial[]; prs: string[]; notes: Note[] };

export class IntakeError extends Error {
  constructor(public status: number, public code: string, en: string, public tw: string) { super(en); }
}

// ---------- sources ----------
export type Parsed =
  | { kind: "github"; owner: string; repo: string; number: number }
  | { kind: "file"; path: string }
  | { kind: "text"; text: string }
  | { kind: "url"; url: string };
const GH_URL = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\/(?:issues|pull)\/(\d+)(?:[/?#].*)?$/i;
const GH_REF = /^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)#(\d+)$/;
const bad = (en: string, tw: string) => new IntakeError(400, "badSource", en, tw);
const tooBig = () => new IntakeError(413, "tooLarge", "The document is larger than 2 MB. Paste the part that describes the work.", "文件超過 2 MB，請貼上描述這件工作的那一段。");
const isPath = (s: string) => (s.startsWith("/") && !s.startsWith("//")) || s.startsWith("~/");

/** The page's {kind, ref|path|text|url} → a source Studio can read; 400 (or 413 for pasted text) otherwise. A GitHub
 *  issue or PR link sent as a url is read as GitHub. */
export function parseSource(s: unknown): Parsed {
  const o = s && typeof s === "object" && !Array.isArray(s) ? s as Record<string, unknown> : null;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const gh = (v: string): Parsed | null => { const m = GH_URL.exec(v) ?? GH_REF.exec(v); return m ? { kind: "github", owner: m[1], repo: m[2], number: Number(m[3]) } : null; };
  if (!o) throw bad("Send a source: a GitHub issue or PR, a file path, text or a link.", "請給一個來源：GitHub issue 或 PR、檔案路徑、文字或連結。");
  if (o.kind === "github") { const g = gh(str(o.ref)); if (!g) throw bad("A GitHub issue or PR is owner/repo#12 or its github.com link.", "GitHub issue 或 PR 要寫成 owner/repo#12 或它的 github.com 連結。"); return g; }
  if (o.kind === "file") { const p = str(o.path); if (!isPath(p) || p.length > REF_MAX) throw bad("A file is an absolute path, or one that starts with ~/.", "檔案要是絕對路徑，或以 ~/ 開頭。"); return { kind: "file", path: p }; }
  if (o.kind === "text") {
    if (typeof o.text !== "string" || !o.text.trim()) throw bad("Paste the text first.", "請先貼上文字。");
    if (Buffer.byteLength(o.text) > MAX_BYTES) throw tooBig();
    return { kind: "text", text: o.text };
  }
  if (o.kind === "url") {
    const v = str(o.url), g = gh(v); if (g) return g;
    let u: URL | null = null; try { u = new URL(v); } catch {}
    if (!u || (u.protocol !== "http:" && u.protocol !== "https:") || v.length > REF_MAX) throw bad("A link must be an http(s) URL.", "連結要是 http(s) 網址。");
    return { kind: "url", url: v };
  }
  throw bad("Unknown source: use a GitHub issue or PR, a file path, text or a link.", "看不懂這個來源：請用 GitHub issue 或 PR、檔案路徑、文字或連結。");
}

export type ReadDeps = {
  /** GitHub's API; absent: GitHub reads answer "not connected" (tests never reach the network) */
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** Studio's GitHub token (src/github.ts findToken) */
  token?: () => string | null;
  /** runs textutil; defaults to the folder picker's spawnRun (argument vector, no shell) */
  run?: PickRun;
  platform?: string;
  home?: string;
  signal?: AbortSignal;
};
const TEXTUTIL = [".docx", ".doc", ".rtf", ".odt"], PLAIN = [".md", ".markdown", ".txt"], HTML = [".html", ".htm"];

/** read a source and draft from it; changes nothing */
export async function intake(source: unknown, d: ReadDeps = {}): Promise<Draft & { from: { kind: Parsed["kind"]; label: string } }> {
  const p = parseSource(source);
  if (p.kind === "text") return { ...draftFromText({ text: p.text, source: { kind: "text" } }), from: { kind: "text", label: "" } };
  if (p.kind === "url") return { ...draftFromText({ text: "", source: { kind: "url", url: p.url } }), from: { kind: "url", label: p.url } };
  if (p.kind === "github") {
    const g = await readGithub(p, d);
    return { ...draftFromText({ text: g.body, title: g.title, source: { kind: "github", ref: `${p.owner}/${p.repo}#${p.number}`, url: g.url, pr: g.pr } }), from: { kind: "github", label: `${p.owner}/${p.repo}#${p.number}` } };
  }
  const text = await readFile(p.path, d);
  return { ...draftFromText({ text, source: { kind: "file", path: p.path } }), from: { kind: "file", label: p.path } };
}

async function readGithub(p: { owner: string; repo: string; number: number }, d: ReadDeps) {
  const token = d.token?.() ?? null;
  if (!d.fetch || !token) throw new IntakeError(503, "notConnected", "GitHub is not connected. Connect it in Settings, or paste the issue's text.", "GitHub 沒連上。請在設定裡連上，或把 issue 的文字貼上。");
  const failed = () => new IntakeError(502, "githubFailed", "GitHub could not be read just now. Try again, or paste the text.", "現在讀不到 GitHub。請再試一次，或把文字貼上。");
  const signal = d.signal ? AbortSignal.any([d.signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000);
  let r: Response;
  try { r = await d.fetch(`https://api.github.com/repos/${p.owner}/${p.repo}/issues/${p.number}`, { headers: githubHeaders(token), signal }); }
  catch { throw failed(); }
  if (r.status === 404 || r.status === 410) throw new IntakeError(404, "notFound", `GitHub has no issue or PR ${p.owner}/${p.repo}#${p.number} that Studio's token can see.`, `GitHub 上找不到 ${p.owner}/${p.repo}#${p.number}，或 Studio 的 token 看不到它。`);
  if (!r.ok) throw failed();
  let j: any = null; try { const t = await r.text(); if (t.length > MAX_BYTES * 2) throw tooBig(); j = JSON.parse(t); } catch (e) { if (e instanceof IntakeError) throw e; throw failed(); }
  if (!j || typeof j !== "object" || typeof j.title !== "string") throw failed();
  const body = typeof j.body === "string" ? j.body : "";
  if (Buffer.byteLength(body) > MAX_BYTES) throw tooBig();
  return { title: j.title as string, body, url: typeof j.html_url === "string" && /^https:\/\/github\.com\//.test(j.html_url) ? j.html_url as string : `https://github.com/${p.owner}/${p.repo}/issues/${p.number}`, pr: !!j.pull_request };
}

/** At most MAX_BYTES + 1 bytes of a regular file, from one descriptor: opened without blocking (a FIFO answers at once)
 *  and without following a link at the last step, checked with fstat on that same descriptor, so nothing can be swapped
 *  in between the check and the read. A symlink is followed only by realpath, and its target's extension decides. */
function readBytes(full: string): { bytes: Buffer; ext: string } {
  let real: string; try { real = realpathSync(full); } catch { throw new IntakeError(404, "notFound", "There is no file at that path.", "這個路徑沒有檔案。"); }
  // the target's type first: a link to a device or anything Studio does not read is never opened
  const ext = extname(real).toLowerCase();
  if (![...PLAIN, ...HTML, ...TEXTUTIL].includes(ext)) {
    // a folder is said so (stat reads the entry, it opens nothing)
    let dir = false; try { dir = statSync(real).isDirectory(); } catch {}
    throw dir ? new IntakeError(400, "folder", "That is a folder. Choose one file.", "這是資料夾，請選一個檔案。") : unsupportedType(ext);
  }
  let fd: number;
  try { fd = openSync(real, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW); }
  catch (e: any) { throw e?.code === "ENOENT" ? new IntakeError(404, "notFound", "There is no file at that path.", "這個路徑沒有檔案。") : new IntakeError(400, "unreadable", "Studio could not read that file.", "Studio 讀不了這個檔案。"); }
  try {
    const st = fstatSync(fd);
    if (st.isDirectory()) throw new IntakeError(400, "folder", "That is a folder. Choose one file.", "這是資料夾，請選一個檔案。");
    if (!st.isFile()) throw new IntakeError(400, "notAFile", "That is not a regular file.", "這不是一般檔案。");
    if (st.size > MAX_BYTES) throw tooBig();
    const buf = Buffer.alloc(MAX_BYTES + 1); let n = 0;
    for (;;) { let r = 0; try { r = readSync(fd, buf, n, buf.length - n, null); } catch { throw new IntakeError(400, "unreadable", "Studio could not read that file.", "Studio 讀不了這個檔案。"); } if (r <= 0) break; n += r; if (n >= buf.length) break; }
    if (n > MAX_BYTES) throw tooBig();
    return { bytes: buf.subarray(0, n), ext };
  } finally { closeSync(fd); }
}
const unsupportedType = (ext: string) => ext === ".pdf"
  ? new IntakeError(400, "unsupportedType", "Studio does not read PDF. Copy its text and paste it.", "Studio 不讀 PDF。請複製文字貼上。")
  : new IntakeError(400, "unsupportedType", "Studio reads .md, .txt, .html, .docx, .doc, .rtf and .odt files. For anything else, paste the text.", "Studio 讀得了 .md、.txt、.html、.docx、.doc、.rtf、.odt 檔，其他格式請貼上文字。");

async function readFile(path: string, d: ReadDeps): Promise<string> {
  const full = path.startsWith("~/") ? (d.home ?? homedir()) + path.slice(1) : path;
  const { bytes, ext } = readBytes(full), raw = () => bytes.toString("utf8");
  if (PLAIN.includes(ext)) return raw();
  if (HTML.includes(ext)) return htmlToText(raw());
  // .docx .doc .rtf .odt
  // a Confluence "Export to Word" .doc is really HTML (MIME): textutil "succeeds" on it and answers the MIME source
  const htmlish = () => { if (ext !== ".doc") return null; const t = raw(); return /<html[\s>]/i.test(t) ? htmlToText(mimeHtml(t)) : null; };
  const h = htmlish(); if (h !== null) return h;
  if ((d.platform ?? process.platform) !== "darwin") throw new IntakeError(501, "unsupported", `Reading ${ext} files works on macOS only. Copy the text and paste it.`, `只有 macOS 能讀 ${ext} 檔。請複製文字貼上。`);
  // textutil reads Studio's own copy of the bytes checked above; -noload -nostore: it fetches nothing the document
  // points at (an <img> or <link> in an HTML file named .docx) and keeps nothing
  const dir = mkdtempSync(join(tmpdir(), "crew-textutil-")), copy = join(dir, `document${ext}`);
  try {
    writeFileSync(copy, bytes, { mode: 0o600 });
    const r = await (d.run ?? spawnRun)("textutil", ["-noload", "-nostore", "-convert", "txt", "-stdout", copy], { timeoutMs: 30_000, signal: d.signal, maxOut: MAX_BYTES + 1 });
    if (r.code !== 0 || r.timedOut) throw new IntakeError(400, "unreadable", "textutil could not read that file. Copy the text and paste it.", "textutil 讀不了這個檔案。請複製文字貼上。");
    if (r.stdout.length > MAX_BYTES) throw tooBig();
    return r.stdout;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** the HTML of a MIME (quoted-printable) document, as Confluence's Word export writes it; plain HTML unchanged */
export function mimeHtml(s: string): string {
  if (!/^MIME-Version:/im.test(s.slice(0, 2000))) return s;
  const qp = /Content-Transfer-Encoding:\s*quoted-printable/i.test(s);
  let t = qp ? s.replace(/=\r?\n/g, "") : s;
  const a = t.search(/<html[\s>]/i), b = t.search(/<\/html>/i);
  if (a >= 0) t = t.slice(a, b > a ? b + 7 : undefined);
  if (!qp) return t;
  return t.replace(/(?:=[0-9A-F]{2})+/g, (m) => Buffer.from(m.split("=").slice(1).map((x) => parseInt(x, 16))).toString("utf8"));
}

// ---------- HTML → text ----------
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return m; } }
  return ENT[e.toLowerCase()] ?? m;
});
/** `s` without each `open`…`close` span (case-insensitive); an unclosed one is kept. Found with indexOf, so a run of
 *  unclosed openers costs one scan, not one per opener. `tag`: open and close are tag names ("<head", "</head"), so
 *  "<head" is not "<header", and the end tag runs to its ">" ("</script >", "</script\n>"). */
export function dropSpans(s: string, open: string, close: string, tag = false): string {
  const low = s.toLowerCase(), o = open.toLowerCase(), c = close.toLowerCase(), out: string[] = []; let i = 0, from = 0;
  const named = (at: number) => !/[a-z0-9-]/.test(low[at] ?? "");
  /** where the close at or after `at` ends, or -1 */
  const closeEnd = (at: number) => {
    for (let b = low.indexOf(c, at); b >= 0; b = low.indexOf(c, b + c.length)) {
      if (!tag) return b + c.length;
      if (!named(b + c.length)) continue;
      const gt = low.indexOf(">", b + c.length); return gt < 0 ? -1 : gt + 1;
    }
    return -1;
  };
  for (;;) {
    const a = low.indexOf(o, from); if (a < 0) break;
    if (tag && !named(a + o.length)) { from = a + o.length; continue; }
    const e = closeEnd(a + o.length); if (e < 0) break;
    out.push(s.slice(i, a), " "); i = from = e;
  }
  out.push(s.slice(i)); return out.join("");
}
const BLOCK = new Set(["p", "div", "ul", "ol", "table", "thead", "tbody", "section", "article", "blockquote", "pre", "header", "footer", "main", "body", "html", "dl", "dd", "dt", "figure", "hr"]);
/** HTML as Markdown-ish text: headings become "#", list items "- ", checkboxes (an <input type=checkbox>, or a Confluence
 *  task list item) "[ ]"/"[x]", http(s) links "[text](url)"; scripts, styles and the head are dropped, the rest is text.
 *  One pass over the tags with indexOf: no regular expression runs across the document, so no input makes it slow. */
export function htmlToText(html: string): string {
  let s = dropSpans(String(html ?? ""), "<!--", "-->");
  for (const t of ["script", "style", "head", "title", "noscript"]) s = dropSpans(s, `<${t}`, `</${t}`, true);
  s = s.replace(/\s+/g, " ");
  const out: string[] = []; let i = 0, link: { href: string; at: number } | null = null;
  // a link's text broken over lines (a <br> inside it) keeps its text and the bare URL: "[..](..)" never spans lines
  const closeLink = () => { if (!link) return; const t = decode(out.splice(link.at).join("")).trim(), u = decode(link.href);
    out.push(!t || t === u ? ` ${u} ` : t.includes("\n") ? `${t} ${u} ` : `[${t.replace(/[[\]]/g, "")}](${u})`); link = null; };
  for (;;) {
    const lt = s.indexOf("<", i); if (lt < 0) { out.push(s.slice(i)); break; }
    const gt = s.indexOf(">", lt); if (gt < 0) { out.push(s.slice(i)); break; }
    out.push(s.slice(i, lt)); i = gt + 1;
    // only the start of a tag is read: its name and at most 4,000 characters of attributes
    const tag = s.slice(lt + 1, Math.min(gt, lt + 4001)), m = /^(\/?)([a-zA-Z][a-zA-Z0-9]{0,15})/.exec(tag);
    if (!m) { out.push(s.slice(lt, gt + 1)); continue; }
    const end = m[1] === "/", name = m[2].toLowerCase(), attrs = tag.slice(m[0].length);
    // an unclosed <a> ends at the next block, list item, heading or table cell, never swallowing the rest
    if (BLOCK.has(name) || name === "li" || name === "tr" || name === "td" || name === "th" || /^h[1-6]$/.test(name)) closeLink();
    if (name === "a") { if (end) closeLink(); else { closeLink(); const h = /\bhref\s{0,5}=\s{0,5}["'](https?:\/\/[^"']{1,2100})["']/i.exec(attrs); if (h) link = { href: h[1], at: out.length }; } continue; }
    if (name === "input") { if (/type\s{0,5}=\s{0,5}["']?checkbox/i.test(attrs)) out.push(/\bchecked\b/i.test(attrs) ? "[x] " : "[ ] "); else out.push(" "); continue; }
    if (name === "li") { out.push(end ? "\n" : /data-inline-task-id/i.test(attrs) ? (/class\s{0,5}=\s{0,5}["'][^"']{0,500}\bchecked\b/i.test(attrs) ? "\n- [x] " : "\n- [ ] ") : "\n- "); continue; }
    const hn = /^h([1-6])$/.exec(name);
    if (hn) { out.push(end ? "\n\n" : `\n\n${"#".repeat(Number(hn[1]))} `); continue; }
    if (name === "br") out.push("\n");
    else if (BLOCK.has(name)) out.push("\n\n");
    else if (name === "tr") out.push("\n");
    else if (end && (name === "td" || name === "th")) out.push("  ");
  }
  closeLink();
  s = decode(out.join(""));
  return s.split("\n").map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ---------- drafting ----------
/** the level of a heading that was a plain line: any real heading ends its section, and so does the next paragraph */
const LOOSE = 7;
type Line = { kind: "h" | "check" | "item" | "text" | "gap"; text: string; level?: number; checked?: boolean };
const GOAL_HEADS = ["goal", "goals", "summary", "overview", "why", "background", "目标", "目標", "背景", "摘要", "概述", "为什么", "為什麼"];
const DONE_HEADS = ["acceptance criteria", "definition of done", "done when", "success criteria", "验收条件", "驗收條件", "完成条件", "完成條件", "成功标准", "成功標準", "dod"];
const norm = (s: string) => trimSet(plain(s).toLowerCase(), ":：。.!?！？").trim();
/** a heading names one of the keys: exactly, or the key then a space or a bracket ("Acceptance criteria (v1)") */
const named = (heading: string, keys: string[]) => { const h = norm(heading); return keys.some((k) => h === k || (h.startsWith(k) && /^[\s(（\-—–:：]/.test(h.slice(k.length)))); };
/** Markdown inline marks dropped: links keep their text, emphasis and code their content */
// every quantifier is bounded, so an unclosed "[" or "**" costs at most a few hundred steps, never the rest of the line
export const plain = (s: string) => s.replace(/!\[[^\]\n]{0,500}\]\([^)\s]{0,2000}\)/g, "").replace(/\[([^\]\n]{0,500})\]\([^)\s]{0,2000}\)/g, "$1")
  .replace(/(\*\*|__)([^\n]{1,500}?)\1/g, "$2").replace(/`([^`\n]{0,500})`/g, "$1").replace(/\s+/g, " ").trim();
/** a string without the trailing characters in `set`, by a loop: a regular expression ending in "+$" is quadratic on a
 *  long run of them that does not end the string */
const trimSet = (s: string, set: string) => { let e = s.length; while (e > 0 && set.includes(s[e - 1])) e--; return s.slice(0, e); };
/** lines longer than this are text only: no heading, list or link is looked for in them */
const LONG_LINE = 8192;

function lines(text: string): Line[] {
  const src = dropSpans(String(text ?? "").replace(/\r\n?/g, "\n"), "<!--", "-->").replace(/^---\n[\s\S]*?\n---\n/, "");
  const out: Line[] = []; let fence = false;
  for (const l of src.split("\n")) {
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; out.push({ kind: "gap", text: "" }); continue; }
    if (fence || !l.trim() || /^\s*([-*_])(\s*\1){2,}\s*$/.test(l) || /^\s*\|/.test(l)) { out.push({ kind: "gap", text: "" }); continue; }
    let m: RegExpExecArray | null;
    if (l.length > LONG_LINE) { out.push({ kind: "text", text: l }); continue; }
    if ((m = /^ {0,3}(#{1,6})[ \t]+(.*)$/.exec(l))) {
      // the closing #s and spaces are dropped by a loop: a lazy group before "\s*#*\s*$" is cubic on a run of spaces
      let t = m[2].trimEnd(); const h = trimSet(t, "#"); if (h === "" || /\s$/.test(h)) t = h.trimEnd();
      out.push({ kind: "h", level: m[1].length, text: t }); continue; }
    if ((m = /^\s*(?:[-*+•◦▪‣]|\d+[.)])\s+\[([ xX])\]\s+(.+)$/.exec(l))) { out.push({ kind: "check", text: m[2], checked: m[1] !== " " }); continue; }
    if ((m = /^\s*(?:[-*+•◦▪‣]|\d+[.)])\s+(.+)$/.exec(l))) { out.push({ kind: "item", text: m[1] }); continue; }
    // a line that is only a section name ("Acceptance criteria", "**Goal:**") is that section's heading: Word headings
    // come out of textutil as plain lines
    const t = l.replace(/^\s*>\s?/, ""), n = t.length <= 200 ? norm(t) : "";
    if (n.length <= 40 && n && [...GOAL_HEADS, ...DONE_HEADS].includes(n)) { out.push({ kind: "h", level: LOOSE, text: t }); continue; }
    out.push({ kind: "text", text: t });
  }
  return out;
}
/** the paragraph that starts at line i: its text lines joined */
const paraAt = (L: Line[], i: number) => { const p: string[] = []; for (let j = i; j < L.length && L[j].kind === "text"; j++) p.push(L[j].text); return plain(p.join(" ")); };
/** at most n characters, cut after the last sentence end when it has to be cut, else between two words */
function sentences(s: string, n: number) {
  if (s.length <= n) return s;
  const head = s.slice(0, n); let at = -1;
  for (let i = head.length - 1; i > 0; i--) if ("。！？".includes(head[i]) || (".!?".includes(head[i]) && (i + 1 >= s.length || /\s/.test(s[i + 1])))) { at = i; break; }
  if (at >= n / 10) return head.slice(0, at + 1);
  const sp = /\s/.test(s[n] ?? "") ? n : head.lastIndexOf(" ");
  return (sp >= n / 2 ? head.slice(0, sp) : head).trim();
}
/** a paragraph that can be a goal: more than links, and not a lead-in to what follows ("Steps:", "如下：") */
const prose = (p: string) => !/[:：]$/.test(p) && !!p.replace(/https?:\/\/\S+/g, "").replace(/[\s|:;,.\-–—]+/g, "");
const TRAIL = ".,;:!?)]}'\"。，；：！？」』）】>";

/** The draft Studio offers (spec §4): nothing that is not in the text; an empty field stays empty and a note says so. */
export function draftFromText(a: { text: string; title?: string; source: DraftSource }): Draft {
  const L = lines(a.text), notes: Note[] = [];
  // title: GitHub's, else the first "# " heading, else the first line with text
  let title = (a.title ?? "").trim(), titleLine = -1;
  if (!title) { titleLine = L.findIndex((l) => l.kind === "h" && l.level === 1); if (titleLine < 0) titleLine = L.findIndex((l) => l.kind !== "gap"); title = titleLine >= 0 ? plain(L[titleLine].text) : ""; }
  // a title taken from a line of text ends at a sentence when it has to be cut
  title = (titleLine >= 0 && L[titleLine].kind === "text" ? sentences(title, TITLE_MAX) : title.slice(0, TITLE_MAX)).trim();

  // goal: the first paragraph under a Goal/Summary/… heading, else the first paragraph after the title
  let goal = "";
  for (let i = 0; i < L.length && !goal; i++) if (L[i].kind === "h" && named(L[i].text, GOAL_HEADS))
    for (let j = i + 1; j < L.length && L[j].kind !== "h"; j++) if (L[j].kind === "text" && L[j - 1].kind !== "text" && prose(paraAt(L, j))) { goal = paraAt(L, j); break; }
  if (!goal) {
    let j = titleLine + 1;
    // the title is the start of a paragraph: the goal is the rest of it when the title ends a line or a sentence (never a
    // copy of the title), the whole paragraph when the title had to be cut mid-sentence
    if (titleLine >= 0 && L[titleLine].kind === "text") {
      const para = paraAt(L, titleLine), clean = title === plain(L[titleLine].text) || /[。！？.!?]$/.test(title);
      if (para.length > title.length) goal = clean && para.startsWith(title) ? para.slice(title.length).trim() : para;
      while (j < L.length && L[j].kind === "text") j++;
    }
    for (; j < L.length && !goal; j++) if (L[j].kind === "text" && L[j - 1]?.kind !== "text" && prose(paraAt(L, j))) goal = paraAt(L, j);
  }
  goal = sentences(goal, GOAL_MAX);

  // done: every checkbox, and the list items under an Acceptance criteria/Definition of done/… heading
  const done: { text: string; checked: boolean }[] = [], seen = new Map<string, number>(); let more = 0, under = 0;
  for (const l of L) {
    if (l.kind === "h") { if (under && l.level! <= under) under = 0; if (named(l.text, DONE_HEADS)) under = l.level!; continue; }
    if (under === LOOSE && l.kind === "text") under = 0;
    if (l.kind !== "check" && !(l.kind === "item" && under)) continue;
    const text = plain(l.text).slice(0, DONE_MAX).trim(); if (!text) continue;
    const k = text.toLowerCase(), at = seen.get(k);
    if (at !== undefined) { if (l.checked) done[at].checked = true; continue; }
    if (done.length >= MAX_DONE) { more++; continue; }
    seen.set(k, done.length); done.push({ text, checked: !!l.checked });
  }

  // materials: the source first, then the http(s) links in the text
  const materials: DraftMaterial[] = [], src = a.source;
  if (src.kind === "github") materials.push(src.pr ? { kind: "pr", ref: src.ref, title: `${src.ref} ${title}`.trim().slice(0, MAT_TITLE_MAX) } : { kind: "link", ref: src.url, title: `${src.ref} ${title}`.trim().slice(0, MAT_TITLE_MAX) });
  else if (src.kind === "file") materials.push({ kind: "file", ref: src.path, title: basename(src.path) });
  else if (src.kind === "url") materials.push({ kind: "link", ref: src.url, title: src.url.slice(0, MAT_TITLE_MAX) });
  const urls = new Set<string>(src.kind === "github" || src.kind === "url" ? [src.url] : []); let links = 0, moreLinks = 0;
  const link = (url: string, t: string) => {
    if (url.length > REF_MAX + 64) return; url = trimSet(url, TRAIL); if (url.length > REF_MAX || urls.has(url)) return;
    try { const u = new URL(url); if (u.protocol !== "http:" && u.protocol !== "https:") return; } catch { return; }
    urls.add(url); if (links >= MAX_LINKS) { moreLinks++; return; }
    links++; materials.push({ kind: "link", ref: url, title: (plain(t) || url).slice(0, MAT_TITLE_MAX) });
  };
  for (const l of L) {
    if (l.kind === "gap" || l.text.length > LONG_LINE) continue;
    const rest = l.text.replace(/(!?)\[([^\]\n]{0,500})\]\((https?:\/\/[^\s)]{1,2100})\)/g, (m, img: string, t: string, u: string) => { if (!img) link(u, t); return " "; });
    for (const m of rest.matchAll(/https?:\/\/[^\s<>()[\]"'`]{1,2100}/g)) link(m[0], trimSet(m[0], TRAIL));
  }

  const prs = src.kind === "github" && src.pr ? [src.ref] : [];
  if (src.kind === "url") notes.push({ code: "urlNotRead", en: "Studio does not sign in to websites, so it did not read this page. Paste its text to draft from it.", tw: "Studio 不登入網站，所以沒有讀這個頁面。把內容貼上，就能照它起草。" });
  if (!title) notes.push({ code: "noTitle", en: "No title found: give the Mission one.", tw: "沒有找到標題，請自己取一個。" });
  if (!goal && src.kind !== "url") notes.push({ code: "noGoal", en: "No goal found: write what done looks like, or leave it empty.", tw: "沒有找到目標：寫下做到什麼程度算完成，或先留空。" });
  if (!done.length) notes.push({ code: "noDone", en: "No done items found: add your own.", tw: "沒有找到完成條件，請自己加。" });
  if (more) notes.push({ code: "doneCapped", en: `Only the first ${MAX_DONE} done items were kept (${more} more in the document).`, tw: `只保留前 ${MAX_DONE} 條完成條件（文件裡還有 ${more} 條）。` });
  if (moreLinks) notes.push({ code: "linksCapped", en: `Only the first ${MAX_LINKS} links were kept (${moreLinks} more in the document).`, tw: `只保留前 ${MAX_LINKS} 個連結（文件裡還有 ${moreLinks} 個）。` });
  return { title, goal, done, materials, prs, notes };
}

