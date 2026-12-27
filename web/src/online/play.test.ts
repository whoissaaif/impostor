/**
 * A whole online game, played against a stubbed room.
 *
 * The point of `play.ts` having no DOM is this file: a test can join, be
 * refused, drop, come back and leave, all in plain Node. What it deliberately
 * does *not* test is whether the markup is right — `screens.test.ts` does that,
 * and conflating the two gives a suite that breaks on every wording change.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Intent, RoomView } from '@impostor/shared/protocol';
import type { Connection, ConnectionOptions, Status } from './connection';
import { Play, type PlayPort } from './play';

/** A room that says whatever a test tells it to. */
class FakeRoom implements Connection {
  readonly sent: Intent[] = [];
  left = false;
  closed = false;
  status: Status = 'connecting';
  view: RoomView | null = null;

  constructor(private readonly options: ConnectionOptions) {}

  get code(): string {
    return this.options.code;
  }

  get name(): string {
    return this.options.name;
  }

  send(intent: Intent): void {
    this.sent.push(intent);
  }

  leave(): void {
    this.left = true;
  }

  close(): void {
    this.closed = true;
  }

  /** Seats the member and hands back a view, as a real room would. */
  seat(over: Partial<RoomView> = {}): void {
    this.status = 'joined';
    this.view = aRoom(over);
    this.options.onStatus('joined');
    this.options.onRoom(this.view);
  }

  say(over: Partial<RoomView>): void {
    this.view = aRoom({ ...this.view, ...over });
    this.options.onRoom(this.view);
  }

  refuse(code: string, detail?: string): void {
    this.options.onError(code, detail);
  }

  moveTo(status: Status, detail?: string): void {
    this.status = status;
    this.options.onStatus(status, detail);
  }
}

const aRoom = (over: Partial<RoomView> = {}): RoomView => ({
  code: 'ABCD',
  you: { id: 0, name: 'Aisha', isHost: true, ready: false },
  members: [{ id: 0, name: 'Aisha', connected: true, ready: false, isHost: true }],
  rules: {
    impostorCount: 1,
    clueLaps: 2,
    hintsForImpostors: true,
    impostorsKnowEachOther: false,
    lapTimerSeconds: 300,
    typedClues: true,
    discussionTimerSeconds: null,
    categories: ['animals'],
  },
  scores: [],
  roundNumber: 0,
  lastResult: null,
    chat: [],
  round: null,
  problems: ['Needs at least 3 players'],
  ...over,
});

class Harness {
  readonly rooms: FakeRoom[] = [];
  readonly names: string[] = [];
  /** What a reload would find: the room this device was last in. */
  lastRoom: string | null = null;
  /** A clock a test can wind on, so a countdown needs no waiting. */
  clock = 1_000_000;
  draws = 0;
  codes = ['WXYZ'];
  failCreate = false;
  readonly play: Play;

  constructor() {
    const port: PlayPort = {
      baseUrl: 'https://room.test',
      connect: (options) => {
        const room = new FakeRoom(options);
        this.rooms.push(room);
        return room;
      },
      createRoom: async () => {
        if (this.failCreate) throw new Error('offline');
        return this.codes.shift() ?? 'ZZZZ';
      },
      redraw: () => void (this.draws += 1),
      now: () => this.clock,
      remember: {
        get: () => this.names.at(-1) ?? '',
        set: (n) => void this.names.push(n),
        lastRoom: () => this.lastRoom,
        setLastRoom: (code) => void (this.lastRoom = code),
      },
    };
    this.play = new Play(port);
  }

  /** The room this client is actually talking to. */
  get room(): FakeRoom {
    const room = this.rooms.at(-1);
    if (room === undefined) throw new Error('No room was opened');
    return room;
  }

  /** Types a name and a code, as somebody would. */
  fillIn(name: string, code?: string): void {
    this.play.type('name', name);
    if (code !== undefined) this.play.type('code', code);
  }
}

let h: Harness;
beforeEach(() => {
  h = new Harness();
});

