package pl.entervive.lumaire.ui

import android.app.Activity
import android.app.Application
import android.content.Intent
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.google.android.gms.auth.api.identity.Identity
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import pl.entervive.lumaire.LumaireMobileApp
import pl.entervive.lumaire.auth.DriveAuthOutcome
import pl.entervive.lumaire.auth.MobileAuthHelper
import pl.entervive.lumaire.cast.MobileCastManager
import pl.entervive.lumaire.core.model.ConnectedFolder
import pl.entervive.lumaire.core.model.DriveFolder
import pl.entervive.lumaire.core.model.ImdbSearchCandidate
import pl.entervive.lumaire.core.model.LibraryEpisode
import pl.entervive.lumaire.core.model.LibraryFilters
import pl.entervive.lumaire.core.model.LibraryItem
import pl.entervive.lumaire.core.model.LibraryMovie
import pl.entervive.lumaire.core.model.LibrarySeries
import pl.entervive.lumaire.core.model.LumaireUser
import pl.entervive.lumaire.core.model.MediaFile
import pl.entervive.lumaire.core.model.MediaParser
import pl.entervive.lumaire.core.model.MediaSegments
import pl.entervive.lumaire.core.model.OnlineSubtitleCandidate
import pl.entervive.lumaire.core.model.PlaybackMode
import pl.entervive.lumaire.core.model.SubtitleSidecar
import pl.entervive.lumaire.core.model.TvCodeLookupResponse
import pl.entervive.lumaire.core.network.ActiveSession
import pl.entervive.lumaire.core.network.AuthExpiredException
import pl.entervive.lumaire.core.network.LumaireLibraryState

data class ActiveMobilePlayback(
    val item: LibraryItem,
    val file: MediaFile,
    val episode: LibraryEpisode? = null,
    val streamUrl: String = "",
    val subtitleUrl: String? = null,
    val selectedSubtitle: SubtitleSidecar? = null,
    val subtitlesEnabled: Boolean = true,
    val startPositionSec: Double = 0.0,
    val mode: PlaybackMode = PlaybackMode.DIRECT,
    val segments: MediaSegments? = null,
    val loadNonce: Long = System.currentTimeMillis(),
)

enum class MobileTab(val label: String) {
    LIBRARY("Library"),
    MOVIES("Movies"),
    SERIES("Series"),
    COLLECTIONS("Collections"),
    FOLDERS("Folders"),
}

class MobileViewModel(application: Application) : AndroidViewModel(application) {
    val repository = (application as LumaireMobileApp).repository
    val authHelper = MobileAuthHelper()
    val castManager = MobileCastManager(
        context = application,
        httpClient = repository.httpClient,
        baseUrlProvider = { repository.api.baseUrl() },
    )

    val libraryState: StateFlow<LumaireLibraryState> = repository.state
    val activeSession: StateFlow<ActiveSession?> = repository.activeSession
    val connectedCastDevice: StateFlow<String?> = castManager.connectedDeviceName
    val castStatus: StateFlow<String?> = castManager.castStatus

    private val _selectedTab = MutableStateFlow(MobileTab.LIBRARY)
    val selectedTab: StateFlow<MobileTab> = _selectedTab.asStateFlow()

    private val _filters = MutableStateFlow(LibraryFilters())
    val filters: StateFlow<LibraryFilters> = _filters.asStateFlow()

    private val _selectedItemId = MutableStateFlow<String?>(null)
    val selectedItemId: StateFlow<String?> = _selectedItemId.asStateFlow()

    private val _activePlayback = MutableStateFlow<ActiveMobilePlayback?>(null)
    val activePlayback: StateFlow<ActiveMobilePlayback?> = _activePlayback.asStateFlow()

    private val _isSigningIn = MutableStateFlow(false)
    val isSigningIn: StateFlow<Boolean> = _isSigningIn.asStateFlow()

    private val _isRestoringSession = MutableStateFlow(false)
    val isRestoringSession: StateFlow<Boolean> = _isRestoringSession.asStateFlow()

    private val _authError = MutableStateFlow<String?>(null)
    val authError: StateFlow<String?> = _authError.asStateFlow()

    private val _pendingTvCode = MutableStateFlow<String?>(null)
    val pendingTvCode: StateFlow<String?> = _pendingTvCode.asStateFlow()

