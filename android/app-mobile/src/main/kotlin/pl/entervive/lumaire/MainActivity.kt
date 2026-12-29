package pl.entervive.lumaire

import android.app.Activity
import android.app.PictureInPictureParams
import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.util.Rational
import androidx.activity.SystemBarStyle
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CollectionsBookmark
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.LiveTv
import androidx.compose.material.icons.filled.Movie
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.ScaffoldDefaults
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import pl.entervive.lumaire.core.design.LumaireColors
import pl.entervive.lumaire.core.design.LumaireTheme
import pl.entervive.lumaire.core.player.LumairePlaybackEngine
import pl.entervive.lumaire.ui.BrowseGridScreen
import pl.entervive.lumaire.ui.CollectionsScreen
import pl.entervive.lumaire.ui.DetailScreen
import pl.entervive.lumaire.ui.FoldersSettingsScreen
import pl.entervive.lumaire.ui.LibraryHomeScreen
import pl.entervive.lumaire.ui.LinkTvScreen
import pl.entervive.lumaire.ui.MobilePlayerScreen
import pl.entervive.lumaire.ui.MobileTab
import pl.entervive.lumaire.ui.MobileViewModel
import pl.entervive.lumaire.ui.SignedOutScreen

class MainActivity : AppCompatActivity() {
    private val viewModel: MobileViewModel by viewModels()
    private lateinit var playbackEngine: LumairePlaybackEngine
    private var isInPiP by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        playbackEngine = LumairePlaybackEngine(this, viewModel.repository.httpClient)
        viewModel.attachActivity(this)
        handlePairingIntent(intent)
        viewModel.tryRestoreSession(this)

        setContent {
            LumaireTheme {
                val state by viewModel.libraryState.collectAsState()
                val session by viewModel.activeSession.collectAsState()
                val tab by viewModel.selectedTab.collectAsState()
                val movieFilters by viewModel.movieFilters.collectAsState()
                val seriesFilters by viewModel.seriesFilters.collectAsState()
                val selectedItemId by viewModel.selectedItemId.collectAsState()
                val activePlayback by viewModel.activePlayback.collectAsState()
                val playerSnap by playbackEngine.snapshot.collectAsState()
                val isSigningIn by viewModel.isSigningIn.collectAsState()
                val isRestoring by viewModel.isRestoringSession.collectAsState()
                val authError by viewModel.authError.collectAsState()
                val showLinkTv by viewModel.showLinkTv.collectAsState()
                val pendingTvCode by viewModel.pendingTvCode.collectAsState()
                val tvLookup by viewModel.tvCodeLookup.collectAsState()
                val isApprovingTv by viewModel.isApprovingTv.collectAsState()
                val tvApprovedDevice by viewModel.tvApprovedDevice.collectAsState()
                val imdbResults by viewModel.imdbResults.collectAsState()
                val onlineSubtitles by viewModel.onlineSubtitles.collectAsState()
                val isSearchingSubs by viewModel.isSearchingSubtitles.collectAsState()
                val castDevice by viewModel.connectedCastDevice.collectAsState()
                val castStatus by viewModel.castStatus.collectAsState()
                val isCastingActive by viewModel.isCastingActive.collectAsState()
                val isRemotePlaying by viewModel.isRemotePlaying.collectAsState()
                val remotePosSec by viewModel.remotePositionSec.collectAsState()
                val remoteDurSec by viewModel.remoteDurationSec.collectAsState()

                val snackbarHostState = remember { SnackbarHostState() }
                val consentLauncher = rememberLauncherForActivityResult(
                    contract = ActivityResultContracts.StartIntentSenderForResult(),
                ) { result ->
                    if (result.resultCode == Activity.RESULT_OK) {
                        viewModel.handleDriveConsentResult(this, result.data)
                    } else {
                        viewModel.handleDriveConsentResult(this, null)
                    }
                }

                LaunchedEffect(state.statusMessage) {
                    state.statusMessage?.let {
                        snackbarHostState.showSnackbar(it)
                        viewModel.repository.clearStatusMessage()
                    }
                }
                LaunchedEffect(castStatus) {
                    castStatus?.let {
                        snackbarHostState.showSnackbar(it)
                        viewModel.castManager.clearStatus()
                    }
                }
                LaunchedEffect(selectedItemId, state.items) {
                    if (selectedItemId != null && state.items.none { it.id == selectedItemId }) {
                        viewModel.openDetails(null)
                    }
                }
                LaunchedEffect(activePlayback != null, playerSnap.isPlaying, isCastingActive) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        try {
                            val autoEnter = activePlayback != null && playerSnap.isPlaying && !isCastingActive
                            setPictureInPictureParams(buildPipParams(autoEnter))
                        } catch (_: Exception) {
                        }
                    }
                }

