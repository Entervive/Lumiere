package pl.entervive.lumaire.cast

import android.content.Context
import android.net.Uri
import com.google.android.gms.cast.MediaInfo
import com.google.android.gms.cast.MediaLoadRequestData
import com.google.android.gms.cast.MediaMetadata
import com.google.android.gms.cast.MediaSeekOptions
import com.google.android.gms.cast.MediaStatus
import com.google.android.gms.cast.MediaTrack
import com.google.android.gms.cast.framework.CastContext
import com.google.android.gms.cast.framework.CastSession
import com.google.android.gms.cast.framework.SessionManagerListener
import com.google.android.gms.cast.framework.media.RemoteMediaClient
import com.google.android.gms.common.images.WebImage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import pl.entervive.lumaire.core.model.LibraryEpisode
import pl.entervive.lumaire.core.model.LibraryItem
import pl.entervive.lumaire.core.model.MediaFile
import pl.entervive.lumaire.core.model.PlaybackMode
import java.util.Locale

@Serializable
private data class CastSubtitleGrant(
    val id: String,
    val name: String,
    val language: String,
    val format: String,
    val url: String,
)

@Serializable
private data class CastGrantResponse(
    val token: String,
    val expiresAt: Long,
    val streamUrl: String,
    val audioRemuxUrl: String,
    val transcodeUrl: String,
    val thumbUrl: String? = null,
    val subtitles: List<CastSubtitleGrant> = emptyList(),
)

/**
 * Manages Google Cast sessions and token-granted media URLs via `/api/cast/token`.
 * Strictly scoped to `:app-mobile` — never included in `:app-tv`.
 */
