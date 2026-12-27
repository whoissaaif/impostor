import {
  LAP_TIMER_CHOICES,
  MAX_LAPS,
  MAX_PLAYERS,
  MIN_LAPS,
  MIN_PLAYERS,
  validate,
} from './game/model';
import { eligibleSuspects } from './game/engine';
import {
  alive,
  aliveImpostors,
  aliveInnocents,
  allImpostorsCaught,
  impostorsAtParity,
  partnersFor,
  player,
  speakingOrder,
  wordFor,
  wrongVotesRemaining,
  type Phase,
  type RoundState,
} from './game/round';
import { categories } from './game/wordPacks';
import {
  HINTS_PER_WORD,
  MAX_WORDS,
  MIN_WORDS,
  validate as validatePack,
  type WordPack,
} from './game/customPacks';
import {
  defaultRules,
  hasBeenPlayed,
  leaderOf,
  maxImpostorsFor,
  roundNumberOf,
  scoresOf,
  settingsOf,
  type SavedGame,
  type Session,
} from './session';

/** Player names are typed by people and then put into HTML. Always escape. */
export function esc(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}

export const formatClock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

const chip = (text: string, cls = ''): string =>
  `<span class="chip ${cls}">${esc(text)}</span>`;

const act = (action: string, arg?: string | number): string =>
  `data-act="${action}"${arg === undefined ? '' : ` data-arg="${esc(String(arg))}"`}`;

/**
 * A way out of a round, on every screen of one.
 *
 * Drawn by a helper rather than written into each screen, which is what makes
 * it appear in the same place on all nine of them instead of wherever the
 * header happened to end.
 */
const homeButton = (label = 'Leave this round', action = 'leave-ask'): string =>
  `<div class="row"><button class="square" ${act(action)} aria-label="${esc(label)}">${LEAVE_MARK}</button></div>`;

/**
 * The way out of a round, drawn rather than typed.
 *
 * It replaced U+2302 HOUSE, which rendered differently on every device and read
 * as a small shed at 40px. A cross because it is honest about what the button
 * does: it ends the round rather than going to a home screen.
 *
 * Stroke 3 in a 24 viewBox placed at 20px is exactly the 2.5px keyline every
 * border uses. The two scale together or the glyph reads as a different
 * language from the square it sits in. Marked decorative: the button carries
 * the spoken label, as every other icon here does.
 */
const LEAVE_MARK =
  '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
  '<g stroke="currentColor" stroke-width="3" stroke-linecap="square">' +
  '<path d="M5 5 L19 19"/><path d="M19 5 L5 19"/></g></svg>';

/**
 * A link to the repository, drawn rather than imported.
 *
 * The official Octocat is a piece of someone else's brand art: soft curves, no
 * keyline, a logotype's proportions. So this is a cat of our own in the Arcade
 * language, to the same geometry as the Android build's — flat ink on paper,
 * one keyline, one hard offset shadow, eyes punched out of the silhouette
 * rather than drawn on top of it.
 */
export const REPOSITORY = 'https://github.com/whoissaaif/impostor';

function gitHubMark(label = 'Impostor on GitHub'): string {
  return `<a class="mark" href="${REPOSITORY}" target="_blank" rel="noopener noreferrer"
    aria-label="${esc(label)}">
    <svg viewBox="0 0 16 16" width="22" height="22" aria-hidden="true" focusable="false">
      <path fill="var(--ink)" fill-rule="evenodd" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.012 8.012 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  </a>`;
}

/** The parity meter: one pip per living player, impostors in danger colour. */
function pips(good: number, bad: number): string {
  const green = '<span class="pip"></span>'.repeat(good);
  const red = '<span class="pip bad"></span>'.repeat(bad);
  return `<span class="pips" role="img" aria-label="${good} innocents against ${bad} impostors">${green}${
    bad > 0 ? `<span class="vs">vs</span>${red}` : ''
  }</span>`;
}

function stepper(label: string, caption: string, value: number, action: string, lo: number, hi: number): string {
  return `<div class="setting">
    <div class="grow"><div class="card-title">${esc(label)}</div>
      <p class="lede" style="font-size:.85rem">${esc(caption)}</p></div>
    <button class="square" ${act(action + '-down')} ${value <= lo ? 'disabled' : ''}
      aria-label="Fewer ${esc(label)}">&minus;</button>
    <strong style="min-width:2ch;text-align:center;font-family:var(--display);font-size:1.3rem">${value}</strong>
    <button class="square" ${act(action + '-up')} ${value >= hi ? 'disabled' : ''}
      aria-label="More ${esc(label)}">+</button>
  </div>`;
}

