import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// Temporary data for the Missions UI (tests/missions-ui.mjs): two Tasks and no Mission yet.
//   first   waits at a card ("Is this plan right?"), so the Mission that files it has one card waiting on the captain
//   second  answered and ended
// Every Task here waits at a card or has ended, so the server started on this data never launches an agent.
//   bun tests/missions-fixture.ts     prints {"data": …, "runs": {…}, "card": …}
import { harness, until, Y } from "./rt-harness";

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
  H.stop();
  return { data: H.data, runs: { first: first.id, second: second.id }, card };
}

if (import.meta.main) { const s = await seedMissions(); console.log(JSON.stringify(s)); process.exit(0); }
