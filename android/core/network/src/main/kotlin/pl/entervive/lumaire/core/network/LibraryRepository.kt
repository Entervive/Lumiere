package pl.entervive.lumaire.core.network

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import pl.entervive.lumaire.core.model.ArtworkMetadata
import pl.entervive.lumaire.core.model.CloudSyncStatus
import pl.entervive.lumaire.core.model.ConnectedFolder
import pl.entervive.lumaire.core.model.Dimensions
import pl.entervive.lumaire.core.model.ItemUserMeta
import pl.entervive.lumaire.core.model.LibraryEpisode
import pl.entervive.lumaire.core.model.LibraryItem
import pl.entervive.lumaire.core.model.LibrarySeries
import pl.entervive.lumaire.core.model.MediaFile
import pl.entervive.lumaire.core.model.MediaParser
import pl.entervive.lumaire.core.model.PlayerEnhancements
import pl.entervive.lumaire.core.model.PlayerSettings
import pl.entervive.lumaire.core.model.SyncSummary
import pl.entervive.lumaire.core.model.UpNextEntry
import pl.entervive.lumaire.core.model.UserCollection
import pl.entervive.lumaire.core.model.WatchProgress
import java.util.UUID
import java.util.concurrent.TimeUnit

data class LumaireLibraryState(
    val serverUrl: String = LumaireConfig.DEFAULT_SERVER_URL,
    val folders: List<ConnectedFolder> = emptyList(),
    val files: List<MediaFile> = emptyList(),
    val items: List<LibraryItem> = emptyList(),
    val upNext: List<UpNextEntry> = emptyList(),
    val progressMap: Map<String, WatchProgress> = emptyMap(),
    val collections: List<UserCollection> = emptyList(),
    val userMetaMap: Map<String, ItemUserMeta> = emptyMap(),
    val artworkMap: Map<String, ArtworkMetadata> = emptyMap(),
    val settings: PlayerSettings = PlayerSettings(),
    val enhancements: PlayerEnhancements = PlayerEnhancements(),
    val syncSummary: SyncSummary? = null,
    val isSyncingDrive: Boolean = false,
    val syncProgressText: String = "",
    val syncFoundCount: Int = 0,
    val cloudSyncEnabled: Boolean = true,
    val cloudSyncStatus: CloudSyncStatus = CloudSyncStatus.IDLE,
    val cloudSyncError: String? = null,
    val lastCloudSyncAt: Long? = null,
    val statusMessage: String? = null,
)

