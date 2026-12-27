package io.github.whoissaaif.impostor.ui.screens

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.github.whoissaaif.impostor.game.Phase
import io.github.whoissaaif.impostor.game.RoundEngine
import io.github.whoissaaif.impostor.game.Role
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
import io.github.whoissaaif.impostor.ui.theme.ArcadeSuccess

/**
 * The private ballot, one player at a time on the shared phone.
 *
 * Two taps per voter, not one: a hand-over card comes first so the phone can
 * change hands before any candidate appears, and the running tally is never
 * shown. Without that gap the previous player's choice would still be on screen
 * when the next person takes the phone.
 */
@Composable
fun VoteScreen(vm: GameViewModel, state: RoundState, phase: Phase.Vote) {
    val voter = vm.currentVoter
    var handedOver by remember(voter?.id) { mutableStateOf(false) }
    val castSoFar = phase.ballots.size
    val tap = rememberTableHaptics()

    ArcadeScreen(home = vm::askToLeave) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            ArcadeSectionLabel("Private vote", modifier = Modifier.weight(1f))
            ArcadeChip("$castSoFar of ${state.alive.size} in", color = ArcadeInfo)
        }

        if (voter == null) {
            Text("All in", style = MaterialTheme.typography.displaySmall, color = ArcadeInk)
            ArcadeSurface(color = ArcadeAccent, contentPadding = 24.dp) {
                Text(
                    "Every ballot is cast. Put the phone where everyone can see it.",
                    style = MaterialTheme.typography.bodyLarge,
                )
            }
            ArcadeButton(
                text = "Count the votes",
                onClick = vm::closeVote,
                modifier = Modifier.fillMaxWidth(),
            )
        } else if (!handedOver) {
            Text("Pass the phone", style = MaterialTheme.typography.displaySmall, color = ArcadeInk)
            ArcadeSurface(color = ArcadeAccent, contentPadding = 24.dp) {
                Text("Hand it to", style = MaterialTheme.typography.labelSmall)
                Spacer(Modifier.height(Arcade.GapSmall))
                Text(
                    voter.name,
                    style = MaterialTheme.typography.displayMedium,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            ArcadeButton(
                text = "I am ${voter.name}",
                onClick = { handedOver = true },
                modifier = Modifier.fillMaxWidth(),
            )
            Text(
                "Nobody can see who voted for whom until the count.",
                style = MaterialTheme.typography.bodySmall,
                color = ArcadeMuted,
            )
        } else {
            Text("Who is it?", style = MaterialTheme.typography.displaySmall, color = ArcadeInk)
            Text(
                "${voter.name}, pick one. You cannot vote for yourself.",
                style = MaterialTheme.typography.bodyMedium,
                color = ArcadeMuted,
            )
            Spacer(Modifier.height(0.dp))
            RoundEngine.eligibleSuspects(state, voter.id).forEach { suspect ->
                ArcadeSurface(
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        // A ballot cannot be taken back, and the next screen is
                        // the next voter's hand-over card rather than anything
                        // that confirms what was chosen.
                        tap.ballotCast()
                        vm.castBallot(suspect.id)
                    },
                ) {
                    Text(suspect.name, style = MaterialTheme.typography.headlineSmall)
                }
            }
        }
        Spacer(Modifier.height(Arcade.Gap))
    }
}

/**
 * The first deadlock of the round. Nobody goes out; one extra lap follows with a
 * randomly named starter, then the table votes again. A second deadlock anywhere
 * in this round hands it to the impostors, which is why the warning is blunt.
 */
