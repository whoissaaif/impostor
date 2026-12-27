/**
 * The security boundary: `RoundState` in, one player's `PlayerView` out.
 *
 * **A room never sends `RoundState`.** It holds the secret word, every role and
 * the live ballots; whatever a client renders, a client has, and any player can
 * read it in a devtools window. So the round stays on the server and each
 * player is sent only what they are entitled to.
 *
 * This file is also used by the local build, where there is no server and no
 * socket. That is deliberate: one render path serves both modes, so every local
 * round exercises the projection, and the two user interfaces cannot drift.
 *
 * Everything here is a pure function of the state. `game/` imports no clock and
 * neither does this — anything the round does not know arrives in
 * {@link RoomFacts}.
 */
import { awardPoints } from './game/engine';
import type { RoundState } from './game/round';
import {
  alive,
  aliveImpostors,
  aliveInnocents,
  partnersFor,
  player,
  wordFor,
  wrongVotesRemaining,
  type Phase,
} from './game/round';
import type {
  PlayerView,
  PublicPhase,
  RoomFacts,
  SelfView,
  TableEntry,
  TableView,
  TallyEntry,
} from './protocol';

/**
 * Whether the round has finished, which is the one point where everything is
 * disclosed: the result screen names the word and says who was who.
 */
const isOver = (state: RoundState): boolean => state.phase.kind === 'over';

/**
 * Whether this player may be told the secret word.
 *
 * An impostor is refused it **whether or not they are still alive**. Being
 * voted out reveals a role, not the answer, and the final guess is only a
 * guess if they still do not know it. This is the single easiest rule in the
 * file to break by accident, because an eliminated impostor sits in the ghost
 * channel with innocents who do know it.
 */
const mayKnowWord = (state: RoundState, playerId: number): boolean =>
  wordFor(state, playerId) !== null || isOver(state);

/** A `ReadonlyMap` tally in a shape JSON can carry, in a stable order. */
const tallyOf = (tally: ReadonlyMap<number, number>): TallyEntry[] =>
  [...tally.entries()]
    .map(([playerId, votes]) => ({ playerId, votes }))
    .sort((a, b) => b.votes - a.votes || a.playerId - b.playerId);

/**
 * The round's phase, as everybody may see it.
 *
 * The `switch` is exhaustive on purpose: a new case in `Phase` without a public
 * form stops the build here, which is the only place that catches a field
 * added to the round and forwarded to clients without anybody deciding to.
 */
export function publicPhase(state: RoundState): PublicPhase {
  const phase: Phase = state.phase;
  switch (phase.kind) {
    case 'reveal':
      // Who has read their card is not a secret — the local card grid shows it.
      // A Set would serialise to `{}`, so it is sent as a sorted array.
      return { kind: 'reveal', seenPlayerIds: [...phase.seenPlayerIds].sort((a, b) => a - b) };
    case 'clue':
      return {
        kind: 'clue',
        lap: phase.lap,
        starterId: phase.starterId,
        tieBreak: phase.tieBreak,
      };
    case 'discussion':
      return { kind: 'discussion' };
    case 'vote':
      // The count, never the contents. Who voted for whom is the game.
      return {
        kind: 'vote',
        ballotsIn: phase.ballots.size,
        ballotsNeeded: alive(state).length,
      };
    case 'tieVoided':
      return {
        kind: 'tieVoided',
        tiedPlayerIds: [...phase.tiedPlayerIds],
        tally: tallyOf(phase.tally),
      };
    case 'elimination':
      return {
        kind: 'elimination',
        playerId: phase.playerId,
        wasImpostor: phase.wasImpostor,
        tally: tallyOf(phase.tally),
      };
    case 'finalGuess':
      return { kind: 'finalGuess' };
    case 'over':
      return {
        kind: 'over',
        winner: phase.winner,
        reason: phase.reason,
        guess: phase.guess,
        word: state.secret.word,
        award: [...awardPoints(state)].map(([playerId, points]) => ({ playerId, points })),
      };
    default: {
      const unreachable: never = phase;
      throw new Error(`No public form for ${JSON.stringify(unreachable)}`);
    }
  }
}

/** This player's own card: the one thing they know that nobody else does. */
function selfView(state: RoundState, playerId: number): SelfView {
  const me = player(state, playerId);
  return {
    id: me.id,
    name: me.name,
    role: me.role,
    alive: me.alive,
    word: mayKnowWord(state, playerId) ? state.secret.word : null,
    // Each impostor draws independently, so this is theirs alone. The full
    // `secret.hints` set is never sent: three hints together narrow the word.
    hint: state.impostorHints.get(playerId) ?? null,
    partners: partnersFor(state, playerId),
  };
}

