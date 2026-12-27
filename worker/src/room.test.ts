import { beforeEach, describe, expect, it } from 'vitest';
import { FINAL_GUESS_SECONDS, REVEAL_SECONDS, VERDICT_SECONDS } from './clock';
import type { Message, RoomView } from '@impostor/shared/protocol';
import {
  BURST,
  GRACE_MS,
  JOIN_BURST,
  MAX_PLAYERS,
  Room,
  blankRoom,
  cleanName,
  defaultRules,
  parseIntent,
  problemsOf,
  readRules,
  restore,
  settingsOf,
  type RoomPort,
  type RoomRecord,
  type Sock,
} from './room';

/**
 * The room, driven by scripted intents against a stub port.
 *
 * No sockets, no `workerd`, no `wrangler dev` — `room.ts` takes everything it
 * needs from the platform through `RoomPort`, so a test can be a plain Node
 * one. That is the same bargain `game/` makes with Android, and it buys the
 * same thing: the part most likely to be wrong is the part cheapest to drive.
 */

// ------------------------------------------------------------- the harness

class FakeSock implements Sock {
  /** This stub lasts, so it is its own key. See `Sock.key`. */
  get key(): object {
    return this;
  }
  token: string | null = null;
  readonly sent: Message[] = [];
  closed: { code: number; reason: string } | null = null;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Message);
  }
  close(code: number, reason: string): void {
    this.closed = { code, reason };
  }

  /** The last frame of a kind, which is what a client would be looking at. */
  last<K extends Message['t']>(kind: K): Extract<Message, { t: K }> | null {
    for (let i = this.sent.length - 1; i >= 0; i--) {
      const m = this.sent[i]!;
      if (m.t === kind) return m as Extract<Message, { t: K }>;
    }
    return null;
  }

  /** The device token the room issued, which a reconnect sends back. */
  get tokenGiven(): string {
    const seated = this.last('joined');
    if (!seated) throw new Error(`Never seated. Got: ${JSON.stringify(this.sent)}`);
    return seated.token;
  }

  view(): RoomView {
    const frame = this.last('room');
    if (!frame) throw new Error(`No room frame. Got: ${JSON.stringify(this.sent)}`);
    return frame.v;
  }

  errors(): string[] {
    return this.sent.filter((m) => m.t === 'error').map((m) => m.code);
  }
}

class Harness {
  readonly socks: FakeSock[] = [];
  readonly saves: RoomRecord[] = [];
  destroyed = false;
  clock = 1_000;
  private tokens = 0;
  /**
   * A deal needs randomness, and a test needs the same deal twice.
   *
   * Walks a fixed sequence rather than returning a constant: `deal` shuffles
   * with Fisher-Yates, and a constant 0.5 would pick the same index every time
   * and hand every round to the same seats.
   */
  private seed = 0;
  readonly room: Room;

  constructor(record?: RoomRecord) {
    const port: RoomPort = {
      sockets: () => this.socks,
      // Round-trips through structured clone, which is what Durable Object
      // storage does. The round holds `Map`s and `Set`s, and a stub that kept
      // the object by reference would pass happily while production lost them.
      save: (r) => void this.saves.push(structuredClone(r) as RoomRecord),
      destroy: () => void (this.destroyed = true),
      now: () => this.clock,
      newToken: () => `tok-${++this.tokens}`,
      buckets: new Map(),
      random: () => {
        this.seed = (this.seed * 1103515245 + 12345) % 2147483648;
        return this.seed / 2147483648;
      },
    };
    this.room = new Room(port, record ?? blankRoom('ABCD', this.clock));
  }

  /** A new socket, not yet identified. */
  open(): FakeSock {
    const sock = new FakeSock();
    this.socks.push(sock);
    return sock;
  }

  /**
   * Delivers one frame, through a wrapper built for that frame alone.
   *
   * Production does this: `index.ts` wraps the live WebSocket in a fresh
   * `HibernatedSock` for every message, because the object is evicted between
   * them. Handing the room the same stub each time let a rate limiter keyed
   * on the socket object pass every test here while doing nothing at all on
   * a real server. The stub now lies the way production does.
   */
  send(sock: FakeSock, intent: unknown): void {
    const perFrame: Sock = {
      key: sock.key,
      get token() {
        return sock.token;
      },
      set token(value: string | null) {
        sock.token = value;
      },
      send: (data) => sock.send(data),
      close: (code, reason) => sock.close(code, reason),
    };
    this.room.receive(perFrame, JSON.stringify(intent));
  }

  /** Joins, and says yes — which is what a round needs of everybody. */
  ready(name: string): FakeSock {
    const sock = this.join(name);
    this.send(sock, { t: 'ready', ready: true });
    return sock;
  }

  /**
   * Opens a socket and joins. Returns the socket.
   *
   * With a token, it is the same device coming back; without one, a new person.
   */
  join(name: string, token?: string): FakeSock {
    const sock = this.open();
    this.send(sock, {
      t: 'join',
      code: 'ABCD',
      name,
      ...(token === undefined ? {} : { token }),
    });
    return sock;
  }

  drop(sock: FakeSock): void {
    this.socks.splice(this.socks.indexOf(sock), 1);
    this.room.disconnect(sock);
  }

  get record(): RoomRecord {
    return this.room.state;
  }
}

let h: Harness;
beforeEach(() => {
  h = new Harness();
});

// ------------------------------------------------------------------ tests

describe('joining', () => {
  it('seats the first arrival and makes the room theirs', () => {
    const a = h.join('Aisha');
    const joined = a.last('joined')!;
    expect(joined).toMatchObject({ t: 'joined', you: 0, code: 'ABCD' });
    expect(joined.token).toBe('tok-1');
    expect(a.view().you).toMatchObject({ id: 0, name: 'Aisha', isHost: true, ready: false });
  });

  it('seats the next arrivals in order, and only the first is host', () => {
    h.join('Aisha');
    const b = h.join('Ben');
    const c = h.join('Carla');
    expect(c.view().members.map((m) => m.name)).toEqual(['Aisha', 'Ben', 'Carla']);
    expect(c.view().members.map((m) => m.isHost)).toEqual([true, false, false]);
    expect(b.view().you.id).toBe(1);
  });

  it('tells everybody already in the room that somebody arrived', () => {
    const a = h.join('Aisha');
    h.join('Ben');
    expect(a.view().members).toHaveLength(2);
  });

  it('tidies a typed name and refuses an empty one', () => {
    const a = h.join('  Aisha   the   First  ');
    expect(a.view().you.name).toBe('Aisha the First');
    const b = h.join('   ');
    expect(b.errors()).toContain('BAD_NAME');
    expect(h.record.members).toHaveLength(1);
  });

  it('refuses a name already in the room, whatever its case', () => {
    h.join('Aisha');
    const b = h.join('AISHA');
    expect(b.errors()).toContain('NAME_TAKEN');
    expect(h.record.members).toHaveLength(1);
  });

  it('refuses the twenty-first player', () => {
    for (let i = 0; i < MAX_PLAYERS; i++) h.join(`P${i}`);
    const late = h.join('Spare');
    expect(late.errors()).toContain('ROOM_FULL');
    expect(h.record.members).toHaveLength(MAX_PLAYERS);
  });

  it('refuses anything but join from a socket that has not joined', () => {
    const sock = h.open();
    h.send(sock, { t: 'ready', ready: true });
    expect(sock.errors()).toEqual(['NOT_JOINED']);
  });
});

