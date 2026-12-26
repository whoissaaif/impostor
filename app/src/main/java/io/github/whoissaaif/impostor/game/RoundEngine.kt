package io.github.whoissaaif.impostor.game

import kotlin.random.Random

/**
 * Every rule of the game, as pure functions over an immutable [RoundState].
 *
 * Nothing here touches Android, Compose, storage or the clock, so the whole
 * ruleset is verifiable with plain JVM unit tests and transliterates directly
 * into the TypeScript build.
 *
 * [Random] is a parameter rather than a global so tests can seed it.
 */
object RoundEngine {

    const val INNOCENT_WIN_POINTS = 1

    /** Worth more because the role is harder; see the scoring note in the design. */
    const val IMPOSTOR_WIN_POINTS = 3

    // ---------------------------------------------------------------- dealing

    /**
     * Shuffle roles and open the reveal.
     *
     * Uses Fisher-Yates. The obvious-looking `sort { random() - 0.5 }` is NOT
     * equivalent: a random comparator does not produce a uniform permutation,
     * and on small arrays it leaves early seats more likely to keep their place.
     * In a deduction game that is a fairness defect, not a nicety.
     */
    fun deal(settings: GameSettings, secret: SecretWord, random: Random = Random): RoundState {
        val problems = settings.validate()
        require(problems.isEmpty()) { "Unplayable settings: ${problems.joinToString("; ")}" }

        val seats = MutableList(settings.playerCount) { it }
        for (i in seats.lastIndex downTo 1) {
            val j = random.nextInt(i + 1)
            val held = seats[i]
            seats[i] = seats[j]
            seats[j] = held
        }
        val impostorSeats = seats.take(settings.impostorCount).toSet()

        val players = settings.playerNames.mapIndexed { seat, name ->
            Player(
                id = seat,
                name = name,
                role = if (seat in impostorSeats) Role.IMPOSTOR else Role.INNOCENT,
            )
        }

        // Each impostor draws their own hint independently, so two impostors
        // cannot recognise each other by comparing hints.
        val hints =
            if (settings.hintsForImpostors && secret.hints.isNotEmpty()) {
                players.filter { it.role == Role.IMPOSTOR }
                    .associate { it.id to secret.hints[random.nextInt(secret.hints.size)] }
            } else {
                emptyMap()
            }

        return RoundState(
            settings = settings,
            secret = secret,
            players = players,
            phase = Phase.Reveal(emptySet()),
            impostorHints = hints,
        )
    }

    // --------------------------------------------------------------- revealing

    /** Marks one card as seen, and opens the first clue lap once all are. */
    fun markSeen(state: RoundState, playerId: Int, random: Random = Random): RoundState {
        val reveal = requirePhase<Phase.Reveal>(state)
        val seen = reveal.seenPlayerIds + playerId
        return if (seen.size == state.players.size) {
            startClueCycle(state, random)
        } else {
            state.copy(phase = Phase.Reveal(seen))
        }
    }

    // ------------------------------------------------------------- clue laps

    /** Opens lap 1 of a fresh cycle: every vote in this game is preceded by one. */
    fun startClueCycle(state: RoundState, random: Random = Random): RoundState =
        state.copy(
            phase = Phase.Clue(
                lap = 1,
                starterId = randomStarter(state, random),
                tieBreak = false,
            ),
        )

    /**
     * Opens the single extra lap that breaks a deadlock. It keeps the lap number
     * it interrupted and is flagged instead, so the table is never told it is on
     * "lap 3 of 2", and it rejoins at the vote rather than the discussion.
     */
    fun startTieBreakLap(state: RoundState, random: Random = Random): RoundState {
        requirePhase<Phase.TieVoided>(state)
        return state.copy(
            phase = Phase.Clue(
                lap = state.settings.clueLaps,
                starterId = randomStarter(state, random),
                tieBreak = true,
            ),
        )
    }

    /**
     * Closes a clue lap, either because its timer ran out or because the table
     * said everybody had spoken.
     *
     * This replaced `advanceSpeaker`, which moved one seat at a time and was
     * the only thing that ended a lap. The per-turn step is gone with the
     * button that drove it; what is left is the tail that decides where a
     * finished lap goes — the next lap, the discussion, or straight back to the
     * vote if it was a tie-break lap.
     */
    fun endLap(state: RoundState, random: Random = Random): RoundState {
        val clue = requirePhase<Phase.Clue>(state)
        return when {
            clue.tieBreak -> state.copy(phase = Phase.Vote())
            clue.lap < state.settings.clueLaps -> state.copy(
                phase = Phase.Clue(
                    lap = clue.lap + 1,
                    starterId = randomStarter(state, random),
                    tieBreak = false,
                ),
            )
            else -> state.copy(phase = Phase.Discussion)
        }
    }

    // ----------------------------------------------------------------- voting

