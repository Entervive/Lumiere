package pl.entervive.lumaire.core.network

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import pl.entervive.lumaire.core.model.ConnectedFolder
import pl.entervive.lumaire.core.model.DriveFolder
import pl.entervive.lumaire.core.model.MediaFile
import pl.entervive.lumaire.core.model.SubtitleSidecar
import pl.entervive.lumaire.core.model.SyncSummary
import java.time.Instant
import java.util.Locale

class AuthExpiredException(message: String = "Your Google Drive session has expired. Please sign in again.") :
    Exception(message)

@Serializable
private data class DriveVideoMetadata(
    val width: Int? = null,
    val height: Int? = null,
    val durationMillis: String? = null,
)

@Serializable
private data class RawDriveFile(
    val id: String,
    val name: String,
    val mimeType: String = "",
    val size: String? = null,
    val modifiedTime: String? = null,
    val parents: List<String> = emptyList(),
    val thumbnailLink: String? = null,
    val webViewLink: String? = null,
    val videoMediaMetadata: DriveVideoMetadata? = null,
)

@Serializable
private data class RawDriveListResponse(
    val files: List<RawDriveFile> = emptyList(),
    val nextPageToken: String? = null,
)

@Serializable
private data class RawSharedDrive(val id: String, val name: String)

@Serializable
private data class RawSharedDrivesResponse(val drives: List<RawSharedDrive> = emptyList())

