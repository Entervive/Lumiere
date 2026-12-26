package pl.entervive.lumaire.tv.ui

import android.view.KeyEvent
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.ui.PlayerView
import kotlinx.coroutines.delay
import pl.entervive.lumaire.core.design.LumaireColors
import pl.entervive.lumaire.core.model.LibraryEpisode
import pl.entervive.lumaire.core.model.LumaireFormats
import pl.entervive.lumaire.core.model.PlaybackMode
import pl.entervive.lumaire.core.player.LumairePlaybackEngine

/**
 * Fullscreen 10-foot Google TV ExoPlayer screen with D-pad remote controls.
 * Strictly NO casting controls or Google Cast references anywhere.
 */
@Composable
fun TvPlayerScreen(
    playback: ActiveTvPlayback,
    engine: LumairePlaybackEngine,
    nextEpisode: LibraryEpisode?,
    initialPositionSec: Double,
    autoSkipIntro: Boolean,
    autoSkipRecap: Boolean,
    defaultSpeed: Float,
    onSaveProgress: (Double, Double) -> Unit,
    onSwitchMode: (PlaybackMode, Double) -> Unit,
    onPlayNext: (LibraryEpisode) -> Unit,
    onClose: () -> Unit,
) {
    val snap by engine.snapshot.collectAsState()
    var controlsVisible by remember { mutableStateOf(true) }
    var lastInteractionMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val focusRequester = remember { FocusRequester() }
    var triedModes by remember(playback.file.id) { mutableStateOf(emptySet<PlaybackMode>()) }
    var autoCycleEnabled by remember(playback.file.id) { mutableStateOf(true) }

    LaunchedEffect(Unit) {
        focusRequester.requestFocus()
    }

    LaunchedEffect(playback.streamUrl, playback.mode) {
        triedModes = triedModes + playback.mode
        engine.setSegments(playback.segments, autoSkipIntro, autoSkipRecap)
        engine.load(
            streamUrl = playback.streamUrl,
            mimeType = playback.file.mimeType,
            subtitleUrl = playback.subtitleUrl,
            subtitle = if (playback.subtitlesEnabled) playback.file.subtitles.firstOrNull() else null,
            subtitlesEnabled = playback.subtitlesEnabled,
            startPositionSec = initialPositionSec,
            streamOffsetSec = if (playback.mode != PlaybackMode.DIRECT) initialPositionSec else 0.0,
            playbackMode = playback.mode,
            speed = defaultSpeed,
        )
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

    // Auto-fallback when ExoPlayer detects an unsupported audio track in Direct mode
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

    LaunchedEffect(Unit) {
        var tick = 0
        while (true) {
            engine.pollPosition()
            tick += 1
            if (tick % 8 == 0 && engine.snapshot.value.positionMs > 3000L) {
                onSaveProgress(engine.snapshot.value.positionMs / 1000.0, engine.snapshot.value.durationMs / 1000.0)
            }
            if (controlsVisible && engine.snapshot.value.isPlaying && System.currentTimeMillis() - lastInteractionMs > 5000L) {
                controlsVisible = false
            }
            delay(500L)
        }
    }

    fun poke() {
        lastInteractionMs = System.currentTimeMillis()
        controlsVisible = true
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .focusRequester(focusRequester)
            .focusable()
            .onPreviewKeyEvent { evt ->
                if (evt.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                when (evt.nativeKeyEvent.keyCode) {
                    KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_SPACE -> {
                        engine.togglePlayPause()
                        poke()
                        true
                    }
                    KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> {
                        engine.seekBy(-10_000L)
                        poke()
                        true
                    }
                    KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> {
                        engine.seekBy(10_000L)
                        poke()
                        true
                    }
                    KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN -> {
                        poke()
                        false
                    }
                    KeyEvent.KEYCODE_BACK -> {
                        onSaveProgress(snap.positionMs / 1000.0, snap.durationMs / 1000.0)
                        onClose()
                        true
                    }
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> {
                        if (!controlsVisible) {
                            engine.togglePlayPause()
                            poke()
                            true
                        } else {
                            poke()
                            false
                        }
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
                    layoutParams = FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT,
                    )
                }
            },
            modifier = Modifier.fillMaxSize(),
        )

        if (snap.isBuffering) {
            CircularProgressIndicator(color = LumaireColors.CinemaAmber, modifier = Modifier.align(Alignment.Center))
        }

        // D-pad focusable Skip Intro / Recap / Credits button
        snap.skipPrompt?.let { prompt ->
            TvActionButton(
                label = prompt.label,
                primary = true,
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(end = 56.dp, bottom = 148.dp),
                onClick = {
                    engine.skipActivePrompt()
                    poke()
                },
            )
        }

        if (controlsVisible || snap.error != null || snap.ended) {
            // Top title strip (ZERO Cast button)
            Column(
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .fillMaxWidth()
                    .background(Brush.verticalGradient(listOf(Color(0xDD050505), Color.Transparent)))
                    .padding(horizontal = 56.dp, vertical = 32.dp),
            ) {
                Text(playback.item.title, style = MaterialTheme.typography.headlineLarge, color = LumaireColors.CinemaInk)
                playback.episode?.let {
                    Text(
                        "${LumaireFormats.formatEpisodeCode(it.seasonNumber, it.episodeNumber)} · ${it.title}",
                        color = LumaireColors.CinemaAmber,
                        fontSize = 15.sp,
                    )
                }
            }

            // Bottom 10-foot progress & remote actions
            Column(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xEE050505))))
                    .padding(horizontal = 56.dp, vertical = 32.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                snap.error?.let { Text(it, color = LumaireColors.Danger, fontSize = 14.sp) }

                val dur = snap.durationMs.coerceAtLeast(1L)
                val frac = (snap.positionMs.toFloat() / dur.toFloat()).coerceIn(0f, 1f)
                LinearProgressIndicator(
                    progress = { frac },
                    color = LumaireColors.CinemaAmber,
                    trackColor = Color.White.copy(alpha = 0.2f),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(6.dp)
                        .clip(RoundedCornerShape(3.dp)),
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    TvActionButton(
                        label = if (snap.isPlaying) "Pause" else "Play",
                        primary = true,
                        icon = {
                            Icon(
                                imageVector = if (snap.isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                                contentDescription = null,
                                tint = LumaireColors.CinemaBlack,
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
                        fontSize = 14.sp,
                        modifier = Modifier.padding(horizontal = 10.dp),
                    )
                    Spacer(Modifier.weight(1f))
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
                            },
                        )
                    }
                    if (nextEpisode != null) {
                        TvActionButton(
                            label = "Next",
                            icon = { Icon(Icons.Default.SkipNext, null, tint = LumaireColors.CinemaInk) },
                            onClick = { onPlayNext(nextEpisode) },
                        )
                    }
                    TvActionButton(label = "Exit") {
                        onSaveProgress(snap.positionMs / 1000.0, snap.durationMs / 1000.0)
                        onClose()
                    }
                }
            }
        }
    }
}