@Composable
fun TieVoidedScreen(vm: GameViewModel, state: RoundState, phase: Phase.TieVoided) {
    val tied = phase.tiedPlayerIds.map { state.player(it).name }

    ArcadeScreen(home = vm::askToLeave) {
        ArcadeSectionLabel("Vote ${state.votesHeld}")
        Text("Deadlock", style = MaterialTheme.typography.displayLarge, color = ArcadeInk)

        ArcadeSurface(color = ArcadeDanger, contentPadding = 24.dp) {
            Text("Level on", style = MaterialTheme.typography.labelSmall)
            Spacer(Modifier.height(Arcade.GapSmall))
            Text(
                tied.joinToString(" \u00b7 "),
                style = MaterialTheme.typography.headlineLarge,
            )
            Spacer(Modifier.height(Arcade.GapSmall))
            Text(
                "Nobody goes out. This one is forgiven \u2014 the next deadlock in " +
                    "this round gives it to the impostors.",
                style = MaterialTheme.typography.bodyMedium,
            )
        }

        ArcadeSurface {
            Text("One more word each", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(4.dp))
            Text(
                "A tie-break lap, then straight back to the vote. The app will " +
                    "name who starts, at random.",
                style = MaterialTheme.typography.bodyMedium,
            )
        }

        ArcadeButton(
            text = "Start the tie-break lap",
            onClick = vm::startTieBreakLap,
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(Arcade.Gap))
    }
}

/**
 * Somebody is out, and their role is shown at once.
 *
 * Revealing the role here is what makes the parity count below it possible: you
 * cannot honestly show how close the impostors are to levelling the table
 * without saying who the impostors were.
 */
@Composable
fun EliminationScreen(vm: GameViewModel, state: RoundState, phase: Phase.Elimination) {
    val out = state.player(phase.playerId)
    val votes = phase.tally[phase.playerId] ?: 0
    val slack = state.wrongVotesRemaining

    // The verdict lands on a device that has just been put down in the middle
    // of the table for everyone to read, so the tap is for the table rather
    // than for whoever last touched it.
    val tap = rememberTableHaptics()
    LaunchedEffect(phase) { tap.verdict() }

    ArcadeScreen(home = vm::askToLeave) {
        ArcadeSectionLabel("Vote ${state.votesHeld} \u00b7 $votes votes")
        Text("Out", style = MaterialTheme.typography.displayLarge, color = ArcadeInk)

        ArcadeSurface(
            color = if (phase.wasImpostor) ArcadeSuccess else ArcadeDanger,
            contentPadding = 24.dp,
        ) {
            Text(out.name, style = MaterialTheme.typography.displaySmall)
            Spacer(Modifier.height(Arcade.GapSmall))
            Text(
                if (phase.wasImpostor) "was an IMPOSTOR" else "was INNOCENT",
                style = MaterialTheme.typography.headlineMedium,
            )
        }

        ArcadeSurface {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "Still in",
                    style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.weight(1f),
                )
                ParityPips(
                    innocents = state.aliveInnocents,
                    impostors = state.aliveImpostors,
                    // The meter is seen to lose the pip rather than simply
                    // being a pip shorter than it was on the vote screen.
                    justOut = if (phase.wasImpostor) Role.IMPOSTOR else Role.INNOCENT,
                )
            }
            Spacer(Modifier.height(Arcade.GapSmall))
            Text(
                when {
                    state.allImpostorsCaught && state.settings.impostorCount == 1 ->
                        "That was the impostor. They get one guess at the word."
                    state.allImpostorsCaught ->
                        "Every impostor is out. Together they get one guess at the word."
                    state.impostorsAtParity ->
                        "The counts are level. The impostors can no longer be outvoted."
                    slack == 1 ->
                        "One more wrong vote and the counts go level \u2014 the impostors take it."
                    else ->
                        "$slack more wrong votes and the counts go level \u2014 the impostors take it."
                },
                style = MaterialTheme.typography.bodyMedium,
                color = ArcadeMuted,
            )
        }

        ArcadeButton(
            text = when {
                state.allImpostorsCaught -> "Hear their guess"
                state.impostorsAtParity -> "See the result"
                else -> "Next clue lap"
            },
            onClick = vm::resolveElimination,
            color = if (state.impostorsAtParity) ArcadeDanger else ArcadeAccent,
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(Arcade.Gap))
    }
}
