package io.github.whoissaaif.impostor.ui.theme

import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.graphics.Color

/*
 * "Arcade": flat, bold, graphic. Hard offset shadows, thick black keylines,
 * no gradients and no blurred elevation.
 *
 * Chosen partly because it survives the conditions this game is played in — a
 * phone passed round a dim room, often at low brightness on a cheap panel.
 * Black on flat colour stays legible where soft shadows and translucency do not.
 */

/** Page background. */
val ArcadeGround = Color(0xFFF4EFE2)

/** Text, and every keyline. Near-black rather than pure, to sit on warm paper. */
val ArcadeInk = Color(0xFF0B0B0B)

/** Raised card fill. */
val ArcadePaper = Color(0xFFFFFFFF)

/** Secondary text. Passes AA on both [ArcadeGround] and [ArcadePaper]. */
val ArcadeMuted = Color(0xFF5B544A)

/** Fill for something already done: a seen card, a player who has spoken. */
val ArcadeSpent = Color(0xFFE6E0D2)
val ArcadeSpentInk = Color(0xFF6F6959)

/** Primary action. */
val ArcadeAccent = Color(0xFFFFD93D)

/** Impostor, elimination, anything with teeth. */
val ArcadeDanger = Color(0xFFFF5376)
val ArcadeDangerInk = Color(0xFFD6264A)

/** Laps, counts, neutral information. */
val ArcadeInfo = Color(0xFF7DD3FC)

/** Innocents, a win, a correct guess. */
val ArcadeSuccess = Color(0xFF3CCB7F)

/**
 * The same two signals, dark enough to be read as text on paper.
 *
 * [ArcadeSuccess] and [ArcadeDanger] are fills: the language puts black text
 * on them and they are chosen to be bright behind it. Turned round and used
 * as ink on paper they are roughly 2:1 and 3:1, which is unreadable and
 * borderline. These are the same hues taken down to about 4.6:1 and 5:1.
 */
val ArcadeSuccessInk = Color(0xFF1F8A57)

/**
 * Every fill in this theme is light enough to take black text, so every `on*`
 * role is [ArcadeInk]. That single fact is what lets the UI put black type on
 * any surface without checking first.
 *
 * There is no dark scheme and no dynamic colour: the look is the product, and a
 * party game should not change appearance because one player's phone is in dark
 * mode.
 */
internal val ArcadeColorScheme = lightColorScheme(
    primary = ArcadeAccent,
    onPrimary = ArcadeInk,
    primaryContainer = ArcadeAccent,
    onPrimaryContainer = ArcadeInk,
    secondary = ArcadeInfo,
    onSecondary = ArcadeInk,
    secondaryContainer = ArcadeInfo,
    onSecondaryContainer = ArcadeInk,
    tertiary = ArcadeSuccess,
    onTertiary = ArcadeInk,
    tertiaryContainer = ArcadeSuccess,
    onTertiaryContainer = ArcadeInk,
    error = ArcadeDanger,
    onError = ArcadeInk,
    errorContainer = ArcadeDanger,
    onErrorContainer = ArcadeInk,
    background = ArcadeGround,
    onBackground = ArcadeInk,
    surface = ArcadePaper,
    onSurface = ArcadeInk,
    surfaceVariant = ArcadeSpent,
    onSurfaceVariant = ArcadeSpentInk,
    outline = ArcadeInk,
    outlineVariant = ArcadeSpent,
    scrim = ArcadeInk,
)
