package io.github.whoissaaif.impostor.data

import io.github.whoissaaif.impostor.game.CustomPacks
import io.github.whoissaaif.impostor.game.SecretWord
import io.github.whoissaaif.impostor.game.WordPack
import io.github.whoissaaif.impostor.game.WordPacks
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Covers the repair pass, which is the one place stored data becomes trusted
 * data.
 *
 * It matters more now than it did: before custom categories the worst a damaged
 * snapshot could do was cost a setting. A pack read straight off disk would be
 * dealt, so a hint that gives the word away has to be stopped here or not at all.
 */
class SessionSnapshotTest {

    private val words = listOf(
        StoredWord("Trampoline", listOf("garden", "spring", "flip")),
        StoredWord("Karaoke", listOf("courage", "microphone", "Tuesday")),
        StoredWord("Sunburn", listOf("regret", "peeling", "factor")),
    )

    private val pack = StoredPack(id = "custom:holiday", name = "Holiday", words = words)

    @Test
    fun `a stored pack survives a round trip through the game types`() {
        val round = StoredPack.of(pack.toPack())
        assertEquals(pack, round)
        assertTrue(pack.toPack().words.all { it.category == "custom:holiday" })
    }

    @Test
    fun `repair keeps a good pack and the selection naming it`() {
        val repaired = SessionSnapshot(
            rules = HouseRules(categories = listOf("animals", "custom:holiday")),
            customPacks = listOf(pack),
        ).repaired()

        assertEquals(listOf(pack), repaired.customPacks)
        assertEquals(listOf("animals", "custom:holiday"), repaired.rules.categories)
        assertEquals(
            setOf("animals", "custom:holiday"),
            repaired.rules.settingsFor(SavedGame()).categories,
        )
    }

    @Test
    fun `repair drops a pack it cannot deal safely, and its selection with it`() {
        val tooThin = StoredPack(id = "custom:thin", name = "Thin", words = words.take(2))
        val repaired = SessionSnapshot(
            rules = HouseRules(categories = listOf("custom:thin")),
            customPacks = listOf(tooThin),
        ).repaired()

        assertTrue(repaired.customPacks.isEmpty())
        // Nothing selectable is left, so the shipped categories come back rather
        // than leaving a table with a deal button that cannot deal.
        assertEquals(WordPacks.categories, repaired.rules.categories)
    }

    @Test
    fun `repair drops the bad words out of an otherwise good pack`() {
        val mixed = pack.copy(
            words = words + listOf(
                StoredWord("Sun", listOf("sunshine", "warm", "sky")),
                StoredWord("Karaoke", listOf("another", "duplicate", "entry")),
                StoredWord("Nohints", listOf("only", "two")),
            ),
        )
        val repaired = SessionSnapshot(
            rules = HouseRules(categories = listOf("custom:holiday")),
            customPacks = listOf(mixed),
        ).repaired()

        val kept = repaired.customPacks.single()
        assertEquals(3, kept.words.size)
        assertFalse(kept.words.any { it.word == "Sun" })
        assertFalse(kept.words.any { it.word == "Nohints" })
        assertEquals(1, kept.words.count { it.word == "Karaoke" })
    }

    @Test
    fun `repair cannot leave two packs sharing an id`() {
        val clash = pack.copy(name = "Holiday again")
        val repaired = SessionSnapshot(customPacks = listOf(pack, clash)).repaired()
        assertEquals(1, repaired.customPacks.size)
        assertEquals("Holiday", repaired.customPacks.single().name)
    }

    @Test
    fun `an unknown category is still dropped, custom or not`() {
        val repaired = SessionSnapshot(
            rules = HouseRules(categories = listOf("sandwiches", "custom:gone", "food")),
            customPacks = emptyList(),
        ).repaired()
        assertEquals(listOf("food"), repaired.rules.categories)
    }

    @Test
    fun `a snapshot carries the packs back out for the draw`() {
        val settings = SessionSnapshot(customPacks = listOf(pack)).repaired()
        val packs: List<WordPack> = settings.packs()
        assertEquals(1, packs.size)
        assertEquals(emptyList<String>(), CustomPacks.validate(packs.single()))
        assertEquals(
            3,
            WordPacks.pool(setOf("custom:holiday"), custom = packs).size,
        )
    }

    @Test
    fun `a snapshot keeps the packs it was handed`() {
        val built = SessionSnapshot(
            rules = HouseRules(categories = listOf("custom:holiday")),
            games = listOf(SavedGame(id = "g1", name = "Friday", scores = mapOf("Aisha" to 3))),
            customPacks = listOf(pack),
        )
        assertEquals(listOf(pack), built.customPacks)
        assertEquals(
            listOf(SecretWord("Trampoline", listOf("garden", "spring", "flip"), "custom:holiday")),
            built.packs().single().words.take(1),
        )
    }

