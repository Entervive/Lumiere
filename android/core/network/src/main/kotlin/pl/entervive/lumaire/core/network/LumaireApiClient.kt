package pl.entervive.lumaire.core.network

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import pl.entervive.lumaire.core.model.ArtworkMetadata
import pl.entervive.lumaire.core.model.ConnectedFolder
import pl.entervive.lumaire.core.model.ImdbSearchCandidate
import pl.entervive.lumaire.core.model.ItemUserMeta
import pl.entervive.lumaire.core.model.LumaireUser
import pl.entervive.lumaire.core.model.MediaSegments
import pl.entervive.lumaire.core.model.OnlineSubtitleCandidate
import pl.entervive.lumaire.core.model.PlaybackMode
import pl.entervive.lumaire.core.model.PlayerEnhancements
import pl.entervive.lumaire.core.model.PlayerSettings
import pl.entervive.lumaire.core.model.ProbeInfo
import pl.entervive.lumaire.core.model.SeriesStateRecord
import pl.entervive.lumaire.core.model.TvCodeLookupResponse
import pl.entervive.lumaire.core.model.TvPairSession
import pl.entervive.lumaire.core.model.TvPollResponse
import pl.entervive.lumaire.core.model.UserCollection
import pl.entervive.lumaire.core.model.WatchProgress

@Serializable
data class MediaSessionResponse(val sessionId: String, val expiresAt: Long)

@Serializable
private data class ImdbSearchResponse(val results: List<ImdbSearchCandidate> = emptyList())

@Serializable
private data class FirebaseIdpResponse(
    val localId: String,
    val idToken: String,
    val refreshToken: String? = null,
    val email: String? = null,
    val emailVerified: Boolean = false,
    val displayName: String? = null,
    val photoUrl: String? = null,
)

@Serializable
private data class FirebaseRefreshResponse(
    val id_token: String,
    val refresh_token: String,
)

@Serializable
private data class OnlineSubtitleSearchResponse(
    val results: List<OnlineSubtitleCandidate> = emptyList(),
)

@Serializable
data class SyncPreferencesPayload(
    val autoplayNext: Boolean = true,
    val defaultSpeed: Double = 1.0,
    val rememberSubtitles: Boolean = true,
    val autoSkipIntro: Boolean = false,
    val autoSkipRecap: Boolean = false,
    val subtitleSize: String = "md",
    val subtitleColor: String = "#ffffff",
    val subtitleBgOpacity: String = "soft",
    val subtitleDelaySec: Double = 0.0,
    val audioBoost: Double = 1.0,
    val stereoPan: Double = 0.0,
    val brightness: Double = 1.0,
    val contrast: Double = 1.0,
    val saturation: Double = 1.0,
    val warmth: Double = 0.0,
    val connectedFolders: List<ConnectedFolder> = emptyList(),
    val updatedAt: Long = 0L,
)

@Serializable
data class SyncItemMetaDto(
    val itemId: String,
    val title: String? = null,
    val year: Int? = null,
    val overview: String? = null,
    val directorNote: String? = null,
    val genres: List<String> = emptyList(),
    val pace: String? = null,
    val mood: String? = null,
    val complexity: String? = null,
    val manuallyTagged: Boolean? = null,
    val updatedAt: Long = 0L,
)

@Serializable
data class SyncArtworkDto(
    val itemId: String,
    val imdbId: String? = null,
    val matchedTitle: String? = null,
    val posterUrl: String? = null,
    val backdropUrl: String? = null,
    val overview: String? = null,
    val cast: String? = null,
    val genres: List<String> = emptyList(),
    val year: Int? = null,
    val manualMatch: Boolean = false,
    val found: Boolean = false,
    val fetchedAt: Long = 0L,
    val updatedAt: Long = 0L,
)

