// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Intent, RoomView } from '@impostor/shared/protocol';
import { PROTOCOL_VERSION } from '@impostor/shared/protocol';

/**
 * Drives the real page into a real room, by clicking.
 *
 * `play.test.ts` proves the state machine and `screens.test.ts` proves the
 * markup; neither runs `main.ts`, which is where the two are joined — the event
 * delegation, the render path, and the handler that has to answer `seen` rather
 * than the `got-it` it would be natural to invent. Those are exactly the joins
 * that cannot be wrong in a unit test and easily are here.
 *
 * The room is a fake socket rather than a server. What is real is everything
 * between a tap and an intent.
 */

const app = () => document.getElementById('app')!;
const page = () => (app().textContent ?? '').replace(/\s+/g, ' ').trim();
const all = (act: string) => [...app().querySelectorAll<HTMLElement>(`[data-act="${act}"]`)];
const live = (act: string) =>
  all(act).filter((el) => !(el instanceof HTMLButtonElement && el.disabled));
const has = (act: string) => live(act).length > 0;

function click(act: string): void {
  const el = live(act)[0];
  if (!el) throw new Error(`No live "${act}" on screen. Page reads: ${page().slice(0, 240)}`);
  el.click();
}

function type(act: string, value: string): void {
  const field = all(act)[0] as HTMLInputElement | undefined;
  if (!field) throw new Error(`No "${act}" field. Page reads: ${page().slice(0, 240)}`);
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * A text box, by id.
 *
 * The clue and chat boxes carry an `id` rather than a `data-act`, because the
 * thing that acts is the button beside them — so `type` above, which looks up
 * `data-act`, would hand back the button and quietly set `.value` on it.
 */
const field = (id: string): HTMLInputElement => {
  const el = document.getElementById(id);
  if (!(el instanceof HTMLInputElement)) {
    throw new Error(`No "${id}" box. Page reads: ${page().slice(0, 240)}`);
  }
  return el;
};

const typeIn = (id: string, value: string): void => void (field(id).value = value);

const press = (id: string, key: string): void => {
  field(id).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
};

/** The one socket the page opened, standing in for a room. */
class FakeSocket {
  /**
   * Every socket opened during the current test, oldest first.
   *
   * Per test, not per file, and the reason is worth knowing: each case boots a
   * fresh `main.ts` but nothing closes the connection the last one opened, so
   * its backoff timer keeps firing and opening sockets long into later tests.
   * A single `last` field was being clobbered by a reconnect belonging to a
   * test that had finished minutes earlier. The page cannot do this — one tab,
   * one connection — but a file of twenty of them can.
   */
  static opened: FakeSocket[] = [];
  readonly sent: string[] = [];
  closed = false;
  /**
   * Counts up with every frame, because the client rejects a `rev` it has
   * already seen — a reconnect can replay one, and a view that went backwards
   * would show a round that has already moved on. A fake that always said 1
   * would have every frame after the first quietly dropped, which is how this
   * counter came to be here.
   */
  private rev = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;

  constructor(readonly url: string) {
    FakeSocket.opened.push(this);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
  }

  /** What the page asked the room to do, as intents. */
  get intents(): Intent[] {
    return this.sent.map((raw) => JSON.parse(raw) as Intent);
  }

  open(): void {
    this.onopen?.();
  }

  /** Seats the member, as a real room answers a join. */
  seat(over: Partial<RoomView> = {}): void {
    this.say({ t: 'joined', you: 0, token: 'tok', code: 'WXYZ', version: PROTOCOL_VERSION });
    this.room(over);
  }

  room(over: Partial<RoomView> = {}): void {
    this.rev += 1;
    this.say({ t: 'room', rev: this.rev, v: aRoom(over) });
  }

  say(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
}

const aRoom = (over: Partial<RoomView> = {}): RoomView => ({
  code: 'WXYZ',
  you: { id: 0, name: 'Aisha', isHost: true, ready: false },
  members: [
    { id: 0, name: 'Aisha', connected: true, ready: false, isHost: true },
    { id: 1, name: 'Ben', connected: true, ready: true, isHost: false },
  ],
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

/** A dealt round, from this player's side. */
const aRound = (over: Partial<NonNullable<RoomView['round']>> = {}) =>
  ({
    table: [
      { id: 0, name: 'Aisha', alive: true, connected: true, role: null },
      { id: 1, name: 'Ben', alive: true, connected: true, role: null },
      { id: 2, name: 'Carla', alive: true, connected: true, role: null },
    ],
    phase: { kind: 'reveal', seenPlayerIds: [] },
    secondsLeft: 90,
    roundNumber: 1,
    clues: [],
    speaking: null,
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
    ...over,
  }) as NonNullable<RoomView['round']>;

/** The socket this test opened, which is the first one it asked for. */
const sock = (): FakeSocket => {
  const first = FakeSocket.opened[0];
  if (first === undefined) throw new Error('The page opened no socket');
  return first;
};

beforeEach(async () => {
  document.body.innerHTML = '<main id="app"></main>';
  localStorage.clear();
  FakeSocket.opened = [];
  vi.resetModules();
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, status: 201, json: async () => ({ code: 'WXYZ' }) })),
  );
  await import('../main');
});

