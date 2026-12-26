package io.github.whoissaaif.impostor.data

import io.github.whoissaaif.impostor.game.CustomPacks
import io.github.whoissaaif.impostor.game.GameSettings
import io.github.whoissaaif.impostor.game.SecretWord
import io.github.whoissaaif.impostor.game.WordPack
import io.github.whoissaaif.impostor.game.WordPacks
import kotlinx.serialization.Serializable

/**
 * One entry of a table-written category, as stored.
 *
 * A mirror of [SecretWord] rather than the type itself: `game/` carries no
 * serialization dependency, and the category is implied by the pack it sits in
 * so it is not written twice.
 */
@Serializable
data class StoredWord(
    val word: String = "",
    val hints: List<String> = emptyList(),
)

/** A table-written category, as stored. The mirror of [WordPack]. */
@Serializable
data class StoredPack(
    val id: String = "",
    val name: String = "",
    val words: List<StoredWord> = emptyList(),
) {
    fun toPack(): WordPack = WordPack(
        id = id,
        name = name,
        words = words.map { SecretWord(word = it.word, hints = it.hints, category = id) },
    )

    companion object {
        fun of(pack: WordPack) = StoredPack(
            id = pack.id,
            name = pack.name,
            words = pack.words.map { StoredWord(word = it.word, hints = it.hints) },
        )
    }
}

/**
 * The table's house rules: set once, to taste, and shared by every game on the
 * device.
 *
 * The split between this and [SavedGame] is the whole point of the settings
 * screen. What changes every single game — who turned up, and therefore how
 * many impostors the count allows — belongs to the game. What a table sets once
 * and rarely touches belongs here.
 */
@Serializable
data class HouseRules(
    val clueLaps: Int = 2,
    val hintsForImpostors: Boolean = true,
    val impostorsKnowEachOther: Boolean = false,
    val lapTimerSeconds: Int = GameSettings.DEFAULT_LAP_TIMER,
    val discussionTimerSeconds: Int? = null,
    val categories: List<String> = WordPacks.categories,
) {
    /** The rules plus one game's table, which is what a round is dealt from. */
    fun settingsFor(game: SavedGame): GameSettings = GameSettings(
        playerNames = game.playerNames,
        impostorCount = game.impostorCount,
        clueLaps = clueLaps,
        hintsForImpostors = hintsForImpostors,
        impostorsKnowEachOther = impostorsKnowEachOther,
        lapTimerSeconds = lapTimerSeconds,
        discussionTimerSeconds = discussionTimerSeconds,
        categories = categories.toSet(),
    )
}

/**
 * One named board: who is playing, and what they have scored so far.
 *
 * Deliberately NOT the round in progress. Writing the secret word to disk would
 * leave it readable after the fact, and a round only lives as long as the phone
 * is being passed around anyway. Leaving a game mid-round therefore keeps the
 * board and drops the round, which is what the home prompt offers.
 */
@Serializable
data class SavedGame(
    val id: String = "",
    val name: String = "",
    /** Epoch millis, for ordering the list and telling the table how stale it is. */
    val updatedAt: Long = 0L,
    val playerNames: List<String> = List(DEFAULT_PLAYERS) { "Player ${it + 1}" },
    val impostorCount: Int = 1,
    val scores: Map<String, Int> = emptyMap(),
    val roundNumber: Int = 0,
    val usedWords: List<String> = emptyList(),
) {
    /**
     * Whether anything has actually happened on this board.
     *
     * A round number without scores is still a game — the impostors can take a
     * round off a second tie and nobody scores — so either one on its own counts.
     */
    val hasBeenPlayed: Boolean get() = roundNumber > 0 || scores.isNotEmpty()

    /** The leading name and its points, or null when nobody has scored. */
    val leader: Pair<String, Int>?
        get() = scores.maxByOrNull { it.value }?.takeIf { it.value > 0 }?.toPair()

    companion object {
        const val DEFAULT_PLAYERS = 5
        const val MAX_NAME = 24
    }
}

/**
 * What survives the app being closed: the house rules, every named board, and
 * the categories the table wrote itself.
 *
 * This is a separate type from [GameSettings] on purpose. `game/` is kept free
 * of every dependency, serialization included, because that is what lets the
 * ruleset be tested without a device and transliterated for the web build.
 * Mapping costs a few lines and keeps that boundary real.
 */
