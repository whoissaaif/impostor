/**
 * The screens an online game has that a passed device does not.
 *
 * Joining, waiting, losing the connection — and the two that only exist
 * because everybody has their own screen: a clue lap typed in turn, and the
 * chat. The rest of the round is drawn by `screens.ts`, the same functions the
 * local game uses from the same view.
 *
 * Markup conventions are the local screens': `data-act` on both buttons and
 * inputs, and nothing in here knows what a socket is.
 */
import type {
  MemberEntry,
  PlayerView,
  PublicPhase,
  RoomView,
} from '@impostor/shared/protocol';
import { CODE_LENGTH } from '@impostor/shared/codes';
import { speakingOrderOf } from '@impostor/shared/view';
import {
  LAP_TIMER_CHOICES,
  MAX_LAPS,
  MIN_LAPS,
  PLAYERS_PER_IMPOSTOR,
} from '@impostor/shared/game/model';
import type { Status } from './connection';
// The one piece of the local screens this file borrows, rather than drawing a
// second leave button that would drift from the nine already on screen.
import { homeButton } from '../screens';

/** The clue phase, narrowed once so the screens need not keep doing it. */
type ClueTurn = Extract<PublicPhase, { kind: 'clue' }>;

/** mm:ss, for a countdown. */
const formatClock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Escapes text for HTML. A room is full of names people typed. */
const esc = (text: string): string =>
  text.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );

const act = (name: string, arg?: string): string =>
  `data-act="${name}"${arg === undefined ? '' : ` data-arg="${esc(arg)}"`}`;

/**
 * The front door for an online game.
 *
 * Two ways in and no third: start a room, or type a code into it. There is no
 * list of rooms to browse, because this game is played with people you know and
 * a public lobby is a moderation problem wearing a feature's clothes.
 */
export function joinScreen(name: string, code: string, error: string | null): string {
  const ready = name.trim().length > 0;
  return `
    <button class="ghost back" ${act('offline')} aria-label="Back">&larr; Back</button>
    <h1>Play together</h1>
    <p class="lede">Everybody plays on their own phone. One of you starts the
      room and shares the code.</p>
    ${error === null ? '' : `<div class="card danger" role="alert"><div class="card-title">${esc(error)}</div></div>`}
    <div class="field">
      <label for="who">Your name</label>
      <input id="who" ${act('who')} value="${esc(name)}" maxlength="16"
        autocomplete="given-name" placeholder="Aisha" />
    </div>
    <button class="wide" ${act('host')} ${ready ? '' : 'disabled'}>Start a new room</button>
    <p class="label">or join one</p>
    <div class="field">
      <label for="code">Room code</label>
      <input id="code" ${act('room-code')} value="${esc(code)}" maxlength="${CODE_LENGTH}"
        autocapitalize="characters" autocomplete="off" spellcheck="false"
        inputmode="text" placeholder="ABCD" class="code-input" />
    </div>
    <button class="wide info" ${act('guest')}
      ${ready && code.trim().length === CODE_LENGTH ? '' : 'disabled'}>Join</button>`;
}

/** One row of the roster: who is here, who is ready, who stepped out. */
function memberRow(m: MemberEntry, you: number, host: boolean, armed: string | null): string {
  const tags = [
    m.isHost ? '<span class="chip accent">Host</span>' : '',
    m.id === you ? '<span class="chip">You</span>' : '',
    m.connected ? '' : '<span class="chip warn">Away</span>',
  ].join('');
  // Only the host, and never on their own row: the room refuses both anyway,
  // so a button for either would be a promise it would not keep.
  const removable = host && m.id !== you;
  if (removable && armed === m.name) {
    return `<div class="arming">
      <span class="grow">${esc(m.name)}</span>
      <button class="chip danger" ${act('kick-yes')}>Remove</button>
      <button class="chip" ${act('kick-no')}>Keep</button>
    </div>`;
  }
  return `<div class="${m.connected ? '' : 'dim'}">
    <span class="grow">${esc(m.name)}</span>
    ${tags}
    ${
      removable
        ? `<button class="chip ghost drop" ${act('kick', m.name)}
             aria-label="Remove ${esc(m.name)} from the room">&times;</button>`
        : `<span class="pts">${m.ready ? '&check;' : '&hellip;'}</span>`
    }
  </div>`;
}

/**
 * The waiting room.
 *
 * Shows the code large, because somebody is about to read it down a phone call,
 * and shows what is still missing rather than only greying out the button —
 * `problems` comes straight from the engine's own `validate()`, so the lobby
 * cannot disagree with the rules about why a round will not start.
 */
