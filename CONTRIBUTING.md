# Contributing

Impostor is a pass-the-phone social deduction party game for Android, with a
static web build for GitHub Pages. One device, 3–20 players, clues spoken aloud.

- Package: `io.github.whoissaaif.impostor` · minSdk 30 · compileSdk/targetSdk 37
- Stack: AGP 9.4.1 (Kotlin built in, no separate Kotlin Android plugin), Kotlin
  2.2.10, Gradle 9.6, Compose BOM 2026.02.01, Material 3

## Commands

```bash
# Android
./gradlew :app:testDebugUnitTest   # rules engine tests, no emulator needed
./gradlew :app:assembleDebug       # build the APK
./gradlew :app:installDebug        # install on a connected device

# Web and the rulebook (from the repository root — npm workspaces)
npm install                        # installs every workspace at once
npm test                           # both suites: rules in shared/, DOM in web/
npm run dev                        # dev server
npm run build                      # typecheck then build to web/dist
npm run sync-words                 # regenerate the word packs from the Kotlin

# One workspace at a time, when that is what you want
npm test --workspace shared        # the rules and the projection
npm test --workspace web           # the page
```

`npm ci` inside `web/` does **not** work: it would not see the `shared` package
the site depends on. Install from the root.

```bash
# The room (from worker/)
npx wrangler login                 # once, against your own Cloudflare account
npm run dev --workspace worker     # wrangler dev, with a local Durable Object
npm run deploy --workspace worker  # wrangler deploy
```

`worker/`'s unit tests need no `workerd`: `room.ts` takes the platform through
`RoomPort`, so `npm test --workspace worker` is a plain Node run.

**That is also what they cannot see.** Stubbing the port means they never run
`index.ts` — not the Durable Object wiring, not the hibernation attachment that
carries a member token across a closed socket, not the claim handshake, not
CORS. `npm run verify --workspace worker` drives a real room over real sockets
against `wrangler dev` and covers exactly that gap. Run it after touching
`index.ts`; it found a room that became permanently hostless once every member's
phone had slept, which no stub could have dropped a socket hard enough to catch.

Both need `workerd`, whose install script has to be approved once:
`npm install-scripts approve workerd` and `... approve esbuild`.

**Playing it locally** takes two terminals, from the repo root:

```
npm run room     # the Durable Object, on 127.0.0.1:8787
npm run dev      # the site, on 127.0.0.1:5173
```

Then open two browser windows on the site: host a room in one, join it with
the code in the other. `web/.env.development` points the online game at the
local room, so nothing has to be set in the shell — which also keeps the
instructions the same on bash and PowerShell. A production build never reads
that file.

**Stop `wrangler dev` with Ctrl+C, and check it actually stopped.** On Windows
it is three processes — an npx shim, `wrangler.js`, and the `workerd` it
supervises — and killing only the last one achieves nothing, because the
supervisor starts another. `pkill -f "wrangler dev"` from Git Bash does not
reach any of them.

Every instance opens the same SQLite files under `worker/.wrangler`, so a
second one that is still alive leaves the next run looping on `database is
locked: SQLITE_BUSY`. The error names a database and the cause is a process.
To see what is really running:

```
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -like '*wrangler*' }
```

Kill those by id with `taskkill /PID <id> /T /F` — the tree, parent first.
Then `rm -rf worker/.wrangler` if it still complains: that directory holds
nothing but local test rooms and is ignored, so deleting it is always safe.

`SLOW=1 npm run verify --workspace worker` adds the two checks that need real
time to pass: a Durable Object alarm firing by itself, and a member surviving a
genuine hibernation eviction. Three minutes, and worth it after touching the
clock — every verdict screen in the game depends on an alarm arriving, and the
unit tests call `onAlarm` by hand, which proves the transition and not the wake.

**A field added to `RoomRecord` has to be added to `restore()` as well.** Rooms
live for thirty days and deploys land under them, so a record read back may come
from a build that never wrote that field; `undefined` slips past a `!== null`
guard and throws on the next access. This is not theoretical — it is how
`restore()` came to exist. See ONLINE.md §9.

