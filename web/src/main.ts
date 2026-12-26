import './style.css';
import {
  MAX_LAPS,
  MAX_PLAYERS,
  MIN_LAPS,
  MIN_PLAYERS,
  validate,
  type GameSettings,
} from './game/model';
import {
  advanceSpeaker,
  awardPoints,
  castBallot,
  closeVote,
  deal,
  markSeen,
  openVote,
  resolveElimination,
  startTieBreakLap,
  submitGuess,
  voteComplete,
} from './game/engine';
import { alive, type Phase, type RoundState } from './game/round';
import { categories, draw } from './game/wordPacks';
import { load, maxImpostorsFor, save, type Session } from './session';
import {
  cardGridScreen,
  clueScreen,
  discussionScreen,
  eliminationScreen,
  finalGuessScreen,
  resultScreen,
  revealCardScreen,
  setupScreen,
  tieScreen,
  voteScreen,
} from './screens';

const app = document.getElementById('app');
if (!app) throw new Error('#app is missing from the page');

const session: Session = load();

// ------------------------------------------------------------------ timers

let timerKey = '';
let deadline = 0;

/**
 * Seconds left on whichever timer the current phase runs, or null when the
 * table has it switched off.
 *
 * The deadline is wall-clock rather than a decrementing counter, so a
 * backgrounded tab resumes with the right number instead of a frozen one.
 */
function secondsLeft(round: RoundState | null): number | null {
  const phase = round?.phase;
  let total: number | null = null;
  let key = '';
  if (round && phase?.kind === 'clue') {
    total = round.settings.clueTurnTimerSeconds;
    key = `clue:${phase.lap}:${phase.turnIndex}:${phase.tieBreak}`;
  } else if (round && phase?.kind === 'discussion') {
    total = round.settings.discussionTimerSeconds;
    key = `talk:${round.votesHeld}`;
  }
  if (total === null) {
    timerKey = '';
    return null;
  }
  if (key !== timerKey) {
    timerKey = key;
    deadline = Date.now() + total * 1000;
  }
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
}

// ----------------------------------------------------------------- drawing

function currentVoter(round: RoundState) {
  if (round.phase.kind !== 'vote') return null;
  const ballots = round.phase.ballots;
  return alive(round).find((p) => !ballots.has(p.id)) ?? null;
}

function render(): void {
  const round = session.round;
  const seconds = secondsLeft(round);

  let html: string;
  if (round === null) {
    html = setupScreen(session);
  } else {
    const phase: Phase = round.phase;
    switch (phase.kind) {
      case 'reveal':
        html =
          session.openCardId === null
            ? cardGridScreen(session, round, phase)
            : revealCardScreen(round, session.openCardId);
        break;
      case 'clue':
        html = clueScreen(round, phase, seconds);
        break;
      case 'discussion':
        html = discussionScreen(round, seconds);
        break;
      case 'vote':
        html = voteScreen(session, round, phase, currentVoter(round));
        break;
      case 'tieVoided':
        html = tieScreen(round, phase);
        break;
      case 'elimination':
        html = eliminationScreen(round, phase);
        break;
      case 'finalGuess':
        html = finalGuessScreen(round);
        break;
      case 'over':
        html = resultScreen(session, round, phase);
        break;
      default: {
        // Exhaustiveness: a new phase without a screen is a compile error.
        const unreachable: never = phase;
        throw new Error(`No screen for ${JSON.stringify(unreachable)}`);
      }
    }
  }
  app!.innerHTML = html;
}

// ------------------------------------------------------------------ edits

function patch(over: Partial<GameSettings>): void {
  session.settings = { ...session.settings, ...over };
  const cap = maxImpostorsFor(session.settings.playerNames);
  if (session.settings.impostorCount > cap) {
    session.settings = { ...session.settings, impostorCount: cap };
  }
  save(session);
  render();
}

const step = (value: number, by: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, value + by));

function startRound(): void {
  if (validate(session.settings).length > 0) return;
  const used = new Set(session.usedWords);
  let secret = draw(session.settings.categories, used);
  if (secret === null) {
    session.usedWords = [];
    secret = draw(session.settings.categories, new Set());
  }
  if (secret === null) return;

  session.usedWords = [...session.usedWords, secret.word.toLowerCase()];
  session.roundNumber += 1;
  session.lastAward = {};
  session.openCardId = null;
  session.handedOver = false;
  session.round = deal(session.settings, secret);
  save(session);
  render();
}

/** Banks the round's points. Called once, whichever way the round ended. */
function bank(round: RoundState): void {
  if (Object.keys(session.lastAward).length > 0) return;
  const award = awardPoints(round);
  const next: Record<number, number> = {};
  const scores = { ...session.scores };
  for (const [id, points] of award) {
    next[id] = points;
    const name = round.players.find((p) => p.id === id)!.name;
    scores[name] = (scores[name] ?? 0) + points;
  }
  session.lastAward = next;
  session.scores = scores;
  save(session);
}

function advance(next: RoundState): void {
  session.round = next;
  if (next.phase.kind === 'over') bank(next);
  render();
}

