package io.github.whoissaaif.impostor.ui.screens

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.whoissaaif.impostor.data.SavedGame
import io.github.whoissaaif.impostor.ui.GameViewModel
import io.github.whoissaaif.impostor.ui.components.ArcadeButton
import io.github.whoissaaif.impostor.ui.components.ArcadeChip
import io.github.whoissaaif.impostor.ui.components.ArcadeSquareButton
import io.github.whoissaaif.impostor.ui.components.ArcadeSurface
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeAccent
import io.github.whoissaaif.impostor.ui.theme.ArcadeDanger
import io.github.whoissaaif.impostor.ui.theme.ArcadeInfo
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted
import io.github.whoissaaif.impostor.ui.theme.ArcadePaper
import java.util.concurrent.TimeUnit

/** Every board the table has kept, newest first. */
@Composable
fun SavedGamesScreen(vm: GameViewModel) {
    // Deleting a board is the one irreversible thing here, so it asks first.
    // Held by id rather than as a boolean, so the question names its own row.
    var deleting by rememberSaveable { mutableStateOf<String?>(null) }

    ArcadeScreen {
        ScreenHeader(
            title = "Saved games",
            onBack = vm::openMenu,
            backLabel = "Back to the menu",
        )

        if (vm.games.isEmpty()) {
            ArcadeSurface(spent = true) {
                Text("No saved games", style = MaterialTheme.typography.headlineSmall)
                Spacer(Modifier.height(4.dp))
                Text(
                    "A game is saved once its first round is dealt.",
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
        }

        vm.games.forEach { game ->
            if (deleting == game.id) {
                ArcadeSurface(color = ArcadeDanger) {
                    Text("Forget ${game.name}?", style = MaterialTheme.typography.headlineSmall)
                    Spacer(Modifier.height(4.dp))
                    Text(
                        "Its scoreboard goes with it. The players stay on the other games.",
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    Spacer(Modifier.height(Arcade.Gap))
                    ArcadeButton(
                        text = "Forget it",
                        onClick = {
                            deleting = null
                            vm.deleteGame(game.id)
                        },
                        color = ArcadePaper,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(Arcade.GapSmall))
                    ArcadeButton(
                        text = "Keep it",
                        onClick = { deleting = null },
                        color = ArcadePaper,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            } else {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ArcadeSurface(
                        onClick = { vm.openGame(game.id) },
                        modifier = Modifier.weight(1f),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                game.name,
                                style = MaterialTheme.typography.headlineSmall,
                                modifier = Modifier.weight(1f),
                            )
                            ArcadeChip(
                                text = "${game.playerNames.size} players",
                                color = ArcadeInfo,
                            )
                        }
                        Spacer(Modifier.height(6.dp))
                        Text(
                            text = summary(game),
                            style = MaterialTheme.typography.bodySmall,
                            color = ArcadeMuted,
                        )
                        game.leader?.let { (name, points) ->
                            Spacer(Modifier.height(6.dp))
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                ArcadeChip("$name \u00b7 $points", color = ArcadeAccent)
                            }
                        }
                    }
                    Spacer(Modifier.width(Arcade.GapSmall))
                    ArcadeSquareButton(
                        glyph = "\u00d7",
                        onClick = { deleting = game.id },
                        label = "Forget ${game.name}",
                    )
                }
            }
        }

        Spacer(Modifier.height(Arcade.GapSmall))
        ArcadeButton(
            text = "New game",
            onClick = vm::newGame,
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(Arcade.Gap))
    }
}

/** "4 rounds \u00b7 yesterday", or as much of it as is true. */
private fun summary(game: SavedGame): String {
    val rounds = when (game.roundNumber) {
        0 -> "Not dealt yet"
        1 -> "1 round"
        else -> "${game.roundNumber} rounds"
    }
    return "$rounds \u00b7 ${ago(game.updatedAt)}"
}

/**
 * How long ago a board was last touched, in words.
 *
 * Deliberately vague past a week: the point is "is this the game we were
 * playing", not an audit trail, and a date would need a locale format for a
 * screen that is read at a glance.
 */
private fun ago(millis: Long, now: Long = System.currentTimeMillis()): String {
    val elapsed = now - millis
    if (elapsed < 0) return "just now"
    val minutes = TimeUnit.MILLISECONDS.toMinutes(elapsed)
    val hours = TimeUnit.MILLISECONDS.toHours(elapsed)
    val days = TimeUnit.MILLISECONDS.toDays(elapsed)
    return when {
        minutes < 1 -> "just now"
        minutes < 60 -> "$minutes min ago"
        hours < 24 -> if (hours == 1L) "an hour ago" else "$hours hours ago"
        days == 1L -> "yesterday"
        days < 7 -> "$days days ago"
        days < 30 -> "${days / 7} week${if (days < 14) "" else "s"} ago"
        else -> "a while ago"
    }
}
