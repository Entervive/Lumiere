package pl.entervive.lumaire.tv.ui

import android.app.Activity
import android.view.KeyEvent
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.ClosedCaption
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.ui.PlayerView
import coil3.compose.AsyncImage
import kotlinx.coroutines.delay
import pl.entervive.lumaire.core.design.LumaireColors
import pl.entervive.lumaire.core.model.ArtworkMetadata
import pl.entervive.lumaire.core.model.LibraryEpisode
import pl.entervive.lumaire.core.model.LibraryMovie
import pl.entervive.lumaire.core.model.LibrarySeries
import pl.entervive.lumaire.core.model.LumaireFormats
import pl.entervive.lumaire.core.model.OnlineSubtitleCandidate
import pl.entervive.lumaire.core.model.PlaybackMode
import pl.entervive.lumaire.core.model.SubtitleSidecar
import pl.entervive.lumaire.core.model.SubtitleStyle
import pl.entervive.lumaire.core.player.LumairePlaybackEngine
import kotlin.math.abs

private enum class TvPlayerDrawer {
    NONE,
    SUBTITLES,
    EPISODES,
}

/**
 * Fullscreen 10-foot Google TV ExoPlayer screen with D-pad remote controls.
 * Strictly NO casting controls or Google Cast references anywhere.
 */