class LibraryRepository(context: Context) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    val prefs = LocalPrefsStore(context.applicationContext)
    val secureSession = SecureSessionStore(context.applicationContext)
    val sessions = SessionStore()
    val driveApi = DriveApiClient(httpClient)
    val api = LumaireApiClient(httpClient) { prefs.getServerUrl() }

    private val _state = MutableStateFlow(loadInitialState())
    val state: StateFlow<LumaireLibraryState> = _state.asStateFlow()

    val activeSession: StateFlow<ActiveSession?> = sessions.session

    private val artworkInFlight = mutableSetOf<String>()

    private fun loadInitialState(): LumaireLibraryState {
        val files = prefs.getFiles()
        val userMeta = prefs.getUserMetaMap()
        val progress = prefs.getProgressMap()
        val items = MediaParser.buildLibraryItems(files, userMeta)
        return LumaireLibraryState(
            serverUrl = prefs.getServerUrl(),
            folders = prefs.getFolders(),
            files = files,
            items = items,
            upNext = MediaParser.computeUpNext(items, progress),
            progressMap = progress,
            collections = prefs.getCollections(),
            userMetaMap = userMeta,
            artworkMap = prefs.getArtworkMap(),
            settings = prefs.getSettings(),
            enhancements = prefs.getEnhancements(),
            syncSummary = prefs.getSyncSummary(),
            cloudSyncEnabled = prefs.isCloudSyncEnabled(),
            cloudSyncStatus = if (prefs.isCloudSyncEnabled()) CloudSyncStatus.IDLE else CloudSyncStatus.DISABLED,
            lastCloudSyncAt = prefs.getLastCloudSyncAt(),
        )
    }

    fun setServerUrl(url: String) {
        val normalized = LumaireConfig.normalizeServerUrl(url)
        prefs.setServerUrl(normalized)
        _state.value = _state.value.copy(serverUrl = normalized)
    }

    fun clearStatusMessage() {
        _state.value = _state.value.copy(statusMessage = null)
    }

    fun postMessage(msg: String) {
        _state.value = _state.value.copy(statusMessage = msg)
    }

    suspend fun ensureMediaSession(): String? {
        val current = sessions.current ?: return null
        if (!current.mediaSessionId.isNullOrBlank() && current.mediaSessionExpiresAt > System.currentTimeMillis() + 60_000L) {
            return current.mediaSessionId
        }
        val created = api.createMediaSession(current.driveAccessToken)
        sessions.updateMediaSession(created.sessionId, created.expiresAt)
        return created.sessionId
    }

    suspend fun signOut() {
        val oldSession = sessions.current?.mediaSessionId
        sessions.clear()
        secureSession.clear()
        api.revokeMediaSession(oldSession)
    }

    fun seedFoldersIfEmpty(folders: List<ConnectedFolder>) {
        if (folders.isEmpty() || _state.value.folders.isNotEmpty()) return
        prefs.saveFolders(folders)
        _state.value = _state.value.copy(folders = folders)
    }

    suspend fun hydrateAfterSignIn(
        autoSyncDrive: Boolean = true,
        fallbackToAllVideos: Boolean = false,
    ) {
        runCloudSync()
        val folders = _state.value.folders
        if (!autoSyncDrive) return
        if (folders.isNotEmpty()) {
            syncDrive(folders)
        } else if (fallbackToAllVideos) {
            syncDrive(
                listOf(
                    ConnectedFolder(
                        id = "all-videos",
                        name = "All Drive Videos",
                        isAllVideos = true,
                        selectedAt = java.time.Instant.now().toString(),
                    ),
                ),
            )
        }
    }

    suspend fun runCloudSync() {
        val active = sessions.current ?: return
        if (!prefs.isCloudSyncEnabled()) {
            _state.value = _state.value.copy(cloudSyncStatus = CloudSyncStatus.DISABLED)
            return
        }
        _state.value = _state.value.copy(cloudSyncStatus = CloudSyncStatus.SYNCING, cloudSyncError = null)
        try {
            val remote = api.fetchSyncSnapshot(active.firebaseIdToken, 0L)
            val current = _state.value

            // 1. Preferences & connected folders (LWW)
            var nextSettings = current.settings
            var nextEnhancements = current.enhancements
            var nextFolders = current.folders
            val localPrefTs = prefs.getPreferencesUpdatedAt()
            remote.preferences?.let { rp ->
                if (rp.updatedAt >= localPrefTs) {
                    nextSettings = PlayerSettings(
                        autoplayNext = rp.autoplayNext,
                        defaultSpeed = rp.defaultSpeed,
                        rememberSubtitles = rp.rememberSubtitles,
                        autoSkipIntro = rp.autoSkipIntro,
                        autoSkipRecap = rp.autoSkipRecap,
                    )
                    nextEnhancements = PlayerEnhancements(
                        subtitleStyle = current.enhancements.subtitleStyle.copy(
                            size = rp.subtitleSize,
                            color = rp.subtitleColor,
                            bgOpacity = rp.subtitleBgOpacity,
                            delaySec = rp.subtitleDelaySec,
                        ),
                        av = current.enhancements.av.copy(
                            audioBoost = rp.audioBoost,
                            stereoPan = rp.stereoPan,
                            brightness = rp.brightness,
                            contrast = rp.contrast,
                            saturation = rp.saturation,
                            warmth = rp.warmth,
                        ),
                    )
                    if (rp.connectedFolders.isNotEmpty()) {
                        nextFolders = rp.connectedFolders
                    }
                    prefs.saveSettings(nextSettings)
                    prefs.saveEnhancements(nextEnhancements)
                    prefs.saveFolders(nextFolders)
                    prefs.setPreferencesUpdatedAt(rp.updatedAt)
                }
            }

            // 2. Progress (LWW)
            val nextProgress = current.progressMap.toMutableMap()
            for (rp in remote.progress) {
                val local = nextProgress[rp.fileId]
                if (local == null || rp.updatedAt >= local.updatedAt) {
                    nextProgress[rp.fileId] = rp
                }
            }
            prefs.saveProgressMap(nextProgress)

            // 3. Collections (LWW with soft delete tombstones)
            val tombstones = prefs.getCollectionTombstones().toMutableMap()
            val colMap = current.collections.associateBy { it.id }.toMutableMap()
            for (rc in remote.collections) {
                val local = colMap[rc.id]
                val localTs = maxOf(local?.updatedAt ?: local?.createdAt ?: 0L, tombstones[rc.id] ?: 0L)
                if (rc.updatedAt >= localTs) {
                    if (rc.deleted) {
                        colMap.remove(rc.id)
                        tombstones[rc.id] = rc.updatedAt
                    } else {
                        tombstones.remove(rc.id)
                        colMap[rc.id] = rc
                    }
                }
            }
            val nextCollections = colMap.values.sortedByDescending { it.createdAt }
            prefs.saveCollections(nextCollections)
            prefs.saveCollectionTombstones(tombstones)

            // 4. User metadata & Dimensions
            val nextMeta = current.userMetaMap.toMutableMap()
            for (rm in remote.itemMeta) {
                val localTs = nextMeta[rm.itemId]?.updatedAt ?: 0L
                if (rm.updatedAt >= localTs) {
                    val dims = if (rm.pace != null || rm.mood != null || rm.complexity != null) {
                        Dimensions(rm.pace, rm.mood, rm.complexity)
                    } else {
                        null
                    }
                    nextMeta[rm.itemId] = ItemUserMeta(
                        title = rm.title,
                        year = rm.year,
                        overview = rm.overview,
                        directorNote = rm.directorNote,
                        genres = rm.genres,
                        dimensions = dims,
                        manuallyTagged = rm.manuallyTagged,
                        updatedAt = rm.updatedAt,
                    )
                }
            }
            prefs.saveUserMetaMap(nextMeta)

            // 5. Artwork / IMDb matches (preserving local episode stills)
            val nextArtwork = current.artworkMap.toMutableMap()
            for (ra in remote.artwork) {
                val local = nextArtwork[ra.itemId]
                val localTs = maxOf(local?.updatedAt ?: 0L, local?.fetchedAt ?: 0L)
                val remoteTs = maxOf(ra.updatedAt, ra.fetchedAt)
                if (local == null || (ra.manualMatch && !local.manualMatch) || remoteTs > localTs) {
                    nextArtwork[ra.itemId] = ArtworkMetadata(
                        imdbId = ra.imdbId,
                        matchedTitle = ra.matchedTitle,
                        posterUrl = api.absoluteUrl(ra.posterUrl),
                        backdropUrl = api.absoluteUrl(ra.backdropUrl),
                        overview = ra.overview,
                        cast = ra.cast,
                        genres = ra.genres,
                        year = ra.year,
                        episodes = if (local?.imdbId != null && local.imdbId == ra.imdbId) local.episodes else emptyMap(),
                        manualMatch = ra.manualMatch,
                        found = ra.found,
                        fetchedAt = ra.fetchedAt,
                        updatedAt = ra.updatedAt,
                    )
                }
            }
            prefs.saveArtworkMap(nextArtwork)

            val rebuilt = MediaParser.buildLibraryItems(current.files, nextMeta)
            val now = System.currentTimeMillis()
            prefs.setLastCloudSyncAt(now)
            _state.value = current.copy(
                settings = nextSettings,
                enhancements = nextEnhancements,
                folders = nextFolders,
                progressMap = nextProgress,
                collections = nextCollections,
                userMetaMap = nextMeta,
                artworkMap = nextArtwork,
                items = rebuilt,
                upNext = MediaParser.computeUpNext(rebuilt, nextProgress),
                cloudSyncStatus = CloudSyncStatus.SYNCED,
                lastCloudSyncAt = now,
                cloudSyncError = null,
            )
        } catch (e: Exception) {
            _state.value = _state.value.copy(
                cloudSyncStatus = CloudSyncStatus.ERROR,
                cloudSyncError = e.message ?: "Unable to sync with cloud.",
            )
        }
    }

    suspend fun syncDrive(targetFolders: List<ConnectedFolder> = _state.value.folders) {
        val active = sessions.current ?: return
        if (targetFolders.isEmpty()) {
            _state.value = _state.value.copy(statusMessage = "Select at least one Drive folder first.")
            return
        }
        _state.value = _state.value.copy(
            isSyncingDrive = true,
            syncProgressText = "Connecting to Google Drive…",
            syncFoundCount = 0,
        )
        try {
            val (files, summary, updatedFolders) = driveApi.syncDriveLibrary(
                accessToken = active.driveAccessToken,
                connectedFolders = targetFolders,
                existingFiles = _state.value.files,
                onProgress = { text, count ->
                    _state.value = _state.value.copy(
                        syncProgressText = text,
                        syncFoundCount = count,
                    )
                },
            )
            prefs.saveFiles(files)
            prefs.saveFolders(updatedFolders)
            prefs.saveSyncSummary(summary)
            val now = System.currentTimeMillis()
            prefs.setPreferencesUpdatedAt(now)
            val rebuilt = MediaParser.buildLibraryItems(files, _state.value.userMetaMap)
            _state.value = _state.value.copy(
                files = files,
                folders = updatedFolders,
                syncSummary = summary,
                items = rebuilt,
                upNext = MediaParser.computeUpNext(rebuilt, _state.value.progressMap),
                isSyncingDrive = false,
                syncProgressText = "",
                statusMessage = "Synced ${summary.totalVideos} video${if (summary.totalVideos == 1) "" else "s"}",
            )
            if (prefs.isCloudSyncEnabled()) {
                scope.launch {
                    try {
                        api.putPreferences(
                            active.firebaseIdToken,
                            _state.value.settings,
                            _state.value.enhancements,
                            updatedFolders,
                            now,
                        )
                    } catch (_: Exception) {
                    }
                }
            }
            enrichMissingArtwork(rebuilt)
        } catch (e: AuthExpiredException) {
            _state.value = _state.value.copy(
                isSyncingDrive = false,
                statusMessage = e.message,
            )
            signOut()
        } catch (e: Exception) {
            _state.value = _state.value.copy(
                isSyncingDrive = false,
                statusMessage = e.message ?: "Drive sync failed.",
            )
        }
    }

    fun enrichItemArtwork(item: LibraryItem) {
        val existing = _state.value.artworkMap[item.id]
        val needsSeriesEpisodes = item.kind == "series" && existing?.episodes.isNullOrEmpty()
        if (existing != null && existing.found && !needsSeriesEpisodes) return
        if (!artworkInFlight.add(item.id)) return
        scope.launch {
            try {
                val meta = api.lookupArtwork(
                    title = item.title,
                    kind = item.kind,
                    year = item.year,
                    imdbId = existing?.imdbId,
                    manualMatch = existing?.manualMatch ?: false,
                )
                if (meta.found || existing == null) {
                    val currentMap = _state.value.artworkMap.toMutableMap()
                    currentMap[item.id] = if (existing != null && !meta.found) existing else meta
                    prefs.saveArtworkMap(currentMap)
                    _state.value = _state.value.copy(artworkMap = currentMap)
                }
            } finally {
                artworkInFlight.remove(item.id)
            }
        }
    }

    fun enrichMissingArtwork(items: List<LibraryItem> = _state.value.items) {
        val missing = items.filter { item ->
            val existing = _state.value.artworkMap[item.id]
            existing == null || (item.kind == "series" && existing.found && existing.episodes.isEmpty())
        }.take(24)
        if (missing.isEmpty()) return

        scope.launch {
            for (item in missing) {
                if (!artworkInFlight.add(item.id)) continue
                try {
                    val existingImdb = _state.value.artworkMap[item.id]?.imdbId
                    val meta = api.lookupArtwork(
                        title = item.title,
                        kind = item.kind,
                        year = item.year,
                        imdbId = existingImdb,
                    )
                    val currentMap = _state.value.artworkMap.toMutableMap()
                    currentMap[item.id] = meta
                    prefs.saveArtworkMap(currentMap)
                    _state.value = _state.value.copy(artworkMap = currentMap)
                } finally {
                    artworkInFlight.remove(item.id)
                }
            }
        }
    }

    suspend fun saveManualImdbMatch(item: LibraryItem, imdbId: String) {
        val meta = api.lookupArtwork(
            title = item.title,
            kind = item.kind,
            year = item.year,
            imdbId = imdbId,
            manualMatch = true,
        ).copy(updatedAt = System.currentTimeMillis())
        val map = _state.value.artworkMap.toMutableMap()
        map[item.id] = meta
        prefs.saveArtworkMap(map)
        _state.value = _state.value.copy(
            artworkMap = map,
            statusMessage = "Updated poster match for ${item.title}",
        )
        val active = sessions.current
        if (active != null && prefs.isCloudSyncEnabled()) {
            try {
                api.putArtwork(active.firebaseIdToken, item.id, meta)
            } catch (_: Exception) {
            }
        }
    }

    fun saveProgress(
        item: LibraryItem,
        file: MediaFile,
        episode: LibraryEpisode?,
        positionSec: Double,
        durationSec: Double,
        completedOverride: Boolean? = null,
    ) {
        val completed = completedOverride ?: (durationSec > 30.0 && positionSec / durationSec >= 0.92)
        val now = System.currentTimeMillis()
        val entry = WatchProgress(
            fileId = file.id,
            positionSec = if (completed) durationSec else positionSec.coerceAtLeast(0.0),
            durationSec = durationSec.coerceAtLeast(0.0),
            updatedAt = now,
            completed = completed,
            mediaKind = item.kind,
            title = item.title,
            itemKey = item.id,
            seriesKey = if (item.kind == "series") item.id else null,
            seasonNumber = episode?.seasonNumber,
            episodeNumber = episode?.episodeNumber,
            episodeTitle = episode?.title,
        )
        val map = _state.value.progressMap.toMutableMap()
        map[file.id] = entry
        prefs.saveProgressMap(map)
        _state.value = _state.value.copy(
            progressMap = map,
            upNext = MediaParser.computeUpNext(_state.value.items, map),
        )
        val active = sessions.current
        if (active != null && prefs.isCloudSyncEnabled()) {
            scope.launch {
                try {
                    api.putProgress(active.firebaseIdToken, entry)
                    if (item is LibrarySeries) {
                        MediaParser.computeSeriesState(item, map)?.let { ss ->
                            api.putSeriesState(active.firebaseIdToken, ss)
                        }
                    }
                } catch (_: Exception) {
                }
            }
        }
    }

    fun updateSettings(settings: PlayerSettings) {
        val now = System.currentTimeMillis()
        prefs.saveSettings(settings)
        prefs.setPreferencesUpdatedAt(now)
        _state.value = _state.value.copy(settings = settings)
        pushPreferencesAsync(now)
    }

    fun updateEnhancements(enhancements: PlayerEnhancements) {
        val now = System.currentTimeMillis()
        prefs.saveEnhancements(enhancements)
        prefs.setPreferencesUpdatedAt(now)
        _state.value = _state.value.copy(enhancements = enhancements)
        pushPreferencesAsync(now)
    }

    fun setCloudSyncEnabled(enabled: Boolean) {
        prefs.setCloudSyncEnabled(enabled)
        _state.value = _state.value.copy(
            cloudSyncEnabled = enabled,
            cloudSyncStatus = if (enabled) CloudSyncStatus.IDLE else CloudSyncStatus.DISABLED,
        )
        if (enabled) scope.launch { runCloudSync() }
    }

    private fun pushPreferencesAsync(ts: Long) {
        val active = sessions.current ?: return
        if (!prefs.isCloudSyncEnabled()) return
        scope.launch {
            try {
                api.putPreferences(
                    active.firebaseIdToken,
                    _state.value.settings,
                    _state.value.enhancements,
                    _state.value.folders,
                    ts,
                )
            } catch (_: Exception) {
            }
        }
    }

    fun createCollection(name: String, description: String? = null) {
        val trimmed = name.trim()
        if (trimmed.isEmpty()) return
        val now = System.currentTimeMillis()
        val col = UserCollection(
            id = "col_${UUID.randomUUID().toString().take(8)}",
            name = trimmed.take(120),
            description = description?.trim()?.takeIf { it.isNotEmpty() },
            itemIds = emptyList(),
            createdAt = now,
            updatedAt = now,
            deleted = false,
        )
        val next = listOf(col) + _state.value.collections
        prefs.saveCollections(next)
        _state.value = _state.value.copy(collections = next, statusMessage = "Created “${col.name}”")
        pushCollectionAsync(col)
    }

    fun toggleItemInCollection(collectionId: String, itemId: String) {
        val now = System.currentTimeMillis()
        var updated: UserCollection? = null
        val next = _state.value.collections.map { col ->
            if (col.id != collectionId) return@map col
            val nextIds = if (itemId in col.itemIds) col.itemIds - itemId else col.itemIds + itemId
            col.copy(itemIds = nextIds, updatedAt = now).also { updated = it }
        }
        prefs.saveCollections(next)
        _state.value = _state.value.copy(collections = next)
        updated?.let { pushCollectionAsync(it) }
    }

    fun deleteCollection(collectionId: String) {
        val target = _state.value.collections.find { it.id == collectionId } ?: return
        val now = System.currentTimeMillis()
        val next = _state.value.collections.filterNot { it.id == collectionId }
        val tombs = prefs.getCollectionTombstones().toMutableMap()
        tombs[collectionId] = now
        prefs.saveCollections(next)
        prefs.saveCollectionTombstones(tombs)
        _state.value = _state.value.copy(collections = next)
        pushCollectionAsync(target.copy(deleted = true, updatedAt = now))
    }

    private fun pushCollectionAsync(col: UserCollection) {
        val active = sessions.current ?: return
        if (!prefs.isCloudSyncEnabled()) return
        scope.launch {
            try {
                api.putCollection(active.firebaseIdToken, col)
            } catch (_: Exception) {
            }
        }
    }

    fun clearHistory() {
        prefs.clearHistory()
        _state.value = _state.value.copy(
            progressMap = emptyMap(),
            upNext = emptyList(),
            statusMessage = "Watch history cleared",
        )
    }
}
