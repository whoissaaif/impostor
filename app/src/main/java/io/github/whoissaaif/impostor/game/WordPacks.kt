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
            "Dolphin" to listOf("sonar", "pod", "clicks"),
            "Spider" to listOf("web", "silk", "ceiling"),
            "Hedgehog" to listOf("spines", "curl", "roadside"),
            "Squirrel" to listOf("acorn", "hoard", "park"),
            "Tortoise" to listOf("Aesop", "shell", "lettuce"),
            "Flamingo" to listOf("balance", "lagoon", "plastic"),
            "Sloth" to listOf("sin", "canopy", "algae"),
            "Wolf" to listOf("pack", "howl", "fable"),
            "Jellyfish" to listOf("drift", "bloom", "tentacle"),
            "Rhinoceros" to listOf("horn", "charge", "poaching"),
            "Hummingbird" to listOf("hover", "nectar", "feeder"),
            "Camel" to listOf("caravan", "thirst", "Sahara"),
            "Firefly" to listOf("lantern", "dusk", "jar"),
            "Raven" to listOf("Poe", "omen", "tower"),
            "Snail" to listOf("trail", "pace", "garlic"),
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
            "Avocado" to listOf("millennial", "stone", "toast"),
            "Watermelon" to listOf("seeds", "picnic", "thump"),
            "Noodles" to listOf("slurp", "instant", "chopsticks"),
            "Croissant" to listOf("layers", "Vienna", "butter"),
            "Pretzel" to listOf("knot", "Bavaria", "salt"),
            "Marshmallow" to listOf("campfire", "roast", "pillow"),
            "Oyster" to listOf("pearl", "shuck", "grit"),
            "Ramen" to listOf("broth", "queue", "egg"),
            "Tacos" to listOf("fold", "salsa", "truck"),
            "Lasagne" to listOf("Garfield", "oven", "ricotta"),
            "Mango" to listOf("monsoon", "chutney", "Alphonso"),
            "Doughnut" to listOf("glaze", "police", "dozen"),
            "Porridge" to listOf("Goldilocks", "oats", "winter"),
            "Kebab" to listOf("skewer", "midnight", "charcoal"),
            "Pickle" to listOf("brine", "jar", "predicament"),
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
            "Scissors" to listOf("paper", "rock", "fringe"),
            "Balloon" to listOf("helium", "party", "pop"),
            "Anchor" to listOf("harbour", "tattoo", "weight"),
            "Kite" to listOf("string", "wind", "Franklin"),
            "Whistle" to listOf("referee", "lungs", "foul"),
            "Bicycle" to listOf("chain", "commute", "helmet"),
            "Envelope" to listOf("stamp", "seal", "push"),
            "Microscope" to listOf("slide", "cells", "mounting"),
            "Thermometer" to listOf("fever", "mercury", "reading"),
            "Bucket" to listOf("list", "sandcastle", "well"),
            "Needle" to listOf("haystack", "thread", "vinyl"),
            "Drum" to listOf("sticks", "roll", "rhythm"),
            "Lightbulb" to listOf("idea", "filament", "moth"),
            "Padlock" to listOf("combination", "bridge", "gym"),
            "Wallet" to listOf("pickpocket", "cards", "lost"),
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
            "Casablanca" to listOf("piano", "letters", "Morocco"),
            "Alien" to listOf("egg", "vents", "android"),
            "Avatar" to listOf("Pandora", "tail", "sequel"),
            "Matrix" to listOf("pill", "spoon", "code"),
            "Goodfellas" to listOf("mob", "narration", "loyalty"),
            "Parasite" to listOf("basement", "stairs", "Seoul"),
            "Ghostbusters" to listOf("proton", "firehouse", "slime"),
            "Amelie" to listOf("Montmartre", "gnome", "photobooth"),
            "Coco" to listOf("marigold", "guitar", "ofrenda"),
            "Memento" to listOf("tattoos", "backwards", "Polaroid"),
            "Whiplash" to listOf("tempo", "conductor", "blood"),
            "Arrival" to listOf("linguist", "circles", "ink"),
            "Moonlight" to listOf("beach", "diner", "three"),
            "Zodiac" to listOf("cipher", "newspaper", "obsession"),
            "Gravity" to listOf("tether", "debris", "silence"),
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
            "Desert" to listOf("mirage", "dunes", "thirst"),
            "Casino" to listOf("chips", "odds", "Vegas"),
            "Laundromat" to listOf("spin", "coins", "waiting"),
            "Attic" to listOf("boxes", "dust", "memories"),
            "Lighthouse" to listOf("beam", "keeper", "rocks"),
            "Gym" to listOf("resolution", "sweat", "January"),
            "Jungle" to listOf("humid", "vines", "Tarzan"),
            "Observatory" to listOf("dome", "mountaintop", "Hubble"),
            "Vineyard" to listOf("barrels", "slopes", "Bordeaux"),
            "Subway" to listOf("turnstile", "rush", "busker"),
            "Graveyard" to listOf("shift", "epitaph", "yew"),
            "Playground" to listOf("swings", "chalk", "tag"),
            "Bakery" to listOf("dawn", "flour", "aroma"),
            "Stadium" to listOf("roar", "floodlights", "anthem"),
            "Aquarium" to listOf("glass", "tunnel", "feeding"),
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
            "Astronaut" to listOf("training", "weightless", "launch"),
            "Journalist" to listOf("deadline", "sources", "shorthand"),
            "Electrician" to listOf("circuit", "shock", "conduit"),
            "Carpenter" to listOf("grain", "joint", "sawdust"),
            "Dentist" to listOf("drill", "floss", "dread"),
            "Accountant" to listOf("ledger", "April", "audit"),
            "Midwife" to listOf("breathing", "nights", "first"),
            "Butcher" to listOf("cleaver", "apron", "cuts"),
            "Detective" to listOf("hunch", "notebook", "alibi"),
            "Veterinarian" to listOf("muzzle", "kennel", "owners"),
            "Tailor" to listOf("measure", "pins", "bespoke"),
            "Architect" to listOf("blueprint", "models", "planning"),
            "Nurse" to listOf("shifts", "kindness", "rota"),
            "Welder" to listOf("sparks", "mask", "seams"),
            "Beekeeper" to listOf("smoke", "veil", "swarm"),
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
