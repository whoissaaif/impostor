package io.github.whoissaaif.impostor.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import io.github.whoissaaif.impostor.game.CustomPacks
import io.github.whoissaaif.impostor.game.WordPack
import io.github.whoissaaif.impostor.ui.GameViewModel
import io.github.whoissaaif.impostor.ui.components.ArcadeButton
import io.github.whoissaaif.impostor.ui.components.ArcadeChip
import io.github.whoissaaif.impostor.ui.components.ArcadeSectionLabel
import io.github.whoissaaif.impostor.ui.components.ArcadeSquareButton
import io.github.whoissaaif.impostor.ui.components.ArcadeSurface
import io.github.whoissaaif.impostor.ui.components.ArcadeTextField
import io.github.whoissaaif.impostor.ui.theme.Arcade
import io.github.whoissaaif.impostor.ui.theme.ArcadeDanger
import io.github.whoissaaif.impostor.ui.theme.ArcadeInfo
import io.github.whoissaaif.impostor.ui.theme.ArcadeInk
import io.github.whoissaaif.impostor.ui.theme.ArcadeMuted

/**
 * Where a table writes its own category: a name, and a word with three hints per
 * row.
 *
 * This is the only screen in the app that is not a [io.github.whoissaaif.impostor.game.Phase],
 * because it is not part of a round. It sits beside the setup screen and is
 * routed by the draft on the view model being non-null.
 *
 * The rules it enforces are the ones the shipped packs are tested against, and
 * they are shown rather than merely applied: a hint that gives the word away is
 * the single easiest way to spoil a round, and the table writing it has no
 * reason to know that unless told.
 */
@Composable
fun CategoryEditorScreen(vm: GameViewModel, draft: WordPack) {
    val problems = vm.draftProblems
    val existing = vm.customPacks.any { it.id == draft.id }
    val filled = draft.words.count { it.word.isNotBlank() }

    ArcadeScreen {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                text = if (existing) "Edit category" else "New category",
                style = MaterialTheme.typography.displayMedium,
                color = ArcadeInk,
                modifier = Modifier.weight(1f),
            )
            ArcadeChip("$filled words", color = if (filled >= CustomPacks.MIN_WORDS) ArcadeInfo else ArcadeDanger)
        }
        Text(
            "Your own words and hints, kept on this device. Three hints each, " +
                "one word apiece, and none of them may contain the answer.",
            style = MaterialTheme.typography.bodyMedium,
            color = ArcadeMuted,
        )

        ArcadeSectionLabel("Name")
        ArcadeSurface {
            ArcadeTextField(
                value = draft.name,
                onValueChange = vm::setDraftName,
                placeholder = "Inside jokes",
                label = "Category name",
                modifier = Modifier.fillMaxWidth(),
            )
        }

        ArcadeSectionLabel("Words \u00b7 $filled")
        draft.words.forEachIndexed { index, entry ->
            ArcadeSurface {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "${index + 1}",
                        style = MaterialTheme.typography.labelSmall,
                        color = ArcadeMuted,
                        modifier = Modifier.weight(1f),
                    )
                    ArcadeSquareButton(
                        glyph = "\u00d7",
                        onClick = { vm.removeDraftWord(index) },
                        enabled = draft.words.size > 1,
                        label = "Remove word ${index + 1}",
                    )
                }
                Spacer(Modifier.height(Arcade.GapSmall))
                ArcadeTextField(
                    value = entry.word,
                    onValueChange = { vm.setDraftWord(index, it) },
                    placeholder = "The word",
                    label = "Word ${index + 1}",
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(Arcade.GapSmall))
                // Three across rather than stacked: a table typing twenty-five
                // entries should not have to scroll a hundred rows to do it.
                Row(horizontalArrangement = Arrangement.spacedBy(Arcade.GapSmall)) {
                    repeat(CustomPacks.HINTS_PER_WORD) { hintIndex ->
                        ArcadeTextField(
                            value = entry.hints.getOrElse(hintIndex) { "" },
                            onValueChange = { vm.setDraftHint(index, hintIndex, it) },
                            placeholder = "Hint ${hintIndex + 1}",
                            label = "Hint ${hintIndex + 1} for word ${index + 1}",
                            imeAction = if (hintIndex == CustomPacks.HINTS_PER_WORD - 1) {
                                ImeAction.Done
                            } else {
                                ImeAction.Next
                            },
                            textStyle = MaterialTheme.typography.bodyMedium,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
        }

        if (draft.words.size < CustomPacks.MAX_WORDS) {
            ArcadeButton(
                text = "Add word",
                onClick = vm::addDraftWord,
                color = ArcadeInfo,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        if (problems.isNotEmpty()) {
            ArcadeSurface(color = ArcadeDanger) {
                Text("Not ready yet", style = MaterialTheme.typography.headlineSmall)
                Spacer(Modifier.height(4.dp))
                problems.forEach {
                    Text("\u2022 $it", style = MaterialTheme.typography.bodyMedium)
                }
            }
        }

        Spacer(Modifier.height(0.dp))
        ArcadeButton(
            text = "Save category",
            onClick = vm::saveDraft,
            enabled = problems.isEmpty(),
            modifier = Modifier.fillMaxWidth(),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(Arcade.GapSmall)) {
            ArcadeButton(
                text = "Cancel",
                onClick = vm::closeEditor,
                color = ArcadeInfo,
                modifier = Modifier.weight(1f),
            )
            if (existing) {
                ArcadeButton(
                    text = "Delete",
                    onClick = { vm.deletePack(draft.id) },
                    color = ArcadeDanger,
                    modifier = Modifier.weight(1f),
                )
            }
        }
        Spacer(Modifier.height(Arcade.Gap))
    }
}
