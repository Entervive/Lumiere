package pl.entervive.lumaire.tv.ui

import android.app.Application
import android.os.Build
import android.os.SystemClock
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import pl.entervive.lumaire.core.model.ALL_VIDEOS_FOLDER_ID
import pl.entervive.lumaire.core.model.ConnectedFolder
import pl.entervive.lumaire.core.model.ImdbSearchCandidate
import pl.entervive.lumaire.core.model.LibraryEpisode
import pl.entervive.lumaire.core.model.LibraryFilters
import pl.entervive.lumaire.core.model.LibraryItem
import pl.entervive.lumaire.core.model.LibraryMovie
import pl.entervive.lumaire.core.model.LibrarySeries
import pl.entervive.lumaire.core.model.MediaFile
import pl.entervive.lumaire.core.model.MediaSegments
import pl.entervive.lumaire.core.model.OnlineSubtitleCandidate
import pl.entervive.lumaire.core.model.PlaybackMode
import pl.entervive.lumaire.core.model.SubtitleSidecar
import pl.entervive.lumaire.core.model.TvPairSession
import pl.entervive.lumaire.core.network.ActiveSession
import pl.entervive.lumaire.core.network.AuthExpiredException
import pl.entervive.lumaire.core.network.LumaireLibraryState
import pl.entervive.lumaire.tv.LumaireTvApp
import java.time.Instant

enum class TvTab(val label: String) {
    LIBRARY("Library"),
    MOVIES("Movies"),
    SERIES("Series"),
    COLLECTIONS("Collections"),
    SEARCH("Search"),
    SETTINGS("Settings"),
}

data class ActiveTvPlayback(
    val item: LibraryItem,
    val file: MediaFile,
    val episode: LibraryEpisode? = null,
    val streamUrl: String = "",
    val subtitleUrl: String? = null,
    val activeSubtitleId: String? = null,
    val activeSubtitle: SubtitleSidecar? = null,
    val subtitlesEnabled: Boolean = false,
    val mode: PlaybackMode = PlaybackMode.DIRECT,
    val startPositionSec: Double = 0.0,
    val streamOffsetSec: Double = 0.0,
    val segments: MediaSegments? = null,
    val isExtra: Boolean = false,
    val imdbId: String? = null,
    val loadSeq: Long = 0L,
)

data class TvPairingUiState(
    val isLoading: Boolean = false,
    val session: TvPairSession? = null,
    val secondsRemaining: Int = 0,
    val statusText: String = "Waiting for your phone…",
    val error: String? = null,
)

class TvViewModel(application: Application) : AndroidViewModel(application) {
    val repository = (application as LumaireTvApp).repository
    val libraryState: StateFlow<LumaireLibraryState> = repository.state
    val activeSession: StateFlow<ActiveSession?> = repository.activeSession

    private val _selectedTab = MutableStateFlow(TvTab.LIBRARY)
    val selectedTab: StateFlow<TvTab> = _selectedTab.asStateFlow()

    private val _selectedItemId = MutableStateFlow<String?>(null)
    val selectedItemId: StateFlow<String?> = _selectedItemId.asStateFlow()

    private val _activePlayback = MutableStateFlow<ActiveTvPlayback?>(null)
    val activePlayback: StateFlow<ActiveTvPlayback?> = _activePlayback.asStateFlow()

    private val _searchQuery = MutableStateFlow("")
    val searchQuery: StateFlow<String> = _searchQuery.asStateFlow()

    private val _pairingState = MutableStateFlow(TvPairingUiState())
    val pairingState: StateFlow<TvPairingUiState> = _pairingState.asStateFlow()

    private val _isRestoringSession = MutableStateFlow(false)
    val isRestoringSession: StateFlow<Boolean> = _isRestoringSession.asStateFlow()

    private val _onlineSubtitles = MutableStateFlow<List<OnlineSubtitleCandidate>>(emptyList())
    val onlineSubtitles: StateFlow<List<OnlineSubtitleCandidate>> = _onlineSubtitles.asStateFlow()

    private val _isSearchingSubtitles = MutableStateFlow(false)
    val isSearchingSubtitles: StateFlow<Boolean> = _isSearchingSubtitles.asStateFlow()

    private val _imdbResults = MutableStateFlow<List<ImdbSearchCandidate>>(emptyList())
    val imdbResults: StateFlow<List<ImdbSearchCandidate>> = _imdbResults.asStateFlow()