function toggle(label: string, caption: string, on: boolean, action: string): string {
  return `<div class="setting">
    <div class="grow"><div class="card-title">${esc(label)}</div>
      <p class="lede" style="font-size:.85rem">${esc(caption)}</p></div>
    <span class="switch" role="switch" tabindex="0" aria-checked="${on}"
      aria-label="${esc(label)}" ${act(action)}></span>
  </div>`;
}

/** A selection pill. Selected keeps its shadow, exactly as on Android. */
function categoryChip(id: string, text: string, selected: boolean, extra = ''): string {
  return `<button class="chip ${selected ? 'accent' : ''} ${extra}"
    style="box-shadow:${selected ? '3px 3px 0 var(--ink)' : 'none'};cursor:pointer;text-align:left"
    role="checkbox" aria-checked="${selected}" ${act('category', id)}>${esc(text)}</button>`;
}

function scoreboard(s: Session, cls = 'success'): string {
  const ranked = Object.entries(scoresOf(s)).sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0) return '';
  const rows = ranked
    .map(
      ([name, points], i) =>
        `<div><span class="place">${i + 1}.</span><span class="grow">${esc(name)}</span><span class="pts">${points}</span></div>`,
    )
    .join('');
  return `<p class="label">Scoreboard</p>
    <div class="card ${cls}"><div class="scores">${rows}</div></div>`;
}

// -------------------------------------------------------------------- menu

/**
 * The front door.
 *
 * The setup screen used to be the first thing a table saw, which is why there
 * was no way back to zero: once a board existed every route led through "Deal
 * round N". Starting again now lives here.
 *
 * There is no "Exit": a tab cannot close itself, and a button that silently
 * does nothing is worse than no button. The Android build has one.
 */
export function menuScreen(_s: Session): string {
  // Continue is always live, even with nothing saved. A disabled button with a
  // caption under it spends two rows of the front door explaining an absence;
  // the list itself says "no saved games" in the one place somebody looking
  // for a saved game will actually go.
  //
  // What was wrong with this screen was never the layout: there was nothing to
  // look at. The hand of cards is the fix. Sized from the width rather than in
  // fixed pixels, so it holds together from a narrow phone to the 460px cap.
  //
  // No Exit here, and that is not an oversight: a tab closes itself.
  return `
    <p class="label">A party game for 3&ndash;20</p>
    <h1>Impostor</h1>
    <p class="lede">One device. One secret word. Someone here does not have it.</p>
    <div class="hand" aria-hidden="true">
      <div><span class="bars"></span></div>
      <div><span class="bars"></span></div>
      <div><span class="dot"></span></div>
    </div>
    <button class="wide" ${act('new-game')}>New game</button>
    <button class="info wide" ${act('continue')}>Continue game</button>
    <button class="paper wide" ${act('settings')}>Settings</button>
    <div class="row between footer">
      <span class="lede" style="font-size:.85rem">Plays in the browser. Nothing leaves this device.</span>
      ${gitHubMark()}
    </div>`;
}

// ------------------------------------------------------------ saved games

/**
 * How long ago a board was last touched, in words.
 *
 * Deliberately vague past a week: the point is "is this the game we were
 * playing", not an audit trail.
 */
export function ago(millis: number, now: number = Date.now()): string {
  const elapsed = now - millis;
  if (elapsed < 0) return 'just now';
  const minutes = Math.floor(elapsed / 60000);
  const hours = Math.floor(elapsed / 3600000);
  const days = Math.floor(elapsed / 86400000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (hours < 24) return hours === 1 ? 'an hour ago' : `${hours} hours ago`;
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 30) return `${Math.floor(days / 7)} week${days < 14 ? '' : 's'} ago`;
  return 'a while ago';
}

function savedRow(game: SavedGame, deleting: boolean): string {
  if (deleting) {
    return `<div class="card danger">
      <div class="card-title">Forget ${esc(game.name)}?</div>
      <p>Its scoreboard goes with it.</p>
      <button class="paper wide" ${act('game-delete', game.id)}>Forget it</button>
      <button class="paper wide" ${act('game-keep')}>Keep it</button>
    </div>`;
  }
  const rounds =
    game.roundNumber === 0
      ? 'Not dealt yet'
      : game.roundNumber === 1
        ? '1 round'
        : `${game.roundNumber} rounds`;
  const leader = leaderOf(game);
  return `<div class="row">
    <button class="pick grow" ${act('game-open', game.id)}>
      <div class="row between">
        <span class="card-title">${esc(game.name)}</span>
        ${chip(`${game.playerNames.length} players`)}
      </div>
      <p class="lede" style="font-size:.85rem">${esc(rounds)} &middot; ${esc(ago(game.updatedAt))}</p>
      ${leader ? chip(`${leader[0]} \u00b7 ${leader[1]}`, 'accent') : ''}
    </button>
    <button class="square" ${act('game-ask-delete', game.id)}
      aria-label="Forget ${esc(game.name)}">&times;</button>
  </div>`;
}

