package io.github.whoissaaif.impostor.game

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

/**
 * Guards the categories a table writes for itself.
 *
 * The shipped packs are checked by [WordPacksTest] at build time. These are
 * written at the table, so the same contract has to hold at runtime instead —
 * and that is the only difference between the two suites.
 */
class CustomPacksTest {

    private fun entry(word: String, vararg hints: String) =
        SecretWord(word = word, hints = hints.toList(), category = "custom:test")

    private fun pack(vararg words: SecretWord) =
        WordPack(id = "custom:test", name = "Test", words = words.toList())

    private val good = pack(
        entry("Trampoline", "garden", "spring", "flip"),
        entry("Karaoke", "courage", "microphone", "Tuesday"),
        entry("Sunburn", "regret", "peeling", "factor"),
    )

    @Test
    fun `a well formed pack has nothing to report`() {
        assertEquals(emptyList<String>(), CustomPacks.validate(good))
    }

    @Test
    fun `a hint that contains the word is rejected in both directions`() {
        // The hint holding the word.
        val giveaway = pack(
            entry("Sun", "sunshine", "warm", "sky"),
            good.words[1],
            good.words[2],
        )
        assertTrue(CustomPacks.validate(giveaway).any { it.contains("gives it away") })

        // The word holding the hint — "Antenna" with the hint "ant".
        val reverse = pack(
            entry("Antenna", "ant", "signal", "roof"),
            good.words[1],
            good.words[2],
        )
        assertTrue(CustomPacks.validate(reverse).any { it.contains("gives it away") })
    }

    @Test
    fun `hints must be one word each but the answer need not be`() {
        val multiWordHint = pack(
            entry("Karaoke", "liquid courage", "microphone", "Tuesday"),
            good.words[1],
            good.words[2],
        )
        assertTrue(CustomPacks.validate(multiWordHint).any { it.contains("more than one word") })

        // A table's own category is exactly where "Mount Everest" belongs.
        val multiWordAnswer = pack(
            entry("Mount Everest", "queue", "altitude", "sherpa"),
            good.words[1],
            good.words[2],
        )
        assertEquals(emptyList<String>(), CustomPacks.validate(multiWordAnswer))
    }

    @Test
    fun `a pack needs a name, enough words, and no duplicates`() {
        assertTrue(CustomPacks.validate(good.copy(name = "   ")).any { it.contains("name") })
        assertTrue(
            CustomPacks.validate(good.copy(words = good.words.take(2)))
                .any { it.contains("at least ${CustomPacks.MIN_WORDS}") },
        )
        val twice = pack(good.words[0], good.words[1], good.words[0])
        assertTrue(CustomPacks.validate(twice).any { it.contains("twice") })
        assertTrue(
            CustomPacks.validate(good.copy(words = good.words.map { it.copy(hints = listOf("a", "a", "b")) }))
                .any { it.contains("repeats a hint") },
        )
    }

    @Test
    fun `a name cannot clash with a built-in category or another pack`() {
        assertTrue(CustomPacks.validate(good.copy(name = "Animals")).any { it.contains("already called") })

        val other = WordPack(id = "custom:other", name = "Holiday", words = good.words)
        assertTrue(
            CustomPacks.validate(good.copy(name = "holiday"), listOf(other))
                .any { it.contains("already called") },
        )
        // A pack does not clash with itself, or renaming would be impossible.
        assertEquals(emptyList<String>(), CustomPacks.validate(good, listOf(good)))
    }

    @Test
    fun `ids are namespaced, readable, and never collide`() {
        val first = CustomPacks.idFor("Inside Jokes!", emptySet())
        assertEquals("custom:inside-jokes", first)
        assertTrue(CustomPacks.isCustom(first))
        WordPacks.categories.forEach { assertFalse(CustomPacks.isCustom(it)) }

        val second = CustomPacks.idFor("Inside Jokes", setOf(first))
        assertEquals("custom:inside-jokes-2", second)
        assertEquals("custom:inside-jokes-3", CustomPacks.idFor("inside jokes", setOf(first, second)))

        // A name with nothing usable in it still yields something selectable.
        assertEquals("custom:pack", CustomPacks.idFor("!!!", emptySet()))
    }

    @Test
    fun `an id survives a rename, because a selection points at it`() {
        val id = CustomPacks.idFor("Holiday", emptySet())
        val renamed = WordPack(id, "Holiday 2024", good.words).withId(id)
        assertEquals(id, renamed.id)
        assertTrue(renamed.words.all { it.category == id })
    }

