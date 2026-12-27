package io.github.whoissaaif.impostor.ui.components

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.remember
import androidx.compose.ui.hapticfeedback.HapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback

/**
 * The app's whole haptic vocabulary, in one place.
 *
 * The device is handed round a table in a noisy room and is often not being
 * looked at by whoever is holding it. Every confirmation the app gives was
 * visual, so the few moments that matter when nobody is watching now have a
 * tap as well. There are five and there should not be more: a game that buzzes
 * at everything is one people turn the feedback off for.
 *
 * **The reveal is the same tap whichever role is drawn, by construction.**
 * [HoldToReveal] does not know what is under the cover, so there is nothing
 * there to branch on. A different weight for an impostor would announce the
 * role to everyone within earshot of the buzz — which is worse than no haptics
 * at all, and exactly the kind of leak a helpful-looking change introduces.
 *
 * This goes through [LocalHapticFeedback] rather than `Vibrator`, for two
 * reasons. The platform view API needs no permission, and the app took its
 * first two only under protest for the updater; and it honours the system's own
 * touch-feedback setting for free, which a raw vibrator call ignores. Anyone who
 * has turned haptics off system-wide gets silence without the app asking.
 *
 * The web build gets none of this. `navigator.vibrate` does not exist on iOS and
 * is unreliable elsewhere, and that gap is deliberate rather than an oversight:
 * the two builds mirror the *rules*, not the hardware.
 */
@Stable
class TableHaptics internal constructor(private val feedback: HapticFeedback) {

    /** A card turning face up. The one moment the game turns on. */
    fun cardTurned() = feedback.performHapticFeedback(HapticFeedbackType.Confirm)

    /**
     * A card dropping back face down. Lighter than the turn, so a thumb knows
     * the cover is down without looking.
     */
    fun cardCovered() = feedback.performHapticFeedback(HapticFeedbackType.ToggleOff)

    /**
     * The lap clock reaching zero: the one event nobody is watching for, on a
     * device that may well be face down on the table by then.
     */
    fun timeUp() = feedback.performHapticFeedback(HapticFeedbackType.LongPress)

    /** A ballot committed. There is no undo, so it is worth feeling. */
    fun ballotCast() = feedback.performHapticFeedback(HapticFeedbackType.Confirm)

    /** A player eliminated and their role turned over. */
    fun verdict() = feedback.performHapticFeedback(HapticFeedbackType.LongPress)
}

@Composable
fun rememberTableHaptics(): TableHaptics {
    val feedback = LocalHapticFeedback.current
    return remember(feedback) { TableHaptics(feedback) }
}
