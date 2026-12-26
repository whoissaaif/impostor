package io.github.whoissaaif.impostor.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.whoissaaif.impostor.game.Phase
import io.github.whoissaaif.impostor.ui.screens.CardGridScreen
import io.github.whoissaaif.impostor.ui.screens.CategoryEditorScreen
import io.github.whoissaaif.impostor.ui.screens.ClueLapScreen
import io.github.whoissaaif.impostor.ui.screens.DiscussionScreen
import io.github.whoissaaif.impostor.ui.screens.EliminationScreen
import io.github.whoissaaif.impostor.ui.screens.FinalGuessScreen
import io.github.whoissaaif.impostor.ui.screens.ResultScreen
import io.github.whoissaaif.impostor.ui.screens.RevealCardScreen
import io.github.whoissaaif.impostor.ui.screens.SetupScreen
import io.github.whoissaaif.impostor.ui.screens.TieVoidedScreen
import io.github.whoissaaif.impostor.ui.screens.VoteScreen
import io.github.whoissaaif.impostor.ui.theme.ArcadeGround

/**
 * The whole app.
 *
 * There is no navigation graph and no back stack, because [Phase] already is the
 * navigation state: the round's own phase decides which screen is up. Kotlin's
 * exhaustiveness check on the sealed interface then guarantees every reachable
 * game state has a screen — forgetting one is a compile error rather than a
 * blank page at the table.
 *
 * Two pieces of screen state are not phases: which card is currently face up
 * during the reveal, and whether the category editor is open. Both live on the
 * view model, because neither is part of a round.
 */
@Composable
fun ImpostorApp(vm: GameViewModel = viewModel()) {
    // The stored session is read asynchronously. Holding the ground colour for
    // that moment avoids showing default names and a zeroed scoreboard first.
    if (!vm.loaded) {
        Box(Modifier.fillMaxSize().background(ArcadeGround))
        return
    }

    val state = vm.round
    if (state == null) {
        // The category editor is the one screen outside the round, so it is the
        // one route that is not a Phase. Everything past here is.
        val draft = vm.draft
        if (draft == null) SetupScreen(vm) else CategoryEditorScreen(vm, draft)
        return
    }

    when (val phase = state.phase) {
        is Phase.Reveal -> {
            val open = vm.openCardId
            if (open == null) {
                CardGridScreen(vm, state, phase)
            } else {
                RevealCardScreen(vm, state, open)
            }
        }
        is Phase.Clue -> ClueLapScreen(vm, state, phase)
        Phase.Discussion -> DiscussionScreen(vm, state)
        is Phase.Vote -> VoteScreen(vm, state, phase)
        is Phase.TieVoided -> TieVoidedScreen(vm, state, phase)
        is Phase.Elimination -> EliminationScreen(vm, state, phase)
        Phase.FinalGuess -> FinalGuessScreen(vm, state)
        is Phase.Over -> ResultScreen(vm, state, phase)
    }
}
