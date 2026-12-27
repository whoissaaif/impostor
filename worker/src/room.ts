/**
 * One room: the authoritative half of an online game.
 *
 * Deliberately free of any platform import, the same way `game/` is free of
 * Android. Everything the room needs from Cloudflare — the open sockets, the
 * storage, the clock, a source of randomness — arrives through {@link RoomPort},
 * so the whole of this file can be driven by a stub in a plain Node test. No
 * `workerd`, no `wrangler dev`, no sockets. `index.ts` is the only file that
 * knows what a Durable Object is.
 *
 * The one rule that outranks everything here: **a member is only ever sent
 * `roomView(record, token)`.** The record holds every token and, once a round
 * is dealt, the secret word and every role. None of it crosses a socket except
 * through the projection in `@impostor/shared/view`.
 */
import {
  DEFAULT_LAP_TIMER,
  MAX_PLAYERS,
  MIN_PLAYERS,
  maxImpostors,
  validate,
  type GameSettings,
} from '@impostor/shared/game/model';
import { categories, draw } from '@impostor/shared/game/wordPacks';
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
import { speakingOrderOf, tableView, view } from '@impostor/shared/view';
import { deadlineFor, secondsLeft, stillApplies, type Deadline } from './clock';
import type {
  Channel,
  ChatEntry,
  ClueEntry,
  ErrorCode,
  Intent,
  LastResult,
  MemberEntry,
  Message,
  PlayerView,
  PublicRules,
  RoomView,
  ScoreEntry,
} from '@impostor/shared/protocol';
import { PROTOCOL_VERSION } from '@impostor/shared/protocol';

/** The longest a display name may be. Long enough for a name, short enough for a row. */
export const MAX_NAME = 16;

/**
 * The longest a clue may be.
 *
 * No word count is enforced, though the game asks for one word: "New York" is
 * one clue and two words, and a rule the table already polices socially does
 * not need a machine to police it badly. The cap is only there to keep a clue
 * a clue rather than an essay.
 */
export const MAX_CLUE = 32;

/** The longest one line of chat may be. */
export const MAX_SAID = 240;

/**
 * How many lines of chat a round keeps.
 *
 * Storage is written on every message and a Durable Object's record has to
 * stay small enough to read back cheaply after hibernation, so the transcript
 * is a window rather than a log. Oldest lines fall off the top.
 */
export const MAX_CHAT = 200;
/** How many removals a room remembers. Beyond this the oldest is forgiven. */
const MAX_BANNED = 20;

/**
 * How long a seat is held for somebody who has gone quiet.
 *
 * Long enough for a locked phone, a tunnel, a call, or a browser deciding to
 * discard a background tab. Short enough that a group is not stuck behind a
 * person who shut their laptop twenty minutes ago.
 */
export const GRACE_MS = 5 * 60 * 1000;

/**
 * The rate limit: a burst of this many intents, refilled at {@link PER_SECOND}.
 *
 * Sized for a person, not a script. The fastest honest run of taps is a vote
 * followed by a correction, and typing is one intent per line.
 */
export const BURST = 20;
export const PER_SECOND = 4;

/**
 * The allowance before anybody has a token, which everybody shares.
 *
 * A socket that has not joined has no identity to count against, so there is
 * one bucket for all of them — and that makes the size matter: a group of
 * twenty all tapping join at the same moment is an ordinary Friday, and with
 * the ordinary burst the last few were refused. Wide enough for a full room
 * arriving at once, narrow enough that a thousand a second is still stopped.
 */
export const JOIN_BURST = MAX_PLAYERS * 3;

/** A room with nobody in it is deleted after this long. See ONLINE.md. */
export const ROOM_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// ------------------------------------------------------------ what persists

/**
 * One member, as stored.
 *
 * Position in {@link RoomRecord.members} is the seat; the token is the
 * identity. `connected` is absent on purpose — it is a fact about a socket, not
 * about the room, so it is derived from the live sockets at projection time and
 * cannot go stale across a restart.
 */
export interface StoredMember {
  readonly token: string;
  readonly name: string;
  readonly ready: boolean;
  /**
   * When this member's last socket went away, or null while they are here.
   *
   * Needed because a seat held for ever is a room held hostage: somebody who
   * closes the tab without leaving is counted among "waiting for X to come
   * back", and the deal stays blocked on a person who is not coming. After
   * the grace window they are let go of — in the lobby by being removed, and
   * mid-round by no longer being waited on, because a round's seats are
   * frozen and cannot close up under it.
   */
  readonly awaySince?: number | null;
}

/**
 * Everything a room keeps between visits.
 *
 * Rooms persist and rounds do not: a group reuses one code week to week, so the
 * code, the roster, the rules and the scoreboard survive. The round in progress
 * is not here at all yet — it arrives in milestone 3, and it is deleted the
 * moment a result is shown.
 */
export interface RoomRecord {
  readonly code: string;
  readonly createdAt: number;
  /** Last time anybody was connected, for eviction. */
  readonly lastSeenAt: number;
  /** Whose room it is. A token, so migration survives a restart. */
  readonly hostToken: string | null;
  readonly members: readonly StoredMember[];
  readonly rules: PublicRules;
  /** Points by token, not by seat: seats close up when somebody leaves. */
  readonly scores: Readonly<Record<string, number>>;
  readonly roundNumber: number;
  /**
   * The round in progress, or null in the lobby.
   *
   * Written to storage, which looks like it breaks the device's rule that a
   * round is never stored. It does not: that rule exists because the device is
   * *handed to the impostor*, and a round in `localStorage` is readable by the
   * next person to hold the phone. No player can read this. The online form of
   * the rule is the projection, plus the line below — the round is deleted the
   * moment a result is shown. See ONLINE.md.
   *
   * Durable Object storage uses structured clone rather than JSON, so the
   * `Map`s and `Set`s inside `Phase` survive a round trip. That is the one
   * place in this project where they may cross a boundary intact.
   */
  readonly round: RoundState | null;
  /** What the round is waiting for. Null in the lobby or on a phase with no end. */
  readonly deadline: Deadline | null;
  /** Seats, frozen at the deal: the member token holding each one. */
  readonly seats: readonly string[];
  /** How the last round went, for the lobby to show. */
  readonly lastResult: LastResult | null;
  /**
   * Words this room has already used, so a group does not get the same secret
   * twice in an evening. Cleared when the categories change, since an
   * accumulated list against a narrow pack would otherwise refuse to deal.
   */
  readonly usedWords: readonly string[];
  /**
   * Every clue typed this round, oldest first. Emptied by the deal.
   *
   * Here rather than in `RoundState` because the engine has no notion of a
   * clue's text: on a passed device clues are spoken and nothing records
   * them. Keeping the transcript out of the round means a typed lap cannot
   * change a rule, and the ruleset stays the one the offline game plays.
   */
  readonly clues: readonly ClueEntry[];
  /**
   * Device tokens the host has removed, so a removal lasts longer than the
   * socket it closed.
   *
   * The client reconnects within seconds of any drop — that is the whole point
   * of a held seat — so closing the socket on its own makes a kick a two-second
   * inconvenience. Tokens rather than names, because barring a name would mean
   * a removed player could never be let back without restarting the room, and
   * anybody willing to clear their browser storage was getting back in either
   * way. This stops the accident and the sulk, not a determined friend, which
   * is the right amount of door for a party game.
   */
  readonly banned: readonly string[];
  /**
   * How far round the current lap has got: an index into the speaking order.
   *
   * Reset to zero whenever the lap changes, which includes a tie-break lap.
   */
  readonly turn: number;
  /** Every line said this round, in every channel. Emptied by the deal. */
  readonly chat: readonly ChatEntry[];
  /** Counts up for the room's whole life, so ids survive a round ending. */
  readonly saidCount: number;
  /**
   * The frame counter, so a client can drop a stale view without reading it.
   *
   * Stored rather than held in memory, because hibernation evicts the object
   * between messages: a counter in a field would restart at zero and send
   * clients backwards in time.
   */
  readonly rev: number;
}

