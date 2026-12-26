import { nextInt, type Rng, type SecretWord } from './model';
import { CATEGORIES, PACKS } from './words.generated';

/**
 * The curated word packs. Content is generated from the Kotlin packs, which are
 * the single source of truth; see scripts/sync-words.mjs.
 */
export const categories: readonly string[] = CATEGORIES;

export const pack = (category: string): readonly SecretWord[] =>
  PACKS[category.toLowerCase()] ?? [];

export const pool = (chosen: Iterable<string>): SecretWord[] =>
  [...chosen].flatMap((c) => [...pack(c)]);

/**
 * Draws a word the table has not had yet.
 *
 * Picks a category first and then a word within it, so a selection of six
 * categories does not quietly favour whichever one holds the most words.
 *
 * @returns null when every word in every chosen category is spent; the caller
 *   should then clear its history and draw again.
 */
export function draw(
  chosen: Iterable<string>,
  usedWords: ReadonlySet<string> = new Set(),
  rng: Rng = Math.random,
): SecretWord | null {
  const spent = new Set([...usedWords].map((w) => w.toLowerCase()));
  const open = [...chosen]
    .map((c) => c.toLowerCase())
    .filter((c) => pack(c).some((e) => !spent.has(e.word.toLowerCase())));
  if (open.length === 0) return null;
  const category = open[nextInt(rng, open.length)]!;
  const remaining = pack(category).filter((e) => !spent.has(e.word.toLowerCase()));
  return remaining[nextInt(rng, remaining.length)]!;
}