/** Every board the table has kept, newest first. */
export function savedGamesScreen(s: Session, deleting: string | null): string {
  const rows = s.games.map((g) => savedRow(g, g.id === deleting)).join('');
  return `
    <div class="row">
      <button class="square" ${act('menu')} aria-label="Back to the menu">&lsaquo;</button>
      <h2 class="grow">Saved games</h2>
    </div>
    ${
      s.games.length === 0
        ? `<div class="card spent"><div class="card-title">No saved games</div>
            <p>A game is saved once its first round is dealt.</p></div>`
        : rows
    }
    <button class="wide" ${act('new-game')}>New game</button>`;
}

// ------------------------------------------------------------------- setup

export function setupScreen(s: Session, game: SavedGame): string {
  const set = settingsOf(s);
  const problems = [...(game.name.trim() === '' ? ['Name the game'] : []), ...validate(set)];
  const cap = maxImpostorsFor(set.playerNames);

  const names = set.playerNames
    .map(
      (name, i) => `<div class="row">
        <input type="text" class="grow" value="${esc(name)}" ${act('name', i)}
          aria-label="Player ${i + 1} name" placeholder="Player ${i + 1}" />
        <button class="square" ${act('remove', i)}
          ${set.playerNames.length <= MIN_PLAYERS ? 'disabled' : ''}
          aria-label="Remove ${esc(name)}">&times;</button>
      </div>`,
    )
    .join('');

  return `
    <div class="row">
      <button class="square" ${act('menu')} aria-label="Back to the menu">&lsaquo;</button>
      <h2 class="grow">${hasBeenPlayed(game) ? esc(game.name) : 'New game'}</h2>
    </div>

    <p class="label">Name</p>
    <div class="card">
      <input type="text" value="${esc(game.name)}" ${act('game-name')}
        placeholder="Game night" aria-label="Name of this game" maxlength="24" />
    </div>
    ${scoreboard(s)}

    <p class="label">Players &middot; ${set.playerNames.length}</p>
    <div class="card">
      ${names}
      ${
        set.playerNames.length < MAX_PLAYERS
          ? `<button class="info wide" ${act('add')}>Add player</button>`
          : ''
      }
    </div>

    <p class="label">The round</p>
    <div class="card">
      ${stepper('Impostors', `Up to ${cap} with ${set.playerNames.length} players`, set.impostorCount, 'impostors', 1, cap)}
    </div>

    <p class="label">Rules</p>
    ${houseRulesCard(s)}

    ${
      problems.length > 0
        ? `<div class="card danger"><div class="card-title">Not ready yet</div>
            ${problems.map((p) => `<p>&bull; ${esc(p)}</p>`).join('')}</div>`
        : ''
    }
    <button class="wide" ${act('deal')} ${problems.length > 0 ? 'disabled' : ''}>
      ${game.roundNumber === 0 ? 'Deal the cards' : `Deal round ${game.roundNumber + 1}`}
    </button>`;
}

// ---------------------------------------------------------------- settings

/** A read-only look at the rules a deal will use, with a way in to change them. */
function houseRulesCard(s: Session): string {
  const r = s.rules;
  const parts = [
    r.clueLaps === 1 ? '1 lap' : `${r.clueLaps} laps`,
    r.hintsForImpostors ? 'hints on' : 'no hints',
    r.categories.length === 1 ? '1 category' : `${r.categories.length} categories`,
  ];
  parts.push(`${r.lapTimerSeconds / 60} min a lap`);
  if (r.discussionTimerSeconds !== null) parts.push(`${formatClock(r.discussionTimerSeconds)} to argue`);
  return `<button class="pick grow" ${act('settings')}>
    <div class="row between">
      <span class="card-title">House rules</span>
      ${chip('Change')}
    </div>
    <p class="lede" style="font-size:.85rem">${esc(parts.join(' \u00b7 '))}</p>
  </button>`;
}

/**
 * The table's house rules.
 *
 * These used to sit on the setup screen, which meant scrolling past nine
 * settings to reach the deal button every single game. They are set once to
 * taste and shared by every board, so they belong here; what stayed behind is
 * the one thing that really does change each game, which is who turned up.
 */
