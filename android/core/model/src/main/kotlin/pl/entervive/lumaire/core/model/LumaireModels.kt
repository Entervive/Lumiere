package pl.entervive.lumaire.core.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class Dimensions(
    val pace: String? = null,
    val mood: String? = null,
    val complexity: String? = null,
) {
    companion object {
        val PACE_OPTIONS = listOf("Contemplative", "Steady", "Brisk")
        val MOOD_OPTIONS = listOf("Light", "Warm", "Atmospheric", "Intense")
        val COMPLEXITY_OPTIONS = listOf("Relaxed", "Layered", "Dense")
    }
}

@Serializable
data class SubtitleSidecar(
    val id: String,
    val name: String,
    val language: String,
    val format: String, // "srt" | "vtt"
)

@Serializable
data class MediaFile(
    val id: String,
    val name: String,
    val mimeType: String,
    val size: Long = 0L,
    val modifiedTime: String = "",
    val parentId: String = "root",
    val folderPath: String = "My Drive",
    val durationMs: Long = 0L,
    val width: Int = 0,
    val height: Int = 0,
    val hasThumbnail: Boolean = false,
    val webViewLink: String? = null,
    val subtitles: List<SubtitleSidecar> = emptyList(),
)

@Serializable
data class DriveFolder(
    val id: String,
    val name: String,
    val parentId: String? = null,
    val driveId: String? = null,
    val driveName: String? = null,
)

@Serializable
data class ConnectedFolder(
    val id: String,
    val name: String,
    val driveName: String? = null,
    val isAllVideos: Boolean? = null,
    val selectedAt: String = "",
    val lastSyncedAt: String? = null,
)

@Serializable
data class WatchProgress(
    val fileId: String,
    val positionSec: Double = 0.0,
    val durationSec: Double = 0.0,
    val updatedAt: Long = 0L,
    val completed: Boolean = false,
    val mediaKind: String? = null,
    val title: String? = null,
    val itemKey: String? = null,
    val seriesKey: String? = null,
    val seasonNumber: Int? = null,
    val episodeNumber: Int? = null,
    val episodeTitle: String? = null,
) {
    val progressFraction: Float
        get() = if (durationSec > 0.0) {
            (positionSec / durationSec).toFloat().coerceIn(0f, 1f)
        } else {
            0f
        }
}

@Serializable
data class SeriesStateRecord(
    val seriesKey: String,
    val seriesTitle: String,
    val lastFileId: String? = null,
    val lastSeason: Int? = null,
    val lastEpisode: Int? = null,
    val nextFileId: String? = null,
    val nextSeason: Int? = null,
    val nextEpisode: Int? = null,
    val completedCount: Int = 0,
    val updatedAt: Long = 0L,
)

@Serializable
data class ItemUserMeta(
    val title: String? = null,
    val year: Int? = null,
    val overview: String? = null,
    val directorNote: String? = null,
    val genres: List<String> = emptyList(),
    val dimensions: Dimensions? = null,
    val manuallyTagged: Boolean? = null,
    val updatedAt: Long = 0L,
)

@Serializable
data class EpisodeArtwork(
    val title: String? = null,
    val imageUrl: String? = null,
    val summary: String? = null,
)

@Serializable
data class OnlineSubtitleCandidate(
    val id: String,
    val lang: String,
    val languageName: String,
    val fileName: String,
    val url: String,
)

@Serializable
data class ArtworkMetadata(
    val imdbId: String? = null,
    val matchedTitle: String? = null,
    val posterUrl: String? = null,
    val backdropUrl: String? = null,
    val hasWideBackdrop: Boolean = false,
    val bannerChecked: Boolean = false,
    val overview: String? = null,
    val cast: String? = null,
    val genres: List<String> = emptyList(),
    val year: Int? = null,
    val episodes: Map<String, EpisodeArtwork> = emptyMap(),
    val manualMatch: Boolean = false,
    val found: Boolean = false,
    val fetchedAt: Long = 0L,
    val updatedAt: Long = 0L,
) {
    fun episodeArtwork(seasonNumber: Int, episodeNumber: Int): EpisodeArtwork? {
        val sCode = LumaireFormats.formatEpisodeCode(seasonNumber, episodeNumber)
        return episodes[sCode] ?: episodes["${seasonNumber}x${episodeNumber}"]
    }
}

@Serializable
data class ImdbSearchCandidate(
    val imdbId: String,
    val title: String,
    val year: Int? = null,
    val yearLabel: String? = null,
    val kind: String = "movie",
    val kindLabel: String = "Movie",
    val cast: String? = null,
    val posterUrl: String? = null,
    val backdropUrl: String? = null,
)

@Serializable
data class UserCollection(
    val id: String,
    val name: String,
    val description: String? = null,
    val itemIds: List<String> = emptyList(),
    val createdAt: Long = 0L,
    val updatedAt: Long = 0L,
    val deleted: Boolean = false,
)

