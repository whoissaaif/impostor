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
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.border
import androidx.compose.ui.draw.clip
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
import io.github.whoissaaif.impostor.ui.components.RevealCardFace
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeAccent
import io.github.whoissaaif.impostor.ui.theme.ArcadeDanger
import io.github.whoissaaif.impostor.ui.theme.ArcadeInfo
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted
import io.github.whoissaaif.impostor.ui.theme.ArcadePaper
import io.github.whoissaaif.impostor.ui.theme.ArcadeSpent
import io.github.whoissaaif.impostor.ui.theme.ArcadeSpentInk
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
            if (word != null) {
                RevealCardFace(
                    label = "Your word",
                    headline = word,
                    body = "Everyone has this except the impostor" +
                        if (state.settings.impostorCount > 1) "s." else ".",
                    fill = ArcadeSuccess,
                )
            } else {
                RevealCardFace(
                    label = "You are the",
                    headline = "IMPOSTOR",
                    body = "Everyone else shares a word. Work out what it is " +
                        "without giving yourself away.",
                    fill = ArcadeDanger,
                ) {
                    // Both notes live on the card rather than under it. Loose
                    // panels below would have to be covered separately, and
                    // the partner list in particular is the tell: only an
                    // impostor has one, so a glimpse of it names them without
                    // the word ever being shown.
                    CardNote(
                        label = "Your only hint",
                        value = hint ?: "None — the table turned hints off",
                        spent = hint == null,
                    )
                    if (partners.isNotEmpty()) {
                        Spacer(Modifier.height(Arcade.GapSmall))
                        CardNote(
                            label = if (partners.size > 1) "With you" else "With you",
                            value = partners.joinToString(" \u00b7 "),
                        )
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

/**
 * A line of secondary business on a reveal card: the hint, and who else is in.
 *
 * Paper on the card's own fill rather than more text in the same colour — the
 * card is one flat field of pink and a note set into it has to read as a
 * separate thing stuck on, not as a paragraph that happens to come last.
 */
@Composable
private fun CardNote(label: String, value: String, spent: Boolean = false) {
    val shape = MaterialTheme.shapes.small
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(if (spent) ArcadeSpent else ArcadePaper)
            .border(Arcade.Keyline, ArcadeInk, shape)
            .padding(horizontal = 14.dp, vertical = 10.dp),
    ) {
        Text(
            label,
            style = MaterialTheme.typography.labelSmall,
            color = if (spent) ArcadeSpentInk else ArcadeMuted,
        )
        Spacer(Modifier.height(2.dp))
        Text(
            value,
            style = MaterialTheme.typography.headlineSmall,
            color = if (spent) ArcadeSpentInk else ArcadeInk,
        )
    }
}
