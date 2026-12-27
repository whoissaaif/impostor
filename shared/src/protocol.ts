/**
 * The wire format: what a client is allowed to know, and what it may ask for.
 *
 * Types only. The rules live in `game/`, the projection in `view.ts`, and the
 * authority in the room — nothing here does anything.
 *
 * Two properties are load-bearing and easy to lose:
 *
 * 1. **Nothing here is `RoundState`.** The round holds the secret word, every
 *    player's role and the live ballots. Whatever a client renders, a client
 *    has, so the round itself can never cross a socket. See
 *    {@link PlayerView} and `view.ts`.
 *
 * 2. **Nothing here is a `Set` or a `Map`.** `JSON.stringify(new Set([1]))` is
 *    `{}`, silently — so `Phase`'s `seenPlayerIds` and `ballots` cannot be sent
 *    as they are. That is why {@link PublicPhase} is a separate type rather
 *    than a function that strips fields from `Phase`: the shape has to change
 *    anyway, and a type that omits a secret fails to compile where a redaction
 *    that forgets one fails open.
 */
import type { EndReason, Role, Winner } from './game/model';

/**
 * Bumped when a frame's shape changes. A tab open in a browser is an old client.
 *
 * 2 added the clue log, the queue and the chat. The page and the room deploy
 * separately — one to Pages, one to Workers — so there is always a window
 * where they disagree, and a client drawing a field the room has never heard
 * of fails by crashing rather than by saying so.
 */
export const PROTOCOL_VERSION = 3;

// ------------------------------------------------------------------- phases

/**
 * Where the round is, as everybody may see it. One case per case of `Phase`,
 * deliberately — so a new phase without a public form is a compile error in
 * `view.ts` rather than a blank screen.
 */
export type PublicPhase =
  /** Who has read their card. Not a secret: the local card grid shows it too. */
  | { readonly kind: 'reveal'; readonly seenPlayerIds: readonly number[] }
  | {
      readonly kind: 'clue';
      readonly lap: number;
      readonly starterId: number;
      readonly tieBreak: boolean;
    }
  | { readonly kind: 'discussion' }
  /**
   * How many ballots are in — never whose, and never for whom. A live tally is
   * a coordination channel, and the rule has always been that nothing is shown
   * until the count.
   */
  | { readonly kind: 'vote'; readonly ballotsIn: number; readonly ballotsNeeded: number }
  | {
      readonly kind: 'tieVoided';
      readonly tiedPlayerIds: readonly number[];
      /** Public: the count has happened. */
      readonly tally: readonly TallyEntry[];
    }
  | {
      readonly kind: 'elimination';
      readonly playerId: number;
      readonly wasImpostor: boolean;
      readonly tally: readonly TallyEntry[];
    }
  | { readonly kind: 'finalGuess' }
  | {
      readonly kind: 'over';
      readonly winner: Winner;
      readonly reason: EndReason;
      readonly guess: string | null;
      /** Only ever set here. The result screen names the word to everyone. */
      readonly word: string;
      /**
       * What each seat scored, straight from `awardPoints`.
       *
       * Here rather than remembered by each client, because it is a pure
       * function of a finished round and entirely public once the result is
       * shown — so there is no reason for two modes to keep two copies, and
       * every reason for the screen to have one source.
       */
      readonly award: readonly AwardEntry[];
    };

/** What one seat scored for the round. Not a tally: these are points, not votes. */
export interface AwardEntry {
  readonly playerId: number;
  readonly points: number;
}

/** A `ReadonlyMap<number, number>` tally, in a shape JSON can carry. */
export interface TallyEntry {
  readonly playerId: number;
  readonly votes: number;
}

// --------------------------------------------------------------------- view

/** One other player, as this player may see them. */
export interface TableEntry {
  readonly id: number;
  readonly name: string;
  readonly alive: boolean;
  /** False once the socket has dropped. Always true in local play. */
  readonly connected: boolean;
  /**
   * Null until it has been revealed — which is elimination, or the end of the
   * round. Everything else about the game follows from this field being null.
   */
  readonly role: Role | null;
}