@Serializable
data class SyncSnapshotResponse(
    val preferences: SyncPreferencesPayload? = null,
    val progress: List<WatchProgress> = emptyList(),
    val seriesState: List<SeriesStateRecord> = emptyList(),
    val collections: List<UserCollection> = emptyList(),
    val itemMeta: List<SyncItemMetaDto> = emptyList(),
    val artwork: List<SyncArtworkDto> = emptyList(),
    val serverNow: Long = 0L,
)

@Serializable
private data class GenericErrorResponse(val error: String? = null)

@Serializable
private data class TvAuthorizeResponse(
    val ok: Boolean = false,
    val deviceName: String? = null,
    val email: String? = null,
    val error: String? = null,
)

class LumaireApiClient(
    val httpClient: OkHttpClient,
    private val baseUrlProvider: () -> String,
) {
    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    fun baseUrl(): String = LumaireConfig.normalizeServerUrl(baseUrlProvider())

    fun absoluteUrl(relativeOrAbsolute: String?): String? {
        if (relativeOrAbsolute.isNullOrBlank()) return null
        return if (relativeOrAbsolute.startsWith("http://") || relativeOrAbsolute.startsWith("https://")) {
            relativeOrAbsolute
        } else {
            "${baseUrl()}${if (relativeOrAbsolute.startsWith("/")) "" else "/"}$relativeOrAbsolute"
        }
    }

    fun streamUrl(sessionId: String, fileId: String, mode: PlaybackMode, startSec: Double = 0.0): String =
        when (mode) {
            PlaybackMode.DIRECT -> "${baseUrl()}/api/drive/stream/$sessionId/$fileId"
            PlaybackMode.AUDIO_REMUX -> buildString {
                append("${baseUrl()}/api/drive/transcode/$sessionId/$fileId?mode=audio-remux")
                if (startSec > 1.0) append("&start=${startSec.toLong()}")
            }
            PlaybackMode.TRANSCODE -> buildString {
                append("${baseUrl()}/api/drive/transcode/$sessionId/$fileId?mode=transcode")
                if (startSec > 1.0) append("&start=${startSec.toLong()}")
            }
        }

    fun subtitleUrl(sessionId: String, fileId: String): String =
        "${baseUrl()}/api/drive/subtitle/$sessionId/$fileId"

    fun driveThumbUrl(sessionId: String, fileId: String): String =
        "${baseUrl()}/api/drive/thumb/$sessionId/$fileId"

    fun onlineSubtitleUrl(rawUrl: String): String =
        "${baseUrl()}/api/subtitles/fetch".toHttpUrl().newBuilder()
            .addQueryParameter("url", rawUrl)
            .build()
            .toString()

    suspend fun searchOnlineSubtitles(
        imdbId: String,
        kind: String,
        season: Int? = null,
        episode: Int? = null,
        lang: String? = null,
    ): List<OnlineSubtitleCandidate> = withContext(Dispatchers.IO) {
        if (!Regex("""^tt[0-9]{4,12}$""").matches(imdbId)) return@withContext emptyList()
        val builder = "${baseUrl()}/api/subtitles/search".toHttpUrl().newBuilder()
            .addQueryParameter("imdbId", imdbId)
            .addQueryParameter("kind", if (kind == "series") "series" else "movie")
        if (kind == "series" && season != null && episode != null) {
            builder.addQueryParameter("season", season.toString())
            builder.addQueryParameter("episode", episode.toString())
        }
        if (!lang.isNullOrBlank() && lang != "all") {
            builder.addQueryParameter("lang", lang)
        }
        try {
            val req = Request.Builder().url(builder.build()).build()
            httpClient.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@withContext emptyList()
                json.decodeFromString<OnlineSubtitleSearchResponse>(res.body?.string().orEmpty()).results
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun exchangeGoogleIdTokenWithFirebase(googleIdToken: String): Triple<LumaireUser, String, String?> =
        withContext(Dispatchers.IO) {
            val apiKey = LumaireConfig.FIREBASE_API_KEY
            require(apiKey.isNotBlank()) { "Firebase API key is not configured." }
            val payload = buildJsonObject {
                put("postBody", "id_token=$googleIdToken&providerId=google.com")
                put("requestUri", "http://localhost")
                put("returnIdpCredential", true)
                put("returnSecureToken", true)
            }
            val req = Request.Builder()
                .url("https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=$apiKey")
                .post(payload.toString().toRequestBody(jsonMediaType))
                .build()
            httpClient.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw IllegalStateException("Firebase sign-in failed (${res.code}).")
                }
                val parsed = json.decodeFromString<FirebaseIdpResponse>(body)
                Triple(
                    LumaireUser(
                        uid = parsed.localId,
                        email = parsed.email,
                        emailVerified = parsed.emailVerified,
                        displayName = parsed.displayName ?: parsed.email?.substringBefore("@"),
                        photoUrl = parsed.photoUrl,
                    ),
                    parsed.idToken,
                    parsed.refreshToken,
                )
            }
        }

    suspend fun refreshFirebaseIdToken(refreshToken: String): Pair<String, String> =
        withContext(Dispatchers.IO) {
            val apiKey = LumaireConfig.FIREBASE_API_KEY
            require(apiKey.isNotBlank()) { "Firebase API key is not configured." }
            val formBody = okhttp3.FormBody.Builder()
                .add("grant_type", "refresh_token")
                .add("refresh_token", refreshToken)
                .build()
            val req = Request.Builder()
                .url("https://securetoken.googleapis.com/v1/token?key=$apiKey")
                .post(formBody)
                .build()
            httpClient.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw IllegalStateException("Session refresh failed (${res.code}).")
                }
                val parsed = json.decodeFromString<FirebaseRefreshResponse>(body)
                parsed.id_token to parsed.refresh_token
            }
        }

    suspend fun createMediaSession(driveAccessToken: String): MediaSessionResponse =
        withContext(Dispatchers.IO) {
            val req = Request.Builder()
                .url("${baseUrl()}/api/drive/media-session")
                .header("Authorization", "Bearer $driveAccessToken")
                .post("".toRequestBody(null))
                .build()
            httpClient.newCall(req).execute().use { res ->
                if (res.code == 401) throw AuthExpiredException()
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throw IllegalStateException(parseError(body, "Unable to initialize streaming session."))
                json.decodeFromString<MediaSessionResponse>(body)
            }
        }

    suspend fun revokeMediaSession(sessionId: String?) {
        if (sessionId.isNullOrBlank()) return
        withContext(Dispatchers.IO) {
            try {
                val req = Request.Builder()
                    .url("${baseUrl()}/api/drive/media-session/$sessionId")
                    .delete()
                    .build()
                httpClient.newCall(req).execute().close()
            } catch (_: Exception) {
            }
        }
    }

    suspend fun probeMedia(sessionId: String, fileId: String): ProbeInfo? =
        withContext(Dispatchers.IO) {
            try {
                val req = Request.Builder()
                    .url("${baseUrl()}/api/drive/probe/$sessionId/$fileId")
                    .build()
                httpClient.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) return@withContext null
                    json.decodeFromString<ProbeInfo>(res.body?.string().orEmpty())
                }
            } catch (_: Exception) {
                null
            }
        }

    suspend fun lookupArtwork(
        title: String,
        kind: String,
        year: Int? = null,
        imdbId: String? = null,
        manualMatch: Boolean = false,
    ): ArtworkMetadata = withContext(Dispatchers.IO) {
        val builder = "${baseUrl()}/api/metadata/lookup".toHttpUrl().newBuilder()
            .addQueryParameter("title", title)
            .addQueryParameter("kind", kind)
        if (year != null) builder.addQueryParameter("year", year.toString())
        if (!imdbId.isNullOrBlank()) builder.addQueryParameter("imdbId", imdbId)

        try {
            val req = Request.Builder().url(builder.build()).build()
            httpClient.newCall(req).execute().use { res ->
                if (!res.isSuccessful) {
                    return@withContext ArtworkMetadata(found = false, fetchedAt = System.currentTimeMillis(), manualMatch = manualMatch)
                }
                val parsed = json.decodeFromString<ArtworkMetadata>(res.body?.string().orEmpty())
                parsed.copy(
                    posterUrl = absoluteUrl(parsed.posterUrl),
                    backdropUrl = absoluteUrl(parsed.backdropUrl),
                    episodes = parsed.episodes.mapValues { (_, ep) ->
                        ep.copy(imageUrl = absoluteUrl(ep.imageUrl))
                    },
                    manualMatch = manualMatch,
                    fetchedAt = System.currentTimeMillis(),
                )
            }
        } catch (_: Exception) {
            ArtworkMetadata(found = false, fetchedAt = System.currentTimeMillis(), manualMatch = manualMatch)
        }
    }

    suspend fun searchImdb(query: String, kind: String? = null): List<ImdbSearchCandidate> =
        withContext(Dispatchers.IO) {
            if (query.trim().length < 2) return@withContext emptyList()
            val builder = "${baseUrl()}/api/metadata/search".toHttpUrl().newBuilder()
                .addQueryParameter("q", query.trim())
            if (!kind.isNullOrBlank()) builder.addQueryParameter("kind", kind)
            try {
                val req = Request.Builder().url(builder.build()).build()
                httpClient.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) return@withContext emptyList()
                    val parsed = json.decodeFromString<ImdbSearchResponse>(res.body?.string().orEmpty())
                    parsed.results.map {
                        it.copy(
                            posterUrl = absoluteUrl(it.posterUrl),
                            backdropUrl = absoluteUrl(it.backdropUrl),
                        )
                    }
                }
            } catch (_: Exception) {
                emptyList()
            }
        }

    suspend fun lookupSegments(
        imdbId: String,
        isMovie: Boolean,
        season: Int? = null,
        episode: Int? = null,
    ): MediaSegments? = withContext(Dispatchers.IO) {
        if (!Regex("""^tt[0-9]{4,12}$""").matches(imdbId)) return@withContext null
        val builder = "${baseUrl()}/api/segments/lookup".toHttpUrl().newBuilder()
            .addQueryParameter("imdbId", imdbId)
            .addQueryParameter("isMovie", if (isMovie) "true" else "false")
        if (!isMovie && season != null && episode != null) {
            builder.addQueryParameter("season", season.toString())
            builder.addQueryParameter("episode", episode.toString())
        }
        try {
            val req = Request.Builder().url(builder.build()).build()
            httpClient.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@withContext null
                json.decodeFromString<MediaSegments>(res.body?.string().orEmpty())
            }
        } catch (_: Exception) {
            null
        }
    }

    // === Cross-platform Sync API (/api/sync/v1/*) ===

    suspend fun fetchSyncSnapshot(firebaseIdToken: String, sinceMs: Long = 0L): SyncSnapshotResponse =
        withContext(Dispatchers.IO) {
            val url = "${baseUrl()}/api/sync/v1/snapshot".toHttpUrl().newBuilder()
                .addQueryParameter("since", sinceMs.toString())
                .build()
            val req = Request.Builder()
                .url(url)
                .header("Authorization", "Bearer $firebaseIdToken")
                .build()
            httpClient.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) throw IllegalStateException(parseError(body, "Cloud sync failed (${res.code})."))
                json.decodeFromString<SyncSnapshotResponse>(body)
            }
        }

    suspend fun putPreferences(
        firebaseIdToken: String,
        settings: PlayerSettings,
        enhancements: PlayerEnhancements,
        folders: List<ConnectedFolder>,
        updatedAt: Long,
    ) = withContext(Dispatchers.IO) {
        val payload = SyncPreferencesPayload(
            autoplayNext = settings.autoplayNext,
            defaultSpeed = settings.defaultSpeed,
            rememberSubtitles = settings.rememberSubtitles,
            autoSkipIntro = settings.autoSkipIntro,
            autoSkipRecap = settings.autoSkipRecap,
            subtitleSize = enhancements.subtitleStyle.size,
            subtitleColor = enhancements.subtitleStyle.color,
            subtitleBgOpacity = enhancements.subtitleStyle.bgOpacity,
            subtitleDelaySec = enhancements.subtitleStyle.delaySec,
            audioBoost = enhancements.av.audioBoost,
            stereoPan = enhancements.av.stereoPan,
            brightness = enhancements.av.brightness,
            contrast = enhancements.av.contrast,
            saturation = enhancements.av.saturation,
            warmth = enhancements.av.warmth,
            connectedFolders = folders,
            updatedAt = updatedAt,
        )
        authedPut(firebaseIdToken, "${baseUrl()}/api/sync/v1/preferences", json.encodeToString(payload))
    }

    suspend fun putProgress(firebaseIdToken: String, progress: WatchProgress) =
        withContext(Dispatchers.IO) {
            authedPut(
                firebaseIdToken,
                "${baseUrl()}/api/sync/v1/progress/${progress.fileId}",
                json.encodeToString(progress),
            )
        }

    suspend fun putSeriesState(firebaseIdToken: String, state: SeriesStateRecord) =
        withContext(Dispatchers.IO) {
            authedPut(
                firebaseIdToken,
                "${baseUrl()}/api/sync/v1/series-state/${state.seriesKey}",
                json.encodeToString(state),
            )
        }

    suspend fun putCollection(firebaseIdToken: String, col: UserCollection) =
        withContext(Dispatchers.IO) {
            authedPut(
                firebaseIdToken,
                "${baseUrl()}/api/sync/v1/collections/${col.id}",
                json.encodeToString(col),
            )
        }

    suspend fun putArtwork(firebaseIdToken: String, itemId: String, art: ArtworkMetadata) =
        withContext(Dispatchers.IO) {
            val dto = SyncArtworkDto(
                itemId = itemId,
                imdbId = art.imdbId,
                matchedTitle = art.matchedTitle,
                posterUrl = art.posterUrl,
                backdropUrl = art.backdropUrl,
                overview = art.overview,
                cast = art.cast,
                genres = art.genres,
                year = art.year,
                manualMatch = art.manualMatch,
                found = art.found,
                fetchedAt = art.fetchedAt,
                updatedAt = if (art.updatedAt > 0L) art.updatedAt else System.currentTimeMillis(),
            )
            authedPut(
                firebaseIdToken,
                "${baseUrl()}/api/sync/v1/artwork/$itemId",
                json.encodeToString(dto),
            )
        }

    private fun authedPut(firebaseIdToken: String, url: String, jsonBody: String) {
        val req = Request.Builder()
            .url(url)
            .header("Authorization", "Bearer $firebaseIdToken")
            .put(jsonBody.toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(req).execute().use { res ->
            if (!res.isSuccessful) {
                throw IllegalStateException(parseError(res.body?.string().orEmpty(), "Sync request failed (${res.code})."))
            }
        }
    }

    // === TV Phone-to-TV Sign-In Pairing (/api/tv-auth/*) ===

    suspend fun createTvPairSession(deviceName: String): TvPairSession =
        withContext(Dispatchers.IO) {
            val body = buildJsonObject { put("deviceName", deviceName) }.toString()
            val req = Request.Builder()
                .url("${baseUrl()}/api/tv-auth/sessions")
                .post(body.toRequestBody(jsonMediaType))
                .build()
            httpClient.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    val hint = if (res.code == 404 || res.code == 405) {
                        "TV pairing endpoint not available (${res.code}) on ${baseUrl()}."
                    } else {
                        "Could not start TV pairing (${res.code})."
                    }
                    throw IllegalStateException(parseError(raw, hint))
                }
                json.decodeFromString<TvPairSession>(raw)
            }
        }

    suspend fun lookupTvPairCode(code: String): TvCodeLookupResponse =
        withContext(Dispatchers.IO) {
            val cleaned = code.uppercase().filter { it.isLetterOrDigit() }.take(6)
            val req = Request.Builder()
                .url("${baseUrl()}/api/tv-auth/codes/$cleaned")
                .build()
            httpClient.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    return@withContext TvCodeLookupResponse(valid = false, error = parseError(raw, "Code not found or expired."))
                }
                json.decodeFromString<TvCodeLookupResponse>(raw)
            }
        }

    suspend fun authorizeTvPairCode(
        code: String,
        firebaseIdToken: String,
        driveAccessToken: String,
        displayName: String?,
        connectedFolders: List<ConnectedFolder> = emptyList(),
    ): String = withContext(Dispatchers.IO) {
        val body = buildJsonObject {
            put("code", code.uppercase().filter { it.isLetterOrDigit() }.take(6))
            put("firebaseIdToken", firebaseIdToken)
            put("driveAccessToken", driveAccessToken)
            if (!displayName.isNullOrBlank()) put("displayName", displayName)
            if (connectedFolders.isNotEmpty()) {
                put(
                    "connectedFolders",
                    buildJsonArray {
                        for (folder in connectedFolders.take(50)) {
                            add(
                                buildJsonObject {
                                    put("id", folder.id)
                                    put("name", folder.name)
                                    folder.driveName?.let { put("driveName", it) }
                                    folder.isAllVideos?.let { put("isAllVideos", it) }
                                    if (folder.selectedAt.isNotBlank()) put("selectedAt", folder.selectedAt)
                                    folder.lastSyncedAt?.let { put("lastSyncedAt", it) }
                                },
                            )
                        }
                    },
                )
            }
        }.toString()
        val req = Request.Builder()
            .url("${baseUrl()}/api/tv-auth/authorize")
            .post(body.toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            val parsed = try { json.decodeFromString<TvAuthorizeResponse>(raw) } catch (_: Exception) { null }
            if (!res.isSuccessful || parsed?.ok != true) {
                throw IllegalStateException(parsed?.error ?: parseError(raw, "Could not approve TV sign-in."))
            }
            parsed.deviceName ?: "Google TV"
        }
    }

    suspend fun pollTvPairSession(sessionId: String, pollSecret: String): TvPollResponse =
        withContext(Dispatchers.IO) {
            val req = Request.Builder()
                .url("${baseUrl()}/api/tv-auth/sessions/$sessionId/status")
                .header("X-TV-Poll-Secret", pollSecret)
                .build()
            httpClient.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (res.code == 404) {
                    return@withContext TvPollResponse(status = "expired", error = "Pairing code expired.")
                }
                if (!res.isSuccessful) {
                    return@withContext TvPollResponse(status = "pending", error = parseError(raw, "Waiting for phone…"))
                }
                json.decodeFromString<TvPollResponse>(raw)
            }
        }

    suspend fun cancelTvPairSession(sessionId: String, pollSecret: String) {
        withContext(Dispatchers.IO) {
            try {
                val req = Request.Builder()
                    .url("${baseUrl()}/api/tv-auth/sessions/$sessionId")
                    .header("X-TV-Poll-Secret", pollSecret)
                    .delete()
                    .build()
                httpClient.newCall(req).execute().close()
            } catch (_: Exception) {
            }
        }
    }

    private fun parseError(raw: String, fallback: String): String = try {
        json.decodeFromString<GenericErrorResponse>(raw).error?.takeIf { it.isNotBlank() } ?: fallback
    } catch (_: Exception) {
        fallback
    }
}