export const defaultRules = (): PublicRules => ({
  impostorCount: 1,
  clueLaps: 2,
  hintsForImpostors: true,
  impostorsKnowEachOther: false,
  lapTimerSeconds: DEFAULT_LAP_TIMER,
  typedClues: true,
  discussionTimerSeconds: null,
  categories: [...categories],
});

/**
 * Brings a stored record up to the shape this code expects.
 *
 * A room outlives the code that wrote it. These rooms are kept for thirty days
 * and every deploy lands under them, so a record read back may have been
 * written before a field existed — and a missing field reads as `undefined`,
 * which slips past a `!== null` guard and throws on the next property access.
 * That is not hypothetical: it is how this function came to be written, after a
 * room dealt by the lobby build met the code that added a clock.
 *
 * Fills gaps and changes nothing it finds, so it is safe to run on every read.
 * Every field added from here on belongs in this list.
 */
export function restore(record: RoomRecord): RoomRecord {
  const blank = blankRoom(record.code, record.createdAt);
  return {
    ...record,
    round: record.round ?? null,
    deadline: record.deadline ?? null,
    seats: record.seats ?? [],
    lastResult: record.lastResult ?? null,
    usedWords: record.usedWords ?? [],
    clues: record.clues ?? [],
    banned: record.banned ?? [],
    turn: record.turn ?? 0,
    chat: record.chat ?? [],
    saidCount: record.saidCount ?? 0,
    scores: record.scores ?? {},
    rules: { ...blank.rules, ...record.rules },
    rev: record.rev ?? 0,
  };
}

export const blankRoom = (code: string, now: number): RoomRecord => ({
  code,
  createdAt: now,
  lastSeenAt: now,
  hostToken: null,
  members: [],
  rules: defaultRules(),
  scores: {},
  roundNumber: 0,
  round: null,
  deadline: null,
  seats: [],
  lastResult: null,
  usedWords: [],
  clues: [],
  banned: [],
  turn: 0,
  chat: [],
  saidCount: 0,
  rev: 0,
});

// ----------------------------------------------------------------- the port

/** One sender's allowance: how much is left, and when it was last counted. */
export interface Bucket {
  tokens: number;
  at: number;
}

/** One open socket, as the room sees it. */
export interface Sock {
  /**
   * Something stable to identify this connection by, across frames.
   *
   * Not the `Sock` itself: `index.ts` builds a fresh wrapper around the live
   * WebSocket for every message, so anything keyed on the wrapper gets a new
   * entry each time. The rate limiter was keyed that way and did nothing at
   * all in production while passing its tests, because the test stub reuses
   * one object. Return the underlying connection, whatever that is here.
   */
  readonly key: object;
  /** The member this socket joined as; null until a `join` succeeds. */
  token: string | null;
  send(data: string): void;
  close(code: number, reason: string): void;
}

/** What the room needs from the platform, and nothing more. */
export interface RoomPort {
  /** Every socket currently attached to this room, joined or not. */
  sockets(): Iterable<Sock>;
  /** Persist the record. Fire-and-forget; the room does not await it. */
  save(record: RoomRecord): void;
  /** Delete the room entirely. */
  destroy(): void;
  now(): number;
  /** An opaque, unguessable member token. */
  newToken(): string;
  /**
   * Where the rate limiter keeps its buckets.
   *
   * On the port and not on the `Room`, because a `Room` lasts exactly one
   * frame: `index.ts` builds a new one for every message, out of a record
   * read back from storage. Anything the limiter remembers has to outlive
   * that, and the object the Durable Object runtime keeps alive between
   * messages is the only thing that does. Lost on hibernation, which costs
   * nothing — an object quiet enough to be evicted was not being flooded.
   */
  readonly buckets: Map<string, Bucket>;
  /**
   * Randomness for the deal, injected so a round can be replayed exactly.
   *
   * There is deliberately no `setAlarm` here. The room says *when* it next
   * needs waking by writing {@link RoomRecord.deadline}, and the platform
   * reads that and schedules. Two places naming the same instant is two places
   * that can disagree, and a disagreement here leaves a phase with no way out.
   */
  random(): number;
}

// ------------------------------------------------------------------ frames

/**
 * Reads one frame off the wire.
 *
 * This is the trust boundary, so it is strict rather than forgiving: a frame is
 * either exactly one of the shapes `Intent` describes or it is nothing. A
 * permissive parser here would hand half-formed objects to the rules, which
 * expect to be called by code that has already checked.
 */
