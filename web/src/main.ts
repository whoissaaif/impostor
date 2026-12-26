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
import { categories, draw, pool } from './game/wordPacks';
import {
  allCategoryIds,
  blankPack,
  blankWord,
  idFor,
  MAX_WORDS,
  validate as validatePack,
  withId,
  type WordPack,
} from './game/customPacks';
import { load, maxImpostorsFor, save, type Session } from './session';
import {
  cardGridScreen,
  categoryEditorScreen,
  menuScreen,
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
    // Outside a round the route is a screen, not a phase. The editor is checked
    // first because it opens over whichever screen summoned it.
    if (session.draft !== null) {
      html = categoryEditorScreen(session, session.draft);
    } else if (session.screen === 'menu') {
      html = menuScreen(session);
    } else {
      html = setupScreen(session);
    }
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

/**
 * Starts over: the scoreboard, the round count and the played words all go.
 *
 * The roster is deliberately kept: it is usually the same people, and retyping
 * five names to start a fresh board would be its own papercut.
 */
function newGame(): void {
  session.scores = {};
  session.roundNumber = 0;
  session.usedWords = [];
  session.lastAward = {};
  session.confirmingNewGame = false;
  session.screen = 'setup';
  save(session);
  render();
}

function startRound(): void {
  if (validate(session.settings).length > 0) return;
  if (pool(session.settings.categories, session.customPacks).length === 0) return;
  const used = new Set(session.usedWords);
  let secret = draw(session.settings.categories, used, Math.random, session.customPacks);
  if (secret === null) {
    session.usedWords = [];
    secret = draw(session.settings.categories, new Set(), Math.random, session.customPacks);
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

/** Rewrites the open draft. Mirrors the Android view model's draft setters. */
function patchDraft(change: (draft: WordPack) => WordPack, redraw = true): void {
  if (session.draft === null) return;
  session.draft = change(session.draft);
  if (redraw) render();
}

/**
 * Saves the open draft and selects it.
 *
 * A table that has just written a category wants to play it, so saving one turns
 * it on. Blank rows are dropped: the editor starts with three and nobody should
 * have to tidy up after it.
 */
function saveDraft(): void {
  const draft = session.draft;
  if (draft === null || validatePack(draft, session.customPacks).length > 0) return;
  const trimmed: WordPack = {
    ...draft,
    name: draft.name.trim(),
    words: draft.words
      .filter((e) => e.word.trim() !== '')
      .map((e) => ({ ...e, word: e.word.trim(), hints: e.hints.map((h) => h.trim()) })),
  };
  const existing = session.customPacks.some((p) => p.id === trimmed.id);
  const saved = existing
    ? withId(trimmed, trimmed.id)
    : withId(trimmed, idFor(trimmed.name, new Set(allCategoryIds(session.customPacks))));

  session.customPacks = existing
    ? session.customPacks.map((p) => (p.id === saved.id ? saved : p))
    : [...session.customPacks, saved];
  if (!session.settings.categories.includes(saved.id)) {
    session.settings = {
      ...session.settings,
      categories: [...session.settings.categories, saved.id],
    };
  }
  session.draft = null;
  save(session);
  render();
}

/**
 * Forgets a category, and the selection that named it.
 *
 * Dropping the id matters: a selection pointing at a pack that is gone would
 * leave the draw with nothing to pick from.
 */
function deletePack(id: string): void {
  session.customPacks = session.customPacks.filter((p) => p.id !== id);
  const remaining = session.settings.categories.filter((c) => c !== id);
  session.settings = {
    ...session.settings,
    categories: remaining.length > 0 ? remaining : [...categories],
  };
  session.draft = null;
  save(session);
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
      // Filtered through the full id list rather than the built-ins, so the
      // table's own categories survive a toggle.
      return patch({
        categories: allCategoryIds(session.customPacks).filter((c) => chosen.has(c)),
      });
    }
    case 'pack-new':
      session.draft = blankPack();
      return render();
    case 'pack-edit':
      session.draft = session.customPacks.find((p) => p.id === arg) ?? null;
      return render();
    case 'pack-cancel':
      session.draft = null;
      return render();
    case 'pack-add-word':
      return patchDraft((d) =>
        d.words.length >= MAX_WORDS ? d : { ...d, words: [...d.words, blankWord()] },
      );
    case 'pack-remove-word':
      return patchDraft((d) => ({ ...d, words: d.words.filter((_, i) => i !== index) }));
    case 'pack-save':
      return saveDraft();
    case 'pack-delete':
      if (session.draft === null) return;
      return deletePack(session.draft.id);
    // --- the menu ----------------------------------------------------
    case 'menu':
      session.round = null;
      session.openCardId = null;
      session.draft = null;
      session.confirmingNewGame = false;
      session.screen = 'menu';
      return render();
    case 'new-game': {
      // Clearing a board five rounds in is the one irreversible thing on the
      // menu, so it asks first.
      const saved = session.roundNumber > 0 || Object.keys(session.scores).length > 0;
      if (saved) {
        session.confirmingNewGame = true;
        return render();
      }
      return newGame();
    }
    case 'new-game-confirm':
      return newGame();
    case 'new-game-cancel':
      session.confirmingNewGame = false;
      return render();
    case 'continue':
      session.screen = 'setup';
      return render();
    case 'deal':
      return startRound();
    case 'setup':
      session.round = null;
      session.openCardId = null;
      session.screen = 'setup';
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
 * Text is edited in place rather than re-rendered: rebuilding the markup on
 * every keystroke would throw away the caret. Only the button whose enabled
 * state depends on what was typed is refreshed here.
 *
 * The cost is that the "not ready yet" list goes stale until the next click. The
 * alternative is a lost caret on every keystroke, which is worse — and the one
 * thing that must not go stale, whether the thing can be saved at all, does not.
 */
app.addEventListener('input', (event) => {
  const field = event.target;
  if (!(field instanceof HTMLInputElement)) return;
  const action = field.dataset['act'];
  const arg = field.dataset['arg'];

  if (action === 'name') {
    const index = Number(arg);
    const names = [...session.settings.playerNames];
    if (index < 0 || index >= names.length) return;
    names[index] = field.value;
    session.settings = { ...session.settings, playerNames: names };
    save(session);
    const dealButton = app!.querySelector<HTMLButtonElement>('button[data-act="deal"]');
    if (dealButton) dealButton.disabled = validate(session.settings).length > 0;
    return;
  }

  if (action === 'pack-name') {
    patchDraft((d) => ({ ...d, name: field.value }), false);
  } else if (action === 'pack-word') {
    const index = Number(arg);
    patchDraft(
      (d) => ({
        ...d,
        words: d.words.map((e, i) => (i === index ? { ...e, word: field.value } : e)),
      }),
      false,
    );
  } else if (action === 'pack-hint') {
    const [rawIndex, rawHint] = (arg ?? '').split(':');
    const index = Number(rawIndex);
    const hintIndex = Number(rawHint);
    patchDraft(
      (d) => ({
        ...d,
        words: d.words.map((e, i) => {
          if (i !== index) return e;
          const hints = [...e.hints];
          while (hints.length <= hintIndex) hints.push('');
          hints[hintIndex] = field.value;
          return { ...e, hints };
        }),
      }),
      false,
    );
  } else {
    return;
  }

  const saveButton = app!.querySelector<HTMLButtonElement>('button[data-act="pack-save"]');
  if (saveButton && session.draft) {
    saveButton.disabled = validatePack(session.draft, session.customPacks).length > 0;
  }
});

// One ticker for both countdowns; it only redraws while a clock is running.
window.setInterval(() => {
  const phase = session.round?.phase.kind;
  if (phase !== 'clue' && phase !== 'discussion') return;
  const left = secondsLeft(session.round);
  if (left !== null && left > 0) render();
}, 500);

render();