export function lobbyScreen(v: RoomView, armed: string | null = null): string {
  const rows = v.members
    .map((m) => memberRow(m, v.you.id, v.you.isHost, armed))
    .join('');
  const blocked = v.problems.length > 0;
  const last = v.lastResult;
  return `
    <button class="ghost back" ${act('leave-ask')} aria-label="Leave">&larr; Leave</button>
    <div class="row between">
      <h2>Room</h2>
      <button class="chip accent code-chip" ${act('copy-code')}
        aria-label="Copy the room code">${esc(v.code)}</button>
    </div>
    <button class="wide ghost" ${act('invite')}>Send an invite</button>
    <p class="lede" style="font-size:.85rem">A link that drops them straight in,
      so nobody has to read four letters down a phone.</p>
    ${
      last === null
        ? '<p class="lede">Share the code. Everybody taps ready, then the host deals.</p>'
        : `<div class="card ${last.winner === 'INNOCENTS' ? 'success' : 'danger'}">
            <div class="card-title">Round ${last.roundNumber}: ${
              last.winner === 'INNOCENTS' ? 'innocents win' : 'impostors win'
            }</div>
            <span class="label" style="margin-top:8px">The word was</span>
            <div class="big">${esc(last.word)}</div>
            <p>${last.impostors.length === 1 ? 'The impostor was' : 'The impostors were'}
              ${last.impostors.map(esc).join(', ')}.</p>
          </div>`
    }
    <p class="label">In the room &middot; ${v.members.length}</p>
    <div class="card list">${rows}</div>
    ${v.scores.length === 0 ? '' : scoreCard(v)}
    <button class="wide ${v.you.ready ? 'info' : ''}" ${act('ready')}>
      ${v.you.ready ? 'Not ready' : "I'm ready"}
    </button>
    ${
      v.you.isHost
        ? `<button class="wide" ${act('deal')} ${blocked ? 'disabled' : ''}>Deal the round</button>
           ${blocked ? `<p class="hint">${esc(v.problems[0]!)}</p>` : ''}
           <button class="ghost wide" ${act('rules')}>Change the rules</button>`
        : `<p class="hint">${
            blocked ? esc(v.problems[0]!) : 'Waiting for the host to deal.'
          }</p>`
    }`;
}

/** The room's running scoreboard, which outlives any one round. */
function scoreCard(v: RoomView): string {
  const rows = [...v.scores]
    .sort((a, b) => b.points - a.points)
    .map(
      (e, i) =>
        `<div><span class="place">${i + 1}.</span><span class="grow">${esc(e.name)}</span><span class="pts">${e.points}</span></div>`,
    )
    .join('');
  return `<p class="label">Scoreboard</p>
    <div class="card success"><div class="scores">${rows}</div></div>`;
}

/**
 * What covers the game while the socket is away.
 *
 * Deliberately not a spinner over a blank page: the round is still going, the
 * player's seat is still theirs, and saying so is the difference between
 * "reconnecting" and "I have lost my game".
 */
export function connectingScreen(status: Status, code: string): string {
  // 'joining' is the gap between the socket opening and the room seating you.
  // It is not worth its own wording: from the outside it is still waiting.
  const waiting = status === 'reconnecting' ? 'Reconnecting' : 'Connecting';
  return `
    <div class="centre">
      <p class="label">${esc(code)}</p>
      <h2>${waiting}&hellip;</h2>
      <p class="lede">Your seat is being held. This usually takes a moment.</p>
      <button class="ghost" ${act('leave-ask')}>Leave the room</button>
    </div>`;
}

/**
 * The end of a room, from this client's side.
 *
 * Says why, because every reason reads differently to the person it happened
 * to: a room that filled up, a code nobody is in, a host who removed them, or
 * simply leaving. A bare "disconnected" makes all four look like a bug.
 */
export function goneScreen(why: string): string {
  return `
    <h1>Left the room</h1>
    <p class="lede">${esc(why)}</p>
    <button class="wide" ${act('online')}>Back to the rooms</button>
    <button class="ghost wide" ${act('offline')}>Play on one phone instead</button>`;
}

/**
 * The host's rules, for the room rather than for a device.
 *
 * A room is a single board, so the impostor count lives here with the rest —
 * unlike the passed device, where the rules are shared by every saved game and
 * a count that depends on the roster has to sit on the board.
 *
 * Everything is sent as it is tapped and comes back in the next view, so every
 * player watches the rules change rather than being surprised at the deal.
 * Nothing is clamped here: the room does that, against the roster it has.
 */
