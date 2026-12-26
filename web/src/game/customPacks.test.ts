import { describe, expect, it } from 'vitest';
import {
  allCategoryIds,
  blankPack,
  idFor,
  isCustom,
  label,
  MIN_WORDS,
  sanitised,
  validate,
  withId,
  type WordPack,
} from './customPacks';
import { deal } from './engine';
import { seeded, type SecretWord } from './model';
import { categories, draw, pack, pool } from './wordPacks';

/**
 * The web half of `CustomPacksTest.kt`: the same assertions in the same order,
 * because two implementations of one rulebook only stay honest if both suites
 * say the same thing.
 */

const entry = (word: string, ...hints: string[]): SecretWord => ({
  word,
  hints,
  category: 'custom:test',
});

const made = (...words: SecretWord[]): WordPack => ({
  id: 'custom:test',
  name: 'Test',
  words,
});

const good = made(
  entry('Trampoline', 'garden', 'spring', 'flip'),
  entry('Karaoke', 'courage', 'microphone', 'Tuesday'),
  entry('Sunburn', 'regret', 'peeling', 'factor'),
);

describe('a table-written category', () => {
  it('has nothing to report when it is well formed', () => {
    expect(validate(good)).toEqual([]);
  });

  it('rejects a hint that contains the word, in both directions', () => {
    const giveaway = made(entry('Sun', 'sunshine', 'warm', 'sky'), good.words[1]!, good.words[2]!);
    expect(validate(giveaway).some((p) => p.includes('gives it away'))).toBe(true);

    // The word holding the hint — "Antenna" with the hint "ant".
    const reverse = made(entry('Antenna', 'ant', 'signal', 'roof'), good.words[1]!, good.words[2]!);
    expect(validate(reverse).some((p) => p.includes('gives it away'))).toBe(true);
  });

  it('wants one-word hints but allows a multi-word answer', () => {
    const longHint = made(
      entry('Karaoke', 'liquid courage', 'microphone', 'Tuesday'),
      good.words[1]!,
      good.words[2]!,
    );
    expect(validate(longHint).some((p) => p.includes('more than one word'))).toBe(true);

    const longAnswer = made(
      entry('Mount Everest', 'queue', 'altitude', 'sherpa'),
      good.words[1]!,
      good.words[2]!,
    );
    expect(validate(longAnswer)).toEqual([]);
  });

  it('needs a name, enough words, and no duplicates', () => {
    expect(validate({ ...good, name: '   ' }).some((p) => p.includes('name'))).toBe(true);
    expect(
      validate({ ...good, words: good.words.slice(0, 2) }).some((p) =>
        p.includes(`at least ${MIN_WORDS}`),
      ),
    ).toBe(true);
    const twice = made(good.words[0]!, good.words[1]!, good.words[0]!);
    expect(twice && validate(twice).some((p) => p.includes('twice'))).toBe(true);
    const repeats = {
      ...good,
      words: good.words.map((w) => ({ ...w, hints: ['a', 'a', 'b'] })),
    };
    expect(validate(repeats).some((p) => p.includes('repeats a hint'))).toBe(true);
  });

  it('cannot share a name with a built-in category or another pack', () => {
    expect(validate({ ...good, name: 'Animals' }).some((p) => p.includes('already called'))).toBe(
      true,
    );
    const other: WordPack = { id: 'custom:other', name: 'Holiday', words: good.words };
    expect(
      validate({ ...good, name: 'holiday' }, [other]).some((p) => p.includes('already called')),
    ).toBe(true);
    // A pack does not clash with itself, or renaming would be impossible.
    expect(validate(good, [good])).toEqual([]);
  });

  it('gets a namespaced, readable id that never collides', () => {
    const first = idFor('Inside Jokes!', new Set());
    expect(first).toBe('custom:inside-jokes');
    expect(isCustom(first)).toBe(true);
    for (const c of categories) expect(isCustom(c)).toBe(false);

    const second = idFor('Inside Jokes', new Set([first]));
    expect(second).toBe('custom:inside-jokes-2');
    expect(idFor('inside jokes', new Set([first, second]))).toBe('custom:inside-jokes-3');

    // A name with nothing usable in it still yields something selectable.
    expect(idFor('!!!', new Set())).toBe('custom:pack');
  });

  it('keeps its id through a rename, because a selection points at it', () => {
    const id = idFor('Holiday', new Set());
    const renamed = withId({ id, name: 'Holiday 2024', words: good.words }, id);
    expect(renamed.id).toBe(id);
    expect(renamed.words.every((w) => w.category === id)).toBe(true);
  });
});

