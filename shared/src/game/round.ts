import type { EndReason, GameSettings, Player, Role, SecretWord, Winner } from './model';

/**
 * Where a round currently is: one case per screen, mirroring the Kotlin sealed
 * interface. A discriminated union gives TypeScript the same exhaustiveness
 * check Kotlin gets, so a missing screen is a type error rather than a blank
 * page.
 *
 * Note the two loops: `tieVoided` rejoins at `vote`, while an elimination that
 * does not end the round rejoins at `clue`.
 */
export type Phase =
  | { readonly kind: 'reveal'; readonly seenPlayerIds: ReadonlySet<number> }
  | {
      /**
       * One word each, spoken aloud, for as long as the lap timer runs.
       *
       * The app does not track whose turn it is: a lap is timed as a whole and
       * the table passes the device among themselves, so the only thing it has
       * to say is who begins.
       */
      readonly kind: 'clue';
      /** 1-based. A tie-break lap keeps the lap it interrupted and sets tieBreak. */
      readonly lap: number;
      /** Who is told to speak first, which is what stops a lap opening in silence. */
      readonly starterId: number;
      readonly tieBreak: boolean;
    }
  | { readonly kind: 'discussion' }
  | { readonly kind: 'vote'; readonly ballots: ReadonlyMap<number, number> }
  | {
      readonly kind: 'tieVoided';
      readonly tiedPlayerIds: readonly number[];
      readonly tally: ReadonlyMap<number, number>;
    }
  | {
      readonly kind: 'elimination';
      readonly playerId: number;
      readonly wasImpostor: boolean;
      readonly tally: ReadonlyMap<number, number>;
    }
  | { readonly kind: 'finalGuess' }
  | {
      readonly kind: 'over';
      readonly winner: Winner;
      readonly reason: EndReason;
      readonly guess: string | null;
    };

export interface RoundState {
  readonly settings: GameSettings;
  readonly secret: SecretWord;
  readonly players: readonly Player[];
  readonly phase: Phase;
  /** Impostor id to the single hint shown. Empty when hints are off. */
  readonly impostorHints: ReadonlyMap<number, string>;
  /**
   * Round-scoped, deliberately not vote-scoped. Resetting per vote would let a
   * table stall for ever by tying once in every cycle.
   */
  readonly tieAlreadyVoided: boolean;
  readonly votesHeld: number;
}

export const alive = (s: RoundState): Player[] => s.players.filter((p) => p.alive);

export const withRole = (s: RoundState, role: Role): Player[] =>
  s.players.filter((p) => p.role === role);

export const aliveInnocents = (s: RoundState): number =>
  alive(s).filter((p) => p.role === 'INNOCENT').length;

export const aliveImpostors = (s: RoundState): number =>
  alive(s).filter((p) => p.role === 'IMPOSTOR').length;

/** The innocents' win condition. Always checked before {@link impostorsAtParity}. */
export const allImpostorsCaught = (s: RoundState): boolean => aliveImpostors(s) === 0;

/**
 * The impostors' win condition: they can no longer be outvoted.
 *
 * Guarded by the impostor cap, a freshly dealt round can never satisfy this,
 * and it cannot hold at the same time as {@link allImpostorsCaught}.
 */
export const impostorsAtParity = (s: RoundState): boolean => {
  const bad = aliveImpostors(s);
  return bad > 0 && bad >= aliveInnocents(s);
};

/** How many innocents the table can still lose. This is the parity meter. */
export const wrongVotesRemaining = (s: RoundState): number =>
  aliveImpostors(s) === 0 ? 0 : aliveInnocents(s) - aliveImpostors(s);

export function player(s: RoundState, id: number): Player {
  const found = s.players.find((p) => p.id === id);
  if (!found) throw new Error(`No player with id ${id}`);
  return found;
}

/** Living players in turn order, starting from whoever the app named. */
export function speakingOrder(s: RoundState): Player[] {
  const living = alive(s);
  const phase = s.phase;
  if (phase.kind !== 'clue' || living.length === 0) return living;
  const start = Math.max(
    0,
    living.findIndex((p) => p.id === phase.starterId),
  );
  // Index is taken modulo the length, so each lookup is in range.
  return living.map((_, i) => living[(start + i) % living.length]!);
}

/** The secret word for an innocent; null for an impostor, who gets a hint instead. */
export const wordFor = (s: RoundState, id: number): string | null =>
  player(s, id).role === 'INNOCENT' ? s.secret.word : null;

/** Partner names an impostor may see, empty unless the table allowed it. */
export function partnersFor(s: RoundState, id: number): string[] {
  if (!s.settings.impostorsKnowEachOther || player(s, id).role !== 'IMPOSTOR') return [];
  return withRole(s, 'IMPOSTOR')
    .filter((p) => p.id !== id)
    .map((p) => p.name);
}
