package io.github.whoissaaif.impostor.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.Json
import java.io.IOException

private val Context.sessionDataStore: DataStore<Preferences> by preferencesDataStore(name = "session")

/**
 * Reads and writes the one [SessionSnapshot] the app keeps.
 *
 * The whole snapshot is stored as a single JSON string rather than as separate
 * preference keys, because the two things worth keeping — an ordered list of
 * names and a map of scores — are exactly what a key-value store cannot hold
 * without hand-rolled encoding.
 */
class SessionStore(private val context: Context) {

    private val key = stringPreferencesKey("snapshot")

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    /**
     * Never throws and never emits nothing: an unreadable file or unparseable
     * JSON yields the defaults, so a damaged store cannot stop the app starting.
     */
    val snapshot: Flow<SessionSnapshot> = context.sessionDataStore.data
        .catch { cause ->
            if (cause is IOException) emit(emptyPreferences()) else throw cause
        }
        .map { prefs ->
            val stored = prefs[key] ?: return@map SessionSnapshot()
            runCatching { json.decodeFromString<SessionSnapshot>(stored) }
                .getOrElse { SessionSnapshot() }
                .repaired()
        }

    suspend fun save(snapshot: SessionSnapshot) {
        context.sessionDataStore.edit { prefs ->
            prefs[key] = json.encodeToString(snapshot)
        }
    }
}