## Architecture

**`game/` is pure Kotlin.** No Android, Compose, storage or clock imports are
allowed in that package. The whole ruleset lives there as pure functions over an
immutable `RoundState`, which is what makes it unit-testable without an emulator
and what lets it transliterate into TypeScript for the web build. Keep it that way.

- `Model.kt` — `Role`, `Winner`, `EndReason`, `Player`, `SecretWord`, `GameSettings`
- `Round.kt` — `Phase` (one class per screen), `RoundState` + derived properties
- `RoundEngine.kt` — all transitions, the win checks, scoring
- `CustomPacks.kt` — the `WordPack` type, its validation and its id scheme

**`Phase` is the round, and only the round.** Every case is a screen in the
round's flow, which is what makes `when (phase)` the whole navigation layer and a
reachable round state without a screen a compile error. Everything that is *not*
a round — the menu, the saved-games list, the settings sheet, the new-game sheet,
the category editor — is a `Screen` instead, routed above it in `ImpostorApp`.
Putting any of those into `Phase` would break the one invariant that makes the
sealed interface worth having.

`Random` is always a parameter with a default, never a global, so tests can seed it.

**`shared/` is the same game, transliterated — and it is a package, not a
folder.** Three npm workspaces: `shared/` owns the rulebook, `web/` is the site,
and a room server will be the third. `shared/src/game/` mirrors `app/.../game/`
file for file, with the same names and the same order of checks — `model.ts`,
`round.ts`, `engine.ts`, `customPacks.ts`. Kotlin's sealed `Phase` becomes a
discriminated union, so `switch` is still exhaustive and a missing screen is
still a compile error.

`shared/tsconfig.json` leaves `DOM` out of `lib` on purpose. The package is
meant to run on a server as well as in a page, and `game/` is supposed to know
about neither a screen nor a clock — omitting the library makes that a compile
error rather than a convention somebody has to remember.

- `shared/src/protocol.ts` — the wire types: what a client may know and ask for
- `shared/src/view.ts` — `view(state, playerId)`, the security boundary
- `web/src/session.ts` — localStorage, the counterpart of `data/SessionStore.kt`,
  including the same repair pass and the same version-1 migration
- `web/src/screens.ts` — one function per phase, returning HTML
- `web/src/main.ts` — event delegation on `#app`, the timers, the wiring

**The page renders a projection, never the round.** `render()` holds a
`RoundState` but hands the screens a `TableView` or a `PlayerView` from
`view.ts`, even though it could pass the round whole. Two reasons, and both are
the point: a round carries the secret word and every role, so it can never cross
a socket; and one render path serving both the passed device and an online
client is what stops the two interfaces drifting. A consequence worth knowing:
every local round exercises the projection, which is why its tests are worth
trusting. See [ONLINE.md](ONLINE.md).

Two things the web side must keep doing, because `innerHTML` makes both easy to
lose: escape every player name with `esc()` (they are user input), and leave the
text fields alone on input rather than re-rendering, which would drop the caret.

**Word packs are generated, not copied.** `WordPacks.kt` is the single source of
truth; `shared/src/game/words.generated.ts` is produced from it by
`shared/scripts/sync-words.mjs` and committed. CI fails if the two drift — in
two ways, and both are wanted: the generator throws on content that breaks the
three-hint rule, and a valid change to the Kotlin leaves the committed copy
different from the regenerated one. Edit the Kotlin, then run
`npm run sync-words`. Categories the table writes itself are *not*
generated — they live in storage and are merged with the built-ins at the point
of the draw.

## What is stored, and what deliberately is not

`SessionSnapshot` (schema 2) holds three things: the table's **house rules**,
every **saved game**, and the **categories the table wrote**. `GameSettings` is
derived from the rules plus whichever board is open, never stored beside them, so
there is one copy of each setting and no chance of two drifting.

- **A game** is a name, a timestamp, a roster, an impostor count, a scoreboard
  and the words it has played. It is a *draft* until its first round is dealt,
  which is what keeps empty boards out of the list. The list is capped at 20,
  oldest dropped — a preferences blob that only grows is its own bug.