export function parseIntent(raw: string): Intent | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const f = data as Record<string, unknown>;
  const str = (v: unknown): v is string => typeof v === 'string';
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

  switch (f['t']) {
    case 'join':
      if (!str(f['code']) || !str(f['name'])) return null;
      if (f['token'] !== undefined && !str(f['token'])) return null;
      return {
        t: 'join',
        code: f['code'],
        name: f['name'],
        ...(str(f['token']) ? { token: f['token'] } : {}),
      };
    case 'rename':
      return str(f['name']) ? { t: 'rename', name: f['name'] } : null;
    case 'ready':
      return typeof f['ready'] === 'boolean' ? { t: 'ready', ready: f['ready'] } : null;
    case 'leave':
      return { t: 'leave' };
    case 'kick':
      return num(f['memberId']) ? { t: 'kick', memberId: f['memberId'] } : null;
    case 'rules':
      return typeof f['patch'] === 'object' && f['patch'] !== null
        ? { t: 'rules', patch: readRules(f['patch'] as Record<string, unknown>) }
        : null;
    case 'deal':
      return { t: 'deal' };
    case 'seen':
      return { t: 'seen' };
    case 'vote':
      return num(f['suspectId']) ? { t: 'vote', suspectId: f['suspectId'] } : null;
    case 'guess':
      return str(f['text']) ? { t: 'guess', text: f['text'] } : null;
    case 'clue':
      return str(f['text']) ? { t: 'clue', text: f['text'] } : null;
    case 'say':
      return str(f['text']) ? { t: 'say', text: f['text'] } : null;
    case 'next':
      return { t: 'next' };
    case 'pong':
      return { t: 'pong' };
    default:
      return null;
  }
}

/** Takes only the rule fields, of only the right types. Anything else is dropped. */
export function readRules(patch: Record<string, unknown>): Partial<PublicRules> {
  const out: Record<string, unknown> = {};
  const n = (k: string) => {
    if (typeof patch[k] === 'number' && Number.isFinite(patch[k])) out[k] = Math.round(patch[k]);
  };
  const b = (k: string) => {
    if (typeof patch[k] === 'boolean') out[k] = patch[k];
  };
  n('impostorCount');
  n('clueLaps');
  n('lapTimerSeconds');
  b('hintsForImpostors');
  b('impostorsKnowEachOther');
  b('typedClues');
  if (patch['discussionTimerSeconds'] === null) out['discussionTimerSeconds'] = null;
  else n('discussionTimerSeconds');
  if (Array.isArray(patch['categories'])) {
    out['categories'] = patch['categories'].filter((c): c is string => typeof c === 'string');
  }
  return out as Partial<PublicRules>;
}

/** Trims a typed name to something that can go in a row. Empty means refused. */
export const cleanName = (typed: string): string =>
  typed.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

/** Collapses whitespace and caps the length. Used for anything a player types. */
const tidy = (typed: string, cap: number): string => typed.replace(/\s+/g, ' ').trim().slice(0, cap);

// ------------------------------------------------------------- the settings

/**
 * The room's rules plus whoever is in it, which is what a round is dealt from.
 *
 * Derived rather than stored, so no two copies of a setting can drift — the same
 * reason `settingsFor` exists on the device.
 */
export function settingsOf(record: RoomRecord): GameSettings {
  return {
    playerNames: record.members.map((m) => m.name),
    impostorCount: record.rules.impostorCount,
    clueLaps: record.rules.clueLaps,
    hintsForImpostors: record.rules.hintsForImpostors,
    impostorsKnowEachOther: record.rules.impostorsKnowEachOther,
    lapTimerSeconds: record.rules.lapTimerSeconds,
    discussionTimerSeconds: record.rules.discussionTimerSeconds,
    categories: [...record.rules.categories],
  };
}

/**
 * Why the round cannot be dealt, in the words the setup screen already uses.
 *
 * The rule checks come from the engine's own `validate()` rather than being
 * written again here. What is added is the two things only a room can be wrong
 * about: somebody not ready, and somebody not here.
 */
export function problemsOf(record: RoomRecord, connected: ReadonlySet<string>): string[] {
  const problems = validate(settingsOf(record));
  const away = record.members.filter((m) => !connected.has(m.token));
  if (away.length > 0) {
    problems.push(
      away.length === 1
        ? `Waiting for ${away[0]!.name} to come back`
        : `Waiting for ${away.length} players to come back`,
    );
  }
  const notReady = record.members.filter((m) => connected.has(m.token) && !m.ready);
  if (notReady.length > 0) {
    problems.push(
      notReady.length === 1 ? `${notReady[0]!.name} is not ready` : `${notReady.length} not ready`,
    );
  }
  return problems;
}

// -------------------------------------------------------------- the room

export class Room {
  constructor(
    private readonly port: RoomPort,
    private record: RoomRecord,
  ) {}

  /** For tests and for `index.ts`, which has to persist what changed. */
  get state(): RoomRecord {
    return this.record;
  }

  // ------------------------------------------------------------- incoming

  /** One frame from one socket. Never throws: a bad frame is an answer, not a crash. */
  receive(sock: Sock, raw: string): void {
    const intent = parseIntent(raw);
    if (intent === null) return this.fail(sock, 'BAD_FRAME');

    // Opportunistic, and cheap when there is nothing to do: the alarm sweeps
    // every ten minutes, which would leave a room blocked for fifteen on a
    // five-minute grace window. Anybody touching the room fixes it instead.
    this.sweepAway();

    if (!this.allow(sock, intent)) return this.fail(sock, 'TOO_FAST', 'Slow down');

    // `join` is the only thing an unidentified socket may send, because it is
    // what gives it an identity.
    if (intent.t === 'join') return this.join(sock, intent.name, intent.token);
    if (sock.token === null) return this.fail(sock, 'NOT_JOINED');

    const me = this.memberOf(sock.token);
    if (me === null) {
      // Kicked, or left from another device. The socket is stale.
      sock.token = null;
      return this.fail(sock, 'NOT_JOINED');
    }

    switch (intent.t) {
      case 'rename':
        return this.rename(sock, me.token, intent.name);
      case 'ready':
        return this.setReady(me.token, intent.ready);
      case 'leave':
        return this.leave(sock, me.token);
      case 'kick':
        return this.kick(sock, me.token, intent.memberId);
      case 'rules':
        return this.setRules(sock, me.token, intent.patch);
      case 'deal':
        return this.deal(sock, me.token);
      case 'seen':
        return this.seen(sock, me.token);
      case 'vote':
        return this.vote(sock, me.token, intent.suspectId);
      case 'guess':
        return this.guess(sock, me.token, intent.text);
      case 'clue':
        return this.clue(sock, me.token, intent.text);
      case 'say':
        return this.say(sock, me.token, intent.text);
      case 'next':
        return this.hurry(sock, me.token);
      case 'pong':
        return;
      default: {
        const unreachable: never = intent;
        throw new Error(`No handler for ${JSON.stringify(unreachable)}`);
      }
    }
  }

