package io.github.whoissaaif.impostor.ui

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import io.github.whoissaaif.impostor.BuildConfig
import io.github.whoissaaif.impostor.data.HouseRules
import io.github.whoissaaif.impostor.data.SavedGame
import io.github.whoissaaif.impostor.data.SessionSnapshot
import io.github.whoissaaif.impostor.data.SessionStore
import io.github.whoissaaif.impostor.data.StoredPack
import io.github.whoissaaif.impostor.data.UpdateClient
import io.github.whoissaaif.impostor.data.UpdateStatus
import io.github.whoissaaif.impostor.data.Version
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

    private val updates = UpdateClient(application)

    /**
     * Coalesces a burst of edits — typing a name is one change per keystroke —
     * into a single write once the table stops fiddling.
     */
    private val dirty = MutableSharedFlow<Unit>(
        extraBufferCapacity = 1,
        onBufferOverflow = BufferOverflow.DROP_OLDEST,
    )

    /** The table's house rules, shared by every board on the device. */
    var rules by mutableStateOf(HouseRules())
        private set

    /**
     * Every named board, newest first. What "Continue game" lists.
     *
     * [current] is not necessarily one of these: a game that has been named but
     * never dealt is a draft, and joins the list only when the first round is
     * dealt. Otherwise an indecisive table would leave a trail of empty boards.
     */
    var games by mutableStateOf<List<SavedGame>>(emptyList())
        private set

    /** The board being set up or played, or null on the menu. */
    var current by mutableStateOf<SavedGame?>(null)
        private set

    /**
     * What a round is dealt from: the house rules plus whichever board is open.
     *
     * Derived rather than stored, so there is exactly one copy of every setting
     * and no chance of the two drifting. The fallback matters only to a screen
     * that reads it with no game open, which no screen does.
     */
    val settings: GameSettings get() = rules.settingsFor(current ?: SavedGame())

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

    /** Which screen asked for the settings, so backing out returns to it. */
    private var settingsCameFrom = Screen.Menu

    /**
     * Whether the home prompt is up over a round in progress.
     *
     * The prompt replaces the screen rather than sitting on top of it: a table
     * mid-reveal should be in no doubt that the round is about to end, and a
     * card tucked above a grid of face-down cards would be easy to miss and
     * easy to dismiss by accident.
     */
    var leaving by mutableStateOf(false)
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

    /** Points by player name on the open board. Names are unique per game. */
    val scores: Map<String, Int> get() = current?.scores.orEmpty()

    /** Words already played on this board, so a table never repeats one. */
    val usedWords: Set<String> get() = current?.usedWords?.toSet().orEmpty()

    val roundNumber: Int get() = current?.roundNumber ?: 0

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

    /**
     * Where an update check has got to.
     *
     * [UpdateStatus.Idle] until somebody presses the button: the app makes no
     * network request on its own, which is the whole of what it costs to hold
     * the INTERNET permission honestly.
     */
    var updateStatus by mutableStateOf<UpdateStatus>(UpdateStatus.Idle)
        private set

    /** What the round just finished awarded, for the result screen's chips. */
    var lastAward by mutableStateOf<Map<Int, Int>>(emptyMap())
        private set

    val problems: List<String> get() = buildList {
        if (current?.name.isNullOrBlank()) add("Name the game")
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
            rules = snapshot.rules
            games = snapshot.games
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
        val snapshot = SessionSnapshot(
            rules = rules,
            games = games,
            customPacks = customPacks.map { StoredPack.of(it) },
        )
        viewModelScope.launch { store.save(snapshot) }
    }

    /**
     * Rewrites the open board and, if it is already saved, its entry in the list.
     *
     * A board that has not been dealt yet is a draft and stays out of the list;
     * see [games]. [startRound] is what commits one.
     */
    private fun editGame(change: (SavedGame) -> SavedGame) {
        val open = current ?: return
        val next = change(open).copy(updatedAt = System.currentTimeMillis())
        current = next
        if (games.any { it.id == next.id }) {
            games = (listOf(next) + games.filterNot { it.id == next.id })
        }
        touch()
    }

    /** Puts the open board into the list, newest first. */
    private fun commitGame() {
        val open = current ?: return
        games = listOf(open) + games.filterNot { it.id == open.id }
    }

    // ------------------------------------------------------------- settings

    // ------------------------------------------------ this game's own table

    fun setGameName(name: String) = editGame { it.copy(name = name.take(SavedGame.MAX_NAME)) }

    fun setPlayerName(index: Int, name: String) = editGame { game ->
        if (index !in game.playerNames.indices) {
            game
        } else {
            game.copy(playerNames = game.playerNames.mapIndexed { i, old -> if (i == index) name else old })
        }
    }

    fun addPlayer() = editGame { game ->
        if (game.playerNames.size >= GameSettings.MAX_PLAYERS) {
            game
        } else {
            val taken = game.playerNames.toSet()
            val fresh = generateSequence(game.playerNames.size + 1) { it + 1 }
                .map { "Player $it" }
                .first { it !in taken }
            game.copy(playerNames = game.playerNames + fresh)
        }
    }

    fun removePlayer(index: Int) = editGame { game ->
        if (game.playerNames.size <= GameSettings.MIN_PLAYERS) {
            game
        } else {
            game.copy(playerNames = game.playerNames.filterIndexed { i, _ -> i != index })
                .clampImpostors()
        }
    }

    fun setImpostorCount(count: Int) = editGame { it.copy(impostorCount = count).clampImpostors() }

    // --------------------------------------------------------- house rules

    fun setClueLaps(laps: Int) {
        rules = rules.copy(clueLaps = laps.coerceIn(GameSettings.MIN_LAPS, GameSettings.MAX_LAPS))
        touch()
    }

    fun setHints(on: Boolean) {
        rules = rules.copy(hintsForImpostors = on)
        touch()
    }

    fun setImpostorsKnowEachOther(on: Boolean) {
        rules = rules.copy(impostorsKnowEachOther = on)
        touch()
    }

    /**
     * How long a clue lap runs. Not optional: nothing else ends a lap.
     *
     * Anything outside the three choices is refused rather than coerced — a
     * clamped value would be a lap length nobody picked.
     */
    fun setLapTimer(seconds: Int) {
        if (seconds !in GameSettings.LAP_TIMER_CHOICES) return
        rules = rules.copy(lapTimerSeconds = seconds)
        touch()
    }

    fun setDiscussionTimer(seconds: Int?) {
        rules = rules.copy(discussionTimerSeconds = seconds)
        touch()
    }

    fun toggleCategory(category: String) {
        val next = rules.categories.toMutableList()
        if (!next.remove(category)) next += category
        // Never let the table deselect everything: there would be nothing to deal.
        if (next.isNotEmpty()) {
            rules = rules.copy(categories = next)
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
        if (saved.id !in rules.categories) rules = rules.copy(categories = rules.categories + saved.id)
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
        val remaining = rules.categories - id
        rules = rules.copy(categories = remaining.ifEmpty { WordPacks.categories })
        draft = null
        persistNow()
    }

    /** Trimming the table can leave more impostors than the new size allows. */
    private fun SavedGame.clampImpostors(): SavedGame {
        val cap = maxOf(1, playerNames.size / GameSettings.PLAYERS_PER_IMPOSTOR)
        return copy(impostorCount = impostorCount.coerceIn(1, cap))
    }

    // ---------------------------------------------------------------- round

    fun startRound() {
        if (problems.isNotEmpty()) return
        val open = current ?: return

        // Reuse words rather than refuse to deal: a table that has played out a
        // category should not hit a dead end mid-evening.
        val played = open.usedWords.toSet()
        var drawn = WordPacks.draw(settings.categories, played, custom = customPacks)
        val reused = drawn == null
        if (reused) {
            drawn = WordPacks.draw(settings.categories, emptySet(), custom = customPacks)
        }
        val secret = drawn ?: return

        editGame { game ->
            game.copy(
                usedWords = if (reused) listOf(secret.word.lowercase())
                else game.usedWords + secret.word.lowercase(),
                roundNumber = game.roundNumber + 1,
            )
        }
        // Dealing is what turns a named draft into a saved game.
        commitGame()
        lastAward = emptyMap()
        openCardId = null
        round = RoundEngine.deal(settings, secret)
        persistNow()
    }

    fun backToSetup() {
        round = null
        openCardId = null
        screen = Screen.NewGame
    }

    /** Asks whether to keep the board before leaving a round. */
    fun askToLeave() {
        if (round != null) leaving = true
    }

    /** Dismisses the prompt and goes back to the round. */
    fun keepPlaying() {
        leaving = false
    }

    /**
     * Leaves a round in progress, keeping the board.
     *
     * The round itself is dropped rather than saved: the secret word is never
     * written to storage, which is the whole reason a round outlives nothing.
     * The board — its name, roster and scoreboard — is already saved, and the
     * round just dealt still counts as played.
     */
    fun saveAndLeave() {
        persistNow()
        openMenu()
    }

    /**
     * Leaves a round in progress and undoes the deal.
     *
     * The round number goes back and the word returns to the pool, so an
     * abandoned round costs the table nothing. Points cannot be affected:
     * nothing is banked until a round is over.
     */
    fun abandonRound() {
        val word = round?.secret?.word?.lowercase()
        editGame { game ->
            game.copy(
                roundNumber = maxOf(0, game.roundNumber - 1),
                usedWords = game.usedWords.filterNot { it == word },
            )
        }
        persistNow()
        openMenu()
    }

    // ----------------------------------------------------------- navigation

    /** Whether there is a board worth coming back to. */
    val hasSavedGame: Boolean get() = games.isNotEmpty()

    /** Back to the front door, abandoning any round in progress. */
    fun openMenu() {
        round = null
        openCardId = null
        draft = null
        current = null
        leaving = false
        screen = Screen.Menu
    }

    /**
     * Names a fresh board and opens it.
     *
     * It is a draft until the first round is dealt: see [games]. The roster is
     * copied from the most recent board, because it is usually the same people
     * and retyping five names to start a fresh one would be its own papercut.
     */
    fun newGame() {
        val previous = games.firstOrNull()
        current = SavedGame(
            id = freshId(),
            name = freshName(),
            updatedAt = System.currentTimeMillis(),
            playerNames = previous?.playerNames ?: List(SavedGame.DEFAULT_PLAYERS) { "Player ${it + 1}" },
            impostorCount = previous?.impostorCount ?: 1,
        )
        round = null
        openCardId = null
        screen = Screen.NewGame
    }

    /** Opens the list of saved boards. */
    fun openSavedGames() {
        screen = Screen.Continue
    }

    /**
     * Opens the house rules.
     *
     * Reachable from the menu and from the new-game screen, and it returns to
     * whichever of the two asked: a table changing the laps mid-setup should
     * not lose the names it has just typed. [openSettings] therefore remembers
     * where it came from rather than always going back to the menu.
     */
    fun openSettings() {
        settingsCameFrom = screen
        screen = Screen.Settings
    }

    /** Back out of the settings, to whichever screen opened them. */
    fun closeSettings() {
        screen = if (current == null) Screen.Menu else settingsCameFrom
        settingsCameFrom = Screen.Menu
    }

    /** Whether the house rules are untouched, which is what greys out the reset. */
    val rulesAreDefault: Boolean get() = rules == HouseRules()

    /**
     * Puts every house rule back to its default.
     *
     * The table's own categories are deliberately kept: they are content, not a
     * setting, and losing an evening's typing to a reset button would be
     * unforgivable. Only the selection goes back to the shipped packs.
     */
    fun restoreDefaultRules() {
        rules = HouseRules()
        persistNow()
    }

    /** Picks a saved board back up, roster, scores and all. */
    fun openGame(id: String) {
        val game = games.firstOrNull { it.id == id } ?: return
        current = game
        round = null
        openCardId = null
        screen = Screen.NewGame
    }

    /** Forgets a board. The open one goes with it, if that is the one named. */
    fun deleteGame(id: String) {
        games = games.filterNot { it.id == id }
        if (current?.id == id) current = null
        persistNow()
    }

    /** "Game 3", or the next number that is not already taken. */
    private fun freshName(): String {
        val taken = games.map { it.name.trim().lowercase() }.toSet()
        return generateSequence(games.size + 1) { it + 1 }
            .map { "Game $it" }
            .first { it.lowercase() !in taken }
    }

    /**
     * An id unique within the list. The clock is enough — two boards cannot be
     * created in the same millisecond by one pair of thumbs — and the fallback
     * covers a clock that went backwards.
     */
    private fun freshId(): String {
        val now = System.currentTimeMillis()
        val taken = games.map { it.id }.toSet()
        return generateSequence(now) { it + 1 }.map { "g$it" }.first { it !in taken }
    }

    // --------------------------------------------------------------- reveal

    fun openCard(playerId: Int) {
        if (round?.phase is Phase.Reveal) openCardId = playerId
    }

    /**
     * Closes the open card without marking it seen, for the back gesture.
     *
     * Back means "I opened the wrong one", so the card stays unread and can be
     * opened again. Marking it seen here would let one mis-tap cost a player
     * their word for the whole round, with nothing on screen to say why.
     */
    fun closeCard() {
        openCardId = null
    }

    /** Closes the open card and marks it seen, which may open the first lap. */
    fun confirmCardSeen() {
        val state = round ?: return
        val id = openCardId ?: return
        openCardId = null
        round = RoundEngine.markSeen(state, id)
    }

    // ------------------------------------------------------------ clue laps

    /**
     * Closes the lap, from the timer running out or the table saying so.
     *
     * Ignored unless a lap really is open: the timer's effect and the button
     * can both fire at the moment the lap turns over, and [RoundEngine] fails
     * loudly on a wrong-phase call rather than absorbing one.
     */
    fun endLap() {
        val state = round ?: return
        if (state.phase !is Phase.Clue) return
        round = RoundEngine.endLap(state)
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
        editGame { game ->
            val banked = game.scores.toMutableMap()
            award.forEach { (id, points) ->
                val name = state.player(id).name
                banked[name] = (banked[name] ?: 0) + points
            }
            game.copy(scores = banked)
        }
        persistNow()
    }

    // --------------------------------------------------------------- updates

    /**
     * Asks GitHub for the latest release and compares it with this build.
     *
     * Nothing is downloaded here. A check that silently fetched three megabytes
     * would be a different thing from the one the button offers.
     */
    fun checkForUpdate() {
        if (updateStatus is UpdateStatus.Checking || updateStatus is UpdateStatus.Downloading) return
        updateStatus = UpdateStatus.Checking
        viewModelScope.launch {
            updateStatus = updates.latest().fold(
                onSuccess = { release ->
                    if (Version.isNewer(release.tag, BuildConfig.VERSION_NAME)) {
                        UpdateStatus.Available(release, release.apk)
                    } else {
                        UpdateStatus.UpToDate(BuildConfig.VERSION_NAME)
                    }
                },
                onFailure = { UpdateStatus.Failed(it.message ?: "The check did not finish") },
            )
        }
    }

    /**
     * Downloads the APK and hands it to the system installer.
     *
     * The install prompt after this is the OS's own and cannot be skipped, so
     * [UpdateStatus.Handed] is as far as the app can report. An update also
     * only installs over this one if both are signed with the same key: a
     * sideloaded debug build has to be uninstalled first, which is the OS
     * refusing rather than anything here going wrong.
     */
    fun downloadUpdate() {
        val available = updateStatus as? UpdateStatus.Available ?: return
        val asset = available.asset ?: return
        updateStatus = UpdateStatus.Downloading(0)
        viewModelScope.launch {
            val file = updates.download(asset) { percent ->
                updateStatus = UpdateStatus.Downloading(percent)
            }
            updateStatus = file.fold(
                onSuccess = { apk ->
                    updates.install(apk).fold(
                        onSuccess = { UpdateStatus.Handed },
                        onFailure = {
                            UpdateStatus.Failed(it.message ?: "Nothing on this phone installs packages")
                        },
                    )
                },
                onFailure = { UpdateStatus.Failed(it.message ?: "The download did not finish") },
            )
        }
    }

    /** Whether this app may hand a package to the installer yet. */
    fun canInstallUpdates(): Boolean = updates.canInstall()

    /** Opens the settings page that grants it. */
    fun requestInstallPermission() {
        updates.requestInstallPermission()
    }

    fun dismissUpdate() {
        updateStatus = UpdateStatus.Idle
    }

    private companion object {
        const val DEBOUNCE_MS = 400L
    }
}
