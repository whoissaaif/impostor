package io.github.whoissaaif.impostor.ui.screens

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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.github.whoissaaif.impostor.game.EndReason
import io.github.whoissaaif.impostor.game.Phase
import io.github.whoissaaif.impostor.game.Role
import io.github.whoissaaif.impostor.game.RoundState
import io.github.whoissaaif.impostor.game.Winner
import io.github.whoissaaif.impostor.ui.GameViewModel
import io.github.whoissaaif.impostor.ui.components.ArcadeButton
import io.github.whoissaaif.impostor.ui.components.ArcadeChip
import io.github.whoissaaif.impostor.ui.components.ArcadeSectionLabel
import io.github.whoissaaif.impostor.ui.components.ArcadeSurface
import io.github.whoissaaif.impostor.ui.components.rememberCountUp
import io.github.whoissaaif.impostor.ui.components.ArcadeTextField
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeAccent
import io.github.whoissaaif.impostor.ui.theme.ArcadeDanger
import io.github.whoissaaif.impostor.ui.theme.ArcadeInfo
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted
import io.github.whoissaaif.impostor.ui.theme.ArcadeSuccess

/**
 * The impostors' one shot, taken only once every one of them is out.
 *
 * Holding the guess to the end rather than taking it on each elimination is
 * deliberate: with two impostors, letting the first one guess as they left would
 * tell the table something about the one still sitting there.
 */
@Composable
fun FinalGuessScreen(vm: GameViewModel, state: RoundState) {
    var guess by remember { mutableStateOf("") }
    val caught = state.impostors.map { it.name }

    ArcadeScreen(home = vm::askToLeave) {
        ArcadeSectionLabel("Caught")
        Text(
            if (caught.size == 1) "One guess" else "One guess between you",
            style = MaterialTheme.typography.displaySmall,
            color = ArcadeInk,
        )

        ArcadeSurface(color = ArcadeDanger) {
            Text(
                caught.joinToString(" \u00b7 "),
                style = MaterialTheme.typography.headlineMedium,
            )
            Spacer(Modifier.height(Arcade.GapSmall))
            Text(
                if (caught.size == 1) {
                    "You are out \u2014 but name the secret word and you still take the round."
                } else {
                    "You are both out \u2014 agree on one word between you and you still " +
                        "take the round."
                },
                style = MaterialTheme.typography.bodyMedium,
            )
        }

        ArcadeSurface {
            Text("The secret word was\u2026", style = MaterialTheme.typography.labelSmall)
            Spacer(Modifier.height(Arcade.GapSmall))
            ArcadeTextField(
                value = guess,
                onValueChange = { guess = it },
                placeholder = "Type your guess",
                imeAction = ImeAction.Done,
                textStyle = MaterialTheme.typography.headlineSmall,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        ArcadeButton(
            text = "Lock it in",
            onClick = { vm.submitGuess(guess) },
            enabled = guess.isNotBlank(),
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(Arcade.Gap))
    }
}

/** How the round ended, what it was worth, and where that leaves the table. */
@Composable
fun ResultScreen(vm: GameViewModel, state: RoundState, phase: Phase.Over) {
    // Rounds that end at parity or on a second deadlock never pass through the
    // guess screen, so this is where their points get banked.
    LaunchedEffect(Unit) { vm.bankIfFinished() }

    val innocentsWon = phase.winner == Winner.INNOCENTS
    val many = state.settings.impostorCount > 1
    val banner = if (innocentsWon) ArcadeSuccess else ArcadeDanger
    val ranked = vm.scores.entries.sortedByDescending { it.value }

    ArcadeScreen(home = vm::openMenu, homeLabel = "Back to the menu") {
        ArcadeSectionLabel("Round ${vm.roundNumber}")
        Text(
            if (innocentsWon) "Innocents win" else if (many) "Impostors win" else "Impostor wins",
            style = MaterialTheme.typography.displayMedium,
            color = ArcadeInk,
        )

        ArcadeSurface(color = banner, contentPadding = 24.dp) {
            Text(
                when (phase.reason) {
                    EndReason.ALL_IMPOSTORS_CAUGHT ->
                        if (many) "Caught, and their guess missed." else "Caught, and the guess missed."
                    EndReason.IMPOSTORS_GUESSED_WORD -> "Caught \u2014 then named the word."
                    EndReason.IMPOSTORS_REACHED_PARITY ->
                        "Too many innocents voted out. The counts went level."
                    EndReason.SECOND_TIE -> "The table deadlocked twice and ran out of rope."
                },
                style = MaterialTheme.typography.titleMedium,
            )
            Spacer(Modifier.height(Arcade.Gap))
            Text("The word was", style = MaterialTheme.typography.labelSmall)
            Spacer(Modifier.height(4.dp))
            Text(
                state.secret.word,
                style = MaterialTheme.typography.displaySmall,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
            phase.guess?.let { said ->
                Spacer(Modifier.height(Arcade.GapSmall))
                Text(
                    "They guessed \u201c$said\u201d",
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        ArcadeSectionLabel("Who was who")
        ArcadeSurface {
            state.players.forEach { player ->
                val gained = vm.lastAward[player.id] ?: 0
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        player.name,
                        style = MaterialTheme.typography.bodyLarge,
                        modifier = Modifier.weight(1f),
                    )
                    if (player.role == Role.IMPOSTOR) {
                        ArcadeChip("Impostor", color = ArcadeDanger)
                        Spacer(Modifier.width(Arcade.GapSmall))
                    }
                    ArcadeChip(
                        text = if (gained > 0) "+$gained" else "0",
                        color = if (gained > 0) ArcadeAccent else ArcadeInfo,
                        spent = gained == 0,
                    )
                }
            }
        }

        if (ranked.isNotEmpty()) {
            ArcadeSectionLabel("Scoreboard")
            ArcadeSurface(color = ArcadeSuccess) {
                ranked.forEachIndexed { place, (name, points) ->
                    // Counts up from what the board read before this round.
                    // Scores are kept by name, which is also how they are
                    // stored, so two players sharing one share a line here too
                    // — and their awards have to be added up, not picked from.
                    val gained = state.players
                        .filter { it.name == name }
                        .sumOf { vm.lastAward[it.id] ?: 0 }
                    val shown = rememberCountUp(target = points, from = points - gained)
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            "${place + 1}.",
                            style = MaterialTheme.typography.labelLarge,
                            modifier = Modifier.width(28.dp),
                        )
                        Text(
                            name,
                            style = MaterialTheme.typography.bodyLarge,
                            modifier = Modifier.weight(1f),
                        )
                        Text(shown.toString(), style = MaterialTheme.typography.headlineSmall)
                    }
                }
            }
        }

        ArcadeButton(
            text = "Next round",
            onClick = vm::startRound,
            modifier = Modifier.fillMaxWidth(),
        )
        ArcadeButton(
            text = "Change the setup",
            onClick = vm::backToSetup,
            color = ArcadeInfo,
            modifier = Modifier.fillMaxWidth(),
        )
        Text(
            "Scores carry over on this game. Change the setup to edit the players.",
            style = MaterialTheme.typography.bodySmall,
            color = ArcadeMuted,
        )
        Spacer(Modifier.height(Arcade.Gap))
    }
}