describe('reconnecting', () => {
  it('gives a returning token its own seat back', () => {
    const a = h.join('Aisha');
    h.join('Ben');
    const token = a.last('joined')!.token;
    h.drop(a);

    const again = h.open();
    h.send(again, { t: 'join', code: 'ABCD', name: 'Aisha', token });
    expect(again.last('joined')).toMatchObject({ you: 0, token });
    expect(again.view().you).toMatchObject({ id: 0, name: 'Aisha' });
    expect(h.record.members).toHaveLength(2);
  });

  it('does not hand the room back to a host who dropped', () => {
    const a = h.join('Aisha');
    const b = h.join('Ben');
    const token = a.last('joined')!.token;
    h.drop(a);
    expect(b.view().you.isHost).toBe(true);

    const again = h.open();
    h.send(again, { t: 'join', code: 'ABCD', name: 'Aisha', token });
    // Deliberate. The room is never hostless, so migration is immediate; and it
    // is not reversed, because a flaky connection would otherwise shuffle the
    // powers back and forth under whoever was mid-action. Host powers are thin
    // enough that losing them costs nothing but the pacing buttons.
    expect(again.view().you.isHost).toBe(false);
    expect(again.view().members.find((m) => m.isHost)!.name).toBe('Ben');
  });

  it('does not seat a returning member twice', () => {
    const a = h.join('Aisha');
    const token = a.last('joined')!.token;
    h.drop(a);
    const again = h.open();
    h.send(again, { t: 'join', code: 'ABCD', name: 'Aisha', token });
    expect(h.record.members.map((m) => m.name)).toEqual(['Aisha']);
  });

  it('takes the seat over when the same token joins from a second tab', () => {
    const first = h.join('Aisha');
    const token = first.last('joined')!.token;
    const second = h.open();
    h.send(second, { t: 'join', code: 'ABCD', name: 'Aisha', token });
    // Two live sockets for one member means two reveal cards and no way to say
    // which one the person is reading.
    expect(first.closed).toMatchObject({ code: 4001 });
    expect(first.token).toBeNull();
    expect(second.token).toBe(token);
  });

  it('lets a rejoin correct a typo, but not steal a name', () => {
    const a = h.join('Aisah');
    const token = a.last('joined')!.token;
    h.join('Ben');
    const again = h.open();
    h.send(again, { t: 'join', code: 'ABCD', name: 'Aisha', token });
    expect(again.view().you.name).toBe('Aisha');

    const third = h.open();
    h.send(third, { t: 'join', code: 'ABCD', name: 'Ben', token });
    expect(third.errors()).toContain('NAME_TAKEN');
  });

  it('turns away a token the room no longer holds', () => {
    const a = h.join('Aisha');
    const token = a.last('joined')!.token;
    h.send(a, { t: 'leave' });

    const ghost = h.open();
    h.send(ghost, { t: 'join', code: 'ABCD', name: 'Aisha', token });
    // Not an error: an unknown token is simply a new member, which is what a
    // cleared browser looks like. What matters is it did not inherit a seat.
    expect(ghost.last('joined')!.token).not.toBe(token);
  });
});

describe('leaving and being removed', () => {
  it('closes the seats up when somebody leaves for good', () => {
    h.join('Aisha');
    const b = h.join('Ben');
    const c = h.join('Carla');
    h.send(b, { t: 'leave' });
    expect(c.view().members.map((m) => m.name)).toEqual(['Aisha', 'Carla']);
    expect(c.view().you.id).toBe(1);
    expect(b.closed).toMatchObject({ code: 1000 });
  });

  it('keeps a dropped member in the room, shown away', () => {
    const a = h.join('Aisha');
    const b = h.join('Ben');
    h.drop(b);
    // A phone that slept is not a player who left.
    expect(a.view().members.map((m) => m.connected)).toEqual([true, false]);
    expect(a.view().members).toHaveLength(2);
  });

  it('deletes a room once the last member leaves', () => {
    const a = h.join('Aisha');
    h.send(a, { t: 'leave' });
    expect(h.destroyed).toBe(true);
  });
});

describe('the host', () => {
  it('passes the room to the longest-connected member on a drop', () => {
    const a = h.join('Aisha');
    h.join('Ben');
    const c = h.join('Carla');
    h.drop(a);
    expect(c.view().members.map((m) => m.isHost)).toEqual([false, true, false]);
  });

  it('skips a member who is also away', () => {
    const a = h.join('Aisha');
    const b = h.join('Ben');
    const c = h.join('Carla');
    h.drop(b);
    h.drop(a);
    expect(c.view().members.find((m) => m.isHost)!.name).toBe('Carla');
  });

  it('keeps the room when a lone member drops, rather than nulling it', () => {
    // The bug this pins: `migrateHost` excluded the leaver and found nobody
    // else, so the host became null — and since only a brand-new member ever
    // claimed an empty seat, a lone player whose phone slept came back to a
    // room that could never be dealt in again.
    const a = h.join('Aisha');
    const token = a.last('joined')!.token;
    h.drop(a);
    expect(h.record.hostToken).toBe(token);

    const again = h.open();
    h.send(again, { t: 'join', code: 'ABCD', name: 'Aisha', token });
    expect(again.view().you.isHost).toBe(true);
  });

  it('still has a host after everybody drops at once', () => {
    const a = h.join('Aisha');
    const b = h.join('Ben');
    const c = h.join('Carla');
    h.drop(c);
    h.drop(b);
    h.drop(a);
    // Whoever holds it may be away, but somebody holds it.
    expect(h.record.hostToken).not.toBeNull();
    expect(h.record.members.some((m) => m.token === h.record.hostToken)).toBe(true);

    const back = h.open();
    h.send(back, { t: 'join', code: 'ABCD', name: 'Ben', token: b.last('joined')!.token });
    expect(back.view().members.filter((m) => m.isHost)).toHaveLength(1);
  });

  it('lets any join claim a room that somehow has no host', () => {
    const orphan: RoomRecord = {
      ...blankRoom('ABCD', 0),
      hostToken: null,
      members: [{ token: 't1', name: 'Aisha', ready: false }],
    };
    const revived = new Harness(orphan);
    const sock = revived.open();
    revived.send(sock, { t: 'join', code: 'ABCD', name: 'Aisha', token: 't1' });
    expect(sock.view().you.isHost).toBe(true);
  });

  it('gives the room away rather than keeping it with somebody who left', () => {
    const a = h.join('Aisha');
    h.join('Ben');
    h.send(a, { t: 'leave' });
    expect(h.record.hostToken).toBe('tok-2');
  });

  it('may remove somebody, and nobody else may', () => {
    const a = h.join('Aisha');
    const b = h.join('Ben');
    const c = h.join('Carla');

    h.send(b, { t: 'kick', memberId: 2 });
    expect(b.errors()).toContain('NOT_HOST');
    expect(h.record.members).toHaveLength(3);

    h.send(a, { t: 'kick', memberId: 2 });
    expect(h.record.members.map((m) => m.name)).toEqual(['Aisha', 'Ben']);
    expect(c.closed).toMatchObject({ code: 4003 });
  });

  it('makes it stick: the removed player cannot walk straight back in', () => {
    const a = h.join('Aisha');
    h.join('Ben');
    const c = h.join('Carla');
    const token = c.tokenGiven;

    h.send(a, { t: 'kick', memberId: 2 });
    expect(h.record.members).toHaveLength(2);

    // The client reconnects by itself within seconds of any drop, which is the
    // whole point of a held seat. Without something barring them, a removal is
    // a two-second inconvenience.
    const back = h.join('Carla', token);
    expect(back.errors()).toContain('NOT_JOINED');
    expect(h.record.members).toHaveLength(2);
  });

  it('bars the device, not the name, so the host can let them back', () => {
    const a = h.join('Aisha');
    h.join('Ben');
    const c = h.join('Carla');
    h.send(a, { t: 'kick', memberId: 2 });

    // A fresh device token is a fresh person as far as the room knows. That is
    // deliberate: barring a name would mean a kicked player could never be
    // forgiven without the host restarting the room, and anybody determined
    // enough to clear their storage was always going to get back in.
    const again = h.join('Carla');
    expect(again.errors()).not.toContain('NOT_JOINED');
    expect(h.record.members).toHaveLength(3);
    expect(c.tokenGiven).not.toBe(again.tokenGiven);
  });

  it('cannot remove themselves, or a seat that is not there', () => {
    const a = h.join('Aisha');
    h.join('Ben');
    h.send(a, { t: 'kick', memberId: 0 });
    h.send(a, { t: 'kick', memberId: 99 });
    expect(a.errors().filter((e) => e === 'BAD_FRAME')).toHaveLength(2);
    expect(h.record.members).toHaveLength(2);
  });

  it('is the only one who may change the rules', () => {
    const a = h.join('Aisha');
    const b = h.join('Ben');
    h.send(b, { t: 'rules', patch: { clueLaps: 3 } });
    expect(b.errors()).toContain('NOT_HOST');
    h.send(a, { t: 'rules', patch: { clueLaps: 3 } });
    expect(b.view().rules.clueLaps).toBe(3);
  });
});