- **The house rules** are laps, the lap timer, the discussion timer, the two
  difficulty switches and the category selection. They are shared by every board
  on the device, which is the whole justification for a settings screen.
- **The round in progress is never written.** The secret word would then be
  readable afterwards, for ever, by anyone who plays. This is why leaving a round
  can only keep the *board*, and why the home prompt asks what happens to the
  deal rather than offering to resume.

Both platforms check the stored `version` **before** choosing which shape to
decode. Version 1 — one unnamed board with the rules beside it — overlaps version
2 enough that decoding one as the other succeeds and quietly returns an empty
list of games, so a table five rounds in would open the app to a blank menu. An
empty store is its own third case: read as version 1 it migrates into a phantom
board nobody played.

Stored data is repaired before it is trusted, in `repaired()` and its web twin.
That matters most for packs: one read straight off disk would be *dealt*, so a
hint that gives the word away has to be stopped there or not at all.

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
- **Clues are spoken, never typed.** The app therefore records *no clue history*.
  Do not add a clue log without asking.
- **A clue lap is timed as a whole, not per speaker**, and the timer is what ends
  it; there is no per-turn advance. `Phase.Clue` therefore does not know whose
  turn it is — only the lap, who starts it, and whether it is a tie-break. One
  "Everyone has spoken" button ends the whole lap early, which is not a per-turn
  advance. `speakingOrder` is the order the table is *shown*; nothing checks that
  they keep to it.
- **Impostors draw hints independently**, so two impostors cannot identify each other
  by comparing hints. Partner names are shown only when the table enabled it.
- **No self-voting.** `eligibleSuspects` excludes the voter.
- Role is revealed on elimination. This is what makes the parity meter possible; the
  two are coupled, so hiding roles means dropping the meter too.
- **No screen ever prints the secret word outside a reveal card or the result.**
  The device is being passed around. The first draft of the home prompt named the
  word while explaining that abandoning the round would return it to the pool,
  which would have handed it to the impostor off the one prompt meant to be safe.
- **A reveal card is face down until it is held.** The whole body goes under the
  one cover, not the word alone: the cards are coloured by role and the partner
  list exists only for impostors, so showing any part of one early names the
  impostor without printing the word. Three details are load-bearing and easy to
  undo by accident:
  - *The cover replaces the content, it does not sit over it.* An opaque card on
    top hides the word from eyes but not from a screen reader, which follows the
    composition tree on Android and the render tree on the web. Composing one or
    the other — and `display: none`, not `visibility` or opacity, on the web —
    is what makes "covered" true for everything that reads the screen.
  - *The gesture belongs to something that outlives the flip.* On Android the
    `pointerInput` is on the outer box, not the cover; on the web the flip is
    written to the DOM rather than going through `render()`, which replaces
    `innerHTML` wholesale. Either mistake tears the element out from under the
    finger holding it, so the release lands on a detached node and the card
    either strobes or stays face up with nobody holding it.
  - *Losing focus covers it.* Android watches `isWindowFocused` rather than the
    lifecycle, because the notification shade takes focus without pausing the
    activity; the web covers on `pointercancel`, `blur` and `visibilitychange`.
- **"Got it — pass it on" is dead until the card has been read once.** With a
  face-down card somebody can otherwise confirm without ever looking, which marks
  that player seen and silently skips them for the round.
- **The reveal taps the same way whichever role is drawn.** A buzz carries
  across a quiet table, so a weight that varied by role would announce the role
  to everyone within earshot. `HoldToReveal` does not know what is under the
  cover, so there is nothing there to branch on — the guarantee is structural
  rather than a rule somebody has to remember. The same objection will apply to
  sound when it arrives.
