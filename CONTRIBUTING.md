# Contributing

Impostor is a pass-the-phone social deduction party game for Android, with a
static web build for GitHub Pages. One device, 3–10 players, clues spoken aloud.

- Package: `io.github.whoissaaif.impostor` · minSdk 30 · compileSdk/targetSdk 37
- Stack: AGP 9.4.1 (Kotlin built in, no separate Kotlin Android plugin), Kotlin
  2.2.10, Gradle 9.6, Compose BOM 2026.02.01, Material 3

## Commands

```bash
# Android
./gradlew :app:testDebugUnitTest   # rules engine tests, no emulator needed
./gradlew :app:assembleDebug       # build the APK
./gradlew :app:installDebug        # install on a connected device

# Web (from web/)
npm test                           # engine + DOM tests, jsdom, no browser
npm run dev                        # dev server
npm run build                      # typecheck then build to web/dist
node scripts/sync-words.mjs        # regenerate the word packs from the Kotlin
```

## Architecture

**`game/` is pure Kotlin.** No Android, Compose, storage or clock imports are
allowed in that package. The whole ruleset lives there as pure functions over an
immutable `RoundState`, which is what makes it unit-testable without an emulator
and what lets it transliterate into TypeScript for the web build. Keep it that way.

- `Model.kt` — `Role`, `Winner`, `EndReason`, `Player`, `SecretWord`, `GameSettings`
- `Round.kt` — `Phase` (one class per screen), `RoundState` + derived properties
- `RoundEngine.kt` — all transitions, the win checks, scoring
- `CustomPacks.kt` — the `WordPack` type, its validation and its id scheme

`Random` is always a parameter with a default, never a global, so tests can seed it.

**`web/` is the same game, transliterated.** Vanilla TypeScript, no framework:
the app is a state machine, so one `render(state)` into `innerHTML` is the whole
view layer. `web/src/game/` mirrors `app/.../game/` file for file, with the same
names and the same order of checks — `model.ts`, `round.ts`, `engine.ts`,
`customPacks.ts`. Kotlin's sealed `Phase` becomes a discriminated union, so
`switch` is still exhaustive and a missing screen is still a compile error.

- `web/src/session.ts` — localStorage, the counterpart of `data/SessionStore.kt`
- `web/src/screens.ts` — one function per phase, returning HTML
- `web/src/main.ts` — event delegation on `#app`, the timers, the wiring

Two things the web side must keep doing, because `innerHTML` makes both easy to
lose: escape every player name with `esc()` (they are user input), and leave the
text fields alone on input rather than re-rendering, which would drop the caret.

**Word packs are generated, not copied.** `WordPacks.kt` is the single source of
truth; `web/src/game/words.generated.ts` is produced from it by
`web/scripts/sync-words.mjs` and committed. CI fails if the two drift. Edit the
Kotlin, then re-run the script. Categories the table writes itself are *not*
generated — they live in storage and are merged with the built-ins at the point
of the draw.

## The ruleset — decisions already made, do not re-litigate

These were chosen deliberately. Several are non-obvious and easy to "fix" wrongly.

- **Elimination mode.** One player out per vote; the round continues with a fresh
  clue lap until every impostor is out or the impostors reach parity.
- **Win check order.** `allImpostorsCaught` is tested *before* `impostorsAtParity`.
  Under the `maxImpostors` cap the two cannot both hold, but the order is free and
  keeps the rule safe if the cap is ever loosened.
- **Parity** = `aliveImpostors >= aliveInnocents`. The `playerCount / 3` impostor cap
  is load-bearing: it guarantees a freshly dealt round is never already at parity.
- **Ties.** First tie in a round is voided and triggers one **tie-break lap** with a
  new random starter, then a re-vote. Second tie anywhere in the round hands it to
  the impostors. `tieAlreadyVoided` is **round-scoped, not vote-scoped** — resetting
  it per vote would let a table stall for ever.
