// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Player, SecretWord } from '@impostor/shared/game/model';
import type { Phase, RoundState } from '@impostor/shared/game/round';
import { tableView, view } from '@impostor/shared/view';
import {
  clueScreen,
  discussionScreen,
  eliminationScreen,
  finalGuessScreen,
  resultScreen,
  revealCardScreen,
  tieScreen,
  voteScreen,
} from './screens';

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

  /**
   * The screen says who is out and what happens next, and nothing else.
   *
   * The counting box and the sentence under it were both asked for and both
   * taken out: a row of pips tallying the living on each side, and a line
   * reading the tally back. What is left of that reasoning is the button,
   * which still has to name the right next step — so these three cases are
   * still the three the screen has to tell apart, asserted on the one piece
   * of the screen that survived them.
   */
  it('offers another lap while the innocents still have room to be wrong', () => {
    // Two impostors against three innocents: one more mistake levels it.
    const round = roundWith(phase, { impostorIds: [0, 1], deadIds: [2] });
    const out = text(eliminationScreen(tableView(round), publicOf(round, 'elimination')));
    expect(out).toContain('Next clue lap');
  });

  it('sends the round to the final guess once every impostor is out', () => {
    const round = roundWith({ ...phase, playerId: 1, wasImpostor: true }, {
      impostorIds: [0, 1],
      deadIds: [0, 1],
    });
    expect(
      text(eliminationScreen(tableView(round), publicOf(round, 'elimination'))),
    ).toContain('Hear their guess');
  });

  it('calls the result when the impostors reach parity', () => {
    const round = roundWith(phase, { impostorIds: [0, 1], deadIds: [2, 3] });
    const out = text(eliminationScreen(tableView(round), publicOf(round, 'elimination')));
    expect(out).toContain('See the result');
  });

  it('counts nobody on screen, which is the whole point of taking it off', () => {
    const round = roundWith(phase, { impostorIds: [0], deadIds: [3] });
    const html = eliminationScreen(tableView(round), publicOf(round, 'elimination'));
    expect(html).not.toContain('Still in');
    expect(html).not.toContain('class="pip');
    // The standings in prose were the other half of the same tally.
    expect(html).not.toContain('wrong vote');
    expect(html).not.toContain('counts are level');
    // What a verdict screen is for: a name, a role, and the way on.
    expect(text(html)).toContain('was INNOCENT');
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
    const out = text(resultScreen({ Aisha: 3 }, tableView(round), publicOf(round, 'over')));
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

describe('who advances the round', () => {
  const round = roundWith({ kind: 'vote', ballots: new Map([[1, 0]]) }, { impostorIds: [0] });
  const noChoice = { cardLooked: false, cardKept: false, pickedSuspect: null };

  it('offers the table its own buttons on a passed device', () => {
    const v = tableView(round);
    expect(text(discussionScreen(v))).toContain('Vote now');
    const lapping = roundWith(
      { kind: 'clue', lap: 1, starterId: 0, tieBreak: false },
      { impostorIds: [0] },
    );
    expect(
      text(clueScreen(tableView(lapping), publicOf(lapping, 'clue'), true)),
    ).toContain('Everyone has spoken');
  });

  it('shows what is happening instead, when a clock advances it', () => {
    const v = tableView(round);
    const out = text(discussionScreen(v, false));
    // Not a disabled button: online there is nobody whose job it is to press
    // it, so offering one at all invites somebody to wait for a volunteer.
    expect(out).not.toContain('Vote now');
    expect(out).toContain('clock runs out');
  });

  it('never offers an online client the table’s counting button', () => {
    const v = tableView(round);
    const phase = publicOf(round, 'vote');
    // This is the bug the flag exists for: passing `voter: null` is how a
    // client says "I have already voted", and on a device it is how the table
    // says "we are all in, count them". Same argument, opposite meaning.
    expect(text(voteScreen(noChoice, v, phase, null, true))).toContain('Count the votes');
    const waiting = text(voteScreen(noChoice, v, phase, null, false));
    expect(waiting).not.toContain('Count the votes');
    expect(waiting).toContain('everybody has voted');
  });

  it('keeps the verdict screens readable without a Next button', () => {
    const out = roundWith(
      { kind: 'tieVoided', tiedPlayerIds: [0, 1], tally: new Map([[0, 1], [1, 1]]) },
      { impostorIds: [0] },
    );
    const v = tableView(out);
    const phase = publicOf(out, 'tieVoided');
    expect(text(tieScreen(v, phase, true))).toContain('Start the tie-break lap');
    expect(text(tieScreen(v, phase, false))).toContain('in a moment');
  });
});

describe('the final guess, when everybody has their own screen', () => {
  const round = roundWith({ kind: 'finalGuess' }, { impostorIds: [1], deadIds: [1] });
  const v = tableView(round, {});

  it('gives the impostor a box to type in', () => {
    const html = finalGuessScreen(v, true);
    expect(html).toContain('id="guess"');
    expect(html).toContain('Lock it in');
  });

  it('gives everybody else no box at all', () => {
    const html = finalGuessScreen(v, false);
    // Offering a box the room will refuse is a promise the screen cannot keep.
    expect(html).not.toContain('id="guess"');
    expect(html).not.toContain('Lock it in');
    expect(text(html)).toContain('Thinking of a word');
  });

  it('still names who is guessing, because that is not the secret', () => {
    expect(text(finalGuessScreen(v, false))).toContain('Ben');
  });

  it('addresses the impostor, and never the onlookers, as the one who is out', () => {
    expect(text(finalGuessScreen(v, true))).toContain('You are out');
    // Four players in five were being told they were out, on one phone each.
    expect(text(finalGuessScreen(v, false))).not.toContain('You are out');
  });

  it('is the impostor\u2019s screen by default, which is the passed phone', () => {
    expect(finalGuessScreen(v)).toContain('id="guess"');
  });
});

describe('the reveal card, by whose phone it is', () => {
  const round = roundWith({ kind: 'reveal', seenPlayerIds: new Set<number>() }, { impostorIds: [1] });
  const mine = view(round, 0, {});
  const state = { cardLooked: false, cardKept: false, pickedSuspect: null };

  it('asks a passed phone to be held', () => {
    const html = revealCardScreen(state, mine);
    expect(text(html)).toContain('Hold to reveal');
    expect(text(html)).toContain('pass it on');
  });

  it('asks your own phone to be tapped', () => {
    const html = revealCardScreen(state, mine, false);
    expect(text(html)).toContain('Tap to reveal');
    // Nobody is being handed anything, so nothing is passed on.
    expect(text(html)).not.toContain('pass it on');
  });

  it('does not warn about shoulders on a phone only you hold', () => {
    const looked = { ...state, cardLooked: true };
    expect(text(revealCardScreen(looked, mine))).toContain('over your shoulder');
    expect(text(revealCardScreen(looked, mine, false))).not.toContain('over your shoulder');
  });
});

/**
 * Every screen that shows a countdown has to let the ticker find it.
 *
 * `main.ts` moves the clock on by swapping the one element carrying
 * `id="clock"`, rather than redrawing the page, because redrawing destroys the
 * field somebody is typing into. A screen that draws a clock without the id
 * gets a clock that sits still — and nothing else goes wrong, so nobody would
 * notice until a round was being played. Hence a test rather than a comment.
 */
describe('the clock the ticker patches', () => {
  const lap = roundWith({ kind: 'clue', lap: 1, starterId: 0, tieBreak: false }, { impostorIds: [1] });
  const talk = roundWith({ kind: 'discussion' }, { impostorIds: [1] });

  it('is tagged on a spoken lap', () => {
    const table = tableView(lap, { secondsLeft: 30 });
    expect(clueScreen(table, publicOf(lap, 'clue'))).toContain('id="clock"');
  });

  it('is tagged on the discussion, which is where the chat box lives', () => {
    expect(discussionScreen(tableView(talk, { secondsLeft: 120 }))).toContain('id="clock"');
  });

  it('is absent when the discussion has no timer, because there is nothing to tick', () => {
    expect(discussionScreen(tableView(talk, { secondsLeft: null }))).not.toContain('id="clock"');
  });
});