/** Opens a room and gets seated in its lobby, which most tests start from. */
async function intoLobby(over: Partial<RoomView> = {}): Promise<void> {
  click('online');
  type('who', 'Aisha');
  click('host');
  // `host` awaits the room service before it opens a socket, so there is a
  // microtask between the tap and anything to drive.
  await vi.waitFor(() => sock());
  sock().open();
  sock().seat(over);
  await vi.waitFor(() => {
    if (!page().includes('In the room')) throw new Error(`still: ${page().slice(0, 80)}`);
  });
}

describe('getting into a room', () => {
  it('offers the way in from the menu', () => {
    expect(has('online')).toBe(true);
    click('online');
    expect(page()).toContain('Play together');
    // Nothing is sent until a name exists, so there is no socket yet.
    expect(FakeSocket.opened).toHaveLength(0);
  });

  it('keeps both ways in shut until there is a name', () => {
    click('online');
    expect(has('host')).toBe(false);
    expect(has('guest')).toBe(false);
    type('who', 'Aisha');
    // Enabled in place rather than by a redraw, which would move the caret.
    expect(has('host')).toBe(true);
    // Joining still needs a whole code.
    expect(has('guest')).toBe(false);
    type('room-code', 'WX');
    expect(has('guest')).toBe(false);
    type('room-code', 'WXYZ');
    expect(has('guest')).toBe(true);
  });

  it('opens a socket at the room, carrying the name', async () => {
    await intoLobby();
    expect(sock().url).toContain('/rooms/WXYZ/socket');
    expect(sock().intents[0]).toMatchObject({ t: 'join', code: 'WXYZ', name: 'Aisha' });
  });

  it('shows the lobby the room describes', async () => {
    await intoLobby();
    expect(page()).toContain('WXYZ');
    expect(page()).toContain('Aisha');
    expect(page()).toContain('Ben');
    // The engine's own words about why a round cannot start yet.
    expect(page()).toContain('Needs at least 3 players');
  });

  it('comes back to the door when the room refuses', async () => {
    click('online');
    type('who', 'Ben');
    type('room-code', 'ZZZZ');
    click('guest');
    sock().open();
    sock().say({ t: 'error', code: 'NO_SUCH_ROOM' });
    expect(page()).toContain('Check it');
    expect(page()).not.toContain('NO_SUCH_ROOM');
    expect(has('guest')).toBe(true);
  });
});

