package io.github.whoissaaif.impostor.game

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

/**
 * The ruleset, verified without an emulator.
 *
 * Everything here is deterministic: [Random] is always seeded, and the states
 * that exercise win conditions are built with roles placed by hand rather than
 * dealt, so a test never depends on a shuffle landing a particular way.
 */
class RoundEngineTest {

    // ------------------------------------------------------------- fixtures

    // One per seat at the largest table the game allows. The sweep over
    // MIN_PLAYERS..MAX_PLAYERS indexes straight into this, so a list that is
    // short fails as an index error rather than as the thing under test.
    private val names = listOf(
        "Aisha", "Ben", "Carla", "Dan", "Eve", "Finn", "Gus", "Hana", "Ivan", "Jo",
        "Kemi", "Luca", "Mina", "Nils", "Omar", "Pia", "Quinn", "Rosa", "Sven", "Tara",
    )

    init {
        check(names.size >= GameSettings.MAX_PLAYERS) {
            "The roster fixture needs a name for every seat"
        }
    }

    private val word = SecretWord("Elephant", listOf("memory", "circus", "ivory"), "animals")

    private fun settings(
        players: Int = 6,
        impostors: Int = 2,
        laps: Int = 2,
        hints: Boolean = true,
        knowEachOther: Boolean = false,
    ) = GameSettings(
        playerNames = names.take(players),
        impostorCount = impostors,
        clueLaps = laps,
        hintsForImpostors = hints,
        impostorsKnowEachOther = knowEachOther,
        categories = setOf("animals"),
    )

    /** A state with roles and casualties placed exactly, bypassing the deal. */
    private fun stateWith(
        impostorIds: Set<Int>,
        deadIds: Set<Int> = emptySet(),
        players: Int = 6,
        phase: Phase = Phase.Discussion,
        tieAlreadyVoided: Boolean = false,
    ): RoundState {
        val roster = (0 until players).map { id ->
            Player(
                id = id,
                name = names[id],
                role = if (id in impostorIds) Role.IMPOSTOR else Role.INNOCENT,
                alive = id !in deadIds,
            )
        }
        return RoundState(
            settings = settings(players = players, impostors = impostorIds.size),
            secret = word,
            players = roster,
            phase = phase,
            tieAlreadyVoided = tieAlreadyVoided,
        )
    }

    /** Everyone alive votes for [suspectId]; used to drive a clean majority. */
    private fun everyoneVotes(state: RoundState, suspectId: Int): RoundState =
        state.alive.fold(state) { acc, voter ->
            val target = if (voter.id == suspectId) {
                acc.alive.first { it.id != suspectId }.id
            } else {
                suspectId
            }
            RoundEngine.castBallot(acc, voter.id, target)
        }

    // ---------------------------------------------------------------- deal

    @Test
    fun `deal assigns exactly the requested impostors and opens the reveal`() {
        val state = RoundEngine.deal(settings(players = 6, impostors = 2), word, Random(1))

        assertEquals(6, state.players.size)
        assertEquals(2, state.players.count { it.role == Role.IMPOSTOR })
        assertEquals(4, state.players.count { it.role == Role.INNOCENT })
        assertTrue(state.players.all { it.alive })
        assertTrue(state.phase is Phase.Reveal)
        assertEquals(emptySet<Int>(), (state.phase as Phase.Reveal).seenPlayerIds)
    }

    @Test
    fun `impostor role is spread evenly across seats`() {
        // Fisher-Yates must be uniform. A random sort comparator is not, and
        // leaves early seats more likely to keep their place: that bias would
        // show up here as one seat drifting far from the expected share.
        val deals = 6_000
        val random = Random(20261226)
        val perSeat = IntArray(6)

        repeat(deals) {
            val state = RoundEngine.deal(settings(players = 6, impostors = 1), word, random)
            perSeat[state.players.first { it.role == Role.IMPOSTOR }.id]++
        }

        val expected = deals / 6 // 1000
        perSeat.forEachIndexed { seat, count ->
            assertTrue(
                "Seat $seat drew the impostor $count times, expected about $expected",
                count in (expected - 120)..(expected + 120),
            )
        }
    }

