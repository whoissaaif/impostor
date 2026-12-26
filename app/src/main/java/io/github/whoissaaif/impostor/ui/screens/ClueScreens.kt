package io.github.whoissaaif.impostor.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeAccent
import io.github.whoissaaif.impostor.ui.theme.ArcadeDanger
import io.github.whoissaaif.impostor.ui.theme.ArcadeInfo
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted

/**
 * The clue lap. One word each, spoken aloud.
 *
 * The app cannot show what anybody said, because nothing is typed — a direct
 * consequence of the table choosing spoken clues. All it can do is name whose
 * turn it is and mark who has been, so the turn list below carries no history.
 */
@Composable
fun ClueLapScreen(vm: GameViewModel, state: RoundState, phase: Phase.Clue) {
    val speaker = state.currentSpeaker
    val order = state.speakingOrder
    val seconds = rememberCountdown(
        totalSeconds = state.settings.clueTurnTimerSeconds,
        key = Triple(phase.lap, phase.turnIndex, phase.tieBreak),
    )

    ArcadeScreen(home = vm::askToLeave) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            ArcadeSectionLabel(
                if (phase.tieBreak) "Tie-break lap" else "Lap ${phase.lap} of ${state.settings.clueLaps}",
                modifier = Modifier.weight(1f),
            )
            ParityPips(innocents = state.aliveInnocents, impostors = state.aliveImpostors)
        }

        if (phase.tieBreak && phase.turnIndex == 0) {
            ArcadeSurface(color = ArcadeDanger) {
                Text("The vote deadlocked", style = MaterialTheme.typography.headlineSmall)
                Spacer(Modifier.height(4.dp))
                Text(
                    "One more word each, starting with ${state.player(phase.starterId).name}. " +
                        "Deadlock again and the impostors take the round.",
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
        }

        Text(
            "Say one word",
            style = MaterialTheme.typography.displaySmall,
            color = ArcadeInk,
        )
        ArcadeSurface(color = ArcadeAccent, contentPadding = 24.dp) {
            Text("Your turn", style = MaterialTheme.typography.labelSmall)
            Spacer(Modifier.height(Arcade.GapSmall))
            Text(
                speaker?.name.orEmpty(),
                style = MaterialTheme.typography.displayMedium,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(Arcade.GapSmall))
            Text(
                "One word that fits the secret, out loud. Not the word itself.",
                style = MaterialTheme.typography.bodyMedium,
            )
        }

        if (seconds != null) {
            ArcadeSurface(color = if (seconds == 0) ArcadeDanger else ArcadeInfo) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        if (seconds == 0) "Time" else "Time left",
                        style = MaterialTheme.typography.titleMedium,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        formatClock(seconds),
                        style = MaterialTheme.typography.headlineLarge,
                    )
                }
            }
        }

        ArcadeButton(
            text = if (phase.turnIndex == order.lastIndex) "Last word said" else "Said it \u2014 next",
            onClick = vm::nextSpeaker,
            modifier = Modifier.fillMaxWidth(),
        )

        ArcadeSectionLabel("This lap")
        ArcadeSurface {
            order.forEachIndexed { index, player ->
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        player.name,
                        style = if (index == phase.turnIndex) {
                            MaterialTheme.typography.titleMedium
                        } else {
                            MaterialTheme.typography.bodyLarge
                        },
                        modifier = Modifier.weight(1f),
                    )
                    when {
                        index < phase.turnIndex -> ArcadeChip("Spoken", spent = true)
                        index == phase.turnIndex -> ArcadeChip("Now", color = ArcadeAccent)
                        else -> ArcadeChip("Waiting", color = ArcadeInfo)
                    }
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
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "Still in",
                    style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.weight(1f),
                )
                ParityPips(innocents = state.aliveInnocents, impostors = state.aliveImpostors)
            }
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
