package io.github.whoissaaif.impostor.ui.screens

import android.content.Context
import android.content.Intent
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.core.net.toUri
import io.github.whoissaaif.impostor.BuildConfig
import io.github.whoissaaif.impostor.ui.GameViewModel
import io.github.whoissaaif.impostor.ui.components.ArcadeButton
import io.github.whoissaaif.impostor.ui.components.GitHubMark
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
    val context = LocalContext.current

    // Not scrollable, so the footer can be pushed to the bottom of the screen
    // with a weighted spacer. Inside a verticalScroll the available height is
    // infinite, a weight measures to nothing, and the mark ends up stranded
    // halfway up a tall phone with a field of empty ground beneath it.
    //
    // Safe here because the menu is six fixed rows that cannot grow. If a very
    // large font does overflow it, the weight collapses to zero first and the
    // footer is what goes off the bottom — the version and a link, rather than
    // any of the four buttons.
    ArcadeScreen(scrollable = false) {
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

        Spacer(Modifier.weight(1f))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                "v${BuildConfig.VERSION_NAME}",
                style = MaterialTheme.typography.bodySmall,
                color = ArcadeMuted,
                modifier = Modifier.weight(1f),
            )
            GitHubMark(onClick = { openRepository(context) })
        }
    }
}

/**
 * Opens the repository in whatever the device uses for links.
 *
 * Wrapped because a device with no browser at all will throw, and a party game
 * crashing on its own menu over a link nobody had to press would be absurd.
 */
private fun openRepository(context: Context) {
    val intent = Intent(Intent.ACTION_VIEW, REPOSITORY.toUri())
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { context.startActivity(intent) }
}

const val REPOSITORY = "https://github.com/whoissaaif/impostor"
