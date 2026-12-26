package io.github.whoissaaif.impostor.game

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

/**
 * Guards the shipped word packs. Hint quality is the main lever on whether a
 * round is fair, so the rules the packs follow are asserted rather than trusted.
 */
class WordPacksTest {

    private val MIN_PER_CATEGORY = 25

    private val everyWord: List<SecretWord>
        get() = WordPacks.categories.flatMap { WordPacks.pack(it) }

    @Test
    fun `every category ships enough words to carry an evening`() {
        // A floor rather than an exact count. One category on its own has to
        // hold enough that a keen table does not play it out in an hour, which
        // ten words does not.
        WordPacks.categories.forEach { category ->
            val size = WordPacks.pack(category).size
            assertTrue("$category holds only $size words", size >= MIN_PER_CATEGORY)
        }
        assertTrue(everyWord.size >= MIN_PER_CATEGORY * WordPacks.categories.size)
    }

    @Test
    fun `every word carries exactly three one-word hints`() {
        everyWord.forEach { entry ->
            assertEquals("${entry.word} has the wrong hint count", 3, entry.hints.size)
            entry.hints.forEach { hint ->
                assertTrue("${entry.word}: blank hint", hint.isNotBlank())
                assertFalse(
                    "${entry.word}: hint \"$hint\" is more than one word",
                    hint.trim().contains(' '),
                )
            }
        }
    }

    @Test
    fun `no hint gives the word away`() {
        // The reference implementation filtered this at runtime. Shipping a
        // curated list means it can be a build-time guarantee instead.
        everyWord.forEach { entry ->
            val word = entry.word.lowercase()
            entry.hints.forEach { raw ->
                val hint = raw.lowercase()
                assertFalse(
                    "${entry.word}: hint \"$raw\" contains the word",
                    hint.contains(word),
                )
                assertFalse(
                    "${entry.word}: the word contains hint \"$raw\"",
                    word.contains(hint),
                )
            }
            assertEquals(
                "${entry.word} repeats a hint",
                entry.hints.size,
                entry.hints.map { it.lowercase() }.distinct().size,
            )
        }
    }

    @Test
    fun `no word appears twice and each knows its own category`() {
        val words = everyWord.map { it.word.lowercase() }
        assertEquals("A word is duplicated", words.size, words.distinct().size)

        WordPacks.categories.forEach { category ->
            WordPacks.pack(category).forEach { entry ->
                assertEquals(category, entry.category)
            }
        }
    }

    @Test
    fun `an unknown category or locale is empty rather than an error`() {
        assertTrue(WordPacks.pack("sandwiches").isEmpty())
        assertTrue(WordPacks.pack("animals", locale = "xx").isEmpty())
    }

    @Test
    fun `a draw never repeats a word the table has already had`() {
        val categories = setOf("animals")
        val pack = WordPacks.pack("animals")
        val random = Random(99)
        val used = mutableSetOf<String>()

        repeat(pack.size) {
            val drawn = WordPacks.draw(categories, used, random)
            assertNotNull("Ran dry after ${used.size} of ${pack.size}", drawn)
            assertFalse("Repeated ${drawn!!.word}", drawn.word.lowercase() in used)
            used += drawn.word.lowercase()
        }

        assertEquals(pack.size, used.size)
        assertNull("Should report exhaustion once the pack is spent", WordPacks.draw(categories, used, random))
    }

    @Test
    fun `a draw only ever returns a word from a chosen category`() {
        val chosen = setOf("jobs", "places")
        val random = Random(4)
        repeat(100) {
            val drawn = WordPacks.draw(chosen, emptySet(), random)
            assertNotNull(drawn)
            assertTrue(drawn!!.category in chosen)
        }
    }

    @Test
    fun `a dealt round can be driven from a drawn word`() {
        val random = Random(2026)
        val drawn = WordPacks.draw(setOf("objects"), emptySet(), random)
        assertNotNull(drawn)

        val state = RoundEngine.deal(
            GameSettings(
                playerNames = listOf("Aisha", "Ben", "Carla"),
                impostorCount = 1,
                categories = setOf("objects"),
            ),
            drawn!!,
            random,
        )
        assertEquals(drawn.word, state.secret.word)
        assertTrue(state.impostorHints.values.all { it in drawn.hints })
    }
}
