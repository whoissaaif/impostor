import { describe, expect, it } from 'vitest';
import { seeded, type GameSettings, type Player, type SecretWord } from './game/model';
import {
  castBallot,
  closeVote,
  deal,
  eligibleSuspects,
  endLap,
  markSeen,
  openVote,
  resolveElimination,
  startTieBreakLap,
  submitGuess,
} from './game/engine';
import {
  alive,
  allImpostorsCaught,
  impostorsAtParity,
  speakingOrder,
  type Phase,
  type RoundState,
} from './game/round';
import {
  allImpostorsCaughtIn,
  impostorsAtParityIn,
  publicPhase,
  seat,
  aliveSeats,
  speakingOrderOf,
  suspectsFor,
  tableView,
  view,
} from './view';

/**
 * The projection is the security boundary, so it is tested the way the rules
 * are: by assertion, over every reachable phase, rather than by reading it.
 *
 * The broad net is a string search over the serialised frame. It is deliberately
 * cruder than a field-by-field check — the point is to catch the field somebody
 * adds in six months and forwards without thinking, not the fields that exist
 * today.
 */

const NAMES = ['Aisha', 'Ben', 'Carla', 'Dan', 'Eve', 'Finn'];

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
  phase?: Phase;
  hints?: ReadonlyMap<number, string>;
}): RoundState {
  const dead = new Set(opts.deadIds ?? []);
  const bad = new Set(opts.impostorIds);
  const players: Player[] = NAMES.map((name, id) => ({
    id,
    name,
    role: bad.has(id) ? 'IMPOSTOR' : 'INNOCENT',
    alive: !dead.has(id),
  }));
  return {
    settings: settings({ impostorCount: bad.size }),
    secret: WORD,
    players,
    phase: opts.phase ?? { kind: 'discussion' },
    // Each impostor draws independently; here impostor 0 holds the first hint
    // so the test can prove the other two never reach anybody.
    impostorHints: opts.hints ?? new Map(opts.impostorIds.map((id) => [id, WORD.hints[0]!])),
    tieAlreadyVoided: false,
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

/**
 * Every phase a round can be in, reached by driving the engine rather than by
 * hand where possible — a hand-built state can be one the rules never produce.
 */
function everyReachablePhase(): { label: string; state: RoundState }[] {
  const out: { label: string; state: RoundState }[] = [];
  const rng = seeded(7);

  // A real deal, walked from the reveal into the first clue lap.
  let dealt = deal(settings(), WORD, rng);
  out.push({ label: 'reveal (nobody seen)', state: dealt });
  dealt = markSeen(dealt, 0, rng);
  out.push({ label: 'reveal (one seen)', state: dealt });
  for (const p of dealt.players.slice(1)) dealt = markSeen(dealt, p.id, rng);
  out.push({ label: 'clue lap 1', state: dealt });
  const lap2 = endLap(dealt, rng);
  out.push({ label: 'clue lap 2', state: lap2 });
  const talking = endLap(lap2, rng);
  out.push({ label: 'discussion', state: talking });

  // Voting, from empty through to part-cast.
  const voting = openVote(talking);
  out.push({ label: 'vote (none cast)', state: voting });
  out.push({ label: 'vote (one cast)', state: castBallot(voting, 0, 1) });
  const innocentId = dealt.players.find((p) => p.role === 'INNOCENT')!.id;

  // An elimination, and the clue cycle it rejoins.
  const outVote = closeVote(everyoneVotes(voting, innocentId));
  out.push({ label: 'elimination (innocent out)', state: outVote });
  out.push({ label: 'clue lap after elimination', state: resolveElimination(outVote, rng) });

  // A tie, voided, and the tie-break lap it triggers.
  const tied = stateWith({
    impostorIds: [0, 1],
    phase: { kind: 'vote', ballots: new Map() },
  });
  const deadlocked = closeVote(
    castBallot(castBallot(castBallot(castBallot(castBallot(castBallot(tied, 0, 1), 1, 0), 2, 1), 3, 0), 4, 1), 5, 0),
  );
  out.push({ label: 'tieVoided', state: deadlocked });
  out.push({ label: 'tie-break lap', state: startTieBreakLap(deadlocked, rng) });

  // The final guess: every impostor out, and the word still withheld from them.
  const caught = stateWith({
    impostorIds: [0, 1],
    deadIds: [0, 1],
    phase: { kind: 'elimination', playerId: 1, wasImpostor: true, tally: new Map([[1, 4]]) },
  });
  const guessing = resolveElimination(caught, rng);
  out.push({ label: 'finalGuess', state: guessing });

  // Both endings, because `over` is the one phase that discloses the word.
  out.push({ label: 'over (impostors guessed)', state: submitGuess(guessing, 'Elephant') });
  out.push({ label: 'over (guess missed)', state: submitGuess(guessing, 'Giraffe') });
  out.push({
    label: 'over (parity)',
    state: stateWith({
      impostorIds: [0, 1],
      deadIds: [2, 3, 4],
      phase: { kind: 'over', winner: 'IMPOSTORS', reason: 'IMPOSTORS_REACHED_PARITY', guess: null },
    }),
  });

  // Impostors who know each other, which is the only way partners are sent.
  const partnered = stateWith({ impostorIds: [0, 1] });
  out.push({
    label: 'partners revealed',
    state: {
      ...partnered,
      settings: { ...partnered.settings, impostorsKnowEachOther: true },
      phase: { kind: 'reveal', seenPlayerIds: new Set() },
    },
  });

  // Hints switched off entirely.
  out.push({
    label: 'no hints',
    state: stateWith({ impostorIds: [0], hints: new Map() }),
  });

  return out;
}

const cases = everyReachablePhase();

describe('the projection covers every reachable phase', () => {
  it('reaches all eight phase kinds', () => {
    const kinds = new Set(cases.map((c) => c.state.phase.kind));
    expect([...kinds].sort()).toEqual([
      'clue',
      'discussion',
      'elimination',
      'finalGuess',
      'over',
      'reveal',
      'tieVoided',
      'vote',
    ]);
  });
});

describe('no view leaks the secret word', () => {
  for (const { label, state } of cases) {
    for (const p of state.players) {
      const entitled = p.role === 'INNOCENT' || state.phase.kind === 'over';
      const who = `${p.name} (${p.role}${p.alive ? '' : ', out'})`;

      it(`${label} — ${who} ${entitled ? 'is told' : 'is not told'} the word`, () => {
        const wire = JSON.stringify(view(state, p.id));
        expect(wire.includes(WORD.word)).toBe(entitled);
      });
    }
  }

  it('withholds the word from an impostor who has been voted out', () => {
    // The trap: elimination reveals a role, not the answer. A dead impostor
    // sits in the ghost channel beside innocents who do know the word, and the
    // final guess is only a guess while they do not.
    const caught = stateWith({
      impostorIds: [0, 1],
      deadIds: [0, 1],
      phase: { kind: 'finalGuess' },
    });
    for (const id of [0, 1]) {
      expect(view(caught, id).you.word).toBeNull();
      expect(JSON.stringify(view(caught, id))).not.toContain(WORD.word);
    }
  });
});

describe('no view leaks another player’s role', () => {
  for (const { label, state } of cases) {
    it(`${label}`, () => {
      const over = state.phase.kind === 'over';
      for (const me of state.players) {
        const v = view(state, me.id);
        expect(v.you.role).toBe(me.role);
        for (const entry of v.table) {
          const theirs = state.players.find((p) => p.id === entry.id)!;
          // Revealed by elimination, or by the end of the round. Nothing else.
          const revealed = !theirs.alive || over;
          expect(entry.role).toBe(revealed ? theirs.role : null);
        }
      }
    });
  }
});

describe('no view leaks a hint the player was not given', () => {
  for (const { label, state } of cases) {
    it(`${label}`, () => {
      for (const me of state.players) {
        const v = view(state, me.id);
        const mine = state.impostorHints.get(me.id) ?? null;
        expect(v.you.hint).toBe(mine);
        const wire = JSON.stringify(v);
        for (const hint of WORD.hints) {
          if (hint === mine) continue;
          expect(wire).not.toContain(hint);
        }
      }
    });
  }
});

describe('no view leaks the ballots or the category', () => {
  for (const { label, state } of cases) {
    it(`${label}`, () => {
      for (const me of state.players) {
        const v = view(state, me.id);
        const wire = JSON.stringify(v);
        // The category is absent rather than withheld: no screen shows it, and
        // one of six categories is a large hint. The assertion predates the
        // field so that adding it has to come past this test.
        expect(wire).not.toContain(WORD.category);
        expect(v.phase).not.toHaveProperty('ballots');
        if (state.phase.kind === 'vote' && v.phase.kind === 'vote') {
          // The count, never the contents.
          expect(v.phase.ballotsIn).toBe(state.phase.ballots.size);
          expect(v.phase.ballotsNeeded).toBe(alive(state).length);
        }
      }
    });
  }
});

describe('a view survives the wire', () => {
  // A Set or a Map serialises to `{}` and takes its contents with it, silently.
  // This is why PublicPhase is its own type rather than a redaction of Phase.
  for (const { label, state } of cases) {
    it(`${label} round-trips through JSON unchanged`, () => {
      for (const me of state.players) {
        const v = view(state, me.id);
        expect(JSON.parse(JSON.stringify(v))).toEqual(v);
      }
    });
  }
});

describe('the table view belongs to everybody, so it holds nobody\u2019s secret', () => {
  for (const { label, state } of cases) {
    it(`${label}`, () => {
      const wire = JSON.stringify(tableView(state));
      const over = state.phase.kind === 'over';
      // The word appears only where the result names it to the room.
      expect(wire.includes(WORD.word)).toBe(over);
      for (const hint of WORD.hints) expect(wire).not.toContain(hint);
      expect(wire).not.toContain(WORD.category);
      expect(wire).not.toContain('"you"');
    });
  }

  it('is the shared part of a player view, field for field', () => {
    const state = stateWith({ impostorIds: [0] });
    const { you, youHaveVoted, ...shared } = view(state, 0);
    expect(shared).toEqual(tableView(state));
    expect(you.role).toBe('IMPOSTOR');
    expect(youHaveVoted).toBe(false);
  });
});

describe('reading a view agrees with reading the round', () => {
  // These helpers restate rules the engine already owns, so they are held to
  // the engine's own answer. A rule re-derived for the screens is a rule that
  // drifts — the same argument that keeps the Kotlin and TypeScript suites
  // asserting one rulebook.
  for (const { label, state } of cases) {
    it(`${label}`, () => {
      const v = tableView(state);
      expect(aliveSeats(v).map((e) => e.id)).toEqual(alive(state).map((p) => p.id));
      expect(speakingOrderOf(v).map((e) => e.id)).toEqual(speakingOrder(state).map((p) => p.id));
      expect(allImpostorsCaughtIn(v)).toBe(allImpostorsCaught(state));
      expect(impostorsAtParityIn(v)).toBe(impostorsAtParity(state));
      for (const p of alive(state)) {
        expect(suspectsFor(v, p.id).map((e) => e.id)).toEqual(
          eligibleSuspects(state, p.id).map((q) => q.id),
        );
      }
      for (const p of state.players) expect(seat(v, p.id).name).toBe(p.name);
    });
  }

  it('refuses a seat that is not at the table', () => {
    expect(() => seat(tableView(stateWith({ impostorIds: [0] })), 99)).toThrow(/No seat/);
  });
});

describe('what the view does say', () => {
  it('tells a player their own card', () => {
    const state = stateWith({
      impostorIds: [0],
      phase: { kind: 'reveal', seenPlayerIds: new Set() },
    });
    expect(view(state, 0).you).toMatchObject({ role: 'IMPOSTOR', word: null, hint: 'memory' });
    expect(view(state, 1).you).toMatchObject({ role: 'INNOCENT', word: 'Elephant', hint: null });
  });

  it('names partners only when the table allowed it', () => {
    const base = stateWith({ impostorIds: [0, 1] });
    expect(view(base, 0).you.partners).toEqual([]);
    const open = { ...base, settings: { ...base.settings, impostorsKnowEachOther: true } };
    expect(view(open, 0).you.partners).toEqual(['Ben']);
    expect(view(open, 2).you.partners).toEqual([]);
  });

  it('reports whether this player has voted, not who for', () => {
    const voting = stateWith({ impostorIds: [0], phase: { kind: 'vote', ballots: new Map() } });
    const cast = castBallot(voting, 2, 3);
    expect(view(cast, 2).youHaveVoted).toBe(true);
    expect(view(cast, 3).youHaveVoted).toBe(false);
    expect(view(cast, 3).phase).toMatchObject({ kind: 'vote', ballotsIn: 1, ballotsNeeded: 6 });
  });

  it('carries the parity meter', () => {
    const state = stateWith({ impostorIds: [0, 1], deadIds: [2] });
    // Three innocents left against two impostors: one more mistake is fatal.
    expect(view(state, 0).wrongVotesRemaining).toBe(1);
  });

  it('marks a dropped player as disconnected without removing them', () => {
    const state = stateWith({ impostorIds: [0] });
    const v = view(state, 0, { connected: new Set([0, 1, 2]) });
    expect(v.table.map((e) => e.connected)).toEqual([true, true, true, false, false, false]);
    // Still at the table, still counted.
    expect(v.table).toHaveLength(6);
  });

  it('takes the clock from the room, never from the round', () => {
    const state = stateWith({ impostorIds: [0] });
    expect(view(state, 0).secondsLeft).toBeNull();
    expect(view(state, 0, { secondsLeft: 42 }).secondsLeft).toBe(42);
  });

  it('names the word to everybody once the round is over', () => {
    const state = stateWith({
      impostorIds: [0],
      phase: { kind: 'over', winner: 'INNOCENTS', reason: 'ALL_IMPOSTORS_CAUGHT', guess: 'Giraffe' },
    });
    const v = view(state, 0);
    expect(v.phase).toMatchObject({ kind: 'over', word: 'Elephant', guess: 'Giraffe' });
    expect(v.you.word).toBe('Elephant');
    expect(v.table.every((e) => e.role !== null)).toBe(true);
  });

  it('sorts a tally by votes, so the leader reads first', () => {
    const state = stateWith({
      impostorIds: [0],
      phase: {
        kind: 'elimination',
        playerId: 2,
        wasImpostor: false,
        tally: new Map([
          [1, 2],
          [2, 3],
        ]),
      },
    });
    expect(publicPhase(state)).toMatchObject({
      tally: [
        { playerId: 2, votes: 3 },
        { playerId: 1, votes: 2 },
      ],
    });
  });
});