  /**
   * A socket has gone.
   *
   * The member stays: a phone that slept is not a player who left. What changes
   * is that they are shown away, they stop blocking nothing, and if they were
   * the host it passes on.
   */
  disconnect(sock: Sock): void {
    const token = sock.token;
    sock.token = null;
    if (token === null) return;
    if (token === this.record.hostToken) this.migrateHost(token);
    // Noted rather than acted on. Whether this is a tunnel or a closed laptop
    // is only answerable by waiting, so the clock starts and the sweep
    // decides later.
    if (!this.connectedTokens().has(token)) this.markAway(token, this.port.now());
    this.touch();
    this.publish();
  }

  /**
   * Whether this socket may send another intent yet.
   *
   * A token bucket, per socket, held in memory rather than in the record —
   * losing it to hibernation costs nothing, because a hibernated object was
   * not being flooded. Chat is the reason: every line is a storage write and
   * a frame to everybody, so a client sending a thousand a second is a denial
   * of service against the room, its storage and the free tier at once.
   *
   * Generous enough that nobody playing will ever see it. `pong` is exempt:
   * it is the keepalive, and throttling it would close the socket it keeps.
   */
  private get buckets(): Map<string, Bucket> {
    return this.port.buckets;
  }

  private allow(sock: Sock, intent: Intent): boolean {
    if (intent.t === 'pong') return true;
    const now = this.port.now();
    // By member token first. `Sock.key` was meant to be the lasting identity
    // and is not: a Durable Object hands back a fresh JS object for the same
    // connection after hibernation, so a map keyed on it missed every time
    // on a real server while passing every test. The token is stored in the
    // socket's attachment and survives all of that. It also limits a person
    // rather than a connection, which is the thing worth limiting.
    const who = sock.token ?? 'anon';
    const burst = sock.token === null ? JOIN_BURST : BURST;
    const bucket = this.buckets.get(who) ?? { tokens: burst, at: now };
    const refill = ((now - bucket.at) / 1000) * PER_SECOND;
    const tokens = Math.min(burst, bucket.tokens + refill);
    if (tokens < 1) {
      this.buckets.set(who, { tokens, at: now });
      return false;
    }
    this.buckets.set(who, { tokens: tokens - 1, at: now });
    return true;
  }

  /** Stamps or clears a member's away clock. */
  private markAway(token: string, at: number | null): void {
    const members = this.record.members.map((m) =>
      m.token === token ? { ...m, awaySince: at } : m,
    );
    this.write({ members });
  }

  /**
   * Lets go of members who have been gone longer than the grace window.
   *
   * In the lobby they are removed outright, because a roster is only useful
   * if it says who is actually there. Mid-round they keep their seat — the
   * seats are frozen at the deal and cannot close up under a running round —
   * and are simply no longer waited on, which the vote already handles by
   * treating an absence as an abstention.
   *
   * Returns whether anything changed, so a sweep that finds nothing does not
   * write to storage or wake every client.
   */
  sweepAway(): boolean {
    const now = this.port.now();
    const connected = this.connectedTokens();
    const gone = (m: StoredMember): boolean =>
      !connected.has(m.token) && m.awaySince != null && now - m.awaySince > GRACE_MS;

    if (this.record.round !== null) return false;
    const staying = this.record.members.filter((m) => !gone(m));
    if (staying.length === this.record.members.length) return false;

    this.write({ members: staying });
    // The host may have been one of them, and a room with nobody in charge
    // cannot be dealt — the same hole that once stranded a whole room.
    const host = this.record.hostToken;
    if (host === null || this.memberOf(host) === null) {
      this.write({ hostToken: staying[0]?.token ?? null });
    }
    if (staying.length === 0) this.write({ hostToken: null });
    this.publish();
    return true;
  }

  // -------------------------------------------------------------- actions

  private join(sock: Sock, typedName: string, token?: string): void {
    const name = cleanName(typedName);
    // Before anything else, because a removed player is no longer a member and
    // would otherwise fall through to the fresh-join path and simply be seated
    // again — which is what made the first version of the kick useless.
    if (token !== undefined && this.record.banned.includes(token)) {
      return this.fail(sock, 'NOT_JOINED', 'The host removed you from this room');
    }
    const known = token === undefined ? null : this.memberOf(token);

    // A reconnect: same token, same seat, same everything. The name is taken
    // from the frame so a rejoin can also correct a typo.
    if (known !== null && token !== undefined) {
      if (name !== '' && name.toLowerCase() !== known.name.toLowerCase() && this.nameTaken(name, token)) {
        return this.fail(sock, 'NAME_TAKEN');
      }
      this.dropOtherSockets(token, sock);
      sock.token = token;
      this.write({
        members: this.record.members.map((m) =>
          m.token === token
            ? { ...m, name: name === '' ? m.name : name, awaySince: null }
            : m,
        ),
      });
      this.welcome(sock, token);
      return;
    }

    if (name === '') return this.fail(sock, 'BAD_NAME', 'Every player needs a name');
    if (this.record.members.length >= MAX_PLAYERS) return this.fail(sock, 'ROOM_FULL');
    if (this.nameTaken(name, null)) return this.fail(sock, 'NAME_TAKEN');

    const fresh = this.port.newToken();
    sock.token = fresh;
    this.write({
      members: [...this.record.members, { token: fresh, name, ready: false, awaySince: null }],
      // Whoever arrives at an empty room owns it.
      hostToken: this.record.hostToken ?? fresh,
    });
    this.welcome(sock, fresh);
  }

  private rename(sock: Sock, token: string, typed: string): void {
    const name = cleanName(typed);
    if (name === '') return this.fail(sock, 'BAD_NAME', 'Every player needs a name');
    if (this.nameTaken(name, token)) return this.fail(sock, 'NAME_TAKEN');
    this.write({
      members: this.record.members.map((m) => (m.token === token ? { ...m, name } : m)),
    });
    this.publish();
  }

  private setReady(token: string, ready: boolean): void {
    this.write({
      members: this.record.members.map((m) => (m.token === token ? { ...m, ready } : m)),
    });
    this.publish();
  }

  /**
   * Leaving for good, unlike a dropped socket: the seat closes up.
   *
   * Lobby only. Mid-round a seat may not move, because a seat *is* a player id
   * in the dealt round — closing the gaps would slide every card one place
   * along. A player who wants out mid-round closes the tab, which keeps their
   * seat, shows them away and abstains their ballot.
   */
  private leave(sock: Sock, token: string): void {
    if (this.record.round !== null) {
      return this.fail(sock, 'WRONG_PHASE', 'The round has to finish first');
    }
    this.remove(token);
    for (const s of this.port.sockets()) {
      if (s.token === token) {
        s.token = null;
        s.close(1000, 'left');
      }
    }
    this.publish();
  }

