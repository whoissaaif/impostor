import {
  MAX_LAPS,
  MIN_LAPS,
  nextInt,
  validate,
  type GameSettings,
  type Player,
  type Rng,
  type SecretWord,
} from './model';
import {
  alive,
  allImpostorsCaught,
  impostorsAtParity,
  player,
  type Phase,
  type RoundState,
} from './round';

export const INNOCENT_WIN_POINTS = 1;

/** Worth more because the role is harder. */
export const IMPOSTOR_WIN_POINTS = 3;

const defaultRng: Rng = Math.random;

function expectPhase<K extends Phase['kind']>(
  state: RoundState,
  kind: K,
): Extract<Phase, { kind: K }> {
  if (state.phase.kind !== kind) {
    throw new Error(`Expected ${kind} but the round is in ${state.phase.kind}`);
  }
  return state.phase as Extract<Phase, { kind: K }>;
}

function randomStarter(state: RoundState, rng: Rng): number {
  const living = alive(state);
  return living[nextInt(rng, living.length)]!.id;
}

// ------------------------------------------------------------------ dealing

/**
 * Shuffle roles and open the reveal.
 *
 * Uses Fisher-Yates. `sort(() => Math.random() - 0.5)` is NOT equivalent: a
 * random comparator does not produce a uniform permutation and, on short
 * arrays, leaves early seats more likely to keep their place. In a deduction
 * game that is a fairness defect, not a nicety.
 */
export function deal(settings: GameSettings, secret: SecretWord, rng: Rng = defaultRng): RoundState {
  const problems = validate(settings);
  if (problems.length > 0) throw new Error(`Unplayable settings: ${problems.join('; ')}`);

  const seats = settings.playerNames.map((_, i) => i);
  for (let i = seats.length - 1; i > 0; i--) {
    const j = nextInt(rng, i + 1);
    const held = seats[i]!;
    seats[i] = seats[j]!;
    seats[j] = held;
  }
  const impostorSeats = new Set(seats.slice(0, settings.impostorCount));

  const players: Player[] = settings.playerNames.map((name, seat) => ({
    id: seat,
    name,
    role: impostorSeats.has(seat) ? 'IMPOSTOR' : 'INNOCENT',
    alive: true,
  }));

  // Each impostor draws their own hint, so two impostors cannot recognise each
  // other by comparing them.
  const impostorHints = new Map<number, string>();
  if (settings.hintsForImpostors && secret.hints.length > 0) {
    for (const p of players) {
      if (p.role === 'IMPOSTOR') {
        impostorHints.set(p.id, secret.hints[nextInt(rng, secret.hints.length)]!);
      }
    }
  }

  return {
    settings,
    secret,
    players,
    phase: { kind: 'reveal', seenPlayerIds: new Set() },
    impostorHints,
    tieAlreadyVoided: false,
    votesHeld: 0,
  };
}

// ---------------------------------------------------------------- revealing

export function markSeen(state: RoundState, playerId: number, rng: Rng = defaultRng): RoundState {
  const reveal = expectPhase(state, 'reveal');
  const seen = new Set(reveal.seenPlayerIds);
  seen.add(playerId);
  if (seen.size === state.players.length) return startClueCycle(state, rng);
  return { ...state, phase: { kind: 'reveal', seenPlayerIds: seen } };
}

// ---------------------------------------------------------------- clue laps

/** Opens lap 1 of a fresh cycle: every vote is preceded by one. */
export function startClueCycle(state: RoundState, rng: Rng = defaultRng): RoundState {
  return {
    ...state,
    phase: {
      kind: 'clue',
      lap: 1,
      starterId: randomStarter(state, rng),
      tieBreak: false,
    },
  };
}

/**
 * The single extra lap that breaks a deadlock. It keeps the lap number it
 * interrupted and rejoins at the vote, not the discussion.
 */
export function startTieBreakLap(state: RoundState, rng: Rng = defaultRng): RoundState {
  expectPhase(state, 'tieVoided');
  return {
    ...state,
    phase: {
      kind: 'clue',
      lap: state.settings.clueLaps,
      starterId: randomStarter(state, rng),
      tieBreak: true,
    },
  };
}

/**
 * Closes a clue lap, either because its timer ran out or because the table said
 * everybody had spoken.
 *
 * This replaced `advanceSpeaker`, which moved one seat at a time and was the
 * only thing that ended a lap. The per-turn step is gone with the button that
 * drove it; what is left is the tail that decides where a finished lap goes.
 */
export function endLap(state: RoundState, rng: Rng = defaultRng): RoundState {
  const clue = expectPhase(state, 'clue');
  if (clue.tieBreak) {
    return { ...state, phase: { kind: 'vote', ballots: new Map() } };
  }
  if (clue.lap < state.settings.clueLaps) {
    return {
      ...state,
      phase: {
        kind: 'clue',
        lap: clue.lap + 1,
        starterId: randomStarter(state, rng),
        tieBreak: false,
      },
    };
  }
  return { ...state, phase: { kind: 'discussion' } };
}

// ------------------------------------------------------------------- voting

export function openVote(state: RoundState): RoundState {
  expectPhase(state, 'discussion');
  return { ...state, phase: { kind: 'vote', ballots: new Map() } };
}

/** Who a voter may accuse: the living, minus themselves. */
export const eligibleSuspects = (state: RoundState, voterId: number): Player[] =>
  alive(state).filter((p) => p.id !== voterId);