    @Test
    fun `each impostor draws a hint from the word's own list`() {
        val state = RoundEngine.deal(settings(players = 6, impostors = 2), word, Random(7))
        val impostors = state.players.filter { it.role == Role.IMPOSTOR }

        assertEquals(2, state.impostorHints.size)
        impostors.forEach { impostor ->
            assertTrue(state.impostorHints.getValue(impostor.id) in word.hints)
        }
        // Innocents are never given a hint entry.
        state.players.filter { it.role == Role.INNOCENT }
            .forEach { assertFalse(state.impostorHints.containsKey(it.id)) }
    }

    @Test
    fun `hints are withheld when the table turned them off`() {
        val state = RoundEngine.deal(settings(hints = false), word, Random(3))
        assertTrue(state.impostorHints.isEmpty())
    }

    @Test(expected = IllegalArgumentException::class)
    fun `deal refuses more impostors than the cap allows`() {
        RoundEngine.deal(settings(players = 4, impostors = 2), word, Random(1))
    }

    @Test
    fun `settings validation catches the obvious mistakes`() {
        assertTrue(settings(players = 6, impostors = 2).validate().isEmpty())
        assertFalse(settings(players = 2, impostors = 1).validate().isEmpty())
        assertFalse(settings(players = 6, impostors = 3).validate().isEmpty())
        assertFalse(settings(laps = 0).validate().isEmpty())
        assertFalse(
            settings().copy(playerNames = listOf("Ann", "Ann", "Bob")).validate().isEmpty(),
        )
        assertFalse(settings().copy(categories = emptySet()).validate().isEmpty())
    }

    // -------------------------------------------------------------- reveal

    @Test
    fun `the clue lap opens only once every card has been seen`() {
        var state = RoundEngine.deal(settings(players = 3, impostors = 1), word, Random(5))

        state = RoundEngine.markSeen(state, 0, Random(5))
        assertTrue(state.phase is Phase.Reveal)
        state = RoundEngine.markSeen(state, 1, Random(5))
        assertTrue(state.phase is Phase.Reveal)
        state = RoundEngine.markSeen(state, 2, Random(5))

        val clue = state.phase as Phase.Clue
        assertEquals(1, clue.lap)
        assertFalse(clue.tieBreak)
    }

    // ------------------------------------------------------------ clue laps

    @Test
    fun `laps run out, then the table argues`() {
        val state = stateWith(impostorIds = setOf(0))
        var s = RoundEngine.startClueCycle(state, Random(11))
        assertEquals(1, (s.phase as Phase.Clue).lap)

        s = RoundEngine.endLap(s, Random(11))
        assertEquals(2, (s.phase as Phase.Clue).lap)

        // Lap 2 is the last, so it ends in the discussion.
        s = RoundEngine.endLap(s, Random(11))
        assertEquals(Phase.Discussion, s.phase)
    }

    @Test
    fun `a lap names a starter every time, so none opens in silence`() {
        val state = stateWith(impostorIds = setOf(0))
        var s = RoundEngine.startClueCycle(state, Random(7))
        repeat(2) {
            val clue = s.phase as? Phase.Clue ?: return@repeat
            assertTrue(clue.starterId in s.alive.map { it.id })
            s = RoundEngine.endLap(s, Random(7))
        }
    }

    @Test
    fun `the speaking order starts with whoever the app named`() {
        val state = stateWith(impostorIds = setOf(0))
        val s = RoundEngine.startClueCycle(state, Random(42))
        val starter = (s.phase as Phase.Clue).starterId

        assertEquals(starter, s.speakingOrder.first().id)
        assertEquals(s.alive.size, s.speakingOrder.size)
        assertEquals(s.alive.map { it.id }.toSet(), s.speakingOrder.map { it.id }.toSet())
    }

