package io.github.whoissaaif.impostor.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeAccent
import io.github.whoissaaif.impostor.ui.theme.ArcadeGround
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted
import io.github.whoissaaif.impostor.ui.theme.ArcadePaper
import io.github.whoissaaif.impostor.ui.theme.ArcadeSpent
import io.github.whoissaaif.impostor.ui.theme.ArcadeSpentInk
import io.github.whoissaaif.impostor.ui.theme.ImpostorTheme

/** A small square keylined button: the plus and minus of a stepper. */
@Composable
fun ArcadeSquareButton(
    glyph: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    label: String? = null,
) {
    val shape = MaterialTheme.shapes.extraSmall
    val interaction = remember { MutableInteractionSource() }
    // This square carries no shadow — the web's does not either — so there is
    // nothing to collapse and the travel is the smaller one: a 40dp control
    // moving its full 4dp reads as sliding rather than as being pressed.
    val travel = pressTravel(interaction, Arcade.ShadowOffsetSmall, enabled = enabled)
    Box(
        modifier = modifier
            .size(40.dp)
            .offset(x = travel, y = travel)
            .clip(shape)
            .background(if (enabled) ArcadePaper else ArcadeSpent)
            .border(Arcade.Keyline, ArcadeInk, shape)
            .clickable(
                interactionSource = interaction,
                indication = null,
                enabled = enabled,
                role = Role.Button,
                onClick = onClick,
            )
            .semantics { label?.let { contentDescription = it } },
        contentAlignment = Alignment.Center,
    ) {
        // A bare glyph announces badly, so the button carries the label and the
        // glyph itself is marked decorative.
        Text(
            text = glyph,
            style = MaterialTheme.typography.headlineSmall,
            color = if (enabled) ArcadeInk else ArcadeSpentInk,
            modifier = Modifier.clearAndSetSemantics {},
        )
    }
}

/** Label on the left, minus / value / plus on the right. */
@Composable
fun ArcadeStepper(
    label: String,
    value: Int,
    range: IntRange,
    onChange: (Int) -> Unit,
    modifier: Modifier = Modifier,
    caption: String? = null,
) {
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.titleMedium, color = ArcadeInk)
            if (caption != null) {
                Text(caption, style = MaterialTheme.typography.bodySmall, color = ArcadeMuted)
            }
        }
        Spacer(Modifier.width(Arcade.GapSmall))
        ArcadeSquareButton(
            glyph = "\u2212",
            onClick = { onChange(value - 1) },
            enabled = value > range.first,
            label = "Fewer $label",
        )
        Text(
            text = value.toString(),
            style = MaterialTheme.typography.headlineMedium,
            color = ArcadeInk,
            textAlign = TextAlign.Center,
            modifier = Modifier.widthIn(min = 44.dp),
        )
        ArcadeSquareButton(
            glyph = "+",
            onClick = { onChange(value + 1) },
            enabled = value < range.last,
            label = "More $label",
        )
    }
}

/**
 * A keylined switch. Material's own switch reads as a different design language
 * next to these flat surfaces, so the track and knob are drawn here instead.
 */
@Composable
fun ArcadeSwitch(
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    val knobTravel by animateDpAsState(
        targetValue = if (checked) 24.dp else 0.dp,
        animationSpec = tween(durationMillis = Arcade.TurnMillis, easing = LinearEasing),
        label = "arcadeSwitchKnob",
    )
    val shape = RoundedCornerShape(6.dp)
    Box(
        modifier = modifier
            .size(width = 56.dp, height = 32.dp)
            .clip(shape)
            .background(if (checked) ArcadeAccent else ArcadeSpent)
            .border(Arcade.Keyline, ArcadeInk, shape)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                role = Role.Switch,
            ) { onCheckedChange(!checked) },
        contentAlignment = Alignment.CenterStart,
    ) {
        Box(
            Modifier
                .padding(3.dp)
                .offset(x = knobTravel)
                .size(22.dp)
                .clip(RoundedCornerShape(4.dp))
                .background(ArcadePaper)
                .border(2.dp, ArcadeInk, RoundedCornerShape(4.dp)),
        )
    }
}

/**
 * The same square as [ArcadeSquareButton], carrying a drawn mark instead of a
 * typed character.
 *
 * The home button used to be U+2302 HOUSE, which needed no asset and showed it:
 * a typographic character renders differently on every device and read as a
 * small shed at 40dp. A drawn path is the same thing the GitHub mark now does.
 *
 * The glyph is decorative and the button carries the spoken label, the same
 * arrangement every other icon in the app uses: a bare cross announces as
 * nothing useful.
 */