- **Tie-break lap** is a single lap, keeps the lap number it interrupted, and rejoins
  at the **vote**, not the discussion.
- **Final guess.** Only once every impostor is out: they get one collective guess at
  the word. Right steals the win; wrong and the innocents take it.
- **Scoring** is role-weighted — innocents 1, impostors 3 — and goes to the whole
  winning side including players eliminated along the way.
- **Eliminated players are silent**: no clue, no ballot.
- **Clues are spoken, never typed.** The app therefore records *no clue history* and
  can only mark a player spoken / waiting. Do not add a clue log without asking.
- **Impostors draw hints independently**, so two impostors cannot identify each other
  by comparing hints. Partner names are shown only when the table enabled it.
- **No self-voting.** `eligibleSuspects` excludes the voter.
- Role is revealed on elimination. This is what makes the parity meter possible; the
  two are coupled, so hiding roles means dropping the meter too.

## Word and hint content

Every entry — shipped or written by a table — follows the same three rules, and
both test suites assert them:

- exactly three hints, one word each
- indirect associations, not descriptions: no colour, size or shape
- never the word itself, a synonym, a rhyme or a derivative

The substring check is strict in both directions: a hint may not contain the
word and the word may not contain a hint. "Ant" with the hint "antenna" fails,
and that is deliberate — it is the cheap way to catch a giveaway.

## Shuffling

Impostor assignment uses **Fisher–Yates**. Never `sort { Random.nextDouble() - 0.5 }`
— a random comparator is not a uniform permutation and biases early seats, which in a
deduction game is a real fairness defect.

## Visual language — "Arcade"

Flat, bold, graphic.

| token | value |
|---|---|
| ground | `#F4EFE2` |
| ink / keyline | `#0B0B0B` |
| surface | `#FFFFFF` |
| muted text | `#5B544A` (passes AA on the ground) |
| spent / done | `#E6E0D2`, text `#6F6959` |
| accent (primary) | `#FFD93D` |
| danger / impostor | `#FF5376` |
| info / lap | `#7DD3FC` |
| success / innocents | `#3CCB7F` |

- Keylines are 2.5dp black; cards use a hard offset shadow (`4dp 4dp`, no blur) and
  radius 8–12dp. Headings: Archivo Black, uppercase. Body: DM Sans 400/700.
- **Shadow carries state**: shadow present = actionable, shadow removed = done/spent.
  Use one boolean on the shared surface composable rather than restyling per screen.
- All text on coloured fills is black. Touch targets ≥ 44dp.
- No gradients, no blurred elevation, no emoji.

## The app icon

The mark is a dealt card carrying the impostor's dot: paper card, 2.5dp-scale
black keyline, hard offset shadow, `#FF5376` dot, on the accent ground. It is
drawn four times and all four have to agree:

| File | What it is |
|---|---|
| `res/drawable/ic_launcher_foreground.xml` | the adaptive foreground |
| `res/drawable/ic_launcher_background.xml` | the flat accent ground |
| `res/drawable/ic_launcher_monochrome.xml` | the Android 13+ themed icon |
| `res/mipmap-*/ic_launcher*.webp` | legacy rasters, generated |
| `web/public/favicon.svg` | the web build |

Two rules, both learned the hard way:

- **The adaptive safe zone is a hard constraint, not a guideline.** Only the
  central 72dp circle of the 108dp canvas survives a launcher's mask. The card,
  its keyline *and* its shadow are sized and centred as one composition to sit
  inside a radius of 36 from (54,54). The icon this replaced put the card's
  corners at a radius of 42.6, so every circular launcher was quietly slicing
  them off.
- **The monochrome drawable cannot be the colour one.** Themed icons keep only
  the alpha channel and tint it, so a filled shape becomes a featureless blob —
  which is exactly what pointing `<monochrome>` at the foreground produced. The
  themed variant draws the card as a keyline and the dot as a fill, so the alpha
  channel itself carries the mark, and it drops the shadow, which means nothing
  without a second colour to cast it against.