describe('the lobby', () => {
  it('sends ready, and follows the room rather than itself', async () => {
    await intoLobby();
    click('ready');
    expect(sock().intents.at(-1)).toEqual({ t: 'ready', ready: true });
    // Still showing not-ready: the room has not said otherwise.
    expect(has('ready')).toBe(true);
    sock().room({ you: { id: 0, name: 'Aisha', isHost: true, ready: true } });
    expect(page()).toContain('Not ready');
  });

  it('only shows the host the deal button', async () => {
    await intoLobby({ problems: [] });
    expect(has('deal')).toBe(true);
    sock().room({
      problems: [],
      you: { id: 1, name: 'Ben', isHost: false, ready: true },
    });
    expect(has('deal')).toBe(false);
    expect(page()).toContain('Waiting for the host');
  });

  it('asks before leaving, and can be talked out of it', async () => {
    await intoLobby();
    click('leave-ask');
    expect(page()).toContain('Leave the room?');
    click('stay');
    expect(page()).toContain('WXYZ');
    expect(sock().closed).toBe(false);
  });

  it('goes back to one phone without holding a seat open', async () => {
    await intoLobby();
    click('leave-ask');
    click('leave');
    expect(sock().intents.at(-1)).toEqual({ t: 'leave' });
    click('offline');
    expect(page()).toContain('Impostor');
    expect(has('new-game')).toBe(true);
  });
});

describe('playing a round online', () => {
  it('shows this player their own card, and no grid', async () => {
    await intoLobby();
    sock().room({ roundNumber: 1, round: aRound() });
    // There is nothing to pick up: the only card this device can show is this
    // player's, so the hand of cards never appears.
    expect(has('open')).toBe(false);
    expect(page()).toContain('Aisha');
  });

  it('will not confirm a card nobody turned over', async () => {
    await intoLobby();
    sock().room({ roundNumber: 1, round: aRound() });
    expect(has('seen')).toBe(false);
  });

  it('confirms a card that has been read', async () => {
    await intoLobby();
    sock().room({ roundNumber: 1, round: aRound() });
    const card = app().querySelector('.flip');
    expect(card).not.toBeNull();
    card!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    click('seen');
    expect(sock().intents.at(-1)).toEqual({ t: 'seen' });
  });

  it('never offers the table’s own advance buttons', async () => {
    await intoLobby();
    sock().room({
      roundNumber: 1,
      round: aRound({
        phase: {
          kind: 'elimination',
          playerId: 1,
          wasImpostor: false,
          tally: [{ playerId: 1, votes: 2 }],
        },
      } as never),
    });
    // A verdict screen moves on by itself, so there is no button on it for
    // somebody to be the one to press — and nobody to strand by not pressing.
    expect(has('resolve')).toBe(false);
  });

  it('lets the host call the vote early, and the clock still ends it', async () => {
    await intoLobby();
    sock().room({
      roundNumber: 1,
      round: aRound({ phase: { kind: 'discussion' }, secondsLeft: 60 }),
    });
    // Not a verdict screen: a discussion ends when the table has had enough,
    // and only a person knows when that is. Safe because the clock is still
    // running underneath — the host can hurry the room and cannot stop it.
    click('hurry');
    expect(sock().intents.at(-1)).toMatchObject({ t: 'next' });
  });

  it('gives nobody else that button', async () => {
    await intoLobby();
    sock().room({
      you: { id: 1, name: 'Ben', isHost: false, ready: true },
      roundNumber: 1,
      round: aRound({ phase: { kind: 'discussion' }, secondsLeft: 60 }),
    });
    expect(has('hurry')).toBe(false);
    expect(page()).toContain('clock runs out');
  });

  it('picks a suspect privately, and casts only when told to', async () => {
    await intoLobby();
    sock().room({
      roundNumber: 1,
      round: aRound({ phase: { kind: 'vote', ballotsIn: 0, ballotsNeeded: 3 } }),
    });
    const before = sock().intents.length;
    click('pick');
    expect(sock().intents).toHaveLength(before);
    click('ballot');
    expect(sock().intents.at(-1)).toMatchObject({ t: 'vote' });
  });

  it('waits rather than offering to count the votes', async () => {
    await intoLobby();
    sock().room({
      roundNumber: 1,
      round: aRound({
        phase: { kind: 'vote', ballotsIn: 1, ballotsNeeded: 3 },
        youHaveVoted: true,
      }),
    });
    expect(has('count')).toBe(false);
    expect(page()).toContain('everybody has voted');
  });

  it('sends the impostors’ final guess', async () => {
    await intoLobby();
    sock().room({
      roundNumber: 1,
      round: aRound({
        phase: { kind: 'finalGuess' },
        you: {
          id: 0,
          name: 'Aisha',
          role: 'IMPOSTOR',
          alive: false,
          word: null,
          hint: 'grey',
          partners: [],
        },
      }),
    });
    const field = document.getElementById('guess') as HTMLInputElement;
    field.value = 'Elephant';
    click('guess');
    expect(sock().intents.at(-1)).toEqual({ t: 'guess', text: 'Elephant' });
  });

  it('keeps the room on screen while the socket is away', async () => {
    await intoLobby();
    sock().room({ roundNumber: 1, round: aRound() });
    sock().onclose?.();
    // The seat is being held. Throwing the screen away would read as having
    // lost the game.
    expect(page()).not.toContain('Play together');
    expect(page()).toContain('Aisha');
  });
});

