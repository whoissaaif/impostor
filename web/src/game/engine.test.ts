import { describe, expect, it } from 'vitest';
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  PLAYERS_PER_IMPOSTOR,
  seeded,
  validate,
  type GameSettings,
  type Player,
  type SecretWord,
} from './model';
import {
  IMPOSTOR_WIN_POINTS,
  INNOCENT_WIN_POINTS,
  awardPoints,
  endLap,
  castBallot,
  closeVote,
  deal,
  eligibleSuspects,
  markSeen,
  resolveElimination,
  startClueCycle,
  startTieBreakLap,
  submitGuess,
  voteComplete,
} from './engine';
import {
  alive,
  aliveImpostors,
  aliveInnocents,
  allImpostorsCaught,
  impostorsAtParity,
  partnersFor,
  speakingOrder,
  wordFor,
  wrongVotesRemaining,
  type Phase,
  type RoundState,
} from './round';
import { categories, draw, pack } from './wordPacks';

/**
 * The same ruleset the Kotlin tests pin down, checked against the TypeScript
 * port. Two implementations of one rulebook only stay honest if both are held
 * to the same assertions.
 */

const NAMES = ['Aisha', 'Ben', 'Carla', 'Dan', 'Eve', 'Finn', 'Gus', 'Hana', 'Ivan', 'Jo'];

const WORD: SecretWord = {
  word: 'Elephant',
  hints: ['memory', 'circus', 'ivory'],
  category: 'animals',
};

const settings = (over: Partial<GameSettings> = {}): GameSettings => ({
  playerNames: NAMES.slice(0, 6),
  impostorCount: 2,
  clueLaps: 2,
  hintsForImpostors: true,
  impostorsKnowEachOther: false,
  lapTimerSeconds: 300,
  discussionTimerSeconds: null,
  categories: ['animals'],
  ...over,
});

/** A state with roles and casualties placed exactly, bypassing the deal. */
function stateWith(opts: {
  impostorIds: number[];
  deadIds?: number[];
  players?: number;
  phase?: Phase;
  tieAlreadyVoided?: boolean;
}): RoundState {
  const count = opts.players ?? 6;
  const dead = new Set(opts.deadIds ?? []);
  const bad = new Set(opts.impostorIds);
  const players: Player[] = Array.from({ length: count }, (_, id) => ({
    id,
    name: NAMES[id]!,
    role: bad.has(id) ? 'IMPOSTOR' : 'INNOCENT',
    alive: !dead.has(id),
  }));
  return {
    settings: settings({ playerNames: NAMES.slice(0, count), impostorCount: bad.size }),
    secret: WORD,
    players,
    phase: opts.phase ?? { kind: 'discussion' },
    impostorHints: new Map(),
    tieAlreadyVoided: opts.tieAlreadyVoided ?? false,
    votesHeld: 0,
  };
}

/** Everyone alive accuses one player, who accuses somebody else. */
function everyoneVotes(state: RoundState, suspectId: number): RoundState {
  return alive(state).reduce((acc, voter) => {
    const target =
      voter.id === suspectId ? alive(acc).find((p) => p.id !== suspectId)!.id : suspectId;
    return castBallot(acc, voter.id, target);
  }, state);
}

describe('dealing', () => {
  it('assigns exactly the requested impostors and opens the reveal', () => {
    const state = deal(settings(), WORD, seeded(1));
    expect(state.players).toHaveLength(6);
    expect(state.players.filter((p) => p.role === 'IMPOSTOR')).toHaveLength(2);
    expect(state.players.every((p) => p.alive)).toBe(true);
    expect(state.phase.kind).toBe('reveal');
  });

  it('spreads the impostor role evenly across seats', () => {
    // Fisher-Yates must be uniform. A random sort comparator is not, and would
    // show up here as one seat drifting far from its expected share.
    const deals = 6000;
    const rng = seeded(20261226);
    const perSeat = new Array(6).fill(0);
    for (let i = 0; i < deals; i++) {
      const state = deal(settings({ impostorCount: 1 }), WORD, rng);
      perSeat[state.players.find((p) => p.role === 'IMPOSTOR')!.id]++;
    }
    for (const count of perSeat) {
      expect(count).toBeGreaterThan(deals / 6 - 120);
      expect(count).toBeLessThan(deals / 6 + 120);
    }
  });

  it('gives each impostor a hint from the word, or none when switched off', () => {
    const withHints = deal(settings(), WORD, seeded(7));
    expect(withHints.impostorHints.size).toBe(2);
    for (const hint of withHints.impostorHints.values()) {
      expect(WORD.hints).toContain(hint);
    }
    const without = deal(settings({ hintsForImpostors: false }), WORD, seeded(3));
    expect(without.impostorHints.size).toBe(0);
  });

  it('refuses more impostors than the cap allows', () => {
    expect(() =>
      deal(settings({ playerNames: NAMES.slice(0, 4), impostorCount: 2 }), WORD, seeded(1)),
    ).toThrow();
  });

  it('validates the obvious mistakes', () => {
    expect(validate(settings())).toHaveLength(0);
    expect(validate(settings({ playerNames: ['A', 'B'] })).length).toBeGreaterThan(0);
    expect(validate(settings({ impostorCount: 3 })).length).toBeGreaterThan(0);
    expect(validate(settings({ clueLaps: 0 })).length).toBeGreaterThan(0);
    expect(
      validate(settings({ playerNames: ['Ann', 'Ann', 'Bob'] })).length,
    ).toBeGreaterThan(0);
    expect(validate(settings({ categories: [] })).length).toBeGreaterThan(0);
  });
});