/** This player, including the one thing only they know. */
export interface SelfView {
  readonly id: number;
  readonly name: string;
  readonly role: Role;
  readonly alive: boolean;
  /**
   * The secret word, or null.
   *
   * An impostor is sent null — including a *dead* impostor, because the final
   * guess only means something if they still do not know it. The one exception
   * is a finished round, where the result names the word to everybody.
   */
  readonly word: string | null;
  /** This impostor's own hint, never another's, and never the full set. */
  readonly hint: string | null;
  /** Partner names, empty unless the table enabled partner reveal. */
  readonly partners: readonly string[];
}

/**
 * The round as the room sees it: true for everybody, secret from nobody.
 *
 * This exists because of local play. On one passed device most screens are
 * addressed to *the table* rather than to a player — the clue lap, the
 * discussion, a verdict, the result — and there is no "you" holding the phone to
 * speak of. Those screens take a `TableView`, and because {@link PlayerView}
 * extends it, the very same function serves an online client that does have a
 * "you". One screen, both modes.
 */
/**
 * One clue, as typed.
 *
 * Clues are the room's business and not the engine's: on a passed device they
 * are spoken aloud and nothing records them, so `RoundState` has no place to
 * put one. Keeping the transcript out here leaves the ruleset unchanged and
 * means a clue can never affect a rule by accident.
 */
export interface ClueEntry {
  /** 1-based, matching the phase's own lap number. */
  readonly lap: number;
  readonly playerId: number;
  /** Empty when the clock ran out before anything was sent. */
  readonly text: string;
}

/**
 * Who a message is for.
 *
 * Assigned by the room from who is sending and what the round is doing, never
 * by the sender — a dead player must not be able to post to the table by
 * claiming a channel, and the one thing standing between them and the living
 * is this field.
 */
export type Channel = 'table' | 'ghost' | 'impostor';

/** One line of chat, already addressed. */
export interface ChatEntry {
  /** Counts up for the room's whole life, so order survives a reconnect. */
  readonly id: number;
  /** The speaker's seat, or -1 for a line said in the lobby. */
  readonly playerId: number;
  /** Carried rather than looked up, so a lobby line has a speaker too. */
  readonly name: string;
  readonly text: string;
  readonly channel: Channel;
  /**
   * True when this line is a clue rather than something said.
   *
   * A typed lap used to live in its own list beside a silent chat, which meant
   * watching the lap unfold in one place and the argument about it in another.
   * They are one conversation, so they are one transcript — and a clue is still
   * marked, because "Trunk" said in turn is a move and "Trunk" said during the
   * argument is not.
   *
   * Optional: a room stored before this existed has lines without it.
   */
  readonly clue?: boolean;
}

export interface TableView {
  /** Everyone, in seat order. */
  readonly table: readonly TableEntry[];
  readonly phase: PublicPhase;
  /** Seconds on whichever clock the phase runs, or null when it has none. */
  readonly secondsLeft: number | null;
  /** Which round of the evening this is. Zero when nobody is counting. */
  readonly roundNumber: number;
  /** Every clue typed so far this round, oldest first. */
  readonly clues: readonly ClueEntry[];
  /**
   * Whose turn it is to type, or null when the round is not on a clue lap.
   *
   * The whole table sees this, because a queue nobody can see is a queue
   * everybody talks over.
   */
  readonly speaking: number | null;

  /**
   * The two house rules a screen needs to word itself, and nothing else from
   * `GameSettings`. Both are public — the setup screen showed them to the table
   * before the deal.
   */
  readonly clueLaps: number;
  readonly impostorCount: number;

  /** Which vote the round is on, for the heading of a verdict screen. */
  readonly votesHeld: number;

  /**
   * The parity meter, which is public by design.
   *
   * Knowing how many impostors are still alive is knowing how close they are to
   * winning, and the local game has always shown it — which is only possible
   * because elimination reveals a role. The two are coupled: hide roles and the
   * meter has to go with them. See CONTRIBUTING.md.
   */
  readonly aliveInnocents: number;
  readonly aliveImpostors: number;
  /** How many innocents the table can still afford to lose. */
  readonly wrongVotesRemaining: number;
}

/**
 * Everything one player is allowed to know. **The only thing a room ever sends
 * about a round.**
 *
 * Note what is absent: the secret word outside {@link SelfView}, any other
 * player's role before it is revealed, the full hint set, the category, and the
 * ballots. Each is a rule, and `view.test.ts` asserts it rather than trusting
 * it.
 */
