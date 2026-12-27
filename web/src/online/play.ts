/**
 * The online game, as a state machine with no DOM of its own.
 *
 * Holds everything an online client knows — where it is, what the room last
 * said, what the player has half-decided — and answers one question: what should
 * be on the screen? `main.ts` turns the answer into HTML and feeds taps back in.
 *
 * Nothing here touches `document`, and the socket arrives through `connect`, so
 * a whole game can be played in a test with no browser and no network. That is
 * the same split that lets `room.ts` be driven by a stub, for the same reason:
 * the interesting bugs are in the sequencing, not in the markup.
 */
import type { ErrorCode, Intent, RoomView } from '@impostor/shared/protocol';
import type { Connection, ConnectionOptions, Status } from './connection';

/** Where an online client is, which is not the same as what the room thinks. */
export type Stage =
  /** Choosing a name, and whether to host or join. */
  | { readonly kind: 'join' }
  /** A socket is on its way, or on its way back. */
  | { readonly kind: 'connecting' }
  /** Seated. The room's view says whether that means a lobby or a round. */
  | { readonly kind: 'in' }
  /** Asking whether to leave, over whatever was there. */
  | { readonly kind: 'leaving' }
  /** The host, setting the rules. Lobby only: a dealt round freezes them. */
  | { readonly kind: 'rules' }
  /** Out, for a reason worth showing. */
  | { readonly kind: 'gone'; readonly why: string };

/**
 * What the player has typed or half-chosen.
 *
 * Kept apart from the room's view because none of it is the room's business:
 * a suspect picked but not cast is nobody else's to see, and a name typed into
 * the join screen is not yet anybody at all.
 */
export interface Draft {
  readonly name: string;
  readonly code: string;
  readonly error: string | null;
  /** Mirrors the local game's hold-to-reveal, which the shared screens read. */
  readonly cardLooked: boolean;
  readonly cardKept: boolean;
  readonly pickedSuspect: number | null;
  /**
   * Who the host has armed a removal for, by name rather than by seat.
   *
   * By name because member ids are indexes into the roster and the roster
   * closes up when somebody leaves: arm on id 2, let a frame arrive with id 1
   * gone, and the second tap removes a different person entirely. Names are
   * unique in a room — the join refuses a duplicate — so a name cannot drift
   * onto somebody else, and if the armed player has gone the confirm simply
   * finds nobody and does nothing.
   */
  readonly kicking: string | null;
}

export interface OnlineState {
  readonly stage: Stage;
  readonly room: RoomView | null;
  readonly status: Status;
  readonly draft: Draft;
}

export const blankDraft = (name = ''): Draft => ({
  name,
  code: '',
  error: null,
  cardLooked: false,
  cardKept: false,
  pickedSuspect: null,
  kicking: null,
});

/** What `play.ts` needs from the world, so a test can supply all of it. */
export interface PlayPort {
  /** Opens a room socket. Injected whole, so no test needs a network. */
  connect(options: ConnectionOptions): Connection;
  /** Asks the Worker for a fresh code. */
  createRoom(): Promise<string>;
  /** Called whenever the screen should be redrawn. */
  redraw(): void;
  /** The wall clock, injected so a test need not wait a second to see one. */
  now?(): number;
  /** Where the room lives. */
  readonly baseUrl: string;
  /**
   * Remembers the player's name and which room they were last in.
   *
   * The room code matters as much as the name: a reload is not leaving, and
   * the seat is still being held, but a fresh page knows nothing. Without this
   * the only way back in is to remember a four-letter code and type it again,
   * which nobody will do mid-round.
   *
   * The token itself is not here — `connection.ts` keeps that, per code.
   */
  readonly remember?: {
    get(): string;
    set(name: string): void;
    lastRoom(): string | null;
    setLastRoom(code: string | null): void;
  };
}

/**
 * How a refusal from the room reads to the person it happened to.
 *
 * The codes are for this file; the sentences are for a player. A room that says
 * `ROOM_FULL` to somebody's face has told them nothing they can act on.
 */
const EXCUSES: Partial<Record<ErrorCode, string>> = {
  NO_SUCH_ROOM: 'Nobody is in a room with that code. Check it and try again.',
  ROOM_FULL: 'That room is full.',
  BAD_NAME: 'That name will not do. Try a shorter one.',
  NAME_TAKEN: 'Somebody in that room is already using that name.',
  NOT_JOINED: 'You are not in that room any more.',
  NOT_HOST: 'Only the host can change that.',
  WRONG_PHASE: 'That cannot be done just now.',
  TOO_FAST: 'Slow down a moment.',
  TOO_LONG: 'That is too long.',
  NOT_YOUR_TURN: 'Wait for your turn.',
  VERSION: 'This page is out of date. Reload it.',
  BAD_FRAME: 'The room did not understand that. It may be running a newer version.',
};

const excuse = (code: string, detail?: string): string =>
  // `RULE` carries the engine's own sentence, which is always better than
  // anything written here; everything else is translated above.
  (code === 'RULE' ? detail : EXCUSES[code as ErrorCode]) ??
  detail ??
  'Something went wrong in the room.';

