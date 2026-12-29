package pl.entervive.lumaire.ui

import android.app.Activity
import android.content.Context
import android.content.pm.ActivityInfo
import android.media.AudioManager
import android.net.Uri
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.displayCutoutPadding
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.BrightnessHigh
import androidx.compose.material.icons.filled.Cast
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ClosedCaption
import androidx.compose.material.icons.filled.Forward10
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.UploadFile
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.ui.PlayerView
import androidx.mediarouter.app.MediaRouteButton
import coil3.compose.AsyncImage
import com.google.android.gms.cast.framework.CastButtonFactory
import kotlinx.coroutines.delay
import pl.entervive.lumaire.core.design.LumaireColors
import pl.entervive.lumaire.core.model.ArtworkMetadata
import pl.entervive.lumaire.core.model.LibraryEpisode
import pl.entervive.lumaire.core.model.LibraryItem
import pl.entervive.lumaire.core.model.LibrarySeries
import pl.entervive.lumaire.core.model.LumaireFormats
import pl.entervive.lumaire.core.model.OnlineSubtitleCandidate
import pl.entervive.lumaire.core.model.PlaybackMode
import pl.entervive.lumaire.core.model.SubtitleSidecar
import pl.entervive.lumaire.core.model.SubtitleStyle
import pl.entervive.lumaire.core.model.WatchProgress
import pl.entervive.lumaire.core.player.LumairePlaybackEngine
import pl.entervive.lumaire.core.player.PlayerSnapshot
import kotlin.math.abs

private val ONLINE_SUB_LANGS = listOf(
    "all" to "All",
    "eng" to "English",
    "pol" to "Polish",
    "spa" to "Spanish",
    "deu" to "German",
    "fra" to "French",
)

private val PLAYBACK_SPEEDS = listOf(0.5f, 0.75f, 1.0f, 1.25f, 1.5f, 1.75f, 2.0f)

private val SUB_COLORS = listOf(
    "#ffffff" to "White",
    "#f5c542" to "Amber",
    "#60a5fa" to "Blue",
)