class MobileCastManager(
    context: Context,
    private val httpClient: OkHttpClient,
    private val baseUrlProvider: () -> String,
) {
    private val json = Json { ignoreUnknownKeys = true }
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()
    private val castScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val castContext: CastContext? = try {
        CastContext.getSharedInstance(context)
    } catch (_: Exception) {
        null
    }

    private val _connectedDeviceName = MutableStateFlow<String?>(null)
    val connectedDeviceName: StateFlow<String?> = _connectedDeviceName.asStateFlow()

    private val _castStatus = MutableStateFlow<String?>(null)
    val castStatus: StateFlow<String?> = _castStatus.asStateFlow()

    private val _isRemotePlaying = MutableStateFlow(false)
    val isRemotePlaying: StateFlow<Boolean> = _isRemotePlaying.asStateFlow()

    private val _isCastingActive = MutableStateFlow(false)
    val isCastingActive: StateFlow<Boolean> = _isCastingActive.asStateFlow()

    private val _remotePositionSec = MutableStateFlow(0.0)
    val remotePositionSec: StateFlow<Double> = _remotePositionSec.asStateFlow()

    private val _remoteDurationSec = MutableStateFlow(0.0)
    val remoteDurationSec: StateFlow<Double> = _remoteDurationSec.asStateFlow()

    private var activeCastToken: String? = null
    private var activeServerOffsetSec: Double = 0.0
    private var attachedClient: RemoteMediaClient? = null

    private val remoteClientCallback = object : RemoteMediaClient.Callback() {
        override fun onStatusUpdated() {
            syncRemoteState()
        }

        override fun onMetadataUpdated() {
            syncRemoteState()
        }
    }

    private val sessionListener = object : SessionManagerListener<CastSession> {
        override fun onSessionStarting(session: CastSession) {}
        override fun onSessionStarted(session: CastSession, sessionId: String) {
            _connectedDeviceName.value = session.castDevice?.friendlyName ?: "TV"
            attachRemoteClient(session.remoteMediaClient)
        }
        override fun onSessionStartFailed(session: CastSession, error: Int) {
            _castStatus.value = "Could not connect to Chromecast."
        }
        override fun onSessionEnding(session: CastSession) {}
        override fun onSessionEnded(session: CastSession, error: Int) {
            detachRemoteClient()
            _connectedDeviceName.value = null
            _isRemotePlaying.value = false
            _isCastingActive.value = false
            _remotePositionSec.value = 0.0
            _remoteDurationSec.value = 0.0
            activeServerOffsetSec = 0.0
            revokeActiveToken()
        }
        override fun onSessionResuming(session: CastSession, sessionId: String) {}
        override fun onSessionResumed(session: CastSession, wasSuspended: Boolean) {
            _connectedDeviceName.value = session.castDevice?.friendlyName ?: "TV"
            attachRemoteClient(session.remoteMediaClient)
        }
        override fun onSessionResumeFailed(session: CastSession, error: Int) {}
        override fun onSessionSuspended(session: CastSession, reason: Int) {}
    }

    init {
        castContext?.sessionManager?.addSessionManagerListener(sessionListener, CastSession::class.java)
        val current = castContext?.sessionManager?.currentCastSession
        _connectedDeviceName.value = current?.castDevice?.friendlyName
        attachRemoteClient(current?.remoteMediaClient)
    }

    private fun attachRemoteClient(client: RemoteMediaClient?) {
        if (attachedClient === client) return
        attachedClient?.unregisterCallback(remoteClientCallback)
        attachedClient = client
        client?.registerCallback(remoteClientCallback)
        syncRemoteState()
    }

    private fun detachRemoteClient() {
        attachedClient?.unregisterCallback(remoteClientCallback)
        attachedClient = null
    }

    private fun syncRemoteState() {
        val client = castContext?.sessionManager?.currentCastSession?.remoteMediaClient ?: run {
            _isRemotePlaying.value = false
            return
        }
        val state = client.playerState
        _isRemotePlaying.value = state == MediaStatus.PLAYER_STATE_PLAYING || state == MediaStatus.PLAYER_STATE_BUFFERING
        if (state == MediaStatus.PLAYER_STATE_IDLE && client.idleReason == MediaStatus.IDLE_REASON_FINISHED) {
            _isCastingActive.value = false
        }
        val durMs = client.streamDuration
        if (durMs > 0L) {
            _remoteDurationSec.value = maxOf(_remoteDurationSec.value, (durMs / 1000.0) + activeServerOffsetSec)
        }
        val posMs = client.approximateStreamPosition
        if (posMs >= 0L) {
            _remotePositionSec.value = activeServerOffsetSec + (posMs / 1000.0)
        }
    }

    fun pollRemoteStatus() {
        syncRemoteState()
    }

    suspend fun castMedia(
        mediaSessionId: String,
        item: LibraryItem,
        file: MediaFile,
        episode: LibraryEpisode?,
        posterUrl: String?,
        positionSec: Double,
        mode: PlaybackMode,
        activeSubtitleId: String? = null,
    ): Boolean {
        val castSession = castContext?.sessionManager?.currentCastSession
        if (castSession == null || !castSession.isConnected) {
            _castStatus.value = "Tap the Cast icon to pick a Chromecast first."
            return false
        }
        attachRemoteClient(castSession.remoteMediaClient)

        val grant = withContext(Dispatchers.IO) {
            val payload = buildJsonObject {
                put("sessionId", mediaSessionId)
                put("fileId", file.id)
                put("title", item.title)
                episode?.let {
                    put("subtitleLabel", "S%02dE%02d · %s".format(it.seasonNumber, it.episodeNumber, it.title))
                }
                put("mimeType", file.mimeType)
                put("hasThumbnail", file.hasThumbnail)
                put(
                    "subtitles",
                    buildJsonArray {
                        file.subtitles.forEach { sub ->
                            add(
                                buildJsonObject {
                                    put("id", sub.id)
                                    put("name", sub.name)
                                    put("language", sub.language)
                                    put("format", sub.format)
                                },
                            )
                        }
                    },
                )
            }
            val base = baseUrlProvider().trimEnd('/')
            val req = Request.Builder()
                .url("$base/api/cast/token")
                .post(payload.toString().toRequestBody(jsonMediaType))
                .build()
            httpClient.newCall(req).execute().use { res ->
                if (!res.isSuccessful) {
                    throw IllegalStateException("Could not prepare Cast stream (${res.code}).")
                }
                json.decodeFromString<CastGrantResponse>(res.body?.string().orEmpty())
            }
        }

        revokeActiveToken()
        activeCastToken = grant.token

        val base = baseUrlProvider().trimEnd('/')
        fun resolve(path: String): String =
            if (path.startsWith("http")) path else "$base$path"

        val useServerSeek = mode != PlaybackMode.DIRECT && positionSec > 0.25
        val seekSec = if (useServerSeek) positionSec else 0.0
        activeServerOffsetSec = seekSec

        val rawStreamUrl = when (mode) {
            PlaybackMode.DIRECT -> resolve(grant.streamUrl)
            PlaybackMode.AUDIO_REMUX -> resolve(grant.audioRemuxUrl)
            PlaybackMode.TRANSCODE -> resolve(grant.transcodeUrl)
        }
        val streamUrl = if (useServerSeek) {
            appendQueryParam(rawStreamUrl, "start", "%.2f".format(Locale.US, seekSec))
        } else {
            rawStreamUrl
        }

        val metadata = MediaMetadata(MediaMetadata.MEDIA_TYPE_MOVIE).apply {
            putString(MediaMetadata.KEY_TITLE, item.title)
            episode?.let {
                putString(MediaMetadata.KEY_SUBTITLE, "S%02dE%02d · %s".format(it.seasonNumber, it.episodeNumber, it.title))
            }
            val art = posterUrl ?: grant.thumbUrl?.let { resolve(it) }
            if (!art.isNullOrBlank()) {
                addImage(WebImage(Uri.parse(art)))
            }
        }

        val tracks = grant.subtitles.mapIndexed { idx, sub ->
            val rawSubUrl = resolve(sub.url)
            val subUrl = if (useServerSeek) {
                appendQueryParam(rawSubUrl, "offset", "%.2f".format(Locale.US, seekSec))
            } else {
                rawSubUrl
            }
            MediaTrack.Builder(idx + 1L, MediaTrack.TYPE_TEXT)
                .setSubtype(MediaTrack.SUBTYPE_SUBTITLES)
                .setContentId(subUrl)
                .setContentType("text/vtt")
                .setName(sub.language)
                .setLanguage(toBcp47Lang(sub.language))
                .build()
        }
        val activeTrackIdx = activeSubtitleId?.let { target ->
            grant.subtitles.indexOfFirst { it.id == target }.takeIf { it >= 0 }
        }

        val contentType = when {
            mode != PlaybackMode.DIRECT -> "video/mp4"
            file.mimeType.startsWith("video/") -> file.mimeType
            else -> "video/mp4"
        }

        val mediaInfo = MediaInfo.Builder(streamUrl)
            .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED)
            .setContentType(contentType)
            .setMetadata(metadata)
            .setMediaTracks(tracks)
            .build()

        val loadBuilder = MediaLoadRequestData.Builder()
            .setMediaInfo(mediaInfo)
            .setAutoplay(true)
            .setCurrentTime(if (mode != PlaybackMode.DIRECT) 0L else (positionSec * 1000.0).toLong().coerceAtLeast(0L))
        if (activeTrackIdx != null) {
            loadBuilder.setActiveTrackIds(longArrayOf(activeTrackIdx + 1L))
        }

        val remoteClient = castSession.remoteMediaClient ?: run {
            _castStatus.value = "Chromecast media controller unavailable."
            return false
        }
        val deviceName = castSession.castDevice?.friendlyName ?: "TV"
        _remotePositionSec.value = positionSec
        _remoteDurationSec.value = if (file.durationMs > 0L) file.durationMs / 1000.0 else 0.0
        _isCastingActive.value = true
        _isRemotePlaying.value = true

        remoteClient.load(loadBuilder.build()).setResultCallback { result ->
            if (!result.status.isSuccess) {
                _isCastingActive.value = false
                _isRemotePlaying.value = false
                _castStatus.value = "Cast playback failed (${result.status.statusCode})."
            } else {
                _castStatus.value = "Casting to $deviceName"
            }
        }
        return true
    }

    fun togglePlayPause() {
        val client = castContext?.sessionManager?.currentCastSession?.remoteMediaClient ?: return
        if (client.isPlaying) {
            client.pause()
            _isRemotePlaying.value = false
        } else {
            client.play()
            _isRemotePlaying.value = true
        }
    }

    fun seekBy(deltaMs: Long) {
        val client = castContext?.sessionManager?.currentCastSession?.remoteMediaClient ?: return
        val targetLocal = (client.approximateStreamPosition + deltaMs).coerceAtLeast(0L)
        client.seek(MediaSeekOptions.Builder().setPosition(targetLocal).build())
        _remotePositionSec.value = activeServerOffsetSec + (targetLocal / 1000.0)
    }

    fun stopCasting() {
        val sessionManager = castContext?.sessionManager
        sessionManager?.currentCastSession?.remoteMediaClient?.stop()
        sessionManager?.endCurrentSession(true)
        _isCastingActive.value = false
        _isRemotePlaying.value = false
        activeServerOffsetSec = 0.0
        revokeActiveToken()
    }

    fun revokeActiveToken() {
        val token = activeCastToken ?: return
        activeCastToken = null
        val base = baseUrlProvider().trimEnd('/')
        castScope.launch {
            try {
                val req = Request.Builder()
                    .url("$base/api/cast/token/$token")
                    .delete()
                    .build()
                httpClient.newCall(req).execute().close()
            } catch (_: Exception) {
            }
        }
    }

    fun clearStatus() {
        _castStatus.value = null
    }

    fun release() {
        detachRemoteClient()
        castContext?.sessionManager?.removeSessionManagerListener(sessionListener, CastSession::class.java)
        castScope.cancel()
    }

    private fun appendQueryParam(url: String, key: String, value: String): String =
        Uri.parse(url).buildUpon().appendQueryParameter(key, value).build().toString()

    private fun toBcp47Lang(raw: String): String {
        val lower = raw.trim().lowercase(Locale.ROOT)
        return when {
            lower.startsWith("en") || lower.contains("english") || lower == "eng" -> "en"
            lower.startsWith("pl") || lower.contains("polish") || lower.contains("polsk") || lower == "pol" -> "pl"
            lower.startsWith("es") || lower.contains("spanish") || lower == "spa" -> "es"
            lower.startsWith("de") || lower.contains("german") || lower == "deu" || lower == "ger" -> "de"
            lower.startsWith("fr") || lower.contains("french") || lower == "fra" || lower == "fre" -> "fr"
            lower.startsWith("it") || lower.contains("italian") || lower == "ita" -> "it"
            lower.startsWith("pt") || lower.contains("portuguese") || lower == "por" -> "pt"
            lower.startsWith("nl") || lower.contains("dutch") || lower == "nld" || lower == "dut" -> "nl"
            lower.startsWith("sv") || lower.contains("swedish") || lower == "swe" -> "sv"
            lower.startsWith("cs") || lower.contains("czech") || lower == "ces" || lower == "cze" -> "cs"
            lower.startsWith("hu") || lower.contains("hungarian") || lower == "hun" -> "hu"
            lower.startsWith("uk") || lower.contains("ukrain") || lower == "ukr" -> "uk"
            lower.startsWith("ru") || lower.contains("russian") || lower == "rus" -> "ru"
            lower.startsWith("ja") || lower.contains("japanese") || lower == "jpn" -> "ja"
            lower.startsWith("ko") || lower.contains("korean") || lower == "kor" -> "ko"
            lower.startsWith("zh") || lower.contains("chinese") || lower == "zho" || lower == "chi" -> "zh"
            lower.startsWith("tr") || lower.contains("turkish") || lower == "tur" -> "tr"
            lower.startsWith("ar") || lower.contains("arabic") || lower == "ara" -> "ar"
            lower.startsWith("hi") || lower.contains("hindi") || lower == "hin" -> "hi"
            Regex("^[a-z]{2}(-[a-z0-9]{2,4})?$").matches(lower) -> lower
            lower.length >= 2 && lower.take(2).all { it in 'a'..'z' } -> lower.take(2)
            else -> "en"
        }
    }
}