    private val _isSearchingImdb = MutableStateFlow(false)
    val isSearchingImdb: StateFlow<Boolean> = _isSearchingImdb.asStateFlow()

    private val _movieFilters = MutableStateFlow(LibraryFilters(kind = "movie"))
    val movieFilters: StateFlow<LibraryFilters> = _movieFilters.asStateFlow()

    private val _seriesFilters = MutableStateFlow(LibraryFilters(kind = "series"))
    val seriesFilters: StateFlow<LibraryFilters> = _seriesFilters.asStateFlow()

    private var pairingJob: Job? = null
    private var loadSeqCounter = 0L
    private var onlineSubSourceUrl: String? = null

    init {
        repository.onRefreshFirebaseToken = { refreshFirebaseTokenInternal() }
        repository.onRefreshDriveToken = { refreshDriveTokenInternal() }
        repository.onSessionLost = {
            viewModelScope.launch {
                _activePlayback.value = null
                repository.sessions.clear()
                startPhonePairing()
            }
        }
        viewModelScope.launch {
            tryRestoreSession()
        }
    }

    private suspend fun refreshFirebaseTokenInternal(): String? {
        val hint = repository.secureSession.load() ?: return null
        return try {
            val (newIdToken, newRefreshToken) = repository.api.refreshFirebaseIdToken(hint.firebaseRefreshToken)
            val exp = System.currentTimeMillis() + 55 * 60 * 1000L
            repository.secureSession.save(hint.user, newRefreshToken, hint.tvDriveRefreshToken)
            repository.sessions.updateFirebaseToken(newIdToken, exp)
            newIdToken
        } catch (_: Exception) {
            null
        }
    }

    private suspend fun refreshDriveTokenInternal(): String? {
        val hint = repository.secureSession.load() ?: return null
        val sealedTvRt = hint.tvDriveRefreshToken ?: return null
        val fbToken = repository.sessions.current?.firebaseIdToken
            ?.takeIf {
                val exp = repository.sessions.current?.firebaseTokenExpiresAt ?: 0L
                exp == 0L || System.currentTimeMillis() < exp - 60_000L
            }
            ?: refreshFirebaseTokenInternal()
            ?: return null
        return try {
            val refreshed = repository.api.refreshTvDriveSession(fbToken, sealedTvRt)
            repository.secureSession.save(
                hint.user,
                hint.firebaseRefreshToken,
                refreshed.tvDriveRefreshToken ?: sealedTvRt,
            )
            repository.sessions.updateDriveToken(refreshed.driveAccessToken, refreshed.driveTokenExpiresAt)
            repository.sessions.updateMediaSession(refreshed.mediaSessionId, refreshed.mediaSessionExpiresAt)
            refreshed.driveAccessToken
        } catch (_: AuthExpiredException) {
            null
        } catch (_: Exception) {
            null
        }
    }

    private suspend fun tryRestoreSession() {
        val hint = repository.secureSession.load()
        val tvDriveRt = hint?.tvDriveRefreshToken
        if (hint == null || tvDriveRt.isNullOrBlank()) {
            startPhonePairing()
            return
        }
        _isRestoringSession.value = true
        try {
            val (fbIdToken, fbRefreshToken) = repository.api.refreshFirebaseIdToken(hint.firebaseRefreshToken)
            val refreshed = repository.api.refreshTvDriveSession(fbIdToken, tvDriveRt)
            val now = System.currentTimeMillis()
            repository.secureSession.save(
                hint.user,
                fbRefreshToken,
                refreshed.tvDriveRefreshToken ?: tvDriveRt,
            )
            repository.sessions.setSession(
                ActiveSession(
                    user = hint.user,
                    driveAccessToken = refreshed.driveAccessToken,
                    firebaseIdToken = fbIdToken,
                    mediaSessionId = refreshed.mediaSessionId,
                    mediaSessionExpiresAt = refreshed.mediaSessionExpiresAt,
                    driveTokenExpiresAt = refreshed.driveTokenExpiresAt,
                    firebaseTokenExpiresAt = now + 55 * 60 * 1000L,
                ),
            )
            _isRestoringSession.value = false
            repository.runCloudSync()
            if (repository.state.value.files.isEmpty()) {
                repository.hydrateAfterSignIn(autoSyncDrive = true, fallbackToAllVideos = true)
            }
        } catch (e: AuthExpiredException) {
            repository.secureSession.clear()
            _isRestoringSession.value = false
            repository.postMessage("TV Drive link expired — please pair again.")
            startPhonePairing()
        } catch (_: Exception) {
            _isRestoringSession.value = false
            startPhonePairing()
        }
    }

