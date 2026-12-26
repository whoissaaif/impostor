package io.github.whoissaaif.impostor.ui

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import io.github.whoissaaif.impostor.data.SessionSnapshot
import io.github.whoissaaif.impostor.data.SessionStore
import io.github.whoissaaif.impostor.game.CustomPacks
import io.github.whoissaaif.impostor.game.GameSettings
import io.github.whoissaaif.impostor.game.Phase
import io.github.whoissaaif.impostor.game.Player
import io.github.whoissaaif.impostor.game.RoundEngine
import io.github.whoissaaif.impostor.game.RoundState
import io.github.whoissaaif.impostor.game.SecretWord
import io.github.whoissaaif.impostor.game.WordPack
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

    /**
     * Which screen is up when no round is in progress.
     *
     * The app opens on the menu. A round is never persisted, so a cold start
     * always begins here rather than halfway through a game.
     */
    var screen by mutableStateOf(Screen.Menu)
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

    /** The categories this table has written for itself. */
    var customPacks by mutableStateOf<List<WordPack>>(emptyList())
        private set

    /**
     * The category being edited, or null when the editor is closed.
     *
     * Not a [Phase]: `Phase` is the round's flow and nothing else, so putting a
     * settings screen in it would break the one invariant that makes the sealed
     * interface worth having. The editor sits beside the setup screen instead.
     *
     * It holds a half-typed [WordPack] rather than a validated one, because
     * every field is blank the moment it opens. [draftProblems] is what says
     * whether it can be saved.
     */
    var draft by mutableStateOf<WordPack?>(null)
        private set

    /** What the round just finished awarded, for the result screen's chips. */
    var lastAward by mutableStateOf<Map<Int, Int>>(emptyMap())
        private set

    val problems: List<String> get() = buildList {
        addAll(settings.validate())
        // A selection can point at a category that no longer holds anything —
        // a deleted pack, a stored id from an older build. Saying so beats a
        // deal button that does nothing when pressed.
        if (settings.categories.isNotEmpty() &&
            WordPacks.pool(settings.categories, custom = customPacks).isEmpty()
        ) {
            add("The chosen categories have no words")
        }
    }

    /** What stops the open draft being saved, empty when it is ready. */
    val draftProblems: List<String>
        get() = draft?.let { CustomPacks.validate(it, customPacks) }.orEmpty()

    /** Every category id the setup screen can offer, shipped ones first. */
    val categoryIds: List<String> get() = CustomPacks.allCategoryIds(customPacks)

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
            customPacks = snapshot.packs()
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
            store.save(
                SessionSnapshot.of(settings, scores, roundNumber, usedWords, customPacks),
            )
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

    // ----------------------------------------------- the table's own packs

    /** Opens the editor on a blank category. */
    fun newPack() {
        draft = CustomPacks.blankPack()
    }

    /** Opens the editor on one the table already wrote. */
    fun editPack(id: String) {
        draft = customPacks.firstOrNull { it.id == id }
    }

    fun closeEditor() {
        draft = null
    }

    fun setDraftName(name: String) {
        draft = draft?.copy(name = name)
    }

    fun setDraftWord(index: Int, word: String) {
        draft = draft?.mapWord(index) { it.copy(word = word) }
    }

    fun setDraftHint(index: Int, hintIndex: Int, hint: String) {
        draft = draft?.mapWord(index) { entry ->
            val hints = entry.hints.toMutableList()
            while (hints.size <= hintIndex) hints += ""
            hints[hintIndex] = hint
            entry.copy(hints = hints)
        }
    }

    fun addDraftWord() {
        val current = draft ?: return
        if (current.words.size >= CustomPacks.MAX_WORDS) return
        draft = current.copy(words = current.words + CustomPacks.blankWord())
    }

    fun removeDraftWord(index: Int) {
        val current = draft ?: return
        if (index !in current.words.indices) return
        draft = current.copy(words = current.words.filterIndexed { i, _ -> i != index })
    }

    private fun WordPack.mapWord(index: Int, change: (SecretWord) -> SecretWord): WordPack =
        if (index !in words.indices) {
            this
        } else {
            copy(words = words.mapIndexed { i, entry -> if (i == index) change(entry) else entry })
        }

    /**
     * Saves the open draft and selects it.
     *
     * A table that has just written a category wants to play it, so saving one
     * turns it on. Blank rows are dropped: the editor starts with three and
     * nobody should have to tidy up after it.
     */
    fun saveDraft() {
        val current = draft ?: return
        if (draftProblems.isNotEmpty()) return
        val trimmed = current.copy(
            name = current.name.trim(),
            words = current.words
                .filter { it.word.isNotBlank() }
                .map { entry -> entry.copy(word = entry.word.trim(), hints = entry.hints.map { it.trim() }) },
        )
        val existing = customPacks.any { it.id == trimmed.id }
        val saved = if (existing) {
            trimmed.withId(trimmed.id)
        } else {
            trimmed.withId(CustomPacks.idFor(trimmed.name, categoryIds.toSet()))
        }
        customPacks = if (existing) {
            customPacks.map { if (it.id == saved.id) saved else it }
        } else {
            customPacks + saved
        }
        settings = settings.copy(categories = settings.categories + saved.id)
        draft = null
        persistNow()
    }

    /**
     * Forgets a category, and the selection that named it.
     *
     * Dropping the id matters: a selection pointing at a pack that is gone would
     * leave the draw with nothing to pick from.
     */
    fun deletePack(id: String) {
        customPacks = customPacks.filterNot { it.id == id }
        val remaining = settings.categories - id
        settings = settings.copy(
            categories = remaining.ifEmpty { WordPacks.categories.toSet() },
        )
        draft = null
        persistNow()
    }

    /** Trimming the table can leave more impostors than the new size allows. */
    private fun GameSettings.clampImpostors(): GameSettings =
        copy(impostorCount = impostorCount.coerceIn(1, maxImpostors))

    // ---------------------------------------------------------------- round

    fun startRound() {
        if (problems.isNotEmpty()) return

        // Reuse words rather than refuse to deal: a table that has played out a
        // category should not hit a dead end mid-evening.
        var drawn = WordPacks.draw(settings.categories, usedWords, custom = customPacks)
        if (drawn == null) {
            usedWords = emptySet()
            drawn = WordPacks.draw(settings.categories, emptySet(), custom = customPacks)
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
        screen = Screen.NewGame
    }

    // ----------------------------------------------------------- navigation

    /**
     * Whether there is a board worth coming back to.
     *
     * A round number without scores is still a game — a table can play a round
     * the impostors win off a second tie and nobody scores — so either one on
     * its own counts.
     */
    val hasSavedGame: Boolean get() = roundNumber > 0 || scores.isNotEmpty()

    /** Back to the front door, abandoning any round in progress. */
    fun openMenu() {
        round = null
        openCardId = null
        draft = null
        screen = Screen.Menu
    }

    /**
     * Starts over: the scoreboard, the round count and the played words all go.
     *
     * This is the fix for having no way back to zero. [resetScores] has existed
     * since the first commit and nothing on Android ever called it — the setup
     * screen offered no equivalent of the web build's "Clear the board", so a
     * table that had played five rounds was stuck on "Deal round 6" for ever.
     *
     * The roster is deliberately kept: it is usually the same people, and
     * retyping five names to start a fresh board would be its own papercut.
     */
    fun newGame() {
        resetScores()
        screen = Screen.NewGame
    }

    /** Picks the saved board back up, roster, scores and all. */
    fun continueGame() {
        screen = Screen.NewGame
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
        lastAward = emptyMap()
        persistNow()
    }

    private companion object {
        const val DEBOUNCE_MS = 400L
    }
}