@Serializable
data class ParsedMeta(
    val cleanTitle: String,
    val year: Int? = null,
    val resolution: String = "",
    val tags: List<String> = emptyList(),
    val isEpisode: Boolean = false,
    val isExtra: Boolean = false,
    val isSample: Boolean = false,
    val seriesTitle: String? = null,
    val seasonNumber: Int? = null,
    val episodeNumber: Int? = null,
    val episodeTitle: String? = null,
)

data class LibraryEpisode(
    val id: String,
    val title: String,
    val seasonNumber: Int,
    val episodeNumber: Int,
    val file: MediaFile,
    val parsed: ParsedMeta,
    val durationSec: Int,
)

data class LibrarySeason(
    val seasonNumber: Int,
    val episodes: List<LibraryEpisode>,
)

data class LibraryExtra(
    val id: String,
    val title: String,
    val file: MediaFile,
    val durationSec: Int,
    val resolution: String,
    val seasonNumber: Int? = null,
)

sealed interface LibraryItem {
    val id: String
    val kind: String
    val title: String
    val year: Int?
    val resolution: String
    val tags: List<String>
    val folderPath: String
    val addedAt: Long
    val dimensions: Dimensions
    val genres: List<String>
    val overview: String
    val directorNote: String
    val inferredDimensions: Boolean
    val primaryFileId: String
}

data class LibraryMovie(
    override val id: String,
    override val title: String,
    override val year: Int? = null,
    override val resolution: String = "",
    override val tags: List<String> = emptyList(),
    override val folderPath: String = "",
    val file: MediaFile,
    val durationSec: Int = 0,
    override val addedAt: Long = 0L,
    override val dimensions: Dimensions = Dimensions(),
    override val genres: List<String> = emptyList(),
    override val overview: String = "",
    override val directorNote: String = "",
    override val inferredDimensions: Boolean = true,
    override val primaryFileId: String = file.id,
) : LibraryItem {
    override val kind: String = "movie"
}

data class LibrarySeries(
    override val id: String,
    override val title: String,
    override val year: Int? = null,
    override val resolution: String = "",
    override val tags: List<String> = emptyList(),
    override val folderPath: String = "",
    val seasons: List<LibrarySeason> = emptyList(),
    val extras: List<LibraryExtra> = emptyList(),
    val episodeCount: Int = 0,
    override val primaryFileId: String = "",
    override val addedAt: Long = 0L,
    override val dimensions: Dimensions = Dimensions(),
    override val genres: List<String> = emptyList(),
    override val overview: String = "",
    override val directorNote: String = "",
    override val inferredDimensions: Boolean = true,
) : LibraryItem {
    override val kind: String = "series"

    val allEpisodes: List<LibraryEpisode>
        get() = seasons.flatMap { it.episodes }
}

data class UpNextEntry(
    val key: String,
    val item: LibraryItem,
    val file: MediaFile,
    val episode: LibraryEpisode? = null,
    val progress: WatchProgress? = null,
    val reason: String, // "resume" | "next-episode"
    val sortTime: Long,
)

@Serializable
enum class PlaybackMode(val queryValue: String, val label: String) {
    @SerialName("direct")
    DIRECT("direct", "Direct Play"),

    @SerialName("audio-remux")
    AUDIO_REMUX("audio-remux", "Audio Remux"),

    @SerialName("transcode")
    TRANSCODE("transcode", "Compatibility"),
}

@Serializable
data class ProbeInfo(
    val videoCodec: String = "",
    val audioCodec: String = "",
    val container: String = "",
    val width: Int = 0,
    val height: Int = 0,
    val durationSec: Double = 0.0,
    val needsAudioTranscode: Boolean = false,
    val needsVideoTranscode: Boolean = false,
    val recommendedMode: String = "direct",
)

@Serializable
data class SubtitleStyle(
    val size: String = "md", // sm | md | lg | xl
    val color: String = "#ffffff",
    val bgOpacity: String = "soft", // none | soft | solid
    val delaySec: Double = 0.0,
)

@Serializable
data class AudioPictureSettings(
    val audioBoost: Double = 1.0,
    val stereoPan: Double = 0.0,
    val brightness: Double = 1.0,
    val contrast: Double = 1.0,
    val saturation: Double = 1.0,
    val warmth: Double = 0.0,
)

@Serializable
data class PlayerEnhancements(
    val subtitleStyle: SubtitleStyle = SubtitleStyle(),
    val av: AudioPictureSettings = AudioPictureSettings(),
)

@Serializable
data class PlayerSettings(
    val autoplayNext: Boolean = true,
    val defaultSpeed: Double = 1.0,
    val rememberSubtitles: Boolean = false,
    val autoSkipIntro: Boolean = false,
    val autoSkipRecap: Boolean = false,
)

