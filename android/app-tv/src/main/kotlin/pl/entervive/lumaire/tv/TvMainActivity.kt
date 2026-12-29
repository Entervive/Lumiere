package pl.entervive.lumaire.tv

import android.os.Bundle
import android.view.Display
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import pl.entervive.lumaire.core.design.LumaireColors
import pl.entervive.lumaire.core.design.LumaireTheme
import pl.entervive.lumaire.core.player.LumairePlaybackEngine
import pl.entervive.lumaire.tv.ui.TvCollectionsScreen
import pl.entervive.lumaire.tv.ui.TvDetailScreen
import pl.entervive.lumaire.tv.ui.TvGridScreen
import pl.entervive.lumaire.tv.ui.TvHomeScreen
import pl.entervive.lumaire.tv.ui.TvPairingScreen
import pl.entervive.lumaire.tv.ui.TvPlayerScreen
import pl.entervive.lumaire.tv.ui.TvSearchScreen
import pl.entervive.lumaire.tv.ui.TvSettingsScreen
import pl.entervive.lumaire.tv.ui.TvTab
import pl.entervive.lumaire.tv.ui.TvTopNavBar
import pl.entervive.lumaire.tv.ui.TvViewModel
import kotlin.math.abs

class TvMainActivity : ComponentActivity() {
    private val viewModel: TvViewModel by viewModels()
    private lateinit var playbackEngine: LumairePlaybackEngine