@Composable
fun MobilePlayerScreen(
    playback: ActiveMobilePlayback,
    engine: LumairePlaybackEngine,
    sessionId: String?,
    driveThumbUrl: (String, String) -> String,
    driveSubtitleUrl: (String, String) -> String,
    itemArtwork: ArtworkMetadata?,
    suggestedItemArtwork: ArtworkMetadata?,
    progressMap: Map<String, WatchProgress>,
    connectedCastDevice: String?,
    isCastingActive: Boolean,
    isRemotePlaying: Boolean,
    remotePositionSec: Double,
    remoteDurationSec: Double,
    isInPiP: Boolean,
    subtitleStyle: SubtitleStyle,
    nextEpisode: LibraryEpisode?,
    suggestedItem: LibraryItem?,
    onlineSubtitles: List<OnlineSubtitleCandidate>,
    isSearchingSubtitles: Boolean,
    autoplayNext: Boolean,
    autoSkipIntro: Boolean,
    autoSkipRecap: Boolean,
    defaultSpeed: Float,
    onSaveProgress: (posSec: Double, durSec: Double) -> Unit,
    onSwitchMode: (PlaybackMode, Double) -> Unit,
    onSeekTranscode: (Long) -> Unit,
    onReloadAfterAuthRefresh: (Double) -> Unit,
    onSelectDriveSubtitle: (vttUrl: String?, subtitle: SubtitleSidecar?, enabled: Boolean, posSec: Double) -> Unit,
    onSelectEmbeddedSubtitle: (trackKey: String) -> Unit,
    onLoadLocalSubtitle: (uri: Uri, posSec: Double) -> Unit,
    onUpdateSubtitleStyle: (SubtitleStyle) -> Unit,
    onSearchOnlineSubtitles: (String?) -> Unit,
    onSelectOnlineSubtitle: (OnlineSubtitleCandidate, Double) -> Unit,
    onCast: (Double, () -> Unit) -> Unit,
    onCastTogglePlayPause: () -> Unit,
    onCastSeekBy: (Long) -> Unit,
    onCastStop: () -> Unit,
    onPollCastStatus: () -> Unit,
    onPlayNextEpisode: (LibraryEpisode) -> Unit,
    onPlaySuggestedItem: (LibraryItem) -> Unit,
    onClose: () -> Unit,
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val audioManager = remember(context) {
        context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    }
    val snap by engine.snapshot.collectAsState()

    val currentOnSaveProgress by rememberUpdatedState(onSaveProgress)
    val currentOnPlayNextEpisode by rememberUpdatedState(onPlayNextEpisode)
    val currentOnSeekTranscode by rememberUpdatedState(onSeekTranscode)
    val currentOnReloadAfterAuthRefresh by rememberUpdatedState(onReloadAfterAuthRefresh)
    val currentIsCastingActive by rememberUpdatedState(isCastingActive)

    var controlsVisible by remember { mutableStateOf(true) }
    var lastInteractionMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var showSubtitlesSheet by remember { mutableStateOf(false) }
    var showEpisodesSheet by remember { mutableStateOf(false) }
    var selectedSubLang by remember { mutableStateOf("eng") }
    var dismissedUpNext by remember(playback.file.id) { mutableStateOf(false) }
    var triedModes by remember(playback.file.id) { mutableStateOf(emptySet<PlaybackMode>()) }
    var authRetried by remember(playback.file.id) { mutableStateOf(false) }
    var autoCycleEnabled by remember(playback.file.id) { mutableStateOf(true) }
    var activeSpeed by remember(playback.file.id) { mutableFloatStateOf(defaultSpeed) }
    var nextCountdownSec by remember(playback.file.id) { mutableIntStateOf(8) }
    var scrubPosMs by remember(playback.file.id) { mutableStateOf<Long?>(null) }

    var seekFeedbackSide by remember { mutableStateOf<String?>(null) }
    var seekFeedbackTotalSec by remember { mutableIntStateOf(0) }
    var seekFeedbackNonce by remember { mutableLongStateOf(0L) }
    var isSpeedHoldActive by remember { mutableStateOf(false) }
    var speedBeforeHold by remember { mutableFloatStateOf(defaultSpeed) }

    var adjustFeedbackKind by remember { mutableStateOf<String?>(null) } // "brightness" | "volume"
    var adjustFeedbackPct by remember { mutableIntStateOf(0) }
    var adjustFeedbackNonce by remember { mutableLongStateOf(0L) }
    var lastSavedPosSec by remember(playback.file.id) { mutableStateOf(-10.0) }

    val localSubLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument(),
    ) { uri ->
        if (uri != null) {
            onLoadLocalSubtitle(uri, engine.snapshot.value.positionMs / 1000.0)
            showSubtitlesSheet = false
        }
    }

    LaunchedEffect(seekFeedbackNonce) {
        if (seekFeedbackNonce > 0L) {
            delay(750L)
            seekFeedbackSide = null
            seekFeedbackTotalSec = 0
        }
    }

    LaunchedEffect(adjustFeedbackNonce) {
        if (adjustFeedbackNonce > 0L) {
            delay(900L)
            adjustFeedbackKind = null
        }
    }

    fun exitPlayer() {
        val pos = engine.snapshot.value.positionMs / 1000.0
        val dur = engine.snapshot.value.durationMs / 1000.0
        if (pos > 1.0 && !isCastingActive) currentOnSaveProgress(pos, dur)
        engine.stopAndClear()
        onClose()
    }

    fun pokeControls() {
        lastInteractionMs = System.currentTimeMillis()
        controlsVisible = true
    }

    BackHandler {
        when {
            showSubtitlesSheet -> showSubtitlesSheet = false
            showEpisodesSheet -> showEpisodesSheet = false
            else -> exitPlayer()
        }
    }

    // Bind server-side transcode seek handler cleanly
    DisposableEffect(engine) {
        engine.onTranscodeSeekRequested = { targetMs ->
            currentOnSeekTranscode(targetMs)
        }
        onDispose {
            engine.onTranscodeSeekRequested = null
        }
    }

    // Immersive fullscreen: hide status & navigation bars, keep screen awake, rotate to landscape
    DisposableEffect(activity) {
        val prevOrientation = activity?.requestedOrientation ?: ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        val window = activity?.window
        val prevBrightness = window?.attributes?.screenBrightness ?: WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
        val controller = window?.let { WindowCompat.getInsetsController(it, it.decorView) }
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        controller?.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller?.hide(WindowInsetsCompat.Type.systemBars())

        onDispose {
            if (window != null) {
                val lp = window.attributes
                lp.screenBrightness = prevBrightness
                window.attributes = lp
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
            controller?.show(WindowInsetsCompat.Type.systemBars())
            activity?.requestedOrientation = prevOrientation
        }
    }

    // Always stop playback when leaving the player composable to prevent ghost audio
    DisposableEffect(Unit) {
        onDispose {
            if (isSpeedHoldActive) {
                engine.setSpeed(speedBeforeHold)
            }
            engine.stopAndClear()
        }
    }

    // Pause local ExoPlayer while actively casting to Chromecast & poll Cast progress
    LaunchedEffect(isCastingActive) {
        if (isCastingActive) {
            engine.pause()
            while (true) {
                onPollCastStatus()
                delay(1000L)
            }
        }
    }

    // Load media (preserving activeSpeed across mode/subtitle reloads)
    LaunchedEffect(playback.loadNonce, playback.streamUrl, playback.mode) {
        if (isCastingActive) return@LaunchedEffect
        triedModes = triedModes + playback.mode
        engine.setSegments(playback.segments, autoSkipIntro, autoSkipRecap)
        engine.load(
            streamUrl = playback.streamUrl,
            mimeType = playback.file.mimeType,
            subtitleUrl = playback.subtitleUrl,
            subtitle = playback.selectedSubtitle,
            subtitlesEnabled = playback.subtitlesEnabled,
            startPositionSec = playback.startPositionSec,
            streamOffsetSec = if (playback.mode != PlaybackMode.DIRECT) playback.startPositionSec else 0.0,
            playbackMode = playback.mode,
            speed = activeSpeed,
            fallbackDurationMs = playback.file.durationMs,
        )
        scrubPosMs = null
        pokeControls()
    }

    // Update segments dynamically when async IntroDB lookup finishes
    LaunchedEffect(playback.segments, autoSkipIntro, autoSkipRecap) {
        engine.setSegments(playback.segments, autoSkipIntro, autoSkipRecap)
    }

    // One-shot auth refresh retry when stream returns 401
    LaunchedEffect(snap.isAuthError, playback.file.id) {
        if (snap.isAuthError && !authRetried) {
            authRetried = true
            currentOnReloadAfterAuthRefresh(snap.positionMs / 1000.0)
        }
    }

    // Auto-cycle playback modes on non-auth error: DIRECT -> AUDIO_REMUX -> TRANSCODE
    LaunchedEffect(snap.error, snap.isAuthError, snap.playbackMode, playback.file.id, autoCycleEnabled) {
        if (autoCycleEnabled && snap.error != null && !snap.isAuthError) {
            val nextMode = listOf(PlaybackMode.DIRECT, PlaybackMode.AUDIO_REMUX, PlaybackMode.TRANSCODE)
                .firstOrNull { it != snap.playbackMode && it !in triedModes }
            if (nextMode != null) {
                triedModes = triedModes + snap.playbackMode + nextMode
                onSwitchMode(nextMode, snap.positionMs / 1000.0)
            }
        }
    }

    // Auto-fallback when ExoPlayer detects unsupported audio in Direct mode
    LaunchedEffect(snap.hasUnsupportedAudio, snap.playbackMode, playback.file.id, autoCycleEnabled) {
        if (autoCycleEnabled && snap.hasUnsupportedAudio && snap.playbackMode == PlaybackMode.DIRECT) {
            val nextMode = listOf(PlaybackMode.AUDIO_REMUX, PlaybackMode.TRANSCODE)
                .firstOrNull { it !in triedModes }
            if (nextMode != null) {
                triedModes = triedModes + PlaybackMode.DIRECT + nextMode
                onSwitchMode(nextMode, snap.positionMs / 1000.0)
            }
        }
    }

    // Auto-fallback when ExoPlayer detects unsupported video codec (fallback to TRANSCODE)
    LaunchedEffect(snap.hasUnsupportedVideo, snap.playbackMode, playback.file.id, autoCycleEnabled) {
        if (autoCycleEnabled && snap.hasUnsupportedVideo && snap.playbackMode != PlaybackMode.TRANSCODE) {
            if (PlaybackMode.TRANSCODE !in triedModes) {
                triedModes = triedModes + snap.playbackMode + PlaybackMode.TRANSCODE
                onSwitchMode(PlaybackMode.TRANSCODE, snap.positionMs / 1000.0)
            }
        }
    }

    // Poll player position, save progress delta-gated only when playing, and auto-hide overlay controls
    LaunchedEffect(playback.file.id) {
        while (true) {
            if (!currentIsCastingActive) {
                engine.pollPosition()
                val s = engine.snapshot.value
                val posSec = s.positionMs / 1000.0
                if (s.isPlaying && posSec > 3.0 && abs(posSec - lastSavedPosSec) >= 4.0) {
                    lastSavedPosSec = posSec
                    currentOnSaveProgress(posSec, s.durationMs / 1000.0)
                }
                if (controlsVisible &&
                    s.isPlaying &&
                    !showSubtitlesSheet &&
                    !showEpisodesSheet &&
                    scrubPosMs == null &&
                    System.currentTimeMillis() - lastInteractionMs > 4000L
                ) {
                    controlsVisible = false
                }
            }
            delay(500L)
        }
    }

    // Autoplay countdown for next episode once playback ends
    LaunchedEffect(snap.ended, dismissedUpNext, nextEpisode?.id, autoplayNext) {
        if (snap.ended && !dismissedUpNext && nextEpisode != null && autoplayNext && !isCastingActive) {
            nextCountdownSec = 8
            while (nextCountdownSec > 0) {
                delay(1000L)
                nextCountdownSec -= 1
            }
            if (!dismissedUpNext) {
                val s = engine.snapshot.value
                currentOnSaveProgress(s.positionMs / 1000.0, s.durationMs / 1000.0)
                currentOnPlayNextEpisode(nextEpisode)
            }
        }
    }

    val epArt = playback.episode?.let { itemArtwork?.episodeArtwork(it.seasonNumber, it.episodeNumber) }
    val showUpNextCard = !isInPiP &&
        !isCastingActive &&
        snap.inCreditsOrEnding &&
        !dismissedUpNext &&
        (nextEpisode != null || suggestedItem != null)

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black),
    ) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    useController = false
                    player = engine.exoPlayer
                    layoutParams = FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT,
                    )
                    LumairePlaybackEngine.applySubtitleStyle(this, subtitleStyle)
                }
            },
            update = { view ->
                LumairePlaybackEngine.applySubtitleStyle(view, subtitleStyle)
            },
            modifier = Modifier.fillMaxSize(),
        )

        // Gesture layer underneath overlay controls (disabled during PiP & Cast Remote Stage)
        if (!isInPiP && !isCastingActive) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(showSubtitlesSheet, showEpisodesSheet) {
                        detectTapGestures(
                            onPress = {
                                try {
                                    tryAwaitRelease()
                                } finally {
                                    if (isSpeedHoldActive) {
                                        isSpeedHoldActive = false
                                        engine.setSpeed(speedBeforeHold)
                                    }
                                }
                            },
                            onTap = {
                                if (showSubtitlesSheet || showEpisodesSheet) {
                                    showSubtitlesSheet = false
                                    showEpisodesSheet = false
                                } else if (controlsVisible) {
                                    controlsVisible = false
                                } else {
                                    pokeControls()
                                }
                            },
                            onDoubleTap = { offset ->
                                if (showSubtitlesSheet || showEpisodesSheet) return@detectTapGestures
                                val width = size.width.toFloat().coerceAtLeast(1f)
                                val ratio = offset.x / width
                                when {
                                    ratio < 0.4f -> {
                                        engine.seekBy(-10_000L)
                                        seekFeedbackTotalSec = if (seekFeedbackSide == "left") seekFeedbackTotalSec + 10 else 10
                                        seekFeedbackSide = "left"
                                        seekFeedbackNonce = System.currentTimeMillis()
                                    }
                                    ratio > 0.6f -> {
                                        engine.seekBy(10_000L)
                                        seekFeedbackTotalSec = if (seekFeedbackSide == "right") seekFeedbackTotalSec + 10 else 10
                                        seekFeedbackSide = "right"
                                        seekFeedbackNonce = System.currentTimeMillis()
                                    }
                                    else -> engine.togglePlayPause()
                                }
                            },
                            onLongPress = {
                                if (showSubtitlesSheet || showEpisodesSheet || !engine.snapshot.value.isPlaying) {
                                    return@detectTapGestures
                                }
                                if (!isSpeedHoldActive) {
                                    speedBeforeHold = engine.snapshot.value.playbackSpeed
                                    isSpeedHoldActive = true
                                    engine.setSpeed(2.0f)
                                }
                            },
                        )
                    }
                    .pointerInput(showSubtitlesSheet, showEpisodesSheet, activity) {
                        if (showSubtitlesSheet || showEpisodesSheet) return@pointerInput
                        var startX = 0f
                        var accumulated = 0f
                        var baseBrightness = 0.5f
                        var baseVolume = 0
                        var maxVolume = 15
                        detectVerticalDragGestures(
                            onDragStart = { offset ->
                                startX = offset.x
                                accumulated = 0f
                                val window = activity?.window
                                val cur = window?.attributes?.screenBrightness ?: -1f
                                baseBrightness = if (cur in 0.01f..1.0f) cur else 0.5f
                                maxVolume = (audioManager?.getStreamMaxVolume(AudioManager.STREAM_MUSIC) ?: 15).coerceAtLeast(1)
                                baseVolume = audioManager?.getStreamVolume(AudioManager.STREAM_MUSIC) ?: 0
                            },
                            onVerticalDrag = { change, dragAmount ->
                                change.consume()
                                accumulated -= dragAmount
                                val deltaRatio = accumulated / size.height.toFloat().coerceAtLeast(1f)
                                if (startX < size.width / 2f) {
                                    val window = activity?.window ?: return@detectVerticalDragGestures
                                    val next = (baseBrightness + deltaRatio * 1.4f).coerceIn(0.05f, 1.0f)
                                    val lp = window.attributes
                                    lp.screenBrightness = next
                                    window.attributes = lp
                                    adjustFeedbackKind = "brightness"
                                    adjustFeedbackPct = (next * 100f).toInt()
                                    adjustFeedbackNonce = System.currentTimeMillis()
                                } else {
                                    val am = audioManager ?: return@detectVerticalDragGestures
                                    val nextVol = (baseVolume + deltaRatio * maxVolume * 1.4f)
                                        .toInt()
                                        .coerceIn(0, maxVolume)
                                    am.setStreamVolume(AudioManager.STREAM_MUSIC, nextVol, 0)
                                    adjustFeedbackKind = "volume"
                                    adjustFeedbackPct = ((nextVol.toFloat() / maxVolume) * 100f).toInt()
                                    adjustFeedbackNonce = System.currentTimeMillis()
                                }
                            },
                        )
                    },
            )
        }

        // Cast Remote Stage overlay
        if (!isInPiP && isCastingActive && connectedCastDevice != null) {
            CastRemoteStageOverlay(
                item = playback.item,
                episode = playback.episode,
                epTitle = epArt?.title ?: playback.episode?.title,
                backdropUrl = itemArtwork?.backdropUrl ?: itemArtwork?.posterUrl,
                deviceName = connectedCastDevice,
                isRemotePlaying = isRemotePlaying,
                remotePositionSec = remotePositionSec,
                remoteDurationSec = remoteDurationSec.takeIf { it > 0.0 } ?: (playback.file.durationMs / 1000.0),
                onTogglePlayPause = onCastTogglePlayPause,
                onSeekBy = onCastSeekBy,
                onStopCasting = onCastStop,
                onClose = { exitPlayer() },
            )
        }

        if (!isInPiP && !isCastingActive) {
            // Left / right double-tap seek indicator pill
            AnimatedVisibility(
                visible = seekFeedbackSide == "left",
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .padding(start = 48.dp),
            ) {
                Surface(
                    color = Color(0xBB050505),
                    shape = RoundedCornerShape(24.dp),
                    modifier = Modifier.border(1.dp, LumaireColors.CinemaAmber.copy(alpha = 0.5f), RoundedCornerShape(24.dp)),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(Icons.Default.Replay10, null, tint = LumaireColors.CinemaAmber, modifier = Modifier.size(22.dp))
                        Text("-${seekFeedbackTotalSec}s", color = LumaireColors.CinemaInk, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    }
                }
            }

            AnimatedVisibility(
                visible = seekFeedbackSide == "right",
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .padding(end = 48.dp),
            ) {
                Surface(
                    color = Color(0xBB050505),
                    shape = RoundedCornerShape(24.dp),
                    modifier = Modifier.border(1.dp, LumaireColors.CinemaAmber.copy(alpha = 0.5f), RoundedCornerShape(24.dp)),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text("+${seekFeedbackTotalSec}s", color = LumaireColors.CinemaInk, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        Icon(Icons.Default.Forward10, null, tint = LumaireColors.CinemaAmber, modifier = Modifier.size(22.dp))
                    }
                }
            }

            // Brightness / Volume vertical drag pill
            AnimatedVisibility(
                visible = adjustFeedbackKind != null,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 60.dp),
            ) {
                Surface(
                    color = Color(0xCC050505),
                    shape = RoundedCornerShape(20.dp),
                    modifier = Modifier.border(1.dp, LumaireColors.CinemaBorderStrong, RoundedCornerShape(20.dp)),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(
                            imageVector = if (adjustFeedbackKind == "brightness") {
                                Icons.Default.BrightnessHigh
                            } else {
                                Icons.AutoMirrored.Filled.VolumeUp
                            },
                            contentDescription = null,
                            tint = LumaireColors.CinemaAmber,
                            modifier = Modifier.size(18.dp),
                        )
                        Text(
                            text = "${adjustFeedbackPct}%",
                            color = LumaireColors.CinemaInk,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 13.sp,
                        )
                    }
                }
            }

            // 2x Speed hold indicator pill
            AnimatedVisibility(
                visible = isSpeedHoldActive,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 24.dp),
            ) {
                Surface(
                    color = Color(0xCC050505),
                    shape = RoundedCornerShape(20.dp),
                    modifier = Modifier.border(1.dp, LumaireColors.CinemaAmber, RoundedCornerShape(20.dp)),
                ) {
                    Text(
                        text = "2× Speed",
                        color = LumaireColors.CinemaAmber,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                    )
                }
            }

            if (snap.isBuffering && snap.error == null) {
                CircularProgressIndicator(
                    color = LumaireColors.CinemaAmber,
                    modifier = Modifier.align(Alignment.Center),
                )
            }

            // Undo Auto-Skip pill (5 seconds)
            AnimatedVisibility(
                visible = snap.undoSkipPrompt != null && !showSubtitlesSheet && !showEpisodesSheet,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .displayCutoutPadding()
                    .padding(start = 24.dp, bottom = 96.dp),
            ) {
                snap.undoSkipPrompt?.let { undo ->
                    OutlinedButton(
                        onClick = {
                            engine.undoLastAutoSkip()
                            pokeControls()
                        },
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = Color(0xCC050505),
                            contentColor = LumaireColors.CinemaInk,
                        ),
                    ) {
                        Text("${undo.label} · Undo", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }

            // Skip Intro / Recap floating pill
            AnimatedVisibility(
                visible = snap.skipPrompt != null && !showUpNextCard && !showSubtitlesSheet && !showEpisodesSheet,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .displayCutoutPadding()
                    .padding(end = 28.dp, bottom = 96.dp),
            ) {
                snap.skipPrompt?.let { prompt ->
                    Button(
                        onClick = {
                            engine.skipActivePrompt()
                            pokeControls()
                        },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = LumaireColors.CinemaAmber,
                            contentColor = LumaireColors.CinemaBlack,
                        ),
                        shape = RoundedCornerShape(10.dp),
                    ) {
                        Text(prompt.label, fontWeight = FontWeight.SemiBold)
                    }
                }
            }

            // Auto-hiding OLED controls overlay
            AnimatedVisibility(
                visible = (controlsVisible || snap.error != null || snap.ended) && !showSubtitlesSheet && !showEpisodesSheet,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier.fillMaxSize(),
            ) {
                Box(modifier = Modifier.fillMaxSize()) {
                    // Top bar
                    Row(
                        modifier = Modifier
                            .align(Alignment.TopCenter)
                            .fillMaxWidth()
                            .background(Brush.verticalGradient(listOf(Color(0xDD050505), Color.Transparent)))
                            .displayCutoutPadding()
                            .padding(horizontal = 20.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        IconButton(onClick = { exitPlayer() }) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, "Close", tint = LumaireColors.CinemaInk)
                        }
                        Column(Modifier.weight(1f).padding(horizontal = 4.dp)) {
                            Text(
                                text = playback.item.title,
                                color = LumaireColors.CinemaInk,
                                style = MaterialTheme.typography.titleMedium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            playback.episode?.let {
                                Text(
                                    text = "${LumaireFormats.formatEpisodeCode(it.seasonNumber, it.episodeNumber)} · ${epArt?.title ?: it.title}",
                                    color = LumaireColors.CinemaMuted,
                                    style = MaterialTheme.typography.labelMedium,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }

                        if (playback.item is LibrarySeries) {
                            IconButton(onClick = {
                                pokeControls()
                                showEpisodesSheet = true
                            }) {
                                Icon(Icons.AutoMirrored.Filled.List, "Episodes", tint = LumaireColors.CinemaInk)
                            }
                        }

                        IconButton(onClick = {
                            pokeControls()
                            showSubtitlesSheet = true
                            if (onlineSubtitles.isEmpty()) {
                                onSearchOnlineSubtitles(selectedSubLang)
                            }
                        }) {
                            Icon(
                                Icons.Default.ClosedCaption,
                                "Subtitles & Audio",
                                tint = if (snap.subtitlesEnabled && (playback.subtitleUrl != null || snap.selectedSubtitleId != null)) {
                                    LumaireColors.CinemaAmber
                                } else {
                                    LumaireColors.CinemaInk
                                },
                            )
                        }

                        if (connectedCastDevice != null) {
                            Surface(
                                color = LumaireColors.CinemaAmber.copy(alpha = 0.2f),
                                shape = RoundedCornerShape(6.dp),
                                modifier = Modifier
                                    .padding(end = 6.dp)
                                    .clickable {
                                        onCast(snap.positionMs / 1000.0) {
                                            engine.pause()
                                        }
                                    },
                            ) {
                                Text(
                                    "Cast to $connectedCastDevice",
                                    color = LumaireColors.CinemaAmber,
                                    fontSize = 11.sp,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                )
                            }
                        }

                        // Official Google Cast button (strictly mobile-only)
                        AndroidView(
                            factory = { ctx ->
                                MediaRouteButton(ctx).also { btn ->
                                    CastButtonFactory.setUpMediaRouteButton(ctx, btn)
                                }
                            },
                            modifier = Modifier.size(40.dp),
                        )
                    }

                    // Center playback transport
                    Row(
                        modifier = Modifier.align(Alignment.Center),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(28.dp),
                    ) {
                        IconButton(onClick = {
                            engine.seekBy(-10_000L)
                            pokeControls()
                        }) {
                            Icon(Icons.Default.Replay10, "Back 10s", tint = LumaireColors.CinemaInk, modifier = Modifier.size(36.dp))
                        }
                        IconButton(
                            onClick = {
                                engine.togglePlayPause()
                                pokeControls()
                            },
                            modifier = Modifier
                                .size(64.dp)
                                .background(LumaireColors.CinemaAmber, RoundedCornerShape(32.dp)),
                        ) {
                            Icon(
                                imageVector = if (snap.isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                                contentDescription = if (snap.isPlaying) "Pause" else "Play",
                                tint = LumaireColors.CinemaBlack,
                                modifier = Modifier.size(36.dp),
                            )
                        }
                        IconButton(onClick = {
                            engine.seekBy(10_000L)
                            pokeControls()
                        }) {
                            Icon(Icons.Default.Forward10, "Forward 10s", tint = LumaireColors.CinemaInk, modifier = Modifier.size(36.dp))
                        }
                    }

                    // Bottom scrubber + compatibility mode + speed + next episode
                    Column(
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .fillMaxWidth()
                            .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xE0050505))))
                            .displayCutoutPadding()
                            .padding(horizontal = 24.dp, vertical = 14.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        snap.error?.let { err ->
                            Text(err, color = LumaireColors.Danger, fontSize = 12.sp)
                        }
                        val dur = snap.durationMs.coerceAtLeast(1L).toFloat()
                        val displayPosMs = scrubPosMs ?: snap.positionMs
                        Slider(
                            value = displayPosMs.coerceIn(0L, dur.toLong()).toFloat(),
                            onValueChange = {
                                scrubPosMs = it.toLong()
                                pokeControls()
                            },
                            onValueChangeFinished = {
                                val target = scrubPosMs ?: return@Slider
                                scrubPosMs = null
                                engine.seekToAbsoluteMs(target)
                                pokeControls()
                            },
                            valueRange = 0f..dur,
                            colors = SliderDefaults.colors(
                                thumbColor = LumaireColors.CinemaAmber,
                                activeTrackColor = LumaireColors.CinemaAmber,
                            ),
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                "${LumaireFormats.formatTimestamp(displayPosMs / 1000.0)} / ${LumaireFormats.formatTimestamp(snap.durationMs / 1000.0)}",
                                color = LumaireColors.CinemaInkSecondary,
                                fontSize = 12.sp,
                            )
                            Spacer(Modifier.weight(1f))
                            PlaybackMode.entries.forEach { mode ->
                                val active = snap.playbackMode == mode
                                Text(
                                    text = when (mode) {
                                        PlaybackMode.DIRECT -> "Direct"
                                        PlaybackMode.AUDIO_REMUX -> "Remux"
                                        PlaybackMode.TRANSCODE -> "Compat"
                                    },
                                    color = if (active) LumaireColors.CinemaAmber else LumaireColors.CinemaMuted,
                                    fontSize = 11.sp,
                                    fontWeight = if (active) FontWeight.Bold else FontWeight.Normal,
                                    modifier = Modifier
                                        .clickable {
                                            pokeControls()
                                            autoCycleEnabled = false
                                            onSwitchMode(mode, snap.positionMs / 1000.0)
                                        }
                                        .padding(horizontal = 8.dp, vertical = 4.dp),
                                )
                            }
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = "${activeSpeed}×",
                                color = LumaireColors.CinemaInk,
                                fontSize = 12.sp,
                                modifier = Modifier
                                    .clickable {
                                        pokeControls()
                                        val idx = PLAYBACK_SPEEDS.indexOfFirst { abs(it - activeSpeed) < 0.01f }
                                        val nextSpeed = PLAYBACK_SPEEDS[(idx + 1) % PLAYBACK_SPEEDS.size]
                                        activeSpeed = nextSpeed
                                        engine.setSpeed(nextSpeed)
                                    }
                                    .padding(horizontal = 6.dp, vertical = 4.dp),
                            )
                            if (nextEpisode != null) {
                                IconButton(onClick = {
                                    currentOnSaveProgress(snap.positionMs / 1000.0, snap.durationMs / 1000.0)
                                    onPlayNextEpisode(nextEpisode)
                                }) {
                                    Icon(Icons.Default.SkipNext, "Next Episode", tint = LumaireColors.CinemaAmber)
                                }
                            }
                        }
                    }
                }
            }

            // Up Next / Suggested end card rendered ABOVE the controls overlay scrim so it stays tappable
            AnimatedVisibility(
                visible = showUpNextCard && !showSubtitlesSheet && !showEpisodesSheet,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .displayCutoutPadding()
                    .padding(end = 24.dp, bottom = 92.dp),
            ) {
                Column(
                    horizontalAlignment = Alignment.End,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    snap.postCreditsTargetSec?.let { targetSec ->
                        OutlinedButton(
                            onClick = {
                                engine.seekToAbsoluteMs((targetSec * 1000.0).toLong())
                                dismissedUpNext = true
                                pokeControls()
                            },
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = Color(0xCC050505),
                                contentColor = LumaireColors.CinemaAmber,
                            ),
                        ) {
                            Text("Jump to Post-Credits", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                    UpNextEndCard(
                        nextEpisode = nextEpisode,
                        suggestedItem = suggestedItem,
                        sessionId = sessionId,
                        driveThumbUrl = driveThumbUrl,
                        itemArtwork = itemArtwork,
                        suggestedItemArtwork = suggestedItemArtwork,
                        countdownSec = if (snap.ended && autoplayNext && nextEpisode != null) nextCountdownSec else null,
                        onPlayNext = { ep ->
                            currentOnSaveProgress(snap.positionMs / 1000.0, snap.durationMs / 1000.0)
                            onPlayNextEpisode(ep)
                        },
                        onPlaySuggested = { nextItem ->
                            currentOnSaveProgress(snap.positionMs / 1000.0, snap.durationMs / 1000.0)
                            onPlaySuggestedItem(nextItem)
                        },
                        onDismiss = { dismissedUpNext = true },
                    )
                }
            }

            // Subtitles, Audio & Style overlay panel
            if (showSubtitlesSheet) {
                SubtitlesOverlayPanel(
                    playback = playback,
                    snap = snap,
                    sessionId = sessionId,
                    hasImdbId = !itemArtwork?.imdbId.isNullOrBlank(),
                    selectedLang = selectedSubLang,
                    onlineSubtitles = onlineSubtitles,
                    isSearching = isSearchingSubtitles,
                    subtitleStyle = subtitleStyle,
                    onUpdateSubtitleStyle = onUpdateSubtitleStyle,
                    onSelectLang = { lang ->
                        selectedSubLang = lang
                        onSearchOnlineSubtitles(lang)
                    },
                    onTurnOff = {
                        engine.setSubtitlesEnabled(false)
                        onSelectDriveSubtitle(null, null, false, snap.positionMs / 1000.0)
                        showSubtitlesSheet = false
                    },
                    onSelectDrive = { sub ->
                        val url = sessionId?.let { driveSubtitleUrl(it, sub.id) }
                        onSelectDriveSubtitle(url, sub, true, snap.positionMs / 1000.0)
                        showSubtitlesSheet = false
                    },
                    onSelectEmbedded = { groupIdx, trackIdx ->
                        engine.selectEmbeddedTextTrack(groupIdx, trackIdx)
                        onSelectEmbeddedSubtitle("embedded:$groupIdx:$trackIdx")
                        showSubtitlesSheet = false
                    },
                    onSelectAudioTrack = { groupIdx, trackIdx ->
                        engine.selectEmbeddedAudioTrack(groupIdx, trackIdx)
                    },
                    onLoadLocalFile = {
                        localSubLauncher.launch(arrayOf("text/*", "application/x-subrip", "application/octet-stream"))
                    },
                    onSelectOnline = { candidate ->
                        onSelectOnlineSubtitle(candidate, snap.positionMs / 1000.0)
                        showSubtitlesSheet = false
                    },
                    onClose = { showSubtitlesSheet = false },
                )
            }

            // In-player Episodes overlay panel for series
            if (showEpisodesSheet && playback.item is LibrarySeries) {
                EpisodesOverlayPanel(
                    series = playback.item,
                    currentEpisodeId = playback.episode?.id,
                    sessionId = sessionId,
                    driveThumbUrl = driveThumbUrl,
                    art = itemArtwork,
                    progressMap = progressMap,
                    onSelectEpisode = { ep ->
                        showEpisodesSheet = false
                        currentOnSaveProgress(snap.positionMs / 1000.0, snap.durationMs / 1000.0)
                        onPlayNextEpisode(ep)
                    },
                    onClose = { showEpisodesSheet = false },
                )
            }
        }
    }
}