/**
 * Everyone at the table, with roles withheld until they are revealed.
 *
 * A player is revealed by being eliminated — which is also what makes the
 * parity meter possible, and the two are coupled: hide roles on elimination
 * and the meter has to go with them.
 */
function seats(state: RoundState, facts: RoomFacts): TableEntry[] {
  const over = isOver(state);
  const connected = facts.connected;
  return state.players.map((p) => ({
    id: p.id,
    name: p.name,
    alive: p.alive,
    connected: connected === undefined ? true : connected.has(p.id),
    role: !p.alive || over ? p.role : null,
  }));
}

/**
 * Everything one player is allowed to know.
 *
 * Deliberately **not** `secret.hints`, `secret.category`, another player's
 * role, or the ballots. The category is absent rather than withheld: no screen
 * shows it, and a field nobody renders is a field nobody checks. If one is ever
 * wanted, it goes to innocents only — one of six categories is a large hint,
 * and it is precisely the hint the three real hints are calibrated not to give.
 *
 * @param facts what the room knows and the round does not. Omit it for local
 *   play: everybody is present and the caller owns the clock.
 */
export function view(state: RoundState, playerId: number, facts: RoomFacts = {}): PlayerView {
  const me = player(state, playerId);
  const phase = state.phase;
  return {
    ...tableView(state, facts),
    you: selfView(state, playerId),
    youHaveVoted: phase.kind === 'vote' && phase.ballots.has(me.id),
  };
}

/**
 * The round with no "you" in it: the part that is true for everybody.
 *
 * This is what a passed device renders for the screens addressed to the table
 * rather than to a player. It is also exactly the part of a {@link PlayerView}
 * an online client shares with everyone else, which is why both modes can use
 * one set of screens.
 */
export function tableView(state: RoundState, facts: RoomFacts = {}): TableView {
  return {
    table: seats(state, facts),
    phase: publicPhase(state),
    secondsLeft: facts.secondsLeft ?? null,
    roundNumber: facts.roundNumber ?? 0,
    // Both come from the room, because the engine has no notion of a clue's
    // text or of a queue: on a passed device clues are spoken, in whatever
    // order the table manages between itself. Empty for local play.
    clues: facts.clues ?? [],
    speaking: facts.speaking ?? null,
    clueLaps: state.settings.clueLaps,
    impostorCount: state.settings.impostorCount,
    votesHeld: state.votesHeld,
    aliveInnocents: aliveInnocents(state),
    aliveImpostors: aliveImpostors(state),
    wrongVotesRemaining: wrongVotesRemaining(state),
  };
}

// ------------------------------------------------------ reading a view back

/**
 * The handful of things a screen used to ask the round for.
 *
 * They live here, beside the projection, rather than in the client: a rule
 * re-derived in a template is a rule that drifts. `impostorsAtParityIn` is the
 * impostors' win condition written a second time, and that is precisely why it
 * is not left to a `&&` in some markup.
 */

/** One seat by id. Throws rather than returning undefined, like `player()`. */
export function seat(v: TableView, id: number): TableEntry {
  const found = v.table.find((e) => e.id === id);
  if (!found) throw new Error(`No seat with id ${id}`);
  return found;
}

export const aliveSeats = (v: TableView): readonly TableEntry[] => v.table.filter((e) => e.alive);

/** Who a voter may accuse: the living, minus themselves. Mirrors `eligibleSuspects`. */
export const suspectsFor = (v: TableView, voterId: number): readonly TableEntry[] =>
  aliveSeats(v).filter((e) => e.id !== voterId);

/**
 * Living players in turn order, starting from whoever the app named.
 *
 * The order the table is *shown*; nothing checks that they keep to it. Mirrors
 * `speakingOrder` over a view instead of a round.
 */
export function speakingOrderOf(v: TableView): readonly TableEntry[] {
  const living = aliveSeats(v);
  const phase = v.phase;
  if (phase.kind !== 'clue' || living.length === 0) return living;
  const start = Math.max(
    0,
    living.findIndex((e) => e.id === phase.starterId),
  );
  // Index is taken modulo the length, so each lookup is in range.
  return living.map((_, i) => living[(start + i) % living.length]!);
}

/** The innocents' win condition, over a view. */
export const allImpostorsCaughtIn = (v: TableView): boolean => v.aliveImpostors === 0;

/** The impostors' win condition, over a view. Always checked second. */
export const impostorsAtParityIn = (v: TableView): boolean =>
  v.aliveImpostors > 0 && v.aliveImpostors >= v.aliveInnocents;
