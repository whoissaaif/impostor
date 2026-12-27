package io.github.whoissaaif.impostor.ui.theme

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Shapes
import androidx.compose.ui.unit.dp

internal val ArcadeShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp),
    small = RoundedCornerShape(8.dp),
    medium = RoundedCornerShape(10.dp),
    large = RoundedCornerShape(12.dp),
    extraLarge = RoundedCornerShape(14.dp),
)

/**
 * The measurements that make the look consistent. Kept as plain constants
 * rather than a composition local: they never vary at runtime, and a wrong
 * keyline width is then a compile-time typo rather than a theme lookup.
 */
object Arcade {
    /** Every border in the app. Thick enough to read as a drawn line. */
    val Keyline = 2.5.dp

    /** The hard offset shadow. No blur — that is the whole point. */
    val ShadowOffset = 4.dp

    /** A smaller offset for chips and other inline surfaces. */
    val ShadowOffsetSmall = 3.dp

    /** Minimum touch target. */
    val Touch = 48.dp

    val ScreenPadding = 20.dp
    val Gap = 12.dp
    val GapSmall = 8.dp

    // ---- motion ---------------------------------------------------------
    //
    // Durations rather than specs, so this file stays free of animation
    // imports and the look's measurements all read in one place. Every one of
    // them is paced for paper being moved: short, and eased linearly or not at
    // all. The app does not fade anything — a cross-fade contradicts flat
    // fills and hard edges, and there is nothing in the language to dissolve.

    /** How long a surface takes to bottom out under a finger. */
    const val PressMillis = 70

    /** A knob sliding, and a pip leaving the parity meter. */
    const val TurnMillis = 180

    /**
     * A whole card turning over in the hand.
     *
     * Longer than anything else here, and the one eased curve in the app. A
     * card has mass: at 180ms it snaps like a flicked switch, and the point of
     * the turn is that the table sees a card being handled. The curve is
     * front-loaded, so most of the distance is covered early and the wait to
     * read it does not feel like the full duration.
     */
    const val FlipMillis = 450
    val FlipEasing = CubicBezierEasing(0.2f, 0.8f, 0.2f, 1f)

    /** Half of the clock's thump in its last ten seconds. */
    const val ThumpMillis = 90

    /** The scoreboard counting up to its new total. */
    const val CountMillis = 650
}
