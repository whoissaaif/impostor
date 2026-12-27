import './style.css';
import {
  LAP_TIMER_CHOICES,
  MAX_LAPS,
  MAX_PLAYERS,
  MIN_LAPS,
  MIN_PLAYERS,
  validate,
} from '@impostor/shared/game/model';
import {
  awardPoints,
  castBallot,
  closeVote,
  deal,
  endLap,
  markSeen,
  openVote,
  resolveElimination,
  startTieBreakLap,
  submitGuess,
  voteComplete,
} from '@impostor/shared/game/engine';
import { alive, type RoundState } from '@impostor/shared/game/round';
import type {
  PlayerView,
  PublicPhase,
  RoomView,
  TableEntry,
  TableView,
} from '@impostor/shared/protocol';
import { tableView, view } from '@impostor/shared/view';
import { categories, draw, pool } from '@impostor/shared/game/wordPacks';
import {
  allCategoryIds,
  blankPack,
  blankWord,
  idFor,
  MAX_WORDS,
  validate as validatePack,
  withId,
  type WordPack,
} from '@impostor/shared/game/customPacks';
import {
  defaultRoster,
  defaultRules,
  load,
  maxImpostorsFor,
  MAX_GAME_NAME,
  roundNumberOf,
  save,
  scoresOf,
  settingsOf,
  type SavedGame,
  type Session,
} from './session';
import {
  cardGridScreen,
  categoryEditorScreen,
  menuScreen,
  clueScreen,
  discussionScreen,
  eliminationScreen,
  finalGuessScreen,
  leaveScreen,
  resultScreen,
  revealCardScreen,
  savedGamesScreen,
  settingsScreen,
  setupScreen,
  tieScreen,
  voteScreen,
} from './screens';
import { CODE_LENGTH } from '@impostor/shared/codes';
import { connect } from './online/connection';
import { Play } from './online/play';
import { isCode, normaliseCode } from '@impostor/shared/codes';
import {
  connectingScreen,
  goneScreen,
  chatPanel,
  clueLog,
  joinScreen,
  leaveRoomScreen,
  lobbyScreen,
  rulesScreen,
  typedClueScreen,
} from './online/screens';

const app = document.getElementById('app');
if (!app) throw new Error('#app is missing from the page');

const session: Session = load();

// -------------------------------------------------------------- online

/**
 * Where the room service lives.
 *
 * A build-time value, because the site is on Pages and the room is on
 * workers.dev, so there is nothing to infer from the current origin. Set
 * `VITE_ROOM_URL` to point a local build at `wrangler dev`.
 */
const ROOM_URL: string =
  (import.meta.env['VITE_ROOM_URL'] as string | undefined) ??
  'https://impostor-room.saifab642.workers.dev';

/**
 * The online game, or null when this device is being passed around.
 *
 * Null is the local mode, the same way `session.round === null` is the lobby:
 * one nullable thing rather than a mode flag that can disagree with itself.
 */
let online: Play | null = null;

function onlinePort(): ConstructorParameters<typeof Play>[0] {
  return {
    baseUrl: ROOM_URL,
    connect,
    createRoom: async () => {
      const made = await fetch(`${ROOM_URL}/rooms`, { method: 'POST' });
      if (!made.ok) throw new Error(`The room service said ${made.status}`);
      const { code } = (await made.json()) as { code: string };
      return code;
    },
    redraw: () => render(),
    remember: {
      get: () => localStorage.getItem('impostor.name') ?? '',
      set: (name) => localStorage.setItem('impostor.name', name),
      lastRoom: () => localStorage.getItem('impostor.room.last'),
      setLastRoom: (code) => {
        if (code === null) localStorage.removeItem('impostor.room.last');
        else localStorage.setItem('impostor.room.last', code);
      },
    },
  };
}

function startOnline(): void {
  online = new Play(onlinePort());
  render();
}

/**
 * The link that drops somebody into a room.
 *
 * The code is in the query rather than the hash, because a hash is not sent
 * anywhere and this link is read by the page itself either way — but a query
 * survives being pasted into apps that rewrite links, and a hash does not
 * always. Nothing identifying is in it: a room code names a room, and the
 * room decides who gets in.
 */
const inviteLink = (code: string): string =>
  `${location.origin}${location.pathname}?room=${encodeURIComponent(code)}`;

/**
 * Hands the link to whatever the device uses for sharing.
 *
 * `navigator.share` opens the real share sheet on a phone, which is where
 * this is used; everywhere else it is absent and the link goes to the
 * clipboard instead. A cancelled share sheet rejects, and that is a person
 * changing their mind rather than a failure.
 */
async function invite(code: string): Promise<void> {
  if (code === '') return;
  const url = inviteLink(code);
  const text = `Join my game of Impostor — room ${code}`;
  try {
    if (navigator.share !== undefined) {
      await navigator.share({ title: 'Impostor', text, url });
      return;
    }
  } catch {
    return; // they closed the sheet
  }
  await navigator.clipboard?.writeText(url);
}

/**
 * Reads a field and empties it.
 *
 * Emptied here rather than on the next render, because the next render is a
 * frame from the room and may be a second away. A clue still sitting in the
 * box reads as unsent, and the cure for that is sending it twice.
 */
