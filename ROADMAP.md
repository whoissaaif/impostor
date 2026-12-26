# Impostor — status and roadmap

A pass-the-phone social deduction party game. Everyone is shown the same secret
word except the impostors, who see only a single associated hint and have to
work out the rest without giving themselves away.

- **Play:** https://whoissaaif.github.io/impostor/
- **Source:** https://github.com/whoissaaif/impostor

---

## Where it stands

Both platforms are complete and play a full game. The rules were pinned down
before any code was written, and they are recorded in `CONTRIBUTING.md` as
decisions not to re-litigate.

| | |
|---|---|
| Android | Kotlin + Jetpack Compose, 3,858 lines |
| Web | TypeScript, no framework, 2,196 lines |
| Tests | 110 passing — 55 Android, 55 web |
| Test code | 1,945 lines |
| Screens | 12, on both platforms |
| Content | 150 words, 450 hints, 6 categories, plus any the table writes |
| Artefacts | APK 3.2 MB (release, R8) · 31.9 MB (debug) · web 43 KB JS, 14 KB gzipped |

### Built and verified

- **The full ruleset** — elimination mode, parity as the impostors' win
  condition, one tie forgiven then fatal, a tie-break lap with a randomly named
  starter, a collective final guess, role-weighted scoring.
- **Android app** — all 11 screens, a persistent scoreboard surviving app death,
  both optional timers, portrait-locked, custom launcher icon.
- **Web app** — the same game and the same Arcade look, deployed to GitHub Pages
  by Actions on every push.
- **Custom word categories** — a table writes its own category, a word and three
  hints per row, saved on the device or in the browser and selectable alongside
  the shipped packs. Held to the same rules the curated content is tested
  against, enforced at save time and again on load.
- **Release build** — R8 configured and verified, taking the APK from 31.9 MB to
  3.2 MB; signing reads an untracked `keystore.properties` and falls back to an
  unsigned build when there is none, so a fresh clone can still check that
  minification has not broken anything.
- **Device testing** — two complete rounds played on real hardware: one where the
  caught impostor stole the win by naming the word, and one driven deliberately
  into a six-way deadlock, through a tie-break lap and two wrong eliminations, to
  a parity win. The category editor was driven on device too, confirming that
  every field reaches the accessibility tree with its own label.

### How it is put together

- **`game/` has no Android imports.** The whole ruleset is pure functions over an
  immutable `RoundState`. That is what makes it testable in seconds without an
  emulator, and what let it transliterate into TypeScript almost line for line.
- **`Phase` is the router.** A sealed interface with one case per screen; `when
  (phase)` is the entire navigation layer, and exhaustiveness makes a reachable
  state without a screen a compile error. There is no navigation library.
- **Word content is generated, not copied.** `WordPacks.kt` is the single source
  of truth and `web/scripts/sync-words.mjs` emits the TypeScript copy. CI fails
  if the two drift.
- **No framework on the web.** The app is a state machine, so one `render(state)`
  is the whole view layer.

---

## What is left

### 1. Actually shipping it

The release *build* is done; the release is not. There is no keystore yet, so
nothing has been signed in anger, and there is no Play Store listing and no
F-Droid entry. The keystore is the part worth care — lose it and the app can
never be updated under the same identity again.

**Effort:** low to medium, and mostly paperwork rather than code.

---

## What more we could do

Grouped by what they are worth, not by how interesting they are to build.

### Worth doing

**Make the web app installable and offline.** This is the clearest gap. The
Android app works on a plane by nature; the web one does not — there is no
manifest and no service worker, so it needs a connection every time. A party
game that fails in a basement with no signal is a party game that gets dropped.
Adding a manifest and precaching the handful of static assets would make it
installable to the home screen and fully offline. *Low effort, high value.*

**Sound and haptics on the reveal.** The Arcade design called for a sting on the
reveal and it was never wired up. A short vibration when a card flips, and a
different one for the impostor card, is most of the theatre for very little code.
*Low effort, moderate value.*

