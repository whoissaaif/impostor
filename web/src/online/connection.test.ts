import { beforeEach, describe, expect, it } from 'vitest';
import type { Intent, Message, RoomView } from '@impostor/shared/protocol';
import { PROTOCOL_VERSION } from '@impostor/shared/protocol';
import { seeded } from '@impostor/shared/game/model';
import {
  backoffMs,
  connect,
  type Connection,
  type Status,
  type TokenStore,
  type WebSocketLike,
} from './connection';

/**
 * The reconnect policy, driven by a fake socket and a fake clock.
 *
 * This is the part of an online game that only breaks on a train, so it is the
 * part that most needs testing somewhere other than on a train. Nothing here
 * touches the network: the socket is injected, and so is the delay.
 */

class FakeSocket implements WebSocketLike {
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  readonly sent: Intent[] = [];
  closed = false;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Intent);
  }
  close(): void {
    this.closed = true;
  }

  /** The room answers. */
  deliver(msg: Message): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  /** The socket goes away, the way a tunnel does. */
  drop(): void {
    this.onclose?.();
  }

  last(): Intent | undefined {
    return this.sent.at(-1);
  }
}

const memoryStore = (): TokenStore & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    map,
    get: (k) => map.get(k) ?? null,
    set: (k, v) => void map.set(k, v),
    clear: (k) => void map.delete(k),
  };
};

const aView = (over: Partial<RoomView> = {}): RoomView => ({
  code: 'ABCD',
  lastResult: null,
    chat: [],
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
  round: null,
  problems: [],
  ...over,
});

class Harness {
  readonly sockets: FakeSocket[] = [];
  readonly statuses: Status[] = [];
  readonly views: RoomView[] = [];
  readonly errors: { code: string; detail?: string }[] = [];
  readonly waits: number[] = [];
  private pending: (() => void)[] = [];
  readonly store = memoryStore();
  conn!: Connection;

  start(over: { code?: string; name?: string } = {}): Connection {
    this.conn = connect({
      baseUrl: 'https://room.example.workers.dev',
      code: over.code ?? 'ABCD',
      name: over.name ?? 'Aisha',
      store: this.store,
      open: () => {
        const s = new FakeSocket();
        this.sockets.push(s);
        return s;
      },
      delay: (ms, run) => {
        this.waits.push(ms);
        this.pending.push(run);
      },
      onRoom: (v) => void this.views.push(v),
      onStatus: (s) => {
        this.statuses.push(s);
      },
      onError: (code, detail) => void this.errors.push({ code, detail }),
    });
    return this.conn;
  }

  /** The newest socket, which is the live one. */
  get sock(): FakeSocket {
    const s = this.sockets.at(-1);
    if (!s) throw new Error('No socket was opened');
    return s;
  }

  /** Lets the backoff elapse. */
  tick(): void {
    const due = this.pending;
    this.pending = [];
    for (const run of due) run();
  }

  /** Open, join, and be seated. */
  settle(token = 'tok-1'): void {
    this.sock.onopen?.();
    this.sock.deliver({ t: 'joined', you: 0, token, code: 'ABCD', version: PROTOCOL_VERSION });
    this.sock.deliver({ t: 'room', v: aView(), rev: 1 });
  }
}

let h: Harness;
beforeEach(() => {
  h = new Harness();
});

describe('joining', () => {
  it('sends a join with no token the first time', () => {
    h.start();
    h.sock.onopen?.();
    expect(h.sock.last()).toEqual({ t: 'join', code: 'ABCD', name: 'Aisha' });
    expect(h.statuses).toEqual(['connecting', 'joining']);
  });

  it('keeps the token it is given and reports the room', () => {
    h.start();
    h.settle();
    expect(h.store.map.get('impostor.room.ABCD.token')).toBe('tok-1');
    expect(h.conn.status).toBe('joined');
    expect(h.conn.view?.code).toBe('ABCD');
    expect(h.views).toHaveLength(1);
  });

  it('offers the stored token on a later visit, so the seat comes back', () => {
    h.store.map.set('impostor.room.ABCD.token', 'tok-9');
    h.start();
    h.sock.onopen?.();
    expect(h.sock.last()).toEqual({ t: 'join', code: 'ABCD', name: 'Aisha', token: 'tok-9' });
  });

  it('refuses a code that cannot name a room without opening a socket', () => {
    h.start({ code: 'AB' });
    expect(h.sockets).toHaveLength(0);
    expect(h.errors[0]).toMatchObject({ code: 'NO_SUCH_ROOM' });
    expect(h.conn.status).toBe('closed');
  });

  it('tidies the code on the way to the room', () => {
    h.start({ code: ' ab-cd ' });
    h.sock.onopen?.();
    expect(h.sock.last()).toMatchObject({ code: 'ABCD' });
  });
});

