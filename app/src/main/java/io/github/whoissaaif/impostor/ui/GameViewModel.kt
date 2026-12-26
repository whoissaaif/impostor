package io.github.whoissaaif.impostor.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import io.github.whoissaaif.impostor.game.GameSettings
import io.github.whoissaaif.impostor.game.Phase
import io.github.whoissaaif.impostor.game.Player
import io.github.whoissaaif.impostor.game.RoundEngine
import io.github.whoissaaif.impostor.game.RoundState
import io.github.whoissaaif.impostor.game.WordPacks

/**
 * Holds the table's session: the settings, the round in progress, and the
 * running scoreboard.
 *
 * The round's own rules are not here — they are in [RoundEngine]. This class
 * only decides *when* to call them, and keeps the small amount of state that is
 * about the phone rather than the game: which card is currently flipped face up.
 */
class GameViewModel : ViewModel() {

    var settings by mutableStateOf(
        GameSettings(
            playerNames = List(5) { "Player ${it + 1}" },
            impostorCount = 1,
            categories = WordPacks.categories.toSet(),
        ),
    )
        private set

    /** Null between rounds, which is how the setup screen knows it is up. */
    var round by mutableStateOf<RoundState?>(null)
        private set

    /**
     * Which card is face up during the reveal. Deliberately not part of
     * [RoundState]: it is about the device being passed around, not the game,
     * and it must never be persisted anywhere the secret could be read back.
     */
    var openCardId by mutableStateOf<Int?>(null)
        private set

    /** Points by player name. Names are unique, which [GameSettings] enforces. */
    var scores by mutableStateOf<Map<String, Int>>(emptyMap())
        private set

    /** Words already played this session, so a table never repeats one. */
    var usedWords by mutableStateOf<Set<String>>(emptySet())
        private set

    var roundNumber by mutableStateOf(0)
        private set

    /** What the round just finished awarded, for the result screen's chips. */
    var lastAward by mutableStateOf<Map<Int, Int>>(emptyMap())
        private set

    val problems: List<String> get() = settings.validate()

    /** Whose turn it is to cast a private ballot, derived rather than stored. */
    val currentVoter: Player?
        get() {
            val state = round ?: return null
            val vote = state.phase as? Phase.Vote ?: return null
            return state.alive.firstOrNull { it.id !in vote.ballots }
        }

    // ------------------------------------------------------------- settings

    fun setPlayerName(index: Int, name: String) {
        val names = settings.playerNames.toMutableList()
        if (index !in names.indices) return
        names[index] = name
        settings = settings.copy(playerNames = names)
    }

    fun addPlayer() {
        if (settings.playerCount >= GameSettings.MAX_PLAYERS) return
        val taken = settings.playerNames.toSet()
        val fresh = generateSequence(settings.playerCount + 1) { it + 1 }
            .map { "Player $it" }
            .first { it !in taken }
        settings = settings.copy(playerNames = settings.playerNames + fresh)
    }

    fun removePlayer(index: Int) {
        if (settings.playerCount <= GameSettings.MIN_PLAYERS) return
        val names = settings.playerNames.toMutableList().also { it.removeAt(index) }
        settings = settings.copy(playerNames = names).clampImpostors()
    }

    fun setImpostorCount(count: Int) {
        settings = settings.copy(impostorCount = count).clampImpostors()
    }

    fun setClueLaps(laps: Int) {
        settings = settings.copy(
            clueLaps = laps.coerceIn(GameSettings.MIN_LAPS, GameSettings.MAX_LAPS),
        )
    }

    fun setHints(on: Boolean) {
        settings = settings.copy(hintsForImpostors = on)
    }

    fun setImpostorsKnowEachOther(on: Boolean) {
        settings = settings.copy(impostorsKnowEachOther = on)
    }

    fun setClueTimer(seconds: Int?) {
        settings = settings.copy(clueTurnTimerSeconds = seconds)
    }

    fun setDiscussionTimer(seconds: Int?) {
        settings = settings.copy(discussionTimerSeconds = seconds)
    }

    fun toggleCategory(category: String) {
        val next = settings.categories.toMutableSet()
        if (!next.remove(category)) next += category
        // Never let the table deselect everything: there would be nothing to deal.
        if (next.isNotEmpty()) settings = settings.copy(categories = next)
    }

    /** Trimming the table can leave more impostors than the new size allows. */
    private fun GameSettings.clampImpostors(): GameSettings =
        copy(impostorCount = impostorCount.coerceIn(1, maxImpostors))

    // ---------------------------------------------------------------- round

    fun startRound() {
        if (problems.isNotEmpty()) return

        // Fall back to reusing words rather than refusing to deal: a table that
        // has played out a category should not hit a dead end mid-evening.
        var drawn = WordPacks.draw(settings.categories, usedWords)
        if (drawn == null) {
            usedWords = emptySet()
            drawn = WordPacks.draw(settings.categories, emptySet())
        }
        val secret = drawn ?: return

        usedWords = usedWords + secret.word.lowercase()
        roundNumber += 1
        lastAward = emptyMap()
        openCardId = null
        round = RoundEngine.deal(settings, secret)
    }

    fun backToSetup() {
        round = null
        openCardId = null
    }

    // --------------------------------------------------------------- reveal

    fun openCard(playerId: Int) {
        if (round?.phase is Phase.Reveal) openCardId = playerId
    }

    /** Closes the open card and marks it seen, which may open the first lap. */
    fun confirmCardSeen() {
        val state = round ?: return
        val id = openCardId ?: return
        openCardId = null
        round = RoundEngine.markSeen(state, id)
    }

    // ------------------------------------------------------------ clue laps

    fun nextSpeaker() {
        round = round?.let { RoundEngine.advanceSpeaker(it) }
    }

    fun openVote() {
        round = round?.let { RoundEngine.openVote(it) }
    }

    // --------------------------------------------------------------- voting

    /** Records the current voter's ballot and counts up once the last is in. */
    fun castBallot(suspectId: Int) {
        val state = round ?: return
        val voter = currentVoter ?: return
        round = RoundEngine.castBallot(state, voter.id, suspectId)
    }

    fun closeVote() {
        val state = round ?: return
        if (RoundEngine.voteComplete(state)) round = RoundEngine.closeVote(state)
    }

    fun startTieBreakLap() {
        round = round?.let { RoundEngine.startTieBreakLap(it) }
    }

    fun resolveElimination() {
        round = round?.let { RoundEngine.resolveElimination(it) }
    }

    // ----------------------------------------------------------- final guess

    fun submitGuess(guess: String) {
        val state = round ?: return
        val finished = RoundEngine.submitGuess(state, guess)
        round = finished
        bank(finished)
    }

    /** Called by screens that reach [Phase.Over] without a guess being made. */
    fun bankIfFinished() {
        val state = round ?: return
        if (state.phase is Phase.Over && lastAward.isEmpty()) bank(state)
    }

    private fun bank(state: RoundState) {
        val award = RoundEngine.awardPoints(state)
        lastAward = award
        scores = scores.toMutableMap().apply {
            award.forEach { (id, points) ->
                val name = state.player(id).name
                this[name] = (this[name] ?: 0) + points
            }
        }
    }

    fun resetScores() {
        scores = emptyMap()
        roundNumber = 0
        usedWords = emptySet()
    }
}