function takeTyped(id: string): string {
  const field = document.getElementById(id);
  if (!(field instanceof HTMLInputElement)) return '';
  const said = field.value.trim();
  field.value = '';
  return said;
}

/**
 * Walks back into the room this device was in, after a reload.
 *
 * A reload is not leaving: the socket drops, the seat is held, and the member
 * token is still in storage — but a fresh page starts at the menu and never
 * asks. Reloading mid-round therefore looked exactly like being thrown out.
 *
 * Only ever resumes a room, never a local game: the passed device already
 * restores itself from the session, and a tab reopened days later should get
 * the menu rather than somebody else's lobby.
 */
function resumeRoom(): void {
  // An invite beats a resume: somebody following a link to room ZZZZ means
  // to be in ZZZZ, not back in whatever room this device was in last week.
  const invited = new URLSearchParams(location.search).get('room');
  // Normalised before it is checked, not after: a link is pasted through
  // chat apps and typed out loud, and comes back lowercased or spaced as
  // often as not. Checking the raw text turned a working invite into the
  // menu, which looks exactly like a broken link.
  const code = invited === null ? '' : normaliseCode(invited);
  if (isCode(code)) {
    const game = new Play(onlinePort());
    game.type('code', code);
    game.type('name', localStorage.getItem('impostor.name') ?? '');
    online = game;
    // Not joined outright: the name may be blank, and a stranger's link
    // should land on the door rather than walk somebody in under a name
    // they have not seen. The code is filled in, which is the tedious part.
    history.replaceState(null, '', location.pathname);
    render();
    return;
  }
  if (localStorage.getItem('impostor.room.last') === null) return;
  const game = new Play(onlinePort());
  if (!game.resume()) return;
  online = game;
  render();
}

/**
 * Which saved board the list is asking about before it forgets one. Screen
 * state, not session state: a reload has no list open to ask from.
 */
let deletingGameId: string | null = null;

/**
 * Which screen asked for the settings, so backing out returns to it: a table
 * changing the laps mid-setup should not lose the names it has just typed.
 */
let settingsCameFrom: Session['screen'] = 'menu';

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
    total = round.settings.lapTimerSeconds;
    key = `clue:${phase.lap}:${phase.tieBreak}:${round.votesHeld}`;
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

/**
 * Whose ballot the device is holding.
 *
 * Local-only by nature: online, every living player votes at once and there is
 * no queue. It still reads from the round rather than from a view, because
 * which ballots are outstanding is exactly what a view refuses to say.
 */
function currentVoter(round: RoundState): TableEntry | null {
  if (round.phase.kind !== 'vote') return null;
  const ballots = round.phase.ballots;
  const next = alive(round).find((p) => !ballots.has(p.id));
  return next ? (tableView(round).table.find((e) => e.id === next.id) ?? null) : null;
}

/**
 * The online game's screen, from the room's last word on the matter.
 *
 * The round screens here are the *same functions* the local game calls, given
 * the same view — which is the whole return on milestone 1. What differs is
 * only where the view came from: a socket rather than a reducer in this tab.
 */
function onlineHtml(game: Play): string {
  const { stage, room, status, draft } = game.state;
  if (stage.kind === 'join') return joinScreen(draft.name, draft.code, draft.error);
  if (stage.kind === 'gone') return goneScreen(stage.why);
  if (stage.kind === 'leaving') return leaveRoomScreen(room?.round != null);
  if (room === null) return connectingScreen(status, draft.code);
  if (stage.kind === 'rules') return rulesScreen(room, categories);

  const whole = room.round;
  // Chat opens in the lobby and stays open through the round, except during a
  // clue lap: the lap is a queue, and free chat over one is only everybody
  // talking across whoever's turn it is. The room refuses it too — this is
  // the same rule drawn, not a second one.
  const lap = whole?.phase.kind === 'clue';
  const ghost = whole !== null && !whole.you.alive;
  const chat = chatPanel(
    room,
    !lap || ghost,
    ghost ? '' : 'The table is quiet until the lap is over.',
  );
  if (whole === null) return lobbyScreen(room, draft.kicking) + chat;
  // The clock runs here, not in the room: what arrived was how long was left
  // when the room last spoke, and the screens want how long is left now.
  const v = { ...whole, secondsLeft: game.countdown() };

  // A reconnect arrives mid-phase, so there is no "waiting" screen between the
  // socket coming back and the round reappearing: the view is simply current.
  switch (v.phase.kind) {
    case 'reveal':
      // No card grid online: there is nothing to pick up, because the only card
      // this device can show is this player's own.
      // Not a passed phone: this one is yours for the whole round.
      return revealCardScreen(draft, v, false);
    case 'clue':
      // Two different laps. A typed one is a queue and has to say whose turn
      // it is; a spoken one is the table talking, and the app is only keeping
      // time — which is what the local screen has always drawn.
      return room.rules.typedClues
        ? typedClueScreen(v, v.phase) + chat
        : clueScreen(v, v.phase, room.you.isHost, 'hurry') + chat;
    case 'discussion':
      // The clue log stays up: the discussion is about what was said, and
      // nobody should be scrolling back through memory for it.
      // The host may call the vote early in either mode; the clock still
      // ends it, so a host who wanders off slows the room and cannot stop it.
      return discussionScreen(v, room.you.isHost, 'hurry') + clueLog(v) + chat;
    case 'vote':
      // The voter is always this player, unlike a passed device where the
      // screen has to name whoever is holding it. Once they have cast, `null`
      // puts up the waiting state rather than the table's counting button —
      // which is exactly what `byHand: false` is for.
      return (
        voteScreen(draft, v, v.phase, v.youHaveVoted ? null : seatOf(v, v.you.id), false) +
        clueLog(v) +
        chat
      );
    case 'tieVoided':
      return tieScreen(v, v.phase, false) + chat;
    case 'elimination':
      return eliminationScreen(v, v.phase, false) + chat;
    case 'finalGuess':
      // Only the impostors are given a box. The room refuses anybody else's
      // guess anyway, so offering it was a promise it would not keep.
      return finalGuessScreen(v, v.you.role === 'IMPOSTOR') + clueLog(v) + chat;
    case 'over':
      return resultScreen(scoresFrom(room), v, v.phase) + clueLog(v) + chat;
    default: {
      const unreachable: never = v.phase;
      throw new Error(`No screen for ${JSON.stringify(unreachable)}`);
    }
  }
}