export function settingsScreen(s: Session): string {
  const r = s.rules;
  const chips = categories.map((c) => categoryChip(c, c, r.categories.includes(c))).join('');
  // The table's own categories get a row each rather than a chip in the flow:
  // they carry a word count and a way into the editor, which a chip cannot.
  const mine = s.customPacks
    .map(
      (p) => `<div class="row">
        ${categoryChip(p.id, p.name, r.categories.includes(p.id), 'grow')}
        <span class="chip">${p.words.length}</span>
        <button class="square" ${act('pack-edit', p.id)}
          aria-label="Edit ${esc(p.name)}">&#9998;</button>
      </div>`,
    )
    .join('');
  // Compared against defaultRules() rather than against a second copy of the
  // defaults written out here, which would drift the moment one of them changed.
  const base = defaultRules();
  const isDefault =
    r.clueLaps === base.clueLaps &&
    r.hintsForImpostors === base.hintsForImpostors &&
    r.impostorsKnowEachOther === base.impostorsKnowEachOther &&
    r.lapTimerSeconds === base.lapTimerSeconds &&
    r.discussionTimerSeconds === base.discussionTimerSeconds &&
    r.categories.length === base.categories.length &&
    base.categories.every((c) => r.categories.includes(c));

  return `
    <div class="row">
      <button class="square" ${act('settings-back')} aria-label="Back">&lsaquo;</button>
      <h2 class="grow">Settings</h2>
    </div>
    <p class="lede">House rules. They apply to every game in this browser.</p>

    <p class="label">The round</p>
    <div class="card">
      ${stepper('Clue laps', 'One spoken word each, per lap', r.clueLaps, 'laps', MIN_LAPS, MAX_LAPS)}
    </div>

    <p class="label">Timers</p>
    <div class="card">
      <div class="card-title">Lap length</div>
      <p class="lede" style="font-size:.85rem">A whole lap is timed, not each speaker.
        The lap ends when it runs out.</p>
      <div class="wrap">${LAP_TIMER_CHOICES.map(
        (choice) =>
          `<button class="chip ${r.lapTimerSeconds === choice ? 'accent' : ''}"
            style="box-shadow:${r.lapTimerSeconds === choice ? '3px 3px 0 var(--ink)' : 'none'};cursor:pointer"
            role="radio" aria-checked="${r.lapTimerSeconds === choice}"
            ${act('lap-timer', choice)}>${choice / 60} min</button>`,
      ).join('')}</div>
      ${toggle(
        'Discussion timer',
        r.discussionTimerSeconds === null
          ? 'Argue as long as you like'
          : `${formatClock(r.discussionTimerSeconds)} to argue`,
        r.discussionTimerSeconds !== null,
        'talk-timer',
      )}
      ${
        r.discussionTimerSeconds === null
          ? ''
          : stepper('Seconds', 'Per discussion', r.discussionTimerSeconds, 'talk-seconds', 30, 300)
      }
    </div>

    <p class="label">Difficulty</p>
    <div class="card">
      ${toggle('Give impostors a hint', 'One associated word. Off is brutal.', r.hintsForImpostors, 'hints')}
      ${toggle(
        'Impostors know each other',
        "They see their partners' names, when there is more than one",
        r.impostorsKnowEachOther,
        'partners',
      )}
    </div>

    <p class="label">Categories</p>
    <div class="wrap">${chips}</div>
    ${s.customPacks.length > 0 ? `<p class="label">Yours</p>${mine}` : ''}
    <button class="info wide" ${act('pack-new')}>New category</button>

    <button class="paper wide" ${act('rules-default')} ${isDefault ? 'disabled' : ''}>
      Back to the defaults
    </button>
    <p class="lede" style="font-size:.85rem">Two laps, five minutes each, no discussion
      timer, hints on, every shipped category. Your own categories are kept either way.</p>`;
}

/**
 * What the home button asks before it drops a round.
 *
 * The round in progress is never saved, on either answer: the secret word is
 * deliberately not written to storage. So what is really being asked is what
 * happens to the round that was dealt — does it count, or is the deal undone —
 * and the two answers are named for what they do rather than for "save" and
 * "discard", which would both be half true.
 *
 * The secret word is deliberately not shown here. The device is being passed
 * around; printing it to settle a prompt would hand it to the impostor.
 */
export function leaveScreen(s: Session): string {
  const name = s.current?.name ?? '';
  const round = roundNumberOf(s);
  return `
    <h2>Leave the round?</h2>
    <p class="lede">The round in progress is never saved — the secret word is
      deliberately not written to this browser. The board is.</p>

    <div class="card accent">
      <div class="card-title">Save and leave</div>
      <p>Keeps ${esc(name || 'this game')}: its players and its scoreboard.
        Round ${round} counts as played, and nobody scores for it.</p>
      <button class="paper wide" ${act('leave-save')}>Save and leave</button>
    </div>

    <div class="card info">
      <div class="card-title">Undo the deal</div>
      <p>Puts the round count back to ${round - 1} and returns the word to the
        pool, as though it was never dealt. The scoreboard is untouched either way.</p>
      <button class="paper wide" ${act('leave-undo')}>Undo the deal</button>
    </div>

    <button class="wide" ${act('leave-keep')}>Keep playing</button>`;
}

