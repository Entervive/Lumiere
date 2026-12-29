package pl.entervive.lumaire.core.player

import android.content.Context
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.PlayerView
import android.graphics.Color
import android.util.TypedValue
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import okhttp3.OkHttpClient
import pl.entervive.lumaire.core.model.MediaSegments
import pl.entervive.lumaire.core.model.PlaybackMode
import pl.entervive.lumaire.core.model.SegmentRange
import pl.entervive.lumaire.core.model.SubtitleSidecar
import pl.entervive.lumaire.core.model.SubtitleStyle

data class ActiveSkipPrompt(
    val kind: String, // "intro" | "recap"
    val label: String,
    val targetSec: Double,
)

data class UndoSkipPrompt(
    val label: String,
    val returnSec: Double,
)

data class EmbeddedTextTrack(
    val groupIndex: Int,
    val trackIndex: Int,
    val label: String,
    val language: String?,
)

data class EmbeddedAudioTrack(
    val groupIndex: Int,
    val trackIndex: Int,
    val label: String,
    val language: String?,
    val mimeType: String?,
    val channelCount: Int,
    val selected: Boolean,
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
    val availableAudioTracks: List<EmbeddedAudioTrack> = emptyList(),
    val hasUnsupportedAudio: Boolean = false,
    val hasUnsupportedVideo: Boolean = false,
    val isAuthError: Boolean = false,
    val inCreditsOrEnding: Boolean = false,
    val error: String? = null,
    val ended: Boolean = false,
    val skipPrompt: ActiveSkipPrompt? = null,
    val undoSkipPrompt: UndoSkipPrompt? = null,
    val postCreditsTargetSec: Double? = null,
    val videoFrameRate: Float = 0f,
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
    private val okHttpDataSourceFactory = OkHttpDataSource.Factory(httpClient)
        .setUserAgent("Lumaire-Android/1.0")
    private val dataSourceFactory = DefaultDataSource.Factory(context.applicationContext, okHttpDataSourceFactory)

    private val audioAttributes = AudioAttributes.Builder()
        .setUsage(C.USAGE_MEDIA)
        .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
        .build()

    val exoPlayer: ExoPlayer = ExoPlayer.Builder(context.applicationContext)
        .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory))
        .setAudioAttributes(audioAttributes, /* handleAudioFocus= */ true)
        .setHandleAudioBecomingNoisy(true)
        .build()

    private val _snapshot = MutableStateFlow(PlayerSnapshot())
    val snapshot: StateFlow<PlayerSnapshot> = _snapshot.asStateFlow()

    var onTranscodeSeekRequested: ((Long) -> Unit)? = null

    private var currentSegments: MediaSegments? = null
    private var autoSkipIntro: Boolean = false
    private var autoSkipRecap: Boolean = false
    private val autoSkippedKinds = mutableSetOf<String>()
    private var streamStartOffsetMs: Long = 0L
    private var fallbackDurationMs: Long = 0L
    private var currentPlaybackMode: PlaybackMode = PlaybackMode.DIRECT
    private var lastTracks: Tracks = Tracks.EMPTY
    private var undoExpiresAtMs: Long = 0L

    private fun effectiveDurationMs(): Long {
        val exoDur = exoPlayer.duration
        return when {
            currentPlaybackMode != PlaybackMode.DIRECT && fallbackDurationMs > 0L ->
                maxOf(fallbackDurationMs, if (exoDur > 0L && exoDur != C.TIME_UNSET) streamStartOffsetMs + exoDur else 0L)
            exoDur > 0L && exoDur != C.TIME_UNSET -> exoDur
            else -> fallbackDurationMs
        }
    }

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
            val audioTracks = mutableListOf<EmbeddedAudioTrack>()
            var hasAudioGroup = false
            var hasSelectedAudio = false
            var hasVideoGroup = false
            var hasSelectedVideo = false
            var detectedFrameRate = 0f

            tracks.groups.forEachIndexed { groupIdx, group ->
                when (group.type) {
                    C.TRACK_TYPE_AUDIO -> {
                        hasAudioGroup = true
                        if (group.isSelected) hasSelectedAudio = true
                        for (trackIdx in 0 until group.length) {
                            val format = group.getTrackFormat(trackIdx)
                            val ch = if (format.channelCount > 0) format.channelCount else 2
                            val baseLabel = format.label
                                ?: format.language?.uppercase()
                                ?: "Audio ${audioTracks.size + 1}"
                            val suffix = when {
                                ch >= 8 -> "7.1"
                                ch >= 6 -> "5.1"
                                ch == 2 -> "Stereo"
                                ch == 1 -> "Mono"
                                else -> "${ch}ch"
                            }
                            audioTracks += EmbeddedAudioTrack(
                                groupIndex = groupIdx,
                                trackIndex = trackIdx,
                                label = "$baseLabel ($suffix)",
                                language = format.language,
                                mimeType = format.sampleMimeType,
                                channelCount = ch,
                                selected = group.isTrackSelected(trackIdx),
                            )
                        }
                    }
                    C.TRACK_TYPE_VIDEO -> {
                        hasVideoGroup = true
                        if (group.isSelected) {
                            hasSelectedVideo = true
                            for (trackIdx in 0 until group.length) {
                                if (group.isTrackSelected(trackIdx)) {
                                    val fr = group.getTrackFormat(trackIdx).frameRate
                                    if (fr > 1f) detectedFrameRate = fr
                                }
                            }
                        }
                    }
                    C.TRACK_TYPE_TEXT -> {
                        for (trackIdx in 0 until group.length) {
                            val format = group.getTrackFormat(trackIdx)
                            // Skip external sidecar subtitle we tagged explicitly so embedded list stays clean
                            if (format.id == EXTERNAL_SUB_TRACK_ID) continue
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
                availableAudioTracks = audioTracks,
                hasUnsupportedAudio = hasAudioGroup && !hasSelectedAudio,
                hasUnsupportedVideo = hasVideoGroup && !hasSelectedVideo,
                videoFrameRate = if (detectedFrameRate > 1f) detectedFrameRate else _snapshot.value.videoFrameRate,
            )
        }

        override fun onPlayerError(error: PlaybackException) {
            val cause = error.cause
            val invalidCode = (cause as? HttpDataSource.InvalidResponseCodeException)?.responseCode
            val isAuth = invalidCode == 401
            _snapshot.value = _snapshot.value.copy(
                isBuffering = false,
                isAuthError = isAuth,
                error = if (isAuth) {
                    "Session expired. Reconnecting…"
                } else {
                    "Playback error (${error.errorCodeName}). Try switching to Compatibility Mode."
                },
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
        fallbackDurationMs: Long = 0L,
    ) {
        currentPlaybackMode = playbackMode
        this.fallbackDurationMs = fallbackDurationMs.coerceAtLeast(0L)
        streamStartOffsetMs = (streamOffsetSec * 1000.0).toLong().coerceAtLeast(0L)
        autoSkippedKinds.clear()
        undoExpiresAtMs = 0L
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
                .setId(EXTERNAL_SUB_TRACK_ID)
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
        val initialPosMs = (startPositionSec * 1000.0).toLong().coerceAtLeast(0L)
        if (streamOffsetSec <= 0.5 && startPositionSec > 5.0) {
            exoPlayer.seekTo(initialPosMs)
        }
        exoPlayer.prepare()
        exoPlayer.playWhenReady = true

        _snapshot.value = _snapshot.value.copy(
            isBuffering = true,
            positionMs = if (streamOffsetSec > 0.5) streamStartOffsetMs else initialPosMs,
            durationMs = this.fallbackDurationMs,
            error = null,
            isAuthError = false,
            ended = false,
            inCreditsOrEnding = false,
            hasUnsupportedAudio = false,
            hasUnsupportedVideo = false,
            playbackMode = playbackMode,
            playbackSpeed = speed,
            selectedSubtitleId = subtitle?.id,
            subtitlesEnabled = subtitlesEnabled,
            skipPrompt = null,
            undoSkipPrompt = null,
            postCreditsTargetSec = null,
            videoFrameRate = 0f,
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

    fun selectEmbeddedAudioTrack(groupIndex: Int, trackIndex: Int) {
        val group = lastTracks.groups.getOrNull(groupIndex) ?: return
        exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters.buildUpon()
            .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, false)
            .clearOverridesOfType(C.TRACK_TYPE_AUDIO)
            .addOverride(TrackSelectionOverride(group.mediaTrackGroup, trackIndex))
            .build()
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
        fallbackDurationMs = 0L
        currentPlaybackMode = PlaybackMode.DIRECT
        undoExpiresAtMs = 0L
        _snapshot.value = PlayerSnapshot()
    }

    fun seekBy(deltaMs: Long) {
        val currentAbs = streamStartOffsetMs + exoPlayer.currentPosition.coerceAtLeast(0L)
        val effDur = effectiveDurationMs()
        val raw = (currentAbs + deltaMs).coerceAtLeast(0L)
        val target = if (effDur > 0L) raw.coerceAtMost(effDur) else raw
        seekToAbsoluteMs(target)
    }

    fun seekToAbsoluteMs(positionMs: Long) {
        val effDur = effectiveDurationMs()
        val clampedAbs = if (effDur > 0L) positionMs.coerceIn(0L, effDur) else positionMs.coerceAtLeast(0L)
        val handler = onTranscodeSeekRequested
        if (currentPlaybackMode != PlaybackMode.DIRECT && handler != null) {
            handler(clampedAbs)
            return
        }
        val local = (clampedAbs - streamStartOffsetMs).coerceAtLeast(0L)
        exoPlayer.seekTo(local)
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
        _snapshot.value = _snapshot.value.copy(skipPrompt = null, undoSkipPrompt = null)
    }

    fun undoLastAutoSkip() {
        val undo = _snapshot.value.undoSkipPrompt ?: return
        undoExpiresAtMs = 0L
        _snapshot.value = _snapshot.value.copy(undoSkipPrompt = null)
        seekToAbsoluteMs((undo.returnSec * 1000.0).toLong())
    }

    fun pollPosition() {
        val posMs = streamStartOffsetMs + exoPlayer.currentPosition.coerceAtLeast(0L)
        val durMs = effectiveDurationMs()
        val posSec = posMs / 1000.0
        val durSec = durMs / 1000.0

        val now = System.currentTimeMillis()
        val activeUndo = _snapshot.value.undoSkipPrompt?.takeIf { now < undoExpiresAtMs }

        val prompt = evaluateSkipPrompt(posSec, durSec)
        if (prompt != null) {
            val shouldAuto = (prompt.kind == "intro" && autoSkipIntro) ||
                (prompt.kind == "recap" && autoSkipRecap)
            if (shouldAuto && autoSkippedKinds.add(prompt.kind)) {
                val returnSec = posSec
                val undo = UndoSkipPrompt(
                    label = if (prompt.kind == "recap") "Skipped recap" else "Skipped intro",
                    returnSec = returnSec,
                )
                undoExpiresAtMs = now + 5000L
                seekToAbsoluteMs((prompt.targetSec * 1000.0).toLong())
                _snapshot.value = _snapshot.value.copy(
                    positionMs = (prompt.targetSec * 1000.0).toLong(),
                    durationMs = durMs,
                    skipPrompt = null,
                    undoSkipPrompt = undo,
                )
                return
            }
        }

        val segOutro = currentSegments?.outro
        val inEnding = _snapshot.value.ended ||
            (segOutro != null && posSec >= segOutro.startSec) ||
            (durSec > 120.0 && (durSec - posSec) <= 20.0)
        val postCreditsSec = currentSegments?.postCredits?.startSec?.takeIf {
            inEnding && posSec < it - 1.0
        }

        _snapshot.value = _snapshot.value.copy(
            positionMs = posMs,
            durationMs = durMs,
            isPlaying = exoPlayer.isPlaying,
            skipPrompt = prompt,
            undoSkipPrompt = activeUndo,
            inCreditsOrEnding = inEnding,
            postCreditsTargetSec = postCreditsSec,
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

    companion object {
        const val EXTERNAL_SUB_TRACK_ID = "lumaire:external-sub"

        fun applySubtitleStyle(playerView: PlayerView, style: SubtitleStyle) {
            val view = playerView.subtitleView ?: return
            val fg = try {
                Color.parseColor(style.color)
            } catch (_: Exception) {
                Color.WHITE
            }
            val bg = when (style.bgOpacity) {
                "none" -> Color.TRANSPARENT
                "solid" -> Color.argb(230, 0, 0, 0)
                else -> Color.argb(158, 0, 0, 0)
            }
            val captionStyle = CaptionStyleCompat(
                fg,
                bg,
                Color.TRANSPARENT,
                CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW,
                Color.BLACK,
                null,
            )
            val sizeSp = when (style.size) {
                "sm" -> 15f
                "lg" -> 23f
                "xl" -> 28f
                else -> 19f
            }
            view.setStyle(captionStyle)
            view.setFixedTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
        }
    }
}
