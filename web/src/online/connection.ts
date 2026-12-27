/**
 * The client half of a room: one socket, and the rules for getting it back.
 *
 * Deliberately thin. It holds no game state — the last `RoomView` the room sent
 * is the whole of what a client knows, and it is replaced wholesale rather than
 * patched. Nothing here decides anything about the game; if it looks like it is
 * about to, that belongs in the room.
 *
 * The socket is taken as a factory rather than reached for, so the whole of
 * this file can be driven by a fake in a test. A reconnect policy that is only
 * exercised by unplugging a real phone is a reconnect policy nobody checks.
 */
import type { Intent, Message, RoomView } from '@impostor/shared/protocol';
import { PROTOCOL_VERSION } from '@impostor/shared/protocol';
import { isCode, normaliseCode } from '@impostor/shared/codes';

/** Where a member's token for one room is kept. Never in the URL. */
const tokenKey = (code: string): string => `impostor.room.${code}.token`;

export type Status =
  | 'connecting'
  /** Socket open, `join` sent, waiting to be seated. */
  | 'joining'
  | 'joined'
  /** Dropped, and coming back. */
  | 'reconnecting'
  /** Done, and not coming back. */
  | 'closed';

export interface ConnectionEvents {
  onRoom(view: RoomView): void;
  onStatus(status: Status, detail?: string): void;
  /** A refusal from the room. Fatal ones arrive with `onStatus('closed')` after. */
  onError(code: string, detail?: string): void;
}

export interface ConnectionOptions extends ConnectionEvents {
  /** Where the room lives, e.g. `https://impostor-room.example.workers.dev`. */
  readonly baseUrl: string;
  readonly code: string;
  readonly name: string;
  /** Injected so tests need no network, and so a fake can drop the socket. */
  readonly open?: (url: string) => WebSocketLike;
  readonly store?: TokenStore;
  /** Injected so a test does not wait four seconds to prove a backoff. */
  readonly delay?: (ms: number, run: () => void) => void;
}

/** The part of `WebSocket` this file uses, so a fake needs no more than this. */
export interface WebSocketLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
}

export interface TokenStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  clear(key: string): void;
}

/** localStorage, with the usual private-browsing failures swallowed. */
export const browserStore: TokenStore = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // A room that cannot remember the token still plays; it just cannot
      // reclaim the seat after a reload.
    }
  },
  clear(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* as above */
    }
  },
};

/**
 * How long to wait before trying again, by attempt number.
 *
 * Capped at eight seconds and jittered. A party game's reconnect is somebody
 * walking back into signal, so the first retry is nearly immediate; the cap
 * exists so twenty phones coming off one dropped wifi do not arrive together.
 */
export const backoffMs = (attempt: number, random: () => number = Math.random): number => {
  const base = Math.min(8000, 250 * 2 ** Math.max(0, attempt - 1));
  // The jitter only ever subtracts, which is what lets both promises hold at
  // once. Jittering upward and capping afterwards pinned every attempt past the
  // seventh to exactly 8000 and removed the spread at the one moment it is for:
  // a long outage, where every phone has reached the ceiling together.
  return Math.round(base * (0.7 + 0.3 * random()));
};

/** Codes the room refuses permanently: retrying cannot help. */
const FATAL = new Set(['NO_SUCH_ROOM', 'ROOM_FULL', 'NAME_TAKEN', 'BAD_NAME', 'VERSION']);

/**
 * How many times a *first* connection may fail before the room is called
 * missing. Small, because the only thing being waited on is a socket opening.
 */
const FIRST_TRIES = 3;

export interface Connection {
  send(intent: Intent): void;
  /** Leaves for good: the seat closes up and the token is forgotten. */
  leave(): void;
  /** Drops the socket without leaving the room, so the seat is kept. */
  close(): void;
  readonly status: Status;
  readonly view: RoomView | null;
}