describe('the rules', () => {
  it('clamps the impostor count to what the roster allows', () => {
    const a = h.join('Aisha');
    h.join('Ben');
    h.join('Carla');
    // Three players allow exactly one: the divide-by-three cap is what
    // guarantees a fresh round is never already at parity.
    h.send(a, { t: 'rules', patch: { impostorCount: 6 } });
    expect(a.view().rules.impostorCount).toBe(1);

    for (let i = 0; i < 3; i++) h.join(`Extra${i}`);
    h.send(a, { t: 'rules', patch: { impostorCount: 6 } });
    expect(a.view().rules.impostorCount).toBe(2);
  });

  it('never lets the count fall below one', () => {
    const a = h.join('Aisha');
    h.send(a, { t: 'rules', patch: { impostorCount: 0 } });
    expect(a.view().rules.impostorCount).toBe(1);
  });

  it('ignores fields that are not rules, and types that are wrong', () => {
    const a = h.join('Aisha');
    const before = a.view().rules;
    h.send(a, {
      t: 'rules',
      patch: { clueLaps: 'three', hostToken: 'mine', scores: { x: 99 }, categories: [1, 'food'] },
    });
    const after = a.view().rules;
    expect(after.clueLaps).toBe(before.clueLaps);
    expect(after.categories).toEqual(['food']);
    expect(h.record.hostToken).toBe('tok-1');
  });
});

describe('being ready', () => {
  it('is per member and visible to everybody', () => {
    const a = h.join('Aisha');
    const b = h.join('Ben');
    h.send(b, { t: 'ready', ready: true });
    expect(a.view().members.map((m) => m.ready)).toEqual([false, true]);
    h.send(b, { t: 'ready', ready: false });
    expect(a.view().members.map((m) => m.ready)).toEqual([false, false]);
  });
});

describe('what stops the round being dealt', () => {
  it('says there are not enough players', () => {
    const a = h.join('Aisha');
    expect(a.view().problems.join(' ')).toContain('at least 3');
  });

  it('names who is not ready, and who is not here', () => {
    const a = h.join('Aisha');
    const b = h.join('Ben');
    const c = h.join('Carla');
    for (const s of [a, b, c]) h.send(s, { t: 'ready', ready: true });
    expect(a.view().problems).toEqual([]);

    h.send(c, { t: 'ready', ready: false });
    expect(a.view().problems).toContain('Carla is not ready');

    h.drop(c);
    expect(a.view().problems).toContain('Waiting for Carla to come back');
  });

  it('asks the engine rather than restating its rules', () => {
    const record: RoomRecord = {
      ...blankRoom('ABCD', 0),
      members: [
        { token: 't1', name: 'Aisha', ready: true },
        { token: 't2', name: 'Ben', ready: true },
        { token: 't3', name: 'Carla', ready: true },
      ],
      rules: { ...blankRoom('ABCD', 0).rules, categories: [] },
    };
    const problems = problemsOf(record, new Set(['t1', 't2', 't3']));
    // Straight out of `validate()`, not written again here.
    expect(problems).toContain('Pick at least one category');
    expect(settingsOf(record).playerNames).toEqual(['Aisha', 'Ben', 'Carla']);
  });

  it('refuses a deal that breaks a rule, naming the first problem', () => {
    const a = h.join('Aisha');
    h.send(a, { t: 'deal' });
    expect(a.last('error')).toMatchObject({ code: 'RULE', detail: 'Needs at least 3 players' });
    expect(h.record.round).toBeNull();
  });

  it('refuses a deal from anybody but the host', () => {
    h.join('Aisha');
    const b = h.ready('Ben');
    h.ready('Carla');
    h.send(b, { t: 'deal' });
    expect(b.errors()).toContain('NOT_HOST');
    expect(h.record.round).toBeNull();
  });
});

describe('the projection', () => {
  it('never puts a token in anybody’s view', () => {
    const a = h.join('Aisha');
    const b = h.join('Ben');
    h.send(a, { t: 'ready', ready: true });
    const tokens = h.record.members.map((m) => m.token);
    for (const sock of [a, b]) {
      const wire = JSON.stringify(sock.sent.filter((m) => m.t === 'room'));
      for (const token of tokens) expect(wire).not.toContain(token);
    }
  });

  it('keys the scoreboard by seat, because tokens do not leave the room', () => {
    const record: RoomRecord = {
      ...blankRoom('ABCD', 0),
      members: [
        { token: 't1', name: 'Aisha', ready: true },
        { token: 't2', name: 'Ben', ready: true },
      ],
      hostToken: 't1',
      scores: { t1: 4, t2: 1 },
      roundNumber: 3,
    };
    const room = new Room(
      {
        sockets: () => [],
        save: () => {},
        destroy: () => {},
        now: () => 0,
        newToken: () => 'x',
        random: () => 0.5,
        buckets: new Map(),
      },
      record,
    );
    const v = room.viewFor('t2', new Set(['t2']))!;
    expect(v.scores).toEqual([
      { memberId: 0, name: 'Aisha', points: 4 },
      { memberId: 1, name: 'Ben', points: 1 },
    ]);
    expect(v.roundNumber).toBe(3);
    expect(JSON.stringify(v)).not.toContain('t1');
  });

  it('has no round in it, because the lobby is all there is yet', () => {
    const a = h.join('Aisha');
    expect(a.view().round).toBeNull();
  });

  it('returns nothing for a token the room has let go', () => {
    const a = h.join('Aisha');
    const token = a.last('joined')!.token;
    h.join('Ben');
    h.send(a, { t: 'leave' });
    expect(h.room.viewFor(token)).toBeNull();
  });
});

describe('frames off the wire', () => {
  it('refuses anything that is not an intent', () => {
    const sock = h.open();
    for (const raw of ['', 'null', '[]', '"join"', '{', '{"t":"nope"}', '{"t":"join"}']) {
      sock.sent.length = 0;
      h.room.receive(sock, raw);
      expect(sock.last('error')).toMatchObject({ code: 'BAD_FRAME' });
    }
  });

  it('refuses an intent whose fields are the wrong type', () => {
    expect(parseIntent('{"t":"vote","suspectId":"2"}')).toBeNull();
    expect(parseIntent('{"t":"ready","ready":"yes"}')).toBeNull();
    expect(parseIntent('{"t":"kick","memberId":null}')).toBeNull();
    expect(parseIntent('{"t":"join","code":"ABCD","name":"A","token":7}')).toBeNull();
  });

  it('reads the intents it does know', () => {
    expect(parseIntent('{"t":"join","code":"abcd","name":"A"}')).toEqual({
      t: 'join',
      code: 'abcd',
      name: 'A',
    });
    expect(parseIntent('{"t":"leave"}')).toEqual({ t: 'leave' });
    expect(parseIntent('{"t":"vote","suspectId":3}')).toEqual({ t: 'vote', suspectId: 3 });
  });

  it('never throws, whatever arrives', () => {
    const sock = h.open();
    const nasty = ['{"t":"rules","patch":null}', '{"t":"rules","patch":[]}', '{"t":1}', 'undefined'];
    for (const raw of nasty) expect(() => h.room.receive(sock, raw)).not.toThrow();
  });
});

describe('names', () => {
  it('collapses whitespace and caps the length', () => {
    expect(cleanName('  a   b  ')).toBe('a b');
    expect(cleanName('x'.repeat(40))).toHaveLength(16);
    expect(cleanName('\n\t ')).toBe('');
  });
});

describe('persistence', () => {
  it('writes the record on every change', () => {
    h.join('Aisha');
    expect(h.saves.length).toBeGreaterThan(0);
    expect(h.saves.at(-1)!.members.map((m) => m.name)).toEqual(['Aisha']);
  });

  it('does not keep whether a socket is open, which cannot survive a restart', () => {
    const a = h.join('Aisha');
    h.join('Ben');
    h.drop(a);
    // `connected` is derived from the live sockets at projection time, so there
    // is nothing stored to go stale.
    expect(JSON.stringify(h.record)).not.toContain('connected');
  });

  it('remembers the host as a token, so migration survives a restart', () => {
    h.join('Aisha');
    expect(h.record.hostToken).toBe('tok-1');
    const revived = new Harness(h.record);
    const back = revived.open();
    revived.send(back, { t: 'join', code: 'ABCD', name: 'Aisha', token: 'tok-1' });
    expect(back.view().you.isHost).toBe(true);
  });
});

