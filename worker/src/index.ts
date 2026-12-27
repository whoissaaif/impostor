/**
 * The platform edge: HTTP in, Durable Object out.
 *
 * This is the only file that knows Cloudflare exists. All of the room's
 * behaviour is in `room.ts`, behind `RoomPort`, so it can be driven by a plain
 * Node test — the same bargain `game/` makes with Android.
 *
 * Two routes:
 *
 *   POST /rooms              -> { code }   make a room
 *   GET  /rooms/:code/socket -> 101        join one
 *
 * A code is not a secret and the socket is not authenticated: identity arrives
 * in the first `join` frame, as a token the room issued earlier or none at all.
 * There is nothing to guard here, because nothing valuable hangs off reaching a
 * lobby — the secret word is gated by the projection, not by the door.
 */
import { isCode, newCode, normaliseCode } from '@impostor/shared/codes';
import {
  ROOM_TTL_MS,
  Room,
  blankRoom,
  restore,
  type Bucket,
  type RoomPort,
  type RoomRecord,
  type Sock,
} from './room';

export interface Env {
  ROOM: DurableObjectNamespace;
  /** Allowed browser origins, comma separated. */
  ALLOWED_ORIGINS?: string;
}

/** The one key the room's record lives under. */
const RECORD = 'record';

/** How often a room with sockets open checks whether it has gone quiet. */
const SWEEP_MS = 10 * 60 * 1000;

// -------------------------------------------------------------- the Worker

const json = (body: unknown, status = 200, origin?: string): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      ...corsHeaders(origin),
    },
  });

function corsHeaders(origin?: string): Record<string, string> {
  if (origin === undefined) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
  };
}

/**
 * Which origin to answer, if any.
 *
 * The site is served from GitHub Pages and the room from `workers.dev`, so
 * every browser request here is cross-origin and CORS is not optional. An
 * unlisted origin gets no header rather than a rejection: the browser is the
 * one that enforces it, and saying nothing is the honest way to decline.
 */
function allowedOrigin(request: Request, env: Env): string | undefined {
  const asked = request.headers.get('origin');
  if (asked === null) return undefined;
  const allowed = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o !== '');
  if (allowed.length === 0) return asked; // unconfigured: development
  return allowed.includes(asked) ? asked : undefined;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = allowedOrigin(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    // POST /rooms — make one.
    if (request.method === 'POST' && url.pathname === '/rooms') {
      const code = await makeRoom(env);
      if (code === null) return json({ error: 'NO_CODE' }, 503, origin);
      return json({ code }, 201, origin);
    }

    // GET /rooms/:code/socket — join one.
    const joining = url.pathname.match(/^\/rooms\/([^/]+)\/socket$/);
    if (joining) {
      const code = normaliseCode(decodeURIComponent(joining[1]!));
      if (!isCode(code)) return json({ error: 'NO_SUCH_ROOM' }, 404, origin);
      if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
        return json({ error: 'EXPECTED_WEBSOCKET' }, 426, origin);
      }
      return env.ROOM.get(env.ROOM.idFromName(code)).fetch(request);
    }

    return json({ error: 'NOT_FOUND' }, 404, origin);
  },
};

/**
 * Finds a free code and claims it.
 *
 * `idFromName` always resolves, so "free" means "that object holds no record".
 * Claiming is the object's own job, which makes it atomic: two requests racing
 * for one code cannot both win, because a Durable Object handles one at a time.
 */
async function makeRoom(env: Env, attempts = 5): Promise<string | null> {
  for (let i = 0; i < attempts; i++) {
    const code = newCode();
    const stub = env.ROOM.get(env.ROOM.idFromName(code));
    const claimed = await stub.fetch(`https://room/claim?code=${code}`, { method: 'POST' });
    if (claimed.ok) return code;
  }
  // 30^4 codes and five tries: reaching here means the space is genuinely busy,
  // which for this game would be an extraordinary thing to be.
  return null;
}

// ---------------------------------------------------------- the room object

/**
 * One room, one object, named by its code.
 *
 * Uses the WebSocket Hibernation API, which is what keeps an open lobby free:
 * an idle object is evicted from memory while its sockets stay open, and
 * nothing is billed for the waiting. The cost is that **no state may live in a
 * field** — every handler rebuilds the room from storage, which is also what
 * makes a reconnect after an eviction indistinguishable from a quiet moment.
 */