@Serializable
data class SessionSnapshot(
    val version: Int = SCHEMA,
    val rules: HouseRules = HouseRules(),
    val games: List<SavedGame> = emptyList(),
    val customPacks: List<StoredPack> = emptyList(),
) {
    /**
     * Repairs a snapshot before it is trusted.
     *
     * Stored data outlives the code that wrote it: a category can be renamed, a
     * cap can change, a file can be edited. Coercing here means a stale or
     * damaged snapshot costs the table a setting, not a usable app.
     */
    fun repaired(): SessionSnapshot {
        // Packs are repaired before the selection is, because a category only
        // survives if the pack it names did.
        val packs = customPacks
            .map { it.toPack() }
            .mapNotNull { CustomPacks.sanitised(it) }
            .distinctBy { it.id }
            .map { StoredPack.of(it) }
        val selectable = WordPacks.categories.toSet() + packs.map { it.id }
        val known = rules.categories.map { it.lowercase() }.filter { it in selectable }

        val repairedGames = games
            .filter { it.id.isNotBlank() }
            .distinctBy { it.id }
            .map { it.repaired() }
            .sortedByDescending { it.updatedAt }
            // A preferences blob that only ever grows is its own bug. Twenty
            // named boards is far past what a table will keep; the oldest go.
            .take(MAX_GAMES)

        return SessionSnapshot(
            version = SCHEMA,
            rules = rules.copy(
                clueLaps = rules.clueLaps.coerceIn(GameSettings.MIN_LAPS, GameSettings.MAX_LAPS),
                lapTimerSeconds = rules.lapTimerSeconds
                    .takeIf { it in GameSettings.LAP_TIMER_CHOICES }
                    ?: GameSettings.DEFAULT_LAP_TIMER,
                discussionTimerSeconds = rules.discussionTimerSeconds?.coerceIn(30, 300),
                categories = known.ifEmpty { WordPacks.categories },
            ),
            games = repairedGames,
            customPacks = packs,
        )
    }

    /** The table's own categories, ready for the draw. */
    fun packs(): List<WordPack> = customPacks.map { it.toPack() }

    companion object {
        /** 1 was a single unnamed board; 2 is a list of named ones. */
        const val SCHEMA = 2
        const val MAX_GAMES = 20
    }
}

/** Coerces one board's roster into something that can actually be dealt. */
private fun SavedGame.repaired(): SavedGame {
    val names = playerNames
        .map { it.trim() }
        .filter { it.isNotEmpty() }
        .distinct()
        .take(GameSettings.MAX_PLAYERS)
        .ifEmpty { List(GameSettings.MIN_PLAYERS) { "Player ${it + 1}" } }
    val padded = if (names.size >= GameSettings.MIN_PLAYERS) {
        names
    } else {
        names + (names.size until GameSettings.MIN_PLAYERS)
            .map { "Player ${it + 1}" }
            .filter { it !in names }
    }
    val cap = maxOf(1, padded.size / GameSettings.PLAYERS_PER_IMPOSTOR)
    return copy(
        name = name.trim().take(SavedGame.MAX_NAME).ifBlank { "Saved game" },
        playerNames = padded,
        impostorCount = impostorCount.coerceIn(1, cap),
        scores = scores.filterKeys { it.isNotBlank() },
        roundNumber = maxOf(0, roundNumber),
    )
}

/**
 * Version 1 of the stored session: one unnamed board, with the house rules
 * sitting beside it at the top level.
 *
 * Kept as its own type rather than as nullable fields on [SessionSnapshot],
 * which would mean carrying five dead keys in every write for ever. Reading it
 * is the only thing it does; nothing writes this shape again.
 */
@Serializable
data class LegacySnapshot(
    val playerNames: List<String> = List(5) { "Player ${it + 1}" },
    val impostorCount: Int = 1,
    val clueLaps: Int = 2,
    val hintsForImpostors: Boolean = true,
    val impostorsKnowEachOther: Boolean = false,
    val clueTurnTimerSeconds: Int? = null,
    val discussionTimerSeconds: Int? = null,
    val categories: List<String> = WordPacks.categories,
    val scores: Map<String, Int> = emptyMap(),
    val roundNumber: Int = 0,
    val usedWords: List<String> = emptyList(),
    val customPacks: List<StoredPack> = emptyList(),
) {
    /**
     * Folds the one board into the list, keeping its roster and its scoreboard.
     *
     * It is kept whether or not it was ever played: somebody is mid-session as
     * this ships, and a table that typed five names should not find them gone.
     * The name is the one thing version 1 could not hold, so it gets a plain one.
     */
    fun migrate(now: Long): SessionSnapshot = SessionSnapshot(
        version = SessionSnapshot.SCHEMA,
        rules = HouseRules(
            clueLaps = clueLaps,
            hintsForImpostors = hintsForImpostors,
            impostorsKnowEachOther = impostorsKnowEachOther,
            // clueTurnTimerSeconds is deliberately dropped rather than carried
            // across: 15 seconds meant one speaker's turn and would make a
            // five-minute lap start already expired. The default takes over.
            discussionTimerSeconds = discussionTimerSeconds,
            categories = categories,
        ),
        games = listOf(
            SavedGame(
                id = "migrated-v1",
                name = "Saved game",
                updatedAt = now,
                playerNames = playerNames,
                impostorCount = impostorCount,
                scores = scores,
                roundNumber = roundNumber,
                usedWords = usedWords,
            ),
        ),
        customPacks = customPacks,
    )
}