@Composable
private fun CastRemoteStageOverlay(
    item: LibraryItem,
    episode: LibraryEpisode?,
    epTitle: String?,
    backdropUrl: String?,
    deviceName: String,
    isRemotePlaying: Boolean,
    remotePositionSec: Double,
    remoteDurationSec: Double,
    onTogglePlayPause: () -> Unit,
    onSeekBy: (Long) -> Unit,
    onStopCasting: () -> Unit,
    onClose: () -> Unit,
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(LumaireColors.CinemaBlack),
    ) {
        if (!backdropUrl.isNullOrBlank()) {
            AsyncImage(
                model = backdropUrl,
                contentDescription = item.title,
                contentScale = ContentScale.Crop,
                alpha = 0.25f,
                modifier = Modifier.fillMaxSize(),
            )
        }
        IconButton(
            onClick = onClose,
            modifier = Modifier
                .align(Alignment.TopStart)
                .displayCutoutPadding()
                .padding(16.dp),
        ) {
            Icon(Icons.AutoMirrored.Filled.ArrowBack, "Close", tint = LumaireColors.CinemaInk)
        }
        Column(
            modifier = Modifier
                .align(Alignment.Center)
                .padding(horizontal = 32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Icon(Icons.Default.Cast, null, tint = LumaireColors.CinemaAmber, modifier = Modifier.size(36.dp))
            Text(
                text = "Casting to $deviceName",
                color = LumaireColors.CinemaAmber,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 0.6.sp,
            )
            Text(
                text = item.title,
                color = LumaireColors.CinemaInk,
                style = MaterialTheme.typography.headlineMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            episode?.let {
                Text(
                    text = "${LumaireFormats.formatEpisodeCode(it.seasonNumber, it.episodeNumber)} · ${epTitle ?: it.title}",
                    color = LumaireColors.CinemaMuted,
                    fontSize = 13.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (remoteDurationSec > 0.0) {
                LinearProgressIndicator(
                    progress = { (remotePositionSec / remoteDurationSec).toFloat().coerceIn(0f, 1f) },
                    color = LumaireColors.CinemaAmber,
                    trackColor = LumaireColors.CinemaRaised,
                    modifier = Modifier.width(260.dp),
                )
                Text(
                    text = "${LumaireFormats.formatTimestamp(remotePositionSec)} / ${LumaireFormats.formatTimestamp(remoteDurationSec)}",
                    color = LumaireColors.CinemaInkSecondary,
                    fontSize = 12.sp,
                )
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(24.dp),
            ) {
                IconButton(onClick = { onSeekBy(-10_000L) }) {
                    Icon(Icons.Default.Replay10, "Back 10s", tint = LumaireColors.CinemaInk, modifier = Modifier.size(32.dp))
                }
                IconButton(
                    onClick = onTogglePlayPause,
                    modifier = Modifier
                        .size(58.dp)
                        .background(LumaireColors.CinemaAmber, RoundedCornerShape(29.dp)),
                ) {
                    Icon(
                        imageVector = if (isRemotePlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                        contentDescription = if (isRemotePlaying) "Pause" else "Play",
                        tint = LumaireColors.CinemaBlack,
                        modifier = Modifier.size(32.dp),
                    )
                }
                IconButton(onClick = { onSeekBy(10_000L) }) {
                    Icon(Icons.Default.Forward10, "Forward 10s", tint = LumaireColors.CinemaInk, modifier = Modifier.size(32.dp))
                }
            }
            OutlinedButton(onClick = onStopCasting) {
                Text("Stop Casting", color = LumaireColors.Danger)
            }
        }
    }
}

@Composable
private fun UpNextEndCard(
    nextEpisode: LibraryEpisode?,
    suggestedItem: LibraryItem?,
    sessionId: String?,
    driveThumbUrl: (String, String) -> String,
    itemArtwork: ArtworkMetadata?,
    suggestedItemArtwork: ArtworkMetadata?,
    countdownSec: Int?,
    onPlayNext: (LibraryEpisode) -> Unit,
    onPlaySuggested: (LibraryItem) -> Unit,
    onDismiss: () -> Unit,
) {
    Surface(
        color = LumaireColors.CinemaSurface.copy(alpha = 0.94f),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier
            .width(320.dp)
            .border(1.dp, LumaireColors.CinemaBorderStrong, RoundedCornerShape(14.dp)),
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (nextEpisode != null) {
                val epArt = itemArtwork?.episodeArtwork(nextEpisode.seasonNumber, nextEpisode.episodeNumber)
                val thumb = epArt?.imageUrl
                    ?: if (nextEpisode.file.hasThumbnail && sessionId != null) driveThumbUrl(sessionId, nextEpisode.file.id) else null
                    ?: itemArtwork?.backdropUrl
                    ?: itemArtwork?.posterUrl

                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Box(
                        modifier = Modifier
                            .size(width = 96.dp, height = 56.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(LumaireColors.CinemaRaised),
                    ) {
                        if (!thumb.isNullOrBlank()) {
                            AsyncImage(model = thumb, contentDescription = nextEpisode.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                        }
                    }
                    Column(Modifier.weight(1f)) {
                        Text(
                            text = if (countdownSec != null) "UP NEXT IN ${countdownSec}S" else "NEXT EPISODE",
                            color = LumaireColors.CinemaAmber,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            letterSpacing = 0.8.sp,
                        )
                        Text(
                            text = "${LumaireFormats.formatEpisodeCode(nextEpisode.seasonNumber, nextEpisode.episodeNumber)} · ${epArt?.title ?: nextEpisode.title}",
                            color = LumaireColors.CinemaInk,
                            style = MaterialTheme.typography.titleMedium,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = { onPlayNext(nextEpisode) },
                        colors = ButtonDefaults.buttonColors(containerColor = LumaireColors.CinemaAmber, contentColor = LumaireColors.CinemaBlack),
                        modifier = Modifier.weight(1f),
                    ) {
                        Icon(Icons.Default.PlayArrow, null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Play Next", fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                    }
                    OutlinedButton(onClick = onDismiss) {
                        Text("Dismiss", color = LumaireColors.CinemaInk, fontSize = 12.sp)
                    }
                }
            } else if (suggestedItem != null) {
                val img = suggestedItemArtwork?.backdropUrl ?: suggestedItemArtwork?.posterUrl
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Box(
                        modifier = Modifier
                            .size(width = 64.dp, height = 88.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(LumaireColors.CinemaRaised),
                    ) {
                        if (!img.isNullOrBlank()) {
                            AsyncImage(model = img, contentDescription = suggestedItem.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                        }
                    }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text("SUGGESTED NEXT", color = LumaireColors.CinemaAmber, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.8.sp)
                        Text(suggestedItem.title, color = LumaireColors.CinemaInk, style = MaterialTheme.typography.titleMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Text(
                            listOfNotNull(suggestedItem.year?.toString(), suggestedItem.kind.replaceFirstChar { it.uppercase() }).joinToString(" · "),
                            color = LumaireColors.CinemaMuted,
                            fontSize = 11.sp,
                        )
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = { onPlaySuggested(suggestedItem) },
                        colors = ButtonDefaults.buttonColors(containerColor = LumaireColors.CinemaAmber, contentColor = LumaireColors.CinemaBlack),
                        modifier = Modifier.weight(1f),
                    ) {
                        Icon(Icons.Default.PlayArrow, null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Play Now", fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                    }
                    OutlinedButton(onClick = onDismiss) {
                        Text("Close", color = LumaireColors.CinemaInk, fontSize = 12.sp)
                    }
                }
            }
        }
    }
}

@Composable
private fun SubtitlesOverlayPanel(
    playback: ActiveMobilePlayback,
    snap: PlayerSnapshot,
    sessionId: String?,
    hasImdbId: Boolean,
    selectedLang: String,
    onlineSubtitles: List<OnlineSubtitleCandidate>,
    isSearching: Boolean,
    subtitleStyle: SubtitleStyle,
    onUpdateSubtitleStyle: (SubtitleStyle) -> Unit,
    onSelectLang: (String) -> Unit,
    onTurnOff: () -> Unit,
    onSelectDrive: (SubtitleSidecar) -> Unit,
    onSelectEmbedded: (Int, Int) -> Unit,
    onSelectAudioTrack: (Int, Int) -> Unit,
    onLoadLocalFile: () -> Unit,
    onSelectOnline: (OnlineSubtitleCandidate) -> Unit,
    onClose: () -> Unit,
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xAA000000))
            .clickable(onClick = onClose),
    ) {
        Surface(
            color = LumaireColors.CinemaSurface,
            shape = RoundedCornerShape(topStart = 18.dp, bottomStart = 18.dp),
            modifier = Modifier
                .align(Alignment.CenterEnd)
                .fillMaxHeight()
                .width(360.dp)
                .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(topStart = 18.dp, bottomStart = 18.dp))
                .clickable { /* consume */ },
        ) {
            Column(modifier = Modifier.displayCutoutPadding().padding(16.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Subtitles & Audio", style = MaterialTheme.typography.titleLarge, color = LumaireColors.CinemaInk, modifier = Modifier.weight(1f))
                    IconButton(onClick = onClose) {
                        Icon(Icons.Default.Close, "Close", tint = LumaireColors.CinemaInk)
                    }
                }
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    contentPadding = PaddingValues(bottom = 20.dp),
                ) {
                    if (snap.availableAudioTracks.size > 1) {
                        item {
                            Text("AUDIO TRACK", color = LumaireColors.CinemaAmber, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                        }
                        items(snap.availableAudioTracks, key = { "aud:${it.groupIndex}:${it.trackIndex}" }) { track ->
                            SubtitleOptionRow(
                                label = track.label,
                                sublabel = track.language,
                                selected = track.selected,
                                onClick = { onSelectAudioTrack(track.groupIndex, track.trackIndex) },
                            )
                        }
                    }

                    item {
                        Text("SUBTITLES", color = LumaireColors.CinemaAmber, fontSize = 10.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 6.dp))
                        Spacer(Modifier.height(4.dp))
                        SubtitleOptionRow(
                            label = "Off",
                            selected = !snap.subtitlesEnabled,
                            onClick = onTurnOff,
                        )
                    }
                    item {
                        OutlinedButton(
                            onClick = onLoadLocalFile,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Icon(Icons.Default.UploadFile, null, tint = LumaireColors.CinemaAmber, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = playback.localSubFileName?.let { "Local: $it" } ?: "Load Local File (.srt / .vtt)",
                                color = LumaireColors.CinemaInk,
                                fontSize = 12.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    if (playback.file.subtitles.isNotEmpty() && sessionId != null) {
                        item {
                            Text("DRIVE SIDECAR", color = LumaireColors.CinemaAmber, fontSize = 10.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 6.dp))
                        }
                        items(playback.file.subtitles, key = { "drv:${it.id}" }) { sub ->
                            SubtitleOptionRow(
                                label = "${sub.language} (${sub.format.uppercase()})",
                                sublabel = sub.name,
                                selected = snap.subtitlesEnabled && playback.selectedSubtitle?.id == sub.id,
                                onClick = { onSelectDrive(sub) },
                            )
                        }
                    }
                    if (snap.availableTextTracks.isNotEmpty()) {
                        item {
                            Text("EMBEDDED IN VIDEO", color = LumaireColors.CinemaAmber, fontSize = 10.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 6.dp))
                        }
                        items(snap.availableTextTracks, key = { "emb:${it.groupIndex}:${it.trackIndex}" }) { track ->
                            val trackKey = "embedded:${track.groupIndex}:${track.trackIndex}"
                            SubtitleOptionRow(
                                label = track.label,
                                sublabel = track.language,
                                selected = snap.subtitlesEnabled && snap.selectedSubtitleId == trackKey,
                                onClick = { onSelectEmbedded(track.groupIndex, track.trackIndex) },
                            )
                        }
                    }

                    // Subtitle Style Controls
                    item {
                        Text("SUBTITLE STYLE", color = LumaireColors.CinemaAmber, fontSize = 10.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 10.dp))
                        Spacer(Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            listOf("sm" to "S", "md" to "M", "lg" to "L", "xl" to "XL").forEach { (code, label) ->
                                StylePill(label, subtitleStyle.size == code) {
                                    onUpdateSubtitleStyle(subtitleStyle.copy(size = code))
                                }
                            }
                            Spacer(Modifier.width(4.dp))
                            listOf("none" to "No BG", "soft" to "Soft", "solid" to "Solid").forEach { (code, label) ->
                                StylePill(label, subtitleStyle.bgOpacity == code) {
                                    onUpdateSubtitleStyle(subtitleStyle.copy(bgOpacity = code))
                                }
                            }
                        }
                        Spacer(Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            SUB_COLORS.forEach { (hex, label) ->
                                StylePill(label, subtitleStyle.color.equals(hex, ignoreCase = true)) {
                                    onUpdateSubtitleStyle(subtitleStyle.copy(color = hex))
                                }
                            }
                        }
                    }

                    item {
                        Text("ONLINE (OPENSUBTITLES)", color = LumaireColors.CinemaAmber, fontSize = 10.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 10.dp))
                        if (!hasImdbId) {
                            Text("Match this title from IMDb first to search online subtitles.", color = LumaireColors.CinemaMuted, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
                        } else {
                            Spacer(Modifier.height(6.dp))
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                items(ONLINE_SUB_LANGS, key = { it.first }) { (code, name) ->
                                    StylePill(name, selectedLang == code) { onSelectLang(code) }
                                }
                            }
                        }
                    }
                    if (isSearching) {
                        item {
                            Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.Center) {
                                CircularProgressIndicator(color = LumaireColors.CinemaAmber, modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
                            }
                        }
                    } else if (hasImdbId && onlineSubtitles.isEmpty()) {
                        item {
                            Text("No online subtitles found for this filter.", color = LumaireColors.CinemaMuted, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
                        }
                    } else {
                        items(onlineSubtitles, key = { "on:${it.id}" }) { cand ->
                            SubtitleOptionRow(
                                label = cand.languageName,
                                sublabel = cand.fileName,
                                selected = snap.subtitlesEnabled && playback.selectedSubtitle?.id == "online:${cand.id}",
                                onClick = { onSelectOnline(cand) },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StylePill(label: String, active: Boolean, onClick: () -> Unit) {
    Surface(
        color = if (active) LumaireColors.CinemaAmber else LumaireColors.CinemaRaised,
        shape = RoundedCornerShape(6.dp),
        modifier = Modifier.clickable(onClick = onClick),
    ) {
        Text(
            text = label,
            color = if (active) LumaireColors.CinemaBlack else LumaireColors.CinemaInk,
            fontSize = 11.sp,
            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
            modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp),
        )
    }
}

@Composable
private fun SubtitleOptionRow(
    label: String,
    sublabel: String? = null,
    selected: Boolean,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(if (selected) LumaireColors.CinemaAmber.copy(alpha = 0.16f) else LumaireColors.CinemaRaised)
            .border(
                1.dp,
                if (selected) LumaireColors.CinemaAmber else Color.Transparent,
                RoundedCornerShape(8.dp),
            )
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(label, color = if (selected) LumaireColors.CinemaAmber else LumaireColors.CinemaInk, fontSize = 13.sp, fontWeight = FontWeight.Medium)
            if (!sublabel.isNullOrBlank()) {
                Text(sublabel, color = LumaireColors.CinemaMuted, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (selected) {
            Icon(Icons.Default.Check, null, tint = LumaireColors.CinemaAmber, modifier = Modifier.size(16.dp))
        }
    }
}

@Composable
private fun EpisodesOverlayPanel(
    series: LibrarySeries,
    currentEpisodeId: String?,
    sessionId: String?,
    driveThumbUrl: (String, String) -> String,
    art: ArtworkMetadata?,
    progressMap: Map<String, WatchProgress>,
    onSelectEpisode: (LibraryEpisode) -> Unit,
    onClose: () -> Unit,
) {
    val initialSeasonIdx = series.seasons.indexOfFirst { s -> s.episodes.any { it.id == currentEpisodeId } }.coerceAtLeast(0)
    var selectedSeasonIdx by remember(series.id) { mutableIntStateOf(initialSeasonIdx) }
    val season = series.seasons.getOrNull(selectedSeasonIdx) ?: series.seasons.firstOrNull()

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xAA000000))
            .clickable(onClick = onClose),
    ) {
        Surface(
            color = LumaireColors.CinemaSurface,
            shape = RoundedCornerShape(topStart = 18.dp, bottomStart = 18.dp),
            modifier = Modifier
                .align(Alignment.CenterEnd)
                .fillMaxHeight()
                .width(360.dp)
                .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(topStart = 18.dp, bottomStart = 18.dp))
                .clickable { /* consume */ },
        ) {
            Column(modifier = Modifier.displayCutoutPadding().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Episodes", style = MaterialTheme.typography.titleLarge, color = LumaireColors.CinemaInk, modifier = Modifier.weight(1f))
                    IconButton(onClick = onClose) {
                        Icon(Icons.Default.Close, "Close", tint = LumaireColors.CinemaInk)
                    }
                }
                if (series.seasons.size > 1) {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(series.seasons.size) { idx ->
                            val s = series.seasons[idx]
                            val active = idx == selectedSeasonIdx
                            Surface(
                                color = if (active) LumaireColors.CinemaAmber else LumaireColors.CinemaRaised,
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier.clickable { selectedSeasonIdx = idx },
                            ) {
                                Text(
                                    "S${s.seasonNumber}",
                                    color = if (active) LumaireColors.CinemaBlack else LumaireColors.CinemaInk,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                )
                            }
                        }
                    }
                }
                if (season != null) {
                    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(bottom = 16.dp)) {
                        items(season.episodes, key = { it.id }) { ep ->
                            val active = ep.id == currentEpisodeId
                            val prog = progressMap[ep.id]
                            val epArt = art?.episodeArtwork(ep.seasonNumber, ep.episodeNumber)
                            val thumb = epArt?.imageUrl
                                ?: if (ep.file.hasThumbnail && sessionId != null) driveThumbUrl(sessionId, ep.file.id) else null
                                ?: art?.backdropUrl
                                ?: art?.posterUrl
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(if (active) LumaireColors.CinemaAmber.copy(alpha = 0.14f) else LumaireColors.CinemaRaised)
                                    .border(1.dp, if (active) LumaireColors.CinemaAmber else Color.Transparent, RoundedCornerShape(10.dp))
                                    .clickable { onSelectEpisode(ep) }
                                    .padding(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(width = 88.dp, height = 50.dp)
                                        .clip(RoundedCornerShape(6.dp))
                                        .background(LumaireColors.CinemaBlack),
                                ) {
                                    if (!thumb.isNullOrBlank()) {
                                        AsyncImage(model = thumb, contentDescription = ep.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                                    }
                                    if (prog != null && prog.progressFraction > 0f && !prog.completed) {
                                        Box(
                                            modifier = Modifier
                                                .align(Alignment.BottomStart)
                                                .fillMaxWidth(prog.progressFraction)
                                                .height(3.dp)
                                                .background(LumaireColors.CinemaAmber),
                                        )
                                    }
                                }
                                Column(Modifier.weight(1f)) {
                                    Text(
                                        "${LumaireFormats.formatEpisodeCode(ep.seasonNumber, ep.episodeNumber)} · ${epArt?.title ?: ep.title}",
                                        color = if (active) LumaireColors.CinemaAmber else LumaireColors.CinemaInk,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Medium,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(
                                        LumaireFormats.formatDuration(ep.durationSec).ifBlank { if (active) "Now playing" else "" },
                                        color = LumaireColors.CinemaMuted,
                                        fontSize = 10.sp,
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
