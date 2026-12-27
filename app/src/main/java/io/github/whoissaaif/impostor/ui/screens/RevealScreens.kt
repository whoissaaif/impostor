package io.github.whoissaaif.impostor.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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
import io.github.whoissaaif.impostor.ui.components.HoldToReveal
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeAccent
import io.github.whoissaaif.impostor.ui.theme.ArcadeDanger
import io.github.whoissaaif.impostor.ui.theme.ArcadeInfo
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted
import io.github.whoissaaif.impostor.ui.theme.ArcadeSuccess

/**
 * The deal. Cards lie face down; each player taps their own, holds it to read
 * it, and passes the phone on.
 *
 * A seen card loses its shadow and its tap target, which is the theme's state
 * language doing the work of a separate "done" badge.
 */
@Composable
fun CardGridScreen(vm: GameViewModel, state: RoundState, phase: Phase.Reveal) {
    val remaining = state.players.size - phase.seenPlayerIds.size

    ArcadeScreen(home = vm::askToLeave) {
        Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            Text(
                "Pick a card",
                style = MaterialTheme.typography.displaySmall,
                color = ArcadeInk,
                modifier = Modifier.weight(1f),
            )
            ArcadeChip("Round ${vm.roundNumber}", color = ArcadeAccent)
        }
        Text(
            if (remaining == state.players.size) {
                "Tap your own name, hold the card to read it, then pass the phone on."
            } else {
                "$remaining still to look."
            },
            style = MaterialTheme.typography.bodyMedium,
            color = ArcadeMuted,
        )

        Spacer(Modifier.height(0.dp))
        state.players.chunked(2).forEach { pair ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(Arcade.GapSmall),
            ) {
                pair.forEach { player ->
                    val seen = player.id in phase.seenPlayerIds
                    ArcadeSurface(
                        modifier = Modifier.weight(1f),
                        spent = seen,
                        onClick = { vm.openCard(player.id) },
                    ) {
                        Column(modifier = Modifier.heightIn(min = 72.dp)) {
                            Text(
                                player.name,
                                style = MaterialTheme.typography.headlineSmall,
                            )
                            Spacer(Modifier.height(4.dp))
                            Text(
                                if (seen) "Seen" else "Tap to see",
                                style = MaterialTheme.typography.labelSmall,
                            )
                        }
                    }
                }
                // Keeps the last card half-width when the table is odd-numbered.
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

/**
 * One player's card, handed over face down.
 *
 * An innocent sees the word. An impostor sees that they are the impostor, their
 * own hint, and their partners only if the table allowed it. The impostor's hint
 * is drawn independently per player, so two impostors comparing notes afterwards
 * cannot use a shared hint to confirm each other.
 *
 * Nothing is shown until somebody holds the card. The whole body goes under the
 * one cover rather than the word alone: the card is coloured by role and the
 * partner list only exists for impostors, so revealing anything of it early
 * names the impostor without printing the word.
 *
 * "Got it" stays dead until the card has been looked at once. With a face-down
 * card a mis-tap can otherwise be confirmed without ever being read, which marks
 * a player seen and silently skips them for the round.
 */
@Composable
fun RevealCardScreen(vm: GameViewModel, state: RoundState, playerId: Int) {
    val player = state.player(playerId)
    val word = state.wordFor(playerId)
    val partners = state.partnersFor(playerId)
    val hint = state.impostorHints[playerId]

    // Keyed on the player, so opening the next card starts face down again. It
    // also resets if the leave prompt replaces this screen and the table comes
    // back, which is the safe direction to fail in: look again.
    var looked by remember(playerId) { mutableStateOf(false) }

    ArcadeScreen(home = vm::askToLeave) {
        ArcadeSectionLabel("Keep this to yourself")
        Text(player.name, style = MaterialTheme.typography.displaySmall, color = ArcadeInk)

        Spacer(Modifier.height(0.dp))
        HoldToReveal(
            onFirstLook = { looked = true },
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(Arcade.Gap)) {
                if (word != null) {
                    ArcadeSurface(color = ArcadeSuccess, contentPadding = 24.dp) {
                        Text("Your word", style = MaterialTheme.typography.labelSmall)
                        Spacer(Modifier.height(Arcade.GapSmall))
                        Text(
                            word,
                            style = MaterialTheme.typography.displayMedium,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Spacer(Modifier.height(Arcade.GapSmall))
                        Text(
                            "Everyone has this except the impostor" +
                                if (state.settings.impostorCount > 1) "s." else ".",
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                } else {
                    ArcadeSurface(color = ArcadeDanger, contentPadding = 24.dp) {
                        Text("You are the", style = MaterialTheme.typography.labelSmall)
                        Spacer(Modifier.height(Arcade.GapSmall))
                        Text(
                            "IMPOSTOR",
                            style = MaterialTheme.typography.displayMedium,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Spacer(Modifier.height(Arcade.GapSmall))
                        Text(
                            "Everyone else shares a word. Work out what it is without " +
                                "giving yourself away.",
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                    if (hint != null) {
                        ArcadeSurface(color = ArcadeInfo) {
                            Text("Your only hint", style = MaterialTheme.typography.labelSmall)
                            Spacer(Modifier.height(4.dp))
                            Text(hint, style = MaterialTheme.typography.headlineLarge)
                        }
                    } else {
                        ArcadeSurface(spent = true) {
                            Text("No hint this round", style = MaterialTheme.typography.titleMedium)
                            Spacer(Modifier.height(4.dp))
                            Text(
                                "The table turned hints off. You are going in blind.",
                                style = MaterialTheme.typography.bodySmall,
                            )
                        }
                    }
                    if (partners.isNotEmpty()) {
                        ArcadeSurface {
                            Text("With you", style = MaterialTheme.typography.labelSmall)
                            Spacer(Modifier.height(4.dp))
                            Text(
                                partners.joinToString(" \u00b7 "),
                                style = MaterialTheme.typography.headlineSmall,
                            )
                        }
                    }
                }
            }
        }

        Spacer(Modifier.height(0.dp))
        ArcadeButton(
            text = "Got it \u2014 pass it on",
            onClick = vm::confirmCardSeen,
            enabled = looked,
            modifier = Modifier.fillMaxWidth(),
        )
        Text(
            if (looked) {
                "Check nobody is reading over your shoulder first."
            } else {
                "Read the card before you pass it on."
            },
            style = MaterialTheme.typography.bodySmall,
            color = ArcadeMuted,
        )
        Spacer(Modifier.height(Arcade.Gap))
    }
}