describe('coming back', () => {
  it('reopens after a drop, and offers the token it kept', () => {
    h.start();
    h.settle();
    h.sock.drop();
    expect(h.conn.status).toBe('reconnecting');

    h.tick();
    expect(h.sockets).toHaveLength(2);
    h.sock.onopen?.();
    expect(h.sock.last()).toEqual({ t: 'join', code: 'ABCD', name: 'Aisha', token: 'tok-1' });
  });

  it('backs off further each time, and never gives up', () => {
    h.start();
    h.settle();
    for (let i = 0; i < 6; i++) {
      h.sock.drop();
      h.tick();
    }
    expect(h.sockets).toHaveLength(7);
    // Growing, then capped: twenty phones coming off one dropped wifi should
    // not all arrive at the same instant.
    expect(h.waits).toHaveLength(6);
    expect(h.waits.at(-1)!).toBeLessThanOrEqual(8000);
    expect(h.waits.at(-1)!).toBeGreaterThan(h.waits[0]!);
  });

  it('resets the backoff once a socket opens', () => {
    h.start();
    h.settle();
    h.sock.drop();
    h.tick();
    h.sock.onopen?.();
    h.sock.drop();
    h.tick();
    expect(h.waits[1]).toBeLessThan(2000);
  });

  it('ignores a socket that dies after it was already replaced', () => {
    h.start();
    h.settle();
    const stale = h.sock;
    stale.drop();
    h.tick();
    const fresh = h.sock;
    stale.drop(); // a late event from the old socket
    expect(h.sockets).toHaveLength(2);
    expect(h.sock).toBe(fresh);
  });

  it('treats an error on the socket the same as a close', () => {
    h.start();
    h.settle();
    h.sock.onerror?.();
    expect(h.conn.status).toBe('reconnecting');
  });
});

describe('frames from the room', () => {
  it('drops a view that arrived out of order', () => {
    h.start();
    h.settle();
    h.sock.deliver({ t: 'room', v: aView({ roundNumber: 5 }), rev: 3 });
    h.sock.deliver({ t: 'room', v: aView({ roundNumber: 99 }), rev: 2 });
    expect(h.conn.view?.roundNumber).toBe(5);
    expect(h.views).toHaveLength(2);
  });

  it('answers a ping, so an idle room knows it is still there', () => {
    h.start();
    h.settle();
    h.sock.deliver({ t: 'ping' });
    expect(h.sock.last()).toEqual({ t: 'pong' });
  });

  it('survives a frame that is not JSON, or not a message', () => {
    h.start();
    h.settle();
    expect(() => h.sock.onmessage?.({ data: 'not json' })).not.toThrow();
    expect(() => h.sock.onmessage?.({ data: 42 })).not.toThrow();
    expect(h.conn.status).toBe('joined');
  });

  it('reports a refusal and keeps going when it is not fatal', () => {
    h.start();
    h.settle();
    h.sock.deliver({ t: 'error', code: 'NOT_HOST' });
    expect(h.errors.at(-1)).toMatchObject({ code: 'NOT_HOST' });
    expect(h.conn.status).toBe('joined');
  });

  it('stops for good on a refusal retrying cannot fix', () => {
    for (const code of ['NO_SUCH_ROOM', 'ROOM_FULL', 'VERSION'] as const) {
      const fresh = new Harness();
      fresh.start();
      fresh.settle();
      fresh.sock.deliver({ t: 'error', code });
      expect(fresh.conn.status).toBe('closed');
      fresh.tick();
      expect(fresh.sockets).toHaveLength(1);
    }
  });

  it('forgets the token when the name is the problem', () => {
    h.start();
    h.sock.onopen?.();
    h.sock.deliver({ t: 'error', code: 'NAME_TAKEN' });
    // Retrying with the same token and the same name would fail the same way;
    // the person has to pick another name, which is a fresh join.
    expect(h.store.map.has('impostor.room.ABCD.token')).toBe(false);
    expect(h.conn.status).toBe('closed');
  });
});