/** This player's own row at the table, which the vote screen addresses. */
const seatOf = (v: PlayerView, id: number): TableEntry | null =>
  v.table.find((p) => p.id === id) ?? null;

/** The room's scoreboard, in the shape the shared result screen reads. */
const scoresFrom = (room: RoomView): Record<string, number> =>
  Object.fromEntries(room.scores.map((e) => [e.name, e.points]));

/**
 * Carries a half-typed clue through a re-render.
 *
 * Every screen is a string and the whole app is `innerHTML`, so a render
 * destroys the element somebody is typing into. Locally that was harmless:
 * nothing re-renders while a thumb is on the keyboard. Online, anybody else's
 * chat line arrives as a frame and redraws the room, and the clue you were
 * halfway through typing goes with it — through no fault of yours, which is
 * the worst kind of bug to be on the end of.
 *
 * Returns the function that puts it back. Keyed on the element's id, so it
 * only finds the field again if that screen still has one.
 */
function keepTyping(): () => void {
  const was = document.activeElement;
  if (!(was instanceof HTMLInputElement) || was.id === '') return () => {};
  const { id, value, selectionStart, selectionEnd } = was;
  return () => {
    const back = document.getElementById(id);
    if (!(back instanceof HTMLInputElement)) return;
    back.value = value;
    // `preventScroll` because a phone keyboard is already covering half the
    // screen; jumping the page to the field fights whatever you were reading.
    back.focus({ preventScroll: true });
    if (selectionStart !== null && selectionEnd !== null) {
      back.setSelectionRange(selectionStart, selectionEnd);
    }
  };
}

function render(): void {
  const typing = keepTyping();
  if (online !== null) {
    app!.innerHTML = onlineHtml(online);
    typing();
    return;
  }
  const round = session.round;
  const seconds = secondsLeft(round);

  /**
   * The round, projected.
   *
   * Every screen below is driven by a view rather than by `RoundState`, even
   * though this build holds the round in the same process and could hand it
   * over whole. That is the point: one render path serves the passed device and
   * an online client, so the two cannot drift, and the local game exercises the
   * projection every time it is played. `view.ts` is the only place that decides
   * what a player may know.
   */
  const facts = { secondsLeft: seconds, roundNumber: roundNumberOf(session) };
  const table: TableView | null = round === null ? null : tableView(round, facts);
  /** The open card's own view. Only the reveal addresses one player. */
  const mine: PlayerView | null =
    round === null || session.openCardId === null
      ? null
      : view(round, session.openCardId, facts);

  let html: string;
  if (round === null) {
    // Outside a round the route is a screen, not a phase. The editor is checked
    // first because it opens over whichever screen summoned it.
    if (session.draft !== null) {
      html = categoryEditorScreen(session, session.draft);
    } else if (session.screen === 'continue') {
      html = savedGamesScreen(session, deletingGameId);
    } else if (session.screen === 'settings') {
      html = settingsScreen(session);
    } else if (session.screen === 'setup' && session.current !== null) {
      html = setupScreen(session, session.current);
    } else {
      html = menuScreen(session);
    }
  } else if (session.leaving) {
    // The home prompt replaces the round's screen rather than sitting over it:
    // a table mid-reveal should be in no doubt that the round is about to end.
    html = leaveScreen(session);
  } else if (table === null) {
    throw new Error('A round without a view');
  } else {
    const phase: PublicPhase = table.phase;
    switch (phase.kind) {
      case 'reveal':
        html =
          mine === null
            ? cardGridScreen(table, phase)
            : revealCardScreen(session, mine);
        break;
      case 'clue':
        html = clueScreen(table, phase);
        break;
      case 'discussion':
        html = discussionScreen(table);
        break;
      case 'vote':
        html = voteScreen(session, table, phase, currentVoter(round));
        break;
      case 'tieVoided':
        html = tieScreen(table, phase);
        break;
      case 'elimination':
        html = eliminationScreen(table, phase);
        break;
      case 'finalGuess':
        html = finalGuessScreen(table);
        break;
      case 'over':
        html = resultScreen(scoresOf(session), table, phase);
        break;
      default: {
        // Exhaustiveness: a new phase without a screen is a compile error.
        const unreachable: never = phase;
        throw new Error(`No screen for ${JSON.stringify(unreachable)}`);
      }
    }
  }
  app!.innerHTML = html;
  // The newest line is the one somebody is waiting to read, and `innerHTML`
  // leaves a fresh element scrolled to the top. Done here rather than in the
  // screen, because scroll position is not something markup can express.
  const chat = document.getElementById('chat');
  if (chat) chat.scrollTop = chat.scrollHeight;
  typing();
}

