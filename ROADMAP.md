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
| Android | Kotlin + Jetpack Compose, 5,502 lines |
| Web | TypeScript, no framework, 2,875 lines |
| Tests | 143 passing — 71 Android, 72 web |
| Test code | 2,438 lines |
| Screens | 15, on both platforms (Android also has Exit) |
| Content | 150 words, 450 hints, 6 categories, plus any the table writes |
| Artefacts | APK 3.4 MB (release, R8) · web 52 KB JS, 16 KB gzipped |
| Released | `v1.0`, signed APK attached |

### Built and verified

- **The full ruleset** — elimination mode, parity as the impostors' win
  condition, one tie forgiven then fatal, a tie-break lap with a randomly named
  starter, a collective final guess, role-weighted scoring.
- **Android app** — every screen, boards that survive app death, portrait-locked,
  custom launcher icon.
- **A menu, saved games and a settings screen** — several named boards at once,
  each with its own players and scoreboard; the house rules set once and shared
  by all of them; a way out of a round from any screen that keeps the board
  without ever writing the secret word to storage.
- **An in-app updater** — checks the latest GitHub release and hands its APK to
  the system installer. The app's only two permissions exist for it, and nothing
  touches the network unless the button is pressed.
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
- **Device testing** — the icon in both themed and full-colour form, and two
  complete rounds played on real hardware: one where the
  caught impostor stole the win by naming the word, and one driven deliberately
  into a six-way deadlock, through a tie-break lap and two wrong eliminations, to
  a parity win. The category editor was driven on device too, confirming that
  every field reaches the accessibility tree with its own label.

### How it is put together

- **`game/` has no Android imports.** The whole ruleset is pure functions over an
  immutable `RoundState`. That is what makes it testable in seconds without an
  emulator, and what let it transliterate into TypeScript almost line for line.
- **`Phase` is the router, for the round.** A sealed interface with one case per
  screen of a round; `when (phase)` is the entire navigation layer, and
  exhaustiveness makes a reachable state without a screen a compile error. There
  is no navigation library. Everything that is not part of a round — the menu,
  the saved games, the settings — is a `Screen` routed above it, because putting
  those into `Phase` would break the invariant that makes the check worth having.
- **Word content is generated, not copied.** `WordPacks.kt` is the single source
  of truth and `web/scripts/sync-words.mjs` emits the TypeScript copy. CI fails
  if the two drift.
- **No framework on the web.** The app is a state machine, so one `render(state)`
  is the whole view layer.

---

## What is left

Nothing on the agreed list. All eleven items in `TASK.md` are done, the five
decisions it was blocked on are recorded there with their reasons, and `v1.0` is
tagged and published with the signed APK attached.

What is *not* done is distribution beyond GitHub: there is no Play Store listing
and no F-Droid entry. The in-app updater covers the gap for anyone who has the
app, which is why it was worth building first. Note for whoever does the store
work: the keystore is the part worth care — lose it and the app can never be
updated under the same identity again, because Play and Android both key update
eligibility to the signature rather than to the package name.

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

**Sound on the reveal.** The Arcade design called for a sting on the reveal and
it was never wired up. Haptics are now in — the card turning, the lap clock
running out, a ballot cast, the verdict — but there is still no sound at all.

This entry used to suggest "a different vibration for the impostor card". It must
not be built: a buzz is audible across a quiet table, so a weight that varies by
role announces the role to the room. The reveal is deliberately the same tap
either way, and [CONTRIBUTING.md](CONTRIBUTING.md) says why. The same objection
applies to a different *sound* per role, which is the form the idea will take
next. *Low effort, moderate value, one trap in it.*

**Expand the test net on the Android UI.** There are 71 unit tests on the rules,
the storage repair and the version comparison, and essentially none on the
Compose layer — the only instrumented test asserts the package name. The web
build is better off here: its jsdom suite clicks through whole rounds, and it is
what caught the phantom migrated board and the vote screen that was missing its
home button. Screenshot or Compose tests over the fifteen screens would close the
gap. *Medium effort, moderate value — and the asymmetry is the argument for it.*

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

- **The in-app updater cannot skip Android's install prompt**, and nothing can.
  "Update in the app" means downloading the APK and handing it to the package
  installer. It also needs "install unknown apps" granted, and an update only
  installs over a build signed with the same key — so the first release install
  over a sideloaded debug build needs an uninstall first.
- **A pre-release tag is invisible to the updater.** `Version.parse` refuses
  anything that is not a plain dotted version, so `v1.1-beta` leaves the app
  reporting itself up to date. Deliberate — guessing risks offering an install of
  an older build — but worth knowing before tagging one.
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
   Now the clearest remaining gap: the Android app can be installed and updates
   itself, while the web build still needs a connection every time.
2. **Sound on the reveal** — cheap theatre, already designed for, and the one
   half of it still missing now that haptics are in.
3. Everything else, by taste.