    fun selectTab(tab: TvTab) {
        _selectedTab.value = tab
    }

    fun updateMovieFilters(filters: LibraryFilters) {
        _movieFilters.value = filters.copy(kind = "movie")
    }

    fun updateSeriesFilters(filters: LibraryFilters) {
        _seriesFilters.value = filters.copy(kind = "series")
    }

    fun openDetails(itemId: String?) {
        _selectedItemId.value = itemId
        if (itemId != null) {
            repository.state.value.items.find { it.id == itemId }?.let {
                repository.enrichItemArtwork(it)
            }
        }
    }

    fun updateSearchQuery(q: String) {
        _searchQuery.value = q
    }

    fun startPhonePairing() {
        pairingJob?.cancel()
        val old = _pairingState.value.session
        if (old != null) {
            viewModelScope.launch {
                repository.api.cancelTvPairSession(old.sessionId, old.pollSecret)
            }
        }
        pairingJob = viewModelScope.launch {
            _pairingState.value = TvPairingUiState(isLoading = true, statusText = "Generating pairing code…")
            try {
                val deviceName = buildTvDeviceName()
                val session = repository.api.createTvPairSession(deviceName)
                _pairingState.value = TvPairingUiState(
                    isLoading = false,
                    session = session,
                    secondsRemaining = ((session.expiresAt - System.currentTimeMillis()) / 1000L).toInt().coerceIn(0, 300),
                    statusText = "Scan the QR code or enter the code on your phone",
                )
                pollLoop(session)
            } catch (e: Exception) {
                _pairingState.value = TvPairingUiState(
                    isLoading = false,
                    error = e.message ?: "Unable to connect to Lumaire server.",
                )
            }
        }
    }

    private suspend fun pollLoop(session: TvPairSession) {
        val initialRemainingMs = (session.expiresAt - System.currentTimeMillis()).coerceIn(30_000L, 300_000L)
        val deadlineElapsedMs = SystemClock.elapsedRealtime() + initialRemainingMs
        while (true) {
            val remaining = ((deadlineElapsedMs - SystemClock.elapsedRealtime()) / 1000L).toInt().coerceIn(0, 300)
            _pairingState.value = _pairingState.value.copy(
                secondsRemaining = remaining,
                statusText = "Waiting for your phone",
            )
            if (remaining <= 0) {
                _pairingState.value = _pairingState.value.copy(
                    session = null,
                    error = "Code expired. Select New Code to try again.",
                )
                return
            }

            val poll = try {
                repository.api.pollTvPairSession(session.sessionId, session.pollSecret)
            } catch (_: Exception) {
                _pairingState.value = _pairingState.value.copy(statusText = "Reconnecting…")
                delay(session.pollIntervalMs.coerceIn(1500L, 4000L))
                continue
            }

            when (poll.status) {
                "approved" -> {
                    val driveToken = poll.driveAccessToken
                    val fbToken = poll.firebaseIdToken
                    val user = poll.user
                    if (!driveToken.isNullOrBlank() && !fbToken.isNullOrBlank() && user != null) {
                        val now = System.currentTimeMillis()
                        if (!poll.firebaseRefreshToken.isNullOrBlank()) {
                            repository.secureSession.save(user, poll.firebaseRefreshToken!!, poll.tvDriveRefreshToken)
                        }
                        repository.sessions.setSession(
                            ActiveSession(
                                user = user,
                                driveAccessToken = driveToken,
                                firebaseIdToken = fbToken,
                                mediaSessionId = poll.mediaSessionId,
                                mediaSessionExpiresAt = poll.mediaSessionExpiresAt ?: 0L,
                                driveTokenExpiresAt = now + 50 * 60 * 1000L,
                                firebaseTokenExpiresAt = now + 55 * 60 * 1000L,
                            ),
                        )
                        _pairingState.value = TvPairingUiState(statusText = "Connected! Loading your library…")
                        if (poll.connectedFolders.isNotEmpty()) {
                            repository.seedFoldersIfEmpty(poll.connectedFolders)
                        }
                        repository.hydrateAfterSignIn(autoSyncDrive = true, fallbackToAllVideos = true)
                        return
                    }
                }
                "expired", "cancelled" -> {
                    _pairingState.value = TvPairingUiState(
                        session = null,
                        error = poll.error ?: "Pairing session expired. Generate a new code.",
                    )
                    return
                }
            }
            delay(session.pollIntervalMs.coerceIn(1500L, 4000L))
        }
    }