  private kick(sock: Sock, by: string, memberId: number): void {
    if (by !== this.record.hostToken) return this.fail(sock, 'NOT_HOST');
    if (this.record.round !== null) {
      return this.fail(sock, 'WRONG_PHASE', 'The round has to finish first');
    }
    const target = this.record.members[memberId];
    if (target === undefined) return this.fail(sock, 'BAD_FRAME', 'No such member');
    if (target.token === by) return this.fail(sock, 'BAD_FRAME', 'The host cannot kick themselves');
    this.remove(target.token);
    // Capped, because this is the one list in the record nothing ever prunes
    // and a room lives for weeks. The oldest ban is the one most likely to be
    // forgiven anyway.
    this.write({ banned: [...this.record.banned, target.token].slice(-MAX_BANNED) });
    for (const s of this.port.sockets()) {
      if (s.token === target.token) {
        s.token = null;
        s.close(4003, 'removed from the room');
      }
    }
    this.publish();
  }

  private setRules(sock: Sock, by: string, patch: Partial<PublicRules>): void {
    if (by !== this.record.hostToken) return this.fail(sock, 'NOT_HOST');
    if (this.record.round !== null) {
      return this.fail(sock, 'WRONG_PHASE', 'The rules are set before the deal');
    }
    const merged: PublicRules = { ...this.record.rules, ...patch };
    // The impostor cap is load-bearing: it guarantees a freshly dealt round is
    // never already at parity. It is clamped here rather than refused, because
    // the count also has to stay legal as people arrive and leave.
    const cap = maxImpostors(settingsOf({ ...this.record, rules: merged }));
    // A changed pack means the words already spent no longer apply, and keeping
    // them could leave a narrow category with nothing left to draw.
    const samePack =
      merged.categories.length === this.record.rules.categories.length &&
      merged.categories.every((c) => this.record.rules.categories.includes(c));
    this.write({
      rules: { ...merged, impostorCount: Math.min(Math.max(1, merged.impostorCount), cap) },
      ...(samePack ? {} : { usedWords: [] }),
    });
    this.publish();
  }

  // ---------------------------------------------------------- the round

  /**
   * Deals a round, freezing the roster as it goes.
   *
   * Seats are positions in the roster, and a dealt round's player ids *are*
   * those positions, so from here until the result nobody joins, leaves or is
   * removed. `seats` records which token holds each one, because that is the
   * only thing that can translate an arriving frame into a player.
   */
  private deal(sock: Sock, by: string): void {
    if (by !== this.record.hostToken) return this.fail(sock, 'NOT_HOST');
    if (this.record.round !== null) {
      return this.fail(sock, 'WRONG_PHASE', 'A round is already in progress');
    }
    const problems = problemsOf(this.record, this.connectedTokens());
    if (problems.length > 0) return this.fail(sock, 'RULE', problems[0]);

    const settings = settingsOf(this.record);
    const secret = draw(
      settings.categories,
      new Set(this.record.usedWords),
      this.port.random,
    );
    if (secret === null) return this.fail(sock, 'RULE', 'No words left in those categories');

    let round: RoundState;
    try {
      round = deal(settings, secret, this.port.random);
    } catch (error) {
      return this.fail(sock, 'RULE', String((error as Error).message));
    }

    this.writeRound(round, {
      seats: this.record.members.map((m) => m.token),
      roundNumber: this.record.roundNumber + 1,
      usedWords: [...this.record.usedWords, secret.word],
      // A fresh round starts on a clean page: last round's clues would be
      // read as this round's, and the lobby's chatter is not evidence.
      clues: [],
      chat: [],
      turn: 0,
    });
    this.publish();
  }

  /** One player has read their card. The reveal ends when everybody has. */
  private seen(sock: Sock, token: string): void {
    this.inRound(sock, token, 'reveal', (round, seat) =>
      markSeen(round, seat, this.port.random),
    );
  }

  /**
   * One ballot.
   *
   * Everybody votes at once, which needs no engine change: `castBallot` is
   * keyed by voter and `voteComplete` tests the count, so the order they arrive
   * in has never mattered. What the room adds is closing the vote once every
   * living *and present* player has cast — an absent player abstains, because
   * a round waiting on a ballot that will never come waits for ever.
   */
  private vote(sock: Sock, token: string, suspectId: number): void {
    this.inRound(sock, token, 'vote', (round, seat) => {
      const next = castBallot(round, seat, suspectId);
      const voters = this.votersIn(next);
      return voteComplete(next, voters) ? closeVote(next, voters) : next;
    });
  }

  /** The impostors' one shot. Any of them may send it; the first one counts. */
  private guess(sock: Sock, token: string, text: string): void {
    // The one intent an eliminated player may send. Every impostor is out by
    // the time this phase exists, so the usual guard is not merely unhelpful
    // here, it refuses the only people entitled to act.
    this.inRound(
      sock,
      token,
      'finalGuess',
      (round, seat) => {
        if (round.players[seat]?.role !== 'IMPOSTOR') {
          throw new Error('Only the impostors guess');
        }
        return submitGuess(round, text);
      },
      { requireAlive: false },
    );
  }

  /**
   * One change to the round, with every guard in front of it.
   *
   * Identity, then phase, then the rules — the same three gates every intent
   * passes, in the same order, so a handler above is only ever the rule itself.
   * An engine throw becomes a `RULE` frame rather than a crashed room.
   */
  private inRound(
    sock: Sock,
    token: string,
    expected: RoundState['phase']['kind'],
    change: (round: RoundState, seat: number) => RoundState,
    { requireAlive = true }: { requireAlive?: boolean } = {},
  ): void {
    const round = this.record.round;
    if (round === null) return this.fail(sock, 'WRONG_PHASE', 'No round in progress');
    if (round.phase.kind !== expected) {
      return this.fail(sock, 'WRONG_PHASE', `The round is in ${round.phase.kind}`);
    }
    const seat = this.record.seats.indexOf(token);
    if (seat < 0) return this.fail(sock, 'NOT_JOINED', 'You are not in this round');
    if (requireAlive && !round.players[seat]?.alive) {
      return this.fail(sock, 'RULE', 'Eliminated players are out of it');
    }
    let next: RoundState;
    try {
      next = change(round, seat);
    } catch (error) {
      return this.fail(sock, 'RULE', String((error as Error).message));
    }
    this.writeRound(this.settleRound(next));
    this.publish();
  }

