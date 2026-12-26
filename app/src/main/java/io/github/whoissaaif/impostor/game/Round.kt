package io.github.whoissaaif.impostor.game

/**
 * Where a round currently is. One class per screen in the flow diagram.
 *
 * Note the two loops: [TieVoided] rejoins at [Vote], while an elimination that
 * does not end the round rejoins at [Clue]. They are different lengths and both
 * land on the vote.
 */
sealed interface Phase {

    /** Cards face down. Each player taps their own and passes the phone on. */
    data class Reveal(val seenPlayerIds: Set<Int>) : Phase

    /**
     * One word each, spoken aloud, for as long as the lap timer runs.
     *
     * The app conducts and records nothing, because the clues are never typed.
     * It does not even track whose turn it is: a lap is timed as a whole and
     * the table passes the phone among themselves, so the only thing the app
     * has to say is who begins.
     *
     * @param lap 1-based, counts up to [GameSettings.clueLaps]. A tie-break lap
     *   keeps the lap it interrupted and sets [tieBreak] instead, so it never
     *   inflates the count shown to the table.
     * @param starterId who is told to speak first. Somebody has to begin, and
     *   naming them is what stops a lap opening in silence.
     */
    data class Clue(
        val lap: Int,
        val starterId: Int,
        val tieBreak: Boolean = false,
    ) : Phase

    /** Free argument, with the optional countdown. */
    data object Discussion : Phase

    /** @param ballots voter id to suspect id. Complete once every living player has voted. */
    data class Vote(val ballots: Map<Int, Int> = emptyMap()) : Phase

    /** The first deadlock of the round. Nobody out; a tie-break lap follows. */
    data class TieVoided(val tiedPlayerIds: List<Int>, val tally: Map<Int, Int>) : Phase

    /** Somebody is out and their role has been shown to the table. */
    data class Elimination(
        val playerId: Int,
        val wasImpostor: Boolean,
        val tally: Map<Int, Int>,
    ) : Phase

    /** Every impostor is out. They confer and get one shot at the word. */
    data object FinalGuess : Phase

    /** @param guess what the impostors said, when the round got that far. */
    data class Over(
        val winner: Winner,
        val reason: EndReason,
        val guess: String? = null,
    ) : Phase
}

/**
 * An immutable snapshot of one round. Every transition in [RoundEngine] returns
 * a new instance, which is what lets Compose diff it and what lets the tests
 * assert on it without a harness.
 */
data class RoundState(
    val settings: GameSettings,
    val secret: SecretWord,
    val players: List<Player>,
    val phase: Phase,
    /** Impostor id to the single hint that player was shown. Empty when hints are off. */
    val impostorHints: Map<Int, String> = emptyMap(),
    /**
     * Round-scoped, deliberately not vote-scoped. Resetting this per vote would
     * let a table stall for ever by tying once in every cycle.
     */
    val tieAlreadyVoided: Boolean = false,
    val votesHeld: Int = 0,
) {
    val alive: List<Player> get() = players.filter { it.alive }

    val aliveInnocents: Int get() = alive.count { it.role == Role.INNOCENT }

    val aliveImpostors: Int get() = alive.count { it.role == Role.IMPOSTOR }

    val impostors: List<Player> get() = players.filter { it.role == Role.IMPOSTOR }

    /** Innocents' win condition. Checked before [impostorsAtParity]. */
    val allImpostorsCaught: Boolean get() = aliveImpostors == 0

    /**
     * Impostors' win condition: they can no longer be outvoted.
     *
     * Guarded by [GameSettings.maxImpostors], a freshly dealt round can never
     * satisfy this, and it cannot be true at the same time as
     * [allImpostorsCaught] — zero impostors would need zero innocents too, and
     * the last elimination always leaves at least one innocent standing.
     */
    val impostorsAtParity: Boolean get() = aliveImpostors > 0 && aliveImpostors >= aliveInnocents

    /**
     * How many innocents the table can still lose before the impostors take it.
     * This is what the parity meter on the elimination screen displays.
     */
    val wrongVotesRemaining: Int get() =
        if (aliveImpostors == 0) 0 else (aliveInnocents - aliveImpostors)

    /**
     * Living players in turn order, starting from whoever the app named.
     *
     * A suggestion, not a schedule: the app does not track whose turn it is, so
     * this is the order the table is shown and nothing checks that they keep to
     * it. It still has to be derived rather than stored, because a round that
     * eliminates somebody changes who is in it.
     */
    val speakingOrder: List<Player>
        get() {
            val clue = phase as? Phase.Clue ?: return alive
            val living = alive
            val start = living.indexOfFirst { it.id == clue.starterId }.coerceAtLeast(0)
            return List(living.size) { living[(start + it) % living.size] }
        }

    fun player(id: Int): Player = players.first { it.id == id }

    /**
     * What one player should see on their card.
     *
     * @return the secret word for an innocent; null for an impostor, who is
     *   shown [impostorHints] and, when the table allowed it, their partners.
     */
    fun wordFor(playerId: Int): String? =
        if (player(playerId).role == Role.INNOCENT) secret.word else null

    /** Partner names an impostor may be shown, empty unless the table allowed it. */
    fun partnersFor(playerId: Int): List<String> =
        if (!settings.impostorsKnowEachOther || player(playerId).role != Role.IMPOSTOR) {
            emptyList()
        } else {
            impostors.filter { it.id != playerId }.map { it.name }
        }
}
