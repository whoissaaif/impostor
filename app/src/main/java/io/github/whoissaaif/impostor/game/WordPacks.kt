package io.github.whoissaaif.impostor.game

import kotlin.random.Random

/**
 * The curated word packs that ship with the app.
 *
 * Hand-written rather than generated, because hint difficulty is the single
 * biggest lever on whether a round feels fair, and a generator cannot be trusted
 * with it. Rules each entry follows:
 *
 *  - exactly three hints, one word each
 *  - indirect associations, not descriptions: no colour, size or shape
 *  - never the word itself, a synonym, a rhyme or a derivative
 *
 * Keyed by locale from the start even though only English ships, so adding a
 * language stays a data task. Translating is not enough — word and hint sets
 * have to be written natively per language.
 *
 * Categories a table writes itself are not here: they live in storage and are
 * passed in as [WordPack]s, which is what keeps this package free of it.
 */
object WordPacks {

    const val DEFAULT_LOCALE = "en"

    /** Category ids. The UI maps these to display names and emoji-free labels. */
    val categories: List<String> =
        listOf("animals", "food", "objects", "movies", "places", "jobs")

    private val en: Map<String, List<SecretWord>> = mapOf(
        "animals" to words(
            "animals",
            "Elephant" to listOf("memory", "circus", "ivory"),
            "Penguin" to listOf("tuxedo", "huddle", "Antarctica"),
            "Octopus" to listOf("camouflage", "eight", "ink"),
            "Kangaroo" to listOf("pouch", "boxing", "outback"),
            "Chameleon" to listOf("disguise", "patience", "blend"),
            "Beaver" to listOf("dam", "industrious", "timber"),
            "Owl" to listOf("wisdom", "night", "silent"),
            "Crocodile" to listOf("tears", "ambush", "ancient"),
            "Bat" to listOf("echo", "cave", "vampire"),
            "Peacock" to listOf("vanity", "fan", "strut"),
        ),
        "food" to words(
            "food",
            "Pizza" to listOf("delivery", "slice", "Naples"),
            "Sushi" to listOf("raw", "precision", "conveyor"),
            "Pancake" to listOf("flip", "Tuesday", "syrup"),
            "Popcorn" to listOf("cinema", "burst", "kernel"),
            "Spaghetti" to listOf("tangle", "fork", "Bologna"),
            "Chocolate" to listOf("temptation", "melt", "cocoa"),
            "Curry" to listOf("heat", "simmer", "spice"),
            "Bagel" to listOf("hole", "boiled", "deli"),
            "Honey" to listOf("hive", "patience", "bear"),
            "Cheese" to listOf("ageing", "mouse", "rind"),
        ),
        "objects" to words(
            "objects",
            "Hammer" to listOf("thunder", "nail", "judge"),
            "Umbrella" to listOf("forecast", "shelter", "gust"),
            "Mirror" to listOf("vanity", "twin", "fairytale"),
            "Candle" to listOf("vigil", "wax", "birthday"),
            "Key" to listOf("trust", "lock", "pocket"),
            "Clock" to listOf("tick", "deadline", "grandfather"),
            "Ladder" to listOf("superstition", "rung", "climb"),
            "Compass" to listOf("direction", "needle", "lost"),
            "Suitcase" to listOf("departure", "packing", "carousel"),
            "Telescope" to listOf("distance", "Galileo", "patience"),
        ),
        "movies" to words(
            "movies",
            "Titanic" to listOf("iceberg", "door", "1912"),
            "Jaws" to listOf("shark", "beach", "theme"),
            "Frozen" to listOf("snow", "sisters", "thaw"),
            "Inception" to listOf("dream", "spinning", "layers"),
            "Rocky" to listOf("steps", "boxing", "montage"),
            "Shrek" to listOf("swamp", "ogre", "onion"),
            "Gladiator" to listOf("arena", "Rome", "revenge"),
            "Up" to listOf("balloons", "grief", "scout"),
            "Psycho" to listOf("shower", "motel", "strings"),
            "Interstellar" to listOf("corn", "relativity", "bookshelf"),
        ),
        "places" to words(
            "places",
            "Library" to listOf("silence", "overdue", "stacks"),
            "Airport" to listOf("waiting", "departure", "security"),
            "Museum" to listOf("exhibit", "hush", "curator"),
            "Hospital" to listOf("waiting", "antiseptic", "charts"),
            "Beach" to listOf("tide", "sunscreen", "shells"),
            "Cathedral" to listOf("echo", "spire", "hymn"),
            "Market" to listOf("haggling", "stalls", "produce"),
            "Cinema" to listOf("trailers", "recline", "usher"),
            "Prison" to listOf("bars", "sentence", "yard"),
            "Volcano" to listOf("eruption", "lava", "Pompeii"),
        ),
        "jobs" to words(
            "jobs",
            "Chef" to listOf("heat", "plating", "knives"),
            "Pilot" to listOf("altitude", "checklist", "uniform"),
            "Teacher" to listOf("patience", "marking", "bell"),
            "Firefighter" to listOf("ladder", "siren", "pole"),
            "Surgeon" to listOf("steady", "scrub", "scalpel"),
            "Barber" to listOf("chair", "clippers", "mirror"),
            "Farmer" to listOf("dawn", "harvest", "weather"),
            "Lawyer" to listOf("objection", "billable", "suit"),
            "Lifeguard" to listOf("whistle", "tower", "rescue"),
            "Plumber" to listOf("leak", "wrench", "pipe"),
        ),
    )

