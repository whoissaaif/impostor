package io.github.whoissaaif.impostor.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import io.github.whoissaaif.impostor.data.SavedGame
import io.github.whoissaaif.impostor.game.GameSettings
import io.github.whoissaaif.impostor.game.WordPacks
import io.github.whoissaaif.impostor.ui.GameViewModel
import io.github.whoissaaif.impostor.ui.components.ArcadeButton
import io.github.whoissaaif.impostor.ui.components.ArcadeChip
import io.github.whoissaaif.impostor.ui.components.ArcadeSectionLabel
import io.github.whoissaaif.impostor.ui.components.ArcadeSelectChip
import io.github.whoissaaif.impostor.ui.components.ArcadeSquareButton
import io.github.whoissaaif.impostor.ui.components.ArcadeStepper
import io.github.whoissaaif.impostor.ui.components.ArcadeSurface
import io.github.whoissaaif.impostor.ui.components.ArcadeTextField
import io.github.whoissaaif.impostor.ui.components.ArcadeToggleRow
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeAccent
import io.github.whoissaaif.impostor.ui.theme.ArcadeDanger
import io.github.whoissaaif.impostor.ui.theme.ArcadeInfo
import io.github.whoissaaif.impostor.ui.theme.ArcadeSuccess

private const val DEFAULT_CLUE_TIMER = 15
private const val DEFAULT_DISCUSSION_TIMER = 90

/**
 * Who is playing, under what name.
 *
 * The house rules used to be here too; they moved to the settings screen. What
 * is left is the one thing that changes every single game — who turned up, and
 * therefore how many impostors the count allows.
 *
 * @param game passed rather than read off the view model, so the screen cannot
 *   be composed without a board open.
 */
