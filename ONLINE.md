# Impostor online — design and implementation

A proposal for playing the same game with friends who are not in the room: a
session code, a group chat, typed clues in turn order, open discussion, then the
vote.

It exists because [ROADMAP.md](ROADMAP.md) files networked multiplayer under
"probably not", and that entry deserves either a better argument or a
replacement. What follows is the replacement — including the parts of the
original objection that survive, because one of them does.

- **Status:** milestones 1-3 built and verified. A whole round now runs on the
  server; the clients are next. The decisions below are settled.
- **Deployed:** `https://impostor-room.saifab642.workers.dev` — Durable Objects
  and the SQLite migration both accepted on the Workers Free plan, and a member
  verified surviving a real hibernation eviction with their seat and the frame
  counter intact.
- **Scope:** web first. Android is addressed in [Android](#11-android), and it is
  not free.
- **Assumes you have read** [CONTRIBUTING.md](CONTRIBUTING.md) — this document
  breaks two of its pinned decisions on purpose and says so where it does.

---

## Decisions taken

Settled before implementation, so they are not re-argued mid-build. Each is
expanded where it belongs below; this is the index.

| # | Decision | Where |
|---|---|---|
| 1 | **Cloudflare Durable Objects**, one room per session code, engine shared with the site. Free tier, SQLite-backed, hibernating while idle. | [§4](#4-architecture) |
| 2 | **Full text mode is the first target.** Companion mode becomes a lobby toggle added at the end, not a staging post. | [§5](#5-two-modes-one-build-order) |
| 3 | **npm workspaces — `shared/`, `web/`, `worker/`.** `game/` moves out of the web app into a package both depend on. | [§4](#repo-layout) |
| 4 | **Identity is a typed name plus a hidden device token.** No accounts, no email, nothing personal stored. | [§4](#rooms-codes-and-identity) |
| 5 | **Rooms persist**, with their code and an accumulating scoreboard, so a group reuses one code week to week. The round inside them does not. | [§4](#rooms-codes-and-identity) |
| 6 | **Ghosts watch and talk among themselves**, never to the living — and a ghost impostor is still never sent the word. | [§8](#settled-decisions) |
| 7 | **An abstention is a ballot for nobody**, and the tie rules apply unchanged. | [§9](#9-failure-is-the-feature) |
| 8 | **Any out impostor may submit the final guess**, first submission final, 60-second clock, private channel. | [§8](#settled-decisions) |
| 9 | **The clue turn clock is 30 seconds**, and a timeout forfeits as a blank clue. | [§7](#clue-lap-rules-this-forces) |
| 10 | **Verdict screens advance by themselves.** No screen waits on a human, so no dropped phone can stall the round. | [§8](#settled-decisions) |
| 11 | **Every phase has an end**, not only the verdicts: a clue lap, a discussion, a reveal and the final guess all expire. The vote is the one exception. | [§8](#every-phase-has-an-end) |
| 12 | **A stored room is brought up to date when it is read.** Rooms outlive the code that wrote them. | [§9](#rooms-outlive-the-code) |

Two things were considered and declined, and the reasons are recorded so they
stay declined: **host-as-server** ([§4](#alternatives-considered)) and **public
matchmaking with strangers** ([§8](#settled-decisions)).

---

## 1. What the roadmap gets right, and what it gets wrong

The existing entry makes two claims. One holds.

> It loses the thing that makes a pass-the-phone game work, which is that
> everyone is in the same room reading each other's faces.

**This is true and there is no engineering answer to it.** Social deduction runs
on hesitation, eye contact and the half-second before somebody answers. A text
box deletes all of it. An online round is a *different, thinner game* — closer to
a puzzle than a party — and anyone who builds this should expect the first
playtest to feel flat compared to the same group around a table.

Two things make it worth building anyway, and neither is "the local game was not
good enough":

- **The group that cannot meet.** Friends in three cities do not have the local
  option at all. For them the comparison is not table-versus-online, it is
  online-versus-nothing.
- **Voice closes most of the gap.** A group on a Discord or FaceTime call while
  the app handles only the secret parts gets the faces back. This is
  [Companion mode](#5-two-modes-one-build-order) — shipped last, as a toggle, but
  it is the answer to this objection rather than a lesser version of the game.

> This would be a rewrite of the state layer, not an addition — local-first and
> authoritative-server are opposite architectures.

**This is half wrong, and the half it gets wrong is the expensive half.**
`session.ts` is indeed local-first and would be rewritten. But `game/` — the
actual ruleset — is already written in exactly the form an authoritative server
wants:

```ts
export function castBallot(state: RoundState, voterId: number, suspectId: number): RoundState
export function closeVote(state: RoundState): RoundState
export function resolveElimination(state: RoundState, rng: Rng = defaultRng): RoundState
```

Pure functions, immutable state, injected randomness, no clock, no storage, no
DOM. The rule in `CONTRIBUTING.md` that `game/` carries no Android imports was
written to make the rules unit-testable without an emulator. It happens to also
make them runnable on a server without a line changed. That is the single
largest cost in this project and it is already paid.

So the real sentence is: **the ruleset ports for free; the session layer, the
view layer and the failure handling are the work.**

---

## 2. The one new invariant

Everything difficult about this feature is one sentence.

> **The server never sends `RoundState` to a client. It sends
> `view(state, playerId)`.**

`RoundState` holds `secret.word`, every player's `role`, and the live `ballots`
map. On one shared phone that is safe, because the screen only ever renders one
player's card and the rules enforce it. Over a socket it is not safe at any
layer: whatever the client *renders*, the client *has*, and any player can read
it in DevTools in four keystrokes.

This invariant deserves to sit beside "the round in progress is never written to
storage" in `CONTRIBUTING.md`, for the same reason — it is one line of code away
from being broken by somebody being helpful.

```ts
/** Everything one player is allowed to know. Never the round itself. */
export interface PlayerView {
  readonly you: {
    readonly id: number;
    readonly name: string;
    readonly role: Role;
    readonly alive: boolean;
    /** The secret word, or null — an impostor is never sent it. */
    readonly word: string | null;
    /** This impostor's own hint, never another's. */
    readonly hint: string | null;
    /** Empty unless the table enabled partner reveal. */
    readonly partners: readonly string[];
  };
  readonly table: readonly {
    readonly id: number;
    readonly name: string;
    readonly alive: boolean;
    readonly connected: boolean;
    /** Only once elimination has revealed it, or the round is over. */
    readonly role: Role | null;
  }[];
  readonly phase: PublicPhase;
  readonly clues: readonly ClueEntry[];
  readonly chat: readonly ChatEntry[];
  /** That a ballot is in, never whose or for whom. */
  readonly ballotsIn: number;
  readonly youHaveVoted: boolean;
  readonly secondsLeft: number | null;
}
```

Note what is absent and why:

| Absent | Because |
|---|---|
| `secret.hints` (the full set) | Three hints per word; holding all three narrows the word for an impostor. Each impostor gets only their own. |
| `secret.category` | Innocents may see it — they know the word anyway. An impostor must not: one of six categories is a large hint, and it is exactly the thing the hint is calibrated *not* to give. |
| Other players' `role` | The game. |
| `ballots` | A live tally is a coordination channel. Count only. |
| `impostorHints` (the map) | Its *size* is the impostor count — which the table knows — but its keys are the impostor ids. |

`PublicPhase` is `Phase` with the private fields stripped: `vote` carries a count
rather than a ballot map, `reveal` carries how many cards are still face down
rather than which. Writing it as a separate type rather than a redaction pass is
deliberate — a redaction that forgets a field fails open, a type that omits it
fails to compile.

### Test it the way the rules are tested

The project's habit is to assert invariants rather than trust them, and this one
is unusually easy to assert:

```ts
test('no view leaks the word to anyone who should not have it', () => {
  for (const state of everyReachablePhase()) {       // reuse engine.test.ts fixtures
    for (const p of state.players) {
      const wire = JSON.stringify(view(state, p.id));
      const entitled = p.role === 'INNOCENT' || state.phase.kind === 'over';
      expect(wire.includes(state.secret.word)).toBe(entitled);
      for (const other of state.players) {
        if (other.id !== p.id) expect(wire).not.toContain(`"role":"${other.role}"`);
      }
    }
  }
});
```

A string search over the serialised wire format, not a field-by-field check: the
point is to catch the field somebody adds in six months, not the fields that
exist today.

---

## 3. What the ruleset already supports, untouched

Worth stating plainly, because it is most of the game:

- **Dealing.** `deal()` runs on the server exactly as written. Fisher–Yates,
  independent hint draws per impostor, the `playerCount / 3` impostor cap.
- **Voting.** `castBallot(state, voterId, suspectId)` is already keyed by voter.
  Locally the ballots arrive one at a time because the phone is passed; online
  they arrive simultaneously from twenty sockets. **The engine needs no change
  for this** — `voteComplete()` already tests `ballots.size === alive().length`,
  which is order-independent. Simultaneous secret ballot was already supported;
  it simply had no way to happen.
- **Counting, ties, the tie-break lap, parity, the final guess, scoring.** All
  unchanged. `closeVote`, `resolveElimination`, `submitGuess` and `awardPoints`
  are called by the server instead of by `main.ts`.
- **Determinism.** `seeded()` already exists for the tests. A server that logs
  the seed and the input sequence can replay any reported round exactly, which is
  the only realistic way to debug "it said I won and I didn't".

The engine changes needed for online are confined to the clue lap, in
[section 7](#7-the-clue-lap--the-only-real-rule-change).

---

## 4. Architecture

### The shape

One authoritative room per session code. It owns the `RoundState`, applies
engine functions to validated player intents, and fans out one tailored
`PlayerView` per connected socket. Clients hold no game state at all — they hold
the last view they were sent and render it. The web client is already a pure
`render(state)` state machine, so this is the smallest possible change to the
view layer: the state it renders stops being local and starts arriving over a
socket.

```
  phone A ─┐                      ┌─ view(state, 0) ─→ phone A
  phone B ─┤                      ├─ view(state, 1) ─→ phone B
  phone C ─┼─ intents ─→ [ ROOM ] ┼─ view(state, 2) ─→ phone C
  phone D ─┤              ↑  ↓    ├─ view(state, 3) ─→ phone D
  phone E ─┘         RoundState   └─ view(state, 4) ─→ phone E
                     + game/ engine, unchanged
```

### Recommended stack

**Cloudflare Workers + Durable Objects, with the WebSocket Hibernation API.**

| | |
|---|---|
| Room | one Durable Object per session code |
| Transport | WebSocket, JSON frames |
| Shared code | `web/src/game/` imported directly by the Worker |
| Reconnect | player token in `localStorage`, room state in DO storage |
| Cost at your scale | £0 |

The reasons, in order of weight:

1. **A Durable Object is a single-threaded actor with a durable identity.** That
   is a one-to-one match for "one room, one authoritative `RoundState`, no
   locking". Routing by session code is the platform's job, not yours — no
   sticky sessions, no Redis, no "which box is room ABCD on".
2. **The engine runs unmodified.** A Worker is JavaScript. `game/` is
   framework-free TypeScript with no DOM imports. There is no port, no second
   implementation and no third test suite. Choosing Go or Kotlin on the server
   would mean writing the ruleset a *third* time — and the project already
   documents how much work it takes to keep two honest.
3. **Idle rooms cost nothing.** Hibernation keeps the sockets open while the
   object is evicted from memory, which matters for a party game where a lobby
   sits open for twenty minutes while people arrive.
4. **No server to operate.** The project currently has zero running
   infrastructure — GitHub Pages and an APK. A game that needs a VPS babysat is
   a game that dies when the card expires.

**One trap in hibernation.** When a DO hibernates, in-memory state is gone; only
what you wrote to storage survives. So an active round must either be persisted
on every transition or kept awake. Persist it — crash-safe reconnect is worth
more than the writes, and the writes are tiny. This *does* mean the secret word
is written to disk during a round, which looks like a violation of the pinned
rule. It is not, and the difference is worth getting right:

> The local rule exists because **the storage is handed to the impostor**. A
> round written to `localStorage` is readable by the next player to hold the
> phone. Server storage is a different trust domain — no player can read it. The
> online form of the rule is not "never write the word", it is **"never send the
> word to a client not entitled to it", plus "delete the room's storage when the
> round ends"**.

Copying the rule literally would be cargo cult; restating it for the new trust
boundary is the actual discipline.

### Repo layout

`game/` moves out of the web app and into a package both the site and the Worker
depend on. npm workspaces, no build tooling beyond what Vite and Wrangler already
bring:

```
impostor/
  package.json          # workspaces: ["shared", "web", "worker"]
  shared/
    src/
      game/             # moved verbatim from web/src/game/
      view.ts           # view(state, playerId) -> PlayerView
      protocol.ts       # Intent, Message, PlayerView, PublicPhase
    package.json        # name: "@impostor/shared"
  web/                  # the site, imports @impostor/shared
  worker/               # the room, imports @impostor/shared
  app/                  # Android, untouched
```

The alternative — leaving `game/` in place and pointing a path alias at it from
`worker/` — is less work today and reads backwards: the server would depend on a
directory inside the web app, and the rules would belong to the client that no
longer owns them. The move is a one-off cost that buys correct ownership.

Three things it touches, so they are not a surprise:

- **`web/vite.config.ts`** needs the workspace resolved. Vite handles workspace
  packages natively; no alias gymnastics required.
- **`web/scripts/sync-words.mjs`** generates `words.generated.ts` from the Kotlin
  source and **CI fails if the two drift**. Its output path moves into `shared/`.
  This script is load-bearing for the one-rulebook guarantee — move it carefully
  and check the CI step still fails when it should.
- **`.github/workflows/pages.yml`** builds `web/` and publishes it. With
  workspaces the install happens at the root. The Worker deploys separately via
  `wrangler`, on its own workflow or by hand.

The rules test suite moves to `shared/` with the code it tests. That is the
point: **one package owns the rulebook, and both consumers import it.**

### Rooms, codes and identity

**A room is a Durable Object named by its code.** Codes are 4 characters from an
alphabet with no `O`, `0`, `I`, `1`, `5` or `S` — the pairs people mis-hear when
reading a code aloud over a call. That is 810,000 codes — 30⁴, not the "roughly
1.2 million" an earlier draft of this document claimed — which is still far more
than a party game will hold at once. Generate, ask that code's room to claim
itself, retry on collision; claiming inside the object makes it atomic, because
a Durable Object handles one request at a time.

**No lookalike is corrected after the fact.** A first pass mapped a typed `O`
onto `Q` and `S` onto `2`, which is a guess at what somebody meant — and a wrong
guess drops them into a stranger's lobby instead of telling them to check the
code. Leaving the lookalikes out of the alphabet is the fix; "correcting" them
afterwards is a second, worse one. Spaces and dashes *are* stripped, which is
safe because it can only turn a code into itself or into nonsense, never into a
different valid code.

```ts
const ALPHABET = 'ABCDEFGHJKLMNPQRTUVWXYZ2346789';   // 30 chars, no lookalikes
```

Invite link: `https://whoissaaif.github.io/impostor/#/j/ABCD`. The hash form
matters — GitHub Pages serves static files and has no router, so a path like
`/j/ABCD` would 404 while a hash is handled entirely in the client.

**A player is a typed name plus a hidden device token.** No accounts, no email,
nothing personal stored anywhere:

- On first join the client generates an opaque random token
  (`crypto.randomUUID()`), keeps it in `localStorage`, and sends it with every
  `join`.
- The room maps `token -> playerId`. A reconnect with a known token restores the
  same seat, the same role and the same card.
- The name is typed per join and is **display only**. Two players may not share
  one in a room, which is the same rule `validate()` already enforces locally.

What this deliberately does not do: identify a person. A token is a *device*, so
a player who joins from their laptop and then their phone is two players, and
clearing site data loses the seat. That is an acceptable cost for storing nothing
about anybody — and the mitigation is cheap, because the host can kick a stale
seat from the lobby.

**The token is not a secret worth protecting**, and it is worth being clear about
why. It proves "I am the device that joined as Ben". It does not gate the secret
word — the projection does. So a leaked token costs you a seat, not a round, and
there is no need for signing, rotation or an expiry policy.

**Rooms persist; rounds do not.** A room keeps its code, its roster, its house
rules and an accumulating scoreboard, so Friday's group reuses the same code next
week. What it does not keep is a finished round:

| Lives in room storage | Deleted when the round ends |
|---|---|
| code, created-at, host | `RoundState` |
| roster: token, name, seat | the secret word |
| house rules | roles, hints, ballots |
| scoreboard, rounds played | the clue log (kept only until the result is shown) |
| the last result, for the lobby | |

Eviction happens two ways. A room whose **last member leaves** is deleted at
once: nothing in it is worth the storage and the code should go back in the
pool. A room that merely goes quiet is kept, and deleted only once **30 days**
have passed with nobody in it — an alarm rescheduled every ten minutes does the
checking. A room idle within an evening keeps its code, which is the whole point
of persistence. Worth stating in the UI: a group that comes back after two
months to a dead code should have been told.

**One member, one socket.** A second tab joining with the same token takes the
seat over and the first socket is closed, rather than the two sharing it. Two
live sockets for one member means two copies of a reveal card and no way to say
which one the person is actually reading.

**`rev` is stored, not held in a field.** Hibernation evicts the object between
messages, so a counter in memory restarts at zero and sends every client
backwards in time. It lives in the record with everything else.


### Alternatives considered

**WebRTC peer-to-peer, host as authority — rejected.** Tempting: no server, no
bill. Fatal: the host is a *player*. Whoever holds the authoritative state can
read every role and the secret word, and in a deduction game the referee cannot
be a contestant. There is no way to fix this with obfuscation; the state has to
be in the host's process to be used. (Commitment schemes and threshold
cryptography can technically do dealer-less dealing. For a party game played by
five friends, that is a research project in place of a weekend.)

**Supabase Realtime / Firebase broadcast — rejected for the same reason.** The
broadcast channel pattern puts the state in the clients and the database in the
middle. Workable for chat, not for secrets. Postgres row-level security *can*
enforce per-player reads, but then the game logic has to live in SQL functions,
which means — again — a second implementation of the ruleset, in the language
least suited to a sealed `Phase` union.

**Node + `ws` on Fly.io or Render — viable fallback.** Same architecture, same
shared engine, more operations: sticky routing or a shared store, a process to
keep alive, a bill. Pick this only if Cloudflare's platform is unacceptable for
another reason. The protocol below is transport-agnostic, so this is a
substitution, not a redesign.

**PartyKit — viable, and faster to start.** It is Durable Objects with a nicer
developer experience. The cost is a dependency between you and the platform you
are already on. Reasonable for a prototype; I would not carry it to release.

**Long-polling / HTTP + SSE — rejected.** Works, and avoids WebSocket plumbing.
But the clue turn and the vote both want sub-second feedback in both directions,
and the chat makes it a non-starter.

---

## 5. Two modes, one build order

Two ways to play online, and the decision is to build the second one first.

### Mode B — Full online (the brief, and the first target)

A group chat, sequential typed clues with a turn prompt, a clue log, timed
discussion, then the vote. This works for a group with no voice call at all, and
it unlocks the one feature the local game can never have — **a clue log** (see
[section 7](#7-the-clue-lap--the-only-real-rule-change)).

### Mode A — Companion (a toggle, added later)

**The app deals and tallies; the people talk.** Everyone joins by code, each
device shows that player its own card, and clues are still *spoken* — over
whatever call the group is already on. The app runs the lap clock, collects the
secret ballot, counts it, reveals the elimination and keeps the scoreboard.

It keeps every pinned decision in `CONTRIBUTING.md` intact, including "clues are
spoken, never typed" and "a lap is timed as a whole". Once Mode B works this is a
lobby toggle over the same room and the same engine: the clue phase keeps
`turn: null` and the host ends the lap, exactly as local play does today.

### Why this order, and what it costs

Companion mode is the cheaper build and was the original recommendation here —
roughly 40% of the work, playable soonest, every line reused. **The decision was
to go straight to full text mode anyway**, and the honest consequence is written
into [the milestones](#13-milestones): nothing is playable until milestone 4
instead of milestone 3, so the first real playtest lands at the end of week three
rather than week two.

What the decision buys is that the hard mode is designed first. Companion mode is
a strict subset — fewer channels, no turn pointer, no clue log — so adding it to a
working text implementation is a toggle, whereas growing text out of Companion
mode means revisiting the clue phase, the chat gating and the ghost channel after
they have already shipped. Building the superset first is more work up front and
less rework overall.

---

## 6. Protocol

JSON frames, one envelope each way. Versioned from the first commit, because a
client in a browser tab is older than the server roughly always.

### Client → server (intents)

An intent is a *request*, never a state change. The server validates it against
the phase, the sender's identity and the rules, then applies the engine
function — or ignores it.

```ts
type Intent =
  // --- lobby
  | { t: 'join'; code: string; name: string; token?: string }
  | { t: 'rename'; name: string }
  | { t: 'ready'; ready: boolean }
  | { t: 'kick'; playerId: number }                 // host only
  | { t: 'rules'; patch: Partial<HouseRules> }      // host only
  | { t: 'deal' }                                   // host only
  // --- round
  | { t: 'seen' }                                   // my card is read
  | { t: 'clue'; text: string }                     // mode B, my turn only
  | { t: 'spoken' }                                 // mode A, host ends the lap
  | { t: 'chat'; text: string }
  | { t: 'vote'; suspectId: number }
  | { t: 'guess'; text: string }                    // final guess, impostors only
  | { t: 'next' }                                   // host advances a verdict screen
  // --- housekeeping
  | { t: 'pong' };
```

### Server → client

```ts
type Message =
  | { t: 'joined'; you: number; token: string; code: string }
  | { t: 'view'; v: PlayerView; rev: number }        // the whole view, every time
  | { t: 'error'; code: ErrorCode; detail?: string }
  | { t: 'ping' };
```

**The server sends the whole view, not a delta.** Deltas would be smaller and are
not worth it: a view for twenty players is under 4 KB, the state changes a few
times a minute rather than sixty times a second, and a delta stream has to be
reconciled on reconnect — which is precisely the moment things are already going
wrong. `rev` is a monotonic counter so a client can drop an out-of-order frame
without reasoning about what it contains.

### Validation is where the game is kept honest

Every intent passes three gates before it reaches `game/`:

1. **Identity** — the socket is bound to a player id at `join`. A `vote` frame
   carries no voter id; the server knows who sent it. Nothing a client sends can
   claim to be somebody else.
2. **Phase** — `{ t: 'clue' }` outside a clue lap is an error, not a no-op, and
   `{ t: 'clue' }` from somebody who is not the current speaker is an error too.
   This is the same `expectPhase` guard the engine already has, moved one layer
   out so a bad frame never reaches it.
3. **Rules** — then the existing engine call, which throws on anything it does
   not like (`'Cannot vote for yourself'`, `'Eliminated players hold no
   ballot'`). Those throws become `error` frames instead of crashing the room.

The honest summary: **a hostile client should be able to do nothing except play
badly.** The one thing it can always do is read its own view, which is why the
view is the security boundary and not the UI.

---

## 7. The clue lap — the only real rule change

`CONTRIBUTING.md` pins two decisions that the brief reverses:

> **Clues are spoken, never typed.** The app therefore records no clue history.
> Do not add a clue log without asking.

> **A clue lap is timed as a whole, not per speaker.** `Phase.Clue` therefore
> does not know whose turn it is.

Both rules have a *reason*, and in both cases the reason is about a shared
device in a shared room:

- Timing per speaker "reads as pressure on that player rather than pace for the
  table", and it required the app to know whose turn it was — which it had no
  other use for, because **the table can see whose turn it is**.
- Clues are spoken because speech is what a party is made of.

Online, the premise under both reasons is gone. Nobody can see whose turn it is,
so the app has to say. And in Mode B nobody is speaking at all. So:

**Online mode gets a turn pointer. Local mode keeps none.** Expressed in the
type, so it cannot drift:

```ts
| {
    readonly kind: 'clue';
    readonly lap: number;
    readonly starterId: number;
    readonly tieBreak: boolean;
    /**
     * Whose turn it is, online. null when the table is in one room and passes
     * one device: there is nobody to tell, and a per-speaker clock reads as
     * pressure on whoever is holding it. See CONTRIBUTING.md.
     */
    readonly turn: { readonly speakerId: number } | null;
  }
```

A nullable sub-record rather than an optional `speakerId`, because the null is
*meaningful* — it is the local rule, written down in the one place that cannot
be forgotten.

Note what is **not** in there: a deadline. `game/` imports no clock and must not
start. The per-turn clock lives beside the state in the room, exactly as the lap
clock already lives beside the session in `main.ts`:

```ts
let timerKey = '';
let deadline = 0;   // wall-clock, so a backgrounded tab resumes correctly
```

### Two engine functions to add

```ts
/** Opens a lap with a turn pointer. The online twin of startClueCycle. */
export function startClueTurns(state: RoundState, rng: Rng = defaultRng): RoundState;

/**
 * Records one clue and hands the turn on; ends the lap when it returns to the
 * starter, which is the only thing that ends an online lap early.
 */
export function submitClue(state: RoundState, playerId: number, text: string): RoundState;
```

`submitClue` walks `speakingOrder(state)` — which already exists and already
starts from `starterId` — and calls the existing `endLap()` when the order is
exhausted. So the lap tail, the lap-to-lap advance, the hand-off to discussion
and the tie-break rejoin are all reused rather than rewritten.

### The clue log, which is the prize

```ts
export interface ClueEntry {
  readonly playerId: number;
  readonly lap: number;
  readonly text: string;
  /** True when the clock ran out and the server entered a blank for them. */
  readonly forfeited: boolean;
}
```

`ROADMAP.md` lists "the app can never show clue history" under known issues, as
"the honest cost of the design". Typed clues pay that cost off. **This is the one
thing the online game is strictly better at**, and it should be leaned into:
the clue log, pinned above the chat, every lap, every player, in order. "What did
Ben say again?" stops being a memory test.

It also changes the game's texture, and the change should be expected rather than
discovered: with a written record, contradictions are provable. Rounds will get
more forensic and less intuitive. That is a real shift in what the game *is*, and
a second argument for keeping Mode A available for groups who want the original.

### Clue-lap rules this forces

Settled, with the reasoning kept so the numbers are not re-argued from scratch.

| Question | Decision | Why |
|---|---|---|
| Per-turn clock? | **Yes — 30 seconds**, as a new `turnTimerSeconds` beside the existing `LAP_TIMER_CHOICES` idiom | Without it one absent player stalls four others indefinitely. The objection to per-turn timing was about pressure in a room; a stall online is worse. 30 s keeps a five-player lap under three minutes and leaves little room to go and search the hint in another tab. |
| Timeout behaviour | Server enters a blank clue, `forfeited: true`, turn moves on | Visible, fair and self-explanatory. Silent skipping reads as a bug. |
| One word enforced? | Trim, collapse whitespace, reject anything with a space, cap at 24 chars | The rule has always been one word. Typing makes it enforceable for the first time — take the win. |
| Edit a submitted clue? | No | A record that can be revised is not a record. |
| May an impostor pass? | No | Passing is a confession, so it is not a real option; forfeiting via the clock is already the escape hatch and it costs them. |
| Does the chat open during a lap? | No. Only the speaker may post, and only their clue | Otherwise the lap is just chat with extra steps, and the clue log fills with noise. |

A twenty-player lap at 30 seconds a head runs to ten minutes in the worst case,
which is long. In practice most clues arrive well inside the clock, and the lap
ends the moment the turn returns to the starter — the timer is a backstop for
absence, not a pace.

## 8. The round, phase by phase

What each phase becomes. `*` marks what is new or changed.

| Phase | Local today | Online |
|---|---|---|
| **lobby** `*` | the setup screen on one device | a room: who has joined, who is ready, host-only rules and roster, the invite code and link. A phase of the *room*, not of `Phase` — the round does not exist yet, so it stays out of the union, exactly as `Screen` does today. |
| **reveal** | card grid, pass the phone, hold each card | each player sees only their own card. `seenPlayerIds` already drives this; the grid becomes "3 of 5 have looked". The hold-to-reveal gesture stays but as a **tap to turn**: the cover existed because the device was being handed over, and on your own phone the remaining threat is somebody beside you, which a tap handles. The accessibility work behind it — `display: none` rather than opacity, both faces removed from the tree — stays regardless. |
| **clue** `*` | lap timed as a whole, app names only the starter | turn pointer, per-turn clock, typed clue, clue log. Mode A keeps the local behaviour with the host ending the lap. |
| **discussion** | a timer and a button | the chat opens to every living player. Timer advisory as it is now; the host may open the vote early. |
| **vote** | one ballot at a time, phone passed | **simultaneous secret ballot.** No engine change. Everyone sees `ballotsIn` rising, nobody sees whose or for whom. |
| **tieVoided** | tie screen, then the tie-break lap | same, broadcast. The tie-break lap gets a turn pointer like any other. |
| **elimination** | role revealed, parity meter | same, broadcast, with a beat before `next` so the reveal lands. |
| **finalGuess** `*` | impostors confer aloud, one guess typed | the out impostors get a **private channel** and one shared guess box. First submission is final — see below. |
| **over** | result, award, scoreboard | same, plus the full clue log and every role revealed. Room returns to lobby for the next round. |

### Settled decisions

Things the local game answered by having people in a room, which now have an
answer in code.

**Who speaks for the impostors in the final guess?** A private impostor channel
opens the moment the phase does, with one shared guess field that **any** out
impostor may submit. First submission is final, on a 60-second clock. Designating
one guesser — the last caught, say — is fairer in theory and worse in practice,
because that player may be exactly the one who disconnected. "Collective" in the
local rulebook meant conferring aloud; online it means a channel and a shared
box.

**May eliminated players read the chat?** They watch the round and get a **ghost
channel** among themselves. They may never post to the living. A dead player who
can see nothing closes the tab, and a party game where being out means ten
minutes behind a blank screen is a party game nobody finishes.

One trap this creates, and it is easy to miss: **a ghost impostor must still not
learn the word.** Elimination reveals a role, not the answer — the whole final
guess depends on the impostors not knowing it. So the ghost channel is *not* a
place where the projection relaxes; `view()` keeps withholding the word from an
eliminated impostor exactly as it did from a living one, and the leak test should
assert it for dead players too.

**Who is the host, and what happens when they leave?** Host is whoever created
the room; on disconnect it passes to the longest-connected remaining player
automatically, announced in the chat. Seat order *is* that order, because the
roster is append-only while people stay. Host powers are deliberately thin —
rules, roster, kick, deal, and advancing verdict screens — so a migration
mid-round changes nothing about the game. Do not let the host start a round,
abandon it, and strand four people.

**No screen waits on a human.** The verdict screens — an elimination, a voided
tie — pause so the table can read them, and then move on by themselves after a
few seconds. The host does not advance them, and there is no Next button that
somebody has to be holding a working phone to press.

This started as a question about telling a new host that a button had moved to
them, and the better answer was to delete the button. A screen that waits on one
named person is a screen that stalls when that person's phone dies, and the
message "you are in charge now" does not help if they have gone to the kitchen.
What it costs is the feeling of somebody running the game, and a fixed reading
time rather than one the table chooses — worth it, because the failure it
removes is the one that ends an evening.

<a id="every-phase-has-an-end"></a>

**And the same reasoning reaches further than verdict screens.** Once nothing may
wait on a person, every phase needs an end, because every phase was waiting on
one:

| Phase | Ends when | Why that, and not a person |
| --- | --- | --- |
| Reveal | all cards read, or **90s** | A player who never looked does not know the word. A bad round for them; no reason to strand four others. |
| Clue lap | the lap timer, per lap | Already a rule. What is new is that each lap carries its own deadline, so one lap's alarm cannot end the next. |
| Discussion | the discussion timer, or **120s** | The rule is optional on a device because a human ends it. Online, 120s is what "off" means. |
| Vote | every living, present player has cast | **The one phase with no clock.** An absence already abstains, so there is nothing for a timer to rescue. |
| Tie voided / Elimination | **8s** | The verdict screens. Long enough to read, short enough that nobody waits. |
| Final guess | **60s**, then counted wrong | They had a minute and a private channel. |

The reveal and the discussion are the two that would otherwise hang for ever,
and neither was obvious from the device's rules — on a device somebody always
presses something.

It also decides a piece of groundwork: the room needs a **timer** it can trust,
not just for this but for the lap clock, the discussion clock and the 30-second
turn. One scheduler, driven by the object's alarm, rather than four ad-hoc
timeouts.

Two further details settled while building the lobby. Migration is
**immediate**, so the room is never hostless; and it is **not reversed** when the
original host reconnects,
because a flaky connection would otherwise shuffle the powers back and forth
under whoever was mid-action. The cost is churn on a brief dropout, which is
affordable precisely because the powers are thin. The alternative — waiting out
the grace window before migrating — needs a timer, and buys little.

**Seats close up when somebody leaves, and freeze during a round.** A member's
id is their position in the roster, not an identity; the token is the identity,
and no member is ever sent another's. Leaving the lobby removes a member and
renumbers the seats below them, which is safe there and would not be mid-round,
so the roster is frozen once a round is dealt.

**Does an online round feed the local scoreboard?** No. A room keeps its own
scoreboard, keyed by player token, and it persists with the room. Merging into a
local `SavedGame` would mean reconciling rosters by name across devices, which is
a synchronisation problem with no upside. Two scoreboards, kept apart and
labelled as such in the UI.

**Is there matchmaking with strangers?** **No, and this is load-bearing.**
Invite-only by code, no public room list, no discovery. The moment strangers can
be put in a room with a free text box, you own a content moderation problem —
reports, blocks, a policy, an appeals path, a legal position on minors — and that
obligation is larger than the entire rest of this document. A party game for
friends does not need it. Declining it once, in writing, is cheaper than
declining it repeatedly under pressure.
---

### Removing somebody, and how far it goes

The host may remove anybody but themselves, from the lobby only — mid-round the
roster is frozen at the deal and closing a seat would hand somebody else's card
to whoever shuffled into it. Two taps, because the rows are small and a phone is
being passed round a noisy room.

The part that is easy to get wrong: closing the socket is not removing anybody.
The client reconnects within seconds of any drop, which is the whole point of a
held seat, so a removal that only closes a socket lasts about as long as it
takes the phone to notice. The device token goes on a list the room keeps, and a
join carrying a barred token is refused.

Tokens, not names. Barring a name would mean a removed player could never be let
back without restarting the room, and anybody willing to clear their browser
storage was getting back in either way. So the door stops the accident and the
sulk, not a determined friend — which for a party game is the right amount of
door. The consequence worth stating plainly: a host who removes somebody by
mistake cannot undo it from the app. That player clears their site data, opens a
different browser, or the host starts a new room.

### One transcript, not two

A typed lap filled its own list while the chat sat empty beside it: the lap in
one place and the argument about it in another, which is two transcripts of one
conversation. Clues now go into the chat as well as the log, on the open channel
so a clue is never hidden from anybody, and marked — the same word typed during
the argument is not a move. The separate log stays on the screens *after* the
lap, where a chatter-free list of who said what is the thing nobody wants to
scroll back for; the lap screen itself no longer draws it, because during a lap
the two lists are the same list.

## 9. Failure is the feature

Pass-the-phone has no concept of a player going away. Online, it is the normal
case: phones sleep, trains go into tunnels, people answer the door. **Most of the
work in this feature is here, not in the rules**, and underestimating it is the
usual way a project like this stalls at 80%.

<a id="rooms-outlive-the-code"></a>

### Rooms outlive the code

A room is kept for thirty days and every deploy lands underneath it, so a record
read back from storage may have been written by a build that had never heard of
half its fields. A missing field reads as `undefined`, which walks straight past
a `!== null` guard and throws on the next property access.

This is not a hypothetical. The lobby build was deployed, rooms were created in
it, and the first run of the round build on top of them crashed in the alarm
handler on its first tick — `Cannot read properties of undefined (reading 'at')`,
because `deadline` did not exist when those rooms were written. Nothing in the
unit tests could have caught it: they all start from a record this build made.

So every read goes through `restore()`, which fills in what an older build did
not write and changes nothing it finds. **Every field added from here on belongs
in that function**, and the regression tests deliberately build a record in the
old shape by hand rather than by calling `blankRoom()` — a fixture made by the
current code cannot stand in for data made by the previous one.

| Failure | Handling |
|---|---|
| Socket drops mid-round | Player marked `connected: false`, shown greyed at the table. **They stay in the round.** A 90-second grace window. |
| Reconnect inside the window | `{ t: 'join', token }` restores the same player id and re-sends their view, secret word included if they are entitled to it. The token is in `localStorage`, never in the URL. |
| Grace window expires in a clue lap | Their turn forfeits as a blank clue and play continues. |
| Grace window expires at the vote | Their ballot abstains. `voteComplete` counts *living and present*, not merely living. **This is the one place a disconnect touches the rules**, because a round where one ballot never arrives otherwise hangs for ever. |
| Grace window expires anywhere else | Marked away. Still in the round; still counted for parity. |
| Player returns after the round ended | Joins the lobby as themselves; scoreboard intact. |
| Host leaves | Host migrates to the longest-connected player. |
| Everybody leaves mid-round | The round is dropped after 10 idle minutes and the room returns to its lobby, keeping the roster and scoreboard. The room itself survives — see [Rooms, codes and identity](#rooms-codes-and-identity). |
| Server restart / DO eviction mid-round | State is in storage; sockets reconnect; `rev` tells a client whether it missed anything. |

**An abstention is a ballot for nobody, and the tie rules apply unchanged.**
This is a decision, not a default, because it changes the arithmetic: four
ballots among five living players can tie where five could not, and a tie is
expensive in this game — the first is forgiven, the second hands the round to the
impostors. So a single dropped phone can, in the worst case, cost the innocents
the round.

That is accepted on purpose. The alternative is recomputing the tie threshold by
turnout, which is fairer in isolation and unpredictable at the table: nobody
mid-round can work out what a tie now means, and a rule you cannot predict is
worse than a rule that is hard. Predictability is worth more here than
precision.

It also has to be *visible*. An abstention must be shown in the tally as an
abstention — not folded silently into the count — or the table has no way to
understand a tie it did not expect.

Note the asymmetry worth designing around: **a disconnect is indistinguishable
from a tactical disconnect.** An impostor about to be voted out has an incentive
to vanish. Forfeit-and-continue is the right default for exactly this reason: it
makes leaving cost something.

---

## 10. Client changes

Smaller than it sounds, because `main.ts` is already a state machine with one
`render()`.

- **`session.round` becomes `session.view`.** Local mode keeps `RoundState` and
  derives a view trivially (`view(state, openCardId)`), which means **one render
  path serves both modes** and the online UI gets exercised by the local game.
  This is the single most valuable structural decision in the client, because the
  alternative is two screen layers that drift.
- **`handle(act, arg)` gains a sink.** Today it mutates `session` and calls
  `render()`. Online, it serialises an intent and sends it; the re-render arrives
  when the view does. Same switch, different tail.
- **New screens:** lobby, chat panel, clue log, "waiting for Ben". The Arcade
  rules in `CONTRIBUTING.md` apply unchanged — and note the existing one about
  shadows, which earns its keep here: *a card's shadow carries its state, present
  means actionable.* A table of twenty with four of them disconnected has a
  ready-made visual vocabulary for "not actionable right now".
- **An offline/afk state in the UI at all.** There is currently nothing in the
  design language for "this player is not here", because locally that is
  impossible.
- **Optimistic updates: don't.** The temptation is to render your own clue or
  ballot before the server confirms. Resist it — the whole point of the
  authoritative room is that the client does not know the rules, and an
  optimistic render is a second, worse copy of them.

---

## 11. Android

Honest version: **online would be web-only for a while, and that is the right
call.**

The Kotlin app can become a client of the same protocol — a Ktor WebSocket
client, `PlayerView` as `@Serializable` data classes, and the same
`when (phase)` routing over a view instead of a round. The screens mostly
survive; the reveal, the vote and the result need a per-player variant.

But it is a second client, with a second set of failure handling, and it would
leave the Kotlin `game/` **unused in online mode** — the server owns the rules
now. That is a strange position for the half of the project with 5,500 lines and
71 tests in it, and it is worth sitting with before starting.

The sequencing that keeps it sane:

1. Web online, shipped and played.
2. The protocol stops changing every week.
3. Then Android, as a thin client, with `game/` still owning local play.

Making the web app installable and offline — already the top item in
`ROADMAP.md` — partly covers the gap in the meantime: an Android user can play
online in a home-screen PWA while the native app stays the better local
experience.

---

## 12. Testing

The project's strongest habit is two test suites asserting one rulebook. Online
adds a third surface, and it needs the same treatment.

- **Engine (existing, extended).** `submitClue` and `startClueTurns` get the same
  treatment every other transition has: turn order, forfeit, lap boundaries,
  tie-break laps with a pointer.
- **Projection (new, and the important one).** The leak test in
  [section 2](#test-it-the-way-the-rules-are-tested), run over every reachable
  phase from the existing fixtures.
- **Room (new).** The DO driven with scripted intent sequences against a fake
  clock: a full five-player round, a disconnect at each phase, a double vote, a
  clue out of turn, a host migration, a reconnect with a stale token, an intent
  from a kicked player. No sockets — call the handler directly.
- **Soak (new, and worth the afternoon).** Five scripted clients playing a
  hundred rounds with random disconnects. This is how the deadlocks get found;
  no amount of unit testing finds "both players disconnect during a tie-break
  lap".
- **The seed in every log line.** `seeded()` already exists. A room that records
  its seed and its intent sequence can replay any bug report exactly, which turns
  "it broke" into a failing test.

---

## 13. Milestones

Reordered for the decision to go straight to full text mode: Companion mode is
no longer a staging post but a lobby toggle, built once the text mode works. The
cost of that choice is that nothing is playable until milestone 4.

| # | What | Why it is next | Effort |
|---|---|---|---|
| 1 | ✅ **`view()` and `PlayerView`, local only.** Workspaces split, client renders from a view, leak test passes. No network. | The whole feature in one safe step. Ships value locally (one render path) and the security boundary exists before anything is on a wire. | done |
| 2 | ✅ **Room skeleton.** DO, create and join by code, lobby, roster, host powers, reconnect by token, persistent room record. | Join and reconnect are the plumbing everything else sits on, and the part most likely to be wrong. Get it boring first. | done |
| 3 | ✅ **Round transport.** Deal, per-player reveal, simultaneous vote, elimination, final guess, result, scoreboard — plus the clock that ends every phase. Still no chat or clue text. | Every phase moving over the wire, provable with scripted clients, before any free text exists to confuse the picture. | done |
| 4 | ✅ **Chat and typed clue laps.** Turn pointer, 30-second clock, forfeits, clue log, discussion channel, ghost channel. **First playable build.** | The brief. Needs all three above it to exist, which is the price of skipping Companion mode. | done |
| 5 | ✅ **Failure handling in earnest.** Grace windows, abstentions, host migration, idle eviction, rate limits, soak tests. | It will be half-built by now from necessity. This is making it deliberate rather than incidental. | done |
| 6 | ✅ **Companion toggle and polish.** Spoken-clue mode, share sheet, rejoin-from-link, host may call the vote early. No QR — see below. | Companion mode is now a variant of a working system rather than a scaffold, which is cheaper to add here than it was to start from. | done |

**Roughly four to five weeks** at a steady pace, with the first playable build at
the end of week three rather than week two. The estimate that matters is
milestone 5 — it is the one that always doubles.

**No QR code, and why.** The plan asked for one. Generating a QR is two
hundred lines of Reed–Solomon and bit packing, and the only thing that proves
it works is a camera — which no test here has. A QR that does not scan is
worse than no QR, because it fails in somebody's hand in front of their
friends rather than in CI. The share sheet covers the same need on the device
the link is being sent from, and an invite link that carries the code is the
part that actually saves anybody reading four letters down a phone. Revisit
with a tested library if people turn out to be in the same room.

**What building it actually taught.** Three bugs got through the unit tests
and were caught by running the real thing: a room left permanently hostless once
every member's phone had slept, a record from an older build crashing the alarm
handler, and the final guess refused to the only people entitled to make it.
Two of the three are failure-handling bugs, found at milestones 2 and 3 rather
than at 5 — which says the estimate above is honest about the size of milestone
5 and wrong about where its work shows up. A stub can mark a socket closed; it
cannot close one. Hence `verify-live.mjs`, which is not a nicety.

Milestones 4 to 6 said the same thing twice more. The protocol version was
written in the first commit and read by nobody until the clue log made a
missing field crash a page; the rules reader silently dropped the
spoken-clue toggle because adding a rule needs two files and nothing said so.
Both are now tested — the second by a test that compares the reader's keys
against the rule set, so the *next* rule cannot be forgotten the same way.

And `soak.mjs`, which plays whole rounds in one room with phones dropping
mid-lap. The unit tests ask whether a rule is right; the soak asks whether a
room that has been used still works, which is a different question and the
one every shipped bug here has turned out to be about.

---

## 14. Costs and limits

- **Money:** £0 at any plausible scale. Cloudflare's free tier covers a party
  game for friends by several orders of magnitude. A custom domain is the only
  likely line item.
- **A running service, for ever.** The project currently has none. GitHub Pages
  and an APK do not page anyone at midnight. A room server means the game can be
  *down*, and that is a new category of problem for this codebase.
- **Two modes to keep working.** Local and online will drift unless the view
  layer is genuinely shared, which is why milestone 1 is first and not last.
- **The protocol is a compatibility surface.** An open browser tab is an old
  client. Version from the first commit and refuse mismatches loudly.
- **Out-of-band talk is unsolvable and fine.** Friends on a Discord call can say
  whatever they like outside the app. Trying to prevent it is both impossible and
  wrong — the local game's "anti-cheat" has always been the social contract. Say
  so in the UI once and move on.
- **Typed clues can be looked up.** Nothing stops a player searching their hint
  in another tab. The per-turn clock is the only real friction, which is a
  further argument for keeping it short.

---

## 15. What lands in CONTRIBUTING.md when this ships

So the next person does not undo it:

- **The server never sends `RoundState`.** It sends `view(state, playerId)`.
  `PublicPhase` omits private fields rather than redacting them, because an
  omission fails to compile and a redaction fails open.
- **`secret.category` goes to innocents only.** One of six categories is a large
  hint, and it is precisely the hint the three real hints are calibrated not to
  give.
- **A ghost impostor is never sent the word.** Elimination reveals a role, not
  the answer — the final guess only means something if the impostors still do
  not know it. The ghost channel makes this easy to break by accident.
- **The clue turn pointer is online-only, and `turn: null` is the local rule.**
  A lap is still timed as a whole when the table is in one room, because a
  per-speaker clock reads as pressure on whoever is holding the phone. Both
  behaviours are intentional; neither is a migration of the other.
- **`game/` still imports no clock.** The per-turn deadline lives in the room
  beside the state, the same way the lap deadline lives beside the session in
  `main.ts`.
- **An abstention is a ballot for nobody, and the tie rules apply unchanged.**
  Reweighting ties by turnout is unpredictable at the table, and predictability
  is worth more here than precision.
- **Ghosts read and never write to the living.** A dead player who knows the
  roles and can type into the main channel ends the round.
- **No public rooms, ever.** Invite-only by code. The reason is content
  moderation, not engineering.
- **A room is identified by its code, a player by their token, and neither is a
  secret worth protecting.** The code is shared in a group chat and the token
  only proves "I am the device that joined as Ben". Nothing valuable hangs off
  either — the word is gated by the projection, not by the token.
- **A finished round's `RoundState` is deleted from room storage.** The room
  keeps its roster and scoreboard and nothing else. The local rule about never
  writing the secret word was about a device handed to the impostor; the
  server's version of that rule is this line plus the projection.