describe('getting in', () => {
  it('starts at the door', () => {
    expect(h.play.state.stage.kind).toBe('join');
    expect(h.rooms).toHaveLength(0);
  });

  it('will not host without a name', async () => {
    await h.play.host();
    expect(h.rooms).toHaveLength(0);
    expect(h.play.state.stage.kind).toBe('join');
  });

  it('makes a room and joins it in one move', async () => {
    h.fillIn('Aisha');
    await h.play.host();
    expect(h.room.code).toBe('WXYZ');
    expect(h.room.name).toBe('Aisha');
    expect(h.play.state.stage.kind).toBe('connecting');
    h.room.seat();
    expect(h.play.state.stage.kind).toBe('in');
    expect(h.play.state.room?.code).toBe('ABCD');
  });

  it('joins one somebody else started', () => {
    h.fillIn('Ben', 'abcd');
    // Typed in lower case, with the shape fixed on the way in rather than
    // guessed at later.
    expect(h.play.state.draft.code).toBe('ABCD');
    h.play.join();
    expect(h.room.code).toBe('ABCD');
  });

  it('will not join without a code', () => {
    h.fillIn('Ben');
    h.play.join();
    expect(h.rooms).toHaveLength(0);
  });

  it('remembers the name and the room, so a reload can walk back in', () => {
    h.fillIn('Aisha', 'ABCD');
    h.play.join();
    expect(h.names).toEqual(['Aisha']);
    expect(h.lastRoom).toBe('ABCD');
  });

  it('comes back to the door when the room has no such code', () => {
    h.fillIn('Ben', 'ZZZZ');
    h.play.join();
    h.room.refuse('NO_SUCH_ROOM');
    const { stage, draft } = h.play.state;
    expect(stage.kind).toBe('join');
    // Said in words a player can act on, not in the room's own vocabulary.
    expect(draft.error).toContain('Check it');
    expect(draft.error).not.toContain('NO_SUCH_ROOM');
    expect(draft.code).toBe('ZZZZ');
  });

  it('says what went wrong when the room service is unreachable', async () => {
    h.failCreate = true;
    h.fillIn('Aisha');
    await h.play.host();
    expect(h.play.state.stage.kind).toBe('join');
    expect(h.play.state.draft.error).toContain('connection');
  });

  it('clears a stale complaint as soon as anything is retyped', () => {
    h.fillIn('Ben', 'ZZZZ');
    h.play.join();
    h.room.refuse('ROOM_FULL');
    expect(h.play.state.draft.error).not.toBeNull();
    h.play.type('code', 'ABCD');
    expect(h.play.state.draft.error).toBeNull();
  });
});

describe('in the lobby', () => {
  const seated = (over: Partial<RoomView> = {}): void => {
    h.fillIn('Aisha', 'ABCD');
    h.play.join();
    h.room.seat(over);
  };

  it('passes a tap straight through to the room', () => {
    seated();
    h.play.send({ t: 'ready', ready: true });
    expect(h.room.sent).toEqual([{ t: 'ready', ready: true }]);
  });

  it('follows the room rather than guessing ahead of it', () => {
    seated();
    expect(h.play.state.room?.you.ready).toBe(false);
    h.play.send({ t: 'ready', ready: true });
    // Still false: the room has not said otherwise, and a client that drew it
    // as true would flicker back when the room disagreed.
    expect(h.play.state.room?.you.ready).toBe(false);
    h.room.say({ you: { id: 0, name: 'Aisha', isHost: true, ready: true } });
    expect(h.play.state.room?.you.ready).toBe(true);
  });

  it('asks before leaving, and can be talked out of it', () => {
    seated();
    h.play.askToLeave();
    expect(h.play.state.stage.kind).toBe('leaving');
    h.play.stay();
    expect(h.play.state.stage.kind).toBe('in');
    expect(h.room.left).toBe(false);
  });

  it('leaves for good when asked twice', () => {
    seated();
    h.play.askToLeave();
    h.play.leave();
    expect(h.room.left).toBe(true);
    expect(h.play.state.stage.kind).toBe('join');
    expect(h.play.state.room).toBeNull();
    // The name survives, so rejoining is one tap rather than a re-introduction.
    expect(h.play.state.draft.name).toBe('Aisha');
  });
});