// --------------------------------------------------------------- the round

/** The phase the room is actually in, which is the record's, not a client's. */
const phaseNow = (): string | undefined => h.record.round?.phase.kind;

/**
 * Lets the room's current clock run out, whatever it is.
 *
 * Reads the duration from the deadline rather than working it out again here,
 * so a test never has to know how many laps a lap is or how long a verdict
 * stays up. A test that recomputed those would pass against its own copy of the
 * rules rather than against the room's.
 */
const ring = (): void => {
  const deadline = h.record.deadline;
  if (deadline === null) throw new Error(`Nothing to wait for in ${phaseNow()}`);
  h.clock = deadline.at + 1;
  h.room.onAlarm();
};

/**
 * Rings until the current lap is over, forfeiting every turn.
 *
 * A lap is a queue of turns now, not one timer, so ending one takes as many
 * alarms as there are living players. The count is read from the room rather
 * than written here, so a test that changes the roster does not quietly stop
 * testing what it says it does.
 */
const ringLap = (): void => {
  const was = h.record.round?.phase;
  if (was?.kind !== 'clue') throw new Error(`No lap running in ${phaseNow()}`);
  for (let i = 0; i < 30; i += 1) {
    ring();
    const now = h.record.round?.phase;
    if (now?.kind !== 'clue' || now.lap !== was.lap) return;
  }
  throw new Error('The lap never ended');
};

/** Four ready members, dealt and through the reveal, so the lap is on. */
const clueing = (): FakeSock[] => {
  const socks = ['Aisha', 'Ben', 'Carla', 'Dev'].map((n) => h.ready(n));
  h.send(socks[0]!, { t: 'deal' });
  for (const s of socks) h.send(s, { t: 'seen' });
  return socks;
};

/** The same four, all the way to an open vote. */
const voting = (): FakeSock[] => {
  const socks = clueing();
  while (phaseNow() !== 'vote') ring();
  return socks;
};

/**
 * Everybody accuses one seat, except that seat, who accuses somebody else.
 *
 * Nobody may vote for themselves, so a test cannot simply have the table vote
 * as one. The odd ballot out goes to seat 0 (or seat 1, when the accused is
 * seat 0), which keeps the accused clearly ahead and the outcome predictable.
 */
const accuse = (socks: readonly FakeSock[], suspect: number): void => {
  socks.forEach((sock, seat) => {
    const other = suspect === 0 ? 1 : 0;
    h.send(sock, { t: 'vote', suspectId: seat === suspect ? other : suspect });
  });
};


describe('dealing', () => {
  /** Three ready members, which is the smallest legal round. */
  const table = (): FakeSock[] => {
    const socks = [h.ready('Aisha'), h.ready('Ben'), h.ready('Carla')];
    h.send(socks[0]!, { t: 'deal' });
    return socks;
  };

  it('deals a round everybody can see', () => {
    const a = table()[0]!;
    expect(h.record.round).not.toBeNull();
    expect(a.view().round?.phase.kind).toBe('reveal');
    expect(a.view().round?.table).toHaveLength(3);
    expect(h.record.roundNumber).toBe(1);
  });

  it('freezes the seats against the roster', () => {
    table();
    expect(h.record.seats).toEqual(['tok-1', 'tok-2', 'tok-3']);
  });

  it('never sends the word to somebody who should not have it', () => {
    const socks = table();
    const word = h.record.round!.secret.word;
    const impostors = h.record.round!.players.filter((p) => p.role === 'IMPOSTOR');
    expect(impostors.length).toBeGreaterThan(0);
    for (const seat of impostors.map((p) => p.id)) {
      expect(JSON.stringify(socks[seat]!.last('room'))).not.toContain(word);
    }
  });

  it('refuses to deal twice', () => {
    const a = table()[0]!;
    h.send(a, { t: 'deal' });
    expect(a.last('error')).toMatchObject({ code: 'WRONG_PHASE' });
  });

  it('will not use the same word twice in one room', () => {
    table();
    const first = h.record.round!.secret.word;
    expect(h.record.usedWords).toEqual([first]);
  });

  it('shuts the lobby while a round is on', () => {
    const [a, b] = table();
    h.send(b!, { t: 'leave' });
    h.send(a!, { t: 'kick', memberId: 1 });
    h.send(a!, { t: 'rules', patch: { clueLaps: 3 } });
    expect(b!.errors()).toContain('WRONG_PHASE');
    expect(a!.errors().filter((e) => e === 'WRONG_PHASE')).toHaveLength(2);
    // The seat that tried to leave is still there, because a seat is a player.
    expect(h.record.members).toHaveLength(3);
  });

  it('gives a late arrival the lobby, not a hand of cards', () => {
    table();
    const late = h.join('Dev');
    expect(late.view().round).toBeNull();
  });
});

describe('reading the cards', () => {
  const dealt = (): FakeSock[] => {
    const socks = [h.ready('Aisha'), h.ready('Ben'), h.ready('Carla')];
    h.send(socks[0]!, { t: 'deal' });
    return socks;
  };

  it('moves on once everybody has looked', () => {
    const socks = dealt();
    for (const s of socks) h.send(s, { t: 'seen' });
    expect(h.record.round?.phase.kind).toBe('clue');
  });

  it('waits while somebody has not', () => {
    const socks = dealt();
    h.send(socks[0]!, { t: 'seen' });
    expect(h.record.round?.phase.kind).toBe('reveal');
  });

  it('deals on by itself when somebody never looks', () => {
    const socks = dealt();
    h.send(socks[0]!, { t: 'seen' });
    h.clock += REVEAL_SECONDS * 1000 + 1;
    h.room.onAlarm();
    // A player who never read their card does not know the word. That is a bad
    // round for them, and no reason to strand the other two.
    expect(h.record.round?.phase.kind).toBe('clue');
  });

  it('refuses a card-read from somebody not in the round', () => {
    dealt();
    const late = h.join('Dev');
    h.send(late, { t: 'seen' });
    expect(late.last('error')).toMatchObject({ code: 'NOT_JOINED' });
  });
});

describe('the clue lap and the discussion', () => {
  it('runs every lap the rules ask for, not just one', () => {
    const socks = clueing();
    expect(h.record.rules.clueLaps).toBe(2);
    expect(phaseNow()).toBe('clue');
    ringLap();
    // Ending the first lap starts the second. A room set to two laps that went
    // straight to the discussion would be quietly playing a different game.
    expect(phaseNow()).toBe('clue');
    expect(h.record.round?.phase).toMatchObject({ lap: 2 });
    ringLap();
    expect(phaseNow()).toBe('discussion');
    expect(socks[0]!.view().round?.phase.kind).toBe('discussion');
  });

  it('gives each lap its own deadline', () => {
    clueing();
    const first = h.record.deadline!;
    ringLap();
    const second = h.record.deadline!;
    expect(first.lap).toBe(1);
    expect(second.lap).toBe(2);
    expect(second.at).toBeGreaterThan(first.at);
  });

  it('gives each speaker their own, so one slow turn is not four', () => {
    clueing();
    const first = h.record.deadline!;
    expect(first.turn).toBe(0);
    ring();
    const second = h.record.deadline!;
    // Same phase, same lap, next player: without the turn on the deadline the
    // alarm that forfeited the first would read as current during the second.
    expect(second).toMatchObject({ phase: 'clue', lap: 1, turn: 1 });
    expect(second.at).toBeGreaterThan(first.at);
  });

  it('opens the vote when the discussion runs out', () => {
    clueing();
    ringLap();
    ringLap();
    expect(phaseNow()).toBe('discussion');
    ring();
    expect(phaseNow()).toBe('vote');
  });

  it('drops an alarm that belongs to a phase already gone', () => {
    const socks = clueing();
    const stale = h.record.deadline!;
    ringLap();
    ringLap();
    expect(phaseNow()).toBe('discussion');
    // The first lap's alarm, arriving late, must not also end the discussion.
    h.room.onAlarm();
    expect(phaseNow()).toBe('discussion');
    expect(stale.phase).toBe('clue');
    expect(socks[0]!.view().round?.phase.kind).toBe('discussion');
  });
});