export class Play {
  private stage: Stage = { kind: 'join' };
  private room: RoomView | null = null;
  private status: Status = 'closed';
  private draft: Draft;
  private link: Connection | null = null;
  /**
   * When the room's last word arrived, by this device's clock.
   *
   * The countdown is run locally from here rather than from a deadline the
   * room sends, because the two clocks are not the same one: a phone a minute
   * fast would show a minute less of every lap. What the room sends is how
   * long is left *as it speaks*, which needs no agreement about the time.
   */
  private heardAt = 0;

  constructor(private readonly port: PlayPort) {
    this.draft = blankDraft(port.remember?.get() ?? '');
  }

  get state(): OnlineState {
    return { stage: this.stage, room: this.room, status: this.status, draft: this.draft };
  }

  /** Edits the draft. Everything typed goes through here. */
  type(field: 'name' | 'code', value: string): void {
    const cleaned =
      field === 'code' ? value.toUpperCase().replace(/[^A-Z0-9]/g, '') : value.slice(0, 16);
    this.draft = { ...this.draft, [field]: cleaned, error: null };
    // No redraw: the input already shows what was typed, and rewriting the
    // field under a cursor moves it to the end mid-word.
  }

  /** Starts a room and joins it, which is two steps the player sees as one. */
  async host(): Promise<void> {
    const name = this.draft.name.trim();
    if (name === '') return;
    this.stage = { kind: 'connecting' };
    this.status = 'connecting';
    this.port.redraw();
    try {
      const code = await this.port.createRoom();
      this.draft = { ...this.draft, code };
      this.open(code, name);
    } catch {
      // The Worker is down, or the phone is not really online. Either way this
      // is the one failure where the player has somewhere else to go.
      this.fail('No answer from the room service. Check your connection.');
    }
  }

  /** Joins a room somebody else started. */
  join(): void {
    const name = this.draft.name.trim();
    if (name === '' || this.draft.code === '') return;
    this.open(this.draft.code, name);
  }

  /**
   * Walks back into the room this device was last in, if there is one.
   *
   * Called on boot. Returns false when there is nothing to resume, so the page
   * can show the menu instead. The room decides whether the seat is still
   * there: if it is not, the usual refusal puts the player at the door with a
   * reason, which is a better answer than never trying.
   */
  resume(): boolean {
    const code = this.port.remember?.lastRoom() ?? null;
    const name = this.port.remember?.get() ?? '';
    if (code === null || name.trim() === '') return false;
    this.draft = { ...this.draft, code, name };
    this.open(code, name.trim());
    return true;
  }

  private open(code: string, name: string): void {
    this.port.remember?.set(name);
    this.port.remember?.setLastRoom(code);
    this.stage = { kind: 'connecting' };
    this.status = 'connecting';
    this.link = this.port.connect({
      baseUrl: this.port.baseUrl,
      code,
      name,
      onRoom: (view) => this.seated(view),
      onStatus: (status, detail) => this.moved(status, detail),
      onError: (errorCode, detail) => this.refused(errorCode, detail),
    });
    this.port.redraw();
  }

  private seated(view: RoomView): void {
    const dealt = this.room?.round === null && view.round !== null;
    this.room = view;
    this.heardAt = this.port.now?.() ?? Date.now();
    // A fresh deal clears whatever was half-chosen in the last round, so a
    // suspect picked two rounds ago cannot arrive pre-selected.
    if (dealt) {
      this.draft = { ...this.draft, cardLooked: false, cardKept: false, pickedSuspect: null };
    }
    if (this.stage.kind === 'connecting') this.stage = { kind: 'in' };
    // A deal closes the rules under whoever was reading them, because they no
    // longer apply to anything that can be changed.
    if (dealt && this.stage.kind === 'rules') this.stage = { kind: 'in' };
    this.port.redraw();
  }

  private moved(status: Status, detail?: string): void {
    this.status = status;
    if (status === 'closed' && this.stage.kind === 'join') {
      // A refusal arrives as an error and *then* as a close, because a fatal
      // one shuts the socket. The error has already put the player back at the
      // door with the reason beside the field that caused it, so this is the
      // same event arriving twice and not a second failure to report.
      this.port.redraw();
      return;
    }
    if (status === 'closed' && this.stage.kind !== 'gone') {
      // Only a refusal or a deliberate leave closes for good; a dropped socket
      // comes back as 'reconnecting'. So reaching here uninvited is terminal.
      this.stage = { kind: 'gone', why: detail ?? 'The connection to the room ended.' };
    }
    this.port.redraw();
  }

  private refused(code: string, detail?: string): void {
    const why = excuse(code, detail);
    if (this.stage.kind === 'connecting' || this.room === null) {
      // Refused on the way in: back to the door, with the reason beside the
      // field that caused it, rather than a dead end that needs a tap to leave.
      this.draft = { ...this.draft, error: why };
      this.stage = { kind: 'join' };
      this.link = null;
      // Whatever that room was, this device is not getting back into it, so
      // the next reload should not try again and fail the same way.
      this.port.remember?.setLastRoom(null);
    } else {
      this.draft = { ...this.draft, error: why };
    }
    this.port.redraw();
  }

