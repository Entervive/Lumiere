package pl.entervive.lumaire.ui

import android.app.Activity
import android.content.pm.ActivityInfo
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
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
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ClosedCaption
import androidx.compose.material.icons.filled.Forward10
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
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
import pl.entervive.lumaire.core.model.WatchProgress
import pl.entervive.lumaire.core.player.LumairePlaybackEngine

private val ONLINE_SUB_LANGS = listOf(
    "all" to "All",
    "eng" to "English",
    "pol" to "Polish",
    "spa" to "Spanish",
    "deu" to "German",
    "fra" to "French",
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
    onSelectDriveSubtitle: (vttUrl: String?, subtitle: SubtitleSidecar?, enabled: Boolean, posSec: Double) -> Unit,
    onSearchOnlineSubtitles: (String?) -> Unit,
    onSelectOnlineSubtitle: (OnlineSubtitleCandidate, Double) -> Unit,
    onCast: (Double) -> Unit,
    onPlayNextEpisode: (LibraryEpisode) -> Unit,
    onPlaySuggestedItem: (LibraryItem) -> Unit,
    onClose: () -> Unit,
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val snap by engine.snapshot.collectAsState()

    var controlsVisible by remember { mutableStateOf(true) }
    var lastInteractionMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var showSubtitlesSheet by remember { mutableStateOf(false) }
    var showEpisodesSheet by remember { mutableStateOf(false) }
    var selectedSubLang by remember { mutableStateOf("eng") }
    var dismissedUpNext by remember(playback.file.id) { mutableStateOf(false) }
    var triedModes by remember(playback.file.id) { mutableStateOf(emptySet<PlaybackMode>()) }
    var autoCycleEnabled by remember(playback.file.id) { mutableStateOf(true) }
    var nextCountdownSec by remember(playback.file.id) { mutableIntStateOf(8) }
    var seekFeedbackSide by remember { mutableStateOf<String?>(null) }
    var seekFeedbackTotalSec by remember { mutableIntStateOf(0) }
    var seekFeedbackNonce by remember { mutableLongStateOf(0L) }
    var isSpeedHoldActive by remember { mutableStateOf(false) }
    var speedBeforeHold by remember { mutableStateOf(defaultSpeed) }

    LaunchedEffect(seekFeedbackNonce) {
        if (seekFeedbackNonce > 0L) {
            delay(750L)
            seekFeedbackSide = null
            seekFeedbackTotalSec = 0
        }
    }

    fun exitPlayer() {
        val pos = engine.snapshot.value.positionMs / 1000.0
        val dur = engine.snapshot.value.durationMs / 1000.0
        if (pos > 1.0) onSaveProgress(pos, dur)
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

    // Immersive fullscreen: hide status & navigation bars, keep screen awake, rotate to landscape
    DisposableEffect(activity) {
        val prevOrientation = activity?.requestedOrientation ?: ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        val window = activity?.window
        val controller = window?.let { WindowCompat.getInsetsController(it, it.decorView) }
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        controller?.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller?.hide(WindowInsetsCompat.Type.systemBars())

        onDispose {
            controller?.show(WindowInsetsCompat.Type.systemBars())
            window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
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

    LaunchedEffect(playback.loadNonce, playback.streamUrl, playback.mode) {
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
            speed = defaultSpeed,
        )
        pokeControls()
    }

    // Auto-cycle playback modes on error: DIRECT -> AUDIO_REMUX -> TRANSCODE
    LaunchedEffect(snap.error, snap.playbackMode, playback.file.id, autoCycleEnabled) {
        if (autoCycleEnabled && snap.error != null) {
            val nextMode = listOf(PlaybackMode.DIRECT, PlaybackMode.AUDIO_REMUX, PlaybackMode.TRANSCODE)
                .firstOrNull { it != snap.playbackMode && it !in triedModes }
            if (nextMode != null) {
                triedModes = triedModes + snap.playbackMode + nextMode
                onSwitchMode(nextMode, snap.positionMs / 1000.0)
            }
        }
    }

    // Auto-fallback when ExoPlayer detects an unsupported audio track in Direct mode (e.g. AC3/DTS/TrueHD in MKV)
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

    // Poll player position, save progress periodically, and auto-hide overlay controls
    LaunchedEffect(Unit) {
        var tick = 0
        while (true) {
            engine.pollPosition()
            tick += 1
            if (tick % 8 == 0 && engine.snapshot.value.positionMs > 3000L) {
                onSaveProgress(
                    engine.snapshot.value.positionMs / 1000.0,
                    engine.snapshot.value.durationMs / 1000.0,
                )
            }
            if (controlsVisible &&
                engine.snapshot.value.isPlaying &&
                !showSubtitlesSheet &&
                !showEpisodesSheet &&
                System.currentTimeMillis() - lastInteractionMs > 4000L
            ) {
                controlsVisible = false
            }
            delay(500L)
        }
    }

    // Optional autoplay countdown for next episode when entering credits/ending
    LaunchedEffect(snap.inCreditsOrEnding, dismissedUpNext, nextEpisode?.id, autoplayNext) {
        if (snap.inCreditsOrEnding && !dismissedUpNext && nextEpisode != null && autoplayNext && snap.ended) {
            nextCountdownSec = 8
            while (nextCountdownSec > 0) {
                delay(1000L)
                nextCountdownSec -= 1
            }
            if (!dismissedUpNext) {
                onSaveProgress(snap.positionMs / 1000.0, snap.durationMs / 1000.0)
                onPlayNextEpisode(nextEpisode)
            }
        }
    }

    val showUpNextCard = snap.inCreditsOrEnding && !dismissedUpNext && (nextEpisode != null || suggestedItem != null)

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
                }
            },
            modifier = Modifier.fillMaxSize(),
        )

        // YouTube-style gesture layer underneath overlay controls:
        // single tap toggles controls, double-tap left/right seeks -/+10s, hold plays at 2x speed
        Box(
            modifier = Modifier
                .fillMaxSize()
                .pointerInput(Unit) {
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
                                else -> {
                                    engine.togglePlayPause()
                                }
                            }
                        },
                        onLongPress = {
                            if (showSubtitlesSheet || showEpisodesSheet) return@detectTapGestures
                            if (!isSpeedHoldActive) {
                                speedBeforeHold = engine.snapshot.value.playbackSpeed
                                isSpeedHoldActive = true
                                engine.setSpeed(2.0f)
                            }
                        },
                    )
                },
        )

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
                    Icon(Icons.Default.Replay10, contentDescription = null, tint = LumaireColors.CinemaAmber, modifier = Modifier.size(22.dp))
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
                    Icon(Icons.Default.Forward10, contentDescription = null, tint = LumaireColors.CinemaAmber, modifier = Modifier.size(22.dp))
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

        // Skip Intro / Recap floating pill (never Skip Credits — replaced by Up Next / Suggested card)
        AnimatedVisibility(
            visible = snap.skipPrompt != null && !showUpNextCard,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier
                .align(Alignment.BottomEnd)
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

        // Up Next / Suggested end card during outro / ending
        AnimatedVisibility(
            visible = showUpNextCard && !showSubtitlesSheet && !showEpisodesSheet,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(end = 24.dp, bottom = 84.dp),
        ) {
            UpNextEndCard(
                nextEpisode = nextEpisode,
                suggestedItem = suggestedItem,
                sessionId = sessionId,
                driveThumbUrl = driveThumbUrl,
                itemArtwork = itemArtwork,
                suggestedItemArtwork = suggestedItemArtwork,
                countdownSec = if (snap.ended && autoplayNext && nextEpisode != null) nextCountdownSec else null,
                onPlayNext = { ep ->
                    onSaveProgress(snap.positionMs / 1000.0, snap.durationMs / 1000.0)
                    onPlayNextEpisode(ep)
                },
                onPlaySuggested = { nextItem ->
                    onSaveProgress(snap.positionMs / 1000.0, snap.durationMs / 1000.0)
                    onPlaySuggestedItem(nextItem)
                },
                onDismiss = { dismissedUpNext = true },
            )
        }

        // Auto-hiding OLED controls overlay
        AnimatedVisibility(
            visible = (controlsVisible || snap.error != null || snap.ended) && !showSubtitlesSheet && !showEpisodesSheet,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize(),
        ) {
            Box(modifier = Modifier.fillMaxSize()) {
                // Top bar: Back, Title, Episodes (series), CC Subtitles, Cast
                Row(
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .fillMaxWidth()
                        .background(Brush.verticalGradient(listOf(Color(0xDD050505), Color.Transparent)))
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
                                text = "${LumaireFormats.formatEpisodeCode(it.seasonNumber, it.episodeNumber)} · ${it.title}",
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
                            "Subtitles",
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
                                .clickable { onCast(snap.positionMs / 1000.0) },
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
                        .padding(horizontal = 24.dp, vertical = 14.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    snap.error?.let { err ->
                        Text(err, color = LumaireColors.Danger, fontSize = 12.sp)
                    }
                    val dur = snap.durationMs.coerceAtLeast(1L).toFloat()
                    Slider(
                        value = snap.positionMs.coerceIn(0L, dur.toLong()).toFloat(),
                        onValueChange = {
                            engine.seekToAbsoluteMs(it.toLong())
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
                            "${LumaireFormats.formatTimestamp(snap.positionMs / 1000.0)} / ${LumaireFormats.formatTimestamp(snap.durationMs / 1000.0)}",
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
                        val speeds = listOf(1.0f, 1.25f, 1.5f, 2.0f)
                        Text(
                            text = "${snap.playbackSpeed}×",
                            color = LumaireColors.CinemaInk,
                            fontSize = 12.sp,
                            modifier = Modifier
                                .clickable {
                                    pokeControls()
                                    val nextIdx = (speeds.indexOf(snap.playbackSpeed) + 1) % speeds.size
                                    engine.setSpeed(speeds[nextIdx])
                                }
                                .padding(horizontal = 6.dp, vertical = 4.dp),
                        )
                        if (nextEpisode != null) {
                            IconButton(onClick = { onPlayNextEpisode(nextEpisode) }) {
                                Icon(Icons.Default.SkipNext, "Next Episode", tint = LumaireColors.CinemaAmber)
                            }
                        }
                    }
                }
            }
        }

        // Subtitles (CC) overlay panel — Drive sidecars + embedded MKV tracks + online download
        if (showSubtitlesSheet) {
            SubtitlesOverlayPanel(
                playback = playback,
                snap = snap,
                sessionId = sessionId,
                driveSubtitleUrl = driveSubtitleUrl,
                hasImdbId = !itemArtwork?.imdbId.isNullOrBlank(),
                selectedLang = selectedSubLang,
                onlineSubtitles = onlineSubtitles,
                isSearching = isSearchingSubtitles,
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
                    showSubtitlesSheet = false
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
                    onSaveProgress(snap.positionMs / 1000.0, snap.durationMs / 1000.0)
                    onPlayNextEpisode(ep)
                },
                onClose = { showEpisodesSheet = false },
            )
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
    snap: pl.entervive.lumaire.core.player.PlayerSnapshot,
    sessionId: String?,
    driveSubtitleUrl: (String, String) -> String,
    hasImdbId: Boolean,
    selectedLang: String,
    onlineSubtitles: List<OnlineSubtitleCandidate>,
    isSearching: Boolean,
    onSelectLang: (String) -> Unit,
    onTurnOff: () -> Unit,
    onSelectDrive: (SubtitleSidecar) -> Unit,
    onSelectEmbedded: (Int, Int) -> Unit,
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
                .width(340.dp)
                .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(topStart = 18.dp, bottomStart = 18.dp))
                .clickable { /* consume */ },
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Subtitles", style = MaterialTheme.typography.titleLarge, color = LumaireColors.CinemaInk, modifier = Modifier.weight(1f))
                    IconButton(onClick = onClose) {
                        Icon(Icons.Default.Close, "Close", tint = LumaireColors.CinemaInk)
                    }
                }
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    contentPadding = PaddingValues(bottom = 16.dp),
                ) {
                    item {
                        SubtitleOptionRow(
                            label = "Off",
                            selected = !snap.subtitlesEnabled,
                            onClick = onTurnOff,
                        )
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
                    item {
                        Text("ONLINE (OPENSUBTITLES)", color = LumaireColors.CinemaAmber, fontSize = 10.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 10.dp))
                        if (!hasImdbId) {
                            Text("Match this title from IMDb first to search online subtitles.", color = LumaireColors.CinemaMuted, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
                        } else {
                            Spacer(Modifier.height(6.dp))
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                items(ONLINE_SUB_LANGS, key = { it.first }) { (code, name) ->
                                    val active = selectedLang == code
                                    Surface(
                                        color = if (active) LumaireColors.CinemaAmber else LumaireColors.CinemaRaised,
                                        shape = RoundedCornerShape(6.dp),
                                        modifier = Modifier.clickable { onSelectLang(code) },
                                    ) {
                                        Text(
                                            name,
                                            color = if (active) LumaireColors.CinemaBlack else LumaireColors.CinemaInk,
                                            fontSize = 11.sp,
                                            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                        )
                                    }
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
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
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
