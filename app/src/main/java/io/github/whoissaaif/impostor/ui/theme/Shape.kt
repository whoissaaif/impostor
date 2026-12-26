package io.github.whoissaaif.impostor.ui.theme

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
}
