package pl.entervive.lumaire.ui

import android.app.Activity
import android.app.Application
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import com.google.android.gms.auth.api.identity.Identity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import pl.entervive.lumaire.LumaireMobileApp
import pl.entervive.lumaire.auth.DriveAuthOutcome
import pl.entervive.lumaire.auth.MobileAuthHelper
import pl.entervive.lumaire.cast.MobileCastManager
import pl.entervive.lumaire.core.model.ConnectedFolder
import pl.entervive.lumaire.core.model.DriveFolder
import pl.entervive.lumaire.core.model.ImdbSearchCandidate
import pl.entervive.lumaire.core.model.ItemUserMeta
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
import pl.entervive.lumaire.core.player.LumairePlaybackEngine
import java.io.File
import java.lang.ref.WeakReference
import java.util.Locale

data class ActiveMobilePlayback(
    val item: LibraryItem,
    val file: MediaFile,
    val episode: LibraryEpisode? = null,
    val isExtra: Boolean = false,
    val streamUrl: String = "",
    val subtitleUrl: String? = null,
    val selectedSubtitle: SubtitleSidecar? = null,
    val subtitlesEnabled: Boolean = false,
    val localSubRawContent: String? = null,
    val localSubFileName: String? = null,
    val onlineSubtitleRawUrl: String? = null,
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

class MobileViewModel(
    application: Application,
    private val savedStateHandle: SavedStateHandle,
) : AndroidViewModel(application) {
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
    val isCastingActive: StateFlow<Boolean> = castManager.isCastingActive
    val isRemotePlaying: StateFlow<Boolean> = castManager.isRemotePlaying
    val remotePositionSec: StateFlow<Double> = castManager.remotePositionSec
    val remoteDurationSec: StateFlow<Double> = castManager.remoteDurationSec

    private val _selectedTab = MutableStateFlow(MobileTab.LIBRARY)
    val selectedTab: StateFlow<MobileTab> = _selectedTab.asStateFlow()

    private val _movieFilters = MutableStateFlow(LibraryFilters())
    val movieFilters: StateFlow<LibraryFilters> = _movieFilters.asStateFlow()

    private val _seriesFilters = MutableStateFlow(LibraryFilters())
    val seriesFilters: StateFlow<LibraryFilters> = _seriesFilters.asStateFlow()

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

    private var activityRef = WeakReference<Activity>(null)
    private var restoreAttempted = false
    private var checkTvCodeJob: Job? = null

    init {
        repository.onRefreshFirebaseToken = {
            refreshFirebaseTokenInternal()
        }
        repository.onRefreshDriveToken = {
            refreshDriveTokenInternal()
        }
        repository.onSessionLost = {
            _activePlayback.value = null
            repository.postMessage("Google Drive session expired — please sign in again.")
            signOut(activityRef.get())
        }
    }

    fun attachActivity(activity: Activity) {
        activityRef = WeakReference(activity)
    }

    private suspend fun refreshFirebaseTokenInternal(): String? {
        val saved = repository.secureSession.load() ?: return null
        return try {
            val (newIdToken, newRefreshToken) = repository.api.refreshFirebaseIdToken(saved.firebaseRefreshToken)
            repository.secureSession.save(saved.user, newRefreshToken)
            repository.sessions.updateFirebaseToken(newIdToken, System.currentTimeMillis() + 55 * 60 * 1000L)
            newIdToken
        } catch (_: Exception) {
            null
        }
    }

    private suspend fun refreshDriveTokenInternal(): String? {
        val activity = activityRef.get() ?: return null
        val email = repository.sessions.current?.user?.email
        return try {
            when (val outcome = authHelper.requestDriveReadonlyAuthorization(activity, email)) {
                is DriveAuthOutcome.TokenReady -> {
                    repository.sessions.updateDriveToken(
                        outcome.accessToken,
                        System.currentTimeMillis() + 50 * 60 * 1000L,
                    )
                    outcome.accessToken
                }
                is DriveAuthOutcome.NeedsConsent -> null
            }
        } catch (_: Exception) {
            null
        }
    }

    fun selectTab(tab: MobileTab) {
        _selectedTab.value = tab
    }

    fun updateMovieFilters(next: LibraryFilters) {
        _movieFilters.value = next
    }

    fun updateSeriesFilters(next: LibraryFilters) {
        _seriesFilters.value = next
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
        attachActivity(activity)
        if (restoreAttempted || repository.sessions.current != null || _isRestoringSession.value) return
        val saved = repository.secureSession.load() ?: run {
            restoreAttempted = true
            return
        }

        viewModelScope.launch {
            _isRestoringSession.value = true
            try {
                val (newIdToken, newRefreshToken) = repository.api.refreshFirebaseIdToken(saved.firebaseRefreshToken)
                // Persist rotated refresh token before requesting Drive auth so it is never lost
                repository.secureSession.save(saved.user, newRefreshToken)
                when (val outcome = authHelper.requestDriveReadonlyAuthorization(activity, saved.user.email)) {
                    is DriveAuthOutcome.TokenReady -> {
                        restoreAttempted = true
                        finishSignIn(saved.user, newIdToken, newRefreshToken, outcome.accessToken, silent = true)
                    }
                    is DriveAuthOutcome.NeedsConsent -> {
                        // Do not pop up an unsolicited consent screen on cold start
                        restoreAttempted = true
                    }
                }
            } catch (e: Exception) {
                val msg = e.message.orEmpty()
                if (msg.contains("(400)") || msg.contains("(401)") || msg.contains("(403)")) {
                    restoreAttempted = true
                }
                // On offline/transient errors keep restoreAttempted = false so next resume can retry
            } finally {
                _isRestoringSession.value = false
            }
        }
    }

    fun openLinkTv(initialCode: String? = null) {
        val cleaned = initialCode?.uppercase(Locale.ROOT)?.filter { it.isLetterOrDigit() }?.take(6)
        _pendingTvCode.value = cleaned
        _tvCodeLookup.value = null
        _tvApprovedDevice.value = null
        _showLinkTv.value = true
        if (cleaned?.length == 6) checkTvCode(cleaned)
    }

    fun closeLinkTv() {
        checkTvCodeJob?.cancel()
        _showLinkTv.value = false
        _tvCodeLookup.value = null
        _tvApprovedDevice.value = null
    }

    fun checkTvCode(rawCode: String) {
        checkTvCodeJob?.cancel()
        val cleaned = rawCode.uppercase(Locale.ROOT).filter { it.isLetterOrDigit() }.take(6)
        _pendingTvCode.value = cleaned
        _tvApprovedDevice.value = null
        if (cleaned.length != 6) {
            _tvCodeLookup.value = null
            return
        }
        checkTvCodeJob = viewModelScope.launch {
            _tvCodeLookup.value = repository.api.lookupTvPairCode(cleaned)
        }
    }

    fun approveTvCode(code: String) {
        val session = repository.sessions.current
        if (session == null) {
            _tvCodeLookup.value = TvCodeLookupResponse(valid = false, error = "Sign in with Google first.")
            return
        }
        val cleaned = code.uppercase(Locale.ROOT).filter { it.isLetterOrDigit() }.take(6)
        if (cleaned.length != 6) return
        viewModelScope.launch {
            _isApprovingTv.value = true
            try {
                val fbToken = repository.withValidFirebaseToken { it }
                val driveToken = repository.withValidDriveToken { it }
                val fbRefresh = repository.secureSession.load()?.firebaseRefreshToken
                val deviceName = repository.api.authorizeTvPairCode(
                    code = cleaned,
                    firebaseIdToken = fbToken,
                    driveAccessToken = driveToken,
                    displayName = session.user.displayName,
                    connectedFolders = repository.state.value.folders,
                    firebaseRefreshToken = fbRefresh,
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

    private fun savePendingAuth(user: LumaireUser, fbToken: String, fbRefresh: String?) {
        savedStateHandle[KEY_PENDING_UID] = user.uid
        savedStateHandle[KEY_PENDING_EMAIL] = user.email
        savedStateHandle[KEY_PENDING_EMAIL_VERIFIED] = user.emailVerified
        savedStateHandle[KEY_PENDING_DISPLAY_NAME] = user.displayName
        savedStateHandle[KEY_PENDING_PHOTO_URL] = user.photoUrl
        savedStateHandle[KEY_PENDING_FB_TOKEN] = fbToken
        savedStateHandle[KEY_PENDING_FB_REFRESH] = fbRefresh
    }

    private fun loadPendingAuth(): Triple<LumaireUser, String, String?>? {
        val uid = savedStateHandle.get<String>(KEY_PENDING_UID) ?: return null
        val fbToken = savedStateHandle.get<String>(KEY_PENDING_FB_TOKEN) ?: return null
        val user = LumaireUser(
            uid = uid,
            email = savedStateHandle.get<String>(KEY_PENDING_EMAIL),
            emailVerified = savedStateHandle.get<Boolean>(KEY_PENDING_EMAIL_VERIFIED) ?: false,
            displayName = savedStateHandle.get<String>(KEY_PENDING_DISPLAY_NAME),
            photoUrl = savedStateHandle.get<String>(KEY_PENDING_PHOTO_URL),
        )
        return Triple(user, fbToken, savedStateHandle.get<String>(KEY_PENDING_FB_REFRESH))
    }

    private fun clearPendingAuth() {
        savedStateHandle.remove<String>(KEY_PENDING_UID)
        savedStateHandle.remove<String>(KEY_PENDING_EMAIL)
        savedStateHandle.remove<Boolean>(KEY_PENDING_EMAIL_VERIFIED)
        savedStateHandle.remove<String>(KEY_PENDING_DISPLAY_NAME)
        savedStateHandle.remove<String>(KEY_PENDING_PHOTO_URL)
        savedStateHandle.remove<String>(KEY_PENDING_FB_TOKEN)
        savedStateHandle.remove<String>(KEY_PENDING_FB_REFRESH)
    }

    fun startGoogleSignIn(activity: Activity, onNeedsDriveConsent: (android.content.IntentSender) -> Unit) {
        attachActivity(activity)
        viewModelScope.launch {
            _isSigningIn.value = true
            _authError.value = null
            try {
                val idToken = authHelper.requestGoogleIdToken(activity)
                val (user, firebaseToken, refreshToken) = repository.api.exchangeGoogleIdTokenWithFirebase(idToken)
                savePendingAuth(user, firebaseToken, refreshToken)

                when (val outcome = authHelper.requestDriveReadonlyAuthorization(activity, user.email)) {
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
        attachActivity(activity)
        if (data == null) {
            clearPendingAuth()
            _authError.value = "Read-only Google Drive access was cancelled."
            _isSigningIn.value = false
            return
        }
        viewModelScope.launch {
            try {
                val result = Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data)
                val token = result.accessToken
                val pending = loadPendingAuth()
                if (!token.isNullOrBlank() && pending != null) {
                    val (user, fb, refresh) = pending
                    finishSignIn(user, fb, refresh, token)
                } else {
                    clearPendingAuth()
                    _authError.value = "Read-only Google Drive access was denied."
                    _isSigningIn.value = false
                }
            } catch (e: Exception) {
                clearPendingAuth()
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
            val now = System.currentTimeMillis()
            repository.sessions.setSession(
                ActiveSession(
                    user = user,
                    driveAccessToken = driveToken,
                    firebaseIdToken = firebaseToken,
                    mediaSessionId = mediaSession.sessionId,
                    mediaSessionExpiresAt = mediaSession.expiresAt,
                    driveTokenExpiresAt = now + 50 * 60 * 1000L,
                    firebaseTokenExpiresAt = now + 55 * 60 * 1000L,
                ),
            )
            if (!firebaseRefreshToken.isNullOrBlank()) {
                repository.secureSession.save(user, firebaseRefreshToken)
            }
            clearPendingAuth()
            restoreAttempted = true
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

    fun signOut(activity: Activity? = activityRef.get()) {
        viewModelScope.launch {
            _activePlayback.value = null
            _selectedItemId.value = null
            _showLinkTv.value = false
            _onlineSubtitles.value = emptyList()
            clearPendingAuth()
            if (castManager.isCastingActive.value) {
                castManager.stopCasting()
            } else {
                castManager.revokeActiveToken()
            }
            if (activity != null) {
                authHelper.clearCredentialState(activity)
            }
            repository.signOut()
        }
    }

    suspend fun listSharedDrives(): List<DriveFolder> {
        return try {
            repository.withValidDriveToken { token ->
                repository.driveApi.listSharedDrives(token)
            }
        } catch (_: AuthExpiredException) {
            repository.onSessionLost?.invoke()
            emptyList()
        } catch (e: Exception) {
            repository.postMessage(e.message ?: "Could not load shared drives.")
            emptyList()
        }
    }

    suspend fun listSubfolders(parentId: String, driveName: String?): List<DriveFolder> {
        return try {
            repository.withValidDriveToken { token ->
                repository.driveApi.listSubfolders(token, parentId, driveName)
            }
        } catch (_: AuthExpiredException) {
            repository.onSessionLost?.invoke()
            emptyList()
        } catch (e: Exception) {
            repository.postMessage(e.message ?: "Could not load folders.")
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

    fun updateItemMeta(itemId: String, meta: ItemUserMeta) {
        repository.updateItemMeta(itemId, meta)
    }

    fun markWatched(item: LibraryItem, watched: Boolean) {
        repository.markItemWatched(item, watched)
    }

    fun createCollection(name: String, description: String? = null) {
        repository.createCollection(name, description)
    }

    fun deleteCollection(id: String) {
        repository.deleteCollection(id)
    }

    fun toggleItemInCollection(collectionId: String, itemId: String) {
        repository.toggleItemInCollection(collectionId, itemId)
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
    ) {
        viewModelScope.launch {
            val sessionId = try {
                repository.ensureMediaSession()
            } catch (e: Exception) {
                repository.postMessage(e.message ?: "Session expired. Please sign in again.")
                return@launch
            } ?: return@launch

            val progress = repository.state.value.progressMap[file.id]
            val startSec = if (progress != null && !progress.completed && progress.positionSec > 10.0) {
                progress.positionSec
            } else {
                0.0
            }
            val offsetSec = if (mode != PlaybackMode.DIRECT) startSec else 0.0
            val sub = if (repository.state.value.settings.rememberSubtitles) file.subtitles.firstOrNull() else null
            val streamUrl = repository.api.streamUrl(sessionId, file.id, mode, offsetSec)
            val subUrl = sub?.let { repository.api.subtitleUrl(sessionId, it.id, offsetSec) }
            val nonce = System.currentTimeMillis()

            _onlineSubtitles.value = emptyList()
            _activePlayback.value = ActiveMobilePlayback(
                item = item,
                file = file,
                episode = episode,
                isExtra = isExtra,
                streamUrl = streamUrl,
                subtitleUrl = subUrl,
                selectedSubtitle = sub,
                subtitlesEnabled = sub != null,
                startPositionSec = startSec,
                mode = mode,
                segments = null,
                loadNonce = nonce,
            )

            // Fetch intro/recap/outro segments asynchronously so playback starts instantly
            val imdbId = repository.state.value.artworkMap[item.id]?.imdbId
            if (!isExtra && !imdbId.isNullOrBlank()) {
                launch {
                    val segments = repository.api.lookupSegments(
                        imdbId = imdbId,
                        isMovie = item.kind == "movie",
                        season = episode?.seasonNumber,
                        episode = episode?.episodeNumber,
                    )
                    if (segments != null && _activePlayback.value?.loadNonce == nonce) {
                        _activePlayback.value = _activePlayback.value?.copy(segments = segments)
                    }
                }
            }
        }
    }

    private suspend fun buildSubtitleUrlFor(
        playback: ActiveMobilePlayback,
        sessionId: String,
        offsetSec: Double,
        nonce: Long,
    ): String? {
        if (!playback.subtitlesEnabled) return null
        val selected = playback.selectedSubtitle ?: return null
        return when {
            selected.id.startsWith("embedded:") -> null
            selected.id.startsWith("local:") && playback.localSubRawContent != null -> {
                writeShiftedLocalSubtitle(playback.localSubRawContent, offsetSec, nonce)
            }
            selected.id.startsWith("online:") && !playback.onlineSubtitleRawUrl.isNullOrBlank() -> {
                repository.api.onlineSubtitleUrl(playback.onlineSubtitleRawUrl, offsetSec)
            }
            else -> repository.api.subtitleUrl(sessionId, selected.id, offsetSec)
        }
    }

    fun switchPlaybackMode(playback: ActiveMobilePlayback, mode: PlaybackMode, currentPosSec: Double) {
        viewModelScope.launch {
            val sessionId = repository.sessions.current?.mediaSessionId ?: return@launch
            val offsetSec = if (mode != PlaybackMode.DIRECT) currentPosSec else 0.0
            val nonce = System.currentTimeMillis()
            val subUrl = buildSubtitleUrlFor(playback, sessionId, offsetSec, nonce)
            _activePlayback.value = playback.copy(
                mode = mode,
                startPositionSec = currentPosSec,
                streamUrl = repository.api.streamUrl(sessionId, playback.file.id, mode, offsetSec),
                subtitleUrl = subUrl,
                loadNonce = nonce,
            )
        }
    }

    fun seekTranscode(targetMs: Long) {
        val current = _activePlayback.value ?: return
        if (current.mode == PlaybackMode.DIRECT) return
        val targetSec = (targetMs / 1000.0).coerceAtLeast(0.0)
        switchPlaybackMode(current, current.mode, targetSec)
    }

    fun reloadAfterAuthRefresh(currentPosSec: Double) {
        val current = _activePlayback.value ?: return
        viewModelScope.launch {
            val sessionId = try {
                repository.ensureMediaSession(forceRefresh = true)
            } catch (_: Exception) {
                repository.onSessionLost?.invoke()
                return@launch
            } ?: return@launch
            val offsetSec = if (current.mode != PlaybackMode.DIRECT) currentPosSec else 0.0
            val nonce = System.currentTimeMillis()
            val subUrl = buildSubtitleUrlFor(current, sessionId, offsetSec, nonce)
            _activePlayback.value = current.copy(
                streamUrl = repository.api.streamUrl(sessionId, current.file.id, current.mode, offsetSec),
                subtitleUrl = subUrl,
                startPositionSec = currentPosSec,
                loadNonce = nonce,
            )
        }
    }

    fun attachSubtitleToPlayback(
        vttUrl: String?,
        subtitle: SubtitleSidecar?,
        subtitlesEnabled: Boolean,
        currentPosSec: Double,
        onlineRawUrl: String? = null,
    ) {
        val current = _activePlayback.value ?: return
        val sessionId = repository.sessions.current?.mediaSessionId
        if (!subtitlesEnabled && vttUrl == null && subtitle == null) {
            _activePlayback.value = current.copy(
                subtitleUrl = null,
                selectedSubtitle = null,
                subtitlesEnabled = false,
                localSubRawContent = null,
                localSubFileName = null,
                onlineSubtitleRawUrl = null,
            )
            return
        }
        val offsetSec = if (current.mode != PlaybackMode.DIRECT) currentPosSec else 0.0
        val resolvedSubUrl = when {
            subtitle != null && !subtitle.id.startsWith("online:") && !subtitle.id.startsWith("local:") && !subtitle.id.startsWith("embedded:") && sessionId != null ->
                repository.api.subtitleUrl(sessionId, subtitle.id, offsetSec)
            !onlineRawUrl.isNullOrBlank() ->
                repository.api.onlineSubtitleUrl(onlineRawUrl, offsetSec)
            else -> vttUrl
        }
        val nextStreamUrl = if (current.mode != PlaybackMode.DIRECT && sessionId != null) {
            repository.api.streamUrl(sessionId, current.file.id, current.mode, offsetSec)
        } else {
            current.streamUrl
        }
        _activePlayback.value = current.copy(
            streamUrl = nextStreamUrl,
            subtitleUrl = resolvedSubUrl,
            selectedSubtitle = subtitle,
            subtitlesEnabled = subtitlesEnabled,
            localSubRawContent = null,
            localSubFileName = null,
            onlineSubtitleRawUrl = onlineRawUrl,
            startPositionSec = currentPosSec,
            loadNonce = System.currentTimeMillis(),
        )
    }

    fun selectEmbeddedSubtitle(trackKey: String) {
        val current = _activePlayback.value ?: return
        val sidecar = SubtitleSidecar(
            id = trackKey,
            name = "Embedded",
            language = "Embedded",
            format = "embedded",
        )
        // Intentionally do NOT bump loadNonce so ExoPlayer switches tracks without reloading
        _activePlayback.value = current.copy(
            subtitleUrl = null,
            selectedSubtitle = sidecar,
            subtitlesEnabled = true,
            localSubRawContent = null,
            localSubFileName = null,
            onlineSubtitleRawUrl = null,
        )
    }

    fun loadLocalSubtitle(uri: Uri, currentPosSec: Double) {
        val current = _activePlayback.value ?: return
        viewModelScope.launch {
            try {
                val app = getApplication<Application>()
                val (rawText, displayName) = withContext(Dispatchers.IO) {
                    val name = queryDisplayName(app, uri) ?: "local.srt"
                    val text = app.contentResolver.openInputStream(uri)?.use { stream ->
                        stream.bufferedReader(Charsets.UTF_8).readText()
                    } ?: throw IllegalStateException("Could not read subtitle file.")
                    text to name
                }
                val offsetSec = if (current.mode != PlaybackMode.DIRECT) currentPosSec else 0.0
                val nonce = System.currentTimeMillis()
                val fileUri = writeShiftedLocalSubtitle(rawText, offsetSec, nonce)
                val sessionId = repository.sessions.current?.mediaSessionId
                val nextStreamUrl = if (current.mode != PlaybackMode.DIRECT && sessionId != null) {
                    repository.api.streamUrl(sessionId, current.file.id, current.mode, offsetSec)
                } else {
                    current.streamUrl
                }
                val sidecar = SubtitleSidecar(
                    id = "local:$nonce",
                    name = displayName,
                    language = displayName.substringBeforeLast('.').take(24).ifBlank { "Local" },
                    format = "vtt",
                )
                _activePlayback.value = current.copy(
                    streamUrl = nextStreamUrl,
                    subtitleUrl = fileUri,
                    selectedSubtitle = sidecar,
                    subtitlesEnabled = true,
                    localSubRawContent = rawText,
                    localSubFileName = displayName,
                    onlineSubtitleRawUrl = null,
                    startPositionSec = currentPosSec,
                    loadNonce = nonce,
                )
                repository.postMessage("Loaded $displayName")
            } catch (e: Exception) {
                repository.postMessage(e.message ?: "Failed to load subtitle file.")
            }
        }
    }

    private fun queryDisplayName(app: Application, uri: Uri): String? = try {
        app.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        }
    } catch (_: Exception) {
        uri.lastPathSegment
    }

    private suspend fun writeShiftedLocalSubtitle(
        rawContent: String,
        offsetSec: Double,
        nonce: Long,
    ): String = withContext(Dispatchers.IO) {
        val cacheDir = getApplication<Application>().cacheDir
        // Clean up previous temporary local subtitle files
        cacheDir.listFiles { f -> f.name.startsWith("local_sub_") && f.name.endsWith(".vtt") }
            ?.forEach { old -> old.delete() }
        val vtt = convertAndShiftToVtt(rawContent, offsetSec)
        val outFile = File(cacheDir, "local_sub_$nonce.vtt")
        outFile.writeText(vtt, Charsets.UTF_8)
        Uri.fromFile(outFile).toString()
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
        val current = _activePlayback.value ?: return
        val offsetSec = if (current.mode != PlaybackMode.DIRECT) currentPosSec else 0.0
        val vttUrl = repository.api.onlineSubtitleUrl(candidate.url, offsetSec)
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
            onlineRawUrl = candidate.url,
        )
        repository.postMessage("Loaded ${candidate.languageName} subtitles")
    }

    fun castCurrentPlayback(
        playback: ActiveMobilePlayback,
        currentPosSec: Double,
        onStarted: (() -> Unit)? = null,
    ) {
        viewModelScope.launch {
            val sessionId = repository.sessions.current?.mediaSessionId ?: return@launch
            val art = repository.state.value.artworkMap[playback.item.id]
            try {
                val activeSubId = if (playback.subtitlesEnabled) playback.selectedSubtitle?.id else null
                val started = castManager.castMedia(
                    mediaSessionId = sessionId,
                    item = playback.item,
                    file = playback.file,
                    episode = playback.episode,
                    posterUrl = art?.backdropUrl ?: art?.posterUrl,
                    positionSec = currentPosSec,
                    mode = playback.mode,
                    activeSubtitleId = activeSubId,
                )
                if (started) {
                    onStarted?.invoke()
                }
            } catch (e: Exception) {
                repository.postMessage(e.message ?: "Unable to cast right now.")
            }
        }
    }

    fun flushPlaybackProgress(engine: LumairePlaybackEngine) {
        val pb = _activePlayback.value ?: return
        val snap = engine.snapshot.value
        val posSec = snap.positionMs / 1000.0
        val durSec = snap.durationMs / 1000.0
        if (posSec > 1.0) {
            repository.saveProgress(pb.item, pb.file, pb.episode, posSec, durSec)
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
        checkTvCodeJob?.cancel()
        activityRef.clear()
        castManager.release()
        super.onCleared()
    }

    companion object {
        private const val KEY_PENDING_UID = "pending_uid"
        private const val KEY_PENDING_EMAIL = "pending_email"
        private const val KEY_PENDING_EMAIL_VERIFIED = "pending_email_verified"
        private const val KEY_PENDING_DISPLAY_NAME = "pending_display_name"
        private const val KEY_PENDING_PHOTO_URL = "pending_photo_url"
        private const val KEY_PENDING_FB_TOKEN = "pending_fb_token"
        private const val KEY_PENDING_FB_REFRESH = "pending_fb_refresh"

        private val CUE_LINE_REGEX = Regex(
            """^((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})(.*)$""",
        )

        private fun convertAndShiftToVtt(raw: String, offsetSec: Double): String {
            val normalized = raw
                .removePrefix("\uFEFF")
                .replace("\r\n", "\n")
                .replace('\r', '\n')
            val blocks = normalized.split(Regex("\n{2,}"))
            val out = StringBuilder("WEBVTT\n\n")
            val shiftMs = (offsetSec * 1000.0).toLong().coerceAtLeast(0L)
            for (block in blocks) {
                val lines = block.lines()
                val first = lines.firstOrNull()?.trim().orEmpty()
                if (first.isEmpty() || first.startsWith("WEBVTT") || first.startsWith("NOTE")) continue
                val cueIdx = lines.indexOfFirst { CUE_LINE_REGEX.matches(it.trim()) }
                if (cueIdx < 0) continue
                val match = CUE_LINE_REGEX.matchEntire(lines[cueIdx].trim()) ?: continue
                val startMs = parseTimestampMs(match.groupValues[1]) - shiftMs
                val endMs = parseTimestampMs(match.groupValues[2]) - shiftMs
                if (endMs <= 0L) continue
                val clampedStart = startMs.coerceAtLeast(0L)
                val settings = match.groupValues[3]
                out.append(formatVttTimestamp(clampedStart))
                    .append(" --> ")
                    .append(formatVttTimestamp(endMs))
                    .append(settings)
                    .append('\n')
                for (i in cueIdx + 1 until lines.size) {
                    out.append(lines[i]).append('\n')
                }
                out.append('\n')
            }
            return out.toString()
        }

        private fun parseTimestampMs(ts: String): Long {
            val clean = ts.replace(',', '.')
            val parts = clean.split(':')
            val (h, m, sAndMs) = if (parts.size == 3) {
                Triple(parts[0].toLong(), parts[1].toLong(), parts[2])
            } else {
                Triple(0L, parts[0].toLong(), parts[1])
            }
            val secParts = sAndMs.split('.')
            val s = secParts[0].toLong()
            val ms = secParts.getOrNull(1)?.padEnd(3, '0')?.take(3)?.toLong() ?: 0L
            return ((h * 3600L + m * 60L + s) * 1000L) + ms
        }

        private fun formatVttTimestamp(ms: Long): String {
            val total = ms.coerceAtLeast(0L)
            val h = total / 3_600_000L
            val m = (total % 3_600_000L) / 60_000L
            val s = (total % 60_000L) / 1000L
            val rem = total % 1000L
            return "%02d:%02d:%02d.%03d".format(Locale.US, h, m, s, rem)
        }
    }
}