// ------------------------------------------------------------------ edits

/** Rewrites the house rules: what the table sets once and rarely touches. */
function patchRules(over: Partial<Session['rules']>): void {
  session.rules = { ...session.rules, ...over };
  save(session);
  render();
}

/**
 * Rewrites the open board and, if it is already saved, its entry in the list.
 *
 * A board that has not been dealt yet is a draft and stays out of the list;
 * dealing is what commits one.
 */
function patchGame(change: (game: SavedGame) => SavedGame, redraw = true): void {
  const open = session.current;
  if (open === null) return;
  const next = { ...change(open), updatedAt: Date.now() };
  const cap = maxImpostorsFor(next.playerNames);
  if (next.impostorCount > cap) next.impostorCount = cap;
  session.current = next;
  if (session.games.some((g) => g.id === next.id)) {
    session.games = [next, ...session.games.filter((g) => g.id !== next.id)];
  }
  save(session);
  if (redraw) render();
}

/**
 * Names a fresh board and opens it.
 *
 * The roster is copied from the most recent board, because it is usually the
 * same people and retyping five names would be its own papercut.
 */
/** Back to the front door, abandoning any round in progress. */
function toMenu(): void {
  session.round = null;
  session.openCardId = null;
  session.draft = null;
  session.current = null;
  session.leaving = false;
  deletingGameId = null;
  session.screen = 'menu';
  render();
}

function newGame(): void {
  const previous = session.games[0];
  const taken = new Set(session.games.map((g) => g.name.trim().toLowerCase()));
  let n = session.games.length + 1;
  while (taken.has(`game ${n}`)) n += 1;
  const takenIds = new Set(session.games.map((g) => g.id));
  let id = `g${Date.now()}`;
  while (takenIds.has(id)) id = `${id}x`;

  session.current = {
    id,
    name: `Game ${n}`,
    updatedAt: Date.now(),
    playerNames: previous ? [...previous.playerNames] : [...defaultRoster()],
    impostorCount: previous ? previous.impostorCount : 1,
    scores: {},
    roundNumber: 0,
    usedWords: [],
  };
  session.round = null;
  session.openCardId = null;
  session.screen = 'setup';
  render();
}

const step = (value: number, by: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, value + by));

function startRound(): void {
  const open = session.current;
  if (open === null || open.name.trim() === '') return;
  const settings = settingsOf(session);
  if (validate(settings).length > 0) return;
  if (pool(settings.categories, session.customPacks).length === 0) return;

  // Reuse words rather than refuse to deal: a table that has played out a
  // category should not hit a dead end mid-evening.
  let secret = draw(settings.categories, new Set(open.usedWords), Math.random, session.customPacks);
  const reused = secret === null;
  if (reused) {
    secret = draw(settings.categories, new Set(), Math.random, session.customPacks);
  }
  if (secret === null) return;
  const word = secret.word.toLowerCase();

  patchGame(
    (game) => ({
      ...game,
      usedWords: reused ? [word] : [...game.usedWords, word],
      roundNumber: game.roundNumber + 1,
    }),
    false,
  );
  // Dealing is what turns a named draft into a saved game.
  const dealt = session.current!;
  if (!session.games.some((g) => g.id === dealt.id)) {
    session.games = [dealt, ...session.games];
  }
  session.lastAward = {};
  session.openCardId = null;
  session.pickedSuspect = null;
  session.round = deal(settings, secret);
  save(session);
  render();
}

