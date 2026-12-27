/**
 * Drives a real room over real sockets, against `wrangler dev`.
 *
 * The tests in `room.test.ts` stub `RoomPort`, which is what makes them fast and
 * what makes them blind: they never run `index.ts`, so they cannot see the
 * Durable Object wiring, the hibernation attachment that carries a member token
 * across a closed socket, the claim handshake, or CORS. This script is the only
 * thing that does.
 *
 * It earned its keep on the first run, finding a room that became permanently
 * hostless once every member's phone had slept — which no unit test had thought
 * to ask about, because the stub could not drop a socket for real.
 *
 *   npm run dev --workspace worker      # one terminal
 *   npm run verify --workspace worker   # another
 *
 * Needs nothing from a Cloudflare account; `wrangler dev` runs the real runtime
 * locally. Set ROOM_URL to point it at a deployed one instead. Rooms are left
 * behind in `worker/.wrangler`, which is ignored.
 */
const BASE = process.env.ROOM_URL ?? 'http://127.0.0.1:8787';
const WS = BASE.replace(/^http/, 'ws');

const passed = [];
const failed = [];
const check = (name, cond, extra = '') =>
  (cond ? passed : failed).push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ` :: ${extra}` : ''}`);

const settle = (ms = 350) => new Promise((r) => setTimeout(r, ms));

/** Opens a socket and collects what the room says back. */
async function join(code, name, token) {
  const ws = await new Promise((resolve, reject) => {
    const s = new WebSocket(`${WS}/rooms/${code}/socket`);
    s.addEventListener('open', () => resolve(s));
    s.addEventListener('error', () => reject(new Error(`refused: ${code}`)));
    setTimeout(() => reject(new Error('socket never opened')), 5000);
  });
  const got = [];
  ws.addEventListener('message', (e) => got.push(JSON.parse(e.data)));
  ws.got = got;
  ws.last = (kind) => got.filter((f) => f.t === kind).at(-1);
  ws.view = () => ws.last('room')?.v;
  ws.errors = () => got.filter((f) => f.t === 'error').map((f) => f.code);
  ws.intend = (intent) => ws.send(JSON.stringify(intent));
  if (name !== undefined) {
    ws.intend({ t: 'join', code, name, ...(token === undefined ? {} : { token }) });
    await settle();
  }
  return ws;
}

/** Whether a code names a room at all, without joining it. */
const reachable = (code) =>
  new Promise((resolve) => {
    const s = new WebSocket(`${WS}/rooms/${code}/socket`);
    s.addEventListener('open', () => {
      s.close();
      resolve(true);
    });
    s.addEventListener('error', () => resolve(false));
    setTimeout(() => resolve(false), 4000);
  });

const makeRoom = async () => (await (await fetch(`${BASE}/rooms`, { method: 'POST' })).json()).code;

// ----------------------------------------------------------- making a room

const made = await fetch(`${BASE}/rooms`, { method: 'POST' });
const body = await made.json();
check('POST /rooms returns 201', made.status === 201, `got ${made.status}`);
check('a four-character code comes back', /^[A-Z0-9]{4}$/.test(body.code ?? ''), JSON.stringify(body));
const code = body.code;

// Node's fetch refuses a hand-written upgrade header, so the socket routes are
// probed with a real socket and the rest with plain GETs.
check('a plain GET on a socket route is 426', (await fetch(`${BASE}/rooms/${code}/socket`)).status === 426);
check('a malformed code is 404 before the upgrade is looked at',
  (await fetch(`${BASE}/rooms/AB/socket`)).status === 404);
check('an unknown path is 404', (await fetch(`${BASE}/nope`)).status === 404);
check('a socket to an unclaimed code is refused', (await reachable('ZZZZ')) === false);

// ------------------------------------------------------------------- CORS

const allowed = await fetch(`${BASE}/rooms`, {
  method: 'OPTIONS',
  headers: { origin: 'https://whoissaaif.github.io' },
});
check('preflight allows the site origin',
  allowed.headers.get('access-control-allow-origin') === 'https://whoissaaif.github.io',
  allowed.headers.get('access-control-allow-origin') ?? 'none');
const refused = await fetch(`${BASE}/rooms`, {
  method: 'OPTIONS',
  headers: { origin: 'https://evil.example' },
});
check('preflight says nothing to an unlisted origin',
  refused.headers.get('access-control-allow-origin') === null,
  refused.headers.get('access-control-allow-origin') ?? 'none');

// --------------------------------------------------------------- the lobby

const a = await join(code, 'Aisha');
const seated = a.last('joined');
check('join is answered with a seat and a token', seated?.you === 0 && !!seated?.token,
  JSON.stringify(seated));
check('a room frame follows', a.view()?.code === code);
check('the first member is host', a.view()?.you?.isHost === true);
check('the round is null in the lobby', a.view()?.round === null);
check('no token leaks into the room frame', !JSON.stringify(a.last('room')).includes(seated.token));
check('problems name what is missing', (a.view()?.problems ?? []).join(' ').includes('at least 3'),
  JSON.stringify(a.view()?.problems));

const b = await join(code, 'Ben');
check('everybody is told somebody arrived', a.view()?.members?.length === 2,
  JSON.stringify(a.view()?.members?.map((m) => m.name)));
check('rev advances', a.last('room').rev > 1, String(a.last('room').rev));
check('each member sees their own seat', b.view()?.you?.id === 1);
check('the second member is not host', b.view()?.you?.isHost === false);

// --------------------------------------------------------- the host powers

b.intend({ t: 'rules', patch: { clueLaps: 3 } });
await settle();
check('a non-host is refused the rules', b.errors().includes('NOT_HOST'));
a.intend({ t: 'rules', patch: { clueLaps: 3 } });
await settle();
check('the host may change them', b.view()?.rules?.clueLaps === 3);

b.intend({ t: 'ready', ready: true });
await settle();
check('ready is visible to everybody', a.view()?.members?.[1]?.ready === true);

// -------------------------------------------------- removing somebody
{
  const room = await makeRoom();
  const host = await join(room, 'Host');
  const guest = await join(room, 'Guest');
  const token = guest.last('joined')?.token;
  check('the removable guest was seated', !!token);

  guest.intend({ t: 'kick', memberId: 0 });
  await settle();
  check('only the host may remove anybody', guest.errors().includes('NOT_HOST'));

  host.intend({ t: 'kick', memberId: 0 });
  await settle();
  check('and never themselves', host.errors().includes('BAD_FRAME'));

  host.intend({ t: 'kick', memberId: 1 });
  await settle(300);
  check('the roster loses them', (host.view()?.members ?? []).length === 1,
    JSON.stringify(host.view()?.members?.map((m) => m.name)));

  // The part a unit test cannot see: the socket is really closed, and the real
  // client really does reconnect within seconds of any drop. Without the bar,
  // a removal lasts about as long as it takes the phone to notice.
  const again = await join(room, 'Guest', token);
  check('and the device cannot walk back in', again.errors().includes('NOT_JOINED'),
    again.errors().join(','));
  check('while a fresh device still can, so a host may relent',
    !(await join(room, 'Guest')).errors().includes('NOT_JOINED'));
}

a.intend({ t: 'deal' });
await settle();
check('a deal that breaks a rule is refused, and says which',
  a.last('error')?.detail === 'Needs at least 3 players',
  a.last('error')?.detail ?? 'none');

// -------------------------------------------------------------- bad frames

a.send('not json');
a.intend({ t: 'nope' });
await settle();
check('garbage is answered rather than fatal',
  a.errors().filter((e) => e === 'BAD_FRAME').length === 2,
  String(a.errors().filter((e) => e === 'BAD_FRAME').length));
check('the socket is still open after garbage', a.readyState === 1);

// ------------------------------------------- dropping and coming back
// The real test: a genuinely closed socket, so the member token has to survive
// in the hibernation attachment rather than in anybody's memory.

const token = seated.token;
a.close();
await settle(500);
check('a dropped member is shown away, not removed',
  b.view()?.members?.length === 2 && b.view()?.members?.[0]?.connected === false,
  JSON.stringify(b.view()?.members));
check('the room passed to the member still there', b.view()?.you?.isHost === true);

const again = await join(code, 'Aisha', token);
check('the same token gets the same seat back',
  again.last('joined')?.you === 0 && again.last('joined')?.token === token,
  JSON.stringify(again.last('joined')));
check('and the roster did not grow', again.view()?.members?.length === 2);

again.intend({ t: 'leave' });
await settle(400);
check('leaving closes the seats up',
  b.view()?.members?.length === 1 && b.view()?.you?.id === 0,
  JSON.stringify(b.view()?.members?.map((m) => m.name)));
b.close();
await settle(200);

// ------------------------------------------------- lifetime and isolation

const solo = await makeRoom();
const only = await join(solo, 'Solo');
check('a room stands while somebody is in it', (await reachable(solo)) === true);
only.intend({ t: 'leave' });
await settle(600);
check('and is gone once its last member leaves', (await reachable(solo)) === false);

const kept = await makeRoom();
const sleeper = await join(kept, 'Sleeper');
const sleeperToken = sleeper.last('joined').token;
sleeper.close();
await settle(600);
check('a dropped socket leaves the room standing', (await reachable(kept)) === true);
const woken = await join(kept, 'Sleeper', sleeperToken);
check('the seat survives a full socket close',
  woken.last('joined')?.you === 0 && woken.last('joined')?.token === sleeperToken);
// The regression: a lone member whose phone slept used to come back to a room
// with no host and no way to get one, which could never be dealt in again.
check('and so does the room, with a host', woken.view()?.you?.isHost === true,
  JSON.stringify(woken.view()?.members));

const elsewhere = await makeRoom();
check('a second room gets a different code', elsewhere !== kept, `${elsewhere} vs ${kept}`);
const other = await join(elsewhere, 'Elsewhere');
check('rooms do not share state', other.view()?.members?.length === 1,
  JSON.stringify(other.view()?.members?.map((m) => m.name)));
woken.close();
other.close();
await settle(200);

// ------------------------------------------------------------- the rules

const housed = await makeRoom();
const host = await join(housed, 'Host');
const guest = await join(housed, 'Guest');
await settle(300);

host.intend({ t: 'rules', patch: { clueLaps: 3 } });
await settle();
check('a rule change reaches everybody, not only the host',
  host.view()?.rules?.clueLaps === 3 && guest.view()?.rules?.clueLaps === 3,
  `${host.view()?.rules?.clueLaps}/${guest.view()?.rules?.clueLaps}`);

host.intend({ t: 'rules', patch: { impostorCount: 9 } });
await settle();
// Clamped rather than refused: the count has to stay legal as people arrive
// and leave, so a number the roster cannot support is corrected, not rejected.
check('an impossible impostor count is clamped, not refused',
  guest.view()?.rules?.impostorCount === 1 && !host.errors().includes('RULE'),
  String(guest.view()?.rules?.impostorCount));

host.intend({ t: 'rules', patch: { categories: [] } });
await settle();
check('an empty pack list is answered in the engine’s own words',
  (guest.view()?.problems ?? []).some((p) => p.includes('category')),
  JSON.stringify(guest.view()?.problems));

guest.intend({ t: 'rules', patch: { clueLaps: 1 } });
await settle();
check('a guest may not set the rules', guest.errors().includes('NOT_HOST'),
  guest.errors().join(','));

host.intend({ t: 'leave' });
guest.intend({ t: 'leave' });
await settle(300);
host.close();
guest.close();

// -------------------------------------------------- typed clues and chat

{
  const code = await makeRoom();
  const socks = [];
  for (const name of ['Aisha', 'Ben', 'Carla']) {
    const s = await join(code, name);
    s.intend({ t: 'ready', ready: true });
    socks.push(s);
  }
  await settle(300);
  socks[0].intend({ t: 'deal' });
  await settle(300);
  for (const s of socks) s.intend({ t: 'seen' });
  await settle(400);

  const phase = () => socks[0].view()?.round?.phase?.kind;
  check('a dealt round reaches a clue lap', phase() === 'clue', String(phase()));

  const speaking = socks[0].view()?.round?.speaking;
  const sameQueue = socks.every((s) => s.view()?.round?.speaking === speaking);
  check('every player is told the same speaker', sameQueue && speaking !== null,
    String(speaking));

  const onDeck = socks.find((s) => s.view()?.round?.you?.id === speaking);
  const other = socks.find((s) => s !== onDeck);

  other.intend({ t: 'clue', text: 'Trunk' });
  await settle();
  check('a clue from the wrong player is refused',
    other.errors().includes('NOT_YOUR_TURN'), other.errors().join(','));

  other.intend({ t: 'say', text: 'psst' });
  await settle();
  check('the table is quiet during a lap',
    other.errors().includes('WRONG_PHASE'), other.errors().join(','));

  onDeck.intend({ t: 'clue', text: 'Trunk' });
  await settle();
  const log = socks[0].view()?.round?.clues ?? [];
  check('the clue reaches everybody', log.length === 1 && log[0].text === 'Trunk',
    JSON.stringify(log));
  check('the queue moves on', socks[0].view()?.round?.speaking !== speaking,
    String(socks[0].view()?.round?.speaking));
  check('the next speaker gets a full turn',
    (socks[0].view()?.round?.secondsLeft ?? 0) > 25,
    String(socks[0].view()?.round?.secondsLeft));

  // Reported from a real game: the lap filled its own list and the chat stayed
  // empty beside it. One conversation, so one transcript.
  const said = socks[0].view()?.chat ?? [];
  check('the clue lands in the chat too',
    said.length === 1 && said[0].text === 'Trunk' && said[0].clue === true,
    JSON.stringify(said));
  check('and everybody has it, on the open channel',
    socks.every((x) => (x.view()?.chat ?? []).some((c) => c.clue === true && c.channel === 'table')));

  for (const s of socks) s.intend({ t: 'leave' });
  await settle(300);
  for (const s of socks) s.close();
}

{
  // Chat in the lobby, where it is open and there are no seats yet.
  const code = await makeRoom();
  const a = await join(code, 'Aisha');
  const b = await join(code, 'Ben');
  await settle(300);
  a.intend({ t: 'say', text: 'Waiting on Dan' });
  await settle();
  const heard = b.view()?.chat ?? [];
  check('a line said in the lobby reaches the room',
    heard.length === 1 && heard[0].name === 'Aisha' && heard[0].channel === 'table',
    JSON.stringify(heard));
  a.intend({ t: 'leave' });
  b.intend({ t: 'leave' });
  await settle(300);
  a.close();
  b.close();
}

// --------------------------------------------- Companion mode and limits

{
  const code = await makeRoom();
  const socks = [];
  for (const name of ['Aisha', 'Ben', 'Carla']) {
    const s = await join(code, name);
    s.intend({ t: 'ready', ready: true });
    socks.push(s);
  }
  await settle(300);
  socks[0].intend({ t: 'rules', patch: { typedClues: false } });
  await settle();
  check('the spoken-clue toggle reaches everybody',
    socks[1].view()?.rules?.typedClues === false,
    String(socks[1].view()?.rules?.typedClues));

  socks[0].intend({ t: 'deal' });
  await settle(300);
  for (const s of socks) s.intend({ t: 'seen' });
  await settle(400);

  check('a spoken lap names nobody', socks[0].view()?.round?.speaking === null,
    String(socks[0].view()?.round?.speaking));
  check('and times the whole lap instead',
    (socks[0].view()?.round?.secondsLeft ?? 0) > 60,
    String(socks[0].view()?.round?.secondsLeft));

  socks[1].intend({ t: 'next' });
  await settle();
  check('a guest may not end the lap', socks[1].errors().includes('NOT_HOST'),
    socks[1].errors().join(','));

  const lapWas = socks[0].view()?.round?.phase?.lap;
  socks[0].intend({ t: 'next' });
  await settle(300);
  check('the host may', socks[0].view()?.round?.phase?.lap !== lapWas,
    `${lapWas} -> ${socks[0].view()?.round?.phase?.lap}`);

  for (const s of socks) s.intend({ t: 'leave' });
  await settle(300);
  for (const s of socks) s.close();
}

// ------------------------------------------------------------ the limiter

{
  // In the lobby, where chat is open: a flood has to be refused by the rate
  // limit and not by the phase, or the check proves nothing. This is the one
  // that caught the limiter doing nothing at all on a real server — it was
  // keyed on the socket wrapper, and `index.ts` builds a new one per frame.
  const code = await makeRoom();
  const a = await join(code, 'Aisha');
  const b = await join(code, 'Ben');
  await settle(300);
  for (let i = 0; i < 60; i += 1) a.intend({ t: 'say', text: `x${i}` });
  await settle(900);

  check('a flood is refused rather than written',
    a.errors().includes('TOO_FAST'), a.errors().slice(0, 4).join(','));
  check('and only some of it is kept', (b.view()?.chat?.length ?? 99) < 40,
    String(b.view()?.chat?.length));

  await settle(3000);
  a.intend({ t: 'say', text: 'again' });
  await settle(400);
  const last = b.view()?.chat?.at(-1)?.text;
  check('somebody who slows down is heard again', last === 'again', String(last));

  a.intend({ t: 'leave' });
  b.intend({ t: 'leave' });
  await settle(300);
  a.close();
  b.close();
}

// ------------------------------------------------------------- the round

const game = await makeRoom();
const players = [];
for (const name of ['Aisha', 'Ben', 'Carla']) {
  const sock = await join(game, name);
  sock.intend({ t: 'ready', ready: true });
  players.push(sock);
}
await settle(400);
players[0].intend({ t: 'deal' });
await settle(500);

const dealt = players.map((p) => p.view());
check('a round deals over the wire', dealt.every((v) => v.round?.phase.kind === 'reveal'),
  JSON.stringify(dealt.map((v) => v.round?.phase.kind)));
check('everybody is given their own seat',
  dealt.map((v) => v.round?.you?.id).join(',') === '0,1,2',
  dealt.map((v) => v.round?.you?.id).join(','));

// The projection, over a real socket rather than a function call. Exactly one
// of three players is the impostor by default, and they are the one told so.
const roles = dealt.map((v) => v.round?.you?.role);
const impostors = roles.filter((r) => r === 'IMPOSTOR');
check('exactly one of the three is the impostor', impostors.length === 1, roles.join(','));
const knownWord = dealt.find((v) => v.round?.you?.role === 'INNOCENT')?.round?.you?.word;
check('an innocent is given the word', typeof knownWord === 'string' && knownWord.length > 0,
  String(knownWord));
const spy = players[roles.indexOf('IMPOSTOR')];
check('and the impostor never sees it, in any frame',
  !JSON.stringify(spy.got).includes(knownWord), knownWord);
check('the impostor is given a hint instead',
  typeof spy.view().round?.you?.hint === 'string',
  String(spy.view().round?.you?.hint));
check('nobody is told anybody else’s role',
  dealt.every((v) => v.round.table.every((p) => p.role === null)),
  JSON.stringify(dealt[0].round.table));

// The important one: `seenPlayerIds` is a Set, and Durable Object storage uses
// structured clone rather than JSON. Under JSON a Set would come back as `{}`,
// every read would look like the first, and the reveal would never end.
players[0].intend({ t: 'seen' });
await settle(300);
check('a Set survives the trip through storage',
  players[1].view().round?.phase?.seenPlayerIds?.length === 1,
  JSON.stringify(players[1].view().round?.phase));
players[1].intend({ t: 'seen' });
players[2].intend({ t: 'seen' });
await settle(500);
check('the reveal ends once everybody has looked',
  players[0].view().round?.phase?.kind === 'clue',
  players[0].view().round?.phase?.kind);
check('and the room is now counting down',
  typeof players[0].view().round?.secondsLeft === 'number',
  String(players[0].view().round?.secondsLeft));

// A phone sleeping mid-round, which is the normal case rather than the edge.
const seat1 = players[1].last('joined').token;
const card1 = JSON.stringify(players[1].view().round.you);
players[1].close();
await settle(500);
const resumed = await join(game, 'Ben', seat1);
check('a player who drops mid-round gets their card back',
  JSON.stringify(resumed.view().round?.you) === card1,
  JSON.stringify(resumed.view().round?.you));
check('and the round carried on without them',
  resumed.view().round?.phase?.kind === 'clue');

players[0].intend({ t: 'leave' });
players[0].intend({ t: 'rules', patch: { clueLaps: 1 } });
await settle(400);
check('the lobby is shut while a round is on',
  players[0].errors().filter((e) => e === 'WRONG_PHASE').length === 2,
  players[0].errors().join(','));

for (const p of [players[0], players[2], resumed]) p.close();
await settle(200);

// -------------------------------------------------- surviving hibernation
// Only meaningful against a deployed room: local workerd keeps an idle object
// warm, so nothing is evicted and the test proves nothing. Opt in, because it
// costs well over a minute of waiting.
//
//   ROOM_URL=https://... SLOW=1 npm run verify --workspace worker

if (process.env.SLOW === '1') {
  // Does a Durable Object alarm actually fire and move the round on? Every
  // verdict screen in this game depends on it, and no stub can answer it: the
  // tests call `onAlarm` by hand, which proves the transition and not the wake.
  //
  // The reveal is the only clock short enough to sit through (90s against the
  // lap timer's 180s floor), so it is the one that stands for all of them.
  const waiting = await makeRoom();
  const asleep = [];
  for (const name of ['Aisha', 'Ben', 'Carla']) {
    const sock = await join(waiting, name);
    sock.intend({ t: 'ready', ready: true });
    asleep.push(sock);
  }
  await settle(400);
  asleep[0].intend({ t: 'deal' });
  await settle(500);
  check('a round is waiting on somebody to read their card',
    asleep[0].view().round?.phase?.kind === 'reveal');
  // Nobody sends `seen`. On a device this round is simply stuck for ever.
  await settle(95_000);
  check('an alarm fires by itself and deals on',
    asleep[0].view().round?.phase?.kind === 'clue',
    asleep[0].view().round?.phase?.kind);
  check('and every client was told, without asking',
    asleep.every((s) => s.view().round?.phase?.kind === 'clue'));
  for (const s of asleep) s.close();
  await settle(300);

  const patient = await makeRoom();
  const ws = await join(patient, 'Patient');
  const revBefore = ws.last('room').rev;
  await settle(75_000);
  check('the socket outlives an idle object', ws.readyState === 1);

  ws.intend({ t: 'ready', ready: true });
  await settle(1500);
  // The object was evicted and rebuilt from storage between these two frames.
  // The member token came back from the socket's own attachment, which is the
  // only place it can live; and `rev` came back from the record rather than
  // from a field, which is why it counts forward instead of restarting at zero
  // and sending every client backwards in time.
  check('the member survives being evicted from memory',
    ws.view()?.you?.name === 'Patient' && ws.view()?.you?.ready === true,
    JSON.stringify(ws.view()?.you));
  check('and so does the frame counter', ws.last('room').rev > revBefore,
    `${revBefore} -> ${ws.last('room').rev}`);
  check('no refusal on waking', ws.errors().length === 0, ws.errors().join(','));
  ws.intend({ t: 'leave' });
  await settle(500);
  ws.close();
}

// ----------------------------------------------------------------- report

console.log(passed.join('\n'));
if (failed.length > 0) console.log(`\n${failed.join('\n')}`);
console.log(`\n${passed.length} passed, ${failed.length} failed`);
process.exit(failed.length > 0 ? 1 : 0);
