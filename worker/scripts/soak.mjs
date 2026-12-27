/**
 * Plays whole rounds, repeatedly, against a real room.
 *
 * Not a test of a rule — `room.test.ts` does that in milliseconds. This asks a
 * different question: whether a room that has been *used* still works. Every
 * bug this project has shipped so far needed a sequence to show itself, not a
 * state: a record written by yesterday's build, a seat held by a phone that
 * slept, a deadline left over from a lap that had ended. Those do not appear
 * in a fresh room with three polite clients.
 *
 * So it deals, plays, drops phones mid-round, reconnects them, chats, votes,
 * and does it all again in the same room — then checks the room is still sane
 * and its storage has not grown without bound.
 *
 *   npm run dev --workspace worker    # one terminal
 *   npm run soak --workspace worker   # another
 *
 * ROUNDS and PLAYERS can be set in the environment. The default is small
 * enough to run in a minute; crank it before a release.
 */
const BASE = process.env.ROOM_URL ?? 'http://127.0.0.1:8787';
const WS = BASE.replace(/^http/, 'ws');
const ROUNDS = Number(process.env.ROUNDS ?? 6);
const PLAYERS = Number(process.env.PLAYERS ?? 5);

const settle = (ms = 220) => new Promise((r) => setTimeout(r, ms));
const problems = [];
// Returns nothing on purpose: `problems.push` hands back the new length, and
// `return note(...)` then made a failing round look like a dropped socket to
// the caller, which turned one real failure into four invented ones.
const note = (what) => void problems.push(what);

async function join(code, name, token) {
  const ws = await new Promise((resolve, reject) => {
    const s = new WebSocket(`${WS}/rooms/${code}/socket`);
    s.addEventListener('open', () => resolve(s));
    s.addEventListener('error', () => reject(new Error(`refused: ${code}`)));
    setTimeout(() => reject(new Error('socket never opened')), 5000);
  });
  const got = [];
  ws.addEventListener('message', (e) => got.push(JSON.parse(e.data)));
  ws.name = name;
  ws.last = (kind) => got.filter((f) => f.t === kind).at(-1);
  ws.view = () => ws.last('room')?.v;
  ws.seen = () => got;
  ws.errors = () => got.filter((f) => f.t === 'error').map((f) => f.code);
  // With the detail, because 'WRONG_PHASE' alone never says which phase, and
  // an intermittent failure gives you one chance to have recorded enough.
  ws.why = () =>
    got.filter((f) => f.t === 'error').map((f) => `${name}:${f.code}:${f.detail ?? ''}`);
  ws.intend = (i) => ws.readyState === 1 && ws.send(JSON.stringify(i));
  ws.intend({ t: 'join', code, name, ...(token === undefined ? {} : { token }) });
  await settle();
  ws.token = ws.last('joined')?.token;
  return ws;
}

/** Everybody's view of the room, which should never disagree about the phase. */
const phaseOf = (socks) => socks.find((s) => s.readyState === 1)?.view()?.round?.phase?.kind ?? null;

