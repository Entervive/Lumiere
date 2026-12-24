package pl.entervive.lumaire.cast

import android.content.Context
import android.net.Uri
import com.google.android.gms.cast.MediaInfo
import com.google.android.gms.cast.MediaLoadRequestData
import com.google.android.gms.cast.MediaMetadata
import com.google.android.gms.cast.MediaTrack
import com.google.android.gms.cast.framework.CastContext
import com.google.android.gms.cast.framework.CastSession
import com.google.android.gms.cast.framework.SessionManagerListener
import com.google.android.gms.common.images.WebImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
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
    private val castContext: CastContext? = try {
        CastContext.getSharedInstance(context)
    } catch (_: Exception) {
        null
    }

    private val _connectedDeviceName = MutableStateFlow<String?>(null)
    val connectedDeviceName: StateFlow<String?> = _connectedDeviceName.asStateFlow()

    private val _castStatus = MutableStateFlow<String?>(null)
    val castStatus: StateFlow<String?> = _castStatus.asStateFlow()

    private var activeCastToken: String? = null

    private val sessionListener = object : SessionManagerListener<CastSession> {
        override fun onSessionStarting(session: CastSession) {}
        override fun onSessionStarted(session: CastSession, sessionId: String) {
            _connectedDeviceName.value = session.castDevice?.friendlyName ?: "TV"
        }
        override fun onSessionStartFailed(session: CastSession, error: Int) {
            _castStatus.value = "Could not connect to Chromecast."
        }
        override fun onSessionEnding(session: CastSession) {}
        override fun onSessionEnded(session: CastSession, error: Int) {
            _connectedDeviceName.value = null
            revokeActiveToken()
        }
        override fun onSessionResuming(session: CastSession, sessionId: String) {}
        override fun onSessionResumed(session: CastSession, wasSuspended: Boolean) {
            _connectedDeviceName.value = session.castDevice?.friendlyName ?: "TV"
        }
        override fun onSessionResumeFailed(session: CastSession, error: Int) {}
        override fun onSessionSuspended(session: CastSession, reason: Int) {}
    }

    init {
        castContext?.sessionManager?.addSessionManagerListener(sessionListener, CastSession::class.java)
        _connectedDeviceName.value = castContext?.sessionManager?.currentCastSession?.castDevice?.friendlyName
    }

    suspend fun castMedia(
        mediaSessionId: String,
        item: LibraryItem,
        file: MediaFile,
        episode: LibraryEpisode?,
        posterUrl: String?,
        positionSec: Double,
        mode: PlaybackMode,
    ): Boolean {
        val castSession = castContext?.sessionManager?.currentCastSession
        if (castSession == null || !castSession.isConnected) {
            _castStatus.value = "Tap the Cast icon to pick a Chromecast first."
            return false
        }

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

        val streamUrl = when (mode) {
            PlaybackMode.DIRECT -> resolve(grant.streamUrl)
            PlaybackMode.AUDIO_REMUX -> resolve(grant.audioRemuxUrl)
            PlaybackMode.TRANSCODE -> resolve(grant.transcodeUrl)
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
            MediaTrack.Builder(idx + 1L, MediaTrack.TYPE_TEXT)
                .setSubtype(MediaTrack.SUBTYPE_SUBTITLES)
                .setContentId(resolve(sub.url))
                .setContentType("text/vtt")
                .setName(sub.language)
                .setLanguage(sub.language.take(2).lowercase())
                .build()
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

        val loadRequest = MediaLoadRequestData.Builder()
            .setMediaInfo(mediaInfo)
            .setAutoplay(true)
            .setCurrentTime((positionSec * 1000.0).toLong().coerceAtLeast(0L))
            .build()

        castSession.remoteMediaClient?.load(loadRequest)
        _castStatus.value = "Casting to ${castSession.castDevice?.friendlyName ?: "TV"}"
        return true
    }

    fun revokeActiveToken() {
        val token = activeCastToken ?: return
        activeCastToken = null
        val base = baseUrlProvider().trimEnd('/')
        Thread {
            try {
                val req = Request.Builder()
                    .url("$base/api/cast/token/$token")
                    .delete()
                    .build()
                httpClient.newCall(req).execute().close()
            } catch (_: Exception) {
            }
        }.start()
    }

    fun clearStatus() {
        _castStatus.value = null
    }

    fun release() {
        castContext?.sessionManager?.removeSessionManagerListener(sessionListener, CastSession::class.java)
    }
}