                val showBottomNav = activePlayback == null &&
                    session != null &&
                    !showLinkTv &&
                    selectedItemId == null

                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(LumaireColors.CinemaBlack),
                ) {
                    when {
                        activePlayback != null -> {
                            val pb = activePlayback!!
                            val nextEp = viewModel.findNextEpisode(pb.item, pb.episode)
                            val suggested = if (nextEp == null) viewModel.findSuggestedNextItem(pb.item) else null
                            MobilePlayerScreen(
                                playback = pb,
                                engine = playbackEngine,
                                sessionId = session?.mediaSessionId,
                                driveThumbUrl = { sid, fid -> viewModel.repository.api.driveThumbUrl(sid, fid) },
                                driveSubtitleUrl = { sid, fid -> viewModel.repository.api.subtitleUrl(sid, fid) },
                                itemArtwork = state.artworkMap[pb.item.id],
                                suggestedItemArtwork = suggested?.let { state.artworkMap[it.id] },
                                progressMap = state.progressMap,
                                connectedCastDevice = castDevice,
                                isCastingActive = isCastingActive,
                                isRemotePlaying = isRemotePlaying,
                                remotePositionSec = remotePosSec,
                                remoteDurationSec = remoteDurSec,
                                isInPiP = isInPiP,
                                subtitleStyle = state.enhancements.subtitleStyle,
                                nextEpisode = nextEp,
                                suggestedItem = suggested,
                                onlineSubtitles = onlineSubtitles,
                                isSearchingSubtitles = isSearchingSubs,
                                autoplayNext = state.settings.autoplayNext,
                                autoSkipIntro = state.settings.autoSkipIntro,
                                autoSkipRecap = state.settings.autoSkipRecap,
                                defaultSpeed = state.settings.defaultSpeed.toFloat(),
                                onSaveProgress = { pos, dur ->
                                    viewModel.repository.saveProgress(pb.item, pb.file, pb.episode, pos, dur)
                                },
                                onSwitchMode = { mode, pos -> viewModel.switchPlaybackMode(pb, mode, pos) },
                                onSeekTranscode = { targetMs -> viewModel.seekTranscode(targetMs) },
                                onReloadAfterAuthRefresh = { pos -> viewModel.reloadAfterAuthRefresh(pos) },
                                onSelectDriveSubtitle = { url, sub, enabled, pos ->
                                    viewModel.attachSubtitleToPlayback(url, sub, enabled, pos)
                                },
                                onSelectEmbeddedSubtitle = { trackKey -> viewModel.selectEmbeddedSubtitle(trackKey) },
                                onLoadLocalSubtitle = { uri, pos -> viewModel.loadLocalSubtitle(uri, pos) },
                                onUpdateSubtitleStyle = { style ->
                                    viewModel.repository.updateEnhancements(
                                        state.enhancements.copy(subtitleStyle = style),
                                    )
                                },
                                onSearchOnlineSubtitles = { lang -> viewModel.searchOnlineSubtitles(pb, lang) },
                                onSelectOnlineSubtitle = { cand, pos -> viewModel.loadOnlineSubtitle(cand, pos) },
                                onCast = { pos, onStarted -> viewModel.castCurrentPlayback(pb, pos, onStarted) },
                                onCastTogglePlayPause = { viewModel.castManager.togglePlayPause() },
                                onCastSeekBy = { delta -> viewModel.castManager.seekBy(delta) },
                                onCastStop = { viewModel.castManager.stopCasting() },
                                onPollCastStatus = { viewModel.castManager.pollRemoteStatus() },
                                onPlayNextEpisode = { next -> viewModel.startPlayback(pb.item, next.file, next) },
                                onPlaySuggestedItem = { nextItem -> viewModel.quickPlay(nextItem) },
                                onClose = { viewModel.closePlayback() },
                            )
                        }

                        session == null && isRestoring -> {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(LumaireColors.CinemaBlack),
                                contentAlignment = Alignment.Center,
                            ) {
                                CircularProgressIndicator(color = LumaireColors.CinemaAmber)
                            }
                        }

                        session == null -> {
                            SignedOutScreen(
                                serverUrl = state.serverUrl,
                                isSigningIn = isSigningIn,
                                error = authError,
                                onSignIn = {
                                    viewModel.startGoogleSignIn(this@MainActivity) { sender ->
                                        consentLauncher.launch(IntentSenderRequest.Builder(sender).build())
                                    }
                                },
                                onUpdateServerUrl = { viewModel.repository.setServerUrl(it) },
                            )
                        }

                        showLinkTv -> {
                            LinkTvScreen(
                                initialCode = pendingTvCode,
                                lookup = tvLookup,
                                isApproving = isApprovingTv,
                                approvedDevice = tvApprovedDevice,
                                userEmail = session?.user?.email,
                                onCodeChange = { viewModel.checkTvCode(it) },
                                onApprove = { viewModel.approveTvCode(it) },
                                onClose = { viewModel.closeLinkTv() },
                            )
                        }

                        selectedItemId != null -> {
                            val item = state.items.find { it.id == selectedItemId }
                            if (item != null) {
                                DetailScreen(
                                    item = item,
                                    state = state,
                                    sessionId = session?.mediaSessionId,
                                    driveThumbUrl = { sid, fid -> viewModel.repository.api.driveThumbUrl(sid, fid) },
                                    imdbResults = imdbResults,
                                    onBack = { viewModel.openDetails(null) },
                                    onPlayMovie = { movie -> viewModel.startPlayback(movie, movie.file, null) },
                                    onPlayEpisode = { series, ep -> viewModel.startPlayback(series, ep.file, ep) },
                                    onPlayExtra = { series, extra ->
                                        viewModel.startPlayback(series, extra.file, null, isExtra = true)
                                    },
                                    onMarkWatched = { watched -> viewModel.markWatched(item, watched) },
                                    onUpdateItemMeta = { meta -> viewModel.updateItemMeta(item.id, meta) },
                                    onSearchImdb = { q -> viewModel.searchImdb(q, item.kind) },
                                    onSelectImdb = { id -> viewModel.applyImdbMatch(item, id) },
                                    onToggleCollection = { colId, itemId ->
                                        viewModel.toggleItemInCollection(colId, itemId)
                                    },
                                    onOpenDetails = { related -> viewModel.openDetails(related.id) },
                                )
                            }
                        }

                        else -> {
                            Scaffold(
                                containerColor = LumaireColors.CinemaBlack,
                                contentWindowInsets = if (tab == MobileTab.LIBRARY) {
                                    WindowInsets(0)
                                } else {
                                    ScaffoldDefaults.contentWindowInsets
                                },
                                bottomBar = {
                                    NavigationBar(
                                        containerColor = LumaireColors.CinemaSurface,
                                        modifier = Modifier.border(0.5.dp, LumaireColors.CinemaBorder),
                                    ) {
                                        MobileTab.entries.forEach { entry ->
                                            val icon = when (entry) {
                                                MobileTab.LIBRARY -> Icons.Default.Home
                                                MobileTab.MOVIES -> Icons.Default.Movie
                                                MobileTab.SERIES -> Icons.Default.LiveTv
                                                MobileTab.COLLECTIONS -> Icons.Default.CollectionsBookmark
                                                MobileTab.FOLDERS -> Icons.Default.Folder
                                            }
                                            NavigationBarItem(
                                                selected = tab == entry,
                                                onClick = { viewModel.selectTab(entry) },
                                                icon = { Icon(icon, contentDescription = entry.label) },
                                                label = { Text(entry.label, fontSize = 10.sp) },
                                                colors = NavigationBarItemDefaults.colors(
                                                    selectedIconColor = LumaireColors.CinemaBlack,
                                                    selectedTextColor = LumaireColors.CinemaAmber,
                                                    indicatorColor = LumaireColors.CinemaAmber,
                                                    unselectedIconColor = LumaireColors.CinemaMuted,
                                                    unselectedTextColor = LumaireColors.CinemaMuted,
                                                ),
                                            )
                                        }
                                    }
                                },
                            ) { padding ->
                                Box(
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .background(LumaireColors.CinemaBlack)
                                        .padding(padding),
                                ) {
                                    when (tab) {
                                        MobileTab.LIBRARY -> LibraryHomeScreen(
                                            state = state,
                                            sessionId = session?.mediaSessionId,
                                            driveThumbUrl = { sid, fid -> viewModel.repository.api.driveThumbUrl(sid, fid) },
                                            onOpenDetails = { viewModel.openDetails(it.id) },
                                            onQuickPlay = { viewModel.quickPlay(it) },
                                            onResumeEntry = { entry ->
                                                viewModel.startPlayback(entry.item, entry.file, entry.episode)
                                            },
                                            onOpenFolders = { viewModel.selectTab(MobileTab.FOLDERS) },
                                        )
                                        MobileTab.MOVIES -> BrowseGridScreen(
                                            title = "Movies",
                                            kind = "movie",
                                            state = state,
                                            filters = movieFilters,
                                            onUpdateFilters = { viewModel.updateMovieFilters(it) },
                                            onOpenDetails = { viewModel.openDetails(it.id) },
                                        )
                                        MobileTab.SERIES -> BrowseGridScreen(
                                            title = "TV Series",
                                            kind = "series",
                                            state = state,
                                            filters = seriesFilters,
                                            onUpdateFilters = { viewModel.updateSeriesFilters(it) },
                                            onOpenDetails = { viewModel.openDetails(it.id) },
                                        )
                                        MobileTab.COLLECTIONS -> CollectionsScreen(
                                            state = state,
                                            onCreateCollection = { name, desc -> viewModel.createCollection(name, desc) },
                                            onDeleteCollection = { viewModel.deleteCollection(it) },
                                            onRemoveItemFromCollection = { colId, itemId ->
                                                viewModel.toggleItemInCollection(colId, itemId)
                                            },
                                            onOpenDetails = { viewModel.openDetails(it.id) },
                                        )
                                        MobileTab.FOLDERS -> FoldersSettingsScreen(
                                            state = state,
                                            userEmail = session?.user?.email,
                                            onListSharedDrives = { viewModel.listSharedDrives() },
                                            onListSubfolders = { pid, dn -> viewModel.listSubfolders(pid, dn) },
                                            onSaveAndSync = { viewModel.saveAndSyncFolders(it) },
                                            onSyncNow = { viewModel.syncNow() },
                                            onCloudSyncNow = { viewModel.syncCloudNow() },
                                            onToggleCloudSync = { viewModel.repository.setCloudSyncEnabled(it) },
                                            onUpdateSettings = { viewModel.repository.updateSettings(it) },
                                            onUpdateSubtitleStyle = { style ->
                                                viewModel.repository.updateEnhancements(
                                                    state.enhancements.copy(subtitleStyle = style),
                                                )
                                            },
                                            onUpdateServerUrl = { viewModel.repository.setServerUrl(it) },
                                            onOpenLinkTv = { viewModel.openLinkTv() },
                                            onClearHistory = { viewModel.repository.clearHistory() },
                                            onSignOut = { viewModel.signOut(this@MainActivity) },
                                        )
                                    }
                                }
                            }
                        }
                    }

                    if (!isInPiP) {
                        SnackbarHost(
                            hostState = snackbarHostState,
                            modifier = Modifier
                                .align(Alignment.BottomCenter)
                                .navigationBarsPadding()
                                .padding(bottom = if (showBottomNav) 84.dp else 16.dp),
                        )
                    }
                }
            }
        }
    }

    private fun buildPipParams(autoEnter: Boolean): PictureInPictureParams {
        val builder = PictureInPictureParams.Builder()
            .setAspectRatio(Rational(16, 9))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(autoEnter)
        }
        return builder.build()
    }

    override fun onPictureInPictureModeChanged(
        isInPictureInPictureMode: Boolean,
        newConfig: Configuration,
    ) {
        isInPiP = isInPictureInPictureMode
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (viewModel.activePlayback.value != null &&
            playbackEngine.snapshot.value.isPlaying &&
            !viewModel.castManager.isCastingActive.value
        ) {
            try {
                enterPictureInPictureMode(buildPipParams(false))
            } catch (_: Exception) {
            }
        }
    }

    override fun onResume() {
        super.onResume()
        viewModel.attachActivity(this)
        viewModel.tryRestoreSession(this)
    }

    override fun onPause() {
        viewModel.flushPlaybackProgress(playbackEngine)
        if (!isInPictureInPictureMode) {
            playbackEngine.pause()
        }
        super.onPause()
    }

    override fun onStop() {
        viewModel.flushPlaybackProgress(playbackEngine)
        if (isInPictureInPictureMode) {
            playbackEngine.pause()
        }
        super.onStop()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handlePairingIntent(intent)
    }

    private fun handlePairingIntent(intent: Intent?) {
        val data = intent?.data ?: return
        val isTvLink = (data.scheme == "lumaire" && data.host == "tv") ||
            (data.scheme == "https" && data.host == "lumaire.entervive.pl" && data.path?.startsWith("/tv") == true)
        if (isTvLink) {
            if (viewModel.activePlayback.value != null) {
                viewModel.flushPlaybackProgress(playbackEngine)
                playbackEngine.stopAndClear()
                viewModel.closePlayback()
            }
            viewModel.openLinkTv(data.getQueryParameter("code"))
        }
    }

    override fun onDestroy() {
        playbackEngine.release()
        super.onDestroy()
    }
}
