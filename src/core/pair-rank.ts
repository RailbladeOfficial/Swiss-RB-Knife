/* =============================================================================
   PAIR RANKING: which name usually goes with which
   -----------------------------------------------------------------------------
   Budget files an expense under a Category and a Source; Time Tracker files
   time under an Activity and a Project. Neither pairing is a rule (Walmart is
   groceries most weeks and household goods on some), so rather than make
   anyone declare it, this reads it off their own history:

     rankNames   the suggestion order for one field, given what the other
                 field holds: what you have used WITH it first, the rest by
                 how much you use them at all, then the never-used A-Z.
     usualPartner  the single best guess for the other field, for filling
                 it in when it is empty.

   HOW A USE IS SCORED. Every past use counts 1, so a habit built over years
   is never forgotten. A recent use counts extra, up to 5 for today, and the
   extra halves every 30 days. So twenty old uses of Household still beat two
   new ones of Groceries, but after about five Groceries in a month, Groceries
   leads: history matters, and a change of habit wins quickly.

   A LEAF: imports nothing, so both tools and the checks can load it.
============================================================================= */

/** One record: the name being ranked, the name it was filed with, and its
 *  day (YYYY-MM-DD). An empty partner is a record filed with nothing. */
export interface PairUse {
  name: string;
  partner: string;
  date: string;
}

const RECENT_EXTRA = 4;
const HALF_LIFE_DAYS = 30;
const DAY_MS = 86_400_000;

/** What one use is worth on `today`. */
export function useWeight(date: string, today: string): number {
  const age = Math.max(0, (Date.parse(today) - Date.parse(date)) / DAY_MS);
  if (!Number.isFinite(age)) return 1; // an unreadable date still counts once
  return 1 + RECENT_EXTRA * 0.5 ** (age / HALF_LIFE_DAYS);
}

const key = (s: string): string => s.trim().toLowerCase();

function scores(uses: PairUse[], today: string, partner: string | null): Map<string, number> {
  const out = new Map<string, number>();
  const p = partner === null ? null : key(partner);
  for (const use of uses) {
    if (!use.name.trim()) continue;
    if (p !== null && key(use.partner) !== p) continue;
    const k = key(use.name);
    out.set(k, (out.get(k) ?? 0) + useWeight(use.date, today));
  }
  return out;
}

/**
 * `names` (the choices on offer, in their display spelling) in suggestion
 * order. With `partner` empty, it is overall use; otherwise names used with
 * that partner lead, by how often, then everything else by overall use, then
 * A-Z. Every name in `names` comes back exactly once.
 */
export function rankNames(names: string[], uses: PairUse[], partner: string, today: string): string[] {
  const paired = partner.trim() ? scores(uses, today, partner) : new Map<string, number>();
  const overall = scores(uses, today, null);
  return [...names].sort((a, b) => {
    const pa = paired.get(key(a)) ?? 0;
    const pb = paired.get(key(b)) ?? 0;
    if (pa !== pb) return pb - pa;
    const oa = overall.get(key(a)) ?? 0;
    const ob = overall.get(key(b)) ?? 0;
    if (oa !== ob) return ob - oa;
    return a.localeCompare(b);
  });
}

/** The name most often filed with `partner`, from `names`, or null when it
 *  has never been filed with anything on offer. */
export function usualPartner(names: string[], uses: PairUse[], partner: string, today: string): string | null {
  if (!partner.trim()) return null;
  const paired = scores(uses, today, partner);
  let best: string | null = null;
  let bestScore = 0;
  for (const name of names) {
    const s = paired.get(key(name)) ?? 0;
    if (s > bestScore) {
      best = name;
      bestScore = s;
    }
  }
  return best;
}
