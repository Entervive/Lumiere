package pl.entervive.lumaire.core.network

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import pl.entervive.lumaire.core.model.ArtworkMetadata
import pl.entervive.lumaire.core.model.ConnectedFolder
import pl.entervive.lumaire.core.model.ItemUserMeta
import pl.entervive.lumaire.core.model.MediaFile
import pl.entervive.lumaire.core.model.PlayerEnhancements
import pl.entervive.lumaire.core.model.PlayerSettings
import pl.entervive.lumaire.core.model.SyncSummary
import pl.entervive.lumaire.core.model.UserCollection
import pl.entervive.lumaire.core.model.WatchProgress

/**
 * Persists non-secret library cache and user preferences locally.
 * OAuth access tokens and Firebase ID tokens are intentionally excluded.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class LocalPrefsStore(context: Context) {
    private val prefs = context.getSharedPreferences("lumaire_cache_v1", Context.MODE_PRIVATE)
    private val writeScope = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(1))
    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    fun getServerUrl(): String =
        LumaireConfig.normalizeServerUrl(prefs.getString(KEY_SERVER_URL, LumaireConfig.DEFAULT_SERVER_URL).orEmpty())

    fun setServerUrl(url: String) {
        prefs.edit().putString(KEY_SERVER_URL, LumaireConfig.normalizeServerUrl(url)).apply()
    }

    fun isCloudSyncEnabled(): Boolean = prefs.getBoolean(KEY_CLOUD_SYNC_ENABLED, true)

    fun setCloudSyncEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_CLOUD_SYNC_ENABLED, enabled).apply()
    }

    fun getPreferencesUpdatedAt(): Long = prefs.getLong(KEY_PREFS_UPDATED_AT, 0L)

    fun setPreferencesUpdatedAt(ts: Long) {
        prefs.edit().putLong(KEY_PREFS_UPDATED_AT, ts).apply()
    }

    fun getLastCloudSyncAt(): Long? {
        val v = prefs.getLong(KEY_LAST_CLOUD_SYNC, 0L)
        return if (v > 0L) v else null
    }

    fun setLastCloudSyncAt(ts: Long) {
        prefs.edit().putLong(KEY_LAST_CLOUD_SYNC, ts).apply()
    }

    fun getSettings(): PlayerSettings = readJson(KEY_SETTINGS) ?: PlayerSettings()
    fun saveSettings(settings: PlayerSettings) = writeJson(KEY_SETTINGS, settings)

    fun getEnhancements(): PlayerEnhancements = readJson(KEY_ENHANCEMENTS) ?: PlayerEnhancements()
    fun saveEnhancements(enhancements: PlayerEnhancements) = writeJson(KEY_ENHANCEMENTS, enhancements)

    fun getFolders(): List<ConnectedFolder> = readJson(KEY_FOLDERS) ?: emptyList()
    fun saveFolders(folders: List<ConnectedFolder>) = writeJson(KEY_FOLDERS, folders)

    fun getFiles(): List<MediaFile> = readJson(KEY_FILES) ?: emptyList()
    fun saveFiles(files: List<MediaFile>) = writeJson(KEY_FILES, files)

    fun getSyncSummary(): SyncSummary? = readJson(KEY_SYNC_SUMMARY)
    fun saveSyncSummary(summary: SyncSummary) = writeJson(KEY_SYNC_SUMMARY, summary)

    fun getProgressMap(): Map<String, WatchProgress> = readJson(KEY_PROGRESS) ?: emptyMap()
    fun saveProgressMap(map: Map<String, WatchProgress>) = writeJson(KEY_PROGRESS, map)

    fun getCollections(): List<UserCollection> = readJson(KEY_COLLECTIONS) ?: emptyList()
    fun saveCollections(list: List<UserCollection>) = writeJson(KEY_COLLECTIONS, list)

    fun getCollectionTombstones(): Map<String, Long> = readJson(KEY_COLLECTION_TOMBSTONES) ?: emptyMap()
    fun saveCollectionTombstones(map: Map<String, Long>) = writeJson(KEY_COLLECTION_TOMBSTONES, map)

    fun getUserMetaMap(): Map<String, ItemUserMeta> = readJson(KEY_USER_META) ?: emptyMap()
    fun saveUserMetaMap(map: Map<String, ItemUserMeta>) = writeJson(KEY_USER_META, map)

    fun getArtworkMap(): Map<String, ArtworkMetadata> = readJson(KEY_ARTWORK) ?: emptyMap()
    fun saveArtworkMap(map: Map<String, ArtworkMetadata>) = writeJson(KEY_ARTWORK, map)

    fun clearHistory() {
        writeScope.launch {
            prefs.edit().remove(KEY_PROGRESS).apply()
        }
    }

    fun clearUserData() {
        writeScope.launch {
            prefs.edit()
                .remove(KEY_PREFS_UPDATED_AT)
                .remove(KEY_LAST_CLOUD_SYNC)
                .remove(KEY_SETTINGS)
                .remove(KEY_ENHANCEMENTS)
                .remove(KEY_FOLDERS)
                .remove(KEY_FILES)
                .remove(KEY_SYNC_SUMMARY)
                .remove(KEY_PROGRESS)
                .remove(KEY_COLLECTIONS)
                .remove(KEY_COLLECTION_TOMBSTONES)
                .remove(KEY_USER_META)
                .remove(KEY_ARTWORK)
                .apply()
        }
    }

    private inline fun <reified T> readJson(key: String): T? {
        val raw = prefs.getString(key, null) ?: return null
        return try {
            json.decodeFromString<T>(raw)
        } catch (_: Exception) {
            null
        }
    }

    private inline fun <reified T> writeJson(key: String, value: T) {
        writeScope.launch {
            try {
                prefs.edit().putString(key, json.encodeToString(value)).apply()
            } catch (_: Exception) {
            }
        }
    }

    companion object {
        private const val KEY_SERVER_URL = "server_url"
        private const val KEY_CLOUD_SYNC_ENABLED = "cloud_sync_enabled"
        private const val KEY_PREFS_UPDATED_AT = "prefs_updated_at"
        private const val KEY_LAST_CLOUD_SYNC = "last_cloud_sync_at"
        private const val KEY_SETTINGS = "player_settings"
        private const val KEY_ENHANCEMENTS = "player_enhancements"
        private const val KEY_FOLDERS = "connected_folders"
        private const val KEY_FILES = "media_files"
        private const val KEY_SYNC_SUMMARY = "sync_summary"
        private const val KEY_PROGRESS = "watch_progress"
        private const val KEY_COLLECTIONS = "collections"
        private const val KEY_COLLECTION_TOMBSTONES = "collection_tombstones"
        private const val KEY_USER_META = "user_meta"
        private const val KEY_ARTWORK = "artwork_cache"
    }
}