describe('sanitising a stored pack', () => {
  it('drops bad entries but keeps the category', () => {
    const clean = sanitised({
      id: 'custom:mixed',
      name: '  Mixed  ',
      words: [
        ...good.words,
        entry('Sun', 'sunshine', 'warm', 'sky'), // hint gives it away
        entry('', 'a', 'b', 'c'), // blank word
        entry('Trampoline', 'garden', 'spring', 'flip'), // duplicate
      ],
    });
    expect(clean).not.toBeNull();
    expect(clean!.name).toBe('Mixed');
    expect(clean!.words).toHaveLength(3);
    expect(clean!.words.every((w) => w.category === 'custom:mixed')).toBe(true);
  });

  it('refuses a pack left with too little, or an unnamespaced id', () => {
    expect(sanitised({ id: 'custom:thin', name: 'Thin', words: good.words.slice(0, 2) })).toBeNull();
    expect(sanitised({ ...good, id: 'animals' })).toBeNull();
    expect(sanitised({ ...good, name: '' })).toBeNull();
  });
});

describe('drawing from a table-written category', () => {
  const custom = [good];

  it('sits alongside the shipped ones', () => {
    expect(pack('custom:test', custom)).toHaveLength(3);
    // Derived from the shipped pack rather than hard-coded: adding words to the
    // content should not break a test about where a draw comes from.
    expect(pool(['animals', 'custom:test'], custom)).toHaveLength(
      pack('animals').length + good.words.length,
    );

    const rng = seeded(7);
    for (let i = 0; i < 50; i++) {
      const drawn = draw(['custom:test'], new Set(), rng, custom);
      expect(drawn).not.toBeNull();
      expect(drawn!.category).toBe('custom:test');
    }
  });

  it('runs dry exactly like a shipped one', () => {
    const used = new Set<string>();
    const rng = seeded(11);
    for (let i = 0; i < good.words.length; i++) {
      const drawn = draw(['custom:test'], used, rng, custom);
      expect(drawn).not.toBeNull();
      used.add(drawn!.word.toLowerCase());
    }
    expect(draw(['custom:test'], used, rng, custom)).toBeNull();
  });

  it('is empty rather than an error when the id is unknown', () => {
    expect(pack('custom:gone', custom)).toHaveLength(0);
    expect(draw(['custom:gone'], new Set(), seeded(1), custom)).toBeNull();
  });

  it('deals a round', () => {
    const rng = seeded(2026);
    const drawn = draw(['custom:test'], new Set(), rng, custom);
    expect(drawn).not.toBeNull();
    const state = deal(
      {
        playerNames: ['Aisha', 'Ben', 'Carla'],
        impostorCount: 1,
        clueLaps: 2,
        hintsForImpostors: true,
        impostorsKnowEachOther: false,
        clueTurnTimerSeconds: null,
        discussionTimerSeconds: null,
        categories: ['custom:test'],
      },
      drawn!,
      rng,
    );
    expect(state.secret.word).toBe(drawn!.word);
    expect([...state.impostorHints.values()].every((h) => drawn!.hints.includes(h))).toBe(true);
  });
});

describe("the editor's starting point", () => {
  it('is not yet saveable', () => {
    const blank = blankPack();
    expect(blank.words).toHaveLength(MIN_WORDS);
    expect(validate(blank).length).toBeGreaterThan(0);
    // A wholly blank row is not nagged about individually; the word count is.
    expect(validate(blank).some((p) => p.includes('at least'))).toBe(true);
  });

  it('falls back to the id so a chip is never blank', () => {
    expect(label('custom:test', [good])).toBe('Test');
    expect(label('animals', [good])).toBe('animals');
    expect(allCategoryIds([good])).toEqual([...categories, 'custom:test']);
  });
});