describe('sending', () => {
  it('passes an intent straight through once seated', () => {
    h.start();
    h.settle();
    h.conn.send({ t: 'ready', ready: true });
    expect(h.sock.last()).toEqual({ t: 'ready', ready: true });
  });

  it('drops an intent sent while away rather than queueing it', () => {
    h.start();
    h.settle();
    h.sock.drop();
    h.conn.send({ t: 'ready', ready: true });
    h.tick();
    h.sock.onopen?.();
    // A move made against a state the room has moved past is worse than a move
    // that did not happen, and the next view is the whole truth anyway.
    expect(h.sock.sent.filter((i) => i.t === 'ready')).toHaveLength(0);
  });

  it('says goodbye and forgets the seat when leaving for good', () => {
    h.start();
    h.settle();
    h.conn.leave();
    expect(h.sock.sent.at(-1)).toEqual({ t: 'leave' });
    expect(h.store.map.has('impostor.room.ABCD.token')).toBe(false);
    expect(h.sock.closed).toBe(true);
    expect(h.conn.status).toBe('closed');
  });

  it('keeps the seat when the page merely closes the socket', () => {
    h.start();
    h.settle();
    h.conn.close();
    expect(h.sock.sent.filter((i) => i.t === 'leave')).toHaveLength(0);
    expect(h.store.map.get('impostor.room.ABCD.token')).toBe('tok-1');
  });

  it('does not reconnect after it has been closed', () => {
    h.start();
    h.settle();
    h.conn.close();
    h.tick();
    expect(h.sockets).toHaveLength(1);
  });
});

describe('the backoff', () => {
  it('grows, caps at eight seconds, and is jittered', () => {
    const rng = seeded(5);
    expect(backoffMs(1, () => 1)).toBe(250);
    expect(backoffMs(1, () => 0)).toBe(175);
    expect(backoffMs(2, () => 1)).toBe(500);
    for (let a = 1; a < 20; a++) {
      const ms = backoffMs(a, rng);
      expect(ms).toBeGreaterThan(0);
      expect(ms).toBeLessThanOrEqual(8000);
    }
    // Still spread at the ceiling, which is the attempt that matters: by then
    // every phone on one dropped network has reached the same cap.
    const spread = new Set(Array.from({ length: 20 }, () => backoffMs(9, rng)));
    expect(spread.size).toBeGreaterThan(1);
    expect(Math.max(...spread)).toBeLessThanOrEqual(8000);
    expect(Math.min(...spread)).toBeGreaterThanOrEqual(5600);
  });
});

describe('a room that is not there', () => {
  it('gives up and says so, rather than reconnecting for ever', () => {
    const h = new Harness();
    const conn = h.start({ code: 'ZZZZ' });
    // The object refuses the upgrade for a code it has not claimed, so the
    // socket errors without ever opening.
    for (let i = 0; i < 3; i += 1) {
      h.sock.onerror?.();
      h.tick();
    }
    expect(h.errors.at(-1)).toMatchObject({ code: 'NO_SUCH_ROOM' });
    expect(conn.status).toBe('closed');
  });

  it('keeps trying for ever once it has seated us', () => {
    const h = new Harness();
    const conn = h.start();
    h.settle();
    for (let i = 0; i < 6; i += 1) {
      h.sock.onclose?.();
      h.tick();
    }
    // A phone in a tunnel comes out of the tunnel, and the seat is being held.
    expect(conn.status).not.toBe('closed');
    expect(h.errors).toEqual([]);
  });

  it('does not give up on a first connection that is merely slow', () => {
    const h = new Harness();
    const conn = h.start();
    h.sock.onerror?.();
    h.tick();
    h.sock.onerror?.();
    h.tick();
    // Two misses is a flaky network, not a missing room.
    expect(conn.status).toBe('reconnecting');
    expect(h.errors).toEqual([]);
  });
});

describe('a room speaking a different protocol', () => {
  it('says so and stops, rather than drawing a frame it cannot read', () => {
    const h = new Harness();
    const conn = h.start();
    h.sock.onopen?.();
    // The page and the room deploy separately, so after a release an open tab
    // can be older than the room. Crashing on a missing field is the failure
    // this replaces.
    h.sock.deliver({ t: 'joined', you: 0, token: 'tok-1', code: 'ABCD', version: 99 });
    expect(h.errors.at(-1)).toMatchObject({ code: 'VERSION' });
    expect(conn.status).toBe('closed');
  });

  it('lets the matching one through', () => {
    const h = new Harness();
    const conn = h.start();
    h.settle();
    expect(h.errors).toEqual([]);
    expect(conn.status).toBe('joined');
  });
});