export interface PlayerView extends TableView {
  readonly you: SelfView;
  /** Whether this player's ballot is already in. Not who it was for. */
  readonly youHaveVoted: boolean;
}

/**
 * What the room knows that the round does not: who is on the end of a socket,
 * and what the clock says.
 *
 * Kept out of `RoundState` on purpose. `game/` imports no clock, and a
 * connection is a fact about a device rather than about the game — the same
 * reason the lap deadline lives beside the session in `main.ts` rather than in
 * the round.
 */
export interface RoomFacts {
  /** Player ids currently connected. Absent means "all of them", for local play. */
  readonly connected?: ReadonlySet<number>;
  readonly clues?: readonly ClueEntry[];
  readonly speaking?: number | null;
  readonly secondsLeft?: number | null;
  /**
   * Which round of the evening this is, counted by whoever is keeping score.
   *
   * Not derivable from `RoundState`, which knows about one round and nothing
   * before it — on a device the saved board counts, and in a room the room
   * does. It travels in the view because the screens show it, and a screen that
   * had to be handed it separately would need handing it twice.
   */
  readonly roundNumber?: number;
}

// --------------------------------------------------------------- the room

/**
 * The house rules a room keeps, and the only ones a member may change.
 *
 * `GameSettings` minus the roster, because who is in the room is the room's own
 * business and changes as people arrive.
 *
 * The impostor count *is* here, unlike in the device's `HouseRules`, and the
 * difference is not an oversight. On a device the rules are shared by every
 * saved board, so a count that depends on the roster has to live on the board.
 * A room is a single board, so there is nothing to share it with.
 */
export interface PublicRules {
  /** Capped by `maxImpostors` for the current roster, which the room enforces. */
  readonly impostorCount: number;
  readonly clueLaps: number;
  readonly hintsForImpostors: boolean;
  readonly impostorsKnowEachOther: boolean;
  readonly lapTimerSeconds: number;
  /**
   * Whether clues are typed in turn, or spoken aloud over a call.
   *
   * Companion mode, when false: the app deals, times and tallies, and the
   * clues happen in the room or on Discord where they always did. The lap is
   * then one timer again rather than a queue of turns, and the lap timer
   * above is what times it — which is the setting's only purpose.
   */
  readonly typedClues: boolean;
  readonly discussionTimerSeconds: number | null;
  readonly categories: readonly string[];
}

/** One person in the room, as everybody may see them. */
export interface MemberEntry {
  /**
   * Their seat, which is their position in the roster.
   *
   * Stable for as long as the room's membership is, and **not** an identity: a
   * member who leaves the lobby is removed and the seats below them close up.
   * Identity is the token, which no other member is ever sent. During a round
   * the roster is frozen, so a seat cannot move under a player mid-game.
   */
  readonly id: number;
  readonly name: string;
  readonly connected: boolean;
  readonly ready: boolean;
  readonly isHost: boolean;
}

/**
 * Everything one member of a room is allowed to know.
 *
 * The lobby is a stage of the *room*, not a case of `Phase`. Putting it in the
 * phase union would break the invariant that makes the exhaustiveness check
 * worth having — that every case is a screen of a round — which is the same
 * reason the device's menu and settings are a `Screen` above the round rather
 * than inside it.
 */
export interface RoomView {
  readonly code: string;
  readonly you: {
    readonly id: number;
    readonly name: string;
    readonly isHost: boolean;
    readonly ready: boolean;
  };
  /** Everyone in the room, in seat order. */
  readonly members: readonly MemberEntry[];
  readonly rules: PublicRules;
  /** Points per member id, accumulated across every round in this room. */
  readonly scores: readonly ScoreEntry[];
  readonly roundNumber: number;
  /** How the previous round went, or null before the first one. */
  readonly lastResult: LastResult | null;
  /**
   * The chat this member is allowed to read, oldest first.
   *
   * On the room rather than the round, because it starts in the lobby and the
   * round is deleted the moment a result goes up. Filtered before it is sent,
   * not when it is drawn: a ghost's line is not in a living player's frame at
   * all, so there is nothing on their device to find. Same reason the impostor
   * is never sent the word.
   */
  readonly chat: readonly ChatEntry[];
  /**
   * This member's view of the round in progress, or null in the lobby.
   *
   * Null is the lobby. There is no separate stage field, because a second way
   * of saying the same thing is a second thing to keep in step.
   */
  readonly round: PlayerView | null;
  /**
   * Why the round cannot be dealt yet, in the words the setup screen uses.
   * Empty when it can. Sent to everybody so nobody has to guess what the host
   * is waiting for.
   */
  readonly problems: readonly string[];
}