export function connect(options: ConnectionOptions): Connection {
  const code = normaliseCode(options.code);
  const store = options.store ?? browserStore;
  const open = options.open ?? ((url) => new WebSocket(url) as unknown as WebSocketLike);
  const delay = options.delay ?? ((ms, run) => void setTimeout(run, ms));

  let sock: WebSocketLike | null = null;
  /** Whether the room has ever seated us, which decides what a drop means. */
  let seated = false;
  let status: Status = 'connecting';
  let view: RoomView | null = null;
  let rev = -1;
  let attempt = 0;
  let name = options.name;
  let done = false;

  const setStatus = (next: Status, detail?: string): void => {
    status = next;
    options.onStatus(next, detail);
  };

  // Said before anything is awaited, so a caller wiring a spinner hears the
  // first state rather than having to read it back.
  setStatus('connecting');

  if (!isCode(code)) {
    // Checked here rather than at the room, because a code that cannot name a
    // room should not cost a round trip to find out.
    setStatus('closed', 'That is not a code');
    options.onError('NO_SUCH_ROOM', 'That is not a code');
    return frozen();
  }

  function frozen(): Connection {
    return {
      send: () => {},
      leave: () => {},
      close: () => {},
      get status() {
        return status;
      },
      get view() {
        return view;
      },
    };
  }

  function url(): string {
    const base = options.baseUrl.replace(/\/+$/, '').replace(/^http/, 'ws');
    return `${base}/rooms/${code}/socket`;
  }

  function start(): void {
    if (done) return;
    const ws = open(url());
    sock = ws;
    let everOpened = false;

    ws.onopen = () => {
      everOpened = true;
      attempt = 0;
      setStatus('joining');
      const token = store.get(tokenKey(code));
      ws.send(
        JSON.stringify({
          t: 'join',
          code,
          name,
          ...(token === null ? {} : { token }),
        } satisfies Intent),
      );
    };

    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      let msg: Message;
      try {
        msg = JSON.parse(event.data) as Message;
      } catch {
        return;
      }
      receive(msg);
    };

    const dropped = (): void => {
      if (sock !== ws) return; // a socket we already replaced
      sock = null;
      if (done) return;
      attempt += 1;

      // A socket that never opened, for a room we were never seated in, is a
      // room that is not there — the object refuses the upgrade for a code it
      // has not claimed. Retrying that forever leaves somebody who mistyped a
      // code watching "Connecting" with nothing to act on, which is how this
      // came to be written. A few goes first, because a first connection can
      // also lose a race with a flaky network.
      if (!seated && !everOpened && attempt >= FIRST_TRIES) {
        options.onError('NO_SUCH_ROOM');
        shut('closed');
        return;
      }

      setStatus('reconnecting');
      // Once seated the seat is held, so coming back is the normal case rather
      // than an error, and there is no attempt limit: a phone in a tunnel does
      // come out of the tunnel.
      delay(backoffMs(attempt), start);
    };
    ws.onclose = dropped;
    ws.onerror = dropped;
  }

  function receive(msg: Message): void {
    switch (msg.t) {
      case 'joined':
        // The room says which protocol it speaks and, until now, nobody
        // listened. The page and the room deploy separately, so after every
        // release there is a window where an open tab is older than the room
        // it is talking to — and a client drawing a field the room has never
        // sent crashes instead of saying anything. Refusing here turns that
        // into one sentence asking for a reload.
        if (msg.version !== PROTOCOL_VERSION) {
          options.onError('VERSION', `Room speaks v${msg.version}, this page v${PROTOCOL_VERSION}`);
          shut('closed');
          return;
        }
        name = name.trim();
        seated = true;
        store.set(tokenKey(code), msg.token);
        setStatus('joined');
        return;
      case 'room':
        // Frames can overtake each other on a reconnect; `rev` is monotonic, so
        // a stale one is dropped without being read.
        if (msg.rev <= rev) return;
        rev = msg.rev;
        view = msg.v;
        if (status !== 'joined') setStatus('joined');
        options.onRoom(msg.v);
        return;
      case 'error':
        options.onError(msg.code, msg.detail);
        // `NOT_JOINED` means two different things depending on when it arrives.
        // Answering an intent, it is a seat that went away and the reconnect
        // will sort it out. Answering our own `join`, it is the room saying no
        // — the host removed us — and retrying for ever would mean a kicked
        // player watching the same refusal scroll past until they closed the
        // tab. The token is deliberately *not* cleared: clearing it would make
        // a reload a way back in, which is the whole thing a removal is for.
        if (FATAL.has(msg.code) || (!seated && msg.code === 'NOT_JOINED')) {
          // A name already taken is not worth retrying with the same name, and
          // a room that does not exist will not start existing.
          if (msg.code === 'NAME_TAKEN' || msg.code === 'BAD_NAME') {
            store.clear(tokenKey(code));
          }
          shut('closed', msg.detail);
        }
        return;
      case 'ping':
        sock?.send(JSON.stringify({ t: 'pong' } satisfies Intent));
        return;
      default: {
        const unreachable: never = msg;
        throw new Error(`No handler for ${JSON.stringify(unreachable)}`);
      }
    }
  }

  function shut(next: Status, detail?: string): void {
    done = true;
    const ws = sock;
    sock = null;
    ws?.close();
    setStatus(next, detail);
  }

  start();

  return {
    send(intent) {
      // Dropped frames are not queued on purpose: an intent sent into a dead
      // socket is a move made against a state the room may have moved past, and
      // the next view is the whole truth anyway.
      if (status === 'joined' || status === 'joining') sock?.send(JSON.stringify(intent));
    },
    leave() {
      if (status === 'joined') sock?.send(JSON.stringify({ t: 'leave' } satisfies Intent));
      store.clear(tokenKey(code));
      shut('closed');
    },
    close() {
      shut('closed');
    },
    get status() {
      return status;
    },
    get view() {
      return view;
    },
  };
}