    private val _showLinkTv = MutableStateFlow(false)
    val showLinkTv: StateFlow<Boolean> = _showLinkTv.asStateFlow()

    private val _tvCodeLookup = MutableStateFlow<TvCodeLookupResponse?>(null)
    val tvCodeLookup: StateFlow<TvCodeLookupResponse?> = _tvCodeLookup.asStateFlow()

    private val _isApprovingTv = MutableStateFlow(false)
    val isApprovingTv: StateFlow<Boolean> = _isApprovingTv.asStateFlow()

    private val _tvApprovedDevice = MutableStateFlow<String?>(null)
    val tvApprovedDevice: StateFlow<String?> = _tvApprovedDevice.asStateFlow()

    private val _imdbResults = MutableStateFlow<List<ImdbSearchCandidate>>(emptyList())
    val imdbResults: StateFlow<List<ImdbSearchCandidate>> = _imdbResults.asStateFlow()

    private val _onlineSubtitles = MutableStateFlow<List<OnlineSubtitleCandidate>>(emptyList())
    val onlineSubtitles: StateFlow<List<OnlineSubtitleCandidate>> = _onlineSubtitles.asStateFlow()

    private val _isSearchingSubtitles = MutableStateFlow(false)
    val isSearchingSubtitles: StateFlow<Boolean> = _isSearchingSubtitles.asStateFlow()

    private var restoreAttempted = false

    // Pending Google sign-in identity while awaiting Drive consent Activity result
    private var pendingUser: LumaireUser? = null
    private var pendingFirebaseToken: String? = null
    private var pendingFirebaseRefreshToken: String? = null

    fun selectTab(tab: MobileTab) {
        _selectedTab.value = tab
    }

    fun updateFilters(next: LibraryFilters) {
        _filters.value = next
    }

    fun openDetails(itemId: String?) {
        _selectedItemId.value = itemId
        _imdbResults.value = emptyList()
        if (itemId != null) {
            repository.state.value.items.find { it.id == itemId }?.let { item ->
                repository.enrichItemArtwork(item)
            }
        }
    }

    fun tryRestoreSession(activity: Activity) {
        if (restoreAttempted || repository.sessions.current != null) return
        restoreAttempted = true
        val saved = repository.secureSession.load() ?: return

        viewModelScope.launch {
            _isRestoringSession.value = true
            try {
                val (newIdToken, newRefreshToken) = repository.api.refreshFirebaseIdToken(saved.firebaseRefreshToken)
                when (val outcome = authHelper.requestDriveReadonlyAuthorization(activity)) {
                    is DriveAuthOutcome.TokenReady -> {
                        finishSignIn(saved.user, newIdToken, newRefreshToken, outcome.accessToken, silent = true)
                    }
                    is DriveAuthOutcome.NeedsConsent -> {
                        // Do not pop up an unsolicited consent screen on cold start
                    }
                }
            } catch (_: Exception) {
                // Keep user signed out quietly if refresh fails or network is unavailable
            } finally {
                _isRestoringSession.value = false
            }
        }
    }

    fun openLinkTv(initialCode: String? = null) {
        val cleaned = initialCode?.uppercase()?.filter { it.isLetterOrDigit() }?.take(6)
        _pendingTvCode.value = cleaned
        _tvCodeLookup.value = null
        _tvApprovedDevice.value = null
        _showLinkTv.value = true
        if (cleaned?.length == 6) checkTvCode(cleaned)
    }

    fun closeLinkTv() {
        _showLinkTv.value = false
        _tvCodeLookup.value = null
        _tvApprovedDevice.value = null
    }

    fun checkTvCode(rawCode: String) {
        val cleaned = rawCode.uppercase().filter { it.isLetterOrDigit() }.take(6)
        _pendingTvCode.value = cleaned
        _tvApprovedDevice.value = null
        if (cleaned.length != 6) {
            _tvCodeLookup.value = null
            return
        }
        viewModelScope.launch {
            _tvCodeLookup.value = repository.api.lookupTvPairCode(cleaned)
        }
    }

