package io.github.whoissaaif.impostor.ui.screens

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.whoissaaif.impostor.ui.GameViewModel
import io.github.whoissaaif.impostor.ui.components.ArcadeButton
import io.github.whoissaaif.impostor.ui.components.ArcadeSurface
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeDanger
import io.github.whoissaaif.impostor.ui.theme.ArcadeInfo
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted
import io.github.whoissaaif.impostor.ui.theme.ArcadePaper

/**
 * The front door.
 *
 * The setup screen used to be the first thing a table saw, which is why there
 * was no way back to zero: once a board existed every route led through "Deal
 * round N", and nothing offered to start again. Starting again now lives here.
 */
@Composable
fun MenuScreen(vm: GameViewModel, onExit: () -> Unit) {
    // Clearing a board five rounds in is the one irreversible thing on this
    // screen, so it asks first. Held with rememberSaveable rather than remember
    // so a rotation does not silently drop the question.
    var confirmingNewGame by rememberSaveable { mutableStateOf(false) }

    ArcadeScreen {
        Text("Impostor", style = MaterialTheme.typography.displayLarge, color = ArcadeInk)
        Text(
            "One phone. One secret word. Someone at this table does not have it.",
            style = MaterialTheme.typography.bodyMedium,
            color = ArcadeMuted,
        )

        Spacer(Modifier.height(Arcade.GapSmall))

        if (confirmingNewGame) {
            ArcadeSurface(color = ArcadeDanger) {
                Text("Clear the board?", style = MaterialTheme.typography.headlineSmall)
                Spacer(Modifier.height(4.dp))
                Text(
                    "${vm.roundNumber} rounds and every score go. The players stay.",
                    style = MaterialTheme.typography.bodyMedium,
                )
                Spacer(Modifier.height(Arcade.Gap))
                ArcadeButton(
                    text = "Start over",
                    onClick = {
                        confirmingNewGame = false
                        vm.newGame()
                    },
                    color = ArcadePaper,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(Arcade.GapSmall))
                ArcadeButton(
                    text = "Keep it",
                    onClick = { confirmingNewGame = false },
                    color = ArcadePaper,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        } else {
            ArcadeButton(
                text = "New game",
                onClick = { if (vm.hasSavedGame) confirmingNewGame = true else vm.newGame() },
                modifier = Modifier.fillMaxWidth(),
            )
        }

        ArcadeButton(
            text = "Continue game",
            onClick = vm::continueGame,
            color = ArcadeInfo,
            enabled = vm.hasSavedGame,
            modifier = Modifier.fillMaxWidth(),
        )
        Text(
            text = if (vm.hasSavedGame) continuation(vm) else "Nothing to continue yet.",
            style = MaterialTheme.typography.bodySmall,
            color = ArcadeMuted,
        )

        Spacer(Modifier.height(Arcade.GapSmall))
        ArcadeButton(
            text = "Exit",
            onClick = onExit,
            color = ArcadePaper,
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(Arcade.Gap))
    }
}

/** "3 rounds played · Aisha leads on 7", or as much of it as is true. */
private fun continuation(vm: GameViewModel): String = buildString {
    append(vm.roundNumber)
    append(if (vm.roundNumber == 1) " round played" else " rounds played")
    val leader = vm.scores.maxByOrNull { it.value }
    if (leader != null && leader.value > 0) {
        append(" \u00b7 ${leader.key} leads on ${leader.value}")
    }
}
