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
            categories = listOf("animals", "custom:holiday"),
            customPacks = listOf(pack),
        ).repaired()

        assertEquals(listOf(pack), repaired.customPacks)
        assertEquals(listOf("animals", "custom:holiday"), repaired.categories)
        assertEquals(setOf("animals", "custom:holiday"), repaired.toSettings().categories)
    }

    @Test
    fun `repair drops a pack it cannot deal safely, and its selection with it`() {
        val tooThin = StoredPack(id = "custom:thin", name = "Thin", words = words.take(2))
        val repaired = SessionSnapshot(
            categories = listOf("custom:thin"),
            customPacks = listOf(tooThin),
        ).repaired()

        assertTrue(repaired.customPacks.isEmpty())
        // Nothing selectable is left, so the shipped categories come back rather
        // than leaving a table with a deal button that cannot deal.
        assertEquals(WordPacks.categories, repaired.categories)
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
            categories = listOf("custom:holiday"),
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
            categories = listOf("sandwiches", "custom:gone", "food"),
            customPacks = emptyList(),
        ).repaired()
        assertEquals(listOf("food"), repaired.categories)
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
    fun `of() round trips the packs it was handed`() {
        val built = SessionSnapshot.of(
            settings = SessionSnapshot(customPacks = listOf(pack)).repaired().toSettings(),
            scores = mapOf("Aisha" to 3),
            roundNumber = 2,
            usedWords = setOf("trampoline"),
            customPacks = listOf(pack.toPack()),
        )
        assertEquals(listOf(pack), built.customPacks)
        assertEquals(listOf(SecretWord("Trampoline", listOf("garden", "spring", "flip"), "custom:holiday")),
            built.packs().single().words.take(1))
    }
}