export function castBallot(state: RoundState, voterId: number, suspectId: number): RoundState {
  const vote = expectPhase(state, 'vote');
  if (!player(state, voterId).alive) throw new Error('Eliminated players hold no ballot');
  if (!player(state, suspectId).alive) throw new Error('Cannot accuse someone already out');
  if (voterId === suspectId) throw new Error('Cannot vote for yourself');
  const ballots = new Map(vote.ballots);
  ballots.set(voterId, suspectId);
  return { ...state, phase: { kind: 'vote', ballots } };
}

/**
 * Whether every player who could vote has.
 *
 * `voters` says who that is, and defaults to everybody still alive, which is
 * the rule on a passed device: the phone goes round the table and a round
 * cannot continue until it comes back. Online a player can be asleep, and a
 * vote that waits for a ballot nobody will ever cast waits for ever — so the
 * room passes the living who are also *present*, and an absence counts as a
 * ballot for nobody.
 *
 * The tally is unaffected: it has always counted cast ballots only, so the tie
 * rules apply to an abstained vote exactly as written.
 */
export function voteComplete(state: RoundState, voters?: ReadonlySet<number>): boolean {
  if (state.phase.kind !== 'vote') return false;
  const ballots = state.phase.ballots;
  if (voters === undefined) return ballots.size === alive(state).length;
  return alive(state).every((p) => !voters.has(p.id) || ballots.has(p.id));
}

/**
 * Counts the ballots. A tie voids the vote the first time and ends the round in
 * the impostors' favour the second; otherwise the leader is out.
 */
export function closeVote(state: RoundState, voters?: ReadonlySet<number>): RoundState {
  const vote = expectPhase(state, 'vote');
  if (!voteComplete(state, voters)) {
    throw new Error(`Only ${vote.ballots.size} of ${alive(state).length} ballots are in`);
  }
  if (vote.ballots.size === 0) {
    // Nothing to count. Unreachable from a device, where the phone has to go
    // round; reachable online only if every single player vanished, and a
    // room with nobody in it has no verdict to give.
    throw new Error('No ballots to count');
  }

  const tally = new Map<number, number>();
  for (const suspect of vote.ballots.values()) {
    tally.set(suspect, (tally.get(suspect) ?? 0) + 1);
  }
  const most = Math.max(...tally.values());
  const leaders = [...tally.entries()]
    .filter(([, n]) => n === most)
    .map(([id]) => id)
    .sort((a, b) => a - b);
  const votesHeld = state.votesHeld + 1;

  if (leaders.length > 1) {
    if (state.tieAlreadyVoided) {
      return {
        ...state,
        phase: { kind: 'over', winner: 'IMPOSTORS', reason: 'SECOND_TIE', guess: null },
        votesHeld,
      };
    }
    return {
      ...state,
      phase: { kind: 'tieVoided', tiedPlayerIds: leaders, tally },
      tieAlreadyVoided: true,
      votesHeld,
    };
  }

  const outId = leaders[0]!;
  return {
    ...state,
    players: state.players.map((p) => (p.id === outId ? { ...p, alive: false } : p)),
    phase: {
      kind: 'elimination',
      playerId: outId,
      wasImpostor: player(state, outId).role === 'IMPOSTOR',
      tally,
    },
    votesHeld,
  };
}

// --------------------------------------------------------------- resolution

/**
 * The two win checks, in the order that matters.
 *
 * All-impostors-caught is tested first so it always wins a race with parity.
 * Under the impostor cap the two cannot both hold, but the ordering is free and
 * keeps the rule safe if that cap is ever loosened.
 */
export function resolveElimination(state: RoundState, rng: Rng = defaultRng): RoundState {
  expectPhase(state, 'elimination');
  if (allImpostorsCaught(state)) return { ...state, phase: { kind: 'finalGuess' } };
  if (impostorsAtParity(state)) {
    return {
      ...state,
      phase: {
        kind: 'over',
        winner: 'IMPOSTORS',
        reason: 'IMPOSTORS_REACHED_PARITY',
        guess: null,
      },
    };
  }
  return startClueCycle(state, rng);
}

/** The impostors' one shot, once every one of them is out. */
export function submitGuess(state: RoundState, guess: string): RoundState {
  expectPhase(state, 'finalGuess');
  const said = guess.trim();
  const right = said.toLowerCase() === state.secret.word.trim().toLowerCase();
  return {
    ...state,
    phase: {
      kind: 'over',
      winner: right ? 'IMPOSTORS' : 'INNOCENTS',
      reason: right ? 'IMPOSTORS_GUESSED_WORD' : 'ALL_IMPOSTORS_CAUGHT',
      guess: said,
    },
  };
}

// ------------------------------------------------------------------ scoring

/**
 * Points gained this round, by player id. The side won, not the survivors, so
 * players eliminated along the way score too.
 */
export function awardPoints(state: RoundState): Map<number, number> {
  const over = expectPhase(state, 'over');
  const award = new Map<number, number>();
  for (const p of state.players) {
    if (over.winner === 'INNOCENTS' && p.role === 'INNOCENT') award.set(p.id, INNOCENT_WIN_POINTS);
    else if (over.winner === 'IMPOSTORS' && p.role === 'IMPOSTOR') {
      award.set(p.id, IMPOSTOR_WIN_POINTS);
    } else award.set(p.id, 0);
  }
  return award;
}

export { MIN_LAPS, MAX_LAPS };
