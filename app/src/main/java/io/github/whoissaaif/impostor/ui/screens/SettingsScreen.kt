package io.github.whoissaaif.impostor.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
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
import io.github.whoissaaif.impostor.ui.components.ArcadeToggleRow
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeInfo
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted
import io.github.whoissaaif.impostor.ui.theme.ArcadePaper

private const val DEFAULT_DISCUSSION_TIMER = 90

/**
 * The table's house rules.
 *
 * These used to sit on the setup screen, which meant scrolling past nine
 * settings to reach the deal button every single game. They are set once to
 * taste and shared by every board, so they belong here; what stayed behind is
 * the one thing that really does change each game, which is who turned up.
 */
@Composable
fun SettingsScreen(vm: GameViewModel) {
    val rules = vm.rules

    ArcadeScreen {
        ScreenHeader(
            title = "Settings",
            onBack = vm::closeSettings,
            backLabel = "Back",
        )
        Text(
            "House rules. They apply to every game on this phone.",
            style = MaterialTheme.typography.bodyMedium,
            color = ArcadeMuted,
        )

        ArcadeSectionLabel("The round")
        ArcadeSurface {
            ArcadeStepper(
                label = "Clue laps",
                value = rules.clueLaps,
                range = GameSettings.MIN_LAPS..GameSettings.MAX_LAPS,
                onChange = vm::setClueLaps,
                caption = "One spoken word each, per lap",
            )
        }

        ArcadeSectionLabel("Timers")
        ArcadeSurface {
            Text("Lap length", style = MaterialTheme.typography.titleMedium, color = ArcadeInk)
            Text(
                "A whole lap is timed, not each speaker. The lap ends when it runs out.",
                style = MaterialTheme.typography.bodySmall,
                color = ArcadeMuted,
            )
            Spacer(Modifier.height(Arcade.GapSmall))
            Row(horizontalArrangement = Arrangement.spacedBy(Arcade.GapSmall)) {
                GameSettings.LAP_TIMER_CHOICES.forEach { choice ->
                    ArcadeSelectChip(
                        text = "${choice / 60} min",
                        selected = rules.lapTimerSeconds == choice,
                        onClick = { vm.setLapTimer(choice) },
                    )
                }
            }
            Spacer(Modifier.height(Arcade.Gap))
            ArcadeToggleRow(
                label = "Discussion timer",
                caption = rules.discussionTimerSeconds?.let { formatClock(it) + " to argue" }
                    ?: "Argue as long as you like",
                checked = rules.discussionTimerSeconds != null,
                onCheckedChange = { on ->
                    vm.setDiscussionTimer(if (on) DEFAULT_DISCUSSION_TIMER else null)
                },
            )
            rules.discussionTimerSeconds?.let { seconds ->
                ArcadeStepper(
                    label = "Seconds",
                    value = seconds,
                    range = 30..300,
                    onChange = { vm.setDiscussionTimer(it) },
                )
            }
        }

        ArcadeSectionLabel("Difficulty")
        ArcadeSurface {
            ArcadeToggleRow(
                label = "Give impostors a hint",
                caption = "One associated word. Off is brutal.",
                checked = rules.hintsForImpostors,
                onCheckedChange = vm::setHints,
            )
            ArcadeToggleRow(
                label = "Impostors know each other",
                caption = "They see their partners' names, when there is more than one",
                checked = rules.impostorsKnowEachOther,
                onCheckedChange = vm::setImpostorsKnowEachOther,
            )
        }

        ArcadeSectionLabel("Categories")
        FlowOfChips {
            WordPacks.categories.forEach { category ->
                ArcadeSelectChip(
                    text = category,
                    selected = category in rules.categories,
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
                        selected = pack.id in rules.categories,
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

        Spacer(Modifier.height(Arcade.Gap))
        ArcadeButton(
            text = "Back to the defaults",
            onClick = vm::restoreDefaultRules,
            color = ArcadePaper,
            enabled = !vm.rulesAreDefault,
            modifier = Modifier.fillMaxWidth(),
        )
        Text(
            "Two laps, five minutes each, no discussion timer, hints on, every " +
                "shipped category. Your own categories are kept either way.",
            style = MaterialTheme.typography.bodySmall,
            color = ArcadeMuted,
        )
        Spacer(Modifier.height(Arcade.Gap))
    }
}

/** A read-only look at the rules a deal will use, with a way in to change them. */
@Composable
fun HouseRulesCard(vm: GameViewModel, onOpen: () -> Unit) {
    val rules = vm.rules
    ArcadeSurface(onClick = onOpen) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                "House rules",
                style = MaterialTheme.typography.headlineSmall,
                modifier = Modifier.weight(1f),
            )
            ArcadeChip("Change", color = ArcadeInfo)
        }
        Spacer(Modifier.height(6.dp))
        Text(
            text = buildString {
                append(if (rules.clueLaps == 1) "1 lap" else "${rules.clueLaps} laps")
                append(" \u00b7 ")
                append(if (rules.hintsForImpostors) "hints on" else "no hints")
                append(" \u00b7 ")
                append(
                    when (val on = rules.categories.size) {
                        1 -> "1 category"
                        else -> "$on categories"
                    },
                )
                append(" \u00b7 ${rules.lapTimerSeconds / 60} min a lap")
                rules.discussionTimerSeconds?.let { append(" \u00b7 ${formatClock(it)} to argue") }
            },
            style = MaterialTheme.typography.bodySmall,
            color = ArcadeMuted,
        )
    }
}