export function rulesScreen(v: RoomView, packs: readonly string[]): string {
  const r = v.rules;
  const cap = Math.max(1, Math.floor(v.members.length / PLAYERS_PER_IMPOSTOR));
  const stepper = (
    label: string,
    field: string,
    value: number,
    low: number,
    high: number,
    note = '',
  ): string => `
    <div class="card">
      <div class="row between">
        <div><div class="card-title">${esc(label)}</div>
          ${note === '' ? '' : `<span class="label">${esc(note)}</span>`}</div>
        <div class="row">
          <button class="chip" ${act(field, String(value - 1))}
            aria-label="Fewer ${esc(label)}" ${value <= low ? 'disabled' : ''}>&minus;</button>
          <span class="big" style="min-width:2ch;text-align:center">${value}</span>
          <button class="chip" ${act(field, String(value + 1))}
            aria-label="More ${esc(label)}" ${value >= high ? 'disabled' : ''}>+</button>
        </div>
      </div>
    </div>`;

  const toggle = (label: string, field: string, on: boolean, note: string): string => `
    <button class="card wide ${on ? 'accent' : ''}" role="switch" aria-checked="${on}"
      ${act(field, on ? 'off' : 'on')}>
      <div class="row between"><span class="card-title">${esc(label)}</span>
        <span class="chip">${on ? 'On' : 'Off'}</span></div>
      <span class="label">${esc(note)}</span>
    </button>`;

  const laps = LAP_TIMER_CHOICES.map(
    (n) => `<button class="chip ${r.lapTimerSeconds === n ? 'accent' : ''}"
      ${act('lap-timer', String(n))}>${n / 60} min</button>`,
  ).join('');

  const chosen = new Set(r.categories);
  const cats = packs
    .map(
      (c) => `<button class="chip ${chosen.has(c) ? 'accent' : ''}"
        aria-pressed="${chosen.has(c)}" ${act('pack', c)}>${esc(c)}</button>`,
    )
    .join('');

  return `
    <button class="ghost back" ${act('lobby')} aria-label="Back">&larr; Back</button>
    <h2>Rules</h2>
    <p class="lede">Everybody sees these change as you set them.</p>
    ${stepper('Impostors', 'impostors', r.impostorCount, 1, cap, `At most ${cap} with ${v.members.length} in the room`)}
    ${stepper('Clue laps', 'laps', r.clueLaps, MIN_LAPS, MAX_LAPS, 'How many times round before the vote')}
    ${
      r.typedClues
        ? ''
        : `<p class="label">Lap timer</p><div class="row wrap">${laps}</div>`
    }
    ${toggle('Hints for impostors', 'hints', r.hintsForImpostors, 'A related word, so they have something to say')}
    ${toggle('Impostors know each other', 'partners', r.impostorsKnowEachOther, 'Only matters with more than one')}
    ${toggle(
      'Type the clues',
      'typed',
      r.typedClues,
      r.typedClues
        ? 'One at a time, thirty seconds each'
        : 'Say them out loud; the app just keeps time',
    )}
    <p class="label">Word packs &middot; ${r.categories.length}</p>
    <div class="row wrap">${cats}</div>
    ${v.problems.length === 0 ? '' : `<p class="hint">${esc(v.problems[0]!)}</p>`}
    <button class="wide" ${act('lobby')}>Done</button>`;
}

/**
 * A clue lap, typed.
 *
 * The queue is the screen. Everybody sees the same transcript and the same
 * name under the clock, because the one thing a typed lap loses against a
 * spoken one is knowing when it is your turn: around a table that is obvious
 * from where everyone is looking, and here it has to be said.
 */
