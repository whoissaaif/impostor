/**
 * What the room is waiting for, and for how long.
 *
 * On a passed device the clock is advisory: a table reads a verdict screen and
 * somebody presses on when they are ready. Online nothing may wait on a person,
 * because the person whose turn it is to press may have gone to the kitchen, and
 * one dropped phone must not end an evening. So **every phase has an end**, and
 * this file is the single place that says what it is.
 *
 * Pure, and free of a clock of its own: `now` arrives as an argument, the way
 * `game/` takes its randomness. One function, one table of durations, no
 * scattered `setTimeout`s to keep in step.
 */
import type { RoundState } from '@impostor/shared/game/round';
import type { PublicRules } from '@impostor/shared/protocol';

/**
 * How long a verdict stays up before the round moves on.
 *
 * Long enough to read who went out, what they were, and how close the counts
 * now are; short enough that nobody is waiting on it. This is the duration that
 * replaced a Next button, so it is the one most worth tuning from a real game.
 */
export const VERDICT_SECONDS = 8;

/** The impostors' one shot, once every one of them is out. */
export const FINAL_GUESS_SECONDS = 60;

/**
 * How long a reveal waits before giving up on somebody.
 *
 * Generous, because reading a card is the one moment a player genuinely needs
 * time and may be fumbling with a lock screen. When it runs out the round deals
 * on regardless: a player who never looked is a player who does not know the
 * word, which is a bad round for them and no reason to strand four others.
 */
export const REVEAL_SECONDS = 90;

/**
 * How long the table argues when the room has no discussion timer set.
 *
 * On a device the discussion timer is optional, because a human ends the
 * discussion by pressing "Vote now". Online there is no such human, so a null
 * timer would mean a phase with no exit. The rule stays optional — this is what
 * "off" means online, rather than a different setting.
 *
 * The host can now call the vote early, which is the real replacement for
 * that button. This stays underneath it: hurrying the room is a convenience,
 * and the clock is what guarantees the phase ends whether or not anybody
 * presses anything.
 */
export const DEFAULT_DISCUSSION_SECONDS = 120;

/**
 * How long one player has to type their clue.
 *
 * Brisk on purpose. A five-player lap stays under three minutes, and there is
 * little room to go and look the hint up in another tab — which is a thing a
 * typed game makes possible and a spoken one does not.
 *
 * The room's own lap timer does not apply here. That setting times a whole lap
 * of people talking over a call; a typed lap is a queue of turns, and the only
 * clock that means anything is the one on the person whose turn it is.
 */
export const CLUE_TURN_SECONDS = 30;

/** A deadline, as stored: when it fires, and what it is for. */
export interface Deadline {
  /** Epoch millis. */
  readonly at: number;
  /**
   * Which phase set it.
   *
   * Carried so a late alarm cannot apply the wrong transition: an alarm for a
   * clue lap that arrives after the round has already moved to the vote is
   * simply dropped. Without it, a slow alarm could end a lap that had already
   * ended, or skip a phase nobody had seen.
   */
  readonly phase: RoundState['phase']['kind'];
  /** Which vote the round was on, so a repeated phase gets a fresh deadline. */
  readonly votesHeld: number;
  /** Which lap, for the same reason. 0 outside a clue lap. */
  readonly lap: number;
  /**
   * Whose turn it was within the lap, counted from the start of the lap.
   *
   * A lap is not one deadline any more but one per speaker, and they are all
   * the same phase on the same lap — so without this the alarm that should
   * have forfeited the second player's turn would read as still current during
   * the third's and cut it short.
   */
  readonly turn: number;
}

/** How many seconds the given phase runs for, or null when it waits on nobody. */
export function secondsFor(round: RoundState, rules: PublicRules): number | null {
  switch (round.phase.kind) {
    case 'reveal':
      return REVEAL_SECONDS;
    case 'clue':
      // Per speaker when they are typed, per lap when they are spoken: a
      // Companion-mode lap is four people talking and has no queue to clock.
      return rules.typedClues ? CLUE_TURN_SECONDS : rules.lapTimerSeconds;
    case 'discussion':
      return rules.discussionTimerSeconds ?? DEFAULT_DISCUSSION_SECONDS;
    case 'tieVoided':
    case 'elimination':
      return VERDICT_SECONDS;
    case 'finalGuess':
      return FINAL_GUESS_SECONDS;
    case 'vote':
      // The one phase with no clock. Everybody votes at once and a missing
      // ballot abstains, so the vote closes when the living and present have
      // all cast — there is nothing here for a timer to rescue.
      return null;
    case 'over':
      return null;
    default: {
      const unreachable: never = round.phase;
      throw new Error(`No duration for ${JSON.stringify(unreachable)}`);
    }
  }
}

/** The deadline the given round should be running, or null. */
export function deadlineFor(
  round: RoundState,
  rules: PublicRules,
  now: number,
  turn = 0,
): Deadline | null {
  const seconds = secondsFor(round, rules);
  if (seconds === null) return null;
  return {
    at: now + seconds * 1000,
    phase: round.phase.kind,
    votesHeld: round.votesHeld,
    lap: round.phase.kind === 'clue' ? round.phase.lap : 0,
    turn: round.phase.kind === 'clue' ? turn : 0,
  };
}

/**
 * Whether a deadline still belongs to the round in front of it.
 *
 * An alarm can arrive after the thing it was set for has already happened —
 * the last ballot came in, the cards were all read — and applying it then would
 * end a phase nobody was in.
 */
export function stillApplies(deadline: Deadline, round: RoundState, turn = 0): boolean {
  if (deadline.phase !== round.phase.kind) return false;
  if (deadline.votesHeld !== round.votesHeld) return false;
  if (round.phase.kind !== 'clue') return deadline.lap === 0;
  return deadline.lap === round.phase.lap && deadline.turn === turn;
}

/** Seconds left on the round's clock, for the view. Never negative. */
export const secondsLeft = (deadline: Deadline | null, now: number): number | null =>
  deadline === null ? null : Math.max(0, Math.ceil((deadline.at - now) / 1000));