    // ------------------------------------------------------- saved boards

    private fun game(id: String, rounds: Int = 1, at: Long = 1_000L) = SavedGame(
        id = id,
        name = id,
        updatedAt = at,
        playerNames = listOf("Aisha", "Ben", "Cal", "Dee", "Eve"),
        roundNumber = rounds,
    )

    @Test
    fun `repair orders boards newest first and drops the ones with no id`() {
        val repaired = SessionSnapshot(
            games = listOf(game("older", at = 10), SavedGame(id = "", name = "ghost"), game("newer", at = 99)),
        ).repaired()

        assertEquals(listOf("newer", "older"), repaired.games.map { it.id })
    }

    @Test
    fun `repair cannot leave two boards sharing an id`() {
        val repaired = SessionSnapshot(
            games = listOf(game("g1").copy(name = "First"), game("g1").copy(name = "Second")),
        ).repaired()
        assertEquals(1, repaired.games.size)
        assertEquals("First", repaired.games.single().name)
    }

    @Test
    fun `repair caps the list rather than letting it grow for ever`() {
        val many = (1..SessionSnapshot.MAX_GAMES + 5).map { game("g$it", at = it.toLong()) }
        val repaired = SessionSnapshot(games = many).repaired()
        assertEquals(SessionSnapshot.MAX_GAMES, repaired.games.size)
        // The oldest go, not the newest.
        assertEquals("g${SessionSnapshot.MAX_GAMES + 5}", repaired.games.first().id)
    }

    @Test
    fun `repair fixes a roster that cannot be dealt, per board`() {
        val broken = SavedGame(
            id = "g1",
            name = "  ",
            playerNames = listOf("Aisha", "Aisha", "  ", "Ben"),
            impostorCount = 4,
            roundNumber = -3,
        )
        val fixed = SessionSnapshot(games = listOf(broken)).repaired().games.single()

        assertEquals(listOf("Aisha", "Ben", "Player 3"), fixed.playerNames)
        assertEquals(1, fixed.impostorCount)
        assertEquals(0, fixed.roundNumber)
        assertEquals("Saved game", fixed.name)
    }

    @Test
    fun `a board knows whether anything has happened on it`() {
        assertFalse(SavedGame(id = "g1").hasBeenPlayed)
        assertTrue(SavedGame(id = "g1", roundNumber = 1).hasBeenPlayed)
        // A second tie hands the round to the impostors and scores nobody, so a
        // round count with an empty scoreboard is still a game that was played.
        assertTrue(SavedGame(id = "g1", scores = mapOf("Aisha" to 2)).hasBeenPlayed)
        assertEquals("Aisha" to 2, SavedGame(id = "g1", scores = mapOf("Aisha" to 2, "Ben" to 1)).leader)
        assertEquals(null, SavedGame(id = "g1", scores = mapOf("Aisha" to 0)).leader)
    }

    // ----------------------------------------------------------- migration

    @Test
    fun `version 1 becomes one named board, keeping its roster and score`() {
        val legacy = LegacySnapshot(
            playerNames = listOf("Aisha", "Ben", "Cal", "Dee"),
            impostorCount = 1,
            clueLaps = 3,
            hintsForImpostors = false,
            categories = listOf("food"),
            scores = mapOf("Aisha" to 4),
            roundNumber = 2,
            usedWords = listOf("trampoline"),
            customPacks = listOf(pack),
        )
        val migrated = legacy.migrate(now = 1_700_000_000_000L).repaired()

        assertEquals(SessionSnapshot.SCHEMA, migrated.version)
        val board = migrated.games.single()
        assertEquals(listOf("Aisha", "Ben", "Cal", "Dee"), board.playerNames)
        assertEquals(mapOf("Aisha" to 4), board.scores)
        assertEquals(2, board.roundNumber)
        assertEquals(listOf("trampoline"), board.usedWords)
        // The house rules lift out of the board and are shared from now on.
        assertEquals(3, migrated.rules.clueLaps)
        assertFalse(migrated.rules.hintsForImpostors)
        assertEquals(listOf("food"), migrated.rules.categories)
        assertEquals(listOf(pack), migrated.customPacks)
    }

    @Test
    fun `version 1 is kept even when it was never played`() {
        // Somebody is mid-session as this ships. A table that typed five names
        // and never dealt should not find them gone.
        val legacy = LegacySnapshot(playerNames = listOf("Aisha", "Ben", "Cal"))
        val board = legacy.migrate(now = 1L).repaired().games.single()
        assertEquals(listOf("Aisha", "Ben", "Cal"), board.playerNames)
        assertFalse(board.hasBeenPlayed)
    }
}