// --------------------------------------------------------- category editor

/**
 * Where a table writes its own category: a name, and a word with three hints
 * per row.
 *
 * The one screen in the app that is not a phase, because it is not part of a
 * round. The rules it enforces are the ones the shipped packs are tested
 * against, and they are shown rather than merely applied: a hint that gives the
 * word away is the easiest way to spoil a round, and the table writing it has no
 * reason to know that unless told.
 */
export function categoryEditorScreen(s: Session, draft: WordPack): string {
  const problems = validatePack(draft, s.customPacks);
  const existing = s.customPacks.some((p) => p.id === draft.id);
  const filled = draft.words.filter((e) => e.word.trim() !== '').length;

  const rows = draft.words
    .map((entry, i) => {
      const hints = Array.from({ length: HINTS_PER_WORD }, (_, h) => {
        const value = entry.hints[h] ?? '';
        return `<input type="text" class="grow" value="${esc(value)}" ${act('pack-hint', `${i}:${h}`)}
          placeholder="Hint ${h + 1}" aria-label="Hint ${h + 1} for word ${i + 1}" />`;
      }).join('');
      return `<div class="card">
        <div class="row between">
          <span class="label">${i + 1}</span>
          <button class="square" ${act('pack-remove-word', i)}
            ${draft.words.length <= 1 ? 'disabled' : ''}
            aria-label="Remove word ${i + 1}">&times;</button>
        </div>
        <input type="text" value="${esc(entry.word)}" ${act('pack-word', i)}
          placeholder="The word" aria-label="Word ${i + 1}" />
        <div class="row hints">${hints}</div>
      </div>`;
    })
    .join('');

  return `
    <div class="row between">
      <h2>${existing ? 'Edit category' : 'New category'}</h2>
      ${chip(`${filled} words`, filled >= MIN_WORDS ? 'success' : 'danger')}
    </div>
    <p class="lede">Your own words and hints, kept in this browser. Three hints
      each, one word apiece, and none of them may contain the answer.</p>

    <p class="label">Name</p>
    <div class="card">
      <input type="text" value="${esc(draft.name)}" ${act('pack-name')}
        placeholder="Inside jokes" aria-label="Category name" />
    </div>

    <p class="label">Words &middot; ${filled}</p>
    ${rows}
    ${
      draft.words.length < MAX_WORDS
        ? `<button class="info wide" ${act('pack-add-word')}>Add word</button>`
        : ''
    }

    ${
      problems.length > 0
        ? `<div class="card danger" id="pack-problems"><div class="card-title">Not ready yet</div>
            ${problems.map((p) => `<p>&bull; ${esc(p)}</p>`).join('')}</div>`
        : ''
    }
    <button class="wide" ${act('pack-save')} ${problems.length > 0 ? 'disabled' : ''}>
      Save category
    </button>
    <div class="${existing ? 'grid' : ''}">
      <button class="info wide" ${act('pack-cancel')}>Cancel</button>
      ${existing ? `<button class="danger wide" ${act('pack-delete')}>Delete</button>` : ''}
    </div>`;
}

// ------------------------------------------------------------------ reveal

export function cardGridScreen(s: Session, r: RoundState, phase: Extract<Phase, { kind: 'reveal' }>): string {
  const left = r.players.length - phase.seenPlayerIds.size;
  const cards = r.players
    .map((p) => {
      const seen = phase.seenPlayerIds.has(p.id);
      return `<button class="card pick ${seen ? 'spent' : ''}" ${act('open', p.id)} ${seen ? 'disabled' : ''}>
        <span class="card-title">${esc(p.name)}</span>
        <span class="label">${seen ? 'Seen' : 'Tap to see'}</span>
      </button>`;
    })
    .join('');
  return `
    ${homeButton('Leave this round', 'leave-ask')}
    <div class="row between"><h2>Pick a card</h2>${chip(`Round ${roundNumberOf(s)}`, 'accent')}</div>
    <p class="lede">${
      left === r.players.length
        ? 'Tap your own name, read it, then pass the device on.'
        : `${left} still to look.`
    }</p>
    <div class="grid">${cards}</div>`;
}

