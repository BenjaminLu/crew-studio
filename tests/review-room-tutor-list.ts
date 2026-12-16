import "./lib/isolated-env.mjs"; // first: tests never read the operator's .env
// The tutor picker's short list (src/domain/model-shortlist.ts; docs/units/review-room.md, "The tutor"): per provider only its
// current main models, derived from the ids this machine lists: effort, speed and thinking variants collapse into one entry, the
// newest version of each family wins; at most four a provider: `auto` when listed, the vendor's default family, then its first
// families in its own order (Claude: Opus, Sonnet, Haiku). Every other id stays pickable under "Other model…". Pure: no server.
//        bun tests/review-room-tutor-list.ts
import { suite } from "./rt-harness";
const { ok, end } = suite("review-room-tutor-list");
const { mainModels, variantBase, familyOf, MAIN_PER_PROVIDER, SPECIAL_PURPOSE } = await import("../src/domain/model-shortlist");

// ---------- the parts: a variant's base id, a base's family and version ----------
ok(variantBase("claude-opus-5-thinking-high-fast") === "claude-opus-5" && variantBase("gpt-5.5-extra-high-fast") === "gpt-5.5" && variantBase("claude-4.6-opus-high-thinking") === "claude-4.6-opus"
  && variantBase("composer-2.5-fast") === "composer-2.5" && variantBase("auto") === "auto" && variantBase("gpt-6-luna") === "gpt-6-luna" && variantBase("max") === "max",
  "a variant's effort, speed and thinking suffixes come off, in any order; a plain id is left as it is");
const f = (id: string) => JSON.stringify(familyOf(id));
ok(f("claude-opus-5-5") === '{"family":"claude-opus","version":[5,5]}' && f("claude-4.6-opus") === '{"family":"claude-opus","version":[4,6]}' && f("gpt-5.6-terra") === '{"family":"gpt-terra","version":[5,6]}'
  && f("claude-haiku-4-5-20251001") === '{"family":"claude-haiku","version":[4,5]}' && f("glm-5p3-flash") === '{"family":"glm-flash","version":[5,3]}',
  "a family is the id's words, its version the numbers (a dated snapshot is its alias's version)");