describe('voting', () => {
  it('takes ballots in any order and never says who cast them', () => {
    const socks = voting();
    h.send(socks[2]!, { t: 'vote', suspectId: 1 });
    h.send(socks[0]!, { t: 'vote', suspectId: 1 });
    const v = socks[1]!.view().round!;
    expect(v.phase.kind).toBe('vote');
    if (v.phase.kind !== 'vote') throw new Error('phase');
    expect(v.phase.ballotsIn).toBe(2);
    expect(v.phase.ballotsNeeded).toBe(4);
    // The counts are public; who voted for whom is not, until it is counted.
    expect(JSON.stringify(v.phase)).not.toContain('ballots"');
    expect(socks[1]!.view().round?.youHaveVoted).toBe(false);
    expect(socks[0]!.view().round?.youHaveVoted).toBe(true);
  });

  it('counts the vote once everybody living has cast', () => {
    accuse(voting(), 1);
    expect(phaseNow()).toBe('elimination');
    expect(h.record.round?.phase).toMatchObject({ playerId: 1 });
  });

  it('will not take a vote for yourself, or for somebody already out', () => {
    const socks = voting();
    h.send(socks[0]!, { t: 'vote', suspectId: 0 });
    expect(socks[0]!.last('error')).toMatchObject({
      code: 'RULE',
      detail: 'Cannot vote for yourself',
    });
    // Straight from the engine, not written again here.
    expect(h.record.round?.phase).toMatchObject({ ballots: new Map() });
  });

  it('counts the vote once everybody still present has cast', () => {
    const socks = voting();
    // Dev's phone has gone to sleep. An absence is a ballot for nobody.
    h.drop(socks[3]!);
    h.send(socks[0]!, { t: 'vote', suspectId: 2 });
    h.send(socks[1]!, { t: 'vote', suspectId: 2 });
    expect(phaseNow()).toBe('vote');
    h.send(socks[2]!, { t: 'vote', suspectId: 0 });
    // Three ballots among four living players, and the vote is counted anyway.
    expect(phaseNow()).toBe('elimination');
    expect(h.record.round?.phase).toMatchObject({ playerId: 2 });
  });

  it('lets a player change their mind until the vote is counted', () => {
    const socks = voting();
    h.send(socks[0]!, { t: 'vote', suspectId: 1 });
    h.send(socks[0]!, { t: 'vote', suspectId: 2 });
    expect(socks[0]!.errors()).toEqual([]);
    const phase = h.record.round!.phase;
    if (phase.kind !== 'vote') throw new Error('phase');
    // One ballot, the later one. On a device this cannot arise, because the
    // phone has already moved on; online a secret ballot nobody has counted
    // yet is a ballot it costs nothing to let somebody rethink.
    expect([...phase.ballots]).toEqual([[0, 2]]);
  });

  it('moves on from a verdict by itself, with nobody pressing anything', () => {
    accuse(voting(), 1);
    expect(phaseNow()).toBe('elimination');
    expect(h.record.deadline?.at).toBe(h.clock + VERDICT_SECONDS * 1000);
    ring();
    expect(phaseNow()).not.toBe('elimination');
  });

  it('answers an old client still sending Next', () => {
    const socks = voting();
    h.send(socks[0]!, { t: 'next' });
    expect(socks[0]!.last('error')).toMatchObject({
      code: 'WRONG_PHASE',
      detail: 'Screens move on by themselves',
    });
  });
});

describe('the end of a round', () => {
  /** Votes out seats until the round is over, whoever that catches. */
  const playOut = (socks: readonly FakeSock[]): void => {
    for (let guard = 0; guard < 12 && h.record.round !== null; guard += 1) {
      const round = h.record.round;
      if (round === null) break;
      if (round.phase.kind === 'vote') {
        const living = round.players.filter((p) => p.alive).map((p) => p.id);
        accuse(socks, living[0]!);
      } else {
        ring();
      }
    }
  };

  it('banks the points and clears the round', () => {
    const socks = voting();
    playOut(socks);
    expect(h.record.round).toBeNull();
    expect(h.record.deadline).toBeNull();
    expect(h.record.seats).toEqual([]);
    expect(Object.values(h.record.scores).some((n) => n > 0)).toBe(true);
  });

  it('throws the round away and keeps only what is no longer secret', () => {
    const socks = voting();
    const word = h.record.round!.secret.word;
    playOut(socks);
    expect(h.record.round).toBeNull();
    // The word survives in `lastResult`, where the result screen has already
    // told everybody, and in `usedWords`, so the room does not repeat itself.
    expect(h.record.lastResult?.word).toBe(word);
    expect(h.record.usedWords).toContain(word);
  });

  it('never sends the room’s word history to a soul', () => {
    const socks = ['Aisha', 'Ben', 'Carla', 'Dev'].map((n) => h.ready(n));
    h.send(socks[0]!, { t: 'deal' });
    const word = h.record.round!.secret.word;
    // `usedWords` holds the round in progress, so a view that carried it would
    // hand the answer to an impostor in a list — past the projection entirely,
    // which only ever guards the round itself.
    expect(h.record.usedWords).toContain(word);
    const impostor = h.record.round!.players.find((p) => p.role === 'IMPOSTOR')!;
    for (const sock of socks) {
      expect(Object.keys(sock.view())).not.toContain('usedWords');
    }
    expect(JSON.stringify(socks[impostor.id]!.sent)).not.toContain(word);
  });

  it('shows the lobby what happened, by name', () => {
    const socks = voting();
    playOut(socks);
    const result = socks[0]!.view().lastResult!;
    expect(result.roundNumber).toBe(1);
    expect(['INNOCENTS', 'IMPOSTORS']).toContain(result.winner);
    expect(result.impostors.length).toBeGreaterThan(0);
    expect(socks[0]!.view().round).toBeNull();
  });

  it('keeps the scoreboard with the person, not the seat', () => {
    const socks = voting();
    playOut(socks);
    const before = socks[1]!.view().scores.find((e) => e.name === 'Ben')!.points;
    // Ben has to have something to lose, or this test passes by comparing
    // nothing to nothing: a scoreboard keyed by seat reads as zero throughout.
    expect(before).toBeGreaterThan(0);
    expect(Object.keys(h.record.scores)).toEqual(h.record.members.map((m) => m.token));

    // Aisha goes home. Ben's seat number changes; Ben's points must not.
    h.send(socks[0]!, { t: 'leave' });
    const after = socks[1]!.view().scores.find((e) => e.name === 'Ben')!;
    expect(after.memberId).toBe(0);
    expect(after.points).toBe(before);
  });

  it('opens the lobby again, and deals a second round', () => {
    const socks = voting();
    playOut(socks);
    h.send(socks[0]!, { t: 'rules', patch: { clueLaps: 1 } });
    expect(socks[0]!.view().rules.clueLaps).toBe(1);
    for (const sock of socks) h.send(sock, { t: 'ready', ready: true });
    h.send(socks[0]!, { t: 'deal' });
    expect(h.record.roundNumber).toBe(2);
    expect(h.record.usedWords).toHaveLength(2);
  });
});

describe('the final guess', () => {
  /** Drives a round to the impostors' last shot, or says it could not. */
  const toFinalGuess = (): FakeSock[] => {
    const socks = voting();
    for (let guard = 0; guard < 12; guard += 1) {
      const round = h.record.round;
      if (round === null || round.phase.kind === 'finalGuess') break;
      if (round.phase.kind === 'vote') {
        const impostor = round.players.find((p) => p.alive && p.role === 'IMPOSTOR');
        if (impostor === undefined) break;
        accuse(socks, impostor.id);
      } else {
        ring();
      }
    }
    return socks;
  };

  it('is reached once every impostor is out', () => {
    toFinalGuess();
    expect(phaseNow()).toBe('finalGuess');
    expect(h.record.deadline?.at).toBe(h.clock + FINAL_GUESS_SECONDS * 1000);
  });

  it('is taken from an impostor who is already out', () => {
    const socks = toFinalGuess();
    const impostor = h.record.round!.players.find((p) => p.role === 'IMPOSTOR')!;
    expect(impostor.alive).toBe(false);
    h.send(socks[impostor.id]!, { t: 'guess', text: h.record.round!.secret.word });
    expect(h.record.round).toBeNull();
    expect(h.record.lastResult?.winner).toBe('IMPOSTORS');
  });

  it('is refused to an innocent', () => {
    const socks = toFinalGuess();
    const innocent = h.record.round!.players.find((p) => p.role === 'INNOCENT')!;
    h.send(socks[innocent.id]!, { t: 'guess', text: 'anything' });
    expect(socks[innocent.id]!.last('error')).toMatchObject({
      code: 'RULE',
      detail: 'Only the impostors guess',
    });
    expect(phaseNow()).toBe('finalGuess');
  });

  it('counts running out of time as a wrong guess', () => {
    toFinalGuess();
    ring();
    expect(h.record.round).toBeNull();
    expect(h.record.lastResult?.winner).toBe('INNOCENTS');
    expect(h.record.lastResult?.guess).toBe('');
  });
});