function handle(action: string, arg: string | undefined): void {
  const set = session.settings;
  const round = session.round;
  const index = Number(arg);

  switch (action) {
    // --- setup -------------------------------------------------------
    case 'add': {
      if (set.playerNames.length >= MAX_PLAYERS) return;
      const taken = new Set(set.playerNames);
      let n = set.playerNames.length + 1;
      while (taken.has(`Player ${n}`)) n += 1;
      return patch({ playerNames: [...set.playerNames, `Player ${n}`] });
    }
    case 'remove': {
      if (set.playerNames.length <= MIN_PLAYERS) return;
      return patch({ playerNames: set.playerNames.filter((_, i) => i !== index) });
    }
    case 'impostors-up':
    case 'impostors-down':
      return patch({
        impostorCount: step(
          set.impostorCount,
          action.endsWith('up') ? 1 : -1,
          1,
          maxImpostorsFor(set.playerNames),
        ),
      });
    case 'laps-up':
    case 'laps-down':
      return patch({
        clueLaps: step(set.clueLaps, action.endsWith('up') ? 1 : -1, MIN_LAPS, MAX_LAPS),
      });
    case 'hints':
      return patch({ hintsForImpostors: !set.hintsForImpostors });
    case 'partners':
      return patch({ impostorsKnowEachOther: !set.impostorsKnowEachOther });
    case 'clue-timer':
      return patch({ clueTurnTimerSeconds: set.clueTurnTimerSeconds === null ? 15 : null });
    case 'talk-timer':
      return patch({ discussionTimerSeconds: set.discussionTimerSeconds === null ? 90 : null });
    case 'clue-seconds-up':
    case 'clue-seconds-down':
      return patch({
        clueTurnTimerSeconds: step(
          set.clueTurnTimerSeconds ?? 15,
          action.endsWith('up') ? 5 : -5,
          5,
          60,
        ),
      });
    case 'talk-seconds-up':
    case 'talk-seconds-down':
      return patch({
        discussionTimerSeconds: step(
          set.discussionTimerSeconds ?? 90,
          action.endsWith('up') ? 15 : -15,
          30,
          300,
        ),
      });
    case 'category': {
      if (arg === undefined) return;
      const chosen = new Set(set.categories);
      if (!chosen.delete(arg)) chosen.add(arg);
      // Never let the table deselect everything: nothing could be dealt.
      if (chosen.size === 0) return;
      return patch({ categories: categories.filter((c) => chosen.has(c)) });
    }
    case 'reset-scores':
      session.scores = {};
      session.roundNumber = 0;
      session.usedWords = [];
      save(session);
      return render();
    case 'deal':
      return startRound();
    case 'setup':
      session.round = null;
      session.openCardId = null;
      return render();
  }

  if (!round) return;

  switch (action) {
    // --- the round ---------------------------------------------------
    case 'open':
      session.openCardId = index;
      return render();
    case 'seen': {
      const id = session.openCardId;
      if (id === null) return;
      session.openCardId = null;
      return advance(markSeen(round, id));
    }
    case 'next-speaker':
      return advance(advanceSpeaker(round));
    case 'open-vote':
      return advance(openVote(round));
    case 'handover':
      session.handedOver = true;
      return render();
    case 'ballot': {
      const voter = currentVoter(round);
      if (!voter) return;
      session.handedOver = false;
      return advance(castBallot(round, voter.id, index));
    }
    case 'count':
      if (!voteComplete(round)) return;
      return advance(closeVote(round));
    case 'tie-break':
      session.handedOver = false;
      return advance(startTieBreakLap(round));
    case 'resolve':
      return advance(resolveElimination(round));
    case 'guess': {
      const field = document.getElementById('guess');
      const said = field instanceof HTMLInputElement ? field.value : '';
      if (said.trim() === '') return;
      return advance(submitGuess(round, said));
    }
  }
}

// --------------------------------------------------------------- listeners

app.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const el = target.closest<HTMLElement>('[data-act]');
  if (!el || el.matches('input')) return;
  if (el instanceof HTMLButtonElement && el.disabled) return;
  handle(el.dataset['act'] ?? '', el.dataset['arg']);
});

// The switches are spans with role="switch", so they need their own keys.
app.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const target = event.target;
  if (!(target instanceof HTMLElement) || target.getAttribute('role') !== 'switch') return;
  event.preventDefault();
  handle(target.dataset['act'] ?? '', target.dataset['arg']);
});

/**
 * Names are edited in place rather than re-rendered: rebuilding the markup on
 * every keystroke would throw away the caret. Only the deal button, whose
 * enabled state depends on the names being valid, is refreshed here.
 */
app.addEventListener('input', (event) => {
  const field = event.target;
  if (!(field instanceof HTMLInputElement) || field.dataset['act'] !== 'name') return;
  const index = Number(field.dataset['arg']);
  const names = [...session.settings.playerNames];
  if (index < 0 || index >= names.length) return;
  names[index] = field.value;
  session.settings = { ...session.settings, playerNames: names };
  save(session);
  const dealButton = app!.querySelector<HTMLButtonElement>('button[data-act="deal"]');
  if (dealButton) dealButton.disabled = validate(session.settings).length > 0;
});

// One ticker for both countdowns; it only redraws while a clock is running.
window.setInterval(() => {
  const phase = session.round?.phase.kind;
  if (phase !== 'clue' && phase !== 'discussion') return;
  const left = secondsLeft(session.round);
  if (left !== null && left > 0) render();
}, 500);

render();
