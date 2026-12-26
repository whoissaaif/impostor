package io.github.whoissaaif.impostor.ui.components

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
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

    // The outer padding reserves the shadow's footprint, so a card never
    // overdraws its neighbour and a Column needs no compensating spacing.
    Box(modifier = modifier.padding(end = lift, bottom = lift)) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .offsetShadow(shape, lift)
                .clip(shape)
                .background(fill)
                .border(Arcade.Keyline, ArcadeInk, shape)
                .then(
                    if (onClick != null && !spent) {
                        Modifier.clickable(role = Role.Button, onClick = onClick)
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
    val pressed by interaction.collectIsPressedAsState()
    val travel by animateDpAsState(
        targetValue = if (pressed && enabled) Arcade.ShadowOffset else 0.dp,
        label = "arcadeButtonPress",
    )
    val shape = MaterialTheme.shapes.medium
    val fill = if (enabled) color else ArcadeSpent
    val ink = if (enabled) ArcadeInk else ArcadeSpentInk

    Box(modifier = modifier.padding(end = Arcade.ShadowOffset, bottom = Arcade.ShadowOffset)) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .offset(x = travel, y = travel)
                .offsetShadow(shape, Arcade.ShadowOffset - travel)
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
 * The parity meter: one pip per living player, impostors in danger colour.
 *
 * It only works because a player's role is revealed the moment they are voted
 * out. If roles were ever hidden until the end, this component could not exist.
 */
@Composable
fun ParityPips(
    innocents: Int,
    impostors: Int,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        repeat(innocents) { Pip(ArcadeSuccess) }
        if (impostors > 0) {
            Spacer(Modifier.width(6.dp))
            Text(
                text = "vs",
                style = MaterialTheme.typography.labelSmall,
                color = ArcadeMuted,
            )
            Spacer(Modifier.width(6.dp))
            repeat(impostors) { Pip(ArcadeDanger) }
        }
    }
}

@Composable
private fun Pip(color: Color) {
    Box(
        Modifier
            .size(14.dp)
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
