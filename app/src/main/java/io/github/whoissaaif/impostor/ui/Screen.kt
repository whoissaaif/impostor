package io.github.whoissaaif.impostor.ui

import io.github.whoissaaif.impostor.game.Phase

/**
 * Where the app is when no round is in progress.
 *
 * Deliberately *not* a [Phase]. `Phase` is the round's own flow and nothing
 * else, which is the one invariant that makes the sealed interface worth having:
 * every case is a screen, and a reachable round state without one is a compile
 * error. A menu, a settings sheet and a list of saved games are not round
 * states, so they sit beside `Phase` rather than inside it — the same place the
 * category editor already lives.
 *
 * The app opens on [Menu]. Nothing here is persisted: a round is never written
 * to storage, so a cold start always has somewhere sensible to land.
 */
enum class Screen {
    /** The front door. New game, continue, settings, exit. */
    Menu,

    /** Name the game and the table, then deal. Reached from "New game". */
    NewGame,

    /** The list of saved boards. Reached from "Continue game". */
    Continue,

    /** The table's house rules, which every board shares. */
    Settings,
}