/** Plays one round to its end, dropping `victim` partway if given. */
async function playRound(code, socks, n, victim) {
  for (const s of socks) s.intend({ t: 'ready', ready: true });
  await settle();
  socks.find((s) => s.view()?.you?.isHost)?.intend({ t: 'deal' });
  // Polled rather than slept on. A fixed wait after the deal reported "never
  // dealt" for a room whose own `problems` list was empty a moment later —
  // the soak outrunning a storage write, not the room failing to deal.
  for (let i = 0; i < 20 && phaseOf(socks) === null; i += 1) await settle(150);
  if (phaseOf(socks) === null) {
    const s0 = socks.find((s) => s.readyState === 1);
    const v = s0?.view();
    note(
      `round ${n}: never dealt — problems ${JSON.stringify(v?.problems)}, ` +
        `members ${JSON.stringify(v?.members?.map((m) => [m.name, m.connected, m.ready, m.isHost]))}, ` +
        `last frames ${JSON.stringify((s0?.seen() ?? []).slice(-3).map((f) => f.t))}, ` +
        `errors ${JSON.stringify([...new Set(socks.flatMap((s) => s.why()))])}`,
    );
    return null;
  }

  for (const s of socks) s.intend({ t: 'seen' });
  await settle();

  let dropped = null;
  for (let step = 0; step < 400; step += 1) {
    const live = socks.filter((s) => s.readyState === 1);
    const phase = phaseOf(socks);
    if (phase === null) break; // the round is over and gone

    // Everybody should agree about where the round is. A client left behind
    // on an older frame is the bug this whole loop exists to find.
    const seen = new Set(live.map((s) => s.view()?.round?.phase?.kind));
    if (seen.size > 1) note(`round ${n}: clients disagree — ${[...seen].join('/')}`);

    if (phase === 'clue') {
      const turn = live[0].view()?.round?.speaking;
      const up = live.find((s) => s.view()?.round?.you?.id === turn);
      // Nobody live on the queue: everyone left is waiting on a dropped
      // phone, and the turn clock is the only thing that can move it.
      if (up === undefined) await settle(1200);
      else up.intend({ t: 'clue', text: `w${step}` });
      // One drop per round, in the middle of somebody's turn.
      if (victim !== undefined && dropped === null && step === 2) {
        dropped = victim;
        victim.close();
        await settle();
      }
    } else if (phase === 'discussion') {
      for (const s of live) s.intend({ t: 'say', text: `talk ${step}` });
      await settle(150);
      // The host calls the vote, which is both the faster path and the one
      // worth exercising: waiting out a two-minute clock here would make a
      // five-round soak a twenty-minute one, and nobody would run it.
      const host = live.find((s) => s.view()?.you?.isHost);
      if (host) host.intend({ t: 'next' });
      else await settle(1200);
    } else if (phase === 'vote') {
      for (const s of live) {
        // Only the living vote. The room refuses a ghost's ballot, rightly,
        // and a soak that provokes refusals it expects cannot tell them from
        // the ones it does not.
        const you = s.view()?.round?.you;
        if (you?.alive !== true) continue;
        const other = s.view()?.round?.table?.find((p) => p.alive && p.id !== you.id);
        if (other) s.intend({ t: 'vote', suspectId: other.id });
      }
    } else if (phase === 'finalGuess') {
      const out = live.find((s) => s.view()?.round?.you?.role === 'IMPOSTOR');
      if (out) out.intend({ t: 'guess', text: 'nope' });
      else await settle(1200);
    } else {
      // A verdict screen, which advances on its own.
      await settle(900);
    }
    await settle(120);
  }

  if (phaseOf(socks) !== null) note(`round ${n}: never finished`);
  return dropped;
}

// --------------------------------------------------------------------- run

const code = (await (await fetch(`${BASE}/rooms`, { method: 'POST' })).json()).code;
console.log(`soaking room ${code}: ${ROUNDS} rounds, ${PLAYERS} players`);

let socks = [];
for (let i = 0; i < PLAYERS; i += 1) socks.push(await join(code, `P${i}`));
await settle();

for (let n = 1; n <= ROUNDS; n += 1) {
  // From the second round on, one phone dies mid-round and comes back for the
  // next one — which is the sequence that produced three of this project's
  // shipped bugs.
  const victim = n > 1 ? socks[n % socks.length] : undefined;
  const dropped = await playRound(code, socks, n, victim);
  if (dropped) {
    socks = socks.filter((s) => s !== dropped);
    socks.push(await join(code, dropped.name, dropped.token));
  }
  const view = socks[0].view();
  if (!view) note(`round ${n}: the room stopped answering`);
  else if (view.members.length !== PLAYERS) {
    note(`round ${n}: ${view.members.length} members, expected ${PLAYERS}`);
  } else if (!view.members.some((m) => m.isHost)) note(`round ${n}: nobody is host`);
  process.stdout.write(`  round ${n} ok\n`);
}

const view = socks[0].view();
const scored = (view?.scores ?? []).reduce((t, s) => t + s.points, 0);
console.log(`\nmembers: ${view?.members.length}  scored: ${scored}  chat held: ${view?.chat.length}`);
if ((view?.chat.length ?? 0) > 200) note(`chat grew to ${view.chat.length}, past its cap`);
// A phase that moved between reading the view and sending is expected: the
// room is the authority and the soak is deliberately racing it. Anything else
// is a finding.
const errs = socks
  .flatMap((s) => s.why())
  .filter((e) => !e.includes(':WRONG_PHASE:') && !e.includes(':NOT_YOUR_TURN:'));
if (errs.length > 0) note(`unexpected errors: ${[...new Set(errs)].join(' | ')}`);

for (const s of socks) s.close();
if (problems.length === 0) console.log(`\n${ROUNDS} rounds, nothing broke.`);
else console.log(`\n${problems.length} problems:\n` + problems.map((p) => `  ${p}`).join('\n'));
process.exit(problems.length ? 1 : 0);
