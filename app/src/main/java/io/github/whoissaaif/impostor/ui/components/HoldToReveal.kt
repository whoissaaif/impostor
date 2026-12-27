package io.github.whoissaaif.impostor.ui.components

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeAccent
import io.github.whoissaaif.impostor.ui.theme.ArcadeGround
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted
import io.github.whoissaaif.impostor.ui.theme.ArcadePaper
import io.github.whoissaaif.impostor.ui.theme.ArcadeSuccess
import io.github.whoissaaif.impostor.ui.theme.ImpostorTheme

/**
 * Hands a secret over face down on a card the size of a card: [content] fills
 * the face and is drawn only while a finger is held on it, or while the table
 * has asked for it to stay up.
 *
 * Four things about this are deliberate and easy to undo by accident.
 *
 * **It is a card, not a panel.** The whole thing is one object at a playing
 * card's proportion, turning about its own axis — which is the gesture the
 * table already knows, and it is why the face is laid out to be read at arm's
 * length rather than packed to the top of a wide box.
 *
 * **The cover swaps for the content rather than sitting over it.** An opaque
 * card on top would hide the word from eyes but not from TalkBack, which reads
 * the tree underneath — the secret would be spoken aloud to the room off a
 * screen that looks blank. Composing one or the other means a covered card has
 * no word in it to read. It is also how the turn is done without the web's
 * `backface-visibility`, which Compose has no equivalent of: the face is
 * swapped at the halfway point, where the card is edge-on and neither side is
 * legible, and the content's own layer is counter-rotated so it is not drawn
 * as a mirror image.
 *
 * **The gesture is held by the outer box, which never leaves composition.**
 * Putting it on the cover would end the gesture the instant the cover swapped
 * out: the press would cancel, the cover would come back, and the card would
 * strobe under a stationary thumb.
 *
 * **Losing window focus covers it.** Backgrounding, the lock screen and the
 * notification shade all take focus, and the shade in particular does not pause
 * the activity — a lifecycle observer would miss it and leave the word legible
 * under a half-pulled shade.
 */
@Composable
fun HoldToReveal(
    onFirstLook: () -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    var held by remember { mutableStateOf(false) }
    var kept by remember { mutableStateOf(false) }
    val visible = held || kept
    val tap = rememberTableHaptics()

    // Every way a finger can stop being on the card ends in one of these two.
    val focused = LocalWindowInfo.current.isWindowFocused
    LaunchedEffect(focused) {
        if (!focused) {
            held = false
            kept = false
        }
    }
    // A tap as the card turns and a lighter one as it drops back, so a thumb
    // knows where the cover is without looking. `turned` is what keeps the
    // effect's first run — which happens on arrival, with the card face down and
    // nothing yet turned over — from buzzing for a card merely being dealt.
    var turned by remember { mutableStateOf(false) }
    LaunchedEffect(visible) {
        when {
            visible -> {
                turned = true
                onFirstLook()
                tap.cardTurned()
            }
            turned -> tap.cardCovered()
        }
    }

    val turn by animateFloatAsState(
        targetValue = if (visible) 180f else 0f,
        animationSpec = tween(durationMillis = Arcade.FlipMillis, easing = Arcade.FlipEasing),
        label = "cardTurn",
    )

    Box(
        modifier
            .fillMaxWidth()
            .aspectRatio(CardRatio)
            // The gesture cannot be the only way in: a press-and-hold is
            // invisible to TalkBack and unreachable with a switch or with
            // limited dexterity. This is that way in, and it costs nothing
            // on screen — the visible pill it replaces was one more line
            // of text on a card that is meant to be bare.
            .semantics {
                contentDescription = if (kept) "Card, face up" else "Card, face down"
                customActions = listOf(
                    CustomAccessibilityAction(
                        label = if (kept) "Turn the card back over" else "Turn the card over",
                    ) {
                        kept = !kept
                        true
                    },
                )
            }
            .graphicsLayer {
                rotationY = turn
                // Shallower than the default, which is so far back that a
                // half-turned card looks like a sliding door rather than a
                // card with a near edge and a far one.
                cameraDistance = 16f * this.density
            }
            .pointerInput(Unit) {
                detectTapGestures(
                    onPress = {
                        held = true
                        // False on a cancel — a finger sliding off the card,
                        // or the gesture being taken by a scroll. Both mean
                        // the same thing here, so neither is distinguished.
                        tryAwaitRelease()
                        held = false
                    },
                )
            },
    ) {
        if (turn < 90f) {
            FaceDownCard()
        } else {
            // Counter-rotated, or the face is drawn as its own mirror
            // image. The content is the card — it brings its own
            // [CardFace] — so nothing wraps it here; wrapping it put a
            // blank card around the real one.
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer { rotationY = 180f },
                content = content,
            )
        }
    }
}