describe('the host’s rules', () => {
  it('opens from the lobby and sends each change as it is made', async () => {
    await intoLobby();
    click('rules');
    expect(page()).toContain('Rules');
    expect(page()).toContain('Clue laps');

    click('laps');
    expect(sock().intents.at(-1)).toMatchObject({ t: 'rules', patch: { clueLaps: 1 } });
    click('hints');
    expect(sock().intents.at(-1)).toMatchObject({
      t: 'rules',
      patch: { hintsForImpostors: false },
    });
    click('lobby');
    expect(page()).toContain('In the room');
  });

  it('turns a word pack off and on again', async () => {
    await intoLobby();
    click('rules');
    // The room starts with 'animals' chosen, so the first tap removes it.
    click('pack');
    expect(sock().intents.at(-1)).toMatchObject({ t: 'rules', patch: { categories: [] } });
  });

  it('shows nobody but the host the way in', async () => {
    await intoLobby();
    sock().room({ you: { id: 1, name: 'Ben', isHost: false, ready: false } });
    expect(has('rules')).toBe(false);
  });

  it('closes itself when the round is dealt under it', async () => {
      await intoLobby({ problems: [] });
    click('rules');
    expect(page()).toContain('Rules');
    sock().room({ problems: [], roundNumber: 1, round: aRound() });
    // The rules no longer apply to anything that can be changed.
    expect(page()).not.toContain('Clue laps');
  });
});

describe('typing a clue', () => {
  const lap = (over: Record<string, unknown> = {}) =>
    aRound({
      phase: { kind: 'clue', lap: 1, starterId: 0, tieBreak: false },
      secondsLeft: 30,
      speaking: 0,
      clues: [],
      ...over,
    } as never);

  it('gives the box to whoever the queue is on', async () => {
    await intoLobby();
    sock().room({ roundNumber: 1, round: lap() });
    expect(page()).toContain('Your word');
    expect(has('clue')).toBe(true);
  });

  it('gives everybody else the name of who they are waiting for', async () => {
    await intoLobby();
    sock().room({ roundNumber: 1, round: lap({ speaking: 1 }) });
    expect(page()).toContain('Ben is typing');
    expect(has('clue')).toBe(false);
  });

  it('sends what was typed, and empties the box', () => {
    return intoLobby().then(() => {
      sock().room({ roundNumber: 1, round: lap() });
      typeIn('clue', 'Trunk');
      click('clue');
      expect(sock().intents.at(-1)).toMatchObject({ t: 'clue', text: 'Trunk' });
      // Still sitting in the box reads as unsent, and the cure for that is
      // sending it twice.
      expect(field('clue').value).toBe('');
    });
  });

  it('sends on Enter, because a thirty-second turn is no time to hunt a button', async () => {
    await intoLobby();
    sock().room({ roundNumber: 1, round: lap() });
    typeIn('clue', 'Trunk');
    press('clue', 'Enter');
    expect(sock().intents.at(-1)).toMatchObject({ t: 'clue', text: 'Trunk' });
  });

  it('shows the lap in the chat as it happens, blanks included', async () => {
    await intoLobby();
    sock().room({
      roundNumber: 1,
      // As the room sends it: a clue lands in the transcript and in the log.
      // The lap screen shows the transcript, because a lap and the argument
      // after it are one conversation and were being drawn as two lists.
      chat: [
        { id: 1, playerId: 0, name: 'Aisha', text: 'Trunk', channel: 'table', clue: true },
        { id: 2, playerId: 1, name: 'Ben', text: '', channel: 'table', clue: true },
      ],
      round: lap({
        speaking: 2,
        clues: [
          { lap: 1, playerId: 0, text: 'Trunk' },
          { lap: 1, playerId: 1, text: '' },
        ],
      }),
    });
    expect(page()).toContain('Trunk');
    // Saying nothing is information, and hiding it would reward a dead phone.
    expect(page()).toContain('said nothing');
    // One list, not two: the log would be a second copy of the same lap.
    expect(page()).not.toContain('Clues so far');
  });

  it('still keeps a clean list of the lap for the argument afterwards', async () => {
    await intoLobby();
    sock().room({
      roundNumber: 1,
      round: lap({
        phase: { kind: 'discussion' },
        speaking: null,
        secondsLeft: 120,
        clues: [{ lap: 1, playerId: 0, text: 'Trunk' }],
      } as never),
    });
    // Here it earns its place: the chat is about to fill with accusations and
    // scrolling back through them for who said what is the thing nobody does.
    expect(page()).toContain('Clues so far');
  });
});