export class RoomObject implements DurableObject {
  /**
   * Rate-limit buckets, by member token.
   *
   * On the Durable Object, which the runtime keeps alive between messages —
   * the `Room` is rebuilt for every frame and the socket wrappers with it, so
   * neither can remember anything. Emptied by hibernation, which is harmless:
   * an object idle enough to be evicted is not the one being flooded.
   */
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly state: DurableObjectState,
    private readonly env: Env,
  ) {
    void this.env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/claim') {
      const existing = await this.state.storage.get<RoomRecord>(RECORD);
      if (existing !== undefined) return new Response('taken', { status: 409 });
      const code = url.searchParams.get('code') ?? '';
      await this.state.storage.put(RECORD, blankRoom(code, Date.now()));
      // One alarm, rescheduled while anybody is around, deletes the room once
      // nobody has been for a month.
      await this.state.storage.setAlarm(Date.now() + SWEEP_MS);
      return new Response('ok', { status: 201 });
    }

    const record = await this.state.storage.get<RoomRecord>(RECORD);
    if (record === undefined) return new Response('no such room', { status: 404 });

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    // Hibernation, not `server.accept()`: the latter keeps the object in memory
    // for as long as the socket is open, which is the whole evening.
    this.state.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    await this.withRoom((room, sockets) => {
      const self = sockets.find((s) => s.ws === ws);
      if (self) room.receive(self, message);
    });
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.withRoom((room, sockets) => {
      const self = sockets.find((s) => s.ws === ws);
      // The socket is already closing, so it is not in the room's own list any
      // more; `disconnect` only needs to know who it was.
      if (self) room.disconnect(self);
    });
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  /** Deletes the room once nobody has been in it for a month. */
  /**
   * One alarm, two schedules.
   *
   * A Durable Object has a single alarm, and two things want it: the idle sweep
   * that eventually deletes an abandoned room, and whatever the round is
   * waiting for. So the alarm fires for whichever is sooner and the handler
   * works out which it was — the round first, because a stalled phase is felt
   * immediately and a late sweep is felt by nobody.
   */
  async alarm(): Promise<void> {
    const stored = await this.state.storage.get<RoomRecord>(RECORD);
    if (stored === undefined) return;
    // Written by an older build, perhaps. `restore` fills in whatever that
    // build had not heard of yet.
    const record = restore(stored);

    const idle = Date.now() - record.lastSeenAt;
    if (idle > ROOM_TTL_MS && this.state.getWebSockets().length === 0) {
      await this.state.storage.deleteAll();
      return;
    }
    if (record.deadline !== null && Date.now() + 250 >= record.deadline.at) {
      await this.withRoom((room) => room.onAlarm());
      return;
    }
    // Nothing was due, so this is the sweep: let go of anybody whose grace
    // window has run out. Without it a room with one closed laptop in it
    // waits for ever on somebody who is not coming back, and nobody can deal.
    await this.withRoom((room) => room.sweepAway());
    await this.schedule(record);
  }

  /**
   * Puts the alarm at whichever comes first: the round's deadline or the sweep.
   *
   * Reads the deadline from the record rather than taking it as an argument, so
   * the clock and the state it belongs to can never drift apart.
   */
  private async schedule(record: RoomRecord): Promise<void> {
    const sweepAt = Date.now() + SWEEP_MS;
    const next = record.deadline === null ? sweepAt : Math.min(record.deadline.at, sweepAt);
    const current = await this.state.storage.getAlarm();
    // Within a second of right is right; rewriting it on every frame would turn
    // a chatty lobby into a stream of storage writes.
    if (current === null || Math.abs(current - next) > 1000) {
      await this.state.storage.setAlarm(next);
    }
  }

  /**
   * Rebuilds the room from storage, runs one change, and writes back.
   *
   * Everything goes through here because hibernation means there is no "the
   * room" between events — only a record and some sockets.
   */
  private async withRoom(
    change: (room: Room, sockets: HibernatedSock[]) => void,
  ): Promise<void> {
    const stored = await this.state.storage.get<RoomRecord>(RECORD);
    if (stored === undefined) return;
    // Written by an older build, perhaps. `restore` fills in whatever that
    // build had not heard of yet.
    const record = restore(stored);

    const sockets = this.state.getWebSockets().map((ws) => new HibernatedSock(ws));
    let latest = record;
    let destroyed = false;
    const port: RoomPort = {
      sockets: () => sockets,
      save: (r) => void (latest = r),
      destroy: () => void (destroyed = true),
      now: () => Date.now(),
      newToken: () => crypto.randomUUID(),
      random: () => Math.random(),
      // Held on the object rather than made here, so it survives from one
      // message to the next. A `Room` does not.
      buckets: this.buckets,
    };

    change(new Room(port, record), sockets);

    if (destroyed) {
      await this.state.storage.deleteAll();
      return;
    }
    if (latest !== record) {
      await this.state.storage.put(RECORD, latest);
      await this.schedule(latest);
    }
  }
}

/**
 * A live socket, with its member token kept on the socket itself.
 *
 * `serializeAttachment` is the only place a token can live across hibernation:
 * the object is evicted between messages, so a map in a field would be gone by
 * the next frame and every member would look like a stranger.
 */
class HibernatedSock implements Sock {
  constructor(readonly ws: WebSocket) {}

  /**
   * The live socket, not this wrapper.
   *
   * A new wrapper is built for every message — see `withRoom` — so anything
   * the room remembers per connection has to hang off the thing that lasts.
   */
  get key(): object {
    return this.ws;
  }

  get token(): string | null {
    const held = this.ws.deserializeAttachment() as { token?: unknown } | null;
    return typeof held?.token === 'string' ? held.token : null;
  }

  set token(value: string | null) {
    this.ws.serializeAttachment(value === null ? null : { token: value });
  }

  send(data: string): void {
    try {
      this.ws.send(data);
    } catch {
      // A socket that closed between the read and the write. The close handler
      // will tidy up; losing this frame costs nothing, because the next view is
      // the whole state rather than a delta.
    }
  }

  close(code: number, reason: string): void {
    try {
      this.ws.close(code, reason);
    } catch {
      // Already gone.
    }
  }
}