  // ------------------------------------------------------------ the clue lap

  /**
   * The order the living speak in this lap, as seats.
   *
   * Built from the shared reader rather than worked out again here. A second
   * implementation of "who is next" would be a second ruleset to keep in step,
   * and this one is already tested against the engine.
   */
  private orderOf(round: RoundState): readonly number[] {
    return speakingOrderOf(tableView(round, {})).map((e) => e.id);
  }

  /** Whose turn it is to type, or null when no lap is running. */
  private speakerIn(round: RoundState | null): number | null {
    if (round === null || round.phase.kind !== 'clue') return null;
    // Companion mode has no queue: the clues are being said out loud, and
    // naming a speaker the app cannot hear would only argue with the room.
    if (!this.record.rules.typedClues) return null;
    return this.orderOf(round)[this.record.turn] ?? null;
  }

  /**
   * One player's clue for the lap.
   *
   * Not routed through `inRound`, because a clue does not change the round:
   * the transcript is the room's, and the engine only hears about it when the
   * last player in the lap has spoken.
   */
  private clue(sock: Sock, token: string, text: string): void {
    const round = this.record.round;
    if (round === null || round.phase.kind !== 'clue') {
      return this.fail(sock, 'WRONG_PHASE', 'No clue lap is running');
    }
    if (!this.record.rules.typedClues) {
      return this.fail(sock, 'WRONG_PHASE', 'This room says its clues out loud');
    }
    const seat = this.record.seats.indexOf(token);
    if (seat < 0) return this.fail(sock, 'NOT_JOINED', 'You are not in this round');
    if (this.speakerIn(round) !== seat) {
      return this.fail(sock, 'NOT_YOUR_TURN', 'It is somebody else’s turn');
    }
    const clue = tidy(text, MAX_CLUE);
    if (clue === '') return this.fail(sock, 'RULE', 'Say something');
    this.advanceTurn(round, seat, clue);
  }

  /**
   * Records a clue and moves the queue on, ending the lap after the last one.
   *
   * A blank clue is a forfeit: the clock ran out on somebody and the lap goes
   * on without them. That is deliberately visible to the table — saying
   * nothing is information, and hiding it would reward a dead phone.
   */
  private advanceTurn(round: RoundState, speaker: number, text: string): void {
    if (round.phase.kind !== 'clue') return;
    const clues = [...this.record.clues, { lap: round.phase.lap, playerId: speaker, text }];
    const turn = this.record.turn + 1;
    // The clue goes into the chat as well as the log, because a typed lap and
    // the argument after it are one conversation and were being shown as two.
    // On the `table` channel, so a clue is never hidden from anybody — the one
    // thing a clue must never be is private. Marked, because the same word
    // typed in the argument is not a move.
    const id = this.record.saidCount + 1;
    const said = {
      chat: [
        ...this.record.chat,
        {
          id,
          playerId: speaker,
          name: round.players[speaker]?.name ?? '?',
          text,
          channel: 'table' as const,
          clue: true,
        },
      ].slice(-MAX_CHAT),
      saidCount: id,
    };
    if (turn < this.orderOf(round).length) {
      this.writeRound(round, { clues, turn, ...said });
    } else {
      // The lap is over, and only now does the engine hear about it.
      this.writeRound(endLap(round, this.port.random), { clues, turn: 0, ...said });
    }
    this.publish();
  }

  /**
   * The host saying "we are done here", before the clock is.
   *
   * Only two phases take it, and only ever to go *forward*. A verdict screen
   * does not: those move on by themselves, and a button on one would be a
   * screen waiting on a person again. The clock still ends both of these, so
   * a host who wanders off slows the room down and cannot stop it — which is
   * the only arrangement where letting a human hurry things is safe.
   *
   * A spoken lap genuinely needs this. The app cannot hear the table, so
   * without it a group that has all spoken sits watching a timer run down.
   */
  private hurry(sock: Sock, token: string): void {
    if (token !== this.record.hostToken) return this.fail(sock, 'NOT_HOST');
    const round = this.record.round;
    const phase = round?.phase.kind;
    if (round === null || (phase !== 'clue' && phase !== 'discussion')) {
      return this.fail(sock, 'WRONG_PHASE', 'Screens move on by themselves');
    }
    if (phase === 'clue' && this.record.rules.typedClues) {
      return this.fail(sock, 'WRONG_PHASE', 'The lap ends when everybody has typed');
    }
    const next = phase === 'clue' ? endLap(round, this.port.random) : openVote(round);
    this.writeRound(this.settleRound(next), { turn: 0 });
    this.publish();
  }

  // --------------------------------------------------------------- the chat

  /**
   * One line of chat.
   *
   * The sender does not get to say who it is for. A dead player posting to the
   * living would hand the table the one thing elimination is supposed to take
   * away, so the channel is worked out here from the round and from whether
   * they are alive, and a claim in the frame is ignored.
   */
  private say(sock: Sock, token: string, text: string): void {
    const me = this.memberOf(token);
    if (me === null) return this.fail(sock, 'NOT_JOINED', 'You are not in this room');
    const said = tidy(text, MAX_SAID);
    if (said === '') return;
    if (text.length > MAX_SAID * 4) return this.fail(sock, 'TOO_LONG', 'That is too long');

    const seat = this.record.seats.indexOf(token);
    const channel = this.channelFor(seat);
    // A clue lap is a queue, and free chat during one is only everybody
    // talking over whoever's turn it is — the lap *is* the conversation. The
    // dead are not held to this: nothing they say reaches the table anyway.
    if (channel === 'table' && this.record.round?.phase.kind === 'clue') {
      return this.fail(sock, 'WRONG_PHASE', 'Wait for the lap to finish');
    }
    const id = this.record.saidCount + 1;
    this.write({
      chat: [...this.record.chat, { id, playerId: seat, name: me.name, text: said, channel }].slice(
        -MAX_CHAT,
      ),
      saidCount: id,
    });
    this.publish();
  }

  /**
   * Which channel a seat speaks on.
   *
   * Three rules, in this order: the living talk to the table; an impostor who
   * is out talks to the other impostors while the final guess is open, which
   * is the only way they can agree on a word; everybody else who is out talks
   * to the other ghosts.
   */
  private channelFor(seat: number): Channel {
    const round = this.record.round;
    if (round === null || seat < 0) return 'table';
    const player = round.players[seat];
    if (player === undefined || player.alive) return 'table';
    if (round.phase.kind === 'finalGuess' && player.role === 'IMPOSTOR') return 'impostor';
    return 'ghost';
  }

