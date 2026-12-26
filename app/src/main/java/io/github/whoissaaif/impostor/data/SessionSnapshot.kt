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
 * What survives the app being closed: the table's settings and their running
 * scoreboard.
 *
 * Deliberately NOT the round in progress. Writing the secret word to disk would
 * leave it readable after the fact, and a round only lives as long as the phone
 * is being passed around anyway.
 *
 * This is a separate type from [GameSettings] on purpose. `game/` is kept free
 * of every dependency, serialization included, because that is what lets the
 * ruleset be tested without a device and transliterated for the web build.
 * Mapping costs a few lines and keeps that boundary real.
 */
@Serializable
data class SessionSnapshot(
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
     * Repairs a snapshot before it is trusted.
     *
     * Stored data outlives the code that wrote it: a category can be renamed, a
     * cap can change, a file can be edited. Coercing here means a stale or
     * damaged snapshot costs the table a setting, not a usable app.
     */
    fun repaired(): SessionSnapshot {
        val names = playerNames
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
            .take(GameSettings.MAX_PLAYERS)
            .ifEmpty { List(3) { "Player ${it + 1}" } }
        val padded = if (names.size >= GameSettings.MIN_PLAYERS) {
            names
        } else {
            names + (names.size until GameSettings.MIN_PLAYERS).map { "Player ${it + 1}" }
                .filter { it !in names }
        }
        // Packs are repaired before the selection is, because a category only
        // survives if the pack it names did.
        val packs = customPacks
            .map { it.toPack() }
            .mapNotNull { CustomPacks.sanitised(it) }
            .distinctBy { it.id }
            .map { StoredPack.of(it) }
        val selectable = WordPacks.categories.toSet() + packs.map { it.id }
        val known = categories.map { it.lowercase() }.filter { it in selectable }
        val cap = maxOf(1, padded.size / GameSettings.PLAYERS_PER_IMPOSTOR)
        return copy(
            playerNames = padded,
            impostorCount = impostorCount.coerceIn(1, cap),
            clueLaps = clueLaps.coerceIn(GameSettings.MIN_LAPS, GameSettings.MAX_LAPS),
            clueTurnTimerSeconds = clueTurnTimerSeconds?.coerceIn(5, 60),
            discussionTimerSeconds = discussionTimerSeconds?.coerceIn(30, 300),
            categories = known.ifEmpty { WordPacks.categories },
            scores = scores.filterKeys { it.isNotBlank() },
            customPacks = packs,
        )
    }

    /** The table's own categories, ready for the draw. */
    fun packs(): List<WordPack> = customPacks.map { it.toPack() }

    fun toSettings(): GameSettings = GameSettings(
        playerNames = playerNames,
        impostorCount = impostorCount,
        clueLaps = clueLaps,
        hintsForImpostors = hintsForImpostors,
        impostorsKnowEachOther = impostorsKnowEachOther,
        clueTurnTimerSeconds = clueTurnTimerSeconds,
        discussionTimerSeconds = discussionTimerSeconds,
        categories = categories.toSet(),
    )

    companion object {
        fun of(
            settings: GameSettings,
            scores: Map<String, Int>,
            roundNumber: Int,
            usedWords: Set<String>,
            customPacks: List<WordPack>,
        ) = SessionSnapshot(
            playerNames = settings.playerNames,
            impostorCount = settings.impostorCount,
            clueLaps = settings.clueLaps,
            hintsForImpostors = settings.hintsForImpostors,
            impostorsKnowEachOther = settings.impostorsKnowEachOther,
            clueTurnTimerSeconds = settings.clueTurnTimerSeconds,
            discussionTimerSeconds = settings.discussionTimerSeconds,
            categories = settings.categories.toList(),
            scores = scores,
            roundNumber = roundNumber,
            usedWords = usedWords.toList(),
            customPacks = customPacks.map { StoredPack.of(it) },
        )
    }
}
