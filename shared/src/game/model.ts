/**
 * The game's vocabulary, transliterated from the Kotlin in
 * `app/src/main/java/io/github/whoissaaif/impostor/game/Model.kt`.
 *
 * The two implementations are kept deliberately parallel: same names, same
 * rules, same order of checks. That is the whole reason the Kotlin side is free
 * of Android imports.
 */

export type Role = 'INNOCENT' | 'IMPOSTOR';

export type Winner = 'INNOCENTS' | 'IMPOSTORS';

export type EndReason =
  /** Every impostor was voted out and their final guess missed. */
  | 'ALL_IMPOSTORS_CAUGHT'
  /** Caught, but they named the secret word and stole it. */
  | 'IMPOSTORS_GUESSED_WORD'
  /** The table voted out so many innocents that the counts went level. */
  | 'IMPOSTORS_REACHED_PARITY'
  /** The table deadlocked twice in one round. */
  | 'SECOND_TIE';

export interface Player {
  readonly id: number;
  readonly name: string;
  readonly role: Role;
  readonly alive: boolean;
}

export interface SecretWord {
  readonly word: string;
  readonly hints: readonly string[];
  readonly category: string;
}

export interface GameSettings {
  readonly playerNames: readonly string[];
  readonly impostorCount: number;
  readonly clueLaps: number;
  readonly hintsForImpostors: boolean;
  readonly impostorsKnowEachOther: boolean;
  /** Not optional: nothing else ends a clue lap. One of LAP_TIMER_CHOICES. */
  readonly lapTimerSeconds: number;
  /** null when the toggle is off. */
  readonly discussionTimerSeconds: number | null;
  readonly categories: readonly string[];
}

export const MIN_PLAYERS = 3;
/**
 * Twenty, not ten. The number is cheap; the cost is elsewhere and is handled:
 * the parity meter wraps, and there is a 15-minute lap, because the longest
 * lap used to leave a table of 20 thirty seconds a head to say one word in.
 * PLAYERS_PER_IMPOSTOR is unchanged, so 20 players may take six impostors —
 * the same ratio the game has always had, and it is the ratio the parity
 * guarantee rests on, not the count.
 */
export const MAX_PLAYERS = 20;
export const MIN_LAPS = 1;
export const MAX_LAPS = 3;

/** One impostor allowed per this many players. See {@link maxImpostors}. */
export const PLAYERS_PER_IMPOSTOR = 3;

/**
 * How long a clue lap runs, in seconds: three, five or ten minutes.
 *
 * A lap is timed as a whole rather than per speaker. Timing each turn meant a
 * countdown restarting under whoever happened to be talking, which reads as
 * pressure on that player rather than pace for the table, and it needed the app
 * to know whose turn it was.
 */
export const LAP_TIMER_CHOICES = [180, 300, 600, 900] as const;
export const DEFAULT_LAP_TIMER = 300;

/**
 * The most impostors a table can take.
 *
 * The divide-by-three cap is load-bearing, not cosmetic: it guarantees
 * innocents start at least twice the impostors, so a freshly dealt round can
 * never already satisfy {@link impostorsAtParity}.
 */
export function maxImpostors(settings: GameSettings): number {
  return Math.max(1, Math.floor(settings.playerNames.length / PLAYERS_PER_IMPOSTOR));
}

/** Human-readable problems; empty when the settings are playable. */
export function validate(settings: GameSettings): string[] {
  const problems: string[] = [];
  const count = settings.playerNames.length;
  if (count < MIN_PLAYERS) problems.push(`Needs at least ${MIN_PLAYERS} players`);
  if (count > MAX_PLAYERS) problems.push(`Takes at most ${MAX_PLAYERS} players`);
  if (settings.playerNames.some((name) => name.trim() === '')) {
    problems.push('Every player needs a name');
  }
  if (new Set(settings.playerNames).size !== count) problems.push('Two players share a name');
  if (settings.impostorCount < 1) problems.push('Needs at least one impostor');
  const cap = maxImpostors(settings);
  if (settings.impostorCount > cap) {
    problems.push(`At most ${cap} impostor(s) with ${count} players`);
  }
  if (settings.clueLaps < MIN_LAPS || settings.clueLaps > MAX_LAPS) {
    problems.push(`Clue laps must be ${MIN_LAPS} to ${MAX_LAPS}`);
  }
  if (settings.categories.length === 0) problems.push('Pick at least one category');
  if (!(LAP_TIMER_CHOICES as readonly number[]).includes(settings.lapTimerSeconds)) {
    problems.push('Pick a lap length');
  }
  const talk = settings.discussionTimerSeconds;
  if (talk !== null && (talk < 15 || talk > 600)) {
    problems.push('Discussion timer must be 15 to 600 seconds');
  }
  return problems;
}

/**
 * A seedable source of randomness, so tests are deterministic and the shuffle
 * can be checked for bias.
 */
export type Rng = () => number;

export function nextInt(rng: Rng, boundExclusive: number): number {
  return Math.floor(rng() * boundExclusive) % boundExclusive;
}

/** mulberry32: small, fast, and good enough for dealing cards. */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
