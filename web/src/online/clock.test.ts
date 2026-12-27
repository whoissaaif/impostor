// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomView } from '@impostor/shared/protocol';
import { PROTOCOL_VERSION } from '@impostor/shared/protocol';

/**
 * The clock moves and the keyboard still works.
 *
 * Its own file because it needs fake timers from before `main.ts` is imported,
 * so the ticker it registers at load is one a test can advance. `app.test.ts`
 * runs on real timers and uses `vi.waitFor`, and the two do not mix.
 *
 * What this is for: a tick used to call the same full render a frame does, so
 * twice a second the whole document was replaced and the field being typed into
 * was destroyed with it. Nothing landed. It was reported from a real game as
 * "the input is getting unselected every second", which is exactly what it
 * looked like from the outside.
 */

const app = () => document.getElementById('app')!;
const page = () => (app().textContent ?? '').replace(/\s+/g, ' ').trim();
const clock = () => document.getElementById('clock');
const box = (id: string) => document.getElementById(id) as HTMLInputElement | null;

class FakeSocket {
  static opened: FakeSocket[] = [];
  readonly sent: string[] = [];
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
  close(): void {}
  say(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  seat(over: Partial<RoomView> = {}): void {
    this.say({ t: 'joined', you: 0, token: 'tok', code: 'WXYZ', version: PROTOCOL_VERSION });
    this.room(over);
  }
  room(over: Partial<RoomView> = {}): void {
    this.rev += 1;
    this.say({ t: 'room', rev: this.rev, v: aRoom(over) });
  }
}

const aRoom = (over: Partial<RoomView> = {}): RoomView => ({
  code: 'WXYZ',
  you: { id: 0, name: 'Aisha', isHost: true, ready: false },
  members: [
    { id: 0, name: 'Aisha', connected: true, ready: true, isHost: true },
    { id: 1, name: 'Ben', connected: true, ready: true, isHost: false },
    { id: 2, name: 'Carla', connected: true, ready: true, isHost: false },
  ],
  rules: {
    impostorCount: 1,
    clueLaps: 2,
    hintsForImpostors: true,
    impostorsKnowEachOther: false,
    lapTimerSeconds: 300,
    typedClues: true,
    discussionTimerSeconds: 120,
    categories: ['animals'],
  },
  scores: [],
  roundNumber: 1,
  lastResult: null,
  chat: [],
  round: null,
  problems: [],
  ...over,
});

/** A typed clue lap with this player on the queue. */
const myTurn = (over: Record<string, unknown> = {}) =>
  ({
    table: [
      { id: 0, name: 'Aisha', alive: true, connected: true, role: null },
      { id: 1, name: 'Ben', alive: true, connected: true, role: null },
      { id: 2, name: 'Carla', alive: true, connected: true, role: null },
    ],
    phase: { kind: 'clue', lap: 1, starterId: 0, tieBreak: false },
    secondsLeft: 30,
    roundNumber: 1,
    clues: [],
    speaking: 0,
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

const sock = (): FakeSocket => {
  const first = FakeSocket.opened[0];
  if (first === undefined) throw new Error('The page opened no socket');
  return first;
};

/** Runs the ticker, and the microtasks a frame leaves behind. */
async function seconds(n: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(n * 1000);
}

beforeEach(async () => {
  document.body.innerHTML = '<main id="app"></main>';
  localStorage.clear();
  FakeSocket.opened = [];
  vi.resetModules();
  // Before the import: `main.ts` registers its ticker at load, and only a fake
  // timer installed first can advance it.
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, status: 201, json: async () => ({ code: 'WXYZ' }) })),
  );
  await import('../main');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Hosts a room and gets seated, by clicking, as a player does. */
async function intoRoom(over: Partial<RoomView> = {}): Promise<void> {
  (app().querySelector('[data-act="online"]') as HTMLElement).click();
  const who = document.getElementById('who') as HTMLInputElement;
  who.value = 'Aisha';
  who.dispatchEvent(new Event('input', { bubbles: true }));
  (app().querySelector('[data-act="host"]') as HTMLElement).click();
  await vi.advanceTimersByTimeAsync(0);
  sock().onopen?.();
  sock().seat(over);
  await vi.advanceTimersByTimeAsync(0);
}

describe('the clue box survives the clock', () => {
  it('keeps the very element being typed into, second after second', async () => {
    await intoRoom();
    sock().room({ round: myTurn() });
    await vi.advanceTimersByTimeAsync(0);

    const field = box('clue');
    expect(field).not.toBeNull();
    field!.focus();
    field!.value = 'Tru';

    // The thing the player actually experienced: letters arriving over several
    // seconds. Identity of the node is the assertion, because a replaced input
    // is a blurred input however identical it looks.
    await seconds(3);
    expect(box('clue')).toBe(field);
    expect(document.activeElement).toBe(field);
    expect(field!.value).toBe('Tru');
  });

  it('still moves the clock while that is true', async () => {
    await intoRoom();
    sock().room({ round: myTurn({ secondsLeft: 30 }) });
    await vi.advanceTimersByTimeAsync(0);

    const before = clock()!.textContent;
    await seconds(4);
    const after = clock()!.textContent;
    expect(after).not.toBe(before);
    // Four seconds of a thirty-second turn, not a frozen number and not a jump.
    expect(page()).toContain('0:26');
  });

  it('turns the card red near the end, which is a class and not just digits', async () => {
    await intoRoom();
    sock().room({ round: myTurn({ secondsLeft: 8 }) });
    await vi.advanceTimersByTimeAsync(0);
    expect(clock()!.className).not.toContain('danger');

    await seconds(4);
    expect(clock()!.className).toContain('danger');
    // And the warning did not cost the player their half-typed word.
    expect(box('clue')).not.toBeNull();
  });

  it('leaves exactly one clock to patch', async () => {
    await intoRoom();
    sock().room({ round: myTurn() });
    await vi.advanceTimersByTimeAsync(0);
    expect(app().querySelectorAll('#clock')).toHaveLength(1);
  });
});

describe('the chat box survives it too', () => {
  const talking = () =>
    myTurn({ phase: { kind: 'discussion' }, secondsLeft: 120, speaking: null });

  it('keeps what was half-said through a minute of ticking', async () => {
    await intoRoom();
    sock().room({ round: talking() });
    await vi.advanceTimersByTimeAsync(0);

    const field = box('say');
    expect(field).not.toBeNull();
    field!.focus();
    field!.value = 'I think Ben is';

    await seconds(5);
    expect(box('say')).toBe(field);
    expect(document.activeElement).toBe(field);
    expect(field!.value).toBe('I think Ben is');
  });
});

describe('a frame from the room', () => {
  it('redraws, and hands back the clue with the caret where it was', async () => {
    await intoRoom();
    sock().room({ round: myTurn() });
    await vi.advanceTimersByTimeAsync(0);

    const field = box('clue');
    field!.focus();
    field!.value = 'Trunk';
    field!.setSelectionRange(2, 2);

    // Somebody else says something. A frame redraws the room wholesale, which
    // is right — the chat changed — and used to take the clue with it.
    sock().room({
      round: myTurn(),
      chat: [{ id: 1, playerId: 1, name: 'Ben', text: 'ready', channel: 'table' }],
    });
    await vi.advanceTimersByTimeAsync(0);

    const now = box('clue');
    expect(now).not.toBe(field); // genuinely a new element
    expect(now!.value).toBe('Trunk'); // with the word still in it
    expect(document.activeElement).toBe(now);
    expect(now!.selectionStart).toBe(2);
  });

  it('does not put text into a field the next screen happens to share', async () => {
    await intoRoom();
    sock().room({ round: myTurn() });
    await vi.advanceTimersByTimeAsync(0);
    box('clue')!.focus();
    box('clue')!.value = 'Trunk';

    // The lap ends while the word is still sitting there unsent. The vote has
    // no clue box, so there is nothing to restore it into.
    sock().room({ round: myTurn({ phase: { kind: 'vote', ballots: [] }, speaking: null }) });
    await vi.advanceTimersByTimeAsync(0);
    expect(box('clue')).toBeNull();
  });
});
