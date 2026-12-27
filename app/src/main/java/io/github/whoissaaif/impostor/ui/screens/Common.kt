package io.github.whoissaaif.impostor.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import io.github.whoissaaif.impostor.R
import io.github.whoissaaif.impostor.ui.components.ArcadeIconButton
import io.github.whoissaaif.impostor.ui.components.ArcadeSquareButton
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeGround
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import kotlinx.coroutines.delay

/**
 * The frame every screen sits in: the warm ground, inset padding for the edge to
 * edge window, and room for the keyboard.
 *
 * @param home when given, a way out of a round from this screen. The frame
 *   draws it rather than each screen, which is what makes it appear in the same
 *   place on all eleven of them instead of wherever the header happened to end.
 */
@Composable
fun ArcadeScreen(
    modifier: Modifier = Modifier,
    scrollable: Boolean = true,
    gap: Dp = Arcade.Gap,
    home: (() -> Unit)? = null,
    homeLabel: String = "Leave this round",
    content: @Composable ColumnScope.() -> Unit,
) {
    val scroll = rememberScrollState()
    Column(
        modifier = modifier
            .fillMaxSize()
            .background(ArcadeGround)
            .safeDrawingPadding()
            .imePadding()
            .then(if (scrollable) Modifier.verticalScroll(scroll) else Modifier)
            .padding(Arcade.ScreenPadding),
        verticalArrangement = Arrangement.spacedBy(gap),
    ) {
        if (home != null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                ArcadeIconButton(
                    icon = painterResource(R.drawable.ic_leave),
                    onClick = home,
                    label = homeLabel,
                )
            }
        }
        content()
    }
}

/**
 * A screen's title with a way back out of it on the left.
 *
 * The glyph is marked decorative and the button carries the spoken label, the
 * same arrangement [ArcadeSquareButton] uses everywhere else: a bare chevron
 * announces as nothing useful.
 */
@Composable
fun ScreenHeader(
    title: String,
    onBack: () -> Unit,
    backLabel: String,
    glyph: String = "\u2039",
) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        ArcadeSquareButton(glyph = glyph, onClick = onBack, label = backLabel)
        Spacer(Modifier.width(Arcade.Gap))
        Text(
            text = title,
            style = MaterialTheme.typography.displayMedium,
            color = ArcadeInk,
            modifier = Modifier.weight(1f),
        )
    }
}

/**
 * A one-second countdown that restarts whenever [key] changes — a new speaker,
 * a new discussion — and reports null when the table has the timer switched off.
 *
 * The remember and the effect are declared unconditionally so the composable
 * keeps the same call shape whether or not a timer is configured; returning
 * early on null would break composition the moment the setting was toggled.
 */
@Composable
fun rememberCountdown(totalSeconds: Int?, key: Any?): Int? {
    var remaining by remember(key, totalSeconds) { mutableIntStateOf(totalSeconds ?: 0) }
    LaunchedEffect(key, totalSeconds) {
        if (totalSeconds == null) return@LaunchedEffect
        remaining = totalSeconds
        while (remaining > 0) {
            delay(1_000L)
            remaining -= 1
        }
    }
    return if (totalSeconds == null) null else remaining
}

/** Renders 95 as "1:35". */
fun formatClock(seconds: Int): String = "%d:%02d".format(seconds / 60, seconds % 60)
