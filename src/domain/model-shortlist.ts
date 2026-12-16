// The tutor picker's short list (docs/units/review-room.md, "The tutor"): per provider, only its current main models, derived
// from the ids this machine lists. A vendor lists every effort and speed of a model as its own id (cursor: claude-opus-5-5-high,
// claude-opus-5-5-high-fast, …) and keeps older versions listed; the short list collapses those variants into one entry, keeps
// the newest version of each family, and takes the vendor's first few families in its own order. Every id stays pickable
// under "Other model…".

/** the most a provider shows: `auto` when listed, the vendor's default family, then its first families (or MAIN_FAMILIES) */
export const MAIN_PER_PROVIDER = 4;
/** The one curated part: a provider whose families are known by name shows these, in this order, after its default family,
 *  instead of its first few listed ones (Claude lists Opus, Sonnet and Haiku beside special-purpose families the captain does not
 *  pick as a tutor). A machine that lists none of them falls back to the first few, like any provider. */
export const MAIN_FAMILIES: Record<string, string[]> = { claude: ["opus", "sonnet", "haiku"] };
/** special-purpose families a vendor lists beside its general models (Codex's codex-auto-review reviews changes on its own):
 *  never on the short list, still pickable under "Other model…" */
export const SPECIAL_PURPOSE = /(?:^|-)auto-review$/;

const SUFFIX = /-(?:fast|thinking|none|minimal|low|medium|high|xhigh|extra-high|max)$/;
/** an id without its effort, speed and thinking suffixes: claude-opus-5-thinking-high-fast → claude-opus-5 */
export const variantBase = (id: string): string => { let s = id; for (let t = s.replace(SUFFIX, ""); t !== s && t; t = s.replace(SUFFIX, "")) s = t; return s; };
const VERSION = /^[vk]?\d+(?:[.p]\d+)*$/, DATE = /^\d{8}$/;
/** a base's family (its words) and version (its numbers): claude-4.6-opus → claude-opus [4, 6]; gpt-5.6-terra → gpt-terra [5, 6].
 *  A dated snapshot (claude-haiku-4-5-20251001) is the same version as its alias. */
export const familyOf = (base: string): { family: string; version: number[] } => {
  const parts = base.split("-"), words: string[] = [], version: number[] = [];
  for (const p of parts) { if (DATE.test(p)) continue; if (VERSION.test(p)) version.push(...p.replace(/^[vk]/, "").split(/[.p]/).map(Number)); else words.push(p); }
  return { family: words.join("-") || base, version };
};
const newer = (a: number[], b: number[]) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d > 0; } return false; };

type Listed = { provider: string; model: string; isDefault?: boolean };
/** the keys (`provider|model`) of the short list's models, in the order the picker shows them: per provider (in the order the
 *  providers are listed), at most MAIN_PER_PROVIDER: `auto` when the vendor lists it, the vendor's default family, then
 *  MAIN_FAMILIES or the vendor's first families in its own order. Each family is the listed id of its newest version (the base
 *  itself, else its medium or high effort, else its first variant that is not a fast one). */
export function mainModels(list: Listed[]): string[] {
  const out: string[] = [], providers = [...new Set(list.map((m) => m.provider))];
  for (const provider of providers) {
    const ids = list.filter((m) => m.provider === provider);
    const fams = new Map<string, { first: number; base: string; version: number[] }>();
    ids.forEach((m, i) => { const base = variantBase(m.model), { family, version } = familyOf(base), f = fams.get(family);
      if (!f) fams.set(family, { first: i, base, version }); else if (newer(version, f.version)) { f.base = base; f.version = version; } });
    const pickId = (base: string) => { const v = ids.filter((m) => variantBase(m.model) === base).map((m) => m.model);
      return v.find((m) => m === base) ?? v.find((m) => m === `${base}-medium`) ?? v.find((m) => m === `${base}-high`) ?? v.find((m) => !/-fast$/.test(m)) ?? v[0]; };
    const def = ids.find((m) => m.isDefault), defFam = def ? familyOf(variantBase(def.model)).family : null;
    const order = [...fams.entries()].sort((a, b) => a[1].first - b[1].first).map(([k]) => k).filter((k) => k !== "auto" && !SPECIAL_PURPOSE.test(k));
    const namedHit = (MAIN_FAMILIES[provider] ?? []).map((w) => order.find((k) => k.split("-").includes(w))).filter((k): k is string => !!k);
    const keep: string[] = [...(fams.has("auto") ? ["auto"] : []), ...(defFam && defFam !== "auto" && !SPECIAL_PURPOSE.test(defFam) ? [defFam] : [])];
    for (const k of namedHit.length ? namedHit : order) { if (keep.length >= MAIN_PER_PROVIDER) break; if (!keep.includes(k)) keep.push(k); }
    for (const k of keep) { const id = pickId(fams.get(k)!.base); if (id) out.push(`${provider}|${id}`); }
  }
  return out;
}