    private fun applyDisplayFrameRate(targetFps: Float) {
        try {
            val lp = window.attributes
            if (targetFps <= 1f) {
                if (lp.preferredDisplayModeId != 0) {
                    lp.preferredDisplayModeId = 0
                    window.attributes = lp
                }
                return
            }
            @Suppress("DEPRECATION")
            val activeDisplay: Display = windowManager.defaultDisplay ?: return
            val modes = activeDisplay.supportedModes ?: return
            val best = modes.minByOrNull { mode ->
                val hzDiff = abs(mode.refreshRate - targetFps)
                val doubleDiff = abs(mode.refreshRate - targetFps * 2f)
                minOf(hzDiff, doubleDiff)
            }
            if (best != null && lp.preferredDisplayModeId != best.modeId) {
                val minDiff = minOf(abs(best.refreshRate - targetFps), abs(best.refreshRate - targetFps * 2f))
                if (minDiff <= 0.5f) {
                    lp.preferredDisplayModeId = best.modeId
                    window.attributes = lp
                }
            }
        } catch (_: Exception) {
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        playbackEngine = LumairePlaybackEngine(this, viewModel.repository.httpClient)

        setContent {
            LumaireTheme {
                val state by viewModel.libraryState.collectAsState()
                val session by viewModel.activeSession.collectAsState()
                val pairing by viewModel.pairingState.collectAsState()
                val isRestoring by viewModel.isRestoringSession.collectAsState()
                val tab by viewModel.selectedTab.collectAsState()
                val selectedItemId by viewModel.selectedItemId.collectAsState()
                val searchQuery by viewModel.searchQuery.collectAsState()
                val activePlayback by viewModel.activePlayback.collectAsState()
                val onlineSubtitles by viewModel.onlineSubtitles.collectAsState()
                val isSearchingSubtitles by viewModel.isSearchingSubtitles.collectAsState()
                val imdbResults by viewModel.imdbResults.collectAsState()
                val isSearchingImdb by viewModel.isSearchingImdb.collectAsState()
                val movieFilters by viewModel.movieFilters.collectAsState()
                val seriesFilters by viewModel.seriesFilters.collectAsState()

                val snackbarHostState = remember { SnackbarHostState() }
                val homeListState = rememberLazyListState()
                val moviesGridState = rememberLazyGridState()
                val seriesGridState = rememberLazyGridState()

                LaunchedEffect(state.statusMessage) {
                    val msg = state.statusMessage ?: return@LaunchedEffect
                    snackbarHostState.showSnackbar(msg)
                    viewModel.repository.clearStatusMessage()
                }

                // Safely clear stale selectedItemId outside composition
                LaunchedEffect(selectedItemId, state.items) {
                    if (selectedItemId != null && state.items.none { it.id == selectedItemId }) {
                        viewModel.openDetails(null)
                    }
                }

                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(LumaireColors.CinemaBlack),
                ) {
                    when {
                        activePlayback != null -> {
                            val pb = activePlayback!!
                            val suggestedMovies = remember(pb.item.id, state.items) {
                                viewModel.findSuggestedNextItem(pb.item)
                            }
                            TvPlayerScreen(
                                playback = pb,
                                engine = playbackEngine,
                                nextEpisode = viewModel.findNextEpisode(pb.item, pb.episode),
                                suggestedMovies = suggestedMovies,
                                artworkMap = state.artworkMap,
                                subtitleStyle = state.enhancements.subtitleStyle,
                                onlineSubtitles = onlineSubtitles,
                                isSearchingSubtitles = isSearchingSubtitles,
                                autoSkipIntro = state.settings.autoSkipIntro,
                                autoSkipRecap = state.settings.autoSkipRecap,
                                autoplayNext = state.settings.autoplayNext,
                                defaultSpeed = state.settings.defaultSpeed.toFloat(),
                                onSaveProgress = { pos, dur ->
                                    viewModel.repository.saveProgress(pb.item, pb.file, pb.episode, pos, dur)
                                },
                                onSwitchMode = { mode, pos -> viewModel.switchMode(pb, mode, pos) },
                                onSeekTranscode = { targetMs -> viewModel.seekTranscode(pb, targetMs) },
                                onSelectSidecarSubtitle = { sub, pos -> viewModel.attachSubtitle(pb, sub, pos) },
                                onSelectEmbeddedSubtitle = { g, t ->
                                    viewModel.selectEmbeddedSubtitle(pb, g, t)
                                },
                                onSearchOnlineSubtitles = { viewModel.searchOnlineSubtitles(pb) },
                                onSelectOnlineSubtitle = { cand, pos -> viewModel.loadOnlineSubtitle(pb, cand, pos) },
                                onAuthRefreshRequested = { pos -> viewModel.reloadAfterAuthRefresh(pb, pos) },
                                onVideoFrameRateChanged = { fps -> applyDisplayFrameRate(fps) },
                                onPlayNext = { next -> viewModel.startPlayback(pb.item, next.file, next) },
                                onPlaySuggestedMovie = { movie -> viewModel.startPlayback(movie, movie.file, null) },
                                onClose = {
                                    applyDisplayFrameRate(0f)
                                    viewModel.closePlayback()
                                },
                            )
                        }

                        session == null && isRestoring -> {
                            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(14.dp),
                                ) {
                                    CircularProgressIndicator(color = LumaireColors.CinemaAmber)
                                    Text("Restoring your Lumaire session…", color = LumaireColors.CinemaMuted, fontSize = 16.sp)
                                }
                            }
                        }

                        session == null -> {
                            TvPairingScreen(
                                pairing = pairing,
                                serverUrl = state.serverUrl,
                                onRefreshCode = { viewModel.startPhonePairing() },
                                onUpdateServerUrl = { viewModel.updateServerUrlAndRetry(it) },
                            )
                        }

                        selectedItemId != null -> {
                            val item = state.items.find { it.id == selectedItemId }
                            if (item != null) {
                                TvDetailScreen(
                                    item = item,
                                    state = state,
                                    imdbResults = imdbResults,
                                    isSearchingImdb = isSearchingImdb,
                                    onBack = { viewModel.openDetails(null) },
                                    onPlayMovie = { movie -> viewModel.startPlayback(movie, movie.file, null) },
                                    onPlayEpisode = { series, ep -> viewModel.startPlayback(series, ep.file, ep) },
                                    onPlayExtra = { series, extra -> viewModel.startPlayback(series, extra.file, null, isExtra = true) },
                                    onToggleCollection = { colId, itemId ->
                                        viewModel.repository.toggleItemInCollection(colId, itemId)
                                    },
                                    onMarkWatched = { watched -> viewModel.markWatched(item, watched) },
                                    onSearchImdb = { q -> viewModel.searchImdb(q, item.kind) },
                                    onSelectImdbMatch = { imdbId -> viewModel.applyImdbMatch(item, imdbId) },
                                    onClearImdbResults = { viewModel.clearImdbResults() },
                                )
                            }
                        }

                        else -> {
                            Column(modifier = Modifier.fillMaxSize()) {
                                TvTopNavBar(
                                    selectedTab = tab,
                                    isSyncing = state.isSyncingDrive,
                                    onSelectTab = { viewModel.selectTab(it) },
                                    onSync = { viewModel.syncNow() },
                                )
                                Box(modifier = Modifier.weight(1f)) {
                                    when (tab) {
                                        TvTab.LIBRARY -> TvHomeScreen(
                                            state = state,
                                            listState = homeListState,
                                            onOpenDetails = { viewModel.openDetails(it.id) },
                                            onQuickPlay = { viewModel.quickPlay(it) },
                                            onResumeEntry = { entry -> viewModel.startPlayback(entry.item, entry.file, entry.episode) },
                                            onSync = { viewModel.syncNow() },
                                            onScanAllVideos = { viewModel.scanAllDriveVideos() },
                                        )
                                        TvTab.MOVIES -> TvGridScreen(
                                            title = "Movies",
                                            kind = "movie",
                                            state = state,
                                            filters = movieFilters,
                                            gridState = moviesGridState,
                                            onFiltersChange = { viewModel.updateMovieFilters(it) },
                                            onOpenDetails = { viewModel.openDetails(it.id) },
                                        )
                                        TvTab.SERIES -> TvGridScreen(
                                            title = "TV Series",
                                            kind = "series",
                                            state = state,
                                            filters = seriesFilters,
                                            gridState = seriesGridState,
                                            onFiltersChange = { viewModel.updateSeriesFilters(it) },
                                            onOpenDetails = { viewModel.openDetails(it.id) },
                                        )
                                        TvTab.COLLECTIONS -> TvCollectionsScreen(
                                            state = state,
                                            onOpenDetails = { viewModel.openDetails(it.id) },
                                            onCreateCollection = { name, desc -> viewModel.createCollection(name, desc) },
                                            onDeleteCollection = { id -> viewModel.deleteCollection(id) },
                                        )
                                        TvTab.SEARCH -> TvSearchScreen(
                                            query = searchQuery,
                                            state = state,
                                            onQueryChange = { viewModel.updateSearchQuery(it) },
                                            onOpenDetails = { viewModel.openDetails(it.id) },
                                        )
                                        TvTab.SETTINGS -> TvSettingsScreen(
                                            state = state,
                                            userEmail = session?.user?.email,
                                            onSyncDrive = { viewModel.syncNow() },
                                            onSyncCloud = { viewModel.syncCloudNow() },
                                            onToggleCloudSync = { viewModel.repository.setCloudSyncEnabled(it) },
                                            onUpdateSettings = { viewModel.repository.updateSettings(it) },
                                            onUpdateEnhancements = { viewModel.repository.updateEnhancements(it) },
                                            onUpdateServerUrl = { viewModel.updateServerUrlAndRetry(it) },
                                            onClearHistory = { viewModel.clearHistory() },
                                            onSignOut = { viewModel.signOut() },
                                        )
                                    }
                                }
                            }
                        }
                    }

                    SnackbarHost(
                        hostState = snackbarHostState,
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .padding(bottom = 24.dp),
                    )
                }
            }
        }
    }

    override fun onPause() {
        val snap = playbackEngine.snapshot.value
        if (viewModel.activePlayback.value != null && !snap.isBuffering && snap.error == null && snap.positionMs >= 3000L) {
            viewModel.flushPlaybackProgress(snap.positionMs / 1000.0, snap.durationMs / 1000.0)
        }
        playbackEngine.pause()
        super.onPause()
    }

    override fun onStop() {
        val snap = playbackEngine.snapshot.value
        if (viewModel.activePlayback.value != null && !snap.isBuffering && snap.error == null && snap.positionMs >= 3000L) {
            viewModel.flushPlaybackProgress(snap.positionMs / 1000.0, snap.durationMs / 1000.0)
        }
        playbackEngine.pause()
        super.onStop()
    }

    override fun onDestroy() {
        applyDisplayFrameRate(0f)
        playbackEngine.release()
        super.onDestroy()
    }
}
