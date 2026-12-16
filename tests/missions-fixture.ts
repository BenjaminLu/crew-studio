import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// Temporary data for the Missions UI (tests/missions-ui.mjs): two Tasks and no Mission yet.
//   first   waits at a card ("Is this plan right?"), so the Mission that files it has one card waiting on the captain
//   second  answered and ended
// Every Task here waits at a card or has ended, so the server started on this data never launches an agent.
// And two documents outside Studio's data for its materials: fresh has no room; asked has one, with two page versions and one
// answered question, its explainer's state written as src/domain/review-explain.ts keeps it.
//   bun tests/missions-fixture.ts     prints {"data": …, "runs": {…}, "card": …, "files": {…}, "room": …}
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Projects } from "../src/doors";
import { installReviewRoom } from "../src/domain/review-room";
import { harness, until, Y } from "./rt-harness";

async function seedRoom(E: any, data: string) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "crew-missions-files-"))), fresh = join(dir, "cut-over.md"), asked = join(dir, "reconcile.md");
  const text = "# Reconcile\n\nOnly five fields are compared.\n"; writeFileSync(fresh, "# Cut-over\n\nOne week in parallel.\n"); writeFileSync(asked, text);
  const RR = installReviewRoom(E, { dataDir: data, projects: new Projects(data), github: () => null as any, dirRemote: () => "", ghToken: () => null });
  const { id } = await RR.openDoc({ name: "reconcile.md", base64: Buffer.from(text).toString("base64") }, "captain", { identity: `file:${asked}` });
  const head = RR.facts(id)!.head, at = "2026-12-14T02:00:00.000Z", baton = { id: "studio-baton", v: 1, name: "baton (built in)" }, slides = { id: "slides", v: 1, name: "slides" };
  const run = (n: number, kind: string, skill: any, x: any) => ({ n, kind, skill, status: "done", by: "captain", at, ended: at, provider: "codex", model: "stub", effort: null, confirm: "", limitMin: 30, rounds: [], cost: null, error: null, progress: [], from: null, version: null, head, ...x });
  const version = (n: number, skill: any) => ({ n, run: n, skill, at, entry: "index.html", kind: "html", files: [{ path: "index.html", bytes: 20, sha256: "" }], summary: "", from: null });
  const st = join(data, "review-room", "doc", `${id}-explain`);
  for (const n of [1, 2]) { mkdirSync(join(st, `v${n}`), { recursive: true }); writeFileSync(join(st, `v${n}`, "index.html"), `<h1>Page ${n}</h1>`); }
  writeFileSync(join(st, "state.json"), JSON.stringify({ schema: 1, selected: null, versions: [version(1, baton), version(2, slides)],
    runs: [run(1, "generate", baton, { version: 1 }), run(2, "generate", slides, { version: 2 }), run(3, "ask", baton, { from: 1, question: "Why <b>only</b> five fields?", answer: "The rest is derived." })] }));
  return { files: { fresh, asked }, room: id };
}

export async function seedMissions() {
  const H = await harness([
    Y({ id: "ask", name: "Ask the captain", roles: [], nodes: [
      { id: "plan", kind: "card", label: "Plan", args: { card_kind: "plan" }, card: { body: { en: "A fixture card: pick an option.", "zh-TW": "測試用卡片：請選一個選項。" }, title: { en: "Is this plan right?", "zh-TW": "這個計畫對嗎？" }, options: [{ id: "go", label: "Yes", labelZh: "Yes" }] }, x: 0, y: 0 },
      { id: "end", kind: "hook", label: "Done", x: 1, y: 0 }], edges: [["plan", "end", "go"]] })]);
  const E: any = H.engine;
  const first = E.start({ workflow: "ask", title: "Draft the cut-over plan", text: "Draft the cut-over plan" });
  const second = E.start({ workflow: "ask", title: "Write the release note", text: "Write the release note" });
  await until(() => [first, second].every((r) => E.get(r.id)?.status === "waiting"), 15000);
  await E.answer(E.cards.list({ run: second.id, open: true })[0].id, { choice: "go", by: "captain" });
  await until(() => E.get(second.id)?.status === "succeeded", 15000);
  const card = E.cards.list({ run: first.id, open: true })[0].id;
  const seeded = await seedRoom(E, H.data);
  H.stop();
  return { ...seeded, data: H.data, runs: { first: first.id, second: second.id }, card };
}

if (import.meta.main) { const s = await seedMissions(); console.log(JSON.stringify(s)); process.exit(0); }
