package io.github.whoissaaif.impostor.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.whoissaaif.impostor.game.Role as PlayerRole
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeAccent
import io.github.whoissaaif.impostor.ui.theme.ArcadeDanger
import io.github.whoissaaif.impostor.ui.theme.ArcadeGround
import io.github.whoissaaif.impostor.ui.theme.ArcadeInfo
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted
import io.github.whoissaaif.impostor.ui.theme.ArcadePaper
import io.github.whoissaaif.impostor.ui.theme.ArcadeSpent
import io.github.whoissaaif.impostor.ui.theme.ArcadeSpentInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeSuccess
import io.github.whoissaaif.impostor.ui.theme.ImpostorTheme
import kotlin.math.roundToInt

/**
 * Draws the hard offset shadow behind a shape. No blur and no alpha: this is a
 * second copy of the silhouette in solid ink, which is what gives the theme its
 * printed, screen-printed feel and costs nothing to render.
 */
fun Modifier.offsetShadow(
    shape: Shape,
    offset: Dp = Arcade.ShadowOffset,
    color: Color = ArcadeInk,
): Modifier = drawBehind {
    if (offset <= 0.dp) return@drawBehind
    val outline = shape.createOutline(size, layoutDirection, this)
    val shift = offset.toPx()
    translate(left = shift, top = shift) {
        drawOutline(outline = outline, color = color)
    }
}

/**
 * How far a surface has sunk into the page under a finger, in dp.
 *
 * Shadow already carries state in this app — present means actionable, gone
 * means spent — so the press falls straight out of a rule that was already
 * written down: the face slides down-right by exactly its own shadow offset
 * while the shadow shrinks to nothing, as though the card were pressed flat
 * against the paper. Releasing lifts it again.
 *
 * It returns a distance rather than wrapping the whole modifier chain, because
 * the order matters and is clearer written out: `offset` first, then
 * [offsetShadow] with what is left of the shadow, then the fill and the
 * keyline. One function, so every button, card and chip presses identically and
 * nobody re-derives it.
 *
 * "Remove animations" needs no handling here. Compose feeds the system's
 * `ANIMATOR_DURATION_SCALE` to its animations through `MotionDurationScale`, and
 * a scale of zero makes them *arrive* rather than hurry — which is what the
 * setting asks for. The rule that follows: animate with the animation APIs and
 * never hand-roll one from `withFrameNanos`, which would ignore the setting.
 */
@Composable
fun pressTravel(
    interaction: InteractionSource,
    shadow: Dp = Arcade.ShadowOffset,
    enabled: Boolean = true,
): Dp {
    val pressed by interaction.collectIsPressedAsState()
    val travel by animateDpAsState(
        targetValue = if (pressed && enabled) shadow else 0.dp,
        animationSpec = tween(durationMillis = Arcade.PressMillis, easing = LinearEasing),
        label = "arcadePress",
    )
    return travel
}

/**
 * The one surface every screen is built from.
 *
 * Shadow carries state throughout the app: present means actionable, absent
 * means done or spent. Keeping that in a single [spent] flag is why no screen
 * has to restyle a card by hand.
 */
@Composable
fun ArcadeSurface(
    modifier: Modifier = Modifier,
    color: Color = ArcadePaper,
    shape: Shape = MaterialTheme.shapes.medium,
    spent: Boolean = false,
    shadow: Dp = Arcade.ShadowOffset,
    onClick: (() -> Unit)? = null,
    contentPadding: Dp = 16.dp,
    content: @Composable ColumnScope.() -> Unit,
) {
    val fill = if (spent) ArcadeSpent else color
    val ink = if (spent) ArcadeSpentInk else ArcadeInk
    val lift = if (spent) 0.dp else shadow

    // A card that can be tapped presses like a button, because it is one: the
    // card grid, the ballot and the saved games list are all built from this.
    val interaction = remember { MutableInteractionSource() }
    val travel = pressTravel(interaction, lift, enabled = onClick != null && !spent)

    // The outer padding reserves the shadow's footprint, so a card never
    // overdraws its neighbour, a Column needs no compensating spacing, and a
    // press has somewhere to move into without shifting its neighbours.
    Box(modifier = modifier.padding(end = lift, bottom = lift)) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .offset(x = travel, y = travel)
                .offsetShadow(shape, lift - travel)
                .clip(shape)
                .background(fill)
                .border(Arcade.Keyline, ArcadeInk, shape)
                .then(
                    if (onClick != null && !spent) {
                        Modifier.clickable(
                            interactionSource = interaction,
                            indication = null,
                            role = Role.Button,
                            onClick = onClick,
                        )
                    } else {
                        Modifier
                    },
                )
                .padding(contentPadding),
        ) {
            CompositionLocalProvider(LocalContentColor provides ink) {
                Column { content() }
            }
        }
    }
}