    @Test
    fun `eliminated players neither speak nor vote`() {
        val state = stateWith(impostorIds = setOf(0), deadIds = setOf(3))
        val s = RoundEngine.startClueCycle(state, Random(9))

        assertEquals(5, s.speakingOrder.size)
        assertFalse(s.speakingOrder.any { it.id == 3 })
        assertFalse(RoundEngine.eligibleSuspects(s, 0).any { it.id == 3 })
    }

    // ------------------------------------------------------------- balloting

    @Test
    fun `nobody may accuse themselves`() {
        val state = stateWith(impostorIds = setOf(0), phase = Phase.Vote())
        assertFalse(RoundEngine.eligibleSuspects(state, 2).any { it.id == 2 })

        val failed = runCatching { RoundEngine.castBallot(state, 2, 2) }
        assertTrue(failed.exceptionOrNull() is IllegalArgumentException)
    }

    @Test
    fun `the count stays shut until every ballot is in`() {
        var state = stateWith(impostorIds = setOf(0), phase = Phase.Vote())
        state = RoundEngine.castBallot(state, 0, 1)
        assertFalse(RoundEngine.voteComplete(state))

        val failed = runCatching { RoundEngine.closeVote(state) }
        assertTrue(failed.exceptionOrNull() is IllegalArgumentException)
    }

    @Test
    fun `a clear majority puts that player out and shows their role`() {
        val start = stateWith(impostorIds = setOf(2), phase = Phase.Vote())
        val state = RoundEngine.closeVote(everyoneVotes(start, suspectId = 2))

        val out = state.phase as Phase.Elimination
        assertEquals(2, out.playerId)
        assertTrue(out.wasImpostor)
        assertFalse(state.player(2).alive)
        assertEquals(5, state.alive.size)
        assertEquals(1, state.votesHeld)
    }

    // ------------------------------------------------------------------ ties

    @Test
    fun `the first tie is voided and the second loses the round`() {
        // Three players, one ballot each, all three different: a three-way tie.
        var state = stateWith(impostorIds = setOf(0), players = 3, phase = Phase.Vote())
        state = RoundEngine.castBallot(state, 0, 1)
        state = RoundEngine.castBallot(state, 1, 2)
        state = RoundEngine.castBallot(state, 2, 0)
        state = RoundEngine.closeVote(state)

        val voided = state.phase as Phase.TieVoided
        assertEquals(listOf(0, 1, 2), voided.tiedPlayerIds)
        assertTrue(state.tieAlreadyVoided)
        assertTrue(state.players.all { it.alive })

        // The tie-break lap, then a second deadlock.
        state = RoundEngine.startTieBreakLap(state, Random(2))
        val breakLap = state.phase
        assertTrue(breakLap is Phase.Clue && breakLap.tieBreak)
        state = RoundEngine.endLap(state, Random(2))
        assertTrue("A tie-break lap rejoins at the vote", state.phase is Phase.Vote)

        state = RoundEngine.castBallot(state, 0, 1)
        state = RoundEngine.castBallot(state, 1, 2)
        state = RoundEngine.castBallot(state, 2, 0)
        state = RoundEngine.closeVote(state)

        val over = state.phase as Phase.Over
        assertEquals(Winner.IMPOSTORS, over.winner)
        assertEquals(EndReason.SECOND_TIE, over.reason)
        assertEquals(2, state.votesHeld)
    }