    private val byLocale: Map<String, Map<String, List<SecretWord>>> = mapOf("en" to en)

    /**
     * Every word in one category, or empty if the category or locale is unknown.
     *
     * [custom] is how a table's own categories reach the draw. It is a parameter
     * rather than a lookup because this package may not touch storage: that is
     * what keeps the ruleset testable without a device and transliterable for
     * the web build.
     */
    fun pack(
        category: String,
        locale: String = DEFAULT_LOCALE,
        custom: List<WordPack> = emptyList(),
    ): List<SecretWord> {
        val id = category.lowercase()
        custom.firstOrNull { it.id == id }?.let { return it.words }
        return byLocale[locale]?.get(id).orEmpty()
    }

    /** Every word across the given categories. */
    fun pool(
        categories: Set<String>,
        locale: String = DEFAULT_LOCALE,
        custom: List<WordPack> = emptyList(),
    ): List<SecretWord> = categories.flatMap { pack(it, locale, custom) }

    /**
     * Draws a word the table has not had yet.
     *
     * Picks a category first and then a word within it, so a selection of six
     * categories does not quietly favour whichever one holds the most words.
     *
     * @param usedWords words already played this session.
     * @return null when every word in every chosen category is spent — the caller
     *   should then clear its history and draw again.
     */
    fun draw(
        categories: Set<String>,
        usedWords: Set<String> = emptySet(),
        random: Random = Random,
        locale: String = DEFAULT_LOCALE,
        custom: List<WordPack> = emptyList(),
    ): SecretWord? {
        val spent = usedWords.map { it.lowercase() }.toSet()
        val open = categories
            .map { it.lowercase() }
            .filter { category ->
                pack(category, locale, custom).any { it.word.lowercase() !in spent }
            }
        if (open.isEmpty()) return null
        val category = open.toList()[random.nextInt(open.size)]
        val remaining = pack(category, locale, custom).filter { it.word.lowercase() !in spent }
        return remaining[random.nextInt(remaining.size)]
    }

    private fun words(
        category: String,
        vararg entries: Pair<String, List<String>>,
    ): List<SecretWord> = entries.map { (word, hints) ->
        SecretWord(word = word, hints = hints, category = category)
    }
}
