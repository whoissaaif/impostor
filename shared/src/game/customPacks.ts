/**
 * Categories a table writes for itself, transliterated from the Kotlin in
 * `app/src/main/java/io/github/whoissaaif/impostor/game/CustomPacks.kt`.
 *
 * Same names, same rules, same order of checks as the Kotlin — the two
 * implementations are kept deliberately parallel, and this file is the contract
 * both of them enforce on content nobody has reviewed.
 */
import type { SecretWord } from './model';
import { categories as builtInCategories } from './wordPacks';

/**
 * A category the table wrote itself: a name, a stable id and its own words.
 *
 * Deliberately the same {@link SecretWord} the shipped packs use, so a custom
 * word is indistinguishable once dealt. Every word's `category` holds this
 * pack's `id`, which is what lets a drawn word still say where it came from.
 */
export interface WordPack {
  readonly id: string;
  readonly name: string;
  readonly words: readonly SecretWord[];
}

/**
 * Namespaces a custom id so it can never collide with a built-in category, and
 * so stored selections can be told apart without a second list.
 */
export const ID_PREFIX = 'custom:';

/** Below this a category is not worth selecting: it would repeat at once. */
export const MIN_WORDS = 3;

/** A ceiling only so a pathological paste cannot make the editor unusable. */
export const MAX_WORDS = 60;

export const MAX_NAME_LENGTH = 24;

export const HINTS_PER_WORD = 3;

export const isCustom = (categoryId: string): boolean => categoryId.startsWith(ID_PREFIX);

/** An empty row for the editor to start from: one word, three blank hints. */
export const blankWord = (): SecretWord => ({
  word: '',
  hints: Array.from({ length: HINTS_PER_WORD }, () => ''),
  category: '',
});

/** A pack the editor can open on "new": named by the table, not by us. */
export const blankPack = (): WordPack => ({
  id: '',
  name: '',
  words: Array.from({ length: MIN_WORDS }, blankWord),
});

/** Restamps every word with `id`. Used when a new pack is first given one. */
export const withId = (pack: WordPack, id: string): WordPack => ({
  ...pack,
  id,
  words: pack.words.map((entry) => ({ ...entry, category: id })),
});

/**
 * A readable, stable id derived from the name, disambiguated against `taken`.
 *
 * Derived from the name only once, when the pack is created. Recomputing it on
 * every rename would change the id a table's saved selection points at, silently
 * deselecting the category they had just renamed.
 */
export function idFor(name: string, taken: ReadonlySet<string>): string {
  const slug =
    name
      .toLowerCase()
      // Unicode-aware, to match Kotlin's Char.isLetterOrDigit(): a table
      // naming a category in its own script should still get a usable id.
      .replace(/[^\p{L}\p{N}]/gu, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, MAX_NAME_LENGTH) || 'pack';
  let candidate = ID_PREFIX + slug;
  let suffix = 2;
  while (taken.has(candidate)) {
    candidate = `${ID_PREFIX}${slug}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

/** What to print on a chip for any category id, built-in or written here. */
export const label = (categoryId: string, custom: readonly WordPack[]): string =>
  custom.find((p) => p.id === categoryId)?.name ?? categoryId;

/** Every selectable category: the shipped ones first, then the table's own. */
export const allCategoryIds = (custom: readonly WordPack[]): string[] => [
  ...builtInCategories,
  ...custom.map((p) => p.id),
];

/**
 * What is wrong with one entry, empty when it is playable.
 *
 * The secret word itself may be more than one word — "Mount Everest" is a
 * perfectly good entry for a table's own category — but a hint may not, because
 * the whole game is one spoken word each.
 */
export function wordProblems(entry: SecretWord): string[] {
  const problems: string[] = [];
  const word = entry.word.trim();
  if (word === '') return ['A word is missing'];

  if (entry.hints.length !== HINTS_PER_WORD) {
    problems.push(`${word} needs exactly ${HINTS_PER_WORD} hints`);
  }
  const hints = entry.hints.map((h) => h.trim());
  if (hints.some((h) => h === '')) problems.push(`${word} has a blank hint`);
  for (const hint of hints.filter((h) => h !== '')) {
    if (hint.includes(' ')) problems.push(`${word}: the hint "${hint}" is more than one word`);
    // Both directions, as the curated packs are checked. "Ant" with the hint
    // "antenna" fails, and that is the point: it gives it away.
    if (
      hint.toLowerCase().includes(word.toLowerCase()) ||
      word.toLowerCase().includes(hint.toLowerCase())
    ) {
      problems.push(`${word}: the hint "${hint}" gives it away`);
    }
  }
  const named = hints.filter((h) => h !== '').map((h) => h.toLowerCase());
  if (new Set(named).size !== named.length) problems.push(`${word} repeats a hint`);
  return problems;
}

/**
 * What is wrong with a whole pack, empty when it is ready to save.
 *
 * @param others the table's other packs, so two cannot share a name.
 */
export function validate(pack: WordPack, others: readonly WordPack[] = []): string[] {
  const problems: string[] = [];
  const name = pack.name.trim();
  if (name === '') problems.push('Give the category a name');
  else if (name.length > MAX_NAME_LENGTH) {
    problems.push(`Keep the name to ${MAX_NAME_LENGTH} characters`);
  }
  const lower = name.toLowerCase();
  const clashes =
    others.some((p) => p.id !== pack.id && p.name.trim().toLowerCase() === lower) ||
    builtInCategories.some((c) => c.toLowerCase() === lower);
  if (name !== '' && clashes) problems.push(`A category is already called "${name}"`);

  const filled = pack.words.filter((e) => e.word.trim() !== '');
  if (filled.length < MIN_WORDS) {
    problems.push(`Needs at least ${MIN_WORDS} words (has ${filled.length})`);
  }
  if (pack.words.length > MAX_WORDS) problems.push(`Takes at most ${MAX_WORDS} words`);

  const spellings = filled.map((e) => e.word.trim().toLowerCase());
  for (const spelling of new Set(spellings)) {
    if (spellings.filter((s) => s === spelling).length > 1) {
      problems.push(`"${spelling}" is in here twice`);
    }
  }

  for (const entry of pack.words) {
    if (entry.word.trim() !== '' || entry.hints.some((h) => h.trim() !== '')) {
      problems.push(...wordProblems(entry));
    }
  }
  return problems;
}

/**
 * Trims a pack down to what can safely be dealt, or null if too little is left.
 *
 * The editor only ever saves a pack that validates, so this is for stored data
 * that has outlived the code that wrote it. It drops bad entries rather than the
 * whole category, because losing one mistyped word costs the table less than
 * losing the evening's inside jokes — but a pack that would deal a word whose
 * hint gives it away is not kept at any size.
 */
export function sanitised(pack: WordPack): WordPack | null {
  const id = pack.id.trim();
  const name = pack.name.trim().slice(0, MAX_NAME_LENGTH);
  if (!isCustom(id) || name === '') return null;
  const seen = new Set<string>();
  const words: SecretWord[] = [];
  for (const raw of pack.words) {
    const entry: SecretWord = {
      word: raw.word.trim(),
      hints: raw.hints.map((h) => h.trim()),
      category: id,
    };
    if (wordProblems(entry).length > 0) continue;
    if (seen.has(entry.word.toLowerCase())) continue;
    seen.add(entry.word.toLowerCase());
    words.push(entry);
    if (words.length === MAX_WORDS) break;
  }
  return words.length < MIN_WORDS ? null : { id, name, words };
}
