package io.github.whoissaaif.impostor.ui.screens

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import io.github.whoissaaif.impostor.ui.GameViewModel
import io.github.whoissaaif.impostor.ui.components.ArcadeButton
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeInfo
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted
import io.github.whoissaaif.impostor.ui.theme.ArcadePaper

/**
 * The front door.
 *
 * The setup screen used to be the first thing a table saw, which is why there
 * was no way back to zero: once a board existed every route led through "Deal
 * round N", and nothing offered to start again. Starting again is now one tap,
 * and it costs nothing — a new game is a new board beside the old one rather
 * than the old one wiped.
 */
@Composable
fun MenuScreen(vm: GameViewModel, onExit: () -> Unit) {
    ArcadeScreen {
        Text("Impostor", style = MaterialTheme.typography.displayLarge, color = ArcadeInk)
        Text(
            "One phone. One secret word. Someone at this table does not have it.",
            style = MaterialTheme.typography.bodyMedium,
            color = ArcadeMuted,
        )

        Spacer(Modifier.height(Arcade.GapSmall))
        ArcadeButton(
            text = "New game",
            onClick = vm::newGame,
            modifier = Modifier.fillMaxWidth(),
        )
        ArcadeButton(
            text = "Continue game",
            onClick = vm::openSavedGames,
            color = ArcadeInfo,
            enabled = vm.hasSavedGame,
            modifier = Modifier.fillMaxWidth(),
        )
        Text(
            text = when (val saved = vm.games.size) {
                0 -> "Nothing saved yet."
                1 -> "One saved game."
                else -> "$saved saved games."
            },
            style = MaterialTheme.typography.bodySmall,
            color = ArcadeMuted,
        )

        Spacer(Modifier.height(Arcade.GapSmall))
        ArcadeButton(
            text = "Settings",
            onClick = vm::openSettings,
            color = ArcadePaper,
            modifier = Modifier.fillMaxWidth(),
        )
        ArcadeButton(
            text = "Exit",
            onClick = onExit,
            color = ArcadePaper,
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(Arcade.Gap))
    }
}