@Composable
fun ArcadeIconButton(
    icon: Painter,
    onClick: () -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    glyphSize: Dp = 20.dp,
) {
    val shape = MaterialTheme.shapes.extraSmall
    val interaction = remember { MutableInteractionSource() }
    val travel = pressTravel(interaction, Arcade.ShadowOffsetSmall)
    Box(
        modifier = modifier
            .size(40.dp)
            .offset(x = travel, y = travel)
            .clip(shape)
            .background(ArcadePaper)
            .border(Arcade.Keyline, ArcadeInk, shape)
            .clickable(
                interactionSource = interaction,
                indication = null,
                role = Role.Button,
                onClick = onClick,
            )
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        Image(
            painter = icon,
            contentDescription = null,
            colorFilter = ColorFilter.tint(ArcadeInk),
            modifier = Modifier.size(glyphSize),
        )
    }
}

/** A labelled setting row. The whole row toggles, not just the switch. */
@Composable
fun ArcadeToggleRow(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    caption: String? = null,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            // No ripple here either: the knob sliding across is the feedback,
            // and it is the same gesture whether the row or the switch is hit.
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                role = Role.Switch,
            ) { onCheckedChange(!checked) }
            .defaultMinSize(minHeight = Arcade.Touch),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.titleMedium, color = ArcadeInk)
            if (caption != null) {
                Text(caption, style = MaterialTheme.typography.bodySmall, color = ArcadeMuted)
            }
        }
        Spacer(Modifier.width(Arcade.Gap))
        ArcadeSwitch(checked = checked, onCheckedChange = onCheckedChange)
    }
}

/** A selectable category pill. Selected fills with accent and keeps its shadow. */
@Composable
fun ArcadeSelectChip(
    text: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val shape = MaterialTheme.shapes.small
    val lift = if (selected) Arcade.ShadowOffsetSmall else 0.dp
    val interaction = remember { MutableInteractionSource() }
    val travel = pressTravel(interaction, Arcade.ShadowOffsetSmall)
    Box(modifier = modifier.padding(end = lift, bottom = lift)) {
        Box(
            Modifier
                .offset(x = travel, y = travel)
                .offsetShadow(shape, (lift - travel).coerceAtLeast(0.dp))
                .clip(shape)
                .background(if (selected) ArcadeAccent else ArcadePaper)
                .border(Arcade.Keyline, ArcadeInk, shape)
                .clickable(
                    interactionSource = interaction,
                    indication = null,
                    role = Role.Checkbox,
                    onClick = onClick,
                )
                .padding(horizontal = 14.dp, vertical = 10.dp),
        ) {
            Text(
                text = text.uppercase(),
                style = MaterialTheme.typography.labelMedium,
                color = ArcadeInk,
            )
        }
    }
}

/** A keylined single-line field: player names and the impostors' final guess. */
@Composable
fun ArcadeTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    imeAction: ImeAction = ImeAction.Next,
    textStyle: androidx.compose.ui.text.TextStyle? = null,
    label: String? = null,
) {
    val shape = MaterialTheme.shapes.small
    val style = (textStyle ?: MaterialTheme.typography.bodyLarge).copy(color = ArcadeInk)
    Box(
        modifier = modifier
            .clip(shape)
            .background(ArcadePaper)
            .border(Arcade.Keyline, ArcadeInk, shape)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        contentAlignment = Alignment.CenterStart,
    ) {
        if (value.isEmpty()) {
            Text(placeholder, style = style.copy(color = ArcadeMuted))
        }
        // BasicTextField has no placeholder slot, so the hint drawn above is
        // invisible to the accessibility tree: on the device the field came
        // through to TalkBack with no label at all. Naming it here is the fix.
        //
        // [label] exists for fields too narrow to carry a useful placeholder —
        // a hint column reading "1" is fine to look at and useless to hear.
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            singleLine = true,
            textStyle = style,
            cursorBrush = SolidColor(ArcadeInk),
            keyboardOptions = KeyboardOptions(imeAction = imeAction),
            modifier = Modifier
                .fillMaxWidth()
                .semantics {
                    val spoken = label ?: placeholder
                    if (spoken.isNotBlank()) contentDescription = spoken
                },
        )
    }
}

/** Section heading inside a scrolling setup sheet. */
@Composable
fun ArcadeSectionLabel(text: String, modifier: Modifier = Modifier) {
    Text(
        text = text.uppercase(),
        style = MaterialTheme.typography.labelSmall,
        color = ArcadeMuted,
        modifier = modifier,
    )
}

@Preview(showBackground = true, backgroundColor = 0xFFF4EFE2, widthDp = 390)
@Composable
private fun ControlsPreview() {
    ImpostorTheme {
        Column(
            Modifier.background(ArcadeGround).padding(Arcade.ScreenPadding),
            verticalArrangement = Arrangement.spacedBy(Arcade.Gap),
        ) {
            ArcadeSectionLabel("Setup")
            ArcadeStepper("Impostors", 2, 1..3, {}, caption = "Up to 2 with 6 players")
            ArcadeToggleRow("Give impostors a hint", true, {}, caption = "One associated word")
            Row(horizontalArrangement = Arrangement.spacedBy(Arcade.GapSmall)) {
                ArcadeSelectChip("Animals", true, {})
                ArcadeSelectChip("Food", false, {})
            }
            ArcadeTextField("", {}, placeholder = "Player 4", modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(4.dp))
        }
    }
}
