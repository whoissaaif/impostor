/**
 * Session codes: the thing one person reads out and four people type in.
 *
 * The alphabet is the whole design. A code is shared over a voice call or a
 * group chat, so the pairs people mis-hear and mis-read are left out rather
 * than hoped about: `O`/`0`, `I`/`1`, `S`/`5`. What is left is 30 characters,
 * and four of them give 810,000 codes — far more than a party game will ever
 * hold at once, and short enough to say twice without anybody sighing.
 *
 * Note what this does *not* do: correct a lookalike somebody typed anyway. An
 * earlier draft mapped a typed `O` onto `Q` and `S` onto `2`, which is a guess
 * at what they meant — and a wrong guess puts a person in a stranger's lobby
 * rather than telling them to check the code. Leaving the lookalikes out of the
 * alphabet is the fix; "correcting" them afterwards is a second, worse one.
 *
 * A code is **not a secret**. It is pasted into group chats and read aloud. It
 * names a room; it does not authorise anything, and nothing valuable hangs off
 * guessing one — a guesser lands in a lobby where the host sees them arrive and
 * can remove them, and the secret word is gated by the projection rather than
 * by the code. What 810,000 buys against a guesser is simply that it is a lot
 * of doors to knock on for the chance to annoy five friends.
 */

/** 30 characters: no O, 0, I, 1, S or 5. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRTUVWXYZ2346789';

export const CODE_LENGTH = 4;

/** How many distinct codes exist: 30^4. */
export const CODE_SPACE = CODE_ALPHABET.length ** CODE_LENGTH;

/**
 * Tidies what somebody typed into something that can be looked up.
 *
 * Upper-cases and drops anything that is not a letter or a digit, because
 * people write `ab-cd` and `AB CD`. It does **not** validate: a half-typed code
 * comes back short rather than rejected, so the caller can tell "still typing"
 * from "no such room".
 */
export const normaliseCode = (typed: string): string =>
  typed.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Whether a tidied code could name a room at all. */
export const isCode = (code: string): boolean =>
  code.length === CODE_LENGTH && [...code].every((ch) => CODE_ALPHABET.includes(ch));

/**
 * A fresh code.
 *
 * Takes its randomness as an argument rather than reaching for `crypto`, for
 * the same reason the deal does: a test that cannot fix the code cannot assert
 * what happens when two rooms collide.
 *
 * @param random a source in [0, 1), like `Math.random`
 */
export function newCode(random: () => number = Math.random): string {
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    const at = Math.floor(random() * CODE_ALPHABET.length) % CODE_ALPHABET.length;
    out += CODE_ALPHABET[at]!;
  }
  return out;
}