@Composable
fun TvPlayerScreen(
    playback: ActiveTvPlayback,
    engine: LumairePlaybackEngine,
    nextEpisode: LibraryEpisode?,
    suggestedMovies: List<LibraryMovie>,
    artworkMap: Map<String, ArtworkMetadata>,
    subtitleStyle: SubtitleStyle,
    onlineSubtitles: List<OnlineSubtitleCandidate>,
    isSearchingSubtitles: Boolean,
    autoSkipIntro: Boolean,
    autoSkipRecap: Boolean,
    autoplayNext: Boolean,
    defaultSpeed: Float,
    onSaveProgress: (Double, Double) -> Unit,
    onSwitchMode: (PlaybackMode, Double) -> Unit,
    onSeekTranscode: (Long) -> Unit,
    onSelectSidecarSubtitle: (SubtitleSidecar?, Double) -> Unit,
    onSelectEmbeddedSubtitle: (Int, Int) -> Unit,
    onSearchOnlineSubtitles: () -> Unit,
    onSelectOnlineSubtitle: (OnlineSubtitleCandidate, Double) -> Unit,
    onAuthRefreshRequested: (Double) -> Unit,
    onVideoFrameRateChanged: (Float) -> Unit,
    onPlayNext: (LibraryEpisode) -> Unit,
    onPlaySuggestedMovie: (LibraryMovie) -> Unit,
    onClose: () -> Unit,
) {
    val context = LocalContext.current
    val snap by engine.snapshot.collectAsState()
    var controlsVisible by remember { mutableStateOf(true) }
    var activeDrawer by remember { mutableStateOf(TvPlayerDrawer.NONE) }
    var lastInteractionMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val rootFocusRequester = remember { FocusRequester() }
    val upNextFocusRequester = remember { FocusRequester() }

    var triedModes by remember(playback.file.id) { mutableStateOf(emptySet<PlaybackMode>()) }
    var autoCycleEnabled by remember(playback.file.id) { mutableStateOf(true) }
    var currentSpeed by remember(playback.file.id) { mutableFloatStateOf(defaultSpeed.coerceIn(0.5f, 2.0f)) }
    var authRetriedForLoad by remember(playback.loadSeq) { mutableStateOf(false) }
    var nextCountdownSec by remember(playback.file.id) { mutableIntStateOf(8) }
    var cancelAutoplay by remember(playback.file.id) { mutableStateOf(false) }
    var timelineFocused by remember { mutableStateOf(false) }

    val latestSaveProgress by rememberUpdatedState(onSaveProgress)
    val latestOnSeekTranscode by rememberUpdatedState(onSeekTranscode)
    val latestOnPlayNext by rememberUpdatedState(onPlayNext)
    val latestOnFrameRate by rememberUpdatedState(onVideoFrameRateChanged)

    fun saveIfSafe() {
        val s = engine.snapshot.value
        if (!s.isBuffering && s.error == null && s.positionMs >= 3000L) {
            latestSaveProgress(s.positionMs / 1000.0, s.durationMs / 1000.0)
        }
    }

    // Stop ghost audio and keep TV screen awake while playing
    DisposableEffect(Unit) {
        val window = (context as? Activity)?.window
        window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        engine.onTranscodeSeekRequested = { targetMs -> latestOnSeekTranscode(targetMs) }
        onDispose {
            engine.onTranscodeSeekRequested = null
            engine.stopAndClear()
            window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    LaunchedEffect(playback.loadSeq, playback.streamUrl, playback.mode) {
        triedModes = triedModes + playback.mode
        engine.setSegments(playback.segments, autoSkipIntro, autoSkipRecap)
        engine.load(
            streamUrl = playback.streamUrl,
            mimeType = playback.file.mimeType,
            subtitleUrl = playback.subtitleUrl,
            subtitle = playback.activeSubtitle,
            subtitlesEnabled = playback.subtitlesEnabled,
            startPositionSec = playback.startPositionSec,
            streamOffsetSec = playback.streamOffsetSec,
            playbackMode = playback.mode,
            speed = currentSpeed,
            fallbackDurationMs = playback.file.durationMs,
        )
    }

    // Update segments dynamically when async lookup completes
    LaunchedEffect(playback.segments, autoSkipIntro, autoSkipRecap) {
        engine.setSegments(playback.segments, autoSkipIntro, autoSkipRecap)
    }

    // Match TV display refresh rate to video frame rate
    LaunchedEffect(snap.videoFrameRate) {
        if (snap.videoFrameRate > 1f) {
            latestOnFrameRate(snap.videoFrameRate)
        }
    }

    // Handle 401 auth errors once per load before falling back to mode cycle
    LaunchedEffect(snap.isAuthError, playback.loadSeq) {
        if (snap.isAuthError && !authRetriedForLoad) {
            authRetriedForLoad = true
            onAuthRefreshRequested(snap.positionMs / 1000.0)
        }
    }

    // Auto-cycle playback modes on decode error: DIRECT -> AUDIO_REMUX -> TRANSCODE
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

    // Auto-fallback on unsupported audio OR unsupported video track
    LaunchedEffect(snap.hasUnsupportedAudio, snap.hasUnsupportedVideo, snap.playbackMode, playback.file.id, autoCycleEnabled) {
        if (!autoCycleEnabled) return@LaunchedEffect
        if (snap.hasUnsupportedVideo && snap.playbackMode != PlaybackMode.TRANSCODE) {
            triedModes = triedModes + snap.playbackMode + PlaybackMode.TRANSCODE
            onSwitchMode(PlaybackMode.TRANSCODE, snap.positionMs / 1000.0)
        } else if (snap.hasUnsupportedAudio && snap.playbackMode == PlaybackMode.DIRECT) {
            val nextMode = listOf(PlaybackMode.AUDIO_REMUX, PlaybackMode.TRANSCODE)
                .firstOrNull { it !in triedModes }
            if (nextMode != null) {
                triedModes = triedModes + PlaybackMode.DIRECT + nextMode
                onSwitchMode(nextMode, snap.positionMs / 1000.0)
            }
        }
    }

    // Periodic poll & delta-gated progress persistence (saves only while playing with >=4s delta)
    LaunchedEffect(playback.file.id) {
        var lastSavedSec = -10.0
        while (true) {
            engine.pollPosition()
            val s = engine.snapshot.value
            val posSec = s.positionMs / 1000.0
            if (s.isPlaying && !s.isBuffering && s.error == null && posSec >= 3.0 && abs(posSec - lastSavedSec) >= 4.0) {
                lastSavedSec = posSec
                latestSaveProgress(posSec, s.durationMs / 1000.0)
            }
            if (
                controlsVisible &&
                activeDrawer == TvPlayerDrawer.NONE &&
                s.isPlaying &&
                !s.ended &&
                System.currentTimeMillis() - lastInteractionMs > 5000L
            ) {
                controlsVisible = false
            }
            delay(500L)
        }
    }

    // Save completed state & trigger Autoplay Next countdown when ended
    LaunchedEffect(snap.ended, playback.file.id, nextEpisode?.id, autoplayNext, cancelAutoplay) {
        if (!snap.ended) return@LaunchedEffect
        val durSec = (snap.durationMs / 1000.0).coerceAtLeast(playback.file.durationMs / 1000.0)
        if (durSec > 0.0) {
            latestSaveProgress(durSec, durSec)
        }
        if (nextEpisode != null && autoplayNext && !cancelAutoplay) {
            nextCountdownSec = 8
            try {
                upNextFocusRequester.requestFocus()
            } catch (_: Exception) {
            }
            while (nextCountdownSec > 0 && !cancelAutoplay) {
                delay(1000L)
                nextCountdownSec -= 1
            }
            if (nextCountdownSec <= 0 && !cancelAutoplay) {
                latestOnPlayNext(nextEpisode)
            }
        }
    }

    // Reclaim focus on root when controls hide and drawers close
    LaunchedEffect(controlsVisible, activeDrawer) {
        if (!controlsVisible && activeDrawer == TvPlayerDrawer.NONE) {
            try {
                rootFocusRequester.requestFocus()
            } catch (_: Exception) {
            }
        }
    }

    fun poke() {
        lastInteractionMs = System.currentTimeMillis()
        controlsVisible = true
    }

    BackHandler {
        when {
            activeDrawer != TvPlayerDrawer.NONE -> {
                activeDrawer = TvPlayerDrawer.NONE
                poke()
            }
            else -> {
                saveIfSafe()
                onClose()
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .focusRequester(rootFocusRequester)
            .focusable()
            .onPreviewKeyEvent { evt ->
                if (evt.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                val code = evt.nativeKeyEvent.keyCode
                when (code) {
                    KeyEvent.KEYCODE_MEDIA_PLAY -> {
                        if (!snap.isPlaying) engine.togglePlayPause()
                        poke()
                        true
                    }
                    KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                        if (snap.isPlaying) engine.togglePlayPause()
                        poke()
                        true
                    }
                    KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_SPACE -> {
                        engine.togglePlayPause()
                        poke()
                        true
                    }
                    KeyEvent.KEYCODE_MEDIA_STOP -> {
                        saveIfSafe()
                        onClose()
                        true
                    }
                    KeyEvent.KEYCODE_MEDIA_REWIND -> {
                        engine.seekBy(-10_000L)
                        poke()
                        true
                    }
                    KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> {
                        engine.seekBy(10_000L)
                        poke()
                        true
                    }
                    KeyEvent.KEYCODE_MEDIA_NEXT -> {
                        if (nextEpisode != null) {
                            saveIfSafe()
                            onPlayNext(nextEpisode)
                            true
                        } else {
                            false
                        }
                    }
                    KeyEvent.KEYCODE_DPAD_LEFT -> {
                        if (!controlsVisible && activeDrawer == TvPlayerDrawer.NONE) {
                            engine.seekBy(-10_000L)
                            poke()
                            true
                        } else {
                            poke()
                            false
                        }
                    }
                    KeyEvent.KEYCODE_DPAD_RIGHT -> {
                        if (!controlsVisible && activeDrawer == TvPlayerDrawer.NONE) {
                            engine.seekBy(10_000L)
                            poke()
                            true
                        } else {
                            poke()
                            false
                        }
                    }
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> {
                        if (!controlsVisible && activeDrawer == TvPlayerDrawer.NONE) {
                            engine.togglePlayPause()
                            poke()
                            true
                        } else {
                            poke()
                            false
                        }
                    }
                    KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN -> {
                        poke()
                        false
                    }
                    else -> false
                }
            },
    ) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    useController = false
                    player = engine.exoPlayer
                    LumairePlaybackEngine.applySubtitleStyle(this, subtitleStyle)
                    layoutParams = FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT,
                    )
                }
            },
            update = { view ->
                LumairePlaybackEngine.applySubtitleStyle(view, subtitleStyle)
            },
            modifier = Modifier.fillMaxSize(),
        )

        if (snap.isBuffering && snap.error == null) {
            CircularProgressIndicator(color = LumaireColors.CinemaAmber, modifier = Modifier.align(Alignment.Center))
        }

        // Skip Intro / Recap button
        snap.skipPrompt?.let { prompt ->
            if (!snap.ended && activeDrawer == TvPlayerDrawer.NONE) {
                TvActionButton(
                    label = prompt.label,
                    primary = true,
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(end = 40.dp, bottom = 136.dp),
                    onClick = {
                        engine.skipActivePrompt()
                        poke()
                    },
                )
            }
        }

        // Undo auto-skip toast button
        snap.undoSkipPrompt?.let { undo ->
            if (snap.skipPrompt == null && !snap.ended && activeDrawer == TvPlayerDrawer.NONE) {
                TvActionButton(
                    label = "Undo (${undo.label})",
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .padding(start = 40.dp, bottom = 136.dp),
                    onClick = {
                        engine.undoLastAutoSkip()
                        poke()
                    },
                )
            }
        }

        // Skip to Post-Credits button
        snap.postCreditsTargetSec?.let { targetSec ->
            if (!snap.ended && activeDrawer == TvPlayerDrawer.NONE) {
                TvActionButton(
                    label = "Skip to Post-Credits",
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(end = 40.dp, bottom = 136.dp),
                    onClick = {
                        engine.seekToAbsoluteMs((targetSec * 1000.0).toLong())
                        poke()
                    },
                )
            }
        }

        // Autoplay Next Episode / Movie Suggestions card when ended
        if (snap.ended && activeDrawer == TvPlayerDrawer.NONE) {
            if (nextEpisode != null) {
                val epArt = artworkMap[playback.item.id]?.episodeArtwork(nextEpisode.seasonNumber, nextEpisode.episodeNumber)
                Surface(
                    color = LumaireColors.CinemaSurface.copy(alpha = 0.96f),
                    shape = RoundedCornerShape(18.dp),
                    border = BorderStroke(1.dp, LumaireColors.CinemaBorderStrong),
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(end = 40.dp, bottom = 136.dp)
                        .width(340.dp),
                ) {
                    Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(
                            if (autoplayNext && !cancelAutoplay) "Up next in ${nextCountdownSec}s" else "Up Next",
                            color = LumaireColors.CinemaAmber,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            "${LumaireFormats.formatEpisodeCode(nextEpisode.seasonNumber, nextEpisode.episodeNumber)} · ${epArt?.title ?: nextEpisode.title}",
                            color = LumaireColors.CinemaInk,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            TvActionButton(
                                label = "Play Now",
                                primary = true,
                                modifier = Modifier.focusRequester(upNextFocusRequester),
                                onClick = {
                                    saveIfSafe()
                                    onPlayNext(nextEpisode)
                                },
                            )
                            TvActionButton(label = "Cancel") {
                                cancelAutoplay = true
                            }
                        }
                    }
                }
            } else if (suggestedMovies.isNotEmpty()) {
                Surface(
                    color = LumaireColors.CinemaSurface.copy(alpha = 0.96f),
                    shape = RoundedCornerShape(18.dp),
                    border = BorderStroke(1.dp, LumaireColors.CinemaBorderStrong),
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(end = 40.dp, bottom = 136.dp)
                        .width(420.dp),
                ) {
                    Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Watch Next", color = LumaireColors.CinemaAmber, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        suggestedMovies.forEach { movie ->
                            val art = artworkMap[movie.id]
                            var focused by remember { mutableStateOf(false) }
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(if (focused) Color.White.copy(alpha = 0.14f) else Color.White.copy(alpha = 0.05f))
                                    .border(
                                        if (focused) 2.dp else 1.dp,
                                        if (focused) LumaireColors.CinemaAmber else Color.Transparent,
                                        RoundedCornerShape(10.dp),
                                    )
                                    .onFocusChanged { focused = it.isFocused || it.hasFocus }
                                    .clickable { onPlaySuggestedMovie(movie) }
                                    .padding(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                val thumb = art?.posterUrl ?: art?.backdropUrl
                                Box(
                                    modifier = Modifier
                                        .width(40.dp)
                                        .aspectRatio(2f / 3f)
                                        .clip(RoundedCornerShape(6.dp))
                                        .background(LumaireColors.CinemaRaised),
                                ) {
                                    if (!thumb.isNullOrBlank()) {
                                        AsyncImage(model = thumb, contentDescription = movie.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                                    }
                                }
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(movie.title, color = LumaireColors.CinemaInk, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    val sub = listOfNotNull((movie.year ?: art?.year)?.toString(), movie.resolution.ifBlank { null }).joinToString(" · ")
                                    if (sub.isNotBlank()) Text(sub, color = LumaireColors.CinemaMuted, fontSize = 11.sp)
                                }
                            }
                        }
                    }
                }
            }
        }

        // Top & bottom overlays (compact 960x540dp-safe padding)
        if ((controlsVisible || snap.error != null || snap.ended) && activeDrawer == TvPlayerDrawer.NONE) {
            Column(
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .fillMaxWidth()
                    .background(Brush.verticalGradient(listOf(Color(0xDD050505), Color.Transparent)))
                    .padding(horizontal = 40.dp, vertical = 22.dp),
            ) {
                Text(playback.item.title, style = MaterialTheme.typography.headlineMedium, color = LumaireColors.CinemaInk, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val subtitleLine = playback.episode?.let {
                    val epArt = artworkMap[playback.item.id]?.episodeArtwork(it.seasonNumber, it.episodeNumber)
                    "${LumaireFormats.formatEpisodeCode(it.seasonNumber, it.episodeNumber)} · ${epArt?.title ?: it.title}"
                } ?: if (playback.isExtra) "Extra" else playback.file.name
                Text(subtitleLine, color = LumaireColors.CinemaAmber, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }

            Column(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xEE050505))))
                    .padding(horizontal = 40.dp, vertical = 22.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                snap.error?.let { Text(it, color = LumaireColors.Danger, fontSize = 13.sp) }

                val dur = snap.durationMs.coerceAtLeast(1L)
                val frac = (snap.positionMs.toFloat() / dur.toFloat()).coerceIn(0f, 1f)

                // Focusable D-pad timeline scrubber
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(18.dp)
                        .clip(RoundedCornerShape(9.dp))
                        .onFocusChanged { timelineFocused = it.isFocused || it.hasFocus }
                        .focusable()
                        .onKeyEvent { evt ->
                            if (evt.type != KeyEventType.KeyDown) return@onKeyEvent false
                            when (evt.nativeKeyEvent.keyCode) {
                                KeyEvent.KEYCODE_DPAD_LEFT -> {
                                    engine.seekBy(-10_000L)
                                    poke()
                                    true
                                }
                                KeyEvent.KEYCODE_DPAD_RIGHT -> {
                                    engine.seekBy(10_000L)
                                    poke()
                                    true
                                }
                                else -> false
                            }
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    LinearProgressIndicator(
                        progress = { frac },
                        color = LumaireColors.CinemaAmber,
                        trackColor = Color.White.copy(alpha = if (timelineFocused) 0.35f else 0.2f),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(if (timelineFocused) 8.dp else 5.dp)
                            .clip(RoundedCornerShape(4.dp)),
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    TvActionButton(
                        label = if (snap.isPlaying) "Pause" else "Play",
                        primary = true,
                        icon = {
                            Icon(
                                imageVector = if (snap.isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                                contentDescription = null,
                                tint = LumaireColors.CinemaBlack,
                                modifier = Modifier.size(18.dp),
                            )
                        },
                        onClick = {
                            engine.togglePlayPause()
                            poke()
                        },
                    )
                    Text(
                        "${LumaireFormats.formatTimestamp(snap.positionMs / 1000.0)} / ${LumaireFormats.formatTimestamp(snap.durationMs / 1000.0)}",
                        color = LumaireColors.CinemaInkSecondary,
                        fontSize = 13.sp,
                        modifier = Modifier.padding(horizontal = 6.dp),
                    )
                    Spacer(Modifier.weight(1f))
                    TvActionButton(
                        label = "Subs & Audio",
                        icon = { Icon(Icons.Default.ClosedCaption, null, tint = LumaireColors.CinemaInk, modifier = Modifier.size(16.dp)) },
                        onClick = {
                            activeDrawer = TvPlayerDrawer.SUBTITLES
                            poke()
                        },
                    )
                    if (playback.item is LibrarySeries) {
                        TvActionButton(
                            label = "Episodes",
                            icon = { Icon(Icons.AutoMirrored.Filled.List, null, tint = LumaireColors.CinemaInk, modifier = Modifier.size(16.dp)) },
                            onClick = {
                                activeDrawer = TvPlayerDrawer.EPISODES
                                poke()
                            },
                        )
                    }
                    PlaybackMode.entries.forEach { mode ->
                        TvActionButton(
                            label = when (mode) {
                                PlaybackMode.DIRECT -> "Direct"
                                PlaybackMode.AUDIO_REMUX -> "Remux"
                                PlaybackMode.TRANSCODE -> "Compat"
                            },
                            primary = snap.playbackMode == mode,
                            onClick = {
                                autoCycleEnabled = false
                                onSwitchMode(mode, snap.positionMs / 1000.0)
                                poke()
                            },
                        )
                    }
                    if (nextEpisode != null) {
                        TvActionButton(
                            label = "Next",
                            icon = { Icon(Icons.Default.SkipNext, null, tint = LumaireColors.CinemaInk, modifier = Modifier.size(16.dp)) },
                            onClick = {
                                saveIfSafe()
                                onPlayNext(nextEpisode)
                            },
                        )
                    }
                    TvActionButton(label = "Exit") {
                        saveIfSafe()
                        onClose()
                    }
                }
            }
        }

        // Right-side Subtitles, Audio & Speed Drawer
        if (activeDrawer == TvPlayerDrawer.SUBTITLES) {
            Surface(
                color = LumaireColors.CinemaSurface.copy(alpha = 0.98f),
                border = BorderStroke(1.dp, LumaireColors.CinemaBorderStrong),
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .fillMaxHeight()
                    .width(340.dp),
            ) {
                Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                        Text("Subtitles, Audio & Speed", style = MaterialTheme.typography.titleMedium, color = LumaireColors.CinemaInk, modifier = Modifier.weight(1f))
                        TvActionButton(label = "Close") { activeDrawer = TvPlayerDrawer.NONE; poke() }
                    }
                    LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        item {
                            Text("Subtitles", color = LumaireColors.CinemaAmber, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            Spacer(Modifier.height(4.dp))
                            TvDrawerOption("Off", selected = !snap.subtitlesEnabled) {
                                engine.setSubtitlesEnabled(false)
                                onSelectSidecarSubtitle(null, snap.positionMs / 1000.0)
                            }
                        }
                        items(playback.file.subtitles, key = { it.id }) { sub ->
                            TvDrawerOption("${sub.language} (${sub.format.uppercase()})", selected = playback.activeSubtitleId == sub.id) {
                                onSelectSidecarSubtitle(sub, snap.positionMs / 1000.0)
                            }
                        }
                        items(snap.availableTextTracks, key = { "emb_${it.groupIndex}_${it.trackIndex}" }) { track ->
                            val id = "embedded:${track.groupIndex}:${track.trackIndex}"
                            TvDrawerOption("${track.label} (Embedded)", selected = playback.activeSubtitleId == id) {
                                engine.selectEmbeddedTextTrack(track.groupIndex, track.trackIndex)
                                onSelectEmbeddedSubtitle(track.groupIndex, track.trackIndex)
                            }
                        }
                        if (!playback.imdbId.isNullOrBlank()) {
                            item {
                                Spacer(Modifier.height(4.dp))
                                TvDrawerOption(
                                    if (isSearchingSubtitles) "Searching OpenSubtitles…" else "Search Online Subtitles",
                                    selected = false,
                                ) { onSearchOnlineSubtitles() }
                            }
                            items(onlineSubtitles, key = { "on_${it.id}" }) { cand ->
                                TvDrawerOption(
                                    "${cand.languageName} · ${cand.fileName}",
                                    selected = playback.activeSubtitleId == "online:${cand.id}",
                                ) {
                                    onSelectOnlineSubtitle(cand, snap.positionMs / 1000.0)
                                }
                            }
                        }
                        if (snap.availableAudioTracks.size > 1) {
                            item {
                                Spacer(Modifier.height(8.dp))
                                Text("Audio Track", color = LumaireColors.CinemaAmber, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            }
                            items(snap.availableAudioTracks, key = { "aud_${it.groupIndex}_${it.trackIndex}" }) { aud ->
                                TvDrawerOption(aud.label, selected = aud.selected) {
                                    engine.selectEmbeddedAudioTrack(aud.groupIndex, aud.trackIndex)
                                }
                            }
                        }
                        item {
                            Spacer(Modifier.height(8.dp))
                            Text("Playback Speed", color = LumaireColors.CinemaAmber, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            Spacer(Modifier.height(4.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                listOf(0.75f, 1.0f, 1.25f, 1.5f, 2.0f).forEach { spd ->
                                    TvDrawerOption("${spd}×", selected = abs(currentSpeed - spd) < 0.05f, modifier = Modifier.weight(1f)) {
                                        currentSpeed = spd
                                        engine.setSpeed(spd)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Right-side Episodes Drawer
        if (activeDrawer == TvPlayerDrawer.EPISODES && playback.item is LibrarySeries) {
            val series = playback.item
            val art = artworkMap[series.id]
            Surface(
                color = LumaireColors.CinemaSurface.copy(alpha = 0.98f),
                border = BorderStroke(1.dp, LumaireColors.CinemaBorderStrong),
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .fillMaxHeight()
                    .width(340.dp),
            ) {
                Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                        Text("Episodes", style = MaterialTheme.typography.titleMedium, color = LumaireColors.CinemaInk, modifier = Modifier.weight(1f))
                        TvActionButton(label = "Close") { activeDrawer = TvPlayerDrawer.NONE; poke() }
                    }
                    LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(series.allEpisodes, key = { it.id }) { ep ->
                            val epArt = art?.episodeArtwork(ep.seasonNumber, ep.episodeNumber)
                            val active = ep.id == playback.file.id
                            TvDrawerOption(
                                "${LumaireFormats.formatEpisodeCode(ep.seasonNumber, ep.episodeNumber)} · ${epArt?.title ?: ep.title}",
                                selected = active,
                            ) {
                                saveIfSafe()
                                activeDrawer = TvPlayerDrawer.NONE
                                onPlayNext(ep)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TvDrawerOption(
    label: String,
    selected: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    val bg = when {
        focused -> LumaireColors.CinemaAmber
        selected -> LumaireColors.CinemaAmber.copy(alpha = 0.18f)
        else -> Color.White.copy(alpha = 0.06f)
    }
    val fg = when {
        focused -> LumaireColors.CinemaBlack
        selected -> LumaireColors.CinemaAmber
        else -> LumaireColors.CinemaInk
    }
    Surface(
        color = bg,
        shape = RoundedCornerShape(8.dp),
        modifier = modifier
            .fillMaxWidth()
            .onFocusChanged { focused = it.isFocused || it.hasFocus }
            .clickable(onClick = onClick),
    ) {
        Text(
            text = label,
            color = fg,
            fontSize = 12.sp,
            fontWeight = if (selected || focused) FontWeight.SemiBold else FontWeight.Normal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
        )
    }
}