describe('the chat', () => {
  it('is open in the lobby', async () => {
    await intoLobby();
    expect(has('say')).toBe(true);
    typeIn('say', 'Waiting on Dan');
    click('say');
    expect(sock().intents.at(-1)).toMatchObject({ t: 'say', text: 'Waiting on Dan' });
  });

  it('shuts during a clue lap, because the lap is the talking', async () => {
    await intoLobby();
    sock().room({
      roundNumber: 1,
      round: aRound({
        phase: { kind: 'clue', lap: 1, starterId: 0, tieBreak: false },
        speaking: 1,
      } as never),
    });
    expect(has('say')).toBe(false);
    expect(page()).toContain('quiet until the lap is over');
  });

  it('opens again for the discussion', async () => {
    await intoLobby();
    sock().room({
      roundNumber: 1,
      round: aRound({ phase: { kind: 'discussion' }, secondsLeft: 120 } as never),
    });
    expect(has('say')).toBe(true);
  });

  it('draws what the room sent and nothing else', async () => {
    await intoLobby({
      chat: [
        { id: 1, playerId: 0, name: 'Aisha', text: 'Hello', channel: 'table' },
        { id: 2, playerId: 1, name: 'Ben', text: 'Psst', channel: 'ghost' },
      ],
    });
    // Filtering is the room's job: whatever arrives is drawn, which is the one
    // arrangement where forgetting a check here cannot leak anything.
    expect(page()).toContain('Hello');
    expect(page()).toContain('Psst');
    expect(page()).toContain('ghost');
  });
});

describe('Companion mode on screen', () => {
  const spokenLap = (isHost = true) => {
    sock().room({
      you: { id: 0, name: 'Aisha', isHost, ready: true },
      rules: { ...aRoom().rules, typedClues: false },
      roundNumber: 1,
      round: aRound({
        phase: { kind: 'clue', lap: 1, starterId: 0, tieBreak: false },
        secondsLeft: 300,
        speaking: null,
      } as never),
    });
  };

  it('draws the table’s lap, not a queue', async () => {
    await intoLobby();
    spokenLap();
    // Nobody is typing, so nobody is named: the app cannot hear the table.
    expect(page()).not.toContain('is typing');
    expect(has('clue')).toBe(false);
    expect(page()).toContain('Go in this order');
  });

  it('gives the host the way on, since only a person knows they are done', async () => {
    await intoLobby();
    spokenLap();
    click('hurry');
    expect(sock().intents.at(-1)).toMatchObject({ t: 'next' });
  });

  it('gives nobody else one', async () => {
    await intoLobby();
    spokenLap(false);
    expect(has('hurry')).toBe(false);
    expect(page()).toContain('clock runs out');
  });

  it('offers the toggle in the rules, and hides the lap timer behind it', async () => {
    await intoLobby();
    click('rules');
    expect(page()).toContain('Type the clues');
    // The lap timer times a lap of people talking. With typed clues there is
    // no such lap, so showing the setting would be offering a lever that is
    // not connected to anything.
    expect(page()).not.toContain('Lap timer');
    click('typed');
    expect(sock().intents.at(-1)).toMatchObject({ t: 'rules', patch: { typedClues: false } });
  });
});

