package io.github.whoissaaif.impostor.ui.screens

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.whoissaaif.impostor.ui.GameViewModel
import io.github.whoissaaif.impostor.ui.components.ArcadeButton
import io.github.whoissaaif.impostor.ui.components.ArcadeSurface
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeAccent
import io.github.whoissaaif.impostor.ui.theme.ArcadeInfo
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted
import io.github.whoissaaif.impostor.ui.theme.ArcadePaper

/**
 * What the home button asks before it drops a round.
 *
 * The round in progress is never saved, on either answer: the secret word is
 * deliberately not written to storage, which is the whole reason a round
 * outlives nothing. So what is really being asked is what happens to the round
 * that was dealt — does it count, or is the deal undone — and the two answers
 * are named for what they do rather than for "save" and "discard", which would
 * both be half true.
 */
@Composable
fun LeaveScreen(vm: GameViewModel) {
    val name = vm.current?.name.orEmpty()

    ArcadeScreen {
        Text("Leave the round?", style = MaterialTheme.typography.displayMedium, color = ArcadeInk)
        Text(
            "The round in progress is never saved — the secret word is " +
                "deliberately not written to this phone. The board is.",
            style = MaterialTheme.typography.bodyMedium,
            color = ArcadeMuted,
        )

        Spacer(Modifier.height(Arcade.GapSmall))
        ArcadeSurface(color = ArcadeAccent) {
            Text("Save and leave", style = MaterialTheme.typography.headlineSmall)
            Spacer(Modifier.height(4.dp))
            Text(
                text = buildString {
                    append("Keeps ")
                    append(name.ifBlank { "this game" })
                    append(": its players and its scoreboard. Round ")
                    append(vm.roundNumber)
                    append(" counts as played, and nobody scores for it.")
                },
                style = MaterialTheme.typography.bodyMedium,
            )
            Spacer(Modifier.height(Arcade.Gap))
            ArcadeButton(
                text = "Save and leave",
                onClick = vm::saveAndLeave,
                color = ArcadePaper,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        ArcadeSurface(color = ArcadeInfo) {
            Text("Undo the deal", style = MaterialTheme.typography.headlineSmall)
            Spacer(Modifier.height(4.dp))
            Text(
                "Puts the round count back to ${vm.roundNumber - 1} and returns the " +
                    "word to the pool, as though it was never dealt. The scoreboard " +
                    "is untouched either way.",
                style = MaterialTheme.typography.bodyMedium,
            )
            Spacer(Modifier.height(Arcade.Gap))
            ArcadeButton(
                text = "Undo the deal",
                onClick = vm::abandonRound,
                color = ArcadePaper,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        Spacer(Modifier.height(Arcade.GapSmall))
        ArcadeButton(
            text = "Keep playing",
            onClick = vm::keepPlaying,
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(Arcade.Gap))
    }
}