describe('losing the connection', () => {
  const seated = (): void => {
    h.fillIn('Aisha', 'ABCD');
    h.play.join();
    h.room.seat();
  };

  it('keeps the room on screen while coming back', () => {
    seated();
    h.room.moveTo('reconnecting');
    expect(h.play.state.status).toBe('reconnecting');
    // Still 'in', and the last view is still there: the seat is being held, and
    // throwing the screen away would read as having lost the game.
    expect(h.play.state.stage.kind).toBe('in');
    expect(h.play.state.room?.code).toBe('ABCD');
  });

  it('ends with a reason when it is not coming back', () => {
    seated();
    h.room.moveTo('closed', 'The host removed you from the room.');
    const { stage } = h.play.state;
    expect(stage.kind).toBe('gone');
    if (stage.kind !== 'gone') throw new Error('stage');
    expect(stage.why).toContain('removed you');
  });

  it('does not overwrite the reason it has already given', () => {
    seated();
    h.room.moveTo('closed', 'First reason.');
    h.room.moveTo('closed', 'Second reason.');
    const { stage } = h.play.state;
    if (stage.kind !== 'gone') throw new Error('stage');
    expect(stage.why).toBe('First reason.');
  });

  it('drops the socket without leaving when the page goes', () => {
    seated();
    h.play.detach();
    expect(h.room.closed).toBe(true);
    expect(h.room.left).toBe(false);
  });
});

describe('playing a round', () => {
  const dealt = (round: Partial<RoomView['round']> = {}): void => {
    h.fillIn('Aisha', 'ABCD');
    h.play.join();
    h.room.seat();
    h.room.say({
      roundNumber: 1,
      round: {
        table: [
          { id: 0, name: 'Aisha', alive: true, connected: true, role: null },
          { id: 1, name: 'Ben', alive: true, connected: true, role: null },
          { id: 2, name: 'Carla', alive: true, connected: true, role: null },
        ],
        phase: { kind: 'reveal', seenPlayerIds: [] },
        secondsLeft: 90,
        roundNumber: 1,
        clueLaps: 2,
        impostorCount: 1,
        votesHeld: 0,
        aliveInnocents: 2,
        aliveImpostors: 1,
        wrongVotesRemaining: 1,
        you: {
          id: 0,
          name: 'Aisha',
          role: 'INNOCENT',
          alive: true,
          word: 'Elephant',
          hint: null,
          partners: [],
        },
        youHaveVoted: false,
        ...round,
      } as RoomView['round'],
    });
  };

  it('turns the card over without telling the room', () => {
    dealt();
    h.play.toggleKept();
    expect(h.play.state.draft.cardKept).toBe(true);
    expect(h.play.state.draft.cardLooked).toBe(true);
    // Turning a card over is not a move. Only confirming it is.
    expect(h.room.sent).toEqual([]);
  });

  it('will not confirm a card nobody looked at', () => {
    dealt();
    h.play.confirmCard();
    // A card is handed over face down, so confirming without reading would
    // mark the player seen and skip them for the whole round.
    expect(h.room.sent).toEqual([]);
  });

  it('confirms a card that has been read', () => {
    dealt();
    h.play.noteLooked();
    h.play.confirmCard();
    expect(h.room.sent).toEqual([{ t: 'seen' }]);
    expect(h.play.state.draft.cardLooked).toBe(false);
  });

  it('picks a suspect privately, and casts only when told to', () => {
    dealt({ phase: { kind: 'vote', ballotsIn: 0, ballotsNeeded: 3 } });
    h.play.pick(2);
    expect(h.play.state.draft.pickedSuspect).toBe(2);
    expect(h.room.sent).toEqual([]);
    h.play.castVote();
    expect(h.room.sent).toEqual([{ t: 'vote', suspectId: 2 }]);
    // Cleared, so the next vote does not open pre-filled with the last answer.
    expect(h.play.state.draft.pickedSuspect).toBeNull();
  });

  it('casts nothing when nothing is picked', () => {
    dealt({ phase: { kind: 'vote', ballotsIn: 0, ballotsNeeded: 3 } });
    h.play.castVote();
    expect(h.room.sent).toEqual([]);
  });

  it('forgets last round’s half-made choices when a new one is dealt', () => {
    dealt({ phase: { kind: 'vote', ballotsIn: 0, ballotsNeeded: 3 } });
    h.play.pick(2);
    h.play.toggleKept();
    // Back to the lobby, then dealt again.
    h.room.say({ round: null, lastResult: null });
    dealt();
    const { draft } = h.play.state;
    expect(draft.pickedSuspect).toBeNull();
    expect(draft.cardKept).toBe(false);
    expect(draft.cardLooked).toBe(false);
  });

  it('shows the round the room describes, and nothing it does not', () => {
    dealt();
    const round = h.play.state.room!.round!;
    expect(round.you.word).toBe('Elephant');
    // The table is in the view; who is what is not, until somebody is out.
    expect(round.table.every((p) => p.role === null)).toBe(true);
  });
});

