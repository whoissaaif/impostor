package io.github.whoissaaif.impostor.game

/**
 * A category the table wrote itself: a name, a stable id and its own words.
 *
 * Deliberately the same [SecretWord] the shipped packs use, so a custom word is
 * indistinguishable once dealt. Every word's [SecretWord.category] holds this
 * pack's [id], which is what lets a drawn word still say where it came from.
 */
data class WordPack(
    val id: String,
    val name: String,
    val words: List<SecretWord>,
) {
    /** Restamps every word with [id]. Used when a new pack is first given one. */
    fun withId(id: String): WordPack =
        copy(id = id, words = words.map { it.copy(category = id) })
}

/**
 * The rules a table-written category has to obey, and the id scheme that keeps
 * it apart from the shipped packs.
 *
 * Validation lives here rather than in the editor screen because it is the same
 * contract `WordPacksTest` asserts about the curated content: a hint that gives
 * the word away ruins a round whoever wrote it. The editor shows these strings;
 * the loader uses them to decide what it can trust.
 */
object CustomPacks {

    /**
     * Namespaces a custom id so it can never collide with a built-in category,
     * and so stored selections can be told apart without a second list.
     */
    const val ID_PREFIX = "custom:"

    /** Below this a category is not worth selecting: it would repeat at once. */
    const val MIN_WORDS = 3

    /** A ceiling only so a pathological paste cannot make the editor unusable. */
    const val MAX_WORDS = 60

    const val MAX_NAME_LENGTH = 24

    const val HINTS_PER_WORD = 3

    fun isCustom(categoryId: String): Boolean = categoryId.startsWith(ID_PREFIX)

    /** An empty row for the editor to start from: one word, three blank hints. */
    fun blankWord(): SecretWord =
        SecretWord(word = "", hints = List(HINTS_PER_WORD) { "" }, category = "")

    /** A pack the editor can open on "new": named by the table, not by us. */
    fun blankPack(): WordPack =
        WordPack(id = "", name = "", words = List(MIN_WORDS) { blankWord() })

    /**
     * A readable, stable id derived from the name, disambiguated against
     * [taken].
     *
     * Derived from the name only once, when the pack is created. Recomputing it
     * on every rename would change the id a table's saved selection points at,
     * silently deselecting the category they had just renamed.
     */
    fun idFor(name: String, taken: Set<String>): String {
        val slug = name.lowercase()
            .map { if (it.isLetterOrDigit()) it else '-' }
            .joinToString("")
            .replace(Regex("-+"), "-")
            .trim('-')
            .take(MAX_NAME_LENGTH)
            .ifEmpty { "pack" }
        var candidate = ID_PREFIX + slug
        var suffix = 2
        while (candidate in taken) {
            candidate = "$ID_PREFIX$slug-$suffix"
            suffix += 1
        }
        return candidate
    }

    /** What to print on a chip for any category id, built-in or written here. */
    fun label(categoryId: String, custom: List<WordPack>): String =
        custom.firstOrNull { it.id == categoryId }?.name ?: categoryId

    /** Every selectable category: the shipped ones first, then the table's own. */
    fun allCategoryIds(custom: List<WordPack>): List<String> =
        WordPacks.categories + custom.map { it.id }

    /**
     * What is wrong with one entry, empty when it is playable.
     *
     * The secret word itself may be more than one word — "Mount Everest" is a
     * perfectly good entry for a table's own category — but a hint may not,
     * because the whole game is one spoken word each.
     */
    fun wordProblems(entry: SecretWord): List<String> = buildList {
        val word = entry.word.trim()
        if (word.isEmpty()) {
            add("A word is missing")
            return@buildList
        }
        if (entry.hints.size != HINTS_PER_WORD) {
            add("$word needs exactly $HINTS_PER_WORD hints")
        }
        val hints = entry.hints.map { it.trim() }
        if (hints.any { it.isEmpty() }) add("$word has a blank hint")
        hints.filter { it.isNotEmpty() }.forEach { hint ->
            if (hint.contains(' ')) add("$word: the hint \"$hint\" is more than one word")
            // Both directions, as the curated packs are checked. "Ant" with the
            // hint "antenna" fails, and that is the point: it gives it away.
            if (hint.lowercase().contains(word.lowercase()) ||
                word.lowercase().contains(hint.lowercase())
            ) {
                add("$word: the hint \"$hint\" gives it away")
            }
        }
        val named = hints.filter { it.isNotEmpty() }.map { it.lowercase() }
        if (named.distinct().size != named.size) add("$word repeats a hint")
    }

    /**
     * What is wrong with a whole pack, empty when it is ready to save.
     *
     * @param others the table's other packs, so two cannot share a name.
     */
    fun validate(pack: WordPack, others: List<WordPack> = emptyList()): List<String> = buildList {
        val name = pack.name.trim()
        when {
            name.isEmpty() -> add("Give the category a name")
            name.length > MAX_NAME_LENGTH -> add("Keep the name to $MAX_NAME_LENGTH characters")
        }
        val clashes = others.any { it.id != pack.id && it.name.trim().equals(name, true) } ||
            WordPacks.categories.any { it.equals(name, true) }
        if (name.isNotEmpty() && clashes) add("A category is already called \"$name\"")

        val filled = pack.words.filter { it.word.isNotBlank() }
        if (filled.size < MIN_WORDS) add("Needs at least $MIN_WORDS words (has ${filled.size})")
        if (pack.words.size > MAX_WORDS) add("Takes at most $MAX_WORDS words")

        val spellings = filled.map { it.word.trim().lowercase() }
        spellings.filter { spelling -> spellings.count { it == spelling } > 1 }
            .distinct()
            .forEach { add("\"$it\" is in here twice") }

        pack.words.filter { it.word.isNotBlank() || it.hints.any { h -> h.isNotBlank() } }
            .forEach { addAll(wordProblems(it)) }
    }

    /**
     * Trims a pack down to what can safely be dealt, or null if too little is
     * left.
     *
     * The editor only ever saves a pack that validates, so this is for stored
     * data that has outlived the code that wrote it. It drops bad entries rather
     * than the whole category, because losing one mistyped word costs the table
     * less than losing the evening's inside jokes — but a pack that would deal a
     * word whose hint gives it away is not kept at any size.
     */
    fun sanitised(pack: WordPack): WordPack? {
        val id = pack.id.trim()
        val name = pack.name.trim().take(MAX_NAME_LENGTH)
        if (!isCustom(id) || name.isEmpty()) return null
        val seen = mutableSetOf<String>()
        val words = pack.words
            .map { entry ->
                entry.copy(
                    word = entry.word.trim(),
                    hints = entry.hints.map { it.trim() },
                    category = id,
                )
            }
            .filter { wordProblems(it).isEmpty() }
            .filter { seen.add(it.word.lowercase()) }
            .take(MAX_WORDS)
        return if (words.size < MIN_WORDS) null else WordPack(id, name, words)
    }
}