    @Test
    fun `a voided tie is remembered for the whole round, not just that vote`() {
        // Tie, then a clean elimination, then a tie again: the second tie must
        // still end the round. Scoping the flag per vote would let a table stall.
        var state = stateWith(impostorIds = setOf(0), phase = Phase.Vote())
        state = RoundEngine.castBallot(state, 0, 1)
        state = RoundEngine.castBallot(state, 1, 0)
        state = RoundEngine.castBallot(state, 2, 3)
        state = RoundEngine.castBallot(state, 3, 2)
        state = RoundEngine.castBallot(state, 4, 5)
        state = RoundEngine.castBallot(state, 5, 4)
        state = RoundEngine.closeVote(state)
        assertTrue(state.phase is Phase.TieVoided)
        assertTrue(state.tieAlreadyVoided)

        // A clean vote in between.
        state = state.copy(phase = Phase.Vote())
        state = RoundEngine.closeVote(everyoneVotes(state, suspectId = 5))
        assertTrue(state.phase is Phase.Elimination)
        assertTrue("The flag survives an elimination", state.tieAlreadyVoided)

        // Deadlock again among the five left. Five ballots can only tie as
        // two-two-one: one vote each would just hand it to whoever led.
        state = state.copy(phase = Phase.Vote())
        state = RoundEngine.castBallot(state, 0, 2)
        state = RoundEngine.castBallot(state, 1, 2)
        state = RoundEngine.castBallot(state, 2, 3)
        state = RoundEngine.castBallot(state, 3, 4)
        state = RoundEngine.castBallot(state, 4, 3)
        state = RoundEngine.closeVote(state)

        assertEquals(EndReason.SECOND_TIE, (state.phase as Phase.Over).reason)
    }

    // ------------------------------------------------------------ resolution

    @Test
    fun `catching the last impostor opens the final guess`() {
        val state = stateWith(
            impostorIds = setOf(4),
            deadIds = setOf(4),
            phase = Phase.Elimination(4, wasImpostor = true, tally = mapOf(4 to 5)),
        )
        assertTrue(state.allImpostorsCaught)

        val next = RoundEngine.resolveElimination(state, Random(1))
        assertEquals(Phase.FinalGuess, next.phase)
    }

    @Test
    fun `levelling the counts hands it to the impostors`() {
        // Six players, two impostors, two innocents voted out: 2 against 2.
        val state = stateWith(
            impostorIds = setOf(0, 1),
            deadIds = setOf(2, 3),
            phase = Phase.Elimination(3, wasImpostor = false, tally = mapOf(3 to 3)),
        )
        assertEquals(2, state.aliveImpostors)
        assertEquals(2, state.aliveInnocents)
        assertTrue(state.impostorsAtParity)

        val over = RoundEngine.resolveElimination(state, Random(1)).phase as Phase.Over
        assertEquals(Winner.IMPOSTORS, over.winner)
        assertEquals(EndReason.IMPOSTORS_REACHED_PARITY, over.reason)
    }

    @Test
    fun `an inconclusive elimination starts a fresh clue cycle at lap one`() {
        val state = stateWith(
            impostorIds = setOf(0, 1),
            deadIds = setOf(2),
            phase = Phase.Elimination(2, wasImpostor = false, tally = mapOf(2 to 4)),
        )
        val next = RoundEngine.resolveElimination(state, Random(13))

        val clue = next.phase as Phase.Clue
        assertEquals(1, clue.lap)
        assertFalse(clue.tieBreak)
        assertTrue(next.alive.none { it.id == 2 })
    }

    @Test
    fun `the two win conditions can never both hold under the impostor cap`() {
        // All-caught is checked first so it wins any race. With the cap in place
        // the race cannot actually happen, and this pins that down: emptying the
        // impostor team always leaves at least one innocent standing.
        for (players in GameSettings.MIN_PLAYERS..GameSettings.MAX_PLAYERS) {
            val cap = settings(players = players, impostors = 1).maxImpostors
            for (impostors in 1..cap) {
                val ids = (0 until impostors).toSet()
                val state = stateWith(
                    impostorIds = ids,
                    deadIds = ids,
                    players = players,
                    phase = Phase.Elimination(0, wasImpostor = true, tally = emptyMap()),
                )
                assertTrue("$players players", state.allImpostorsCaught)
                assertFalse("$players players", state.impostorsAtParity)
            }
        }
    }