The raster mipmaps are generated, not drawn:

```bash
python tools/render_launcher_icons.py   # needs Pillow; output is committed
```

Nothing on a supported device loads them — `minSdk` is 30 and an `anydpi`
resource beats every density qualifier — but they are kept correct because
F-Droid extracts an app's icon from the raster mipmaps rather than rendering the
vector.

## Conventions

- `RoundState` is immutable; every transition returns a new instance.
- Engine functions `require(...)` their expected phase and fail loudly — a wrong-phase
  call is a bug, not a recoverable state.
- Spelling is **impostor** throughout, never "imposter".
- Word packs are keyed by locale from the start even though only English ships.
- Do not commit `local.properties` or `keystore.properties`.
- `BasicTextField` has no placeholder slot and the hint drawn behind it does **not**
  reach the accessibility tree — verified on device, the field arrived at TalkBack
  with no label at all. Any new field must set `contentDescription` itself, as
  `ArcadeTextField` now does.

## Cutting a release

`assembleRelease` runs R8, which takes the APK from about 32 MB to about 3 MB,
and shrinks resources. It works on a fresh clone with no setup, producing
`app-release-unsigned.apk` — useful for checking that minification has not
broken anything even if you cannot sign.

To sign, create a keystore once and point an untracked properties file at it:

```bash
keytool -genkeypair -v -keystore impostor-release.jks -alias impostor \
  -keyalg RSA -keysize 4096 -validity 10000
```

Then write `keystore.properties` at the repository root — it is gitignored, and
so are `*.jks` and `*.keystore`:

```properties
storeFile=impostor-release.jks
storePassword=…
keyAlias=impostor
keyPassword=…
```

```bash
./gradlew :app:assembleRelease   # app/build/outputs/apk/release/app-release.apk
./gradlew :app:bundleRelease     # app/build/outputs/bundle/release/ for Play
```

Keep the keystore and its passwords backed up somewhere outside the repository.
Losing them means the app can never be updated under the same identity again:
Play and Android both key update eligibility to the signature, not the package
name.

Two things worth re-checking whenever the release configuration changes, because
only the release variant can break them:

- **Serialization survives R8.** The stored session is kotlinx-serialization, and
  it is reached reflectively. The library ships its own keep rules, so no rules
  of ours are needed, but the generated `$$serializer` classes should be present
  in the shrunk DEX. If a release build starts with an empty scoreboard where a
  debug build does not, this is why.
- **`localeFilters` is set to English only.** Adding a language means adding it
  there too, or the new translations are stripped out of the package.

## Checking it on a device

```bash
./gradlew :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n io.github.whoissaaif.impostor/.MainActivity
```

Git Bash rewrites device paths, so `adb shell screencap -p /sdcard/x.png` lands in
`C:/Program Files/Git/sdcard/`. Use `adb exec-out screencap -p > shot.png` instead.
`adb exec-out uiautomator dump /dev/stdout` prints the view tree, which is the
reliable way to drive the UI by label rather than by guessed pixels.

## Deploying the web build

GitHub Actions publishes `web/dist` to Pages on every push to `main` that touches
`web/` or the Kotlin word packs. `vite.config.ts` sets `base: '/impostor/'`, which
assumes the repository is named `impostor`; rename the repo and that has to change
with it. Pages must be set to "GitHub Actions" as its source in the repo settings
before the first deploy will land.

To check the built site on a phone over USB rather than in a desktop browser:

```bash
cd web && npm run build
# serve dist as /impostor/ on all interfaces, not just ::1 — adb reverse
# connects over 127.0.0.1 and will otherwise return ERR_EMPTY_RESPONSE
adb reverse tcp:4173 tcp:4173
adb shell am start -a android.intent.action.VIEW -d "http://localhost:4173/impostor/"
```

Note that `uiautomator dump` does not see inside browser web content, so the phone
is only good for looking at the web build. Drive it with the jsdom tests in
`web/src/app.test.ts` instead, which click through a whole round.