    @Test
    fun `sanitising drops bad entries but keeps the category`() {
        val mixed = WordPack(
            id = "custom:mixed",
            name = "  Mixed  ",
            words = good.words + listOf(
                entry("Sun", "sunshine", "warm", "sky"), // hint gives it away
                entry("", "a", "b", "c"), // blank word
                entry("Trampoline", "garden", "spring", "flip"), // duplicate
            ),
        )
        val clean = CustomPacks.sanitised(mixed)
        assertNotNull(clean)
        assertEquals("Mixed", clean!!.name)
        assertEquals(3, clean.words.size)
        assertTrue(clean.words.all { it.category == "custom:mixed" })
    }

    @Test
    fun `sanitising refuses a pack left with too little, or an unnamespaced id`() {
        val thin = WordPack("custom:thin", "Thin", good.words.take(2))
        assertNull(CustomPacks.sanitised(thin))
        assertNull(CustomPacks.sanitised(good.copy(id = "animals")))
        assertNull(CustomPacks.sanitised(good.copy(name = "")))
    }

    @Test
    fun `a custom category can be drawn from alongside the shipped ones`() {
        val custom = listOf(good)
        assertEquals(3, WordPacks.pack("custom:test", custom = custom).size)
        // Derived from the shipped pack rather than hard-coded: adding words to
        // the content should not break a test about where a draw comes from.
        assertEquals(
            WordPacks.pack("animals").size + good.words.size,
            WordPacks.pool(setOf("animals", "custom:test"), custom = custom).size,
        )

        val random = Random(7)
        repeat(50) {
            val drawn = WordPacks.draw(setOf("custom:test"), emptySet(), random, custom = custom)
            assertNotNull(drawn)
            assertEquals("custom:test", drawn!!.category)
        }
    }

    @Test
    fun `a custom pack runs dry exactly like a shipped one`() {
        val custom = listOf(good)
        val used = mutableSetOf<String>()
        val random = Random(11)
        repeat(good.words.size) {
            val drawn = WordPacks.draw(setOf("custom:test"), used, random, custom = custom)
            assertNotNull(drawn)
            used += drawn!!.word.lowercase()
        }
        assertNull(WordPacks.draw(setOf("custom:test"), used, random, custom = custom))
    }

    @Test
    fun `an unknown custom id is empty rather than an error`() {
        assertTrue(WordPacks.pack("custom:gone", custom = listOf(good)).isEmpty())
        assertNull(WordPacks.draw(setOf("custom:gone"), emptySet(), Random(1), custom = listOf(good)))
    }

    @Test
    fun `a round deals from a table's own category`() {
        val random = Random(2026)
        val drawn = WordPacks.draw(setOf("custom:test"), emptySet(), random, custom = listOf(good))
        assertNotNull(drawn)
        val state = RoundEngine.deal(
            GameSettings(
                playerNames = listOf("Aisha", "Ben", "Carla"),
                impostorCount = 1,
                categories = setOf("custom:test"),
            ),
            drawn!!,
            random,
        )
        assertEquals(drawn.word, state.secret.word)
        assertTrue(state.impostorHints.values.all { it in drawn.hints })
    }

    @Test
    fun `the blank pack the editor opens on is not yet saveable`() {
        val blank = CustomPacks.blankPack()
        assertEquals(CustomPacks.MIN_WORDS, blank.words.size)
        assertTrue(CustomPacks.validate(blank).isNotEmpty())
        // A wholly blank row is not nagged about individually; the word count is.
        assertTrue(CustomPacks.validate(blank).any { it.contains("at least") })
    }

    @Test
    fun `every problem is reported at once, not just the first`() {
        // Half-written is the editor's normal state, so it reports everything
        // wrong at once. Stopping at the first would have a table fix the word
        // count, press save, and be surprised by the next complaint.
        val half = WordPack(
            id = "custom:test",
            name = "Inside jokes",
            words = listOf(
                entry("Trampoline", "garden", "spring", "flip hu hu"),
                CustomPacks.blankWord(),
                CustomPacks.blankWord(),
            ),
        )
        val problems = CustomPacks.validate(half)
        assertTrue("got $problems", problems.any { it.contains("at least") })
        assertTrue("got $problems", problems.any { it.contains("more than one word") })
        assertEquals(2, problems.size)
    }

    @Test
    fun `labels fall back to the id so a chip is never blank`() {
        assertEquals("Test", CustomPacks.label("custom:test", listOf(good)))
        assertEquals("animals", CustomPacks.label("animals", listOf(good)))
        assertEquals(
            WordPacks.categories + listOf("custom:test"),
            CustomPacks.allCategoryIds(listOf(good)),
        )
    }
}