  /**
   * The chat one member is allowed to read.
   *
   * Filtered before it is sent rather than when it is drawn, for the same
   * reason the impostor is never sent the word: a line that is not in the
   * frame is not on the device, and no amount of looking will find it.
   */
  private chatFor(token: string): readonly ChatEntry[] {
    const round = this.record.round;
    const seat = this.record.seats.indexOf(token);
    const me = seat < 0 ? undefined : round?.players[seat];
    const dead = me !== undefined && !me.alive;
    const impostor = me?.role === 'IMPOSTOR';
    return this.record.chat.filter((line) => {
      if (line.channel === 'table') return true;
      if (line.channel === 'ghost') return dead;
      return dead && impostor;
    });
  }

  /**
   * What happens when the room's clock runs out.
   *
   * Every phase but the vote has an end, because nothing may wait on a person.
   * A late alarm is dropped rather than applied: `stillApplies` checks that the
   * round is still in the phase the deadline was set for, so an alarm for a lap
   * that already ended cannot end the next one too.
   */
  onAlarm(): void {
    const { round, deadline } = this.record;
    if (round === null || deadline === null) return;
    const now = this.port.now();
    // Woken early: the platform reschedules from the record, so leaving the
    // deadline alone is the whole of asking again.
    if (now + 250 < deadline.at) return;
    if (!stillApplies(deadline, round, this.record.turn)) {
      this.writeRound(round);
      return;
    }
    // A clue lap expires one speaker at a time. Running out is a blank clue,
    // not the end of the lap: the other four have not had their turn.
    const speaker = this.speakerIn(round);
    if (speaker !== null) return this.advanceTurn(round, speaker, '');
    this.writeRound(this.settleRound(this.expire(round)));
    this.publish();
  }

  /** The transition each expiring phase takes. */
  private expire(round: RoundState): RoundState {
    const rng = this.port.random;
    switch (round.phase.kind) {
      case 'reveal': {
        // Deal on regardless. A player who never looked does not know the word,
        // which is a bad round for them and no reason to strand the others.
        let next = round;
        for (const p of round.players) {
          if (next.phase.kind !== 'reveal') break;
          if (!next.phase.seenPlayerIds.has(p.id)) next = markSeen(next, p.id, rng);
        }
        return next;
      }
      case 'clue':
        return endLap(round, rng);
      case 'discussion':
        return openVote(round);
      case 'tieVoided':
        return startTieBreakLap(round, rng);
      case 'elimination':
        return resolveElimination(round, rng);
      case 'finalGuess':
        // Out of time is a wrong guess. They had sixty seconds and a channel.
        return submitGuess(round, '');
      case 'vote':
      case 'over':
        return round;
      default: {
        const unreachable: never = round.phase;
        throw new Error(`Nothing expires in ${JSON.stringify(unreachable)}`);
      }
    }
  }

  /**
   * Closes a vote that is already complete, and banks a finished round.
   *
   * Run after every change, because two things can become true without anybody
   * sending anything: the last present player casting their ballot, and a
   * disconnect leaving the remaining ballots already in.
   */
  private settleRound(round: RoundState): RoundState {
    if (this.canCloseVote(round)) return closeVote(round, this.votersIn(round));
    return round;
  }

  /**
   * Who the vote is waiting on: the living who are also here.
   *
   * Absence abstains. The tie rules then apply exactly as written, which is
   * harsh — four ballots among five living players can tie where five could
   * not, and a second tie hands the round to the impostors. It is kept because
   * it is predictable, and a rule a table cannot predict mid-round is worse
   * than one that is merely hard. See ONLINE.md.
   */
  private votersIn(round: RoundState): ReadonlySet<number> {
    const present = this.connectedTokens();
    return new Set(
      alive(round)
        .filter((p) => present.has(this.record.seats[p.id] ?? ''))
        .map((p) => p.id),
    );
  }

  /**
   * Whether a vote left open can now be counted.
   *
   * Needed because a vote can become complete without anybody voting: the last
   * player the room was waiting on may simply have dropped. At least one ballot
   * has to exist, or there is nothing to count and nobody to count it for.
   */
  private canCloseVote(round: RoundState): boolean {
    if (round.phase.kind !== 'vote') return false;
    if (round.phase.ballots.size === 0) return false;
    return voteComplete(round, this.votersIn(round));
  }

  /**
   * Writes the round, its deadline and the alarm together.
   *
   * One place, so a phase can never be left without the clock that ends it —
   * which online is the same as leaving it with no way out.
   */
  private writeRound(round: RoundState | null, also: Partial<RoomRecord> = {}): void {
    if (round === null || round.phase.kind === 'over') {
      const banked = round === null ? {} : this.bank(round);
      // The round is deleted the moment a result is shown. The room keeps its
      // roster and its scoreboard and nothing else.
      this.write({ ...also, ...banked, round: null, deadline: null, seats: [] });
      return;
    }
    // The turn being written, not the one on record: a turn that has just
    // moved on needs its own thirty seconds, and reading the stored one would
    // hand the next player what was left of the last player's.
    const turn = also.turn ?? this.record.turn;
    const deadline =
      this.record.deadline !== null && stillApplies(this.record.deadline, round, turn)
        ? this.record.deadline
        : deadlineFor(round, this.record.rules, this.port.now(), turn);
    this.write({ ...also, round, deadline });
  }

  /**
   * Adds a finished round's points to the scoreboard, by token.
   *
   * Seats close up when somebody leaves the lobby, so a scoreboard keyed by
   * seat would hand Ben's points to Carla the moment Aisha went home.
   */
  private bank(round: RoundState): Partial<RoomRecord> {
    const award = awardPoints(round);
    const scores: Record<string, number> = { ...this.record.scores };
    for (const [seat, points] of award) {
      const token = this.record.seats[seat];
      if (token !== undefined) scores[token] = (scores[token] ?? 0) + points;
    }
    return { scores, lastResult: resultOf(round, this.record.roundNumber) };
  }

  // -------------------------------------------------------------- sending

  private welcome(sock: Sock, token: string): void {
    this.claimIfHostless(token);
    this.touch();
    this.tell(sock, {
      t: 'joined',
      you: this.seatOf(token),
      token,
      code: this.record.code,
      version: PROTOCOL_VERSION,
    });
    this.publish();
  }

  /** One `room` frame to every identified socket, each projected for its own member. */
  publish(): void {
    this.write({ rev: this.record.rev + 1 });
    const rev = this.record.rev;
    const connected = this.connectedTokens();
    for (const sock of this.port.sockets()) {
      if (sock.token === null) continue;
      const v = this.viewFor(sock.token, connected);
      if (v !== null) this.tell(sock, { t: 'room', v, rev });
    }
  }

