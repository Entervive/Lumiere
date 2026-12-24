package pl.entervive.lumaire.core.player

import android.content.Context
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import okhttp3.OkHttpClient
import pl.entervive.lumaire.core.model.MediaSegments
import pl.entervive.lumaire.core.model.PlaybackMode
import pl.entervive.lumaire.core.model.SegmentRange
import pl.entervive.lumaire.core.model.SubtitleSidecar

data class ActiveSkipPrompt(
    val kind: String, // "intro" | "recap" | "outro"
    val label: String,
    val targetSec: Double,
)

data class PlayerSnapshot(
    val isPlaying: Boolean = false,
    val isBuffering: Boolean = true,
    val positionMs: Long = 0L,
    val durationMs: Long = 0L,
    val playbackSpeed: Float = 1.0f,
    val playbackMode: PlaybackMode = PlaybackMode.DIRECT,
    val selectedSubtitleId: String? = null,
    val error: String? = null,
    val ended: Boolean = false,
    val skipPrompt: ActiveSkipPrompt? = null,
)

/**
 * Shared Media3 ExoPlayer controller used by both Mobile and Google TV apps.
 * Intentionally has ZERO Google Cast dependencies so `:app-tv` never links Cast.
 */
@OptIn(UnstableApi::class)
class LumairePlaybackEngine(
    context: Context,
    httpClient: OkHttpClient,
) {
    private val dataSourceFactory = OkHttpDataSource.Factory(httpClient)
        .setUserAgent("Lumaire-Android/1.0")

    val exoPlayer: ExoPlayer = ExoPlayer.Builder(context.applicationContext)
        .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory))
        .build()

    private val _snapshot = MutableStateFlow(PlayerSnapshot())
    val snapshot: StateFlow<PlayerSnapshot> = _snapshot.asStateFlow()

    private var currentSegments: MediaSegments? = null
    private var autoSkipIntro: Boolean = false
    private var autoSkipRecap: Boolean = false
    private val autoSkippedKinds = mutableSetOf<String>()
    private var streamStartOffsetMs: Long = 0L

    private val listener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            _snapshot.value = _snapshot.value.copy(isPlaying = isPlaying)
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            _snapshot.value = _snapshot.value.copy(
                isBuffering = playbackState == Player.STATE_BUFFERING,
                ended = playbackState == Player.STATE_ENDED,
            )
        }

        override fun onPlayerError(error: PlaybackException) {
            _snapshot.value = _snapshot.value.copy(
                isBuffering = false,
                error = "Playback error (${error.errorCodeName}). Try switching to Compatibility Mode.",
            )
        }
    }

    init {
        exoPlayer.addListener(listener)
    }

    fun load(
        streamUrl: String,
        mimeType: String? = null,
        subtitleUrl: String? = null,
        subtitle: SubtitleSidecar? = null,
        startPositionSec: Double = 0.0,
        streamOffsetSec: Double = 0.0,
        playbackMode: PlaybackMode = PlaybackMode.DIRECT,
        speed: Float = 1.0f,
    ) {
        streamStartOffsetMs = (streamOffsetSec * 1000.0).toLong().coerceAtLeast(0L)
        val itemBuilder = MediaItem.Builder().setUri(Uri.parse(streamUrl))
        if (streamUrl.contains(".m3u8", ignoreCase = true)) {
            itemBuilder.setMimeType(MimeTypes.APPLICATION_M3U8)
        } else if (!mimeType.isNullOrBlank()) {
            itemBuilder.setMimeType(mimeType)
        }

        if (!subtitleUrl.isNullOrBlank() && subtitle != null) {
            val subConfig = MediaItem.SubtitleConfiguration.Builder(Uri.parse(subtitleUrl))
                .setMimeType(MimeTypes.TEXT_VTT)
                .setLanguage(subtitle.language.take(12))
                .setLabel(subtitle.language)
                .setSelectionFlags(C.SELECTION_FLAG_DEFAULT)
                .build()
            itemBuilder.setSubtitleConfigurations(listOf(subConfig))
        }

        exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters.buildUpon()
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, subtitleUrl.isNullOrBlank())
            .build()

        exoPlayer.setMediaItem(itemBuilder.build())
        exoPlayer.setPlaybackSpeed(speed.coerceIn(0.5f, 2.0f))
        if (streamOffsetSec <= 0.5 && startPositionSec > 5.0) {
            exoPlayer.seekTo((startPositionSec * 1000.0).toLong())
        }
        exoPlayer.prepare()
        exoPlayer.playWhenReady = true

        _snapshot.value = _snapshot.value.copy(
            isBuffering = true,
            error = null,
            ended = false,
            playbackMode = playbackMode,
            playbackSpeed = speed,
            selectedSubtitleId = subtitle?.id,
        )
    }

    fun setSegments(
        segments: MediaSegments?,
        autoSkipIntro: Boolean,
        autoSkipRecap: Boolean,
    ) {
        this.currentSegments = segments
        this.autoSkipIntro = autoSkipIntro
        this.autoSkipRecap = autoSkipRecap
        autoSkippedKinds.clear()
    }

    fun togglePlayPause() {
        if (exoPlayer.isPlaying) exoPlayer.pause() else exoPlayer.play()
    }

    fun seekBy(deltaMs: Long) {
        val target = (exoPlayer.currentPosition + deltaMs).coerceIn(0L, exoPlayer.duration.coerceAtLeast(0L))
        exoPlayer.seekTo(target)
        pollPosition()
    }

    fun seekToAbsoluteMs(positionMs: Long) {
        val local = (positionMs - streamStartOffsetMs).coerceAtLeast(0L)
        val clamped = if (exoPlayer.duration > 0L) local.coerceAtMost(exoPlayer.duration) else local
        exoPlayer.seekTo(clamped)
        pollPosition()
    }

    fun setSpeed(speed: Float) {
        val clamped = speed.coerceIn(0.5f, 2.0f)
        exoPlayer.setPlaybackSpeed(clamped)
        _snapshot.value = _snapshot.value.copy(playbackSpeed = clamped)
    }

    fun skipActivePrompt() {
        val prompt = _snapshot.value.skipPrompt ?: return
        seekToAbsoluteMs((prompt.targetSec * 1000.0).toLong())
        autoSkippedKinds.add(prompt.kind)
        _snapshot.value = _snapshot.value.copy(skipPrompt = null)
    }

    fun pollPosition() {
        val posMs = streamStartOffsetMs + exoPlayer.currentPosition.coerceAtLeast(0L)
        val durMs = exoPlayer.duration.coerceAtLeast(0L)
        val posSec = posMs / 1000.0
        val durSec = durMs / 1000.0

        val prompt = evaluateSkipPrompt(posSec, durSec)
        if (prompt != null) {
            val shouldAuto = (prompt.kind == "intro" && autoSkipIntro) ||
                (prompt.kind == "recap" && autoSkipRecap)
            if (shouldAuto && autoSkippedKinds.add(prompt.kind)) {
                seekToAbsoluteMs((prompt.targetSec * 1000.0).toLong())
                _snapshot.value = _snapshot.value.copy(
                    positionMs = (prompt.targetSec * 1000.0).toLong(),
                    durationMs = durMs,
                    skipPrompt = null,
                )
                return
            }
        }

        _snapshot.value = _snapshot.value.copy(
            positionMs = posMs,
            durationMs = durMs,
            isPlaying = exoPlayer.isPlaying,
            skipPrompt = prompt,
        )
    }

    private fun evaluateSkipPrompt(posSec: Double, durSec: Double): ActiveSkipPrompt? {
        val seg = currentSegments ?: return null
        fun matches(range: SegmentRange?): Boolean {
            if (range == null) return false
            val end = range.endSec ?: durSec
            return end > range.startSec + 1.0 && posSec >= range.startSec && posSec < end - 1.0
        }
        if (matches(seg.recap) && "recap" !in autoSkippedKinds) {
            return ActiveSkipPrompt("recap", "Skip Recap", seg.recap!!.endSec ?: posSec + 30.0)
        }
        if (matches(seg.intro) && "intro" !in autoSkippedKinds) {
            return ActiveSkipPrompt("intro", "Skip Intro", seg.intro!!.endSec ?: posSec + 85.0)
        }
        if (matches(seg.outro) && "outro" !in autoSkippedKinds) {
            val end = seg.outro!!.endSec ?: durSec
            return ActiveSkipPrompt("outro", "Skip Credits", end)
        }
        return null
    }

    fun release() {
        exoPlayer.removeListener(listener)
        exoPlayer.release()
    }
}
