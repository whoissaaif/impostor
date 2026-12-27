import { describe, expect, it } from 'vitest';
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  CODE_SPACE,
  isCode,
  newCode,
  normaliseCode,
} from './codes';
import { seeded } from './game/model';

describe('the code alphabet', () => {
  it('leaves out every character people mix up reading one aloud', () => {
    for (const ch of ['O', '0', 'I', '1', 'S', '5']) {
      expect(CODE_ALPHABET).not.toContain(ch);
    }
  });

  it('has no character twice, which would skew the draw', () => {
    expect(new Set(CODE_ALPHABET).size).toBe(CODE_ALPHABET.length);
  });

  it('is thirty characters, giving 810,000 codes', () => {
    expect(CODE_ALPHABET).toHaveLength(30);
    expect(CODE_SPACE).toBe(810_000);
  });
});

describe('generating a code', () => {
  it('is the right length and drawn only from the alphabet', () => {
    const rng = seeded(11);
    for (let i = 0; i < 500; i++) {
      const code = newCode(rng);
      expect(code).toHaveLength(CODE_LENGTH);
      expect(isCode(code)).toBe(true);
    }
  });

  it('reaches every character in the alphabet, so none is unreachable', () => {
    const rng = seeded(3);
    const seen = new Set<string>();
    for (let i = 0; i < 5000; i++) for (const ch of newCode(rng)) seen.add(ch);
    expect(seen.size).toBe(CODE_ALPHABET.length);
  });

  it('is deterministic for a fixed source, so a collision can be tested', () => {
    expect(newCode(seeded(42))).toBe(newCode(seeded(42)));
  });

  it('cannot run off the end of the alphabet on a source that returns 1', () => {
    // `Math.random` is documented as [0, 1), but the engine's own `nextInt`
    // takes a modulo for the same reason: a source that is wrong by a hair
    // should not produce `undefined`.
    expect(isCode(newCode(() => 0.9999999999))).toBe(true);
    expect(isCode(newCode(() => 1))).toBe(true);
    expect(isCode(newCode(() => 0))).toBe(true);
  });
});

describe('reading a typed code', () => {
  it('upper-cases and drops the punctuation people put in', () => {
    expect(normaliseCode('ab-cd')).toBe('ABCD');
    expect(normaliseCode(' a b c d ')).toBe('ABCD');
    expect(normaliseCode('ABCD\n')).toBe('ABCD');
  });

  it('hands back a half-typed code rather than rejecting it', () => {
    // "Still typing" and "no such room" are different answers, and the field
    // needs to tell them apart while somebody is mid-word.
    expect(normaliseCode('AB')).toBe('AB');
    expect(isCode(normaliseCode('AB'))).toBe(false);
  });

  it('does not guess at a lookalike somebody typed anyway', () => {
    // An earlier draft mapped O to Q and S to 2. A wrong guess puts a person in
    // a stranger's lobby instead of telling them to check the code, which is
    // worse than refusing: leaving the lookalikes out of the alphabet is the
    // fix, and "correcting" them afterwards is a second, worse one.
    expect(isCode(normaliseCode('ABC0'))).toBe(false);
    expect(isCode(normaliseCode('ABCO'))).toBe(false);
    expect(isCode(normaliseCode('ABCI'))).toBe(false);
    expect(isCode(normaliseCode('ABCS'))).toBe(false);
  });

  it('refuses anything that is not four characters of the alphabet', () => {
    for (const bad of ['', 'ABC', 'ABCDE', 'ABCDEF', '????', '-- --']) {
      expect(isCode(normaliseCode(bad))).toBe(false);
    }
    expect(isCode('ABCD')).toBe(true);
  });

  it('accepts a code somebody spaced or punctuated, which is most of them', () => {
    // Not a lapse in the line above: stripping separators is the forgiving
    // half, and it is safe precisely because it cannot turn one code into a
    // different valid one — only into itself or into nonsense.
    for (const typed of ['AB CD', 'ab-cd', 'a.b.c.d', ' ABCD ']) {
      expect(normaliseCode(typed)).toBe('ABCD');
      expect(isCode(normaliseCode(typed))).toBe(true);
    }
  });
});
