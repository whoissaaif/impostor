import { nextInt, type Rng, type SecretWord } from './model';
import type { WordPack } from './customPacks';
import { CATEGORIES, PACKS } from './words.generated';

/**
 * The curated word packs. Content is generated from the Kotlin packs, which are
 * the single source of truth; see scripts/sync-words.mjs.
 *
 * Categories a table writes itself are not here: they live in storage and are
 * passed in as {@link WordPack}s, mirroring the Kotlin, where that is what keeps
 * the pure game package free of it. The import above is type-only, so the cycle
 * between these two files is erased at build time.
 */
export const categories: readonly string[] = CATEGORIES;

export const pack = (
  category: string,
  custom: readonly WordPack[] = [],
): readonly SecretWord[] => {
  const id = category.toLowerCase();
  return custom.find((p) => p.id === id)?.words ?? PACKS[id] ?? [];
};

export const pool = (chosen: Iterable<string>, custom: readonly WordPack[] = []): SecretWord[] =>
  [...chosen].flatMap((c) => [...pack(c, custom)]);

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
  custom: readonly WordPack[] = [],
): SecretWord | null {
  const spent = new Set([...usedWords].map((w) => w.toLowerCase()));
  const open = [...chosen]
    .map((c) => c.toLowerCase())
    .filter((c) => pack(c, custom).some((e) => !spent.has(e.word.toLowerCase())));
  if (open.length === 0) return null;
  const category = open[nextInt(rng, open.length)]!;
  const remaining = pack(category, custom).filter((e) => !spent.has(e.word.toLowerCase()));
  return remaining[nextInt(rng, remaining.length)]!;
}