- **Haptics go through `LocalHapticFeedback`, never `Vibrator`.** The platform
  view API needs no permission — the app has two and took both under protest —
  and it honours the system touch-feedback setting for free, which a raw
  vibrator call ignores. The whole vocabulary is five taps in `TableHaptics`
  and should stay about that size: a game that buzzes at everything is one
  people switch the feedback off for. The web build has none, because
  `navigator.vibrate` is absent on iOS and unreliable elsewhere; the two builds
  mirror the rules, not the hardware.
- **The hold cannot be the only way in.** A press-and-hold is invisible to
  TalkBack and unreachable with a switch or with limited dexterity, so both
  builds carry a real focusable control beside it. It is opt-in per card and
  drops the moment the app loses focus.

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
  A disabled button is spent and casts none either — recolouring it is not
  enough. Keep the room for the shadow reserved in the padding so the button
  does not jump when it unlocks.
- All text on coloured fills is black. Touch targets ≥ 44dp.
- No gradients, no blurred elevation, no emoji.

### Art on a screen

Two rules, both learnt by putting the menu on a phone rather than by reading it.

Size a piece of art from its own proportion, not from a share of the row. Three
cards given a third of the width each grow with the device and arrive as three
slabs; fixing the height and letting the card's proportion set the width keeps
the drawing the same size everywhere.

Hold room back for anything rotated. Layout measures a rotated element square
and its corners then swing outside that box — at 11 degrees a card stands about
17dp proud on each outer edge. Measure against the full width and the ends of
the composition run off the screen while the source still looks right.

### Words on a screen

The game is played off the phone. The phone deals, times and counts; the
talking happens at the table. Every sentence on a screen is a sentence
somebody reads instead of playing.

So: a screen says what it is and what to do, once. If the drawing says it, the
caption goes. If the button says it, the label above it goes. If the heading
and the instruction are the same sentence at two sizes, keep one. A disabled
button already says why it is disabled by being disabled.

What does not go is the one piece of text that tells the table whose turn it
is. The reveal card and the ballot both carry a name, and neither name is
decoration — it is the only thing saying who should be holding the phone.

### The hand on the front door

Three cards, three marks: a yellow square, a triangle the colour of the
ground, a pink disc. Everything that is not ink takes a keyline, so each
shape has an edge against the card beneath it.

The triangle is a `GenericShape` on Android and an SVG `path` on the web, not
a clipped box. CSS cannot outline a triangle evenly — a border round a
clipped box is clipped away with it, and stacking a smaller clipped shape on
a larger one gives a stroke thinner at the apex than along the base.

### Colour on a secret screen

**The reveal card is paper, whatever the role.** A card that fills the screen
with a flat colour turns the phone into a lamp the colour of the role, and
this game is played in the dark. Pink light on somebody's face names the
impostor to anybody watching the player rather than the screen, from across
the table, without the card ever being turned towards them. That is a worse
leak than the one the face-down cover was built to stop: the cover protects
the card from being read, and nothing protected the reader's face.

The role lives in the text instead, which is a fraction of the light. Both
cards are the same object — role at the head, the one thing that player knows
in the middle — because a glance from a seat away reads position before it
reads anything else, and two cards whose text sat at different heights would
be tellable apart without being read at all.

**Signal colours as ink.** `ArcadeSuccess` and `ArcadeDanger` are fills: the
language puts black text on them, and they are chosen to be bright behind it.
Turned round and used as ink on paper they come out at roughly 2:1 and 3:1,
which is unreadable and borderline. `ArcadeSuccessInk` and `ArcadeDangerInk`
are the same hues taken down to about 4.6:1 and 5:1. Use the Ink pair for
text and the plain pair for fills; never the other way round.

### The reveal card

It is a card, at a card's proportion, turning about its own axis — not a panel
that swaps its contents. Everything a role carries rides on the card, including
the impostor's hint and partners: a loose panel underneath would need covering
separately, and the partner list alone names the impostor.

The two faces must share an outline exactly. A turn that changes the card's
shape halfway through reads as two cards being swapped.

Android composes one face or the other and swaps at 90 degrees, because Compose
has no `backface-visibility`; the content is counter-rotated so it is not drawn
mirrored. The web keeps both faces and hides each one's back, and therefore has
to put `inert` on whichever is turned away — a transform hides nothing from a
screen reader. Do not let either build wrap the content in a second card face:
both the component and the face it is given draw a complete card, and nesting
them puts a blank card around the real one.