describe('the reveal and the clue laps', () => {
  it('opens the first lap only once every card has been seen', () => {
    let state = deal(settings({ playerNames: NAMES.slice(0, 3), impostorCount: 1 }), WORD, seeded(5));
    state = markSeen(state, 0, seeded(5));
    expect(state.phase.kind).toBe('reveal');
    state = markSeen(state, 1, seeded(5));
    expect(state.phase.kind).toBe('reveal');
    state = markSeen(state, 2, seeded(5));
    expect(state.phase).toMatchObject({ kind: 'clue', lap: 1, tieBreak: false });
  });

  it('runs out of laps, then sends the table to argue', () => {
    let state = startClueCycle(stateWith({ impostorIds: [0] }), seeded(11));
    expect(state.phase).toMatchObject({ kind: 'clue', lap: 1 });
    state = endLap(state, seeded(11));
    expect(state.phase).toMatchObject({ kind: 'clue', lap: 2 });
    state = endLap(state, seeded(11));
    expect(state.phase.kind).toBe('discussion');
  });

  it('names a starter on every lap, so none opens in silence', () => {
    let state = startClueCycle(stateWith({ impostorIds: [0] }), seeded(7));
    for (let i = 0; i < 2; i++) {
      const phase = state.phase;
      if (phase.kind !== 'clue') break;
      expect(alive(state).map((p) => p.id)).toContain(phase.starterId);
      state = endLap(state, seeded(7));
    }
  });

  it('starts the order with whoever the app named', () => {
    const state = startClueCycle(stateWith({ impostorIds: [0] }), seeded(42));
    const phase = state.phase as Extract<Phase, { kind: 'clue' }>;
    const order = speakingOrder(state);
    expect(order[0]!.id).toBe(phase.starterId);
    expect(order).toHaveLength(alive(state).length);
    expect(new Set(order.map((p) => p.id)).size).toBe(order.length);
  });

  it('leaves eliminated players out of the lap and the ballot', () => {
    const state = startClueCycle(stateWith({ impostorIds: [0], deadIds: [3] }), seeded(9));
    expect(speakingOrder(state)).toHaveLength(5);
    expect(speakingOrder(state).some((p) => p.id === 3)).toBe(false);
    expect(eligibleSuspects(state, 0).some((p) => p.id === 3)).toBe(false);
  });
});

describe('voting', () => {
  it('lets nobody accuse themselves', () => {
    const state = stateWith({ impostorIds: [0], phase: { kind: 'vote', ballots: new Map() } });
    expect(eligibleSuspects(state, 2).some((p) => p.id === 2)).toBe(false);
    expect(() => castBallot(state, 2, 2)).toThrow();
  });

  it('keeps the count shut until every ballot is in', () => {
    let state = stateWith({ impostorIds: [0], phase: { kind: 'vote', ballots: new Map() } });
    state = castBallot(state, 0, 1);
    expect(voteComplete(state)).toBe(false);
    expect(() => closeVote(state)).toThrow();
  });

  it('puts a clear majority out and shows their role', () => {
    const start = stateWith({ impostorIds: [2], phase: { kind: 'vote', ballots: new Map() } });
    const state = closeVote(everyoneVotes(start, 2));
    expect(state.phase).toMatchObject({ kind: 'elimination', playerId: 2, wasImpostor: true });
    expect(alive(state)).toHaveLength(5);
    expect(state.votesHeld).toBe(1);
  });
});