    fun updateServerUrlAndRetry(url: String) {
        repository.setServerUrl(url)
        if (repository.sessions.current == null) {
            startPhonePairing()
        }
    }

    fun signOut() {
        viewModelScope.launch {
            _activePlayback.value = null
            _selectedItemId.value = null
            repository.signOut()
            startPhonePairing()
        }
    }

    fun syncNow() {
        viewModelScope.launch {
            if (repository.state.value.folders.isEmpty()) {
                repository.hydrateAfterSignIn(autoSyncDrive = true, fallbackToAllVideos = true)
            } else {
                repository.syncDrive()
            }
        }
    }

    fun scanAllDriveVideos() {
        viewModelScope.launch {
            repository.syncDrive(
                listOf(
                    ConnectedFolder(
                        id = ALL_VIDEOS_FOLDER_ID,
                        name = "All Drive Videos",
                        isAllVideos = true,
                        selectedAt = Instant.now().toString(),
                    ),
                ),
            )
        }
    }

    fun syncCloudNow() {
        viewModelScope.launch { repository.runCloudSync() }
    }

    fun quickPlay(item: LibraryItem) {
        when (item) {
            is LibraryMovie -> startPlayback(item, item.file, null)
            is LibrarySeries -> {
                val eps = item.allEpisodes
                val progress = repository.state.value.progressMap
                val inProg = eps.firstOrNull {
                    val p = progress[it.id]
                    p != null && p.positionSec >= 10.0 && !p.completed
                }
                val nextUnwatched = eps.firstOrNull { progress[it.id]?.completed != true }
                val target = inProg ?: nextUnwatched ?: eps.firstOrNull() ?: return
                startPlayback(item, target.file, target)
            }
        }
    }

    fun startPlayback(
        item: LibraryItem,
        file: MediaFile,
        episode: LibraryEpisode?,
        mode: PlaybackMode = PlaybackMode.DIRECT,
        isExtra: Boolean = false,
        explicitStartSec: Double? = null,
    ) {
        viewModelScope.launch {
            val sessionId = try {
                repository.ensureMediaSession()
            } catch (_: Exception) {
                repository.postMessage("Session expired — please re-link from your phone.")
                repository.onSessionLost?.invoke()
                return@launch
            } ?: return@launch

            val prog = repository.state.value.progressMap[file.id]
            val startSec = explicitStartSec
                ?: if (prog != null && !prog.completed && prog.positionSec > 10.0) prog.positionSec else 0.0
            val offsetSec = if (mode != PlaybackMode.DIRECT) startSec else 0.0
            val sub = if (repository.state.value.settings.rememberSubtitles) file.subtitles.firstOrNull() else null
            val imdbId = repository.state.value.artworkMap[item.id]?.imdbId
            val seq = ++loadSeqCounter
            onlineSubSourceUrl = null
            _onlineSubtitles.value = emptyList()

            _activePlayback.value = ActiveTvPlayback(
                item = item,
                file = file,
                episode = episode,
                streamUrl = repository.api.streamUrl(sessionId, file.id, mode, offsetSec, surround = true),
                subtitleUrl = sub?.let { repository.api.subtitleUrl(sessionId, it.id, offsetSec) },
                activeSubtitleId = sub?.id,
                activeSubtitle = sub,
                subtitlesEnabled = sub != null,
                mode = mode,
                startPositionSec = startSec,
                streamOffsetSec = offsetSec,
                segments = null,
                isExtra = isExtra,
                imdbId = imdbId,
                loadSeq = seq,
            )

            if (!isExtra && !imdbId.isNullOrBlank()) {
                val segments = repository.api.lookupSegments(
                    imdbId = imdbId,
                    isMovie = item.kind == "movie",
                    season = episode?.seasonNumber,
                    episode = episode?.episodeNumber,
                )
                val cur = _activePlayback.value
                if (segments != null && cur != null && cur.loadSeq == seq && cur.file.id == file.id) {
                    _activePlayback.value = cur.copy(segments = segments)
                }
            }
        }
    }