export interface ScoreEntry {
  readonly memberId: number;
  readonly name: string;
  readonly points: number;
}

/**
 * How the last round went, kept for the lobby after the round itself is gone.
 *
 * Names the word, because the round is over and the result screen named it to
 * everybody anyway. Nothing here is secret once it exists.
 */
export interface LastResult {
  readonly roundNumber: number;
  readonly winner: Winner;
  readonly reason: EndReason;
  readonly word: string;
  readonly guess: string | null;
  /** Who was an impostor, by name, now that it can be said. */
  readonly impostors: readonly string[];
}

// ----------------------------------------------------------------- messages

/**
 * What a client may ask for. An intent is a *request*, never a change: the room
 * checks the sender, the phase and the rules, then calls `game/` — or ignores
 * it.
 *
 * Nothing here carries a player id. The socket is bound to one at `join`, so a
 * frame cannot claim to be somebody else.
 */
export type Intent =
  // --- lobby
  | { readonly t: 'join'; readonly code: string; readonly name: string; readonly token?: string }
  | { readonly t: 'rename'; readonly name: string }
  | { readonly t: 'ready'; readonly ready: boolean }
  | { readonly t: 'leave' }
  | { readonly t: 'kick'; readonly memberId: number }
  | { readonly t: 'rules'; readonly patch: Partial<PublicRules> }
  | { readonly t: 'deal' }
  // --- round
  | { readonly t: 'seen' }
  | { readonly t: 'vote'; readonly suspectId: number }
  | { readonly t: 'guess'; readonly text: string }
  /** This player's clue for the lap. Only from whoever the queue is on. */
  | { readonly t: 'clue'; readonly text: string }
  /**
   * A line of chat. The sender does not say who it is for: the room works
   * that out from whether they are alive, and refuses to be told.
   */
  | { readonly t: 'say'; readonly text: string }
  /** Host-only, and only where a verdict screen waits on a human. */
  | { readonly t: 'next' }
  | { readonly t: 'pong' };

export type ErrorCode =
  /** Unparseable, or a shape no `Intent` has. */
  | 'BAD_FRAME'
  | 'NO_SUCH_ROOM'
  | 'ROOM_FULL'
  | 'NAME_TAKEN'
  | 'BAD_NAME'
  /** Sent before `join`, or with a token the room does not hold. */
  | 'NOT_JOINED'
  | 'NOT_YOUR_TURN'
  | 'TOO_LONG'
  | 'TOO_FAST'
  | 'WRONG_PHASE'
  | 'NOT_HOST'
  /** The ruleset refused it. The detail is the engine's own message. */
  | 'RULE'
  | 'VERSION';

export type Message =
  | {
      readonly t: 'joined';
      readonly you: number;
      readonly token: string;
      readonly code: string;
      readonly version: number;
    }
  /**
   * The room, as one member may see it. Sent on every change, to everybody.
   *
   * **The whole view, every time — not a delta.** A view for twenty players is
   * a few kilobytes and the state changes a few times a minute, so a delta
   * stream buys nothing and has to be reconciled on reconnect, which is exactly
   * when things are already going wrong. `rev` is monotonic, so a client can
   * drop a stale frame without reading it.
   *
   * There is no separate frame for the round. A member is always in exactly one
   * room, and that room is either in a lobby or in a round, so the round's
   * {@link PlayerView} travels inside {@link RoomView.round} — one frame, one
   * truth, nothing to keep in step. The local build sends no frames at all and
   * calls `view()` directly.
   */
  | { readonly t: 'room'; readonly v: RoomView; readonly rev: number }
  | { readonly t: 'error'; readonly code: ErrorCode; readonly detail?: string }
  | { readonly t: 'ping' };
