# Impostor

A pass-the-phone social deduction party game for Android, with a web build that
runs the same game in a browser. One device, 3–20 players, clues spoken aloud.

Everyone is shown the same secret word — except the impostors, who see only a
single associated hint and have to work out the rest without giving themselves
away. The table goes round saying one word each, argues, and votes.

- **Play:** https://whoissaaif.github.io/impostor/
- **Android:** the signed APK is attached to each
  [release](https://github.com/whoissaaif/impostor/releases); the app can fetch
  later ones itself from Settings.

<img src="docs/menu.png" alt="The Impostor menu: a fanned hand of three cards, two plain and one marked, above New game and Continue game." width="300">

## The rules

- **Setup** — name the game and the table, and pick the impostors: one per
  three players, so up to six at a table of twenty. Everything else is a house
  rule, set once in Settings: 1 to 3 clue laps, the lap length, hints, partner
  reveal, the discussion timer and the categories.
- **Deal** — roles shuffled with Fisher–Yates. Each impostor draws their own hint
  independently, so two impostors cannot identify each other by comparing them.
  Every card is handed over face down and shows itself only while a finger is
  held on it, so a mis-tap gives nothing away and nothing is left face up when
  the device moves on.
- **Clue laps** — one spoken word each, for as many laps as the table set. A lap
  is timed as a whole — 3, 5 or 10 minutes — rather than per speaker: the phone
  goes round on its own and the app only names who begins. The lap ends when the
  clock does, or earlier if the table says everyone has spoken.
- **Vote** — a private ballot per living player, passed round on the one phone.
  Nobody may accuse themselves, and no tally is shown until the count.
- **Elimination mode** — one player out per vote, role revealed at once, then a
  fresh clue lap. Play continues until every impostor is caught, or until the
  impostors equal the innocents and can no longer be outvoted.
- **Deadlock** — the first tied vote in a round is forgiven and triggers a
  tie-break lap with a randomly named starter. A second tie hands the round to
  the impostors.
- **The final guess** — once every impostor is out they get one collective shot
  at the word. Name it and they steal the round back.
- **Scoring** — innocents 1 for a group win, an impostor 3 for getting away with
  it, awarded to the whole winning side including players eliminated along the way.

## Games

Several boards can be kept at once, each with its own name, players and
scoreboard — Friday's game and Saturday's game do not share a leaderboard. A
board is saved once its first round is dealt, and "Continue game" lists them with
what is on each.

The round in progress is deliberately **never** saved. Writing the secret word to
storage would leave it readable afterwards, so leaving a round mid-flight keeps
the board and drops the round — either counting that round as played, or undoing
the deal and returning the word to the pool.

## Words

Six categories ship — animals, food, objects, movies, places and jobs — with 25
words apiece, so a table that turns everything on gets 150 rounds before
anything repeats and a single category still lasts an evening.

A table can also **write its own category**: a name, then a word and three hints
per row, saved on the device (or in the browser) and selectable alongside the
shipped packs. The editor holds custom content to the same rules the curated
packs are tested against — three hints, one word each, and none of them may
contain the answer in either direction — because a hint that gives the word away
is the quickest way to spoil a round, whoever wrote it.

## Building

### Android

```bash
./gradlew :app:testDebugUnitTest   # the rules engine, no emulator needed
./gradlew :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Requires JDK 17 and an Android SDK with API 37. Minimum supported device is
Android 11 (API 30).

`./gradlew :app:assembleRelease` builds the shrunk APK — R8 takes it from about
32 MB to about 3 MB. It builds unsigned with no setup; see
[CONTRIBUTING.md](CONTRIBUTING.md) for signing.

### Web

```bash
npm install     # from the repository root: three npm workspaces
npm test        # both suites — the rules in shared/, the page in web/
npm run dev
```

`npm ci` inside `web/` will not work: the site depends on the `shared` package,
so the install has to happen at the root.

GitHub Actions builds `web/` and publishes it to Pages on every push to `main`.

## How it is put together

`game/` is pure Kotlin — no Android, Compose, storage or clock imports. The whole
ruleset lives there as pure functions over an immutable `RoundState`, which is
what makes it unit-testable without an emulator.

`Phase` is a sealed interface with one case per screen of a round, and it doubles
as the navigation state: there is no navigation graph, because `when (phase)`
already is one, and Kotlin's exhaustiveness check guarantees every reachable game
state has a screen. Everything that is not part of a round — the menu, the saved
games, the settings — is a `Screen` routed above it, because putting those into
`Phase` would break the invariant that makes the check worth having.

`ui/theme/` and `ui/components/` hold the "Arcade" look — flat fills, 2.5dp black
keylines and hard offset shadows with no blur. A card's shadow carries its state:
present means actionable, absent means spent.

`shared/` is the same game in TypeScript, with no framework, and it is a package
rather than a folder: three npm workspaces, where `shared/` owns the rulebook and
`web/` is the site. Its `game/` directory mirrors the Kotlin one file for file,
and the sealed `Phase` becomes a discriminated union so `switch` stays exhaustive
there too. Both test suites assert the same rules, which is the only thing that
keeps two implementations of one rulebook honest.

`shared/` also holds `view.ts`, which turns a round into one player's view of it
— withholding the word from the impostors, every unrevealed role, and the
ballots. The page renders that projection rather than the round itself, even
though it has the round in hand. It costs nothing locally and it is the whole
security boundary for playing online; see [ONLINE.md](ONLINE.md).

Word content is not duplicated. `WordPacks.kt` is the single source of truth and
`shared/scripts/sync-words.mjs` generates the TypeScript copy; CI fails if the
two drift apart. Categories a table writes itself are the exception: they are not
generated, because they are not content we ship. They live in storage and are
passed into the draw as a parameter, which is what keeps `game/` free of any
knowledge of where they came from.

The app requests two permissions, both for the in-app updater on the settings
screen: `INTERNET` and `REQUEST_INSTALL_PACKAGES`. Nothing touches the network
unless "Check for updates" is pressed — there is no check on launch and nothing
is sent. The install prompt afterwards is Android's own and cannot be skipped,
which is the point.

## Credits

Typefaces are [Archivo Black](https://fonts.google.com/specimen/Archivo+Black)
and [DM Sans](https://fonts.google.com/specimen/DM+Sans), both under the SIL Open
Font License 1.1. Licence texts ship in `app/src/main/assets/licenses/` and are
served alongside the web build.

Code is MIT licensed.