    private fun resolveSubtitleUrl(
        sessionId: String,
        playback: ActiveTvPlayback,
        offsetSec: Double,
    ): String? {
        val online = onlineSubSourceUrl
        if (!online.isNullOrBlank() && playback.activeSubtitleId?.startsWith("online:") == true) {
            return repository.api.onlineSubtitleUrl(online, offsetSec)
        }
        val sidecar = playback.activeSubtitle
        if (sidecar != null && !playback.activeSubtitleId.orEmpty().startsWith("embedded:")) {
            return repository.api.subtitleUrl(sessionId, sidecar.id, offsetSec)
        }
        return null
    }

    fun switchMode(playback: ActiveTvPlayback, mode: PlaybackMode, currentPosSec: Double) {
        viewModelScope.launch {
            val sessionId = try {
                repository.ensureMediaSession()
            } catch (_: Exception) {
                repository.onSessionLost?.invoke()
                return@launch
            } ?: return@launch
            val offsetSec = if (mode != PlaybackMode.DIRECT) currentPosSec.coerceAtLeast(0.0) else 0.0
            val seq = ++loadSeqCounter
            _activePlayback.value = playback.copy(
                mode = mode,
                startPositionSec = currentPosSec.coerceAtLeast(0.0),
                streamOffsetSec = offsetSec,
                streamUrl = repository.api.streamUrl(sessionId, playback.file.id, mode, offsetSec, surround = true),
                subtitleUrl = resolveSubtitleUrl(sessionId, playback, offsetSec),
                loadSeq = seq,
            )
        }
    }

    fun seekTranscode(playback: ActiveTvPlayback, targetMs: Long) {
        val targetSec = (targetMs / 1000.0).coerceAtLeast(0.0)
        switchMode(playback, playback.mode, targetSec)
    }

    fun reloadAfterAuthRefresh(playback: ActiveTvPlayback, currentPosSec: Double) {
        viewModelScope.launch {
            val sessionId = try {
                repository.ensureMediaSession(forceRefresh = true)
            } catch (_: Exception) {
                repository.postMessage("Google Drive session expired — please pair again.")
                repository.onSessionLost?.invoke()
                return@launch
            } ?: return@launch
            val offsetSec = if (playback.mode != PlaybackMode.DIRECT) currentPosSec.coerceAtLeast(0.0) else 0.0
            val seq = ++loadSeqCounter
            _activePlayback.value = playback.copy(
                startPositionSec = currentPosSec.coerceAtLeast(0.0),
                streamOffsetSec = offsetSec,
                streamUrl = repository.api.streamUrl(sessionId, playback.file.id, playback.mode, offsetSec, surround = true),
                subtitleUrl = resolveSubtitleUrl(sessionId, playback, offsetSec),
                loadSeq = seq,
            )
        }
    }

    fun attachSubtitle(playback: ActiveTvPlayback, sub: SubtitleSidecar?, currentPosSec: Double) {
        viewModelScope.launch {
            onlineSubSourceUrl = null
            val sessionId = repository.sessions.current?.mediaSessionId ?: return@launch
            val offsetSec = if (playback.mode != PlaybackMode.DIRECT) currentPosSec.coerceAtLeast(0.0) else 0.0
            val seq = ++loadSeqCounter
            _activePlayback.value = playback.copy(
                activeSubtitleId = sub?.id,
                activeSubtitle = sub,
                subtitlesEnabled = sub != null,
                subtitleUrl = sub?.let { repository.api.subtitleUrl(sessionId, it.id, offsetSec) },
                startPositionSec = currentPosSec.coerceAtLeast(0.0),
                streamOffsetSec = offsetSec,
                loadSeq = seq,
            )
        }
    }

    fun selectEmbeddedSubtitle(playback: ActiveTvPlayback, groupIndex: Int, trackIndex: Int) {
        onlineSubSourceUrl = null
        _activePlayback.value = playback.copy(
            activeSubtitleId = "embedded:$groupIndex:$trackIndex",
            activeSubtitle = null,
            subtitlesEnabled = true,
        )
    }