class DriveApiClient(
    private val httpClient: OkHttpClient,
) {
    private val json = Json { ignoreUnknownKeys = true }

    private val videoExtRe = Regex("""\.(mp4|m4v|mov|webm|mkv|avi|ogv|ts|m2ts)$""", RegexOption.IGNORE_CASE)
    private val subExtRe = Regex("""\.(srt|vtt)$""", RegexOption.IGNORE_CASE)
    private val epKeySRe = Regex("""S(\d{1,2})[\s._-]*E(\d{1,3})""", RegexOption.IGNORE_CASE)
    private val epKeyXRe = Regex("""\b(\d{1,2})x(\d{2,3})\b""", RegexOption.IGNORE_CASE)

    private val langMap = mapOf(
        "en" to "English", "eng" to "English", "english" to "English",
        "es" to "Spanish", "spa" to "Spanish", "fr" to "French", "fra" to "French",
        "de" to "German", "deu" to "German", "ger" to "German", "it" to "Italian",
        "pl" to "Polish", "pol" to "Polish", "pt" to "Portuguese", "ja" to "Japanese",
        "ko" to "Korean", "zh" to "Chinese", "nl" to "Dutch", "sv" to "Swedish",
        "no" to "Norwegian", "da" to "Danish", "ru" to "Russian",
    )

    private suspend inline fun <reified T> driveGet(url: String, accessToken: String): T =
        withContext(Dispatchers.IO) {
            val req = Request.Builder()
                .url(url)
                .header("Authorization", "Bearer $accessToken")
                .build()
            httpClient.newCall(req).execute().use { res ->
                if (res.code == 401) throw AuthExpiredException()
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw IllegalStateException("Google Drive request failed (${res.code}).")
                }
                json.decodeFromString<T>(body)
            }
        }

    suspend fun listSharedDrives(accessToken: String): List<DriveFolder> = try {
        val url = "$DRIVE_API/drives".toHttpUrl().newBuilder()
            .addQueryParameter("pageSize", "50")
            .addQueryParameter("fields", "drives(id,name)")
            .build()
            .toString()
        driveGet<RawSharedDrivesResponse>(url, accessToken).drives.map {
            DriveFolder(id = it.id, name = it.name, driveId = it.id, driveName = it.name)
        }
    } catch (e: AuthExpiredException) {
        throw e
    } catch (_: Exception) {
        emptyList()
    }

    suspend fun listSubfolders(
        accessToken: String,
        parentId: String,
        driveName: String? = null,
    ): List<DriveFolder> {
        val out = mutableListOf<DriveFolder>()
        var pageToken: String? = null
        val safeParent = parentId.replace("'", "\\'")
        val q = "'$safeParent' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false"

        do {
            val builder = "$DRIVE_API/files".toHttpUrl().newBuilder()
                .addQueryParameter("q", q)
                .addQueryParameter("pageSize", "100")
                .addQueryParameter("orderBy", "name_natural")
                .addQueryParameter("fields", "nextPageToken,files(id,name,parents)")
                .addQueryParameter("supportsAllDrives", "true")
                .addQueryParameter("includeItemsFromAllDrives", "true")
            if (pageToken != null) builder.addQueryParameter("pageToken", pageToken)

            val data = driveGet<RawDriveListResponse>(builder.build().toString(), accessToken)
            for (f in data.files) {
                out += DriveFolder(
                    id = f.id,
                    name = f.name,
                    parentId = f.parents.firstOrNull() ?: parentId,
                    driveName = driveName,
                )
            }
            pageToken = data.nextPageToken
        } while (pageToken != null && out.size < 400)
        return out
    }

    suspend fun syncDriveLibrary(
        accessToken: String,
        connectedFolders: List<ConnectedFolder>,
        existingFiles: List<MediaFile>,
        onProgress: (message: String, foundCount: Int) -> Unit = { _, _ -> },
    ): Triple<List<MediaFile>, SyncSummary, List<ConnectedFolder>> {
        val existingById = existingFiles.associateBy { it.id }
        val rawVideos = mutableListOf<RawDriveFile>()
        val rawSubs = mutableListOf<RawDriveFile>()
        val seenVideoIds = mutableSetOf<String>()
        val seenSubIds = mutableSetOf<String>()
        val folderPathMap = mutableMapOf<String, String>()
        val fields =
            "nextPageToken,files(id,name,mimeType,size,modifiedTime,parents,thumbnailLink,webViewLink,videoMediaMetadata(width,height,durationMillis))"

        val hasAllVideos = connectedFolders.any { it.isAllVideos == true }
        if (hasAllVideos) {
            onProgress("Scanning all videos across Google Drive…", 0)
            var pageToken: String? = null
            do {
                val builder = "$DRIVE_API/files".toHttpUrl().newBuilder()
                    .addQueryParameter(
                        "q",
                        "(mimeType contains 'video/' or name contains '.mkv' or name contains '.mp4' or name contains '.mov' or name contains '.webm' or name contains '.avi' or name contains '.m4v' or name contains '.ts' or name contains '.m2ts' or name contains '.srt' or name contains '.vtt') and trashed = false",
                    )
                    .addQueryParameter("pageSize", "100")
                    .addQueryParameter("fields", fields)
                    .addQueryParameter("supportsAllDrives", "true")
                    .addQueryParameter("includeItemsFromAllDrives", "true")
                if (pageToken != null) builder.addQueryParameter("pageToken", pageToken)
                val data = driveGet<RawDriveListResponse>(builder.build().toString(), accessToken)
                for (item in data.files) {
                    when {
                        isVideoFile(item) && seenVideoIds.add(item.id) -> rawVideos += item
                        isSubtitleFile(item) && seenSubIds.add(item.id) -> rawSubs += item
                    }
                }
                onProgress("Scanning all videos across Google Drive…", rawVideos.size)
                pageToken = data.nextPageToken
            } while (pageToken != null && rawVideos.size < 1500)

            val parentMeta = mutableMapOf<String, Pair<String, String?>>()
            val parentIds = rawVideos.mapNotNull { it.parents.firstOrNull() }.distinct().take(80)
            val sem = Semaphore(6)
            val firstLevel = coroutineScope {
                parentIds.map { pid ->
                    async {
                        sem.acquire()
                        try {
                            val meta = driveGet<RawDriveFile>(
                                "$DRIVE_API/files/$pid?fields=id,name,parents&supportsAllDrives=true",
                                accessToken,
                            )
                            meta.id to (meta.name to meta.parents.firstOrNull())
                        } catch (e: AuthExpiredException) {
                            throw e
                        } catch (_: Exception) {
                            null
                        } finally {
                            sem.release()
                        }
                    }
                }.awaitAll()
            }
            firstLevel.filterNotNull().forEach { (id, info) -> parentMeta[id] = info }

            val grandIds = parentMeta.values.mapNotNull { it.second }.filter { it !in parentMeta }.distinct().take(40)
            val secondLevel = coroutineScope {
                grandIds.map { gid ->
                    async {
                        sem.acquire()
                        try {
                            val meta = driveGet<RawDriveFile>(
                                "$DRIVE_API/files/$gid?fields=id,name,parents&supportsAllDrives=true",
                                accessToken,
                            )
                            meta.id to (meta.name to meta.parents.firstOrNull())
                        } catch (e: AuthExpiredException) {
                            throw e
                        } catch (_: Exception) {
                            null
                        } finally {
                            sem.release()
                        }
                    }
                }.awaitAll()
            }
            secondLevel.filterNotNull().forEach { (id, info) -> parentMeta[id] = info }

            for ((id, info) in parentMeta) {
                val parentName = info.second?.let { parentMeta[it]?.first }
                folderPathMap[id] = if (parentName != null) "$parentName / ${info.first}" else info.first
            }
        } else {
            data class QueueNode(val id: String, val path: String, val depth: Int)
            val queue = ArrayDeque(connectedFolders.map { QueueNode(it.id, it.name, 0) })
            val visited = mutableSetOf<String>()
            while (queue.isNotEmpty() && visited.size < 120) {
                val node = queue.removeFirst()
                if (!visited.add(node.id)) continue
                folderPathMap[node.id] = node.path
                onProgress("Scanning ${node.path}…", rawVideos.size)
                val safeId = node.id.replace("'", "\\'")
                var pageToken: String? = null
                do {
                    val builder = "$DRIVE_API/files".toHttpUrl().newBuilder()
                        .addQueryParameter("q", "'$safeId' in parents and trashed = false")
                        .addQueryParameter("pageSize", "100")
                        .addQueryParameter("fields", fields)
                        .addQueryParameter("supportsAllDrives", "true")
                        .addQueryParameter("includeItemsFromAllDrives", "true")
                    if (pageToken != null) builder.addQueryParameter("pageToken", pageToken)
                    val data = driveGet<RawDriveListResponse>(builder.build().toString(), accessToken)
                    for (item in data.files) {
                        when {
                            item.mimeType == "application/vnd.google-apps.folder" -> {
                                if (node.depth < 4 && item.id !in visited) {
                                    queue.addLast(QueueNode(item.id, "${node.path} / ${item.name}", node.depth + 1))
                                }
                            }
                            isVideoFile(item) && seenVideoIds.add(item.id) -> rawVideos += item
                            isSubtitleFile(item) && seenSubIds.add(item.id) -> rawSubs += item
                        }
                    }
                    onProgress("Scanning ${node.path}…", rawVideos.size)
                    pageToken = data.nextPageToken
                } while (pageToken != null && rawVideos.size < 1500)
            }
        }

        val subtitleMap = attachSubtitles(rawVideos, rawSubs)
        var added = 0
        var totalBytes = 0L
        var subCount = 0
        val nowIso = Instant.now().toString()

        val syncedFiles = rawVideos.map { raw ->
            val prev = existingById[raw.id]
            val parentId = raw.parents.firstOrNull() ?: "root"
            val folderPath = folderPathMap[parentId] ?: prev?.folderPath ?: "My Drive"
            val subs = subtitleMap[raw.id].orEmpty()
            subCount += subs.size
            val size = raw.size?.toLongOrNull() ?: 0L
            totalBytes += size
            if (prev == null) added += 1
            MediaFile(
                id = raw.id,
                name = raw.name,
                mimeType = raw.mimeType,
                size = size,
                modifiedTime = raw.modifiedTime ?: nowIso,
                parentId = parentId,
                folderPath = folderPath,
                durationMs = raw.videoMediaMetadata?.durationMillis?.toLongOrNull() ?: prev?.durationMs ?: 0L,
                width = raw.videoMediaMetadata?.width ?: prev?.width ?: 0,
                height = raw.videoMediaMetadata?.height ?: prev?.height ?: 0,
                hasThumbnail = raw.thumbnailLink != null || prev?.hasThumbnail == true,
                webViewLink = raw.webViewLink ?: prev?.webViewLink,
                subtitles = subs,
            )
        }

        val syncedIds = syncedFiles.map { it.id }.toSet()
        val removed = existingFiles.count { it.id !in syncedIds }
        val updatedFolders = connectedFolders.map { it.copy(lastSyncedAt = nowIso) }
        val summary = SyncSummary(
            lastSyncedAt = nowIso,
            totalVideos = syncedFiles.size,
            totalBytes = totalBytes,
            addedCount = added,
            removedCount = removed,
            subtitleCount = subCount,
        )
        return Triple(syncedFiles, summary, updatedFolders)
    }

    private fun isVideoFile(file: RawDriveFile): Boolean =
        file.mimeType.startsWith("video/") || videoExtRe.containsMatchIn(file.name)

    private fun isSubtitleFile(file: RawDriveFile): Boolean =
        subExtRe.containsMatchIn(file.name)

    private fun normalizeStem(filename: String): String =
        filename.replace(Regex("""\.(mp4|m4v|mov|webm|mkv|avi|ogv|ts|m2ts|srt|vtt)$""", RegexOption.IGNORE_CASE), "")
            .lowercase(Locale.US)
            .trim()

    private fun extractEpisodeKey(filename: String): String? {
        epKeySRe.find(filename)?.let { return "s${it.groupValues[1].toInt()}e${it.groupValues[2].toInt()}" }
        epKeyXRe.find(filename)?.let { return "s${it.groupValues[1].toInt()}e${it.groupValues[2].toInt()}" }
        return null
    }

    private fun detectLanguage(subName: String, videoStem: String): String {
        val subStem = subName.replace(subExtRe, "")
        val suffix = if (subStem.startsWith(videoStem, ignoreCase = true)) {
            subStem.substring(videoStem.length)
        } else {
            subStem
        }
        val cleaned = suffix.trimStart(' ', '.', '_', '-').trim()
        if (cleaned.isEmpty()) return "Subtitles"
        val token = cleaned.split(Regex("""[._\s-]+""")).firstOrNull()?.lowercase(Locale.US).orEmpty()
        return langMap[token] ?: cleaned.take(18)
    }

    private fun attachSubtitles(
        videos: List<RawDriveFile>,
        subtitles: List<RawDriveFile>,
    ): Map<String, List<SubtitleSidecar>> {
        val byParent = subtitles.groupBy { it.parents.firstOrNull() ?: "root" }
        val videosByParent = videos.groupBy { it.parents.firstOrNull() ?: "root" }
        val out = mutableMapOf<String, List<SubtitleSidecar>>()
        for (video in videos) {
            val pid = video.parents.firstOrNull() ?: "root"
            val candidates = byParent[pid].orEmpty()
            if (candidates.isEmpty()) continue
            val vStem = normalizeStem(video.name)
            val vEp = extractEpisodeKey(video.name)
            val soleVideo = videosByParent[pid]?.size == 1 && candidates.size == 1
            val matched = candidates.mapNotNull { sub ->
                val sStem = normalizeStem(sub.name)
                val sEp = extractEpisodeKey(sub.name)
                val direct = sStem == vStem || sStem.startsWith("$vStem.") || sStem.startsWith("${vStem}_") || sStem.startsWith("$vStem ")
                val epMatch = vEp != null && vEp == sEp
                if (direct || epMatch || soleVideo) {
                    SubtitleSidecar(
                        id = sub.id,
                        name = sub.name,
                        language = detectLanguage(sub.name, video.name.replace(videoExtRe, "")),
                        format = if (sub.name.lowercase(Locale.US).endsWith(".vtt")) "vtt" else "srt",
                    )
                } else {
                    null
                }
            }
            if (matched.isNotEmpty()) out[video.id] = matched
        }
        return out
    }

    companion object {
        private const val DRIVE_API = "https://www.googleapis.com/drive/v3"
    }
}
