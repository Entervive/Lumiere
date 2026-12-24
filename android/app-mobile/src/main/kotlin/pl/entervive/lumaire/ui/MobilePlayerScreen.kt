package pl.entervive.lumaire.ui

import android.app.Activity
import android.content.pm.ActivityInfo
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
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
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.ui.PlayerView
import androidx.mediarouter.app.MediaRouteButton
import com.google.android.gms.cast.framework.CastButtonFactory
import kotlinx.coroutines.delay
import pl.entervive.lumaire.core.design.LumaireColors
import pl.entervive.lumaire.core.model.LibraryEpisode
import pl.entervive.lumaire.core.model.LumaireFormats
import pl.entervive.lumaire.core.model.PlaybackMode
import pl.entervive.lumaire.core.player.LumairePlaybackEngine

@Composable
fun MobilePlayerScreen(
    playback: ActiveMobilePlayback,
    engine: LumairePlaybackEngine,
    connectedCastDevice: String?,
    nextEpisode: LibraryEpisode?,
    initialPositionSec: Double,
    autoSkipIntro: Boolean,
    autoSkipRecap: Boolean,
    defaultSpeed: Float,
    onSaveProgress: (posSec: Double, durSec: Double) -> Unit,
    onSwitchMode: (PlaybackMode, Double) -> Unit,
    onCast: (Double) -> Unit,
    onPlayNext: (LibraryEpisode) -> Unit,
    onClose: () -> Unit,
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val snap by engine.snapshot.collectAsState()
    var controlsVisible by remember { mutableStateOf(true) }

    DisposableEffect(activity) {
        val prev = activity?.requestedOrientation ?: ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        onDispose {
            activity?.requestedOrientation = prev
        }
    }

    LaunchedEffect(playback.streamUrl, playback.mode) {
        engine.setSegments(playback.segments, autoSkipIntro, autoSkipRecap)
        engine.load(
            streamUrl = playback.streamUrl,
            mimeType = playback.file.mimeType,
            subtitleUrl = playback.subtitleUrl,
            subtitle = playback.file.subtitles.firstOrNull(),
            startPositionSec = initialPositionSec,
            streamOffsetSec = if (playback.mode != PlaybackMode.DIRECT) initialPositionSec else 0.0,
            playbackMode = playback.mode,
            speed = defaultSpeed,
        )
    }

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
            delay(500L)
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .clickable { controlsVisible = !controlsVisible },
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
            CircularProgressIndicator(
                color = LumaireColors.CinemaAmber,
                modifier = Modifier.align(Alignment.Center),
            )
        }

        // Skip Intro / Recap / Credits floating button
        snap.skipPrompt?.let { prompt ->
            Button(
                onClick = { engine.skipActivePrompt() },
                colors = ButtonDefaults.buttonColors(
                    containerColor = LumaireColors.CinemaAmber,
                    contentColor = LumaireColors.CinemaBlack,
                ),
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(end = 24.dp, bottom = 92.dp),
            ) {
                Text(prompt.label, fontWeight = FontWeight.SemiBold)
            }
        }

        if (controlsVisible || snap.error != null || snap.ended) {
            // Top bar with Back + Title + Google Cast button (mobile app ONLY)
            Row(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .fillMaxWidth()
                    .background(Brush.verticalGradient(listOf(Color(0xCC050505), Color.Transparent)))
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onClick = {
                    onSaveProgress(snap.positionMs / 1000.0, snap.durationMs / 1000.0)
                    onClose()
                }) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, "Close", tint = LumaireColors.CinemaInk)
                }
                Column(Modifier.weight(1f)) {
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
                horizontalArrangement = Arrangement.spacedBy(24.dp),
            ) {
                IconButton(onClick = { engine.seekBy(-10_000L) }) {
                    Icon(Icons.Default.Replay10, "Back 10s", tint = LumaireColors.CinemaInk, modifier = Modifier.size(36.dp))
                }
                IconButton(
                    onClick = { engine.togglePlayPause() },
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
                IconButton(onClick = { engine.seekBy(10_000L) }) {
                    Icon(Icons.Default.Forward10, "Forward 10s", tint = LumaireColors.CinemaInk, modifier = Modifier.size(36.dp))
                }
            }

            // Bottom scrubber + compatibility mode + speed + next episode
            Column(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xDD050505))))
                    .padding(horizontal = 20.dp, vertical = 14.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                snap.error?.let { err ->
                    Text(err, color = LumaireColors.Danger, fontSize = 12.sp)
                }
                val dur = snap.durationMs.coerceAtLeast(1L).toFloat()
                Slider(
                    value = snap.positionMs.coerceIn(0L, dur.toLong()).toFloat(),
                    onValueChange = { engine.seekToAbsoluteMs(it.toLong()) },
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
                                .clickable { onSwitchMode(mode, snap.positionMs / 1000.0) }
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
                                val nextIdx = (speeds.indexOf(snap.playbackSpeed) + 1) % speeds.size
                                engine.setSpeed(speeds[nextIdx])
                            }
                            .padding(horizontal = 6.dp, vertical = 4.dp),
                    )
                    if (nextEpisode != null) {
                        IconButton(onClick = { onPlayNext(nextEpisode) }) {
                            Icon(Icons.Default.SkipNext, "Next Episode", tint = LumaireColors.CinemaAmber)
                        }
                    }
                }
            }
        }
    }
}
