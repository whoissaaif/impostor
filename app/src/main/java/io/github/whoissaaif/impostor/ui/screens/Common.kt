package io.github.whoissaaif.impostor.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeGround
import kotlinx.coroutines.delay

/**
 * The frame every screen sits in: the warm ground, inset padding for the edge to
 * edge window, and room for the keyboard.
 */
@Composable
fun ArcadeScreen(
    modifier: Modifier = Modifier,
    scrollable: Boolean = true,
    gap: Dp = Arcade.Gap,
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
        content = content,
    )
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