    fun approveTvCode(code: String) {
        val session = repository.sessions.current
        if (session == null) {
            _tvCodeLookup.value = TvCodeLookupResponse(valid = false, error = "Sign in with Google first.")
            return
        }
        val cleaned = code.uppercase().filter { it.isLetterOrDigit() }.take(6)
        if (cleaned.length != 6) return
        viewModelScope.launch {
            _isApprovingTv.value = true
            try {
                val deviceName = repository.api.authorizeTvPairCode(
                    code = cleaned,
                    firebaseIdToken = session.firebaseIdToken,
                    driveAccessToken = session.driveAccessToken,
                    displayName = session.user.displayName,
                )
                _tvApprovedDevice.value = deviceName
                repository.postMessage("Connected $deviceName")
            } catch (e: Exception) {
                _tvCodeLookup.value = TvCodeLookupResponse(valid = false, error = e.message ?: "Failed to approve TV.")
            } finally {
                _isApprovingTv.value = false
            }
        }
    }

    fun startGoogleSignIn(activity: Activity, onNeedsDriveConsent: (android.content.IntentSender) -> Unit) {
        viewModelScope.launch {
            _isSigningIn.value = true
            _authError.value = null
            try {
                val idToken = authHelper.requestGoogleIdToken(activity)
                val (user, firebaseToken, refreshToken) = repository.api.exchangeGoogleIdTokenWithFirebase(idToken)
                pendingUser = user
                pendingFirebaseToken = firebaseToken
                pendingFirebaseRefreshToken = refreshToken

                when (val outcome = authHelper.requestDriveReadonlyAuthorization(activity)) {
                    is DriveAuthOutcome.TokenReady -> finishSignIn(user, firebaseToken, refreshToken, outcome.accessToken)
                    is DriveAuthOutcome.NeedsConsent -> onNeedsDriveConsent(outcome.intentSender)
                }
            } catch (e: Exception) {
                _isSigningIn.value = false
                _authError.value = e.message ?: "Google sign-in was cancelled."
            }
        }
    }