    @Test
    fun `wrong votes remaining is what the parity meter shows`() {
        // Four innocents against one impostor: three more mistakes reaches 1-1.
        val state = stateWith(impostorIds = setOf(0, 1), deadIds = setOf(1))
        assertEquals(4, state.aliveInnocents)
        assertEquals(1, state.aliveImpostors)
        assertEquals(3, state.wrongVotesRemaining)
    }

    // ---------------------------------------------------------- final guess

    @Test
    fun `naming the word steals the round back`() {
        val caught = stateWith(
            impostorIds = setOf(5),
            deadIds = setOf(5),
            phase = Phase.FinalGuess,
        )
        val over = RoundEngine.submitGuess(caught, "  elephant ").phase as Phase.Over

        assertEquals(Winner.IMPOSTORS, over.winner)
        assertEquals(EndReason.IMPOSTORS_GUESSED_WORD, over.reason)
        assertEquals("elephant", over.guess)
    }

    @Test
    fun `missing the word loses it`() {
        val caught = stateWith(
            impostorIds = setOf(5),
            deadIds = setOf(5),
            phase = Phase.FinalGuess,
        )
        val over = RoundEngine.submitGuess(caught, "Zebra").phase as Phase.Over

        assertEquals(Winner.INNOCENTS, over.winner)
        assertEquals(EndReason.ALL_IMPOSTORS_CAUGHT, over.reason)
        assertEquals("Zebra", over.guess)
    }

    // --------------------------------------------------------------- scoring

    @Test
    fun `points go to the whole winning side and are weighted by role`() {
        val base = stateWith(impostorIds = setOf(0, 1), deadIds = setOf(0, 1, 2))

        val innocentWin = base.copy(
            phase = Phase.Over(Winner.INNOCENTS, EndReason.ALL_IMPOSTORS_CAUGHT, "Zebra"),
        )
        val forInnocents = RoundEngine.awardPoints(innocentWin)
        assertEquals(0, forInnocents.getValue(0))
        assertEquals(0, forInnocents.getValue(1))
        // Eliminated innocent 2 still scores: the side won, not the survivors.
        assertEquals(RoundEngine.INNOCENT_WIN_POINTS, forInnocents.getValue(2))
        assertEquals(RoundEngine.INNOCENT_WIN_POINTS, forInnocents.getValue(5))

        val impostorWin = base.copy(
            phase = Phase.Over(Winner.IMPOSTORS, EndReason.IMPOSTORS_REACHED_PARITY),
        )
        val forImpostors = RoundEngine.awardPoints(impostorWin)
        assertEquals(RoundEngine.IMPOSTOR_WIN_POINTS, forImpostors.getValue(0))
        assertEquals(RoundEngine.IMPOSTOR_WIN_POINTS, forImpostors.getValue(1))
        assertEquals(0, forImpostors.getValue(2))
        assertTrue(RoundEngine.IMPOSTOR_WIN_POINTS > RoundEngine.INNOCENT_WIN_POINTS)
    }

    // ------------------------------------------------------- what a card shows

    @Test
    fun `an impostor is never handed the word, and partners only when allowed`() {
        val blind = stateWith(impostorIds = setOf(1, 4), phase = Phase.Reveal(emptySet()))
        assertEquals("Elephant", blind.wordFor(0))
        assertNull(blind.wordFor(1))
        assertEquals(emptyList<String>(), blind.partnersFor(1))

        val paired = blind.copy(
            settings = blind.settings.copy(impostorsKnowEachOther = true),
        )
        assertEquals(listOf("Eve"), paired.partnersFor(1))
        assertEquals(listOf("Ben"), paired.partnersFor(4))
        assertEquals(emptyList<String>(), paired.partnersFor(0))
    }
}