describe('a record written by an older build', () => {
  /** Milestone 2's shape: a lobby, with no idea a round was coming. */
  const ancient = (): RoomRecord =>
    ({
      code: 'ABCD',
      createdAt: 0,
      lastSeenAt: 0,
      hostToken: 't1',
      members: [{ token: 't1', name: 'Aisha', ready: true }],
      rules: { ...blankRoom('ABCD', 0).rules },
      scores: { t1: 2 },
      roundNumber: 1,
      rev: 7,
    }) as unknown as RoomRecord;

  it('reads back without a field it has never heard of', () => {
    const fixed = restore(ancient());
    expect(fixed.deadline).toBeNull();
    expect(fixed.round).toBeNull();
    expect(fixed.seats).toEqual([]);
    expect(fixed.usedWords).toEqual([]);
    expect(fixed.lastResult).toBeNull();
  });

  it('keeps everything the older build did know', () => {
    const fixed = restore(ancient());
    expect(fixed.scores).toEqual({ t1: 2 });
    expect(fixed.rev).toBe(7);
    expect(fixed.members).toHaveLength(1);
    expect(fixed.hostToken).toBe('t1');
  });

  it('picks up a rule added since, without losing one that was set', () => {
    const old = { ...ancient(), rules: { clueLaps: 3 } } as unknown as RoomRecord;
    const fixed = restore(old);
    expect(fixed.rules.clueLaps).toBe(3);
    expect(fixed.rules.categories.length).toBeGreaterThan(0);
    expect(fixed.rules.impostorCount).toBe(1);
  });

  it('can be played on, not merely read', () => {
    // The whole point: an old room is a usable room, not a museum piece.
    const revived = new Harness(restore(ancient()));
    const sock = revived.open();
    revived.send(sock, { t: 'join', code: 'ABCD', name: 'Aisha', token: 't1' });
    expect(sock.view().you.isHost).toBe(true);
    expect(sock.view().round).toBeNull();
    revived.send(sock, { t: 'deal' });
    expect(sock.errors()).toContain('RULE');
  });
});

describe('what a round view carries', () => {
  it('tells the client which round of the evening this is', () => {
    const socks = ['Aisha', 'Ben', 'Carla'].map((n) => h.ready(n));
    h.send(socks[0]!, { t: 'deal' });
    // Not derivable from the round, which knows nothing before itself. The
    // screens show it, so it travels with the rest of what they render.
    expect(socks[0]!.view().round?.roundNumber).toBe(1);
    expect(socks[0]!.view().roundNumber).toBe(1);
  });
});

describe('typing the clues', () => {
  /** Whoever the queue is on, and the socket that belongs to them. */
  const onDeck = (socks: FakeSock[]): { seat: number; sock: FakeSock } => {
    const seat = socks[0]!.view().round!.speaking!;
    const token = h.record.seats[seat]!;
    const sock = socks.find((s) => s.token === token)!;
    return { seat, sock };
  };

  it('names one speaker at a time, and the whole table can see who', () => {
    const socks = clueing();
    const speaking = socks.map((s) => s.view().round?.speaking);
    // Everybody sees the same queue: one nobody can see is one everybody
    // talks over.
    expect(new Set(speaking).size).toBe(1);
    expect(speaking[0]).not.toBeNull();
  });

  it('refuses a clue from anybody but the speaker', () => {
    const socks = clueing();
    const { sock } = onDeck(socks);
    const other = socks.find((s) => s !== sock)!;
    h.send(other, { t: 'clue', text: 'Trunk' });
    expect(other.errors()).toContain('NOT_YOUR_TURN');
    expect(other.view().round?.clues ?? []).toHaveLength(0);
  });

  it('moves the queue on, and shows the clue to everybody', () => {
    const socks = clueing();
    const { seat, sock } = onDeck(socks);
    h.send(sock, { t: 'clue', text: 'Trunk' });
    for (const s of socks) {
      expect(s.view().round?.clues).toMatchObject([{ lap: 1, playerId: seat, text: 'Trunk' }]);
    }
    expect(socks[0]!.view().round?.speaking).not.toBe(seat);
  });

  it('ends the lap once the last player has spoken, and not before', () => {
    const socks = clueing();
    for (let i = 0; i < socks.length; i += 1) {
      expect(h.record.round?.phase).toMatchObject({ kind: 'clue', lap: 1 });
      const { sock } = onDeck(socks);
      h.send(sock, { t: 'clue', text: `Clue ${i}` });
    }
    // Four players, four clues, then lap two — the engine hears about the lap
    // only when the queue runs out.
    expect(h.record.round?.phase).toMatchObject({ kind: 'clue', lap: 2 });
    expect(h.record.clues).toHaveLength(4);
  });

  it('forfeits a turn the clock runs out on, and says so to the table', () => {
    const socks = clueing();
    const { seat } = onDeck(socks);
    ring();
    // A blank clue is visible on purpose: saying nothing is information, and
    // hiding it would reward a phone that has gone to sleep.
    expect(socks[0]!.view().round?.clues).toMatchObject([{ playerId: seat, text: '' }]);
    expect(socks[0]!.view().round?.speaking).not.toBe(seat);
  });

  it('gives the next player a full turn, not what was left of the last', () => {
    const socks = clueing();
    const { sock } = onDeck(socks);
    h.clock += 20_000;
    h.send(sock, { t: 'clue', text: 'Trunk' });
    const left = socks[0]!.view().round!.secondsLeft!;
    expect(left).toBeGreaterThan(25);
  });

  it('refuses a clue when no lap is running', () => {
    const socks = ['Aisha', 'Ben', 'Carla'].map((n) => h.ready(n));
    h.send(socks[0]!, { t: 'clue', text: 'Trunk' });
    expect(socks[0]!.errors()).toContain('WRONG_PHASE');
  });

  it('starts each round on a clean page', () => {
    // A room that has already played: last round's transcript still on it.
    h = new Harness({
      ...blankRoom('ABCD', 0),
      clues: [{ lap: 1, playerId: 0, text: 'Trunk' }],
      chat: [{ id: 1, playerId: 0, name: 'Aisha', text: 'gg', channel: 'table' }],
      saidCount: 1,
    });
    const socks = ['Aisha', 'Ben', 'Carla'].map((n) => h.ready(n));
    h.send(socks[0]!, { t: 'deal' });
    // Last round's clues read as this round's, which is worse than no log.
    expect(h.record.clues).toEqual([]);
    expect(h.record.chat).toEqual([]);
  });
});