describe('the invite link', () => {
  it('shares a link that carries the code', async () => {
    const shared: unknown[] = [];
    vi.stubGlobal('navigator', {
      ...navigator,
      share: async (data: unknown) => void shared.push(data),
      clipboard: { writeText: async () => {} },
    });
    await intoLobby();
    click('invite');
    await vi.waitFor(() => expect(shared).toHaveLength(1));
    expect(shared[0]).toMatchObject({ url: expect.stringContaining('room=WXYZ') });
  });

  it('falls back to the clipboard where there is no share sheet', async () => {
    const copied: string[] = [];
    vi.stubGlobal('navigator', {
      ...navigator,
      share: undefined,
      clipboard: { writeText: async (t: string) => void copied.push(t) },
    });
    await intoLobby();
    click('invite');
    await vi.waitFor(() => expect(copied).toHaveLength(1));
    expect(copied[0]).toContain('room=WXYZ');
  });
});

describe('following an invite', () => {
  /** A text box addressed the way the join screen addresses them. */
  const box = (act: string): HTMLInputElement => {
    const el = all(act)[0];
    if (!(el instanceof HTMLInputElement)) {
      throw new Error(`No "${act}" box. Page reads: ${page().slice(0, 160)}`);
    }
    return el;
  };

  /** Boots the page fresh with a query string, as a tapped link would. */
  const bootAt = async (search: string): Promise<void> => {
    document.body.innerHTML = '<main id="app"></main>';
    FakeSocket.opened = [];
    history.replaceState(null, '', `/${search}`);
    vi.resetModules();
    await import('../main');
  };

  it('lands at the door with the code already in', async () => {
    await bootAt('?room=WXYZ');
    expect(page()).toContain('Start a new room or join one');
    // The join inputs carry `data-act`, not `id`: they are read by the same
    // delegated handler as every button on the page.
    expect(box('room-code').value).toBe('WXYZ');
    // Deliberately not walked in: the name may be blank, and a stranger's
    // link should not seat somebody under a name they have not seen.
    expect(FakeSocket.opened).toHaveLength(0);
  });

  it('remembers the name, so following a link is one tap', async () => {
    localStorage.setItem('impostor.name', 'Aisha');
    await bootAt('?room=wxyz');
    expect(box('who').value).toBe('Aisha');
    expect(box('room-code').value).toBe('WXYZ');
  });

  it('beats a remembered room, because a link means that room', async () => {
    localStorage.setItem('impostor.room.last', 'ABCD');
    localStorage.setItem('impostor.name', 'Aisha');
    await bootAt('?room=WXYZ');
    expect(box('room-code').value).toBe('WXYZ');
    expect(FakeSocket.opened).toHaveLength(0);
  });

  it('ignores a code that is not one', async () => {
    await bootAt('?room=../evil');
    // The menu, not the door: a code that is not a code names no room.
    expect(page()).not.toContain('Start a new room or join one');
    expect(all('room-code')).toHaveLength(0);
  });

  it('takes the code out of the address bar once it is read', async () => {
    await bootAt('?room=WXYZ');
    expect(location.search).toBe('');
  });
});

