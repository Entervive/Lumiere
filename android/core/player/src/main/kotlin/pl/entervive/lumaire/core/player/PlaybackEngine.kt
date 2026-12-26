package pl.entervive.lumaire.core.player

import android.content.Context
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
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
    val kind: String, // "intro" | "recap"
    val label: String,
    val targetSec: Double,
)

data class EmbeddedTextTrack(
    val groupIndex: Int,
    val trackIndex: Int,
    val label: String,
    val language: String?,
)

data class PlayerSnapshot(
    val isPlaying: Boolean = false,
    val isBuffering: Boolean = true,
    val positionMs: Long = 0L,
    val durationMs: Long = 0L,
    val playbackSpeed: Float = 1.0f,
    val playbackMode: PlaybackMode = PlaybackMode.DIRECT,
    val selectedSubtitleId: String? = null,
    val subtitlesEnabled: Boolean = false,
    val availableTextTracks: List<EmbeddedTextTrack> = emptyList(),
    val hasUnsupportedAudio: Boolean = false,
    val inCreditsOrEnding: Boolean = false,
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
    private var lastTracks: Tracks = Tracks.EMPTY

    private val listener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            _snapshot.value = _snapshot.value.copy(isPlaying = isPlaying)
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            val isEnded = playbackState == Player.STATE_ENDED
            _snapshot.value = _snapshot.value.copy(
                isBuffering = playbackState == Player.STATE_BUFFERING,
                ended = isEnded,
                inCreditsOrEnding = if (isEnded) true else _snapshot.value.inCreditsOrEnding,
            )
        }

        override fun onTracksChanged(tracks: Tracks) {
            lastTracks = tracks
            val textTracks = mutableListOf<EmbeddedTextTrack>()
            var hasAudioGroup = false
            var hasSelectedAudio = false

            tracks.groups.forEachIndexed { groupIdx, group ->
                when (group.type) {
                    C.TRACK_TYPE_AUDIO -> {
                        hasAudioGroup = true
                        if (group.isSelected) hasSelectedAudio = true
                    }
                    C.TRACK_TYPE_TEXT -> {
                        for (trackIdx in 0 until group.length) {
                            val format = group.getTrackFormat(trackIdx)
                            val label = format.label
                                ?: format.language?.uppercase()
                                ?: "Subtitle ${textTracks.size + 1}"
                            textTracks += EmbeddedTextTrack(
                                groupIndex = groupIdx,
                                trackIndex = trackIdx,
                                label = label,
                                language = format.language,
                            )
                        }
                    }
                }
            }

            _snapshot.value = _snapshot.value.copy(
                availableTextTracks = textTracks,
                hasUnsupportedAudio = hasAudioGroup && !hasSelectedAudio,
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
        subtitlesEnabled: Boolean = false,
        startPositionSec: Double = 0.0,
        streamOffsetSec: Double = 0.0,
        playbackMode: PlaybackMode = PlaybackMode.DIRECT,
        speed: Float = 1.0f,
    ) {
        streamStartOffsetMs = (streamOffsetSec * 1000.0).toLong().coerceAtLeast(0L)
        autoSkippedKinds.clear()
        val itemBuilder = MediaItem.Builder().setUri(Uri.parse(streamUrl))
        val isMediaMime = !mimeType.isNullOrBlank() && (
            mimeType.startsWith("video/", ignoreCase = true) ||
                mimeType.startsWith("audio/", ignoreCase = true)
            )
        if (streamUrl.contains(".m3u8", ignoreCase = true)) {
            itemBuilder.setMimeType(MimeTypes.APPLICATION_M3U8)
        } else if (isMediaMime && playbackMode == PlaybackMode.DIRECT) {
            itemBuilder.setMimeType(mimeType)
        } else if (playbackMode != PlaybackMode.DIRECT) {
            itemBuilder.setMimeType(MimeTypes.VIDEO_MP4)
        }

        if (!subtitleUrl.isNullOrBlank()) {
            val subLabel = subtitle?.language ?: "Subtitles"
            val subConfig = MediaItem.SubtitleConfiguration.Builder(Uri.parse(subtitleUrl))
                .setMimeType(MimeTypes.TEXT_VTT)
                .setLanguage(subLabel.take(12))
                .setLabel(subLabel)
                .setSelectionFlags(C.SELECTION_FLAG_DEFAULT)
                .build()
            itemBuilder.setSubtitleConfigurations(listOf(subConfig))
        }

        // Only disable text tracks when the user explicitly turns subtitles off so embedded MKV/MP4 subs remain available
        exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters.buildUpon()
            .clearOverridesOfType(C.TRACK_TYPE_TEXT)
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, !subtitlesEnabled)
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
            inCreditsOrEnding = false,
            hasUnsupportedAudio = false,
            playbackMode = playbackMode,
            playbackSpeed = speed,
            selectedSubtitleId = subtitle?.id,
            subtitlesEnabled = subtitlesEnabled,
            skipPrompt = null,
        )
    }

    fun setSubtitlesEnabled(enabled: Boolean) {
        exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters.buildUpon()
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, !enabled)
            .build()
        _snapshot.value = _snapshot.value.copy(
            subtitlesEnabled = enabled,
            selectedSubtitleId = if (!enabled) null else _snapshot.value.selectedSubtitleId,
        )
    }

    fun selectEmbeddedTextTrack(groupIndex: Int, trackIndex: Int) {
        val group = lastTracks.groups.getOrNull(groupIndex) ?: return
        exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters.buildUpon()
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
            .clearOverridesOfType(C.TRACK_TYPE_TEXT)
            .addOverride(TrackSelectionOverride(group.mediaTrackGroup, trackIndex))
            .build()
        _snapshot.value = _snapshot.value.copy(
            subtitlesEnabled = true,
            selectedSubtitleId = "embedded:$groupIndex:$trackIndex",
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

    fun pause() {
        exoPlayer.pause()
    }

    fun stopAndClear() {
        exoPlayer.playWhenReady = false
        exoPlayer.stop()
        exoPlayer.clearMediaItems()
        lastTracks = Tracks.EMPTY
        currentSegments = null
        autoSkippedKinds.clear()
        streamStartOffsetMs = 0L
        _snapshot.value = PlayerSnapshot()
    }

    fun seekBy(deltaMs: Long) {
        val raw = (exoPlayer.currentPosition + deltaMs).coerceAtLeast(0L)
        val dur = exoPlayer.duration
        val target = if (dur > 0L) raw.coerceAtMost(dur) else raw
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

        val segOutro = currentSegments?.outro
        val inEnding = _snapshot.value.ended ||
            (segOutro != null && posSec >= segOutro.startSec) ||
            (durSec > 120.0 && (durSec - posSec) <= 20.0)

        _snapshot.value = _snapshot.value.copy(
            positionMs = posMs,
            durationMs = durMs,
            isPlaying = exoPlayer.isPlaying,
            skipPrompt = prompt,
            inCreditsOrEnding = inEnding,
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
        return null
    }

    fun release() {
        exoPlayer.removeListener(listener)
        exoPlayer.release()
    }
}
