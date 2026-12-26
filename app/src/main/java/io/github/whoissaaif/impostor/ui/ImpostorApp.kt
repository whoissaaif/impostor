package io.github.whoissaaif.impostor.ui

import androidx.activity.compose.BackHandler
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
import io.github.whoissaaif.impostor.ui.screens.LeaveScreen
import io.github.whoissaaif.impostor.ui.screens.MenuScreen
import io.github.whoissaaif.impostor.ui.screens.ResultScreen
import io.github.whoissaaif.impostor.ui.screens.RevealCardScreen
import io.github.whoissaaif.impostor.ui.screens.SavedGamesScreen
import io.github.whoissaaif.impostor.ui.screens.SettingsScreen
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
 * Above a round sits [Screen], which is everything that is not a round at all:
 * the menu, the new-game sheet and the category editor. Those are not phases,
 * for the same reason — `Phase` is the round's flow and nothing else — and they
 * live on the view model because neither is part of a round. So does the one
 * other piece of screen state, which card is currently face up during a reveal.
 *
 * Back is answered here too, by [backFrom], for the same reason: with no back
 * stack there is nothing for the system gesture to pop, so without an answer it
 * fell straight through to the launcher and backgrounded the app from every
 * screen. Deriving the answer from the same state the routing reads is what
 * keeps the gesture and the on-screen buttons from drifting apart.
 *
 * @param onExit what the menu's "Exit" does. The activity passes `finish()`;
 *   the default does nothing, so a preview or a test can leave it out.
 */
@Composable
fun ImpostorApp(vm: GameViewModel = viewModel(), onExit: () -> Unit = {}) {
    // The stored session is read asynchronously. Holding the ground colour for
    // that moment avoids showing default names and a zeroed scoreboard first.
    if (!vm.loaded) {
        Box(Modifier.fillMaxSize().background(ArcadeGround))
        return
    }

    // Registered before any routing, so every state below has an answer.
    // A null one means "we are at the front door": the handler goes inert and
    // the system does its usual thing, which is to leave the app.
    val back = backFrom(vm)
    BackHandler(enabled = back != null) { back?.invoke() }

    val state = vm.round
    if (state == null) {
        // Outside a round the route is a Screen, not a Phase. The editor is
        // checked first because it opens over whichever screen summoned it.
        val draft = vm.draft
        when {
            draft != null -> CategoryEditorScreen(vm, draft)
            else -> when (vm.screen) {
                Screen.Menu -> MenuScreen(vm, onExit)
                Screen.Continue -> SavedGamesScreen(vm)
                Screen.Settings -> SettingsScreen(vm)
                // A board is always open on this route; the fallback is only
                // here so that a bug cannot strand the table on a dead screen.
                Screen.NewGame -> vm.current?.let { SetupScreen(vm, it) } ?: MenuScreen(vm, onExit)
            }
        }
        return
    }

    // The home prompt replaces the round's screen rather than sitting over it:
    // a table mid-reveal should be in no doubt that the round is about to end.
    if (vm.leaving) {
        LeaveScreen(vm)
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

/**
 * What the back gesture means from wherever the app currently is.
 *
 * Null means nothing — the menu is the front door, and backing out of it should
 * leave the app rather than trap the person in it.
 *
 * The order matches the routing in [ImpostorApp] exactly, because the two are
 * answering the same question: the editor sits above every screen, the leave
 * prompt above every round, and an open card above the grid it came from.
 */
private fun backFrom(vm: GameViewModel): (() -> Unit)? = when {
    // The editor opens over whichever screen summoned it, so it closes first.
    vm.draft != null -> vm::closeEditor

    vm.round == null -> when (vm.screen) {
        // The front door. Let the system have it.
        Screen.Menu -> null
        Screen.Continue -> vm::openMenu
        // Returns wherever it was opened from, which is not always the menu.
        Screen.Settings -> vm::closeSettings
        Screen.NewGame -> vm::openMenu
    }

    // Already being asked whether to leave; back is the way out of the asking,
    // and the answer that changes nothing is the right one to pick.
    vm.leaving -> vm::keepPlaying

    // The round is over and its points are banked, so there is nothing to ask
    // about — the same thing this screen's own home button does.
    vm.round?.phase is Phase.Over -> vm::openMenu

    // An open card backs out to the grid rather than out of the round.
    vm.openCardId != null -> vm::closeCard

    // Mid-round. Back is a way out of the round, so it asks first — leaving by
    // gesture with no warning is how a table loses a deal by accident.
    else -> vm::askToLeave
}