    fun handleDriveConsentResult(activity: Activity, data: Intent?) {
        viewModelScope.launch {
            try {
                val result = Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data)
                val token = result.accessToken
                val user = pendingUser
                val fb = pendingFirebaseToken
                val refresh = pendingFirebaseRefreshToken
                if (!token.isNullOrBlank() && user != null && fb != null) {
                    finishSignIn(user, fb, refresh, token)
                } else {
                    _authError.value = "Read-only Google Drive access was denied."
                    _isSigningIn.value = false
                }
            } catch (e: Exception) {
                _authError.value = e.message ?: "Could not complete Google Drive authorization."
                _isSigningIn.value = false
            }
        }
    }

    private suspend fun finishSignIn(
        user: LumaireUser,
        firebaseToken: String,
        firebaseRefreshToken: String?,
        driveToken: String,
        silent: Boolean = false,
    ) {
        try {
            val mediaSession = repository.api.createMediaSession(driveToken)
            repository.sessions.setSession(
                ActiveSession(
                    user = user,
                    driveAccessToken = driveToken,
                    firebaseIdToken = firebaseToken,
                    mediaSessionId = mediaSession.sessionId,
                    mediaSessionExpiresAt = mediaSession.expiresAt,
                ),
            )
            if (!firebaseRefreshToken.isNullOrBlank()) {
                repository.secureSession.save(user, firebaseRefreshToken)
            }
            pendingUser = null
            pendingFirebaseToken = null
            pendingFirebaseRefreshToken = null
            _isSigningIn.value = false
            repository.hydrateAfterSignIn(autoSyncDrive = true)
            if (!silent && repository.state.value.folders.isEmpty()) {
                _selectedTab.value = MobileTab.FOLDERS
            }
        } catch (e: Exception) {
            _isSigningIn.value = false
            if (!silent) {
                _authError.value = e.message ?: "Could not connect to Lumaire server."
            }
        }
    }

    fun signOut() {
        viewModelScope.launch {
            _activePlayback.value = null
            _selectedItemId.value = null
            castManager.revokeActiveToken()
            repository.signOut()
        }
    }

    suspend fun listSharedDrives(): List<DriveFolder> {
        val token = repository.sessions.current?.driveAccessToken ?: return emptyList()
        return try {
            repository.driveApi.listSharedDrives(token)
        } catch (_: AuthExpiredException) {
            signOut()
            emptyList()
        }
    }

    suspend fun listSubfolders(parentId: String, driveName: String?): List<DriveFolder> {
        val token = repository.sessions.current?.driveAccessToken ?: return emptyList()
        return try {
            repository.driveApi.listSubfolders(token, parentId, driveName)
        } catch (_: AuthExpiredException) {
            signOut()
            emptyList()
        }
    }

    fun saveAndSyncFolders(folders: List<ConnectedFolder>) {
        viewModelScope.launch {
            repository.syncDrive(folders)
            if (folders.isNotEmpty()) _selectedTab.value = MobileTab.LIBRARY
        }
    }

    fun syncNow() {
        viewModelScope.launch { repository.syncDrive() }
    }

    fun syncCloudNow() {
        viewModelScope.launch { repository.runCloudSync() }
    }

    fun searchImdb(query: String, kind: String) {
        viewModelScope.launch {
            _imdbResults.value = repository.api.searchImdb(query, kind)
        }
    }

    fun applyImdbMatch(item: LibraryItem, imdbId: String) {
        viewModelScope.launch {
            repository.saveManualImdbMatch(item, imdbId)
            _imdbResults.value = emptyList()
        }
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
                repository.postMessage(e.message ?: "Session expired. Please sign in again.")
                return@launch
            } ?: return@launch

            val safeAudioCodecs = setOf("aac", "mp3", "opus", "vorbis", "flac")
            val effectiveMode = if (mode == PlaybackMode.DIRECT && file.name.endsWith(".mkv", ignoreCase = true)) {
                val probe = repository.api.probeMedia(sessionId, file.id)
                when {
                    probe == null -> PlaybackMode.AUDIO_REMUX
                    probe.needsVideoTranscode -> PlaybackMode.TRANSCODE
                    probe.needsAudioTranscode -> PlaybackMode.AUDIO_REMUX
                    probe.audioCodec.isNotBlank() && probe.audioCodec.lowercase() !in safeAudioCodecs -> PlaybackMode.AUDIO_REMUX
                    probe.recommendedMode == "transcode" -> PlaybackMode.TRANSCODE
                    probe.recommendedMode == "audio-remux" -> PlaybackMode.AUDIO_REMUX
                    else -> PlaybackMode.DIRECT
                }
            } else {
                mode
            }

            val progress = repository.state.value.progressMap[file.id]
            val startSec = if (progress != null && !progress.completed && progress.positionSec > 10.0) {
                progress.positionSec
            } else {
                0.0
            }
            val sub = if (repository.state.value.settings.rememberSubtitles) file.subtitles.firstOrNull() else null
            val streamUrl = repository.api.streamUrl(
                sessionId,
                file.id,
                effectiveMode,
                if (effectiveMode != PlaybackMode.DIRECT) startSec else 0.0,
            )
            val subUrl = sub?.let { repository.api.subtitleUrl(sessionId, it.id) }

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

            _onlineSubtitles.value = emptyList()
            _selectedItemId.value = null
            _activePlayback.value = ActiveMobilePlayback(
                item = item,
                file = file,
                episode = episode,
                streamUrl = streamUrl,
                subtitleUrl = subUrl,
                selectedSubtitle = sub,
                subtitlesEnabled = repository.state.value.settings.rememberSubtitles,
                startPositionSec = startSec,
                mode = effectiveMode,
                segments = segments,
                loadNonce = System.currentTimeMillis(),
            )
        }
    }

    fun switchPlaybackMode(playback: ActiveMobilePlayback, mode: PlaybackMode, currentPosSec: Double) {
        viewModelScope.launch {
            val sessionId = repository.sessions.current?.mediaSessionId ?: return@launch
            _activePlayback.value = playback.copy(
                mode = mode,
                startPositionSec = currentPosSec,
                streamUrl = repository.api.streamUrl(
                    sessionId,
                    playback.file.id,
                    mode,
                    if (mode != PlaybackMode.DIRECT) currentPosSec else 0.0,
                ),
                loadNonce = System.currentTimeMillis(),
            )
        }
    }

    fun attachSubtitleToPlayback(
        vttUrl: String?,
        subtitle: SubtitleSidecar?,
        subtitlesEnabled: Boolean,
        currentPosSec: Double,
    ) {
        val current = _activePlayback.value ?: return
        _activePlayback.value = current.copy(
            subtitleUrl = vttUrl,
            selectedSubtitle = subtitle,
            subtitlesEnabled = subtitlesEnabled,
            startPositionSec = currentPosSec,
            loadNonce = System.currentTimeMillis(),
        )
    }

    fun searchOnlineSubtitles(playback: ActiveMobilePlayback, lang: String? = null) {
        val imdbId = repository.state.value.artworkMap[playback.item.id]?.imdbId
        if (imdbId.isNullOrBlank()) {
            _onlineSubtitles.value = emptyList()
            return
        }
        viewModelScope.launch {
            _isSearchingSubtitles.value = true
            try {
                _onlineSubtitles.value = repository.api.searchOnlineSubtitles(
                    imdbId = imdbId,
                    kind = playback.item.kind,
                    season = playback.episode?.seasonNumber,
                    episode = playback.episode?.episodeNumber,
                    lang = lang,
                )
            } finally {
                _isSearchingSubtitles.value = false
            }
        }
    }

    fun loadOnlineSubtitle(candidate: OnlineSubtitleCandidate, currentPosSec: Double) {
        val vttUrl = repository.api.onlineSubtitleUrl(candidate.url)
        val sidecar = SubtitleSidecar(
            id = "online:${candidate.id}",
            name = candidate.fileName,
            language = candidate.languageName,
            format = "vtt",
        )
        attachSubtitleToPlayback(
            vttUrl = vttUrl,
            subtitle = sidecar,
            subtitlesEnabled = true,
            currentPosSec = currentPosSec,
        )
        repository.postMessage("Loaded ${candidate.languageName} subtitles")
    }

    fun castCurrentPlayback(playback: ActiveMobilePlayback, currentPosSec: Double) {
        viewModelScope.launch {
            val sessionId = repository.sessions.current?.mediaSessionId ?: return@launch
            val art = repository.state.value.artworkMap[playback.item.id]
            try {
                castManager.castMedia(
                    mediaSessionId = sessionId,
                    item = playback.item,
                    file = playback.file,
                    episode = playback.episode,
                    posterUrl = art?.backdropUrl ?: art?.posterUrl,
                    positionSec = currentPosSec,
                    mode = playback.mode,
                )
            } catch (e: Exception) {
                repository.postMessage(e.message ?: "Unable to cast right now.")
            }
        }
    }

    fun closePlayback() {
        _activePlayback.value = null
        _onlineSubtitles.value = emptyList()
    }

    fun findNextEpisode(item: LibraryItem, currentEp: LibraryEpisode?): LibraryEpisode? {
        if (item !is LibrarySeries || currentEp == null) return null
        val all = item.allEpisodes
        val idx = all.indexOfFirst { it.id == currentEp.id }
        return if (idx in 0 until all.lastIndex) all[idx + 1] else null
    }

    fun findSuggestedNextItem(currentItem: LibraryItem): LibraryItem? {
        val state = repository.state.value
        val candidates = state.items.filter { it.id != currentItem.id }
        if (candidates.isEmpty()) return null
        val unwatched = candidates.filter { MediaParser.getItemWatchStatus(it, state.progressMap) != "completed" }
        val pool = unwatched.ifEmpty { candidates }

        // 1. Same collection
        val sameCollectionIds = state.collections
            .filter { currentItem.id in it.itemIds }
            .flatMap { it.itemIds }
            .toSet()
        pool.firstOrNull { it.id in sameCollectionIds }?.let { return it }

        // 2. Shared genre or mood
        val genres = currentItem.genres.map { it.lowercase() }.toSet()
        val mood = currentItem.dimensions.mood
        pool.maxByOrNull { cand ->
            val genreOverlap = cand.genres.count { it.lowercase() in genres } * 2
            val moodBonus = if (mood != null && cand.dimensions.mood == mood) 1 else 0
            val kindBonus = if (cand.kind == currentItem.kind) 1 else 0
            genreOverlap + moodBonus + kindBonus
        }?.let { best ->
            if (best.genres.any { it.lowercase() in genres } || (mood != null && best.dimensions.mood == mood)) {
                return best
            }
        }

        // 3. Most recent unwatched
        return pool.maxByOrNull { it.addedAt }
    }

    override fun onCleared() {
        castManager.release()
        super.onCleared()
    }
}