/** Banks the round's points. Called once, whichever way the round ended. */
function bank(round: RoundState): void {
  if (Object.keys(session.lastAward).length > 0) return;
  const award = awardPoints(round);
  const next: Record<number, number> = {};
  const scores = { ...(session.current?.scores ?? {}) };
  for (const [id, points] of award) {
    next[id] = points;
    const name = round.players.find((p) => p.id === id)!.name;
    scores[name] = (scores[name] ?? 0) + points;
  }
  session.lastAward = next;
  patchGame((game) => ({ ...game, scores }), false);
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
  if (!session.rules.categories.includes(saved.id)) {
    session.rules = { ...session.rules, categories: [...session.rules.categories, saved.id] };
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
  const remaining = session.rules.categories.filter((c) => c !== id);
  session.rules = {
    ...session.rules,
    categories: remaining.length > 0 ? remaining : [...categories],
  };
  session.draft = null;
  save(session);
  render();
}

/**
 * Taps, while an online game is up.
 *
 * Returns true when it has dealt with the action, so the local handler below
 * never sees it: the two modes share a markup vocabulary (`deal`, `vote`,
 * `leave`) and must not both answer the same tap.
 */
function handleOnline(game: Play, action: string, arg: string | undefined): boolean {
  const seat = Number(arg);
  switch (action) {
    case 'host':
      void game.host();
      return true;
    case 'guest':
      game.join();
      return true;
    case 'offline':
      // Back to the passed device. The socket is dropped rather than left, so
      // a seat is not held open by somebody who has gone to play locally.
      game.leave();
      online = null;
      session.screen = 'menu';
      render();
      return true;
    case 'online':
      startOnline();
      return true;
    case 'ready':
      game.send({ t: 'ready', ready: !(game.state.room?.you.ready ?? false) });
      return true;
    case 'deal':
      game.send({ t: 'deal' });
      return true;
    case 'rules':
      game.openRules();
      return true;
    case 'lobby':
      game.toLobby();
      return true;
    case 'impostors':
      game.send({ t: 'rules', patch: { impostorCount: Number(arg) } });
      return true;
    case 'laps':
      game.send({ t: 'rules', patch: { clueLaps: Number(arg) } });
      return true;
    case 'lap-timer':
      game.send({ t: 'rules', patch: { lapTimerSeconds: Number(arg) } });
      return true;
    case 'hints':
      game.send({ t: 'rules', patch: { hintsForImpostors: arg === 'on' } });
      return true;
    case 'partners':
      game.send({ t: 'rules', patch: { impostorsKnowEachOther: arg === 'on' } });
      return true;
    case 'typed':
      game.send({ t: 'rules', patch: { typedClues: arg === 'on' } });
      return true;
    case 'hurry':
      game.send({ t: 'next' });
      return true;
    case 'pack': {
      const now = game.state.room?.rules.categories ?? [];
      const next = now.includes(arg ?? '')
        ? now.filter((c) => c !== arg)
        : [...now, arg ?? ''];
      // The room refuses an empty set with the engine's own words, so there is
      // nothing to check here: the last one off comes back as a problem.
      game.send({ t: 'rules', patch: { categories: next } });
      return true;
    }
    case 'copy-code':
      void navigator.clipboard?.writeText(game.state.room?.code ?? '');
      return true;
    case 'invite':
      void invite(game.state.room?.code ?? '');
      return true;
    case 'leave-ask':
      game.askToLeave();
      return true;
    case 'stay':
      game.stay();
      return true;
    case 'leave':
      game.leave();
      return true;
    case 'seen':
      game.confirmCard();
      return true;
    case 'pick':
      if (!Number.isNaN(seat)) game.pick(seat);
      return true;
    case 'ballot':
      game.castVote();
      return true;
    case 'guess': {
      const said = takeTyped('guess');
      if (said === '') return true;
      game.send({ t: 'guess', text: said });
      return true;
    }
    case 'clue': {
      const said = takeTyped('clue');
      if (said === '') return true;
      game.send({ t: 'clue', text: said });
      return true;
    }
    case 'say': {
      const said = takeTyped('say');
      if (said === '') return true;
      game.send({ t: 'say', text: said });
      return true;
    }
    // The table's own advance buttons, which an online round does not show.
    // Answered rather than ignored, so a stale tap from a cached page cannot
    // fall through to the local handler and touch a round that is not there.
    case 'end-lap':
    case 'open-vote':
    case 'tie-break':
    case 'resolve':
    case 'count':
      return true;
    // Two taps. `kick` arms the row by name, and only `kick-yes` sends — see
    // `Draft.kicking` for why a name and not the seat the button sits on.
    case 'kick':
      game.arm(arg ?? null);
      return true;
    case 'kick-no':
      game.arm(null);
      return true;
    case 'kick-yes':
      game.confirmKick();
      return true;
    default:
      // Anything else is a local-only action and has no business here.
      return false;
  }
}

function handle(action: string, arg: string | undefined): void {
  if (online !== null && handleOnline(online, action, arg)) return;
  if (action === 'online') return startOnline();
  const rules = session.rules;
  const set = settingsOf(session);
  const round = session.round;
  const index = Number(arg);

  switch (action) {
    // --- this game's own table ---------------------------------------
    case 'add':
      if (set.playerNames.length >= MAX_PLAYERS) return;
      return patchGame((game) => {
        const taken = new Set(game.playerNames);
        let n = game.playerNames.length + 1;
        while (taken.has(`Player ${n}`)) n += 1;
        return { ...game, playerNames: [...game.playerNames, `Player ${n}`] };
      });
    case 'remove':
      if (set.playerNames.length <= MIN_PLAYERS) return;
      return patchGame((game) => ({
        ...game,
        playerNames: game.playerNames.filter((_, i) => i !== index),
      }));
    case 'impostors-up':
    case 'impostors-down':
      return patchGame((game) => ({
        ...game,
        impostorCount: step(
          game.impostorCount,
          action.endsWith('up') ? 1 : -1,
          1,
          maxImpostorsFor(game.playerNames),
        ),
      }));

    // --- house rules --------------------------------------------------
    case 'laps-up':
    case 'laps-down':
      return patchRules({
        clueLaps: step(rules.clueLaps, action.endsWith('up') ? 1 : -1, MIN_LAPS, MAX_LAPS),
      });
    case 'hints':
      return patchRules({ hintsForImpostors: !rules.hintsForImpostors });
    case 'partners':
      return patchRules({ impostorsKnowEachOther: !rules.impostorsKnowEachOther });
    case 'talk-timer':
      return patchRules({ discussionTimerSeconds: rules.discussionTimerSeconds === null ? 90 : null });
    case 'lap-timer': {
      // Anything outside the three choices is refused rather than coerced: a
      // clamped value would be a lap length nobody picked.
      const picked = Number(arg);
      if (!(LAP_TIMER_CHOICES as readonly number[]).includes(picked)) return;
      return patchRules({ lapTimerSeconds: picked });
    }
    case 'talk-seconds-up':
    case 'talk-seconds-down':
      return patchRules({
        discussionTimerSeconds: step(
          rules.discussionTimerSeconds ?? 90,
          action.endsWith('up') ? 15 : -15,
          30,
          300,
        ),
      });
    case 'category': {
      if (arg === undefined) return;
      const chosen = new Set(rules.categories);
      if (!chosen.delete(arg)) chosen.add(arg);
      // Never let the table deselect everything: nothing could be dealt.
      if (chosen.size === 0) return;
      // Filtered through the full id list rather than the built-ins, so the
      // table's own categories survive a toggle.
      return patchRules({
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

    // --- the menu and the saved boards --------------------------------
    case 'menu':
      return toMenu();
    case 'new-game':
      return newGame();
    case 'continue':
      deletingGameId = null;
      session.screen = 'continue';
      return render();
    case 'settings':
      settingsCameFrom = session.screen;
      session.screen = 'settings';
      return render();
    case 'settings-back':
      session.screen = session.current === null ? 'menu' : settingsCameFrom;
      settingsCameFrom = 'menu';
      return render();
    case 'rules-default':
      session.rules = defaultRules();
      save(session);
      return render();
    case 'game-open': {
      const game = session.games.find((g) => g.id === arg);
      if (!game) return;
      session.current = game;
      session.round = null;
      session.openCardId = null;
      session.screen = 'setup';
      return render();
    }
    case 'game-ask-delete':
      deletingGameId = arg ?? null;
      return render();
    case 'game-keep':
      deletingGameId = null;
      return render();
    case 'game-delete':
      session.games = session.games.filter((g) => g.id !== arg);
      if (session.current?.id === arg) session.current = null;
      deletingGameId = null;
      save(session);
      return render();
    case 'leave-ask':
      if (session.round === null) return;
      session.leaving = true;
      return render();
    case 'leave-keep':
      session.leaving = false;
      return render();
    case 'leave-save':
      // The board is already saved; only the round is dropped, and the round
      // just dealt still counts as played.
      save(session);
      return toMenu();
    case 'leave-undo': {
      // Undoes the deal: the round count goes back and the word returns to the
      // pool. Points cannot be affected — nothing is banked until a round ends.
      const word = session.round?.secret.word.toLowerCase();
      patchGame(
        (game) => ({
          ...game,
          roundNumber: Math.max(0, game.roundNumber - 1),
          usedWords: game.usedWords.filter((w) => w !== word),
        }),
        false,
      );
      return toMenu();
    }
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
      // Every card starts face down and unread. Resetting on the way in covers
      // the way out too: a card is always opened before it can be shown.
      session.cardLooked = false;
      session.cardKept = false;
      return render();
    case 'seen': {
      const id = session.openCardId;
      // Not merely defensive: the button is disabled until the card has been
      // looked at, and a confirm that slipped through would mark a player seen
      // without their word.
      if (id === null || !session.cardLooked) return;
      session.openCardId = null;
      return advance(markSeen(round, id));
    }
    case 'end-lap':
      return advance(endLap(round));
    case 'open-vote':
      return advance(openVote(round));
    case 'pick':
      session.pickedSuspect = index;
      return render();
    case 'ballot': {
      const voter = currentVoter(round);
      const choice = session.pickedSuspect;
      // Not merely defensive: Next is disabled until a name is picked, and a
      // ballot that slipped through would be cast for nobody.
      if (!voter || choice === null) return;
      session.pickedSuspect = null;
      return advance(castBallot(round, voter.id, choice));
    }
    case 'count':
      if (!voteComplete(round)) return;
      return advance(closeVote(round));
    case 'tie-break':
      session.pickedSuspect = null;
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

/**
 * Holding the reveal card, without going through `render()`.
 *
 * The flip is done to the DOM in place for one reason: `render()` replaces
 * `innerHTML` wholesale, so re-rendering on `pointerdown` would destroy the very
 * element the finger is on. The browser then fires `pointerup` at a detached
 * node, nothing hears it, and the card stays face up with nobody holding it —
 * the exact failure the cover exists to prevent.
 *
 * `session.cardLooked` is still set, so the next render for any other reason
 * draws the confirm button enabled; the button itself is enabled here directly,
 * the same way the editor's save button is.
 */
/**
 * The card's own interaction state, wherever this mode keeps it.
 *
 * A passed device keeps it on the session and an online client on its draft,
 * and the gestures below should not each have to know which. Reads go through
 * here; writes go through the three below, because the two stores are not
 * written the same way — `Play` decides for itself when a redraw follows.
 */
const card = (): { readonly cardKept: boolean; readonly cardLooked: boolean } =>
  online !== null ? online.state.draft : session;

/** Notes the card has been read. No redraw: the turn is mid-animation. */
function markLooked(): void {
  if (online !== null) online.noteLooked();
  else session.cardLooked = true;
}

/** Latches the card up, or puts it back down. */
function toggleKept(): void {
  if (online !== null) return online.toggleKept();
  session.cardKept = !session.cardKept;
  if (session.cardKept) session.cardLooked = true;
  render();
}

/** Drops a latched card, for a lost window or a backgrounded tab. */
function dropKept(): void {
  if (online !== null) return online.dropKept();
  session.cardKept = false;
  render();
}

function faceCard(up: boolean): void {
  const panel = app!.querySelector<HTMLElement>('.flip');
  if (!panel) return;
  panel.dataset['face'] = up ? 'up' : 'down';

  // Both faces are in the tree for the turn to work, so the one facing away
  // has to be taken out of the accessibility tree by hand. Without this a
  // covered card is still read aloud, off a screen that looks blank.
  const back = panel.querySelector<HTMLElement>('.flip-back');
  const front = panel.querySelector<HTMLElement>('.flip-front');
  setAway(back, up);
  setAway(front, !up);

  if (!up) return;
  markLooked();
  const confirm = app!.querySelector<HTMLButtonElement>('button[data-act="seen"]');
  if (confirm) confirm.disabled = false;
}

/** Takes a face that is turned away out of the tree, or puts it back. */
function setAway(face: HTMLElement | null, away: boolean): void {
  if (!face) return;
  if (away) {
    face.setAttribute('inert', '');
    face.setAttribute('aria-hidden', 'true');
  } else {
    face.removeAttribute('inert');
    face.removeAttribute('aria-hidden');
  }
}

app.addEventListener('pointerdown', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  // The whole card is the handle, not the cover alone: once it has turned,
  // the face under the finger is the front, and a card that stopped listening
  // halfway through its own turn would drop back under a stationary thumb.
  if (!target.closest('.flip')) return;

  // Online the card latches, because nobody is about to be handed this phone.
  // Holding exists so that letting go covers the card before it reaches the
  // next player; with one phone each there is no next player and the gesture
  // is only something to get wrong while reading.
  //
  // The turn is still done to the DOM rather than through `render()`, for the
  // same reason as the held card: a redraw replaces the element mid-animation,
  // so the card would appear already turned instead of turning.
  if (online !== null) {
    const up = app!.querySelector<HTMLElement>('.flip')?.dataset['face'] !== 'up';
    faceCard(up);
    online.setCard(up);
    return;
  }
  faceCard(true);
});

/**
 * The way in that is not a gesture.
 *
 * A press-and-hold cannot be performed with a keyboard, a switch or a screen
 * reader, and the visible button that used to offer the alternative is gone —
 * it was one more line of text on a screen meant to be bare. The card itself
 * is the control instead: focusable, labelled, and turned with a key. It
 * latches rather than holds, because there is no "let go" on a key.
 */
/**
 * Enter sends, in the boxes whose only purpose is to be sent.
 *
 * A chat box you have to reach for a button to send is a chat box nobody
 * uses, and a thirty-second clue turn is not the moment to find that out.
 */
app.addEventListener('keydown', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || event.key !== 'Enter') return;
  const sends: Record<string, string> = { say: 'say', clue: 'clue', guess: 'guess' };
  const action = sends[target.id];
  if (action === undefined) return;
  event.preventDefault();
  handle(action, undefined);
});

app.addEventListener('keydown', (event) => {
  const target = event.target;
  if (!(target instanceof Element) || !target.closest('.flip')) return;
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  toggleKept();
});

/**
 * Every way a finger can stop being on the card.
 *
 * `pointerup` and `pointercancel` are on the window rather than the card: a
 * finger that slides off before lifting releases somewhere else entirely, and a
 * listener on the card would never hear it. `blur` and `visibilitychange` cover
 * the device being locked, the app being backgrounded and a call arriving — a
 * card left face up by any of those is worse than no cover at all.
 */
for (const name of ['pointerup', 'pointercancel'] as const) {
  // A card the table has asked to keep up is not a held card, so a stray tap
  // elsewhere must not drop it.
  window.addEventListener(name, () => {
    if (!card().cardKept) faceCard(false);
  });
}
window.addEventListener('blur', coverCard);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') coverCard();
});

/**
 * Covers the card whatever was holding it up, finger or not.
 *
 * A kept card needs the full render, because the pill above it still reads
 * "Cover it again" and only the markup says so. Nothing is being held at this
 * point — the window has lost focus — so there is no gesture left to tear.
 */
function coverCard(): void {
  if (card().cardKept) {
    dropKept();
  } else {
    faceCard(false);
  }
}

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

  if (online !== null && (action === 'who' || action === 'room-code')) {
    const which = action === 'who' ? 'name' : 'code';
    online.type(which, field.value);
    const { draft } = online.state;
    // The field is not rewritten unless the value was changed on the way in —
    // redrawing under a cursor sends it to the end mid-word — so the buttons it
    // governs are enabled in place instead of by a redraw.
    if (field.value !== draft[which]) field.value = draft[which];
    const named = draft.name.trim().length > 0;
    const enable = (name: string, on: boolean): void => {
      const button = app!.querySelector<HTMLButtonElement>(`button[data-act="${name}"]`);
      if (button !== null) button.disabled = !on;
    };
    enable('host', named);
    enable('guest', named && draft.code.length === CODE_LENGTH);
    return;
  }

  if (online !== null && (action === 'who' || action === 'room-code')) {
    online.type(action === 'who' ? 'name' : 'code', field.value);
    const { draft } = online.state;
    // The field is not rewritten — redrawing under a cursor sends it to the end
    // mid-word — so the buttons it governs are enabled in place instead.
    if (field.value !== draft[action === 'who' ? 'name' : 'code']) {
      field.value = draft[action === 'who' ? 'name' : 'code'];
    }
    const named = draft.name.trim().length > 0;
    const enable = (act: string, on: boolean): void => {
      const button = app!.querySelector<HTMLButtonElement>(`button[data-act="${act}"]`);
      if (button !== null) button.disabled = !on;
    };
    enable('host', named);
    enable('guest', named && draft.code.length === CODE_LENGTH);
    return;
  }

  if (action === 'name' || action === 'game-name') {
    if (action === 'game-name') {
      patchGame((game) => ({ ...game, name: field.value.slice(0, MAX_GAME_NAME) }), false);
    } else {
      const index = Number(arg);
      const names = [...(session.current?.playerNames ?? [])];
      if (index < 0 || index >= names.length) return;
      names[index] = field.value;
      patchGame((game) => ({ ...game, playerNames: names }), false);
    }
    const dealButton = app!.querySelector<HTMLButtonElement>('button[data-act="deal"]');
    if (dealButton) {
      dealButton.disabled =
        validate(settingsOf(session)).length > 0 || (session.current?.name.trim() ?? '') === '';
    }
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

/**
 * One ticker for both countdowns.
 *
 * The lap timer is what ends a clue lap, so running out has to actually end it
 * rather than merely show zero. The discussion timer is only ever advisory: the
 * table votes when it decides to.
 */
/**
 * Moves the clock on without redrawing the room.
 *
 * A tick used to call `render()`, which replaced the whole document twice a
 * second. On a typed clue lap that meant the field you were typing into was
 * destroyed and rebuilt under your thumb, so no keystroke ever landed: the
 * clock made the screen unusable at exactly the moment it was asking you to
 * type. `keepTyping` would paper over it, but re-focusing an input twice a
 * second on a phone fights autocomplete and swipe-typing, and the keyboard
 * flickers. The fix is not to redraw at all.
 *
 * The clock card carries `id="clock"`, so the fresh markup can be generated
 * from the same screen functions and only that one card swapped in. Nothing
 * else can have changed: online, the countdown is the only thing this device
 * derives for itself, and every other difference arrives as a frame and goes
 * through a full render.
 *
 * No clock on screen means nothing to update, so it does nothing. Most phases
 * have a deadline and only two draw it: reveal, the vote and the final guess
 * all used to be redrawn twice a second for a number none of them shows, which
 * is how the chat box and the guess box came to be unusable too. The cost of a
 * missing `id` is a clock that sits still, which `screens.test.ts` catches;
 * falling back to a full render would hide it and bring the bug back.
 */
function tickClock(game: Play): void {
  const live = document.getElementById('clock');
  if (live === null) return;
  const fresh = document.createElement('div');
  fresh.innerHTML = onlineHtml(game);
  const next = fresh.querySelector('#clock');
  if (next === null) return;
  if (live.className !== next.className) live.className = next.className;
  if (live.innerHTML !== next.innerHTML) live.innerHTML = next.innerHTML;
}

window.setInterval(() => {
  if (online !== null) {
    // Online, running out is the room's business — the alarm there ends the
    // phase. All this has to do is keep the number on screen honest.
    const kind = online.state.room?.round?.phase.kind;
    if (kind !== undefined && online.countdown() !== null) tickClock(online);
    return;
  }
  const round = session.round;
  const phase = round?.phase.kind;
  if (!round || session.leaving || (phase !== 'clue' && phase !== 'discussion')) return;
  const left = secondsLeft(round);
  if (left === null) return;
  if (left > 0) return render();
  if (phase === 'clue') return advance(endLap(round));
}, 500);

render();
// After the first paint, so a room that cannot be rejoined still leaves a page
// behind it rather than a blank one.
resumeRoom();