export function typedClueScreen(v: PlayerView, phase: ClueTurn): string {
  const seconds = v.secondsLeft ?? 0;
  const mine = v.speaking === v.you.id && v.you.alive;
  const who = v.table.find((p) => p.id === v.speaking);
  const order = speakingOrderOf(v);
  const done = new Set(v.clues.filter((c) => c.lap === phase.lap).map((c) => c.playerId));

  const queue = order
    .map((p) => {
      const mark = done.has(p.id) ? 'done' : p.id === v.speaking ? 'now' : '';
      return `<div class="${mark}"><span class="place">${
        done.has(p.id) ? '&check;' : p.id === v.speaking ? '&rsaquo;' : '&middot;'
      }</span><span class="grow">${esc(p.name)}</span></div>`;
    })
    .join('');

  return `
    ${homeButton('Leave this round', 'leave-ask')}
    <span class="label">${
      phase.tieBreak ? 'Tie-break lap' : `Lap ${phase.lap} of ${v.clueLaps}`
    }</span>
    ${
      phase.tieBreak
        ? `<div class="card danger"><div class="card-title">The vote deadlocked</div>
            <p>One more word each. Deadlock again and the impostors take the round.</p></div>`
        : ''
    }
    ${
      mine
        ? `<h2>Your word</h2>
           <div id="clock" class="card ${seconds <= 5 ? 'danger' : 'accent'}" style="padding:18px">
             <span class="label">Type it within</span>
             <div class="big">${formatClock(seconds)}</div>
           </div>
           <div class="card">
             <input type="text" id="clue" maxlength="32" autocomplete="off"
               placeholder="One word" aria-label="Your clue" />
           </div>
           <button class="wide" ${act('clue')}>Send it</button>
           <p class="lede" style="font-size:.85rem">Say nothing and the lap moves on
             without you &mdash; which the others will notice.</p>`
        : `<h2>${esc(who?.name ?? 'Nobody')} is typing</h2>
           <div id="clock" class="card info" style="padding:18px">
             <span class="label">They have</span>
             <div class="big">${formatClock(seconds)}</div>
           </div>
           <p class="lede" style="font-size:.85rem">${
             v.you.alive ? 'Your turn is coming.' : 'You are out, but you can still watch.'
           }</p>`
    }
    <p class="label">This lap</p>
    <div class="card list queue">${queue}</div>`;
}

/** Every clue so far, oldest first. Empty until somebody has spoken. */
export function clueLog(v: PlayerView): string {
  if (v.clues.length === 0) return '';
  const name = (id: number): string => v.table.find((p) => p.id === id)?.name ?? '?';
  const rows = v.clues
    .map(
      (c) =>
        `<div><span class="place">${c.lap}</span><span class="grow">${esc(name(c.playerId))}</span>
         <span class="${c.text === '' ? 'quiet' : 'said'}">${
           c.text === '' ? 'said nothing' : esc(c.text)
         }</span></div>`,
    )
    .join('');
  return `<p class="label">Clues so far</p><div class="card list log">${rows}</div>`;
}

/**
 * The chat, and the box to add to it.
 *
 * What arrives has already been filtered by the room: a ghost's line is not in
 * a living player's frame at all. So nothing here decides who may read what —
 * it only draws what came, which is the only arrangement where forgetting a
 * check cannot leak anything.
 */
export function chatPanel(v: RoomView, open: boolean, shut = ''): string {
  const mine = v.you.name;
  // Newest first. The box is small, it sits above a keyboard that covers half
  // the screen, and the line somebody is waiting to read is the last one said:
  // at the top it is simply there, with no scroll to get right and nothing to
  // fight when somebody has scrolled back to re-read a clue.
  const lines = [...v.chat]
    .reverse()
    .map((c) => {
      const badge =
        c.channel === 'ghost'
          ? '<span class="chip tiny">ghost</span>'
          : c.channel === 'impostor'
            ? '<span class="chip tiny">impostors</span>'
            : c.clue === true
              ? '<span class="chip tiny accent">clue</span>'
              : '';
      // A forfeited turn is a line too. Saying nothing is information — it is
      // what the table will hold against you — so it is shown, not skipped.
      const what =
        c.clue === true && c.text === ''
          ? '<span class="what quiet">said nothing</span>'
          : `<span class="what">${esc(c.text)}</span>`;
      return `<div class="said-row${c.name === mine ? ' me' : ''}${
        c.clue === true ? ' clue' : ''
      }">
        <span class="who">${esc(c.name)}${badge}</span>
        ${what}</div>`;
    })
    .join('');

  return `
    <p class="label">Chat</p>
    <div class="card chat" id="chat">${
      lines === '' ? '<p class="lede" style="font-size:.85rem">Nothing said yet.</p>' : lines
    }</div>
    ${
      open
        ? `<div class="row chat-send">
             <input type="text" id="say" maxlength="240" autocomplete="off"
               placeholder="Say something" aria-label="Your message" />
             <button ${act('say')}>Send</button>
           </div>`
        : `<p class="hint">${esc(shut)}</p>`
    }`;
}

/** Asking before leaving, because a round cannot be rejoined from the menu. */
export function leaveRoomScreen(inRound: boolean): string {
  return `
    <h1>Leave the room?</h1>
    <p class="lede">${
      inRound
        ? 'The round carries on without you, and your ballot counts for nobody.'
        : 'You can rejoin with the same code while anybody is still in it.'
    }</p>
    <button class="wide danger" ${act('leave')}>Leave</button>
    <button class="ghost wide" ${act('stay')}>Stay</button>`;
}