describe('the chat, and who may read it', () => {
  /**
   * Plays a real round until somebody is out, and returns their socket.
   *
   * Deliberately the long way round. Writing `alive: false` into the record
   * would test a state the room can never actually be in, and the thing being
   * checked here is what the room does with a player the *rules* eliminated.
   */
  const sockOf = (socks: FakeSock[], seat: number): FakeSock =>
    socks.find((x) => x.token === h.record.seats[seat])!;

  /** Votes one player out and returns their socket, by the rules. */
  const voteOut = (socks: FakeSock[], victim: number): FakeSock => {
    while (h.record.round?.phase.kind === 'clue') ringLap();
    ring(); // the discussion out
    expect(phaseNow()).toBe('vote');
    const living = h.record.round!.players.filter((p) => p.alive).map((p) => p.id);
    // The victim votes elsewhere, because the engine refuses a self-vote.
    h.send(sockOf(socks, victim), { t: 'vote', suspectId: living.find((id) => id !== victim)! });
    for (const seat of living) {
      if (seat !== victim) h.send(sockOf(socks, seat), { t: 'vote', suspectId: victim });
    }
    while (phaseNow() === 'elimination' || phaseNow() === 'tieVoided') ring();
    expect(h.record.round?.players[victim]?.alive).toBe(false);
    return sockOf(socks, victim);
  };

  /**
   * Plays a real round until an *innocent* is out, and returns their socket.
   *
   * Deliberately the long way round, and deliberately an innocent: writing
   * `alive: false` into the record would test a state the room can never be
   * in, and voting out the impostor opens the final guess, which is a
   * different channel and tested on its own below.
   */
  const ghosted = (socks: FakeSock[]): FakeSock => {
    while (h.record.round === null || h.record.round.phase.kind === 'reveal') ring();
    const innocent = h.record.round!.players.find((p) => p.role === 'INNOCENT')!;
    return voteOut(socks, innocent.id);
  };

  /**
   * The lines somebody *said*, with the clues out of the way.
   *
   * Clues share the transcript now, and these tests are about who may read
   * what — a question clue lines do not bear on, because a clue is public by
   * definition. Filtering keeps each test asserting the thing it was written
   * to assert instead of counting rows.
   */
  const said = (sock: FakeSock) => sock.view().chat.filter((c) => c.clue !== true);

  it('carries a line from one member to all of them', () => {
    const socks = ['Aisha', 'Ben', 'Carla'].map((n) => h.ready(n));
    h.send(socks[0]!, { t: 'say', text: 'Waiting on Dan' });
    for (const s of socks) {
      expect(s.view().chat).toMatchObject([{ name: 'Aisha', text: 'Waiting on Dan' }]);
    }
  });

  it('works in the lobby, where nobody has a seat yet', () => {
    const socks = ['Aisha', 'Ben'].map((n) => h.ready(n));
    h.send(socks[0]!, { t: 'say', text: 'Two minutes' });
    expect(socks[1]!.view().chat[0]).toMatchObject({ playerId: -1, channel: 'table' });
  });

  it('never lets a ghost’s line reach a living player', () => {
    const socks = clueing();
    const ghost = ghosted(socks);
    h.send(ghost, { t: 'say', text: 'Ben is the impostor' });

    expect(said(ghost)).toMatchObject([{ channel: 'ghost', text: 'Ben is the impostor' }]);
    // The point of the whole design: the line is not in a living player's
    // frame at all, so there is nothing on their device to go looking for.
    for (const s of socks) {
      if (s === ghost) continue;
      expect(said(s)).toEqual([]);
      expect(JSON.stringify(s.view())).not.toContain('Ben is the impostor');
    }
  });

  it('lets a ghost read the table, because watching is the deal', () => {
    const socks = clueing();
    const ghost = ghosted(socks);
    const living = socks.find((s) => s !== ghost)!;
    // The elimination puts the round back on a lap, and the table is quiet
    // during one, so wait for the discussion before anybody says anything.
    while (h.record.round?.phase.kind === 'clue') ringLap();
    h.send(living, { t: 'say', text: 'Nobody say anything' });
    expect(said(ghost)).toMatchObject([{ channel: 'table' }]);
  });

  it('decides the channel itself, and ignores a sender who claims one', () => {
    const socks = clueing();
    const ghost = ghosted(socks);
    // A dead player posting to the living would hand the table back the one
    // thing elimination takes away.
    h.send(ghost, { t: 'say', text: 'Still here', channel: 'table' } as never);
    expect(said(ghost)[0]).toMatchObject({ channel: 'ghost' });
  });

  it('keeps nothing from an empty line', () => {
    const socks = ['Aisha', 'Ben'].map((n) => h.ready(n));
    h.send(socks[0]!, { t: 'say', text: '   ' });
    expect(socks[0]!.view().chat).toEqual([]);
  });

  it('caps a long line rather than refusing it', () => {
    const socks = ['Aisha', 'Ben'].map((n) => h.ready(n));
    h.send(socks[0]!, { t: 'say', text: 'x'.repeat(400) });
    expect(socks[0]!.view().chat[0]!.text).toHaveLength(240);
  });

  it('opens a private channel to the impostors for the final guess', () => {
    const socks = clueing();
    while (h.record.round === null || h.record.round.phase.kind === 'reveal') ring();
    const impostor = h.record.round!.players.find((p) => p.role === 'IMPOSTOR')!;
    const caught = voteOut(socks, impostor.id);
    expect(phaseNow()).toBe('finalGuess');

    h.send(caught, { t: 'say', text: 'Elephant?' });
    expect(said(caught)).toMatchObject([{ channel: 'impostor' }]);
    // The one word the innocents must not read is the one being agreed on.
    for (const s of socks) {
      if (s === caught) continue;
      expect(said(s)).toEqual([]);
      expect(JSON.stringify(s.view())).not.toContain('Elephant?');
    }
  });
});

describe('a clue is part of the conversation', () => {
  /**
   * Reported from a real game: "clues sent aren't showing up on the chat".
   *
   * They were not. A typed lap filled its own list and the chat stayed empty
   * beside it, so the lap happened in one place and the argument about it in
   * another — two transcripts of one conversation, with the quiet one being
   * the half nobody was looking at.
   */
  /** Whoever the queue is on, which is not the same as seat order. */
  const onDeck = (socks: FakeSock[]): FakeSock => {
    const seat = socks[0]!.view().round!.speaking!;
    return socks.find((x) => x.token === h.record.seats[seat])!;
  };

  it('lands in the chat as well as the log', () => {
    const socks = clueing();
    h.send(onDeck(socks), { t: 'clue', text: 'Trunk' });

    for (const s of socks) {
      expect(s.view().chat).toMatchObject([{ text: 'Trunk', channel: 'table', clue: true }]);
    }
  });

  it('reaches a ghost too, because a clue is never private', () => {
    const socks = clueing();
    h.send(onDeck(socks), { t: 'clue', text: 'Trunk' });
    // Said on the table channel on purpose. A clue filtered by who is alive
    // would be the one thing in this room that must never be hidden, hidden.
    expect(h.record.chat.every((c) => c.channel === 'table')).toBe(true);
  });

  it('records a forfeited turn as a line of its own', () => {
    const socks = clueing();
    const before = h.record.turn;
    ring(); // the turn's thirty seconds, unanswered
    expect(h.record.turn).not.toBe(before);
    // Saying nothing is information, and the transcript is where the table
    // looks for it.
    expect(h.record.chat.at(-1)).toMatchObject({ text: '', clue: true });
    expect(socks[0]!.view().chat.at(-1)).toMatchObject({ text: '', clue: true });
  });

  it('is marked, because the same word typed in the argument is not a move', () => {
    const socks = clueing();
    while (h.record.round?.phase.kind === 'clue') ringLap();
    h.send(socks[1]!, { t: 'say', text: 'Trunk' });
    const lines = socks[0]!.view().chat;
    expect(lines.filter((c) => c.clue === true).length).toBeGreaterThan(0);
    // Same word, same channel, same speaker — and not a move. The marker is
    // the only thing telling the two apart, which is why it is on the line
    // rather than worked out from when it arrived.
    expect(lines.at(-1)!.text).toBe('Trunk');
    expect(lines.at(-1)!.clue).toBeUndefined();
  });
});

describe('when the table may talk', () => {
  it('shuts the table up during a clue lap, because the lap is the talking', () => {
    const socks = clueing();
    h.send(socks[1]!, { t: 'say', text: 'I reckon it is Ben' });
    expect(socks[1]!.errors()).toContain('WRONG_PHASE');
    expect(socks[0]!.view().chat).toEqual([]);
  });

  it('opens it for the discussion', () => {
    const socks = clueing();
    while (h.record.round?.phase.kind === 'clue') ringLap();
    expect(phaseNow()).toBe('discussion');
    h.send(socks[1]!, { t: 'say', text: 'I reckon it is Ben' });
    expect(socks[0]!.view().chat.filter((c) => c.clue !== true)).toHaveLength(1);
  });
});