  /**
   * The room as one member may see it.
   *
   * Every token but their own is absent, and so is every score keyed by one:
   * the scoreboard goes out keyed by seat. Returns null for a token the room no
   * longer holds, which is a socket that outlived its member.
   */
  viewFor(token: string, connected: ReadonlySet<string> = this.connectedTokens()): RoomView | null {
    const me = this.memberOf(token);
    if (me === null) return null;
    const host = this.record.hostToken;
    const members: MemberEntry[] = this.record.members.map((m, id) => ({
      id,
      name: m.name,
      connected: connected.has(m.token),
      ready: m.ready,
      isHost: m.token === host,
    }));
    const scores: ScoreEntry[] = this.record.members.map((m, id) => ({
      memberId: id,
      name: m.name,
      points: this.record.scores[m.token] ?? 0,
    }));
    return {
      code: this.record.code,
      you: {
        id: this.seatOf(token),
        name: me.name,
        isHost: token === host,
        ready: me.ready,
      },
      members,
      rules: this.record.rules,
      scores,
      roundNumber: this.record.roundNumber,
      lastResult: this.record.lastResult,
      chat: this.chatFor(token),
      round: this.roundViewFor(token, connected),
      problems: problemsOf(this.record, connected),
    };
  }

  /**
   * This member's view of the round, or null when there is none.
   *
   * The only path a round takes to a client, and the reason `RoundState` itself
   * never leaves this file. A member who joined after the deal has no seat and
   * sees the lobby, which is also what a spectator would see.
   */
  private roundViewFor(token: string, connected: ReadonlySet<string>): PlayerView | null {
    const round = this.record.round;
    if (round === null) return null;
    const seat = this.record.seats.indexOf(token);
    if (seat < 0) return null;
    return view(round, seat, {
      roundNumber: this.record.roundNumber,
      connected: new Set(
        this.record.seats
          .map((t, id) => (connected.has(t) ? id : -1))
          .filter((id) => id >= 0),
      ),
      secondsLeft: secondsLeft(this.record.deadline, this.port.now()),
      clues: this.record.clues,
      speaking: this.speakerIn(round),
    });
  }

  private tell(sock: Sock, msg: Message): void {
    sock.send(JSON.stringify(msg));
  }

  private fail(sock: Sock, code: ErrorCode, detail?: string): void {
    this.tell(sock, { t: 'error', code, ...(detail === undefined ? {} : { detail }) });
  }

  // --------------------------------------------------------------- pieces

  private memberOf(token: string): StoredMember | null {
    return this.record.members.find((m) => m.token === token) ?? null;
  }

  /** A member's seat is their position in the roster. -1 when they are not in it. */
  private seatOf(token: string): number {
    return this.record.members.findIndex((m) => m.token === token);
  }

  private nameTaken(name: string, except: string | null): boolean {
    const wanted = name.toLowerCase();
    return this.record.members.some(
      (m) => m.token !== except && m.name.toLowerCase() === wanted,
    );
  }

  private connectedTokens(): Set<string> {
    const live = new Set<string>();
    for (const s of this.port.sockets()) if (s.token !== null) live.add(s.token);
    return live;
  }

  /**
   * One member, one socket.
   *
   * A second tab joining with the same token takes the seat over rather than
   * sharing it, because two live sockets for one member means two copies of a
   * reveal card and no way to say which one the person is looking at.
   */
  private dropOtherSockets(token: string, keep: Sock): void {
    for (const s of this.port.sockets()) {
      if (s !== keep && s.token === token) {
        s.token = null;
        s.close(4001, 'joined from somewhere else');
      }
    }
  }

  private remove(token: string): void {
    this.write({ members: this.record.members.filter((m) => m.token !== token) });
    if (token === this.record.hostToken) this.migrateHost(token);
    // An empty room is not kept. Nothing in it is worth the storage, and a code
    // nobody holds should go back in the pool.
    if (this.record.members.length === 0) this.port.destroy();
  }

  /**
   * Hands the room to the longest-connected member left.
   *
   * Seat order is that order: the roster is append-only while people stay, so
   * the earliest seat is the earliest arrival. Host powers are thin by design —
   * rules, roster, kick, deal, pacing — so a migration changes nothing about
   * the game itself.
   *
   * The last clause is the one that matters, and it was missing: when there is
   * nobody to hand the room to, **the host keeps it**. An earlier version set
   * `hostToken` to null instead, which meant a lone member whose phone slept
   * came back to a room with no host — and, because only a brand-new member
   * ever claimed the empty seat, no way to get one. A room where everybody
   * dropped at once could never be dealt again. Excluding the leaver is right
   * when somebody else is there and wrong when nobody is.
   */
  private migrateHost(from: string): void {
    const connected = this.connectedTokens();
    const next =
      this.record.members.find((m) => m.token !== from && connected.has(m.token)) ??
      this.record.members.find((m) => m.token !== from);
    if (next !== undefined) {
      this.write({ hostToken: next.token });
      return;
    }
    // Nobody else is in the room. Keep it with whoever had it, if they are
    // still a member at all; an empty roster is the only hostless room.
    const stays = this.memberOf(from) !== null ? from : null;
    this.write({ hostToken: stays });
  }

  /**
   * A belt to the above's braces: any join claims a room that has no host.
   *
   * Cheap, and it closes every path to a hostless room with members in it —
   * including ones not thought of here. A room nobody can deal in is a room
   * nobody can play in, and the failure is silent until somebody presses the
   * button.
   */
  private claimIfHostless(token: string): void {
    const host = this.record.hostToken;
    if (host !== null && this.memberOf(host) !== null) return;
    this.write({ hostToken: token });
  }

  private touch(): void {
    this.write({ lastSeenAt: this.port.now() });
  }

  private write(patch: Partial<RoomRecord>): void {
    this.record = { ...this.record, ...patch };
    this.port.save(this.record);
  }
}

/** A finished round, reduced to what the lobby shows afterwards. */
function resultOf(round: RoundState, roundNumber: number): LastResult | null {
  if (round.phase.kind !== 'over') return null;
  return {
    roundNumber,
    winner: round.phase.winner,
    reason: round.phase.reason,
    word: round.secret.word,
    guess: round.phase.guess,
    impostors: round.players.filter((p) => p.role === 'IMPOSTOR').map((p) => p.name),
  };
}

export { MIN_PLAYERS, MAX_PLAYERS };
