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
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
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
            decode(stored).repaired()
        }

    /**
     * Reads whichever schema is on disk.
     *
     * Version 1 held one unnamed board with the house rules beside it; version 2
     * holds a list of named boards. The two shapes overlap enough that decoding
     * v1 as v2 would succeed and quietly return an empty list of games — a table
     * five rounds in would open the app to a blank menu — so the version is
     * checked before the shape is chosen, rather than relying on the parse to
     * fail.
     */
    private fun decode(stored: String): SessionSnapshot = runCatching {
        val version = json.parseToJsonElement(stored)
            .jsonObject["version"]?.jsonPrimitive?.intOrNull
            ?: 1
        if (version >= SessionSnapshot.SCHEMA) {
            json.decodeFromString<SessionSnapshot>(stored)
        } else {
            json.decodeFromString<LegacySnapshot>(stored).migrate(System.currentTimeMillis())
        }
    }.getOrElse { SessionSnapshot() }

    suspend fun save(snapshot: SessionSnapshot) {
        context.sessionDataStore.edit { prefs ->
            prefs[key] = json.encodeToString(snapshot)
        }
    }
}
