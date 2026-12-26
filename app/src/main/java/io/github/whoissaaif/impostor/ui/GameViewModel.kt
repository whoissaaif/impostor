package io.github.whoissaaif.impostor.ui

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import io.github.whoissaaif.impostor.data.SessionSnapshot
import io.github.whoissaaif.impostor.data.SessionStore
import io.github.whoissaaif.impostor.game.GameSettings
import io.github.whoissaaif.impostor.game.Phase
import io.github.whoissaaif.impostor.game.Player
import io.github.whoissaaif.impostor.game.RoundEngine
import io.github.whoissaaif.impostor.game.RoundState
import io.github.whoissaaif.impostor.game.WordPacks
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * Holds the table's session: the settings, the round in progress, and the
 * running scoreboard.
 *
 * The round's own rules are not here — they are in [RoundEngine]. This class
 * only decides *when* to call them, keeps the small amount of state that is
 * about the phone rather than the game, and persists what should outlive the
 * app being closed.
 */
class GameViewModel(application: Application) : AndroidViewModel(application) {

    private val store = SessionStore(application)

    /**
     * Coalesces a burst of edits — typing a name is one change per keystroke —
     * into a single write once the table stops fiddling.
     */
    private val dirty = MutableSharedFlow<Unit>(
        extraBufferCapacity = 1,
        onBufferOverflow = BufferOverflow.DROP_OLDEST,
    )

    var settings by mutableStateOf(
        GameSettings(
            playerNames = List(5) { "Player ${it + 1}" },
            impostorCount = 1,
            categories = WordPacks.categories.toSet(),
        ),
    )
        private set

    /** False until the stored session has been read, to avoid a flash of defaults. */
    var loaded by mutableStateOf(false)
        private set

    /** Null between rounds, which is how the setup screen knows it is up. */
    var round by mutableStateOf<RoundState?>(null)
        private set

    /**
     * Which card is face up during the reveal. Deliberately not part of
     * [RoundState], and never persisted: it is about the device being passed
     * around, not the game.
     */
    var openCardId by mutableStateOf<Int?>(null)
        private set

    /** Points by player name. Names are unique, which [GameSettings] enforces. */
    var scores by mutableStateOf<Map<String, Int>>(emptyMap())
        private set

    /** Words already played, so a table never repeats one. */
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

    init {
        viewModelScope.launch {
            val snapshot = store.snapshot.first()
            settings = snapshot.toSettings()
            scores = snapshot.scores
            roundNumber = snapshot.roundNumber
            usedWords = snapshot.usedWords.toSet()
            loaded = true
        }
        viewModelScope.launch { persistOnIdle() }
    }

    // ----------------------------------------------------------- persistence

    /** Writes once the table stops editing. */
    @OptIn(FlowPreview::class)
    private suspend fun persistOnIdle() {
        dirty.debounce(DEBOUNCE_MS).collect { persistNow() }
    }

    /** Marks the session dirty; the write follows once edits stop. */
    private fun touch() {
        if (loaded) dirty.tryEmit(Unit)
    }

    /** Writes immediately. Used for scoring, which is too valuable to debounce. */
    private fun persistNow() {
        viewModelScope.launch {
            store.save(SessionSnapshot.of(settings, scores, roundNumber, usedWords))
        }
    }

    // ------------------------------------------------------------- settings

    fun setPlayerName(index: Int, name: String) {
        val names = settings.playerNames.toMutableList()
        if (index !in names.indices) return
        names[index] = name
        settings = settings.copy(playerNames = names)
        touch()
    }

    fun addPlayer() {
        if (settings.playerCount >= GameSettings.MAX_PLAYERS) return
        val taken = settings.playerNames.toSet()
        val fresh = generateSequence(settings.playerCount + 1) { it + 1 }
            .map { "Player $it" }
            .first { it !in taken }
        settings = settings.copy(playerNames = settings.playerNames + fresh)
        touch()
    }

    fun removePlayer(index: Int) {
        if (settings.playerCount <= GameSettings.MIN_PLAYERS) return
        val names = settings.playerNames.toMutableList().also { it.removeAt(index) }
        settings = settings.copy(playerNames = names).clampImpostors()
        touch()
    }

    fun setImpostorCount(count: Int) {
        settings = settings.copy(impostorCount = count).clampImpostors()
        touch()
    }

    fun setClueLaps(laps: Int) {
        settings = settings.copy(
            clueLaps = laps.coerceIn(GameSettings.MIN_LAPS, GameSettings.MAX_LAPS),
        )
        touch()
    }

    fun setHints(on: Boolean) {
        settings = settings.copy(hintsForImpostors = on)
        touch()
    }

    fun setImpostorsKnowEachOther(on: Boolean) {
        settings = settings.copy(impostorsKnowEachOther = on)
        touch()
    }

    fun setClueTimer(seconds: Int?) {
        settings = settings.copy(clueTurnTimerSeconds = seconds)
        touch()
    }

    fun setDiscussionTimer(seconds: Int?) {
        settings = settings.copy(discussionTimerSeconds = seconds)
        touch()
    }

    fun toggleCategory(category: String) {
        val next = settings.categories.toMutableSet()
        if (!next.remove(category)) next += category
        // Never let the table deselect everything: there would be nothing to deal.
        if (next.isNotEmpty()) {
            settings = settings.copy(categories = next)
            touch()
        }
    }

    /** Trimming the table can leave more impostors than the new size allows. */
    private fun GameSettings.clampImpostors(): GameSettings =
        copy(impostorCount = impostorCount.coerceIn(1, maxImpostors))

    // ---------------------------------------------------------------- round

    fun startRound() {
        if (problems.isNotEmpty()) return

        // Reuse words rather than refuse to deal: a table that has played out a
        // category should not hit a dead end mid-evening.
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
        touch()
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
        persistNow()
    }

    fun resetScores() {
        scores = emptyMap()
        roundNumber = 0
        usedWords = emptySet()
        persistNow()
    }

    private companion object {
        const val DEBOUNCE_MS = 400L
    }
}
