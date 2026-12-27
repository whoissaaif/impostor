package io.github.whoissaaif.impostor.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.height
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
import androidx.compose.ui.semantics.Role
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
 * Hands a secret over face down: [content] is drawn only while a finger is held
 * on the card, or while the table has asked for it to stay up.
 *
 * Three things about this are deliberate and easy to undo by accident.
 *
 * **The cover swaps for the content rather than sitting over it.** An opaque
 * card on top would hide the word from eyes but not from TalkBack, which reads
 * the tree underneath — the secret would be spoken aloud to the room off a
 * screen that looks blank. Composing one or the other means a covered card has
 * no word in it to read.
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
    content: @Composable () -> Unit,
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

    Column(
        modifier = modifier,
        verticalArrangement = Arrangement.spacedBy(Arcade.Gap),
    ) {
        // The card turns over rather than cutting. Paper being moved, not pixels
        // dissolving: the whole card rotates about its own vertical axis, and
        // the face is swapped at the halfway point where it is edge-on and
        // nothing of either side is legible.
        //
        // This is also what keeps the swap honest. Only one face is ever
        // composed, so a covered card still has no word in it for a screen
        // reader to find; the content's own layer is counter-rotated so it is
        // not drawn as a mirror image.
        val turn by animateFloatAsState(
            targetValue = if (visible) 180f else 0f,
            animationSpec = tween(durationMillis = Arcade.TurnMillis, easing = LinearEasing),
            label = "cardTurn",
        )

        Box(
            Modifier
                .fillMaxWidth()
                .graphicsLayer {
                    rotationY = turn
                    cameraDistance = 14f * this.density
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
                Box(Modifier.graphicsLayer { rotationY = 180f }) { content() }
            }
        }

        // The gesture cannot be the only way in: a press-and-hold is invisible
        // to TalkBack and unreachable with limited dexterity or a switch. This
        // is a real focusable control rather than a semantics action bolted to
        // the cover, and it is useful to everyone — a hold nobody knows about
        // is not a feature.
        ArcadePill(
            text = if (kept) "Cover it again" else "Show it without holding",
            onClick = { kept = !kept },
        )
    }
}

/**
 * The back of the card. Identical whatever is under it: the reveal cards are
 * coloured by role, so a cover that borrowed the card's own fill would announce
 * the impostor in green or pink before a word was read.
 */
@Composable
private fun FaceDownCard() {
    ArcadeSurface(color = ArcadePaper, contentPadding = 24.dp) {
        Column {
            Text("Face down", style = MaterialTheme.typography.labelSmall)
            Spacer(Modifier.height(Arcade.GapSmall))
            Text(
                "Yours alone",
                style = MaterialTheme.typography.headlineSmall,
                color = ArcadeInk,
            )
            Spacer(Modifier.height(Arcade.GapSmall))
            Text(
                "Hold a finger on this card to read it. Let go and it covers " +
                    "itself, so it cannot be left face up when the phone moves on.",
                style = MaterialTheme.typography.bodyMedium,
                color = ArcadeMuted,
            )
            Spacer(Modifier.height(Arcade.Gap))
            // A marked strip at the foot of the card, because a thumb lands
            // where it is told to and anything above it stays clear of the hand.
            Box(
                Modifier
                    .fillMaxWidth()
                    .clip(MaterialTheme.shapes.extraSmall)
                    .background(ArcadeAccent)
                    .border(Arcade.Keyline, ArcadeInk, MaterialTheme.shapes.extraSmall)
                    .padding(vertical = 12.dp),
            ) {
                Text(
                    "HOLD HERE",
                    style = MaterialTheme.typography.titleLarge,
                    color = ArcadeInk,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}

/** A low-emphasis keylined action: the way in that is not a gesture. */
@Composable
private fun ArcadePill(text: String, onClick: () -> Unit) {
    val shape = MaterialTheme.shapes.small
    val interaction = remember { MutableInteractionSource() }
    val travel = pressTravel(interaction, Arcade.ShadowOffsetSmall)
    Box(Modifier.padding(end = Arcade.ShadowOffsetSmall, bottom = Arcade.ShadowOffsetSmall)) {
        Box(
            Modifier
                .offset(x = travel, y = travel)
                .offsetShadow(shape, Arcade.ShadowOffsetSmall - travel)
                .clip(shape)
                .background(ArcadePaper)
                .border(Arcade.Keyline, ArcadeInk, shape)
                .clickable(
                    interactionSource = interaction,
                    indication = null,
                    role = Role.Button,
                    onClick = onClick,
                )
                .padding(horizontal = 14.dp, vertical = 12.dp),
        ) {
            Text(
                text = text.uppercase(),
                style = MaterialTheme.typography.labelMedium,
                color = ArcadeInk,
            )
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
                ArcadeSurface(color = ArcadeSuccess, contentPadding = 24.dp) {
                    Text("Your word", style = MaterialTheme.typography.labelSmall)
                    Text("COFFEE", style = MaterialTheme.typography.displayMedium)
                }
            }
        }
    }
}
