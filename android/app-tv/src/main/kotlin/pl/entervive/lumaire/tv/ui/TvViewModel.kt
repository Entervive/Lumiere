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
import pl.entervive.lumaire.core.model.LibraryEpisode
import pl.entervive.lumaire.core.model.LibraryItem
import pl.entervive.lumaire.core.model.LibraryMovie
import pl.entervive.lumaire.core.model.LibrarySeries
import pl.entervive.lumaire.core.model.MediaFile
import pl.entervive.lumaire.core.model.MediaSegments
import pl.entervive.lumaire.core.model.PlaybackMode
import pl.entervive.lumaire.core.model.TvPairSession
import pl.entervive.lumaire.core.network.ActiveSession
import pl.entervive.lumaire.core.network.LumaireLibraryState
import pl.entervive.lumaire.tv.LumaireTvApp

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
    val subtitlesEnabled: Boolean = false,
    val mode: PlaybackMode = PlaybackMode.DIRECT,
    val segments: MediaSegments? = null,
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

    private var pairingJob: Job? = null

    init {
        startPhonePairing()
    }

    fun selectTab(tab: TvTab) {
        _selectedTab.value = tab
    }

    fun openDetails(itemId: String?) {
        _selectedItemId.value = itemId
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
                    secondsRemaining = ((session.expiresAt - System.currentTimeMillis()) / 1000L).toInt().coerceAtLeast(0),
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
        // Compute local monotonic deadline so device/server clock skew never breaks the 5-minute timer
        val initialRemainingMs = (session.expiresAt - System.currentTimeMillis()).coerceIn(30_000L, 300_000L)
        val deadlineElapsedMs = SystemClock.elapsedRealtime() + initialRemainingMs
        while (true) {
            val remaining = ((deadlineElapsedMs - SystemClock.elapsedRealtime()) / 1000L).toInt().coerceAtLeast(0)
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

            val poll = repository.api.pollTvPairSession(session.sessionId, session.pollSecret)
            when (poll.status) {
                "approved" -> {
                    val driveToken = poll.driveAccessToken
                    val fbToken = poll.firebaseIdToken
                    val user = poll.user
                    if (!driveToken.isNullOrBlank() && !fbToken.isNullOrBlank() && user != null) {
                        repository.sessions.setSession(
                            ActiveSession(
                                user = user,
                                driveAccessToken = driveToken,
                                firebaseIdToken = fbToken,
                                mediaSessionId = poll.mediaSessionId,
                                mediaSessionExpiresAt = poll.mediaSessionExpiresAt ?: 0L,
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
                    pl.entervive.lumaire.core.model.ConnectedFolder(
                        id = "all-videos",
                        name = "All Drive Videos",
                        isAllVideos = true,
                        selectedAt = java.time.Instant.now().toString(),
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
    ) {
        viewModelScope.launch {
            val sessionId = try {
                repository.ensureMediaSession()
            } catch (e: Exception) {
                repository.postMessage("Session expired — please re-link from your phone.")
                signOut()
                return@launch
            } ?: return@launch

            val effectiveMode = mode

            val prog = repository.state.value.progressMap[file.id]
            val startSec = if (prog != null && !prog.completed && prog.positionSec > 10.0) prog.positionSec else 0.0
            val sub = if (repository.state.value.settings.rememberSubtitles) file.subtitles.firstOrNull() else null
            val imdbId = repository.state.value.artworkMap[item.id]?.imdbId
            val segments = if (!imdbId.isNullOrBlank()) {
                repository.api.lookupSegments(
                    imdbId = imdbId,
                    isMovie = item.kind == "movie",
                    season = episode?.seasonNumber,
                    episode = episode?.episodeNumber,
                )
            } else {
                null
            }

            _selectedItemId.value = null
            _activePlayback.value = ActiveTvPlayback(
                item = item,
                file = file,
                episode = episode,
                streamUrl = repository.api.streamUrl(sessionId, file.id, effectiveMode, if (effectiveMode != PlaybackMode.DIRECT) startSec else 0.0),
                subtitleUrl = sub?.let { repository.api.subtitleUrl(sessionId, it.id) },
                subtitlesEnabled = sub != null,
                mode = effectiveMode,
                segments = segments,
            )
        }
    }

    fun switchMode(playback: ActiveTvPlayback, mode: PlaybackMode, currentPosSec: Double) {
        viewModelScope.launch {
            val sessionId = repository.sessions.current?.mediaSessionId ?: return@launch
            _activePlayback.value = playback.copy(
                mode = mode,
                streamUrl = repository.api.streamUrl(sessionId, playback.file.id, mode, if (mode != PlaybackMode.DIRECT) currentPosSec else 0.0),
                subtitleUrl = playback.subtitleUrl,
                subtitlesEnabled = playback.subtitlesEnabled,
            )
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
