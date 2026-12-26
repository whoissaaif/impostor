# Impostor

A pass-the-phone social deduction party game for Android. One device, 3–10
players, clues spoken aloud.

Everyone is shown the same secret word — except the impostors, who see only a
single associated hint and have to work out the rest without giving themselves
away. The table goes round saying one word each, argues, and votes.

## The rules

- **Setup** — names, 1 to 3 impostors (one per three players), 1 to 3 clue laps,
  optional hints, optional partner reveal, optional turn and discussion timers.
- **Deal** — roles shuffled with Fisher–Yates. Each impostor draws their own hint
  independently, so two impostors cannot identify each other by comparing them.
- **Clue laps** — one spoken word each, for as many laps as the table set.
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

## Building

```bash
./gradlew :app:testDebugUnitTest   # the rules engine, no emulator needed
./gradlew :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Requires JDK 17 and an Android SDK with API 37. Minimum supported device is
Android 11 (API 30).

## How it is put together

`game/` is pure Kotlin — no Android, Compose, storage or clock imports. The whole
ruleset lives there as pure functions over an immutable `RoundState`, which is
what makes it unit-testable without an emulator.

`Phase` is a sealed interface with one case per screen, and it doubles as the
navigation state: there is no navigation graph, because `when (phase)` already is
one, and Kotlin's exhaustiveness check guarantees every reachable game state has
a screen.

`ui/theme/` and `ui/components/` hold the "Arcade" look — flat fills, 2.5dp black
keylines and hard offset shadows with no blur. A card's shadow carries its state:
present means actionable, absent means spent.

## Credits

Typefaces are [Archivo Black](https://fonts.google.com/specimen/Archivo+Black)
and [DM Sans](https://fonts.google.com/specimen/DM+Sans), both under the SIL Open
Font License 1.1. Licence texts ship in `app/src/main/assets/licenses/`.

Code is MIT licensed.