    fun openVote(state: RoundState): RoundState {
        requirePhase<Phase.Discussion>(state)
        return state.copy(phase = Phase.Vote())
    }

    /** Who [voterId] may accuse: the living, minus themselves. */
    fun eligibleSuspects(state: RoundState, voterId: Int): List<Player> =
        state.alive.filter { it.id != voterId }

    fun castBallot(state: RoundState, voterId: Int, suspectId: Int): RoundState {
        val vote = requirePhase<Phase.Vote>(state)
        require(state.player(voterId).alive) { "Eliminated players hold no ballot" }
        require(state.player(suspectId).alive) { "Cannot accuse someone already out" }
        require(voterId != suspectId) { "Cannot vote for yourself" }
        return state.copy(phase = vote.copy(ballots = vote.ballots + (voterId to suspectId)))
    }

    fun voteComplete(state: RoundState): Boolean {
        val vote = state.phase as? Phase.Vote ?: return false
        return vote.ballots.size == state.alive.size
    }

    /**
     * Counts the ballots.
     *
     * A tie voids the vote the first time and ends the round in the impostors'
     * favour the second; otherwise the leader is out and their role is shown.
     */
    fun closeVote(state: RoundState): RoundState {
        val vote = requirePhase<Phase.Vote>(state)
        require(voteComplete(state)) {
            "Only ${vote.ballots.size} of ${state.alive.size} ballots are in"
        }

        val tally = vote.ballots.values.groupingBy { it }.eachCount()
        val most = tally.values.max()
        val leaders = tally.filterValues { it == most }.keys.sorted()
        val held = state.votesHeld + 1

        if (leaders.size > 1) {
            return if (state.tieAlreadyVoided) {
                state.copy(
                    phase = Phase.Over(Winner.IMPOSTORS, EndReason.SECOND_TIE),
                    votesHeld = held,
                )
            } else {
                state.copy(
                    phase = Phase.TieVoided(leaders, tally),
                    tieAlreadyVoided = true,
                    votesHeld = held,
                )
            }
        }

        val outId = leaders.single()
        return state.copy(
            players = state.players.map { if (it.id == outId) it.copy(alive = false) else it },
            phase = Phase.Elimination(
                playerId = outId,
                wasImpostor = state.player(outId).role == Role.IMPOSTOR,
                tally = tally,
            ),
            votesHeld = held,
        )
    }

    // ------------------------------------------------------------- resolution

    /**
     * The two win checks, in the order that matters.
     *
     * All-impostors-caught is tested first so that it always wins a race with
     * parity. Under [GameSettings.maxImpostors] the two cannot actually both
     * hold, but the ordering is free and keeps the rule safe if the impostor cap
     * is ever loosened.
     */
    fun resolveElimination(state: RoundState, random: Random = Random): RoundState {
        requirePhase<Phase.Elimination>(state)
        return when {
            state.allImpostorsCaught -> state.copy(phase = Phase.FinalGuess)
            state.impostorsAtParity -> state.copy(
                phase = Phase.Over(Winner.IMPOSTORS, EndReason.IMPOSTORS_REACHED_PARITY),
            )
            else -> startClueCycle(state, random)
        }
    }

    /** The impostors' one shot, once every one of them is out. */
    fun submitGuess(state: RoundState, guess: String): RoundState {
        requirePhase<Phase.FinalGuess>(state)
        val said = guess.trim()
        val right = said.equals(state.secret.word.trim(), ignoreCase = true)
        return state.copy(
            phase = Phase.Over(
                winner = if (right) Winner.IMPOSTORS else Winner.INNOCENTS,
                reason = if (right) EndReason.IMPOSTORS_GUESSED_WORD else EndReason.ALL_IMPOSTORS_CAUGHT,
                guess = said,
            ),
        )
    }

    // ---------------------------------------------------------------- scoring

    /**
     * Points gained this round, by player id. Zero for everyone on the losing
     * side, including players eliminated along the way: the side won, not the
     * survivors.
     */
    fun awardPoints(state: RoundState): Map<Int, Int> {
        val over = requirePhase<Phase.Over>(state)
        return state.players.associate { player ->
            player.id to when {
                over.winner == Winner.INNOCENTS && player.role == Role.INNOCENT -> INNOCENT_WIN_POINTS
                over.winner == Winner.IMPOSTORS && player.role == Role.IMPOSTOR -> IMPOSTOR_WIN_POINTS
                else -> 0
            }
        }
    }

    // ---------------------------------------------------------------- helpers

    private fun randomStarter(state: RoundState, random: Random): Int {
        val living = state.alive
        return living[random.nextInt(living.size)].id
    }

    private inline fun <reified T : Phase> requirePhase(state: RoundState): T =
        state.phase as? T
            ?: error("Expected ${T::class.simpleName} but the round is in ${state.phase::class.simpleName}")
}