/** A playing card's proportion, width over height. */
private const val CardRatio = 0.70f

/**
 * One side of the card: the keyline, the hard shadow and the shape, in one
 * place so the two faces cannot drift apart. They must match exactly — a turn
 * that changed the card's outline halfway through would read as two cards being
 * swapped rather than one being turned over.
 */
@Composable
private fun CardFace(
    modifier: Modifier = Modifier,
    fill: androidx.compose.ui.graphics.Color = ArcadePaper,
    content: @Composable BoxScope.() -> Unit,
) {
    val shape = MaterialTheme.shapes.large
    Box(
        modifier = modifier
            .fillMaxSize()
            .offsetShadow(shape)
            .clip(shape)
            .background(fill)
            .border(Arcade.Keyline, ArcadeInk, shape)
            .padding(24.dp),
        content = content,
    )
}

/**
 * The back of the card. Identical whatever is under it: the reveal cards are
 * coloured by role, so a cover that borrowed the card's own fill would
 * announce the impostor in green or pink before a word was read.
 *
 * Four words, in the middle, and nothing else. What was here before — a
 * label, a heading, a paragraph explaining the gesture and a marked strip
 * saying where to put a thumb — said the same thing four times over, on a
 * card whose whole job is to be picked up and held.
 */
@Composable
private fun FaceDownCard() {
    CardFace {
        Text(
            "Hold to reveal",
            style = MaterialTheme.typography.displaySmall,
            color = ArcadeInk,
            textAlign = TextAlign.Center,
            modifier = Modifier.align(Alignment.Center),
        )
    }
}

/**
 * The face of a dealt card: a label at the head, the thing itself in the
 * middle, and whatever else the role carries at the foot.
 *
 * Shared by both roles so the two cards are the same object in two colours.
 * The word and the word IMPOSTOR sit in exactly the same place, which matters
 * at a table: a glance from across it reads the position before the colour,
 * and two cards whose big text sat at different heights would be tellable
 * apart from a seat away.
 */
@Composable
fun RevealCardFace(
    label: String,
    headline: String,
    body: String,
    fill: androidx.compose.ui.graphics.Color,
    modifier: Modifier = Modifier,
    foot: (@Composable ColumnScope.() -> Unit)? = null,
) {
    CardFace(modifier = modifier, fill = fill) {
        Column(
            modifier = Modifier.fillMaxSize(),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                label,
                style = MaterialTheme.typography.labelSmall,
                color = ArcadeInk,
                modifier = Modifier.fillMaxWidth(),
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.weight(1f))
            Text(
                headline,
                style = MaterialTheme.typography.displayMedium,
                color = ArcadeInk,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(Arcade.GapSmall))
            Text(
                body,
                style = MaterialTheme.typography.bodyMedium,
                color = ArcadeInk,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.weight(1f))
            if (foot != null) foot()
        }
    }
}

@Preview(showBackground = true, backgroundColor = 0xFFF4EFE2, widthDp = 390)
@Composable
private fun HoldToRevealPreview() {
    ImpostorTheme {
        Column(
            Modifier
                .background(ArcadeGround)
                .padding(Arcade.ScreenPadding),
        ) {
            HoldToReveal(onFirstLook = {}) {
                RevealCardFace(
                    label = "Your word",
                    headline = "Coffee",
                    body = "Everyone has this except the impostor.",
                    fill = ArcadeSuccess,
                )
            }
        }
    }
}