/**
 * The primary action. Pressing collapses the shadow and moves the face down into
 * the page by the same distance, so the button looks physically pushed rather
 * than merely highlighted. There is no ripple: the movement is the feedback.
 */
@Composable
fun ArcadeButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    color: Color = ArcadeAccent,
    enabled: Boolean = true,
) {
    val interaction = remember { MutableInteractionSource() }
    val travel = pressTravel(interaction, enabled = enabled)
    val shape = MaterialTheme.shapes.medium
    val fill = if (enabled) color else ArcadeSpent
    val ink = if (enabled) ArcadeInk else ArcadeSpentInk

    // Shadow carries state here as it does on [ArcadeSurface]: a button that
    // cannot be pressed does not cast one. The room for it is still reserved
    // in the padding below, so the button does not jump when it unlocks.
    val lift = if (enabled) Arcade.ShadowOffset else 0.dp

    Box(modifier = modifier.padding(end = Arcade.ShadowOffset, bottom = Arcade.ShadowOffset)) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .offset(x = travel, y = travel)
                .offsetShadow(shape, lift - travel)
                .clip(shape)
                .background(fill)
                .border(Arcade.Keyline, ArcadeInk, shape)
                .clickable(
                    interactionSource = interaction,
                    indication = null,
                    enabled = enabled,
                    role = Role.Button,
                    onClick = onClick,
                )
                .defaultMinSize(minHeight = Arcade.Touch)
                .padding(horizontal = 20.dp, vertical = 14.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = text.uppercase(),
                style = MaterialTheme.typography.titleLarge,
                color = ink,
                textAlign = TextAlign.Center,
            )
        }
    }
}

/** A small inline label: lap counts, roles, scores. */
@Composable
fun ArcadeChip(
    text: String,
    modifier: Modifier = Modifier,
    color: Color = ArcadeInfo,
    spent: Boolean = false,
) {
    val shape = MaterialTheme.shapes.extraSmall
    val fill = if (spent) ArcadeSpent else color
    val ink = if (spent) ArcadeSpentInk else ArcadeInk
    Box(
        modifier = modifier
            .clip(shape)
            .background(fill)
            .border(2.dp, ArcadeInk, shape)
            .padding(horizontal = 10.dp, vertical = 5.dp),
    ) {
        Text(
            text = text.uppercase(),
            style = MaterialTheme.typography.labelSmall,
            color = ink,
        )
    }
}

/**
 * Counts from [from] up to [target], and returns whatever it is passing through.
 *
 * The scoreboard used to snap to its new total, which is the one number on the
 * result screen anybody is actually waiting for. Counting is also the only
 * motion in the app that says *how much* changed rather than merely that
 * something did — four points takes visibly longer to arrive than one.
 *
 * `animate` is driven by Compose's own clock, so "Remove animations" lands it on
 * [target] at once instead of counting faster.
 */
@Composable
fun rememberCountUp(target: Int, from: Int): Int {
    var shown by remember(target, from) { mutableIntStateOf(from) }
    LaunchedEffect(target, from) {
        animate(
            initialValue = from.toFloat(),
            targetValue = target.toFloat(),
            animationSpec = tween(durationMillis = Arcade.CountMillis, easing = LinearEasing),
        ) { value, _ -> shown = value.roundToInt() }
    }
    return shown
}

