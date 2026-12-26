package pl.entervive.lumaire.tv

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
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

class TvMainActivity : ComponentActivity() {
    private val viewModel: TvViewModel by viewModels()
    private lateinit var playbackEngine: LumairePlaybackEngine

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        playbackEngine = LumairePlaybackEngine(this, viewModel.repository.httpClient)

        setContent {
            LumaireTheme {
                val state by viewModel.libraryState.collectAsState()
                val session by viewModel.activeSession.collectAsState()
                val pairing by viewModel.pairingState.collectAsState()
                val tab by viewModel.selectedTab.collectAsState()
                val selectedItemId by viewModel.selectedItemId.collectAsState()
                val searchQuery by viewModel.searchQuery.collectAsState()
                val activePlayback by viewModel.activePlayback.collectAsState()

                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(LumaireColors.CinemaBlack),
                ) {
                    when {
                        activePlayback != null -> {
                            val pb = activePlayback!!
                            val initProg = state.progressMap[pb.file.id]
                            TvPlayerScreen(
                                playback = pb,
                                engine = playbackEngine,
                                nextEpisode = viewModel.findNextEpisode(pb.item, pb.episode),
                                initialPositionSec = if (initProg?.completed == false) initProg.positionSec else 0.0,
                                autoSkipIntro = state.settings.autoSkipIntro,
                                autoSkipRecap = state.settings.autoSkipRecap,
                                defaultSpeed = state.settings.defaultSpeed.toFloat(),
                                onSaveProgress = { pos, dur ->
                                    viewModel.repository.saveProgress(pb.item, pb.file, pb.episode, pos, dur)
                                },
                                onSwitchMode = { mode, pos -> viewModel.switchMode(pb, mode, pos) },
                                onPlayNext = { next -> viewModel.startPlayback(pb.item, next.file, next) },
                                onClose = { viewModel.closePlayback() },
                            )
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
                                    onBack = { viewModel.openDetails(null) },
                                    onPlayMovie = { movie -> viewModel.startPlayback(movie, movie.file, null) },
                                    onPlayEpisode = { series, ep -> viewModel.startPlayback(series, ep.file, ep) },
                                    onToggleCollection = { colId, itemId ->
                                        viewModel.repository.toggleItemInCollection(colId, itemId)
                                    },
                                )
                            } else {
                                viewModel.openDetails(null)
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
                                            onOpenDetails = { viewModel.openDetails(it.id) },
                                        )
                                        TvTab.SERIES -> TvGridScreen(
                                            title = "TV Series",
                                            kind = "series",
                                            state = state,
                                            onOpenDetails = { viewModel.openDetails(it.id) },
                                        )
                                        TvTab.COLLECTIONS -> TvCollectionsScreen(
                                            state = state,
                                            onOpenDetails = { viewModel.openDetails(it.id) },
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
                                            onUpdateSettings = { viewModel.repository.updateSettings(it) },
                                            onUpdateServerUrl = { viewModel.updateServerUrlAndRetry(it) },
                                            onSignOut = { viewModel.signOut() },
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    override fun onDestroy() {
        playbackEngine.release()
        super.onDestroy()
    }
}