**Expand the test net on the Android UI.** There are 55 unit tests on the rules
and the storage repair, and essentially none on the Compose layer — the only instrumented test asserts
the package name. Screenshot tests over the 11 screens would catch visual
regressions that the rules tests cannot see. *Medium effort, moderate value.*

**A second language.** The app is keyed by locale from day one, so this is a data
task rather than a refactor. Note that word-and-hint sets do not translate — they
have to be written natively per language, which is the real cost. *Medium effort,
high value if the group is not English-first.*

### Interesting, but think first

**A second word instead of no word** (the Undercover variant). The impostor gets
a *different but related* word rather than a hint — "coffee" against "tea". It
changes the texture completely, because the impostor can speak confidently and
still be wrong. It is a genuinely different game, though, and would want its own
mode rather than replacing this one.

**A blank role** (the Word Wolf variant). One player gets nothing at all, not even
a hint. Brutal and funny in the right group. Cheap to build — it is the existing
impostor with hints forced off for one player — but it needs a thought about how
it interacts with the final guess.

**Round statistics.** Who gets caught most, who wins most as impostor, which
words the table finds hardest. The data already passes through `awardPoints`;
it is only a matter of keeping it. Pleasant, not important.

**Share a word pack by code.** Export a custom category as a short string someone
else can paste in. Good for a community, but it needs a format, validation, and a
decision about what happens when a pack arrives from a stranger.

### Probably not

**Networked multiplayer.** This would be a rewrite of the state layer, not an
addition — local-first and authoritative-server are opposite architectures. It
also loses the thing that makes a pass-the-phone game work, which is that
everyone is in the same room reading each other's faces.

**Typed clues instead of spoken.** It would let the app show clue history, which
is the one thing it currently cannot do. But it replaces a table of people
talking with a table of people typing, and that is a worse party.

**Kotlin Multiplatform to share the rules.** It would eliminate the two
implementations entirely, which is tempting. But the current arrangement already
controls the risk — generated word content, and both test suites asserting the
same invariants — and KMP would restructure the whole project to solve a problem
that is already measured and contained.

---

## Known issues and papercuts

- **A table can write a hint that is merely bad.** The editor catches the hint
  that gives the word away, the multi-word hint and the duplicate. It cannot
  catch the hint that is simply too easy or too obscure, which is the thing that
  actually decides whether a round is fair. That judgement stays with the table.
- **Two impostors can draw the same hint.** Hints are drawn independently per
  impostor, so with three hints per word there is roughly a one-in-three chance
  they match. Harmless when they already know each other; mildly revealing when
  they do not. Not a bug, but worth knowing.
- **The app can never show clue history.** A direct consequence of clues being
  spoken aloud. When somebody asks "what did Ben say again?", the table has to
  remember. This is the honest cost of the design, not an oversight.
- **The parity meter and role reveal are coupled.** Showing how close the
  impostors are to winning requires revealing each eliminated player's role. If
  roles are ever hidden until the end, the parity meter has to go with them.
- **`base: '/impostor/'` is tied to the repository name.** Rename the repo and
  every asset 404s while `index.html` still returns 200 — a blank page with no
  obvious cause. Change `web/vite.config.ts` in the same commit.
- **Node 20 deprecation warning in CI.** Inside third-party actions
  (`configure-pages`, `upload-artifact`), not in our workflow. Nothing to fix
  until GitHub drops the fallback.
- **Three wins for the impostors, one for the innocents.** Of the four ways a
  round can end, three favour the impostors (second tie, parity, correct guess).
  That is not necessarily wrong given they are outnumbered, but if playtesting
  shows them winning too often, those three exits are where to tune.

---

## Suggested order

1. **Offline and installable web** — small, and fixes a genuine failure mode.
2. **Sign and publish** — the content is now worth shipping.
3. Everything else, by taste.