describe('deadlock', () => {
  it('voids the first tie and loses the round on the second', () => {
    let state = stateWith({
      impostorIds: [0],
      players: 3,
      phase: { kind: 'vote', ballots: new Map() },
    });
    state = castBallot(state, 0, 1);
    state = castBallot(state, 1, 2);
    state = castBallot(state, 2, 0);
    state = closeVote(state);
    expect(state.phase).toMatchObject({ kind: 'tieVoided', tiedPlayerIds: [0, 1, 2] });
    expect(state.tieAlreadyVoided).toBe(true);
    expect(state.players.every((p) => p.alive)).toBe(true);

    state = startTieBreakLap(state, seeded(2));
    expect(state.phase).toMatchObject({ kind: 'clue', tieBreak: true });
    state = endLap(state, seeded(2));
    expect(state.phase.kind).toBe('vote');

    state = castBallot(state, 0, 1);
    state = castBallot(state, 1, 2);
    state = castBallot(state, 2, 0);
    state = closeVote(state);
    expect(state.phase).toMatchObject({
      kind: 'over',
      winner: 'IMPOSTORS',
      reason: 'SECOND_TIE',
    });
  });

  it('remembers a voided tie for the whole round, not just that vote', () => {
    let state = stateWith({ impostorIds: [0], phase: { kind: 'vote', ballots: new Map() } });
    for (const [voter, target] of [[0, 1], [1, 0], [2, 3], [3, 2], [4, 5], [5, 4]] as const) {
      state = castBallot(state, voter, target);
    }
    state = closeVote(state);
    expect(state.phase.kind).toBe('tieVoided');

    state = { ...state, phase: { kind: 'vote', ballots: new Map() } };
    state = closeVote(everyoneVotes(state, 5));
    expect(state.phase.kind).toBe('elimination');
    expect(state.tieAlreadyVoided).toBe(true);

    // Five ballots can only tie as two-two-one.
    state = { ...state, phase: { kind: 'vote', ballots: new Map() } };
    for (const [voter, target] of [[0, 2], [1, 2], [2, 3], [3, 4], [4, 3]] as const) {
      state = castBallot(state, voter, target);
    }
    state = closeVote(state);
    expect(state.phase).toMatchObject({ kind: 'over', reason: 'SECOND_TIE' });
  });
});

describe('resolution', () => {
  it('opens the final guess when the last impostor is caught', () => {
    const state = stateWith({
      impostorIds: [4],
      deadIds: [4],
      phase: { kind: 'elimination', playerId: 4, wasImpostor: true, tally: new Map([[4, 5]]) },
    });
    expect(allImpostorsCaught(state)).toBe(true);
    expect(resolveElimination(state, seeded(1)).phase.kind).toBe('finalGuess');
  });

  it('hands it to the impostors once the counts go level', () => {
    const state = stateWith({
      impostorIds: [0, 1],
      deadIds: [2, 3],
      phase: { kind: 'elimination', playerId: 3, wasImpostor: false, tally: new Map([[3, 3]]) },
    });
    expect(aliveImpostors(state)).toBe(2);
    expect(aliveInnocents(state)).toBe(2);
    expect(impostorsAtParity(state)).toBe(true);
    expect(resolveElimination(state, seeded(1)).phase).toMatchObject({
      kind: 'over',
      winner: 'IMPOSTORS',
      reason: 'IMPOSTORS_REACHED_PARITY',
    });
  });

  it('starts a fresh cycle at lap one when nothing is settled', () => {
    const state = stateWith({
      impostorIds: [0, 1],
      deadIds: [2],
      phase: { kind: 'elimination', playerId: 2, wasImpostor: false, tally: new Map([[2, 4]]) },
    });
    expect(resolveElimination(state, seeded(13)).phase).toMatchObject({
      kind: 'clue',
      lap: 1,
      tieBreak: false,
    });
  });

  it('never lets both win conditions hold under the impostor cap', () => {
    for (let players = MIN_PLAYERS; players <= MAX_PLAYERS; players++) {
      const cap = Math.max(1, Math.floor(players / PLAYERS_PER_IMPOSTOR));
      for (let bad = 1; bad <= cap; bad++) {
        const ids = Array.from({ length: bad }, (_, i) => i);
        const state = stateWith({
          impostorIds: ids,
          deadIds: ids,
          players,
          phase: { kind: 'elimination', playerId: 0, wasImpostor: true, tally: new Map() },
        });
        expect(allImpostorsCaught(state)).toBe(true);
        expect(impostorsAtParity(state)).toBe(false);
      }
    }
  });

  it('counts the wrong votes the parity meter shows', () => {
    const state = stateWith({ impostorIds: [0, 1], deadIds: [1] });
    expect(wrongVotesRemaining(state)).toBe(3);
  });
});