describe('a refusal that also shuts the socket', () => {
  it('keeps the reason, rather than the close overwriting it', () => {
    h.fillIn('Ben', 'ZZZZ');
    h.play.join();
    // This is the real order from the room: a fatal refusal is an error frame
    // and then a close. The close used to replace "check the code" with "the
    // connection ended", which tells the player nothing they can act on.
    h.room.refuse('NO_SUCH_ROOM');
    h.room.moveTo('closed');
    const { stage, draft } = h.play.state;
    expect(stage.kind).toBe('join');
    expect(draft.error).toContain('Check it');
  });

  it('still ends properly when the close is the whole story', () => {
    h.fillIn('Aisha', 'ABCD');
    h.play.join();
    h.room.seat();
    h.room.moveTo('closed', 'The host removed you.');
    expect(h.play.state.stage.kind).toBe('gone');
  });
});

describe('coming back after a reload', () => {
  it('walks straight back into the room it was in', () => {
    h.lastRoom = 'ABCD';
    h.names.push('Aisha');
    const back = new Play({
      baseUrl: 'https://room.test',
      connect: (options) => {
        const room = new FakeRoom(options);
        h.rooms.push(room);
        return room;
      },
      createRoom: async () => 'ZZZZ',
      redraw: () => void (h.draws += 1),
      remember: {
        get: () => 'Aisha',
        set: () => {},
        lastRoom: () => h.lastRoom,
        setLastRoom: (code) => void (h.lastRoom = code),
      },
    });
    expect(back.resume()).toBe(true);
    expect(h.room.code).toBe('ABCD');
    expect(h.room.name).toBe('Aisha');
    // The connection sends the stored token, so the room gives the seat back.
    expect(back.state.stage.kind).toBe('connecting');
  });

  it('does nothing when this device was never in a room', () => {
    expect(h.play.resume()).toBe(false);
    expect(h.rooms).toHaveLength(0);
  });

  it('forgets the room when the player leaves for good', () => {
    h.fillIn('Aisha', 'ABCD');
    h.play.join();
    h.room.seat();
    expect(h.lastRoom).toBe('ABCD');
    h.play.leave();
    // Leaving is not a reload. A later visit should get the menu.
    expect(h.lastRoom).toBeNull();
  });

  it('forgets a room it has just been refused from', () => {
    h.fillIn('Ben', 'ZZZZ');
    h.play.join();
    h.room.refuse('NO_SUCH_ROOM');
    // Otherwise every reload retries a room that is not there.
    expect(h.lastRoom).toBeNull();
  });
});

describe('the clock on screen', () => {
  const dealtWith = (secondsLeft: number | null): void => {
    h.fillIn('Aisha', 'ABCD');
    h.play.join();
    h.room.seat();
    h.room.say({
      roundNumber: 1,
      round: {
        table: [{ id: 0, name: 'Aisha', alive: true, connected: true, role: null }],
        phase: { kind: 'clue', lap: 1, starterId: 0, tieBreak: false },
        secondsLeft,
        roundNumber: 1,
        clueLaps: 2,
        impostorCount: 1,
        votesHeld: 0,
        aliveInnocents: 1,
        aliveImpostors: 0,
        wrongVotesRemaining: 1,
        you: {
          id: 0,
          name: 'Aisha',
          role: 'INNOCENT',
          alive: true,
          word: 'Elephant',
          hint: null,
          partners: [],
        },
        youHaveVoted: false,
      } as never,
    });
  };

  it('counts down between one word from the room and the next', () => {
    dealtWith(300);
    expect(h.play.countdown()).toBe(300);
    h.clock += 7_000;
    // The room has said nothing in those seven seconds. The number still has
    // to move, or the page reads as frozen rather than slow.
    expect(h.play.countdown()).toBe(293);
  });

  it('re-syncs to whatever the room says next', () => {
    dealtWith(300);
    h.clock += 30_000;
    expect(h.play.countdown()).toBe(270);
    h.room.say({ roundNumber: 1, round: { ...h.play.state.room!.round!, secondsLeft: 120 } });
    // The room is the authority; the local count is only what fills the gaps.
    expect(h.play.countdown()).toBe(120);
  });

  it('never counts past zero', () => {
    dealtWith(5);
    h.clock += 60_000;
    expect(h.play.countdown()).toBe(0);
  });

  it('stays silent on a phase with no clock', () => {
    dealtWith(null);
    h.clock += 10_000;
    expect(h.play.countdown()).toBeNull();
  });
});