### Drawn glyphs

Every mark in the app is a path, not a typed character: a vector drawable on
Android and the identical path inline on the web. The home button was U+2302
HOUSE until it was replaced, and it showed — a typographic character renders
differently on every device, and at 40dp it read as a small shed.

**A glyph's stroke is the keyline.** Stroke 3 in a 24 viewport placed at 20dp
works out at exactly 2.5dp, which is every border in the app. Scale the two
together: a glyph drawn to some other ratio reads as a different language from
the square it sits in, and the easy mistake is to keep a drawing's proportions
from wherever it was designed — stroke 3 in a 48 viewBox at 22px is 1.4dp, a
hairline against its own border.

`ArcadeSquareButton` still takes a typed glyph and is right for the steppers'
plus and minus and the back chevron. `ArcadeIconButton` is the same square
carrying a drawable. Either way the button holds the spoken label and the glyph
is marked decorative: a bare cross announces as nothing useful.

### Motion

Paper being moved, not pixels being dissolved. **The app fades nothing**: a
cross-fade contradicts flat fills and hard edges, and there is nothing in the
language to dissolve. Durations live beside the other measurements in the
`Arcade` object.

- **The press is `pressTravel`, and everything calls it.** The face slides
  down-right by exactly its own shadow offset while the shadow shrinks to
  nothing — a card pressed flat against the page. It falls out of the rule above:
  shadow present means actionable. Buttons, cards, chips, icon squares and the
  GitHub mark all press identically because they all ask the same function how
  far to move.
- **There are no ripples.** Every `clickable` in the app passes
  `indication = null`; the movement is the feedback. A soft expanding circle is
  the one thing in Material that cannot be made to look screen-printed.
- **"Remove animations" is already handled, and must stay that way.** Compose
  watches `Settings.Global.ANIMATOR_DURATION_SCALE` and feeds it to its
  animations as a `MotionDurationScale`; a scale of zero makes them *arrive*
  rather than hurry, and infinite transitions suspend rather than spin. So:
  animate with the animation APIs, and never hand-roll one from `withFrameNanos`
  — that is the one way to build something the setting cannot switch off.
- **Screen changes are not animated**, on either build. A round is a sequence of
  screens handed between people; sliding one over another would imply a spatial
  relationship between "pick a card" and "say one word each" that does not exist.
- **The web has only the press.** `render()` replaces `innerHTML` wholesale, so
  every node is destroyed on each state change and a CSS transition never gets to
  run. `:active` and the switch knob survive because the browser resolves them
  within one render, and so does the reveal card's flip state, which is written to
  the DOM in place. Anything more needs the view layer to key and reuse nodes —
  a decision about the architecture, not about CSS.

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

- **Serialization survives R8.** The stored session *and* the GitHub release the
  updater parses are both kotlinx-serialization, reached reflectively. The
  library ships its own keep rules, so no rules of ours are needed, but the
  generated `$$serializer` classes should be present in the shrunk DEX. If a
  release build starts with an empty scoreboard, or the update check fails only
  in release, this is why. To check, after any change to a stored or parsed
  shape:

  ```bash
  ./gradlew :app:assembleRelease
  unzip -o -q app/build/outputs/apk/release/app-release.apk '*.dex' -d /tmp/apk
  dexdump -f /tmp/apk/classes.dex | grep -oE 'Lio/github/whoissaaif/impostor/data/[A-Za-z$]+;' | sort -u
  ```

  Every `@Serializable` type in `data/` should appear with a `$$serializer`
  beside it.
- **`localeFilters` is set to English only.** Adding a language means adding it
  there too, or the new translations are stripped out of the package.

## Cutting a GitHub release