describe('the final guess and scoring', () => {
  const caught = (): RoundState =>
    stateWith({ impostorIds: [5], deadIds: [5], phase: { kind: 'finalGuess' } });

  it('steals the round back when the word is named, whatever the casing', () => {
    expect(submitGuess(caught(), '  elephant ').phase).toMatchObject({
      kind: 'over',
      winner: 'IMPOSTORS',
      reason: 'IMPOSTORS_GUESSED_WORD',
      guess: 'elephant',
    });
  });

  it('loses it when the guess misses', () => {
    expect(submitGuess(caught(), 'Zebra').phase).toMatchObject({
      kind: 'over',
      winner: 'INNOCENTS',
      reason: 'ALL_IMPOSTORS_CAUGHT',
    });
  });

  it('pays the whole winning side, weighted by role', () => {
    const base = stateWith({ impostorIds: [0, 1], deadIds: [0, 1, 2] });
    const innocents = awardPoints({
      ...base,
      phase: { kind: 'over', winner: 'INNOCENTS', reason: 'ALL_IMPOSTORS_CAUGHT', guess: 'Zebra' },
    });
    expect(innocents.get(0)).toBe(0);
    // An eliminated innocent still scores: the side won, not the survivors.
    expect(innocents.get(2)).toBe(INNOCENT_WIN_POINTS);
    expect(innocents.get(5)).toBe(INNOCENT_WIN_POINTS);

    const impostors = awardPoints({
      ...base,
      phase: {
        kind: 'over',
        winner: 'IMPOSTORS',
        reason: 'IMPOSTORS_REACHED_PARITY',
        guess: null,
      },
    });
    expect(impostors.get(0)).toBe(IMPOSTOR_WIN_POINTS);
    expect(impostors.get(2)).toBe(0);
    expect(IMPOSTOR_WIN_POINTS).toBeGreaterThan(INNOCENT_WIN_POINTS);
  });

  it('never hands an impostor the word, and partners only when allowed', () => {
    const blind = stateWith({
      impostorIds: [1, 4],
      phase: { kind: 'reveal', seenPlayerIds: new Set() },
    });
    expect(wordFor(blind, 0)).toBe('Elephant');
    expect(wordFor(blind, 1)).toBeNull();
    expect(partnersFor(blind, 1)).toEqual([]);

    const paired: RoundState = {
      ...blind,
      settings: { ...blind.settings, impostorsKnowEachOther: true },
    };
    expect(partnersFor(paired, 1)).toEqual(['Eve']);
    expect(partnersFor(paired, 4)).toEqual(['Ben']);
    expect(partnersFor(paired, 0)).toEqual([]);
  });
});

describe('the word packs', () => {
  const everyWord = categories.flatMap((c) => [...pack(c)]);

  it('ships enough words in every category to carry an evening', () => {
    // Not an exact count: CI proves the two sides agree by regenerating this
    // file and diffing it, so restating the total here would only be a number
    // to bump. What is worth asserting is the floor — a single category has to
    // hold enough that a keen table does not play it out in an hour.
    expect(categories).toHaveLength(6);
    for (const category of categories) {
      expect(pack(category).length).toBeGreaterThanOrEqual(25);
    }
    expect(everyWord.length).toBeGreaterThanOrEqual(150);
  });

  it('carries three one-word hints that never give the word away', () => {
    for (const entry of everyWord) {
      expect(entry.hints).toHaveLength(3);
      const word = entry.word.toLowerCase();
      for (const raw of entry.hints) {
        const hint = raw.toLowerCase();
        expect(hint.trim()).not.toContain(' ');
        expect(hint).not.toContain(word);
        expect(word).not.toContain(hint);
      }
    }
  });

  it('never repeats a word the table has already had', () => {
    const rng = seeded(99);
    const used = new Set<string>();
    const size = pack('animals').length;
    for (let i = 0; i < size; i++) {
      const drawn = draw(['animals'], used, rng);
      expect(drawn).not.toBeNull();
      expect(used.has(drawn!.word.toLowerCase())).toBe(false);
      used.add(drawn!.word.toLowerCase());
    }
    expect(draw(['animals'], used, rng)).toBeNull();
  });

  it('only ever draws from a chosen category', () => {
    const rng = seeded(4);
    for (let i = 0; i < 100; i++) {
      const drawn = draw(['jobs', 'places'], new Set(), rng);
      expect(['jobs', 'places']).toContain(drawn!.category);
    }
  });
});