/**
 * One player's card, handed over face down.
 *
 * The secret is in the DOM the whole time and hidden with `display: none`,
 * which keeps it out of the accessibility tree as well as off the screen. It
 * has to be present: flipping the card must not go through `render()`, because
 * that replaces `innerHTML` wholesale and would tear the element out from under
 * the finger holding it, cancelling the pointer mid-gesture.
 *
 * The whole body goes under the one cover rather than the word alone. The card
 * is coloured by role and the partner list only exists for impostors, so
 * showing any part of it early names the impostor without printing the word.
 */
export function revealCardScreen(s: Session, r: RoundState, playerId: number): string {
  const who = player(r, playerId);
  const word = wordFor(r, playerId);
  const hint = r.impostorHints.get(playerId);
  const partners = partnersFor(r, playerId);

  // One card with two faces, turned over rather than swapped out: the inner
  // element rotates and each face hides its own back, which is the mechanic a
  // physical card has.
  //
  // The cost, against the display:none this replaced, is that the word is in
  // the DOM while the card is face down. That is not the exposure it looks
  // like — on the web build the word is already in memory and in localStorage,
  // so the DOM adds nothing a devtools window did not already have. What did
  // have to be kept is the accessibility tree: `inert` takes the face that is
  // turned away out of it, and out of the tab order, so a covered card is not
  // read aloud to the room off a screen that looks blank.
  const face =
    word !== null
      ? `<div class="flip-face flip-front success">
          <span class="label">Your word</span>
          <div class="flip-middle"><div class="big">${esc(word)}</div>
            <p>Everyone has this except the impostor${
              r.settings.impostorCount > 1 ? 's' : ''
            }.</p></div>
          <div class="flip-foot"></div>
        </div>`
      : `<div class="flip-face flip-front danger">
          <span class="label">You are the</span>
          <div class="flip-middle"><div class="big">IMPOSTOR</div>
            <p>Everyone else shares a word. Work out what it is without giving
              yourself away.</p></div>
          <div class="flip-foot">
            ${
              hint
                ? `<div class="note"><span class="label">Your only hint</span>
                    <div class="note-value">${esc(hint)}</div></div>`
                : `<div class="note spent"><span class="label">Your only hint</span>
                    <div class="note-value">None &mdash; the table turned hints off</div></div>`
            }
            ${
              partners.length > 0
                ? `<div class="note"><span class="label">With you</span>
                    <div class="note-value">${esc(partners.join(' \u00b7 '))}</div></div>`
                : ''
            }
          </div>
        </div>`;

  const up = s.cardKept;

  return `
    ${homeButton('Leave this round', 'leave-ask')}
    <p class="label">Keep this to yourself</p>
    <h2>${esc(who.name)}</h2>
    <div class="flip" data-face="${up ? 'up' : 'down'}">
      <div class="flip-inner">
        <div class="flip-face flip-back"${up ? ' inert aria-hidden="true"' : ''}>
          <span class="label">Face down</span>
          <div class="flip-middle">
            <div class="card-title">Yours alone</div>
            <p>Hold a finger on the card to read it. Let go and it turns back
              over, so it cannot be left face up when the device moves on.</p>
          </div>
          <div class="flip-foot"><div class="hold-strip">HOLD HERE</div></div>
        </div>
        ${up ? face : face.replace('class="flip-face', 'inert aria-hidden="true" class="flip-face')}
      </div>
    </div>
    <button class="paper" ${act('hold-keep')}>
      ${s.cardKept ? 'Cover it again' : 'Show it without holding'}
    </button>
    <button class="wide" ${act('seen')} ${s.cardLooked ? '' : 'disabled'}>
      Got it &mdash; pass it on
    </button>
    <p class="lede" style="font-size:.85rem">${
      s.cardLooked
        ? 'Check nobody is reading over your shoulder first.'
        : 'Read the card before you pass it on.'
    }</p>`;
}

// --------------------------------------------------------------- clue laps

/**
 * The clue lap. One word each, spoken aloud, for as long as the timer runs.
 *
 * The app conducts nothing. It cannot show what anybody said, because nothing
 * is typed, and it no longer tracks whose turn it is either: the lap is timed
 * as a whole and the device goes round the table on its own. So the roster
 * below carries no per-player state — it is the order to go in, not a checklist.
 */