describe('letting go of somebody who is not coming back', () => {
  it('holds the seat through a dropout well inside the window', () => {
    const a = h.ready('Aisha');
    const b = h.ready('Ben');
    h.drop(b);
    h.clock += GRACE_MS - 1000;
    h.send(a, { t: 'pong' });
    // A locked phone, a tunnel, a call. Still theirs.
    expect(h.record.members).toHaveLength(2);
    expect(a.view().problems.join(' ')).toContain('Ben');
  });

  it('removes them once the window has passed, so the room is not stuck', () => {
    const a = h.ready('Aisha');
    const b = h.ready('Ben');
    const c = h.ready('Carla');
    h.drop(b);
    h.clock += GRACE_MS + 1000;
    h.send(a, { t: 'pong' });
    // A roster is only useful if it says who is actually there.
    expect(h.record.members.map((m) => m.name)).toEqual(['Aisha', 'Carla']);
    expect(a.view().problems.join(' ')).not.toContain('Ben');
    expect(c.view().members).toHaveLength(2);
  });

  it('gives the room away rather than leaving it hostless', () => {
    const a = h.ready('Aisha');
    const b = h.ready('Ben');
    h.drop(a);
    h.clock += GRACE_MS + 1000;
    h.send(b, { t: 'pong' });
    // The host leaving by timeout is the same hole that once stranded a whole
    // room, reached by a different road.
    expect(h.record.hostToken).toBe(b.token);
    expect(b.view().you.isHost).toBe(true);
  });

  it('keeps a seat for the whole round, however long somebody is gone', () => {
    const socks = clueing();
    h.drop(socks[1]!);
    h.clock += GRACE_MS * 3;
    h.send(socks[0]!, { t: 'pong' });
    // Seats are frozen at the deal: closing one up under a running round
    // would hand somebody else's card to whoever shuffled up into the seat.
    expect(h.record.members).toHaveLength(4);
    expect(h.record.seats).toHaveLength(4);
  });

  it('forgets the clock when they come back', () => {
    const a = h.ready('Aisha');
    h.ready('Ben');
    // Captured first: `disconnect` clears the socket's token, which is the
    // one thing a reconnect needs.
    const token = a.token;
    h.drop(a);
    expect(h.record.members[0]?.awaySince).not.toBeNull();
    const again = h.open();
    h.send(again, { t: 'join', code: 'ABCD', name: 'Aisha', token });
    expect(h.record.members[0]?.awaySince).toBeNull();
    h.clock += GRACE_MS * 2;
    h.send(again, { t: 'pong' });
    expect(h.record.members).toHaveLength(2);
  });
});

describe('a client that will not stop talking', () => {
  it('refuses the flood rather than writing every line of it', () => {
    const socks = ['Aisha', 'Ben'].map((n) => h.ready(n));
    for (let i = 0; i < BURST + 10; i += 1) h.send(socks[0]!, { t: 'say', text: `x${i}` });
    // Every line is a storage write and a frame to everybody, so an unchecked
    // sender is a denial of service against the room and the free tier.
    expect(socks[0]!.errors()).toContain('TOO_FAST');
    expect(h.record.chat.length).toBeLessThanOrEqual(BURST);
  });

  it('lets them carry on once they have slowed down', () => {
    const socks = ['Aisha', 'Ben'].map((n) => h.ready(n));
    for (let i = 0; i < BURST + 5; i += 1) h.send(socks[0]!, { t: 'say', text: `x${i}` });
    const stopped = h.record.chat.length;
    h.clock += 5_000;
    h.send(socks[0]!, { t: 'say', text: 'again' });
    expect(h.record.chat.length).toBe(stopped + 1);
  });

  it('never throttles the keepalive, which would close the socket it keeps', () => {
    const a = h.ready('Aisha');
    for (let i = 0; i < 500; i += 1) h.send(a, { t: 'pong' });
    expect(a.errors()).not.toContain('TOO_FAST');
  });
});

describe('Companion mode, where the clues are spoken', () => {
  const spoken = (): FakeSock[] => {
    const socks = ['Aisha', 'Ben', 'Carla'].map((n) => h.ready(n));
    h.send(socks[0]!, { t: 'rules', patch: { typedClues: false } });
    h.send(socks[0]!, { t: 'deal' });
    for (const s of socks) h.send(s, { t: 'seen' });
    return socks;
  };

  it('names nobody, because the app cannot hear the table', () => {
    const socks = spoken();
    expect(socks[0]!.view().round?.phase.kind).toBe('clue');
    expect(socks[0]!.view().round?.speaking).toBeNull();
  });

  it('times the whole lap rather than each turn', () => {
    const socks = spoken();
    // The lap timer is what this setting is for; a spoken lap has no queue.
    expect(h.record.deadline?.phase).toBe('clue');
    expect(socks[0]!.view().round?.secondsLeft).toBe(h.record.rules.lapTimerSeconds);
  });

  it('refuses a typed clue, rather than half-accepting one', () => {
    const socks = spoken();
    h.send(socks[0]!, { t: 'clue', text: 'Trunk' });
    expect(socks[0]!.errors()).toContain('WRONG_PHASE');
    expect(h.record.clues).toEqual([]);
  });

  it('ends the lap on one alarm, the way it used to', () => {
    spoken();
    expect(h.record.round?.phase).toMatchObject({ lap: 1 });
    ring();
    expect(h.record.round?.phase).toMatchObject({ kind: 'clue', lap: 2 });
  });

  it('lets the host say the table has finished talking', () => {
    const socks = spoken();
    h.send(socks[0]!, { t: 'next' });
    expect(h.record.round?.phase).toMatchObject({ kind: 'clue', lap: 2 });
  });

  it('lets nobody else say it', () => {
    const socks = spoken();
    h.send(socks[1]!, { t: 'next' });
    expect(socks[1]!.errors()).toContain('NOT_HOST');
    expect(h.record.round?.phase).toMatchObject({ lap: 1 });
  });
});

describe('calling the vote early', () => {
  it('lets the host, in either mode', () => {
    const socks = clueing();
    while (h.record.round?.phase.kind === 'clue') ringLap();
    expect(phaseNow()).toBe('discussion');
    h.send(socks[0]!, { t: 'next' });
    expect(phaseNow()).toBe('vote');
  });

  it('refuses it on a verdict screen, which waits on nobody', () => {
    const socks = clueing();
    h.send(socks[0]!, { t: 'next' });
    // A typed lap ends when the queue does; a verdict ends when its clock
    // does. Neither has a person in the way, by design.
    expect(socks[0]!.errors()).toContain('WRONG_PHASE');
  });

  it('leaves the clock running underneath, so a vanished host cannot stall it', () => {
    const socks = clueing();
    while (h.record.round?.phase.kind === 'clue') ringLap();
    h.drop(socks[0]!);
    ring();
    // The host hurrying the room is a convenience. The clock is the guarantee.
    expect(phaseNow()).toBe('vote');
  });
});

describe('the rules reader', () => {
  it('knows every rule there is', () => {
    // `readRules` copies only the fields it has been told about, which is the
    // right way round — an unknown key from a client is dropped rather than
    // written. The cost is that adding a rule and forgetting this function
    // leaves a setting that silently will not change, which is how the
    // spoken-clue toggle first shipped. This fails the moment that happens
    // again, rather than a playtest doing it.
    const every = defaultRules() as unknown as Record<string, unknown>;
    const read = readRules(every) as unknown as Record<string, unknown>;
    expect(Object.keys(read).sort()).toEqual(Object.keys(every).sort());
  });

  it('still drops a key it has never heard of', () => {
    const read = readRules({ impostorCount: 2, mischief: true }) as Record<string, unknown>;
    expect(read).toEqual({ impostorCount: 2 });
  });
});

describe('a whole room arriving at once', () => {
  it('lets twenty people join in the same instant', () => {
    // An unjoined socket has no identity to count against, so they all share
    // one bucket — which made a full room's worth of simultaneous joins look
    // like a flood. A group all tapping at once is an ordinary Friday.
    const socks = [];
    for (let i = 0; i < MAX_PLAYERS; i += 1) socks.push(h.join(`P${i}`));
    expect(h.record.members).toHaveLength(MAX_PLAYERS);
    expect(socks.flatMap((s) => s.errors())).not.toContain('TOO_FAST');
  });

  it('still stops a real join flood', () => {
    for (let i = 0; i < JOIN_BURST + 20; i += 1) h.join(`P${i}`);
    const last = h.socks.at(-1)!;
    expect(last.errors()).toContain('TOO_FAST');
  });
});