/**
 * The parity meter: one pip per living player, impostors in danger colour.
 *
 * It only works because a player's role is revealed the moment they are voted
 * out. If roles were ever hidden until the end, this component could not exist.
 *
 * @param justOut the role of a player who has just gone, or null. Aliased
 *   to `PlayerRole` here because `Role` in this file already means the
 *   semantics role every button carries. Their pip is
 *   drawn with the rest and then shrinks out of the row, so the meter is seen to
 *   lose one rather than merely being shorter than it was a screen ago. It has
 *   to be passed in: each screen composes its own meter from the counts as they
 *   are *now*, so nothing inside here can remember what the last screen showed.
 */
@Composable
fun ParityPips(
    innocents: Int,
    impostors: Int,
    modifier: Modifier = Modifier,
    justOut: PlayerRole? = null,
) {
    // True for one composition, then false, which is what starts the shrink.
    var leaving by remember(justOut) { mutableStateOf(justOut != null) }
    LaunchedEffect(justOut) { leaving = false }

    // Wraps, because at the top of the range this is twenty pips, a "vs" and
    // up to six more: a plain row of them is about 400dp wide and a phone is
    // not. Wrapping rather than shrinking the pips keeps one pip the same size
    // whatever the table, so the meter is read by counting and not by area.
    FlowRow(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        repeat(innocents) { Pip(ArcadeSuccess) }
        if (justOut == PlayerRole.INNOCENT) Pip(ArcadeSuccess, present = leaving)
        if (impostors > 0 || justOut == PlayerRole.IMPOSTOR) {
            // Padding rather than spacers: in a flow each spacer is an item of
            // its own and can be the thing that wraps, leaving a line that
            // starts with a gap.
            Text(
                text = "vs",
                style = MaterialTheme.typography.labelSmall,
                color = ArcadeMuted,
                modifier = Modifier
                    .align(Alignment.CenterVertically)
                    .padding(horizontal = 4.dp),
            )
            repeat(impostors) { Pip(ArcadeDanger) }
            if (justOut == PlayerRole.IMPOSTOR) Pip(ArcadeDanger, present = leaving)
        }
    }
}

/**
 * One pip. A pip on its way out scales to nothing and then stops being laid out
 * at all, so the row closes up behind it.
 *
 * Scale rather than alpha: the look is screen-printed and nothing in it fades.
 * A square of flat ink shrinking to a point reads as a counter being taken off
 * the table, which is what has happened.
 */
@Composable
private fun Pip(color: Color, present: Boolean = true) {
    val scale by animateFloatAsState(
        targetValue = if (present) 1f else 0f,
        animationSpec = tween(durationMillis = Arcade.TurnMillis, easing = LinearEasing),
        label = "pip",
    )
    if (scale == 0f) return
    Box(
        Modifier
            .size(14.dp)
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .clip(MaterialTheme.shapes.extraSmall)
            .background(color)
            .border(2.dp, ArcadeInk, MaterialTheme.shapes.extraSmall),
    )
}

@Preview(showBackground = true, backgroundColor = 0xFFF4EFE2, widthDp = 390)
@Composable
private fun ArcadeKitPreview() {
    ImpostorTheme {
        Column(
            modifier = Modifier
                .background(ArcadeGround)
                .padding(Arcade.ScreenPadding),
            verticalArrangement = Arrangement.spacedBy(Arcade.Gap),
        ) {
            Text("Round 3", style = MaterialTheme.typography.displayMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(Arcade.GapSmall)) {
                ArcadeChip("Lap 2 of 2")
                ArcadeChip("Impostor", color = ArcadeDanger)
                ArcadeChip("Spoken", spent = true)
            }
            ArcadeSurface {
                Text("Actionable card", style = MaterialTheme.typography.headlineSmall)
                Spacer(Modifier.height(4.dp))
                Text("Shadow present.", style = MaterialTheme.typography.bodyMedium)
            }
            ArcadeSurface(spent = true) {
                Text("Spent card", style = MaterialTheme.typography.headlineSmall)
                Spacer(Modifier.height(4.dp))
                Text("Shadow removed.", style = MaterialTheme.typography.bodyMedium)
            }
            ParityPips(innocents = 4, impostors = 1)
            ArcadeButton("Start the round", onClick = {})
            ArcadeButton("Waiting", onClick = {}, enabled = false)
        }
    }
}