export function clueScreen(
  r: RoundState,
  phase: Extract<Phase, { kind: 'clue' }>,
  seconds: number,
): string {
  const rows = speakingOrder(r)
    .map(
      (p, i) =>
        `<div><span class="place">${i + 1}.</span><span class="grow">${esc(p.name)}</span></div>`,
    )
    .join('');

  return `
    ${homeButton('Leave this round', 'leave-ask')}
    <span class="label">${phase.tieBreak ? 'Tie-break lap' : `Lap ${phase.lap} of ${r.settings.clueLaps}`}</span>
    ${pips(aliveInnocents(r), aliveImpostors(r))}
    ${
      phase.tieBreak
        ? `<div class="card danger"><div class="card-title">The vote deadlocked</div>
            <p>One more word each. Deadlock again and the impostors take the round.</p></div>`
        : ''
    }
    <h2>Say one word each</h2>
    <div class="card ${seconds === 0 ? 'danger' : 'info'}" style="padding:22px">
      <span class="label">${seconds === 0 ? 'Time' : 'This lap ends in'}</span>
      <div class="big">${formatClock(seconds)}</div>
    </div>
    <div class="card accent">
      <span class="label">Start with</span>
      <div class="card-title" style="font-size:1.6rem">${esc(player(r, phase.starterId).name)}</div>
      <p>One word that fits the secret, out loud. Not the word itself. Pass the
        device round and keep going until the time is up.</p>
    </div>
    <button class="wide" ${act('end-lap')}>Everyone has spoken</button>
    <p class="lede" style="font-size:.85rem">Ends the lap early. It ends on its own
      when the clock runs out.</p>
    <p class="label">Go in this order</p>
    <div class="card list">${rows}</div>`;
}

/** Free argument, with the optional countdown. */
export function discussionScreen(r: RoundState, seconds: number | null): string {
  return `
    ${homeButton('Leave this round', 'leave-ask')}
    <p class="label">All words are in</p>
    <h2>Talk it out</h2>
    <p class="lede">Who sounded like they were guessing? Accuse, defend, change your mind.</p>
    ${
      seconds === null
        ? ''
        : `<div class="card ${seconds === 0 ? 'danger' : 'accent'}" style="padding:22px">
            <span class="label">${seconds === 0 ? 'Time is up' : 'Time left'}</span>
            <div class="big">${formatClock(seconds)}</div></div>`
    }
    <div class="card">
      <div class="card-title">Still in</div>
      ${pips(aliveInnocents(r), aliveImpostors(r))}
      <p>${esc(alive(r).map((p) => p.name).join(' \u00b7 '))}</p>
    </div>
    <button class="wide" ${act('open-vote')}>Vote now</button>`;
}

// ------------------------------------------------------------------ voting

export function voteScreen(
  s: Session,
  r: RoundState,
  phase: Extract<Phase, { kind: 'vote' }>,
  voter: ReturnType<typeof alive>[number] | null,
): string {
  // The home row is part of the head rather than each branch's own template:
  // this screen returns from three places and all three need it.
  const head = `${homeButton()}
    <div class="row between"><span class="label">Private vote</span>
    ${chip(`${phase.ballots.size} of ${alive(r).length} in`)}</div>`;

  if (voter === null) {
    return `${head}
      <h2>All in</h2>
      <div class="card accent" style="padding:22px">
        <p>Every ballot is cast. Put the device where everyone can see it.</p></div>
      <button class="wide" ${act('count')}>Count the votes</button>`;
  }
  if (!s.handedOver) {
    return `${head}
      <h2>Pass the device</h2>
      <div class="card accent" style="padding:22px">
        <span class="label">Hand it to</span><div class="big">${esc(voter.name)}</div></div>
      <button class="wide" ${act('handover')}>I am ${esc(voter.name)}</button>
      <p class="lede" style="font-size:.85rem">Nobody can see who voted for whom until the count.</p>`;
  }
  const options = eligibleSuspects(r, voter.id)
    .map(
      (p) =>
        `<button class="card pick wide" ${act('ballot', p.id)}><span class="card-title">${esc(p.name)}</span></button>`,
    )
    .join('');
  return `
    ${head}
    <h2>Who is it?</h2>
    <p class="lede">${esc(voter.name)}, pick one. You cannot vote for yourself.</p>
    ${options}`;
}

export function tieScreen(r: RoundState, phase: Extract<Phase, { kind: 'tieVoided' }>): string {
  const names = phase.tiedPlayerIds.map((id) => player(r, id).name).join(' \u00b7 ');
  return `
    ${homeButton('Leave this round', 'leave-ask')}
    <p class="label">Vote ${r.votesHeld}</p>
    <h1>Deadlock</h1>
    <div class="card danger" style="padding:22px">
      <span class="label">Level on</span>
      <div class="card-title" style="font-size:1.5rem">${esc(names)}</div>
      <p>Nobody goes out. This one is forgiven &mdash; the next deadlock in this round
      gives it to the impostors.</p>
    </div>
    <div class="card"><div class="card-title">One more word each</div>
      <p>A tie-break lap, then straight back to the vote. The app will name who starts, at random.</p></div>
    <button class="wide" ${act('tie-break')}>Start the tie-break lap</button>`;
}