The in-app updater reads
`https://api.github.com/repos/whoissaaif/impostor/releases/latest` and compares
`tag_name` against `BuildConfig.VERSION_NAME`, so a release is only useful to it
if the tag is a **plain dotted version**, optionally with a leading `v`:
`v1.0`, `v1.1`, `v1.10.2`. `Version.parse` refuses anything else — `v1.1-beta`
and `nightly` return null and the app reports itself up to date rather than
guessing. That is the safe direction, but it does mean a pre-release tag is
invisible to the updater by design.

The release must carry an **APK**, not only an AAB: only an APK can be handed to
the package installer, and `Release.apk` returns null for a release without one.
The UI then says so and points at the GitHub link rather than offering an
install it cannot do.

```bash
./gradlew :app:assembleRelease :app:bundleRelease
git tag -a v1.0 -m "..." && git push origin v1.0
gh release create v1.0 app/build/outputs/apk/release/app-release.apk --notes-file ...
```

Bump `versionCode` **and** `versionName` in `app/build.gradle.kts` together.
Android keys update eligibility to `versionCode`; the updater compares
`versionName`. Leaving one behind means either an update that will not install
or one the app cannot see.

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
`web/`, `shared/`, the root manifests or the Kotlin word packs. It installs from
the root, because the site depends on the `shared` workspace. `vite.config.ts` sets `base: '/impostor/'`, which
assumes the repository is named `impostor`; rename the repo and that has to change
with it. Pages must be set to "GitHub Actions" as its source in the repo settings
before the first deploy will land.

To check the built site on a phone over USB rather than in a desktop browser:

```bash
npm run build   # from the root; the output is still web/dist
# serve dist as /impostor/ on all interfaces, not just ::1 — adb reverse
# connects over 127.0.0.1 and will otherwise return ERR_EMPTY_RESPONSE
adb reverse tcp:4173 tcp:4173
adb shell am start -a android.intent.action.VIEW -d "http://localhost:4173/impostor/"
```

Note that `uiautomator dump` does not see inside browser web content, so the phone
is only good for looking at the web build. Drive it with the jsdom tests in
`web/src/app.test.ts` instead, which click through a whole round, and
`web/src/screens.test.ts`, which covers the verdict screens a clicked round does
not reach.

### The room's own rules

Four things about `worker/` that are easy to undo by accident.

**A line of chat is addressed by the room, never by the sender.** `say` carries
text and nothing else; `channelFor` decides from the round whether that is the
table, the ghosts or the impostors, and `chatFor` filters before the frame is
sent. A client that could name its own channel would let a dead player post to
the living, which is the one thing elimination takes away. Three mutation tests
cover this; if you touch either function, check they still fail when you break
it on purpose.

**Adding a rule means two files.** `PublicRules` in `shared/src/protocol.ts`
*and* `readRules` in `worker/src/room.ts`, which copies only the keys it knows
— deliberately, so an unknown key from a client is dropped. Forget the second
and the setting looks present and will not change. There is a test comparing
the reader's keys against `defaultRules()`, so this now fails loudly.

**A field added to `RoomRecord` has to be added to `restore()`.** Rooms are kept
for thirty days and every deploy lands under them, so a record read back may
predate the field. `undefined` slips past a `!== null` guard and throws on the
next property access.

**Bump `PROTOCOL_VERSION` when a frame's shape changes.** The page and the room
deploy separately — Pages and Workers — so after every release there is a
window where an open tab is older than the room it is talking to. The client
refuses a mismatch and asks for a reload; without the bump it crashes on a
field the room has never heard of.

### Two kinds of test, and what each cannot see

`npm test` stubs `RoomPort`, which is what makes it fast and what makes it
blind: it never runs `index.ts`, so it cannot see the Durable Object wiring,
hibernation, or a socket actually closing.

`npm run verify --workspace worker` drives a real room over real sockets
against `wrangler dev`. It has found every bug that reached a playtest.

`npm run soak --workspace worker` plays whole rounds in one room, dropping
phones mid-lap and reconnecting them. It asks a different question from the
other two: not whether a rule is right, but whether a room that has been
*used* still works. `ROUNDS` and `PLAYERS` are environment variables; turn
them up before a release.