@Serializable
data class SegmentRange(
    val startSec: Double,
    val endSec: Double? = null,
    val source: String = "introdb",
    val confidence: Double? = null,
)

@Serializable
data class MediaSegments(
    val imdbId: String,
    val mediaType: String = "movie",
    val season: Int? = null,
    val episode: Int? = null,
    val intro: SegmentRange? = null,
    val recap: SegmentRange? = null,
    val outro: SegmentRange? = null,
    val postCredits: SegmentRange? = null,
    val sources: List<String> = emptyList(),
    val found: Boolean = false,
    val fetchedAt: Long = 0L,
)

@Serializable
data class SyncSummary(
    val lastSyncedAt: String,
    val totalVideos: Int,
    val totalBytes: Long,
    val addedCount: Int,
    val removedCount: Int,
    val subtitleCount: Int,
)

@Serializable
data class LumaireUser(
    val uid: String,
    val email: String? = null,
    val emailVerified: Boolean = false,
    val displayName: String? = null,
    val photoUrl: String? = null,
)

@Serializable
data class TvPairSession(
    val sessionId: String,
    val pollSecret: String,
    val code: String,
    val deviceName: String = "Google TV",
    val verificationUrl: String,
    val shortUrl: String,
    val expiresAt: Long,
    val pollIntervalMs: Long = 2000L,
)

@Serializable
data class TvCodeLookupResponse(
    val valid: Boolean = false,
    val code: String = "",
    val deviceName: String = "Google TV",
    val status: String = "expired",
    val expiresAt: Long = 0L,
    val error: String? = null,
)

@Serializable
data class TvPollResponse(
    val status: String,
    val expiresAt: Long? = null,
    val driveAccessToken: String? = null,
    val firebaseIdToken: String? = null,
    val firebaseRefreshToken: String? = null,
    val tvDriveRefreshToken: String? = null,
    val mediaSessionId: String? = null,
    val mediaSessionExpiresAt: Long? = null,
    val connectedFolders: List<ConnectedFolder> = emptyList(),
    val user: LumaireUser? = null,
    val error: String? = null,
)

const val ALL_VIDEOS_FOLDER_ID = "__all_videos__"

enum class CloudSyncStatus(val label: String) {
    IDLE("Ready to sync"),
    SYNCING("Syncing with cloud…"),
    SYNCED("Synced across devices"),
    OFFLINE("Offline — cached locally"),
    ERROR("Sync paused"),
    DISABLED("Local only"),
}

data class LibraryFilters(
    val query: String = "",
    val kind: String = "all", // all | movie | series
    val pace: String = "all",
    val mood: String = "all",
    val complexity: String = "all",
    val status: String = "all", // all | in-progress | unwatched | completed
    val resolution: String = "all", // all | 4K | 1080p | 720p
    val sort: String = "recent", // recent | title | year | duration
)

object LumaireFormats {
    fun formatDuration(seconds: Int): String {
        if (seconds <= 0) return ""
        val h = seconds / 3600
        val m = (seconds % 3600) / 60
        val s = seconds % 60
        return if (h > 0) "${h}h ${m}m" else if (m > 0) "${m}m" else "${s}s"
    }

    fun formatTimestamp(seconds: Double): String {
        val total = seconds.toLong().coerceAtLeast(0L)
        val h = total / 3600
        val m = (total % 3600) / 60
        val s = total % 60
        return if (h > 0) {
            "%d:%02d:%02d".format(h, m, s)
        } else {
            "%d:%02d".format(m, s)
        }
    }

    fun formatBytes(bytes: Long): String {
        if (bytes <= 0L) return "0 B"
        val units = arrayOf("B", "KB", "MB", "GB", "TB")
        var value = bytes.toDouble()
        var idx = 0
        while (value >= 1024.0 && idx < units.lastIndex) {
            value /= 1024.0
            idx += 1
        }
        return if (idx <= 1) "%.0f %s".format(value, units[idx]) else "%.1f %s".format(value, units[idx])
    }

    fun formatEpisodeCode(seasonNumber: Int, episodeNumber: Int): String =
        "S%02dE%02d".format(seasonNumber, episodeNumber)

    fun encodeSyncDocId(rawId: String): String {
        val cleaned = rawId
            .replace(":", "__")
            .replace(Regex("[^a-zA-Z0-9_-]"), "_")
            .take(128)
        if (cleaned.isNotEmpty() && Regex("^[a-zA-Z0-9_-]+$").matches(cleaned)) return cleaned
        var hash = 0
        for (ch in rawId) {
            hash = ((hash shl 5) - hash + ch.code)
        }
        return "id_${kotlin.math.abs(hash).toString(36)}"
    }
}