// ---------- a machine like the captain's: three vendors, hundreds of ids ----------
const claude = ["claude-opus-5-5", "claude-fable-5-2", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-1", "claude-haiku-4-5-20251001", "claude-sonnet-5", "claude-opus-5", "claude-opus-4-8", "claude-sonnet-4-6"];
const codex = ["gpt-reserve", "gpt-6-luna", "gpt-5.6-terra", "gpt-5.6-luna", "codex-auto-review"];
const efforts = (b: string, fast = true) => ["low", "medium", "high", "xhigh", "max"].flatMap((e) => fast ? [`${b}-${e}`, `${b}-${e}-fast`] : [`${b}-${e}`]);
const cursor = ["auto", "gpt-5.3-codex-low", "gpt-5.3-codex-low-fast", "gpt-5.3-codex", "gpt-5.3-codex-fast", "gpt-5.3-codex-high", "gpt-5.2", "composer-2.5", "claude-opus-5-thinking-high",
  "claude-opus-5-thinking-high-fast", ...efforts("gpt-5.6-sol"), ...efforts("claude-opus-5-5"), ...efforts("gpt-6.2-sol"), ...efforts("gpt-5.5"), "composer-2.5-fast", ...efforts("claude-sonnet-5-5", false), "gpt-5.1-low", "gpt-5.1", "gpt-5.1-high"];
const list = [...codex.map((model) => ({ provider: "codex", model })), ...claude.map((model) => ({ provider: "claude", model })), ...cursor.map((model) => ({ provider: "cursor", model }))];
const main = mainModels(list);
ok(JSON.stringify(main.filter((k) => k.startsWith("claude|"))) === JSON.stringify(["claude|claude-opus-5-5", "claude|claude-sonnet-5-5", "claude|claude-haiku-5-5"]),
  "claude: Opus, Sonnet and Haiku, the newest of each (older versions, dated snapshots and other families are under Other model…)", JSON.stringify(main));
ok(JSON.stringify(main.filter((k) => k.startsWith("codex|"))) === JSON.stringify(["codex|gpt-reserve", "codex|gpt-6-luna", "codex|gpt-5.6-terra"]),
  "codex: its first families as it lists them, an older version of one (gpt-5.6-luna) folded into the newest (gpt-6-luna); its special-purpose codex-auto-review is left out", JSON.stringify(main));
ok(JSON.stringify(main.filter((k) => k.startsWith("cursor|"))) === JSON.stringify(["cursor|auto", "cursor|gpt-5.3-codex", "cursor|gpt-5.5-medium", "cursor|composer-2.5"]),
  "cursor: auto first, then its first families with every effort and -fast variant folded into one entry (the plain id, else its medium effort) and the newest version of each (gpt-5.5 over gpt-5.2 and gpt-5.1)", JSON.stringify(main));
ok(main.length === 10 && main.length < list.length / 5 && ["codex", "claude", "cursor"].every((p) => main.filter((k) => k.startsWith(`${p}|`)).length <= MAIN_PER_PROVIDER),
  `the short list is ten entries out of the machine's list, at most ${MAIN_PER_PROVIDER} a provider`, `${main.length} of ${list.length}`);

// ---------- the vendor's default comes first; a short vendor list is shown whole ----------
{ const d = mainModels([{ provider: "codex", model: "gpt-reserve" }, { provider: "codex", model: "gpt-5.6-terra" }, { provider: "codex", model: "codex-auto-review" }, { provider: "codex", model: "gpt-6-luna", isDefault: true }, { provider: "codex", model: "gpt-5.6-luna" }]);
  ok(JSON.stringify(d) === JSON.stringify(["codex|gpt-6-luna", "codex|gpt-reserve", "codex|gpt-5.6-terra"]), "the vendor's default model's family is shown first, then its first families", JSON.stringify(d)); }
{ const sp = mainModels([{ provider: "codex", model: "codex-auto-review", isDefault: true }, { provider: "codex", model: "gpt-a-1" }, { provider: "codex", model: "gpt-b-1" }, { provider: "codex", model: "gpt-c-1" }, { provider: "codex", model: "gpt-d-1" }]);
  ok(SPECIAL_PURPOSE.test("codex-auto-review") && !SPECIAL_PURPOSE.test("gpt-6-luna") && JSON.stringify(sp) === JSON.stringify(["codex|gpt-a-1", "codex|gpt-b-1", "codex|gpt-c-1", "codex|gpt-d-1"]),
    "a special-purpose model (codex-auto-review) is never on the short list, not even as the vendor's default; the general ones fill it", JSON.stringify(sp)); }
{ const c = (def: string) => mainModels(claude.map((model) => ({ provider: "claude", model, ...(model === def ? { isDefault: true } : {}) })));
  ok(JSON.stringify(c("claude-sonnet-5-5")) === JSON.stringify(["claude|claude-sonnet-5-5", "claude|claude-opus-5-5", "claude|claude-haiku-5-5"])
    && JSON.stringify(c("claude-fable-5-2")) === JSON.stringify(["claude|claude-fable-5-2", "claude|claude-opus-5-5", "claude|claude-sonnet-5-5", "claude|claude-haiku-5-5"]),
    "Claude's default family comes first too, then the rest of Opus, Sonnet and Haiku (a default outside them is a fourth entry)", JSON.stringify([c("claude-sonnet-5-5"), c("claude-fable-5-2")])); }
{ const one = mainModels([{ provider: "claude", model: "claude-sonnet-5-5" }, { provider: "acme", model: "m-1" }]);
  ok(JSON.stringify(one) === JSON.stringify(["claude|claude-sonnet-5-5", "acme|m-1"]), "a vendor with one model shows it; a family missing on this machine is simply not there", JSON.stringify(one)); }
{ const other = mainModels([{ provider: "claude", model: "claude-x" }, { provider: "claude", model: "claude-y-2" }, { provider: "claude", model: "claude-y-1" }]);
  ok(JSON.stringify(other) === JSON.stringify(["claude|claude-x", "claude|claude-y-2"]), "a Claude list with none of Opus, Sonnet or Haiku falls back to its first families, never to nothing", JSON.stringify(other)); }
ok(mainModels([]).length === 0, "no facts, no short list");
end();
