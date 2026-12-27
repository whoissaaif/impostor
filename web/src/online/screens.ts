/**
 * The screens an online game has that a passed device does not.
 *
 * Joining, waiting, and losing the connection. Everything from the deal onward
 * is drawn by `screens.ts` — the same functions the local game uses, from the
 * same view — so this file stops where the round starts.
 *
 * Markup conventions are the local screens': `data-act` on both buttons and
 * inputs, and nothing in here knows what a socket is.
 */
import type { MemberEntry, RoomView } from '@impostor/shared/protocol';
import { CODE_LENGTH } from '@impostor/shared/codes';
import {
  LAP_TIMER_CHOICES,
  MAX_LAPS,
  MIN_LAPS,
  PLAYERS_PER_IMPOSTOR,
} from '@impostor/shared/game/model';
import type { Status } from './connection';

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
function memberRow(m: MemberEntry, you: number): string {
  const tags = [
    m.isHost ? '<span class="chip accent">Host</span>' : '',
    m.id === you ? '<span class="chip">You</span>' : '',
    m.connected ? '' : '<span class="chip warn">Away</span>',
  ].join('');
  return `<div class="${m.connected ? '' : 'dim'}">
    <span class="grow">${esc(m.name)}</span>
    ${tags}
    <span class="pts">${m.ready ? '&check;' : '&hellip;'}</span>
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
export function lobbyScreen(v: RoomView): string {
  const rows = v.members.map((m) => memberRow(m, v.you.id)).join('');
  const blocked = v.problems.length > 0;
  const last = v.lastResult;
  return `
    <button class="ghost back" ${act('leave-ask')} aria-label="Leave">&larr; Leave</button>
    <div class="row between">
      <h2>Room</h2>
      <button class="chip accent code-chip" ${act('copy-code')}
        aria-label="Copy the room code">${esc(v.code)}</button>
    </div>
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
    <p class="label">Lap timer</p>
    <div class="row wrap">${laps}</div>
    ${toggle('Hints for impostors', 'hints', r.hintsForImpostors, 'A related word, so they have something to say')}
    ${toggle('Impostors know each other', 'partners', r.impostorsKnowEachOther, 'Only matters with more than one')}
    <p class="label">Word packs &middot; ${r.categories.length}</p>
    <div class="row wrap">${cats}</div>
    ${v.problems.length === 0 ? '' : `<p class="hint">${esc(v.problems[0]!)}</p>`}
    <button class="wide" ${act('lobby')}>Done</button>`;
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
