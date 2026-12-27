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
import type { Intent, RoomView } from '@impostor/shared/protocol';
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
});

/** What `play.ts` needs from the world, so a test can supply all of it. */
export interface PlayPort {
  /** Opens a room socket. Injected whole, so no test needs a network. */
  connect(options: ConnectionOptions): Connection;
  /** Asks the Worker for a fresh code. */
  createRoom(): Promise<string>;
  /** Called whenever the screen should be redrawn. */
  redraw(): void;
  /** Where the room lives. */
  readonly baseUrl: string;
  /** Remembers the player's name between visits. Nothing else is kept. */
  readonly remember?: {
    get(): string;
    set(name: string): void;
  };
}

/**
 * How a refusal from the room reads to the person it happened to.
 *
 * The codes are for this file; the sentences are for a player. A room that says
 * `ROOM_FULL` to somebody's face has told them nothing they can act on.
 */
const EXCUSES: Readonly<Record<string, string>> = {
  NO_ROOM: 'Nobody is in a room with that code. Check it and try again.',
  ROOM_FULL: 'That room is full.',
  BAD_NAME: 'That name will not do. Try a shorter one.',
  NAME_TAKEN: 'Somebody in that room is already using that name.',
  IN_ROUND: 'That room is in the middle of a round. Try again when it ends.',
  KICKED: 'The host removed you from the room.',
  BAD_FRAME: 'The room did not understand that. It may be running a newer version.',
};

const excuse = (code: string, detail?: string): string =>
  EXCUSES[code] ?? detail ?? 'Something went wrong in the room.';

export class Play {
  private stage: Stage = { kind: 'join' };
  private room: RoomView | null = null;
  private status: Status = 'closed';
  private draft: Draft;
  private link: Connection | null = null;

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

  private open(code: string, name: string): void {
    this.port.remember?.set(name);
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
    // A fresh deal clears whatever was half-chosen in the last round, so a
    // suspect picked two rounds ago cannot arrive pre-selected.
    if (dealt) {
      this.draft = { ...this.draft, cardLooked: false, cardKept: false, pickedSuspect: null };
    }
    if (this.stage.kind === 'connecting') this.stage = { kind: 'in' };
    this.port.redraw();
  }

  private moved(status: Status, detail?: string): void {
    this.status = status;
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

  /** Sends an intent, if there is anywhere to send it. */
  send(intent: Intent): void {
    this.link?.send(intent);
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