export function eliminationScreen(r: RoundState, phase: Extract<Phase, { kind: 'elimination' }>): string {
  const out = player(r, phase.playerId);
  const slack = wrongVotesRemaining(r);
  const note = allImpostorsCaught(r)
    ? r.settings.impostorCount === 1
      ? 'That was the impostor. They get one guess at the word.'
      : 'Every impostor is out. Together they get one guess at the word.'
    : impostorsAtParity(r)
      ? 'The counts are level. The impostors can no longer be outvoted.'
      : `${slack === 1 ? 'One' : slack} more wrong vote${slack === 1 ? '' : 's'} and the counts go level \u2014 the impostors take it.`;

  return `
    ${homeButton('Leave this round', 'leave-ask')}
    <p class="label">Vote ${r.votesHeld} &middot; ${phase.tally.get(phase.playerId) ?? 0} votes</p>
    <h1>Out</h1>
    <div class="card ${phase.wasImpostor ? 'success' : 'danger'}" style="padding:22px">
      <h2>${esc(out.name)}</h2>
      <div class="card-title" style="font-size:1.4rem">
        ${phase.wasImpostor ? 'was an IMPOSTOR' : 'was INNOCENT'}</div>
    </div>
    <div class="card">
      <div class="card-title">Still in</div>
      ${pips(aliveInnocents(r), aliveImpostors(r))}
      <p class="lede">${esc(note)}</p>
    </div>
    <button class="wide ${impostorsAtParity(r) ? 'danger' : ''}" ${act('resolve')}>
      ${allImpostorsCaught(r) ? 'Hear their guess' : impostorsAtParity(r) ? 'See the result' : 'Next clue lap'}
    </button>`;
}

// -------------------------------------------------------------------- end

export function finalGuessScreen(r: RoundState): string {
  const caught = r.players.filter((p) => p.role === 'IMPOSTOR').map((p) => p.name);
  return `
    ${homeButton('Leave this round', 'leave-ask')}
    <p class="label">Caught</p>
    <h2>${caught.length === 1 ? 'One guess' : 'One guess between you'}</h2>
    <div class="card danger">
      <div class="card-title" style="font-size:1.4rem">${esc(caught.join(' \u00b7 '))}</div>
      <p>${
        caught.length === 1
          ? 'You are out &mdash; but name the secret word and you still take the round.'
          : 'You are both out &mdash; agree on one word between you and you still take the round.'
      }</p>
    </div>
    <div class="card">
      <span class="label">The secret word was&hellip;</span>
      <input type="text" id="guess" placeholder="Type your guess" aria-label="Your guess at the secret word" />
    </div>
    <button class="wide" ${act('guess')}>Lock it in</button>`;
}

export function resultScreen(s: Session, r: RoundState, phase: Extract<Phase, { kind: 'over' }>): string {
  const innocentsWon = phase.winner === 'INNOCENTS';
  const many = r.settings.impostorCount > 1;
  const reason = {
    ALL_IMPOSTORS_CAUGHT: many ? 'Caught, and their guess missed.' : 'Caught, and the guess missed.',
    IMPOSTORS_GUESSED_WORD: 'Caught \u2014 then named the word.',
    IMPOSTORS_REACHED_PARITY: 'Too many innocents voted out. The counts went level.',
    SECOND_TIE: 'The table deadlocked twice and ran out of rope.',
  }[phase.reason];

  const who = r.players
    .map((p) => {
      const gained = s.lastAward[p.id] ?? 0;
      return `<div><span class="grow">${esc(p.name)}</span>
        ${p.role === 'IMPOSTOR' ? chip('Impostor', 'danger') : ''}
        ${chip(gained > 0 ? `+${gained}` : '0', gained > 0 ? 'accent' : 'spent')}</div>`;
    })
    .join('');

  return `
    ${homeButton('Back to the menu', 'menu')}
    <p class="label">Round ${roundNumberOf(s)}</p>
    <h1>${innocentsWon ? 'Innocents win' : many ? 'Impostors win' : 'Impostor wins'}</h1>
    <div class="card ${innocentsWon ? 'success' : 'danger'}" style="padding:22px">
      <div class="card-title">${esc(reason)}</div>
      <span class="label" style="margin-top:8px">The word was</span>
      <div class="big">${esc(r.secret.word)}</div>
      ${phase.guess ? `<p style="text-align:center">They guessed &ldquo;${esc(phase.guess)}&rdquo;</p>` : ''}
    </div>
    <p class="label">Who was who</p>
    <div class="card list">${who}</div>
    ${scoreboard(s)}
    <button class="wide" ${act('deal')}>Next round</button>
    <button class="info wide" ${act('setup')}>Change the setup</button>`;
}
