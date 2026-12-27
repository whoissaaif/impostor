package io.github.whoissaaif.impostor.ui.screens

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.github.whoissaaif.impostor.game.Phase
import io.github.whoissaaif.impostor.game.RoundState
import io.github.whoissaaif.impostor.ui.GameViewModel
import io.github.whoissaaif.impostor.ui.components.ArcadeButton
import io.github.whoissaaif.impostor.ui.components.ArcadeChip
import io.github.whoissaaif.impostor.ui.components.ArcadeSectionLabel
import io.github.whoissaaif.impostor.ui.components.ArcadeSurface
import io.github.whoissaaif.impostor.ui.components.ParityPips
import io.github.whoissaaif.impostor.ui.components.rememberTableHaptics
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeAccent
import io.github.whoissaaif.impostor.ui.theme.ArcadeDanger
import io.github.whoissaaif.impostor.ui.theme.ArcadeInfo
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted

/**
 * The clue lap. One word each, spoken aloud, for as long as the timer runs.
 *
 * The app conducts nothing. It cannot show what anybody said, because nothing
 * is typed, and it no longer tracks whose turn it is either: the lap is timed
 * as a whole and the phone goes round the table on its own. So the roster below
 * carries no per-player state — it is the order to go in, not a checklist.
 */
@Composable
fun ClueLapScreen(vm: GameViewModel, state: RoundState, phase: Phase.Clue) {
    val order = state.speakingOrder
    val seconds = rememberCountdown(
        totalSeconds = state.settings.lapTimerSeconds,
        key = Triple(phase.lap, phase.tieBreak, state.votesHeld),
    ) ?: 0

    // The timer is what ends a lap, so running out has to actually end it.
    // Guarded on the phase so a recomposition after the move cannot fire twice.
    //
    // The tap goes with it. This is the one event in the game nobody is watching
    // for: the device is being passed round or face down on the table, and the
    // lap ending is the app's decision rather than anybody's.
    val tap = rememberTableHaptics()
    LaunchedEffect(seconds, phase) {
        if (seconds == 0 && state.phase == phase) {
            tap.timeUp()
            vm.endLap()
        }
    }

    // The last ten seconds. One thump per second, on the number itself, rather
    // than a pulse that runs continuously: the clock is already ticking in
    // whole seconds, so the motion marks something real instead of inventing a
    // rhythm of its own. Out and back in two tweens, so "Remove animations"
    // leaves the number exactly where it was rather than a frame out.
    val thump = remember { Animatable(1f) }
    LaunchedEffect(seconds) {
        if (seconds in 1..10) {
            thump.animateTo(1.07f, tween(Arcade.ThumpMillis, easing = LinearEasing))
            thump.animateTo(1f, tween(Arcade.ThumpMillis, easing = LinearEasing))
        }
    }

    ArcadeScreen(home = vm::askToLeave) {
        // The meter gets its own line rather than the end of this one. Twenty
        // pips, a "vs" and six more is about 400dp at the top of the range —
        // wider than a phone on its own, never mind sharing with a label. Put
        // beside one it took the whole width and left the label a column of
        // single letters.
        ArcadeSectionLabel(
            if (phase.tieBreak) "Tie-break lap" else "Lap ${phase.lap} of ${state.settings.clueLaps}",
        )
        ParityPips(innocents = state.aliveInnocents, impostors = state.aliveImpostors)

        if (phase.tieBreak) {
            ArcadeSurface(color = ArcadeDanger) {
                Text("The vote deadlocked", style = MaterialTheme.typography.headlineSmall)
                Spacer(Modifier.height(4.dp))
                Text(
                    "One more word each. Deadlock again and the impostors take the round.",
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
        }

        Text(
            "Say one word each",
            style = MaterialTheme.typography.displaySmall,
            color = ArcadeInk,
        )

        ArcadeSurface(color = if (seconds == 0) ArcadeDanger else ArcadeInfo, contentPadding = 24.dp) {
            Text(
                if (seconds == 0) "Time" else "This lap ends in",
                style = MaterialTheme.typography.labelSmall,
            )
            Spacer(Modifier.height(Arcade.GapSmall))
            Text(
                formatClock(seconds),
                style = MaterialTheme.typography.displayMedium,
                textAlign = TextAlign.Center,
                modifier = Modifier
                    .fillMaxWidth()
                    .graphicsLayer {
                        scaleX = thump.value
                        scaleY = thump.value
                    },
            )
        }

        ArcadeSurface(color = ArcadeAccent) {
            Text("Start with", style = MaterialTheme.typography.labelSmall)
            Spacer(Modifier.height(Arcade.GapSmall))
            Text(
                state.player(phase.starterId).name,
                style = MaterialTheme.typography.displaySmall,
            )
            Spacer(Modifier.height(Arcade.GapSmall))
            Text(
                "One word that fits the secret, out loud. Not the word itself. " +
                    "Pass the phone round and keep going until the time is up.",
                style = MaterialTheme.typography.bodyMedium,
            )
        }

        ArcadeButton(
            text = "Everyone has spoken",
            onClick = vm::endLap,
            modifier = Modifier.fillMaxWidth(),
        )
        Text(
            "Ends the lap early. It ends on its own when the clock runs out.",
            style = MaterialTheme.typography.bodySmall,
            color = ArcadeMuted,
        )

        ArcadeSectionLabel("Go in this order")
        ArcadeSurface {
            order.forEachIndexed { index, player ->
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "${index + 1}.",
                        style = MaterialTheme.typography.labelLarge,
                        color = ArcadeMuted,
                        modifier = Modifier.width(28.dp),
                    )
                    Text(
                        player.name,
                        style = MaterialTheme.typography.bodyLarge,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
        Spacer(Modifier.height(Arcade.Gap))
    }
}

/** Free argument, with the optional countdown. */
@Composable
fun DiscussionScreen(vm: GameViewModel, state: RoundState) {
    val seconds = rememberCountdown(
        totalSeconds = state.settings.discussionTimerSeconds,
        key = state.votesHeld,
    )

    ArcadeScreen(home = vm::askToLeave) {
        ArcadeSectionLabel("All words are in")
        Text("Talk it out", style = MaterialTheme.typography.displaySmall, color = ArcadeInk)
        Text(
            "Who sounded like they were guessing? Accuse, defend, change your mind.",
            style = MaterialTheme.typography.bodyMedium,
            color = ArcadeMuted,
        )

        if (seconds != null) {
            ArcadeSurface(
                color = if (seconds == 0) ArcadeDanger else ArcadeAccent,
                contentPadding = 24.dp,
            ) {
                Text(
                    if (seconds == 0) "Time is up" else "Time left",
                    style = MaterialTheme.typography.labelSmall,
                )
                Spacer(Modifier.height(Arcade.GapSmall))
                Text(
                    formatClock(seconds),
                    style = MaterialTheme.typography.displayLarge,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        ArcadeSurface {
            Text("Still in", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(Arcade.GapSmall))
            ParityPips(innocents = state.aliveInnocents, impostors = state.aliveImpostors)
            Spacer(Modifier.height(Arcade.GapSmall))
            Row(horizontalArrangement = Arrangement.spacedBy(Arcade.GapSmall)) {
                Text(
                    state.alive.joinToString(" \u00b7 ") { it.name },
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
        }

        ArcadeButton(
            text = "Vote now",
            onClick = vm::openVote,
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(Arcade.Gap))
    }
}
