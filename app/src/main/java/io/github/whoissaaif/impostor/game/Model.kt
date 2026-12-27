package io.github.whoissaaif.impostor.game

/** Which side a player is on. Fixed when the round is dealt, never changes. */
enum class Role { INNOCENT, IMPOSTOR }

/** Who took a finished round. */
enum class Winner { INNOCENTS, IMPOSTORS }

/**
 * Why a round ended. Kept separately from [Winner] so the result screen can
 * explain itself without re-deriving anything.
 */
enum class EndReason {
    /** Every impostor was voted out and their final guess missed. */
    ALL_IMPOSTORS_CAUGHT,

    /** Caught, but they named the secret word and stole it. */
    IMPOSTORS_GUESSED_WORD,

    /** The table voted out so many innocents that the counts went level. */
    IMPOSTORS_REACHED_PARITY,

    /** The table deadlocked twice in one round. */
    SECOND_TIE,
}

data class Player(
    val id: Int,
    val name: String,
    val role: Role,
    val alive: Boolean = true,
)

/** One entry from a word pack: the secret, plus hints an impostor may be shown. */
data class SecretWord(
    val word: String,
    val hints: List<String>,
    val category: String,
)

/**
 * Everything chosen before a deal: the table from the game, the rest from the
 * house rules. Settings outlive a round: the same instance is reused when the
 * table plays again.
 *
 * [lapTimerSeconds] is not optional, because nothing else ends a clue lap. The
 * discussion timer still is.
 */
data class GameSettings(
    val playerNames: List<String>,
    val impostorCount: Int = 1,
    val clueLaps: Int = 2,
    val hintsForImpostors: Boolean = true,
    val impostorsKnowEachOther: Boolean = false,
    val lapTimerSeconds: Int = DEFAULT_LAP_TIMER,
    val discussionTimerSeconds: Int? = null,
    val categories: Set<String> = setOf("animals", "food", "objects"),
) {
    val playerCount: Int get() = playerNames.size

    /**
     * The most impostors this table can take.
     *
     * The divide-by-three cap is load-bearing, not cosmetic: it guarantees
     * innocents start at least twice the impostors, so a freshly dealt round
     * can never already satisfy [RoundState.impostorsAtParity].
     */
    val maxImpostors: Int get() = maxOf(1, playerCount / PLAYERS_PER_IMPOSTOR)

    /** Human-readable problems, empty when the settings are playable. */
    fun validate(): List<String> = buildList {
        if (playerCount < MIN_PLAYERS) add("Needs at least $MIN_PLAYERS players")
        if (playerCount > MAX_PLAYERS) add("Takes at most $MAX_PLAYERS players")
        if (playerNames.any { it.isBlank() }) add("Every player needs a name")
        if (playerNames.distinct().size != playerNames.size) add("Two players share a name")
        if (impostorCount < 1) add("Needs at least one impostor")
        if (impostorCount > maxImpostors) {
            add("At most $maxImpostors impostor(s) with $playerCount players")
        }
        if (clueLaps !in MIN_LAPS..MAX_LAPS) add("Clue laps must be $MIN_LAPS to $MAX_LAPS")
        if (categories.isEmpty()) add("Pick at least one category")
        if (lapTimerSeconds !in LAP_TIMER_CHOICES) add("Pick a lap length")
        discussionTimerSeconds?.let { if (it !in 15..600) add("Discussion timer must be 15 to 600 seconds") }
    }

    companion object {
        const val MIN_PLAYERS = 3

        /**
         * Twenty, not ten.
         *
         * The number itself is cheap; what it costs is elsewhere, and all of
         * it is handled rather than left to be discovered at a table of 20:
         * the parity meter now wraps instead of running off the screen, and
         * there is a 15-minute lap, because the longest lap on offer used to
         * leave a table of 20 thirty seconds a head to say one word in.
         *
         * [PLAYERS_PER_IMPOSTOR] is deliberately unchanged, so 20 players may
         * take up to six impostors. That is the same ratio the game has always
         * had, and it is the ratio — not the count — that the parity guarantee
         * rests on.
         */
        const val MAX_PLAYERS = 20

        /** One impostor allowed per this many players. See [maxImpostors]. */
        const val PLAYERS_PER_IMPOSTOR = 3
        const val MIN_LAPS = 1
        const val MAX_LAPS = 3

        /**
         * How long a clue lap runs, in seconds: three, five or ten minutes.
         *
         * A lap is timed as a whole rather than per speaker. Timing each turn
         * meant a countdown restarting under whoever happened to be talking,
         * which reads as pressure on that player rather than pace for the
         * table, and it needed the app to know whose turn it was.
         */
        val LAP_TIMER_CHOICES = listOf(180, 300, 600, 900)
        const val DEFAULT_LAP_TIMER = 300
    }
}