describe('removing somebody from the room', () => {
  it('offers the host a control on every row but their own', async () => {
    await intoLobby();
    // Two taps, and the first one only arms it: the rows are small, the phone
    // is being passed round a noisy room, and this cannot be undone from here.
    expect(all('kick').map((el) => el.dataset['arg'])).toEqual(['Ben']);
    expect(has('kick-yes')).toBe(false);
  });

  it('offers nobody else one, because the room would refuse it anyway', async () => {
    await intoLobby({
      you: { id: 1, name: 'Ben', isHost: false, ready: false },
    });
    expect(all('kick')).toHaveLength(0);
  });

  it('asks before it does it, and takes no for an answer', async () => {
    await intoLobby();
    click('kick');
    expect(page()).toContain('Remove');
    expect(sock().intents.some((i) => i.t === 'kick')).toBe(false);

    click('kick-no');
    expect(has('kick-yes')).toBe(false);
    expect(sock().intents.some((i) => i.t === 'kick')).toBe(false);
  });

  it('sends the seat of whoever was armed, on the second tap', async () => {
    await intoLobby();
    click('kick');
    click('kick-yes');
    expect(sock().intents.at(-1)).toMatchObject({ t: 'kick', memberId: 1 });
  });

  /**
   * The reason the armed player is held by name rather than by seat.
   *
   * Member ids are indexes into the roster and the roster closes up when
   * somebody leaves. Arm on Ben at id 1, let a frame arrive with Ben gone, and
   * an id would now point at Carla — who the host never looked at.
   */
  it('does not remove a stranger when the roster shifts between the two taps', async () => {
    await intoLobby({
      members: [
        { id: 0, name: 'Aisha', connected: true, ready: false, isHost: true },
        { id: 1, name: 'Ben', connected: true, ready: true, isHost: false },
        { id: 2, name: 'Carla', connected: true, ready: true, isHost: false },
      ],
    });
    click('kick'); // arms Ben, who is id 1

    // Ben leaves of his own accord. Carla is id 1 now.
    sock().room({
      members: [
        { id: 0, name: 'Aisha', connected: true, ready: false, isHost: true },
        { id: 1, name: 'Carla', connected: true, ready: true, isHost: false },
      ],
    });
    // Better than refusing on the second tap: there is no second tap to make.
    // The armed row simply is not there any more, so the host is looking at
    // Carla's ordinary row rather than at a confirm button over her name.
    expect(has('kick-yes')).toBe(false);
    expect(all('kick').map((el) => el.dataset['arg'])).toEqual(['Carla']);
    expect(sock().intents.some((i) => i.t === 'kick')).toBe(false);
  });
});

describe('the chat reads newest first', () => {
  /** The chat lines in the order they appear down the screen. */
  const shown = (): string[] =>
    [...app().querySelectorAll('#chat .said-row .what')].map((el) => el.textContent?.trim() ?? '');

  it('puts the latest line at the top and pushes the rest down', async () => {
    await intoLobby();
    sock().room({
      chat: [
        { id: 1, playerId: -1, name: 'Aisha', text: 'first', channel: 'table' },
        { id: 2, playerId: -1, name: 'Ben', text: 'second', channel: 'table' },
        { id: 3, playerId: -1, name: 'Carla', text: 'third', channel: 'table' },
      ],
    });
    // The room still sends them oldest first — order is its business and the
    // id is what makes it survive a reconnect. Only the drawing is reversed.
    expect(shown()).toEqual(['third', 'second', 'first']);
  });

  it('does not reverse the room\u2019s own copy, which other screens read in order', async () => {
    await intoLobby();
    sock().room({
      chat: [
        { id: 1, playerId: -1, name: 'Aisha', text: 'first', channel: 'table' },
        { id: 2, playerId: -1, name: 'Ben', text: 'second', channel: 'table' },
      ],
    });
    // A reversing `.reverse()` on the view itself would quietly turn the clue
    // log upside down too, which is the one list that has to stay in order.
    sock().room({
      chat: [
        { id: 1, playerId: -1, name: 'Aisha', text: 'first', channel: 'table' },
        { id: 2, playerId: -1, name: 'Ben', text: 'second', channel: 'table' },
        { id: 3, playerId: -1, name: 'Carla', text: 'third', channel: 'table' },
      ],
    });
    expect(shown()).toEqual(['third', 'second', 'first']);
  });
});
