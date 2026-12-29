package pl.entervive.lumaire.core.network

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.OkHttpClient
import pl.entervive.lumaire.core.model.ALL_VIDEOS_FOLDER_ID
import pl.entervive.lumaire.core.model.ArtworkMetadata
import pl.entervive.lumaire.core.model.CloudSyncStatus
import pl.entervive.lumaire.core.model.ConnectedFolder
import pl.entervive.lumaire.core.model.Dimensions
import pl.entervive.lumaire.core.model.ItemUserMeta
import pl.entervive.lumaire.core.model.LibraryEpisode
import pl.entervive.lumaire.core.model.LibraryItem
import pl.entervive.lumaire.core.model.LibraryMovie
import pl.entervive.lumaire.core.model.LibrarySeries
import pl.entervive.lumaire.core.model.MediaFile
import pl.entervive.lumaire.core.model.MediaParser
import pl.entervive.lumaire.core.model.PlayerEnhancements
import pl.entervive.lumaire.core.model.PlayerSettings
import pl.entervive.lumaire.core.model.SeriesStateRecord
import pl.entervive.lumaire.core.model.SyncSummary
import pl.entervive.lumaire.core.model.UpNextEntry
import pl.entervive.lumaire.core.model.UserCollection
import pl.entervive.lumaire.core.model.WatchProgress
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.math.abs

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
    private val syncMutex = Mutex()
    private val lastPushedProgress = mutableMapOf<String, Pair<Double, Boolean>>()

    var onRefreshFirebaseToken: (suspend () -> String?)? = null
    var onRefreshDriveToken: (suspend () -> String?)? = null
    var onSessionLost: (() -> Unit)? = null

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
        sessions.clearMediaSession()
        _state.value = _state.value.copy(
            serverUrl = normalized,
            statusMessage = "Server updated — streaming session will reconnect.",
        )
    }

    fun clearStatusMessage() {
        _state.value = _state.value.copy(statusMessage = null)
    }

    fun postMessage(msg: String) {
        _state.value = _state.value.copy(statusMessage = msg)
    }

    suspend fun <T> withValidFirebaseToken(block: suspend (String) -> T): T {
        val cur = sessions.current ?: throw SyncAuthExpiredException()
        val now = System.currentTimeMillis()
        var token = cur.firebaseIdToken
        if (cur.firebaseTokenExpiresAt > 0L && now >= cur.firebaseTokenExpiresAt - 120_000L) {
            onRefreshFirebaseToken?.invoke()?.let { token = it }
        }
        return try {
            block(token)
        } catch (e: SyncAuthExpiredException) {
            val refreshed = onRefreshFirebaseToken?.invoke() ?: throw e
            block(refreshed)
        }
    }

    suspend fun <T> withValidDriveToken(block: suspend (String) -> T): T {
        val cur = sessions.current ?: throw AuthExpiredException()
        val now = System.currentTimeMillis()
        var token = cur.driveAccessToken
        if (cur.driveTokenExpiresAt > 0L && now >= cur.driveTokenExpiresAt - 120_000L) {
            onRefreshDriveToken?.invoke()?.let { token = it }
        }
        return try {
            block(token)
        } catch (e: AuthExpiredException) {
            val refreshed = onRefreshDriveToken?.invoke() ?: throw e
            block(refreshed)
        }
    }

    suspend fun ensureMediaSession(forceRefresh: Boolean = false): String? {
        val current = sessions.current ?: return null
        if (
            !forceRefresh &&
            !current.mediaSessionId.isNullOrBlank() &&
            current.mediaSessionExpiresAt > System.currentTimeMillis() + 60_000L
        ) {
            return current.mediaSessionId
        }
        return withValidDriveToken { driveToken ->
            val created = api.createMediaSession(driveToken)
            sessions.updateMediaSession(created.sessionId, created.expiresAt)
            created.sessionId
        }
    }

    suspend fun signOut() {
        val oldSession = sessions.current?.mediaSessionId
        sessions.clear()
        secureSession.clear()
        prefs.clearUserData()
        lastPushedProgress.clear()
        artworkInFlight.clear()
        _state.value = LumaireLibraryState(
            serverUrl = prefs.getServerUrl(),
            cloudSyncEnabled = prefs.isCloudSyncEnabled(),
            cloudSyncStatus = if (prefs.isCloudSyncEnabled()) CloudSyncStatus.IDLE else CloudSyncStatus.DISABLED,
        )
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
                        id = ALL_VIDEOS_FOLDER_ID,
                        name = "All Drive Videos",
                        isAllVideos = true,
                        selectedAt = java.time.Instant.now().toString(),
                    ),
                ),
            )
        }
    }

    suspend fun runCloudSync() = syncMutex.withLock {
        if (sessions.current == null) return@withLock
        if (!prefs.isCloudSyncEnabled()) {
            _state.value = _state.value.copy(cloudSyncStatus = CloudSyncStatus.DISABLED)
            return@withLock
        }
        val sinceMs = prefs.getLastCloudSyncAt() ?: 0L
        _state.value = _state.value.copy(cloudSyncStatus = CloudSyncStatus.SYNCING, cloudSyncError = null)
        try {
            val remote = withValidFirebaseToken { token ->
                api.fetchSyncSnapshot(token, sinceMs)
            }
            // Read live state AFTER suspend call so concurrent playback progress writes are not clobbered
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

            // 2. Progress (LWW + collect newer local records to push back)
            val remoteProgById = remote.progress.associateBy { it.fileId }
            val nextProgress = current.progressMap.toMutableMap()
            for (rp in remote.progress) {
                val local = nextProgress[rp.fileId]
                if (local == null || rp.updatedAt >= local.updatedAt) {
                    nextProgress[rp.fileId] = rp
                }
            }
            val progressToPush = nextProgress.values.filter { lp ->
                val rp = remoteProgById[lp.fileId]
                (rp != null && lp.updatedAt > rp.updatedAt) || (rp == null && lp.updatedAt > sinceMs && sinceMs > 0L)
            }.take(25)
            prefs.saveProgressMap(nextProgress)

            // 3. Collections (LWW with soft delete tombstones)
            val remoteColById = remote.collections.associateBy { it.id }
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
            val collectionsToPush = colMap.values.filter { lc ->
                val rc = remoteColById[lc.id]
                (rc != null && lc.updatedAt > rc.updatedAt) || (rc == null && lc.updatedAt > sinceMs && sinceMs > 0L)
            }.take(10)
            val nextCollections = colMap.values.sortedByDescending { it.createdAt }
            prefs.saveCollections(nextCollections)
            prefs.saveCollectionTombstones(tombstones)

            // 4. User metadata & Dimensions
            val remoteMetaById = remote.itemMeta.associateBy { it.itemId }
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
            val metaToPush = nextMeta.entries.filter { (id, lm) ->
                val rm = remoteMetaById[id]
                (rm != null && lm.updatedAt > rm.updatedAt) || (rm == null && lm.updatedAt > sinceMs && sinceMs > 0L)
            }.take(10).map { (id, m) ->
                SyncItemMetaDto(
                    itemId = id,
                    title = m.title,
                    year = m.year,
                    overview = m.overview,
                    directorNote = m.directorNote,
                    genres = m.genres,
                    pace = m.dimensions?.pace,
                    mood = m.dimensions?.mood,
                    complexity = m.dimensions?.complexity,
                    manuallyTagged = m.manuallyTagged,
                    updatedAt = m.updatedAt,
                )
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
            val now = if (remote.serverNow > 0L) remote.serverNow else System.currentTimeMillis()
            prefs.setLastCloudSyncAt(now)
            _state.value = _state.value.copy(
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

            if (progressToPush.isNotEmpty() || collectionsToPush.isNotEmpty() || metaToPush.isNotEmpty()) {
                val seriesToPush = mutableListOf<SeriesStateRecord>()
                for (it in rebuilt) {
                    if (it is LibrarySeries && progressToPush.any { p -> p.seriesKey == it.id }) {
                        MediaParser.computeSeriesState(it, nextProgress)?.let { seriesToPush += it }
                    }
                }
                try {
                    withValidFirebaseToken { token ->
                        api.postSyncBatch(
                            token,
                            SyncBatchPayload(
                                progress = progressToPush,
                                seriesState = seriesToPush.take(10),
                                collections = collectionsToPush,
                                itemMeta = metaToPush,
                            ),
                        )
                    }
                } catch (_: Exception) {
                }
            }
        } catch (e: Exception) {
            _state.value = _state.value.copy(
                cloudSyncStatus = CloudSyncStatus.ERROR,
                cloudSyncError = e.message ?: "Unable to sync with cloud.",
            )
        }
    }

    suspend fun syncDrive(targetFolders: List<ConnectedFolder> = _state.value.folders) {
        if (sessions.current == null) return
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
            val (files, summary, updatedFolders) = withValidDriveToken { token ->
                driveApi.syncDriveLibrary(
                    accessToken = token,
                    connectedFolders = targetFolders,
                    existingFiles = _state.value.files,
                    onProgress = { text, count ->
                        _state.value = _state.value.copy(
                            syncProgressText = text,
                            syncFoundCount = count,
                        )
                    },
                )
            }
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
                        withValidFirebaseToken { token ->
                            api.putPreferences(
                                token,
                                _state.value.settings,
                                _state.value.enhancements,
                                updatedFolders,
                                now,
                            )
                        }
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
            onSessionLost?.invoke()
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
                val merged = mergeArtworkPreservingExisting(existing, meta)
                if (merged != null) {
                    val currentMap = _state.value.artworkMap.toMutableMap()
                    currentMap[item.id] = merged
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
        }.take(60)
        if (missing.isEmpty()) return

        scope.launch {
            val working = _state.value.artworkMap.toMutableMap()
            var dirtyCount = 0
            for (item in missing) {
                if (!artworkInFlight.add(item.id)) continue
                try {
                    val existing = working[item.id] ?: _state.value.artworkMap[item.id]
                    val meta = api.lookupArtwork(
                        title = item.title,
                        kind = item.kind,
                        year = item.year,
                        imdbId = existing?.imdbId,
                        manualMatch = existing?.manualMatch ?: false,
                    )
                    val merged = mergeArtworkPreservingExisting(existing, meta)
                    if (merged != null) {
                        working[item.id] = merged
                        dirtyCount += 1
                        if (dirtyCount % 5 == 0) {
                            val snap = working.toMap()
                            prefs.saveArtworkMap(snap)
                            _state.value = _state.value.copy(artworkMap = snap)
                        }
                    }
                } finally {
                    artworkInFlight.remove(item.id)
                }
            }
            if (dirtyCount > 0) {
                val snap = working.toMap()
                prefs.saveArtworkMap(snap)
                _state.value = _state.value.copy(artworkMap = snap)
            }
        }
    }

    private fun mergeArtworkPreservingExisting(
        existing: ArtworkMetadata?,
        incoming: ArtworkMetadata,
    ): ArtworkMetadata? {
        if (existing == null) return incoming
        if (!incoming.found) {
            return if (existing.found) existing else incoming.copy(
                manualMatch = existing.manualMatch,
                imdbId = existing.imdbId ?: incoming.imdbId,
            )
        }
        return incoming.copy(
            imdbId = incoming.imdbId ?: existing.imdbId,
            matchedTitle = incoming.matchedTitle ?: existing.matchedTitle,
            posterUrl = incoming.posterUrl ?: existing.posterUrl,
            backdropUrl = incoming.backdropUrl ?: existing.backdropUrl,
            overview = incoming.overview ?: existing.overview,
            cast = incoming.cast ?: existing.cast,
            genres = if (incoming.genres.isNotEmpty()) incoming.genres else existing.genres,
            year = incoming.year ?: existing.year,
            episodes = if (incoming.episodes.isNotEmpty()) incoming.episodes else existing.episodes,
            manualMatch = existing.manualMatch || incoming.manualMatch,
            found = true,
        )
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
        if (sessions.current != null && prefs.isCloudSyncEnabled()) {
            try {
                withValidFirebaseToken { token ->
                    api.putArtwork(token, item.id, meta)
                }
            } catch (_: Exception) {
            }
        }
    }

    fun updateItemMeta(itemId: String, meta: ItemUserMeta) {
        val now = System.currentTimeMillis()
        val stamped = meta.copy(updatedAt = now)
        val nextMap = _state.value.userMetaMap.toMutableMap()
        nextMap[itemId] = stamped
        prefs.saveUserMetaMap(nextMap)
        val rebuilt = MediaParser.buildLibraryItems(_state.value.files, nextMap)
        _state.value = _state.value.copy(
            userMetaMap = nextMap,
            items = rebuilt,
            upNext = MediaParser.computeUpNext(rebuilt, _state.value.progressMap),
        )
        if (sessions.current != null && prefs.isCloudSyncEnabled()) {
            scope.launch {
                try {
                    withValidFirebaseToken { token ->
                        api.putItemMeta(token, itemId, stamped)
                    }
                } catch (_: Exception) {
                }
            }
        }
    }

    fun markItemWatched(item: LibraryItem, watched: Boolean) {
        when (item) {
            is LibraryMovie -> {
                val dur = (item.file.durationMs / 1000.0).takeIf { it > 0.0 } ?: item.durationSec.toDouble().coerceAtLeast(1.0)
                saveProgress(item, item.file, null, if (watched) dur else 0.0, dur, completedOverride = watched)
            }
            is LibrarySeries -> {
                for (ep in item.allEpisodes) {
                    val dur = (ep.file.durationMs / 1000.0).takeIf { it > 0.0 } ?: ep.durationSec.toDouble().coerceAtLeast(1.0)
                    saveProgress(item, ep.file, ep, if (watched) dur else 0.0, dur, completedOverride = watched)
                }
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
        val effectiveDur = when {
            durationSec > 0.0 -> durationSec
            file.durationMs > 0L -> file.durationMs / 1000.0
            else -> _state.value.progressMap[file.id]?.durationSec ?: 0.0
        }
        val completed = completedOverride ?: (effectiveDur > 30.0 && positionSec / effectiveDur >= 0.92)
        val clampedPos = if (completed && effectiveDur > 0.0) effectiveDur else positionSec.coerceAtLeast(0.0)
        val now = System.currentTimeMillis()
        val entry = WatchProgress(
            fileId = file.id,
            positionSec = clampedPos,
            durationSec = effectiveDur.coerceAtLeast(0.0),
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

        val prevPush = lastPushedProgress[file.id]
        val shouldPushCloud = completedOverride != null ||
            prevPush == null ||
            prevPush.second != completed ||
            abs(clampedPos - prevPush.first) >= 4.0

        if (shouldPushCloud && sessions.current != null && prefs.isCloudSyncEnabled()) {
            lastPushedProgress[file.id] = clampedPos to completed
            scope.launch {
                try {
                    withValidFirebaseToken { token ->
                        api.putProgress(token, entry)
                        if (item is LibrarySeries) {
                            MediaParser.computeSeriesState(item, map)?.let { ss ->
                                api.putSeriesState(token, ss)
                            }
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
        if (sessions.current == null || !prefs.isCloudSyncEnabled()) return
        scope.launch {
            try {
                withValidFirebaseToken { token ->
                    api.putPreferences(
                        token,
                        _state.value.settings,
                        _state.value.enhancements,
                        _state.value.folders,
                        ts,
                    )
                }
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
        if (sessions.current == null || !prefs.isCloudSyncEnabled()) return
        scope.launch {
            try {
                withValidFirebaseToken { token ->
                    api.putCollection(token, col)
                }
            } catch (_: Exception) {
            }
        }
    }

    fun clearHistory() {
        val existingIds = _state.value.progressMap.keys.toList()
        prefs.clearHistory()
        lastPushedProgress.clear()
        _state.value = _state.value.copy(
            progressMap = emptyMap(),
            upNext = emptyList(),
            statusMessage = "Watch history cleared",
        )
        if (existingIds.isNotEmpty() && sessions.current != null && prefs.isCloudSyncEnabled()) {
            scope.launch {
                for (fileId in existingIds.take(100)) {
                    try {
                        withValidFirebaseToken { token ->
                            api.deleteProgress(token, fileId)
                        }
                    } catch (_: Exception) {
                    }
                }
            }
        }
    }
}