  private fail(why: string): void {
    this.draft = { ...this.draft, error: why };
    this.stage = { kind: 'join' };
    this.port.redraw();
  }

  // ------------------------------------------------------------ in the room

  /**
   * Seconds left on the round's clock, now rather than when the room last
   * spoke.
   *
   * Without this the number only changed when something else happened, so a
   * five-minute lap sat on "300" and then jumped — which reads as a frozen
   * page, not a slow one. Re-synced by every frame, so it cannot drift far.
   */
  countdown(): number | null {
    const left = this.room?.round?.secondsLeft;
    if (left === null || left === undefined) return null;
    const gone = ((this.port.now?.() ?? Date.now()) - this.heardAt) / 1000;
    return Math.max(0, Math.round(left - gone));
  }

  /** Sends an intent, if there is anywhere to send it. */
  send(intent: Intent): void {
    this.link?.send(intent);
  }

  /**
   * Arms a removal, which a second tap confirms.
   *
   * Two taps because the rows are small, a phone is being passed around a
   * noisy room, and removing somebody cannot be undone from here — they have
   * to be sent the code again. `null` disarms.
   */
  arm(name: string | null): void {
    this.draft = { ...this.draft, kicking: name };
    this.port.redraw();
  }

  /**
   * Removes whoever is armed, and disarms.
   *
   * Resolves the name to a seat here rather than storing one, so a roster that
   * shifted between the two taps cannot send the wrong person out.
   */
  confirmKick(): void {
    const name = this.draft.kicking;
    this.draft = { ...this.draft, kicking: null };
    const target = this.room?.members.find((m) => m.name === name);
    if (target !== undefined) this.send({ t: 'kick', memberId: target.id });
    this.port.redraw();
  }

  /** Picks a suspect without casting: the ballot is confirmed separately. */
  pick(suspectId: number): void {
    this.draft = { ...this.draft, pickedSuspect: suspectId };
    this.port.redraw();
  }

  /** Casts the picked ballot. */
  castVote(): void {
    const picked = this.draft.pickedSuspect;
    if (picked === null) return;
    this.send({ t: 'vote', suspectId: picked });
    this.draft = { ...this.draft, pickedSuspect: null };
    this.port.redraw();
  }

  /**
   * Notes that the card has been seen, without redrawing.
   *
   * No redraw on purpose: the turn is a CSS transform the page has already
   * applied to the element under the finger, and re-rendering would replace
   * that element mid-animation and drop the card back down.
   */
  /**
   * Records which way the card is facing, without redrawing.
   *
   * The turn is an animation on an element the finger is on, and `render()`
   * replaces it wholesale — so the state is written here and the DOM is turned
   * in place, exactly as the held card does it. Any later render for another
   * reason then draws the card the way it is already lying.
   */
  setCard(up: boolean): void {
    this.draft = { ...this.draft, cardKept: up, cardLooked: this.draft.cardLooked || up };
  }

  noteLooked(): void {
    this.draft = { ...this.draft, cardLooked: true };
  }

  /** Latches the card up, or puts it back down. Needs the full render. */
  toggleKept(): void {
    const kept = !this.draft.cardKept;
    this.draft = { ...this.draft, cardKept: kept, cardLooked: this.draft.cardLooked || kept };
    this.port.redraw();
  }

  /** Drops a latched card, for a lost window or a backgrounded tab. */
  dropKept(): void {
    if (!this.draft.cardKept) return;
    this.draft = { ...this.draft, cardKept: false };
    this.port.redraw();
  }

  /** Confirms the card has been read, which is what ends the reveal. */
  confirmCard(): void {
    if (!this.draft.cardLooked) return;
    this.send({ t: 'seen' });
    this.draft = { ...this.draft, cardKept: false, cardLooked: false };
    this.port.redraw();
  }

  /** Opens the rules, which only the host may change and only before a deal. */
  openRules(): void {
    if (this.room?.you.isHost !== true || this.room.round !== null) return;
    this.stage = { kind: 'rules' };
    this.port.redraw();
  }

  /** Back to the lobby from the rules. */
  toLobby(): void {
    if (this.stage.kind === 'rules') this.stage = { kind: 'in' };
    this.port.redraw();
  }

  askToLeave(): void {
    this.stage = { kind: 'leaving' };
    this.port.redraw();
  }

  stay(): void {
    if (this.stage.kind === 'leaving') this.stage = { kind: 'in' };
    this.port.redraw();
  }

  /** Leaves for good: the seat closes up and the token is forgotten. */
  leave(): void {
    this.link?.leave();
    this.port.remember?.setLastRoom(null);
    this.link = null;
    this.room = null;
    this.status = 'closed';
    this.stage = { kind: 'join' };
    this.draft = blankDraft(this.draft.name);
    this.port.redraw();
  }

  /** Drops the socket without leaving, for when the page itself is going. */
  detach(): void {
    this.link?.close();
    this.link = null;
  }
}
