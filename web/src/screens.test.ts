// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Player, SecretWord } from '@impostor/shared/game/model';
import type { Phase, RoundState } from '@impostor/shared/game/round';
import { tableView } from '@impostor/shared/view';
import { eliminationScreen, finalGuessScreen, resultScreen, tieScreen } from './screens';
import { load, type Session } from './session';

/**
 * The verdict screens, which are the ones the view refactor changed most.
 *
 * Moving from `RoundState` to a `TableView` turned two `ReadonlyMap` lookups
 * into array searches — a tally keyed by player id became a list of entries,
 * because a Map does not survive `JSON.stringify`. A wrong search here does not
 * throw: it silently reads nobody's vote as zero. `app.test.ts` plays a round
 * by clicking but never deadlocks one or hears a final guess, so these three
 * screens had no cover at all.
 */

const NAMES = ['Aisha', 'Ben', 'Carla', 'Dan', 'Eve', 'Finn'];

const WORD: SecretWord = {
  word: 'Elephant',
  hints: ['memory', 'circus', 'ivory'],
  category: 'animals',
};

function roundWith(phase: Phase, opts: { impostorIds: number[]; deadIds?: number[] }): RoundState {
  const dead = new Set(opts.deadIds ?? []);
  const bad = new Set(opts.impostorIds);
  const players: Player[] = NAMES.map((name, id) => ({
    id,
    name,
    role: bad.has(id) ? 'IMPOSTOR' : 'INNOCENT',
    alive: !dead.has(id),
  }));
  return {
    settings: {
      playerNames: NAMES,
      impostorCount: bad.size,
      clueLaps: 2,
      hintsForImpostors: true,
      impostorsKnowEachOther: false,
      lapTimerSeconds: 300,
      discussionTimerSeconds: null,
      categories: ['animals'],
    },
    secret: WORD,
    players,
    phase,
    impostorHints: new Map(),
    tieAlreadyVoided: false,
    votesHeld: 2,
  };
}

/** The rendered text, with markup and entities out of the way. */
function text(html: string): string {
  const host = document.createElement('div');
  host.innerHTML = html;
  return (host.textContent ?? '').replace(/\s+/g, ' ').trim();
}

const session = (): Session => load();

describe('the elimination screen', () => {
  const phase = {
    kind: 'elimination',
    playerId: 2,
    wasImpostor: false,
    tally: new Map([
      [2, 4],
      [5, 1],
    ]),
  } as const satisfies Phase;

  it('reads the right number of votes off the tally', () => {
    const round = roundWith(phase, { impostorIds: [0, 1], deadIds: [2] });
    const out = text(eliminationScreen(tableView(round), publicOf(round, 'elimination')));
    // Four, which is Carla's count — not Finn's one and not a silent zero.
    expect(out).toContain('Vote 2');
    expect(out).toContain('4 votes');
    expect(out).toContain('Carla');
    expect(out).toContain('was INNOCENT');
  });

  it('reads the tally by id, not by position', () => {
    // A synthetic tally, deliberately: `closeVote` only ever eliminates the
    // vote leader, so in a real round the eliminated player always sorts first
    // and reading `tally[0]` would pass. The screen must not depend on that —
    // the order is `publicPhase`'s business, and coupling a lookup to somebody
    // else's sort is how a silent zero gets in later.
    const round = roundWith(
      {
        kind: 'elimination',
        playerId: 5,
        wasImpostor: false,
        tally: new Map([
          [2, 9],
          [5, 3],
        ]),
      },
      { impostorIds: [0, 1], deadIds: [5] },
    );
    const out = text(eliminationScreen(tableView(round), publicOf(round, 'elimination')));
    expect(out).toContain('3 votes');
    expect(out).not.toContain('9 votes');
  });

  it('counts down the parity meter and names the next step', () => {
    // Two impostors against three innocents: one more mistake levels it.
    const round = roundWith(phase, { impostorIds: [0, 1], deadIds: [2] });
    const out = text(eliminationScreen(tableView(round), publicOf(round, 'elimination')));
    expect(out).toContain('One more wrong vote');
    expect(out).toContain('Next clue lap');
  });

  it('sends the round to the final guess once every impostor is out', () => {
    const round = roundWith({ ...phase, playerId: 1, wasImpostor: true }, {
      impostorIds: [0, 1],
      deadIds: [0, 1],
    });
    const out = text(eliminationScreen(tableView(round), publicOf(round, 'elimination')));
    expect(out).toContain('Every impostor is out');
    expect(out).toContain('Hear their guess');
  });

  it('calls the result when the impostors reach parity', () => {
    const round = roundWith(phase, { impostorIds: [0, 1], deadIds: [2, 3] });
    const out = text(eliminationScreen(tableView(round), publicOf(round, 'elimination')));
    expect(out).toContain('counts are level');
    expect(out).toContain('See the result');
  });
});

describe('the deadlock screen', () => {
  it('names everybody who tied, by seat rather than by index', () => {
    const round = roundWith(
      {
        kind: 'tieVoided',
        tiedPlayerIds: [1, 4],
        tally: new Map([
          [1, 2],
          [4, 2],
        ]),
      },
      { impostorIds: [0] },
    );
    const out = text(tieScreen(tableView(round), publicOf(round, 'tieVoided')));
    expect(out).toContain('Ben');
    expect(out).toContain('Eve');
    expect(out).not.toContain('Aisha');
    expect(out).toContain('Vote 2');
  });
});

describe('the final guess screen', () => {
  it('names the impostors, who are all revealed by now', () => {
    const round = roundWith({ kind: 'finalGuess' }, { impostorIds: [0, 3], deadIds: [0, 3] });
    const out = text(finalGuessScreen(tableView(round)));
    expect(out).toContain('Aisha');
    expect(out).toContain('Dan');
    expect(out).toContain('One guess between you');
    // Still not the answer: the guess is only a guess while they do not know it.
    expect(out).not.toContain(WORD.word);
  });
});

describe('the result screen', () => {
  it('names the word from the phase, not from the round', () => {
    const round = roundWith(
      {
        kind: 'over',
        winner: 'INNOCENTS',
        reason: 'ALL_IMPOSTORS_CAUGHT',
        guess: 'Giraffe',
      },
      { impostorIds: [0], deadIds: [0] },
    );
    const out = text(resultScreen(session(), tableView(round), publicOf(round, 'over')));
    expect(out).toContain('Innocents win');
    expect(out).toContain('Elephant');
    expect(out).toContain('Giraffe');
    // Every role is revealed at the end, which is what lets this screen say so.
    expect(out).toContain('Impostor');
  });
});

/**
 * The public form of a round's phase, narrowed.
 *
 * `render()` gets this narrowing from its exhaustive switch; a test has to ask
 * for it, and asking through `tableView` rather than building one by hand is
 * what keeps these assertions about the real projection.
 */
function publicOf<K extends Phase['kind']>(
  round: RoundState,
  kind: K,
): Extract<ReturnType<typeof tableView>['phase'], { kind: K }> {
  const phase = tableView(round).phase;
  if (phase.kind !== kind) throw new Error(`Round is in ${phase.kind}, not ${kind}`);
  return phase as Extract<ReturnType<typeof tableView>['phase'], { kind: K }>;
}