@Composable
fun SetupScreen(vm: GameViewModel, game: SavedGame) {
    val settings = vm.settings
    val problems = vm.problems

    ArcadeScreen {
        ScreenHeader(
            title = if (game.hasBeenPlayed) game.name else "New game",
            onBack = vm::openMenu,
            backLabel = "Back to the menu",
        )

        ArcadeSectionLabel("Name")
        ArcadeSurface {
            ArcadeTextField(
                value = game.name,
                onValueChange = vm::setGameName,
                placeholder = "Game night",
                label = "Name of this game",
                modifier = Modifier.fillMaxWidth(),
            )
        }

        if (vm.scores.isNotEmpty()) {
            Spacer(Modifier.height(0.dp))
            ScoreboardCard(vm)
        }

        Spacer(Modifier.height(0.dp))
        ArcadeSectionLabel("Players \u00b7 ${settings.playerCount}")
        ArcadeSurface {
            settings.playerNames.forEachIndexed { index, name ->
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    ArcadeTextField(
                        value = name,
                        onValueChange = { vm.setPlayerName(index, it) },
                        placeholder = "Player ${index + 1}",
                        imeAction = if (index == settings.playerCount - 1) ImeAction.Done else ImeAction.Next,
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(Arcade.GapSmall))
                    ArcadeSquareButton(
                        glyph = "\u00d7",
                        onClick = { vm.removePlayer(index) },
                        enabled = settings.playerCount > GameSettings.MIN_PLAYERS,
                        label = "Remove ${name.ifBlank { "player ${index + 1}" }}",
                    )
                }
            }
            if (settings.playerCount < GameSettings.MAX_PLAYERS) {
                Spacer(Modifier.height(Arcade.GapSmall))
                ArcadeButton(
                    text = "Add player",
                    onClick = vm::addPlayer,
                    color = ArcadeInfo,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        ArcadeSectionLabel("The round")
        ArcadeSurface {
            ArcadeStepper(
                label = "Impostors",
                value = settings.impostorCount,
                range = 1..settings.maxImpostors,
                onChange = vm::setImpostorCount,
                caption = "Up to ${settings.maxImpostors} with ${settings.playerCount} players",
            )
            Spacer(Modifier.height(Arcade.Gap))
            ArcadeStepper(
                label = "Clue laps",
                value = settings.clueLaps,
                range = GameSettings.MIN_LAPS..GameSettings.MAX_LAPS,
                onChange = vm::setClueLaps,
                caption = "One spoken word each, per lap",
            )
        }

        ArcadeSectionLabel("Options")
        ArcadeSurface {
            ArcadeToggleRow(
                label = "Give impostors a hint",
                caption = "One associated word. Off is brutal.",
                checked = settings.hintsForImpostors,
                onCheckedChange = vm::setHints,
            )
            if (settings.impostorCount > 1) {
                ArcadeToggleRow(
                    label = "Impostors know each other",
                    caption = "They see their partners' names",
                    checked = settings.impostorsKnowEachOther,
                    onCheckedChange = vm::setImpostorsKnowEachOther,
                )
            }
            ArcadeToggleRow(
                label = "Clue turn timer",
                caption = settings.clueTurnTimerSeconds?.let { "$it seconds to say your word" }
                    ?: "No limit on a turn",
                checked = settings.clueTurnTimerSeconds != null,
                onCheckedChange = { on -> vm.setClueTimer(if (on) DEFAULT_CLUE_TIMER else null) },
            )
            settings.clueTurnTimerSeconds?.let { seconds ->
                ArcadeStepper(
                    label = "Seconds",
                    value = seconds,
                    range = 5..60,
                    onChange = { vm.setClueTimer(it) },
                )
            }
            ArcadeToggleRow(
                label = "Discussion timer",
                caption = settings.discussionTimerSeconds?.let { formatClock(it) + " to argue" }
                    ?: "Argue as long as you like",
                checked = settings.discussionTimerSeconds != null,
                onCheckedChange = { on ->
                    vm.setDiscussionTimer(if (on) DEFAULT_DISCUSSION_TIMER else null)
                },
            )
            settings.discussionTimerSeconds?.let { seconds ->
                ArcadeStepper(
                    label = "Seconds",
                    value = seconds,
                    range = 30..300,
                    onChange = { vm.setDiscussionTimer(it) },
                )
            }
        }

        ArcadeSectionLabel("Categories")
        FlowOfChips {
            WordPacks.categories.forEach { category ->
                ArcadeSelectChip(
                    text = category,
                    selected = category in settings.categories,
                    onClick = { vm.toggleCategory(category) },
                )
            }
        }

        if (vm.customPacks.isNotEmpty()) {
            ArcadeSectionLabel("Yours")
            vm.customPacks.forEach { pack ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ArcadeSelectChip(
                        text = pack.name,
                        selected = pack.id in settings.categories,
                        onClick = { vm.toggleCategory(pack.id) },
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(Arcade.GapSmall))
                    ArcadeChip("${pack.words.size}", color = ArcadeInfo)
                    Spacer(Modifier.width(Arcade.GapSmall))
                    ArcadeSquareButton(
                        glyph = "\u270e",
                        onClick = { vm.editPack(pack.id) },
                        label = "Edit ${pack.name}",
                    )
                }
            }
        }
        ArcadeButton(
            text = "New category",
            onClick = vm::newPack,
            color = ArcadeInfo,
            modifier = Modifier.fillMaxWidth(),
        )

        if (problems.isNotEmpty()) {
            ArcadeSurface(color = ArcadeDanger) {
                Text("Not ready yet", style = MaterialTheme.typography.headlineSmall)
                Spacer(Modifier.height(4.dp))
                problems.forEach { Text("\u2022 $it", style = MaterialTheme.typography.bodyMedium) }
            }
        }

        Spacer(Modifier.height(0.dp))
        ArcadeButton(
            text = if (vm.roundNumber == 0) "Deal the cards" else "Deal round ${vm.roundNumber + 1}",
            onClick = vm::startRound,
            enabled = problems.isEmpty(),
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(Arcade.Gap))
    }
}

/** The running leaderboard, shown between rounds. */
@Composable
private fun ScoreboardCard(vm: GameViewModel) {
    val ranked = vm.scores.entries.sortedByDescending { it.value }
    ArcadeSurface(color = ArcadeSuccess) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                "Scoreboard",
                style = MaterialTheme.typography.headlineSmall,
                modifier = Modifier.weight(1f),
            )
            ArcadeChip("${vm.roundNumber} rounds", color = ArcadeAccent)
        }
        Spacer(Modifier.height(Arcade.GapSmall))
        ranked.forEachIndexed { place, (name, points) ->
            Row(
                modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    "${place + 1}.",
                    style = MaterialTheme.typography.labelLarge,
                    modifier = Modifier.width(28.dp),
                )
                Text(name, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                Text(points.toString(), style = MaterialTheme.typography.headlineSmall)
            }
        }
        Spacer(Modifier.height(Arcade.GapSmall))
        Text(
            "Innocents score 1 for a group win, an impostor 3 for getting away with it.",
            style = MaterialTheme.typography.bodySmall,
        )
    }
}

/**
 * A minimal wrap layout for the category chips. Compose's FlowRow is still
 * experimental, and this needs nothing beyond "wrap to the next line".
 */
@Composable
private fun FlowOfChips(content: @Composable () -> Unit) {
    androidx.compose.ui.layout.Layout(
        content = content,
        modifier = Modifier.fillMaxWidth().wrapContentHeight(),
    ) { measurables, constraints ->
        val gap = Arcade.GapSmall.roundToPx()
        val placeables = measurables.map { it.measure(constraints.copy(minWidth = 0)) }
        var x = 0
        var y = 0
        var rowHeight = 0
        val positions = placeables.map { placeable ->
            if (x + placeable.width > constraints.maxWidth && x > 0) {
                x = 0
                y += rowHeight + gap
                rowHeight = 0
            }
            val spot = x to y
            x += placeable.width + gap
            rowHeight = maxOf(rowHeight, placeable.height)
            spot
        }
        layout(constraints.maxWidth, y + rowHeight) {
            placeables.forEachIndexed { index, placeable ->
                placeable.placeRelative(positions[index].first, positions[index].second)
            }
        }
    }
}