    fun searchOnlineSubtitles(playback: ActiveTvPlayback) {
        val imdbId = playback.imdbId ?: repository.state.value.artworkMap[playback.item.id]?.imdbId ?: return
        viewModelScope.launch {
            _isSearchingSubtitles.value = true
            try {
                _onlineSubtitles.value = repository.api.searchOnlineSubtitles(
                    imdbId = imdbId,
                    kind = playback.item.kind,
                    season = playback.episode?.seasonNumber,
                    episode = playback.episode?.episodeNumber,
                )
            } finally {
                _isSearchingSubtitles.value = false
            }
        }
    }

    fun loadOnlineSubtitle(playback: ActiveTvPlayback, candidate: OnlineSubtitleCandidate, currentPosSec: Double) {
        viewModelScope.launch {
            onlineSubSourceUrl = candidate.url
            val offsetSec = if (playback.mode != PlaybackMode.DIRECT) currentPosSec.coerceAtLeast(0.0) else 0.0
            val sidecar = SubtitleSidecar(
                id = "online:${candidate.id}",
                name = candidate.fileName,
                language = candidate.languageName,
                format = "srt",
            )
            val seq = ++loadSeqCounter
            _activePlayback.value = playback.copy(
                activeSubtitleId = sidecar.id,
                activeSubtitle = sidecar,
                subtitlesEnabled = true,
                subtitleUrl = repository.api.onlineSubtitleUrl(candidate.url, offsetSec),
                startPositionSec = currentPosSec.coerceAtLeast(0.0),
                streamOffsetSec = offsetSec,
                loadSeq = seq,
            )
        }
    }

    fun flushPlaybackProgress(positionSec: Double, durationSec: Double) {
        val pb = _activePlayback.value ?: return
        if (positionSec >= 3.0) {
            repository.saveProgress(pb.item, pb.file, pb.episode, positionSec, durationSec)
        }
    }

    fun closePlayback() {
        _activePlayback.value = null
    }

    fun findNextEpisode(item: LibraryItem, currentEp: LibraryEpisode?): LibraryEpisode? {
        if (item !is LibrarySeries || currentEp == null) return null
        val all = item.allEpisodes
        val idx = all.indexOfFirst { it.id == currentEp.id }
        return if (idx in 0 until all.lastIndex) all[idx + 1] else null
    }

    fun findSuggestedNextItem(item: LibraryItem): List<LibraryMovie> {
        if (item !is LibraryMovie) return emptyList()
        return repository.state.value.items
            .filterIsInstance<LibraryMovie>()
            .filter { it.id != item.id }
            .sortedByDescending { other ->
                other.genres.count { it in item.genres } +
                    (if (other.dimensions.mood != null && other.dimensions.mood == item.dimensions.mood) 1 else 0)
            }
            .take(3)
    }

    fun searchImdb(query: String, kind: String?) {
        viewModelScope.launch {
            _isSearchingImdb.value = true
            try {
                _imdbResults.value = repository.api.searchImdb(query, kind)
            } finally {
                _isSearchingImdb.value = false
            }
        }
    }

    fun clearImdbResults() {
        _imdbResults.value = emptyList()
    }

    fun applyImdbMatch(item: LibraryItem, imdbId: String) {
        viewModelScope.launch {
            repository.saveManualImdbMatch(item, imdbId)
            _imdbResults.value = emptyList()
        }
    }

    fun createCollection(name: String, desc: String?) {
        repository.createCollection(name, desc)
    }

    fun deleteCollection(id: String) {
        repository.deleteCollection(id)
    }

    fun markWatched(item: LibraryItem, watched: Boolean) {
        repository.markItemWatched(item, watched)
    }

    fun clearHistory() {
        repository.clearHistory()
    }

    private fun buildTvDeviceName(): String {
        val model = Build.MODEL?.trim().orEmpty()
        return if (model.isNotEmpty() && !model.equals("sdk", ignoreCase = true)) {
            model.take(40)
        } else {
            "Google TV"
        }
    }

    override fun onCleared() {
        pairingJob?.cancel()
        val pending = _pairingState.value.session
        if (pending != null) {
            Thread {
                try {
                    val req = okhttp3.Request.Builder()
                        .url("${repository.api.baseUrl()}/api/tv-auth/sessions/${pending.sessionId}")
                        .header("X-TV-Poll-Secret", pending.pollSecret)
                        .delete()
                        .build()
                    repository.httpClient.newCall(req).execute().close()
                } catch (_: Exception) {
                }
            }.start()
        }
        super.onCleared()
    }
}
