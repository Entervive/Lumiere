package pl.entervive.lumaire.core.model

import java.time.Instant
import java.util.Locale

/**
 * Faithful Kotlin port of Lumaire's web parser (`src/services/parser.ts`).
 * Parses messy video filenames/folder paths into movies, multi-season TV series,
 * extras/featurettes, technical tags, Dimensions tags, and Up Next queues.
 */
object MediaParser {
    private val VIDEO_EXT_RE = Regex("""\.(mp4|m4v|mov|webm|mkv|avi|ogv|ts|m2ts)$""", RegexOption.IGNORE_CASE)

    private val RELEASE_NOISE_RE = Regex(
        """(?<![\p{L}\p{N}])(2160p|1440p|1080p|720p|480p|576p|4k|uhd|fhd|hdr10\+?|hdr|dv|dovi|dolby[\s._-]*vision|bluray|blu[\s._-]*ray|bdrip|brrip|remux|web[\s._-]*dl|web[\s._-]*rip|webrip|hdtv|dvdrip|dvdscr|hdrip|hdcam|camrip|x264|x265|h[\s.]?264|h[\s.]?265|hevc|av1|xvid|divx|aac(?:\s*2\.0|\s*5\.1)?|ac3|eac3|ddp?[\s.]?5[\s.]?1|dts[\s._-]*hd|dts|truehd|atmos|flac|mp3|5\.1|7\.1|2\.0|10bit|8bit|proper|repack|internal|real|extended|unrated|theatrical|directors?[\s._-]*cut|imax|dual[\s._-]*audio|multi|subbed|dubbed|pl|eng|en|polish|lektor|napisy|yify|yts|rarbg|joy|ettv|eztv|amzn|nf|dsnp|hmax|atvp|pcok)(?![\p{L}\p{N}])""",
        RegexOption.IGNORE_CASE,
    )

    private val ROMAN_NUMERALS = setOf("II", "III", "IV", "VI", "VII", "VIII", "IX", "XI", "XII")
    private val MINOR_WORDS = setOf("a", "an", "the", "and", "but", "or", "for", "nor", "of", "on", "in", "to", "at", "by", "vs")

    private val EXTRA_KEYWORDS_RE = Regex(
        """\b(extras?|bonus|featurettes?|behind[\s._-]*the[\s._-]*scenes|deleted[\s._-]*scenes?|bloopers?|gag[\s._-]*reel|outtakes?|special[\s._-]*features?|making[\s._-]*of|interviews?|commentar(y|ies)|trailers?|teasers?|promos?|recap|mini[\s._-]*doc)\b""",
        RegexOption.IGNORE_CASE,
    )

    private val SAMPLE_RE = Regex("""\bsample\b""", RegexOption.IGNORE_CASE)
    private val TV_ROOT_FOLDER_RE = Regex("""^(series|tv|tv shows?|shows?|seriale|anime|seasons?)$""", RegexOption.IGNORE_CASE)
    private val GENERIC_FOLDER_RE = Regex(
        """^(movies?|films?|filmy|series|tv|tv shows?|shows?|seriale|videos?|downloads?|media|my drive|shared|extras?|bonus|featurettes?|specials?)$""",
        RegexOption.IGNORE_CASE,
    )
    private val EXTRAS_FOLDER_RE = Regex(
        """\b(extras?|bonus|featurettes?|special[\s._-]*features?|behind[\s._-]*the[\s._-]*scenes|deleted[\s._-]*scenes?|bloopers?|interviews?|trailers?|promos?|samples?)\b""",
        RegexOption.IGNORE_CASE,
    )

    private val SE_RE = Regex("""^(.*?)[\s._-]*S(\d{1,2})[\s._-]*E(\d{1,3})(?:[-E\d]*)(.*)$""", RegexOption.IGNORE_CASE)
    private val X_RE = Regex("""^(.*?)[\s._-]+(\d{1,2})x(\d{2,3})(.*)$""", RegexOption.IGNORE_CASE)
    private val HAS_EXPLICIT_SE_RE = Regex("""S\d{1,2}[\s._-]*E\d{1,3}|\b\d{1,2}x\d{2,3}\b""", RegexOption.IGNORE_CASE)
    private val YEAR_RE = Regex("""(?:^|[\s._(\[-])((?:19\d{2}|20[0-3]\d))(?:$|[\s._)\]-])""")

    private val BRACKET_SQUARE_RE = Regex("""\[[^\]]*\]""")
    private val BRACKET_CURLY_RE = Regex("""\{[^\}]*\}""")
    private val PAREN_NON_YEAR_RE = Regex("""\((?!(?:19|20)\d{2}\))[^)]*\)""")
    private val UNBALANCED_BRACKETS_RE = Regex("""[\[\](){}]+""")

    private val RESOLUTION_RANK = mapOf(
        "" to 0,
        "SD" to 1,
        "720p" to 2,
        "1080p" to 3,
        "1440p" to 4,
        "4K" to 5,
    )

    private fun titleCase(str: String): String {
        return str.split(Regex("""\s+"""))
            .filter { it.isNotEmpty() }
            .mapIndexed { idx, word ->
                val upper = word.uppercase(Locale.US)
                when {
                    upper in ROMAN_NUMERALS -> upper
                    Regex("""^[A-Z0-9]{2,5}$""").matches(word) && !Regex("""[AEIOUY]{2}""").containsMatchIn(word) -> word
                    Regex("""^[A-Z][a-zA-Z]*\d+$""").matches(word) -> word
                    idx > 0 && word.lowercase(Locale.US) in MINOR_WORDS -> word.lowercase(Locale.US)
                    else -> word.lowercase(Locale.US)
                        .split("-")
                        .joinToString("-") { part ->
                            if (part.isEmpty()) part else part[0].uppercaseChar() + part.substring(1)
                        }
                }
            }
            .joinToString(" ")
    }

    private fun cleanSeparators(raw: String): String {
        return raw
            .replace(BRACKET_SQUARE_RE, " ")
            .replace(BRACKET_CURLY_RE, " ")
            .replace(PAREN_NON_YEAR_RE, " ")
            .replace(UNBALANCED_BRACKETS_RE, " ")
            .replace(Regex("""[._]+"""), " ")
            .replace(Regex("""^[\s\-–—:,;]+"""), "")
            .replace(Regex("""[\s\-–—:,;]+$"""), "")
            .replace(Regex("""\s{2,}"""), " ")
            .trim()
    }

    private fun detectResolution(name: String, width: Int, height: Int): String = when {
        width >= 3200 || height >= 1800 || Regex("""\b(2160p|4k|uhd)\b""", RegexOption.IGNORE_CASE).containsMatchIn(name) -> "4K"
        width >= 2200 || height >= 1300 || Regex("""\b1440p\b""", RegexOption.IGNORE_CASE).containsMatchIn(name) -> "1440p"
        width >= 1600 || height >= 900 || Regex("""\b1080p\b""", RegexOption.IGNORE_CASE).containsMatchIn(name) -> "1080p"
        width >= 1000 || height >= 600 || Regex("""\b720p\b""", RegexOption.IGNORE_CASE).containsMatchIn(name) -> "720p"
        width > 0 || height > 0 -> "SD"
        else -> ""
    }

    private fun extractTechnicalTags(name: String): List<String> {
        val tags = mutableListOf<String>()
        if (Regex("""\b(dv|dovi|dolby[\s._-]*vision)\b""", RegexOption.IGNORE_CASE).containsMatchIn(name)) {
            tags += "Dolby Vision"
        } else if (Regex("""\bhdr10\+?\b|\bhdr\b""", RegexOption.IGNORE_CASE).containsMatchIn(name)) {
            tags += "HDR"
        }
        if (Regex("""\batmos\b""", RegexOption.IGNORE_CASE).containsMatchIn(name)) tags += "Atmos"
        if (Regex("""\bremux\b""", RegexOption.IGNORE_CASE).containsMatchIn(name)) tags += "Remux"
        if (Regex("""\bimax\b""", RegexOption.IGNORE_CASE).containsMatchIn(name)) tags += "IMAX"
        if (Regex("""\b(x265|h\.?265|hevc)\b""", RegexOption.IGNORE_CASE).containsMatchIn(name)) tags += "HEVC"
        if (Regex("""\bav1\b""", RegexOption.IGNORE_CASE).containsMatchIn(name)) tags += "AV1"
        if (Regex("""\b60fps\b""", RegexOption.IGNORE_CASE).containsMatchIn(name)) tags += "60fps"
        return tags
    }

    private fun stripNoise(raw: String): String {
        val withoutExt = raw.replace(VIDEO_EXT_RE, "")
        val preCleaned = withoutExt
            .replace(BRACKET_SQUARE_RE, " ")
            .replace(BRACKET_CURLY_RE, " ")
            .replace(PAREN_NON_YEAR_RE, " ")
        val noiseMatch = RELEASE_NOISE_RE.find(preCleaned)
        val clipped = if (noiseMatch != null && noiseMatch.range.first > 2) {
            preCleaned.substring(0, noiseMatch.range.first)
        } else {
            preCleaned
        }
        val cleaned = cleanSeparators(clipped.replace(RELEASE_NOISE_RE, " "))
        return cleaned.replace(Regex("""\s+-\s+[A-Za-z0-9]{2,12}$"""), "").trim()
    }

    private fun extractYear(raw: String): Pair<Int?, String> {
        val match = YEAR_RE.find(raw) ?: return null to raw
        val yearStr = match.groupValues[1]
        val year = yearStr.toIntOrNull()
        val index = raw.indexOf(yearStr)
        if (index <= 2) return year to raw
        val rest = raw.substring(0, index).replace(Regex("""[\s._(\[-]+$"""), "")
        return year to rest
    }

    private data class FolderSeasonInfo(
        val seasonNumber: Int? = null,
        val seriesPrefix: String? = null,
        val isExtras: Boolean = false,
    )

    private fun parseFolderInfo(rawName: String): FolderSeasonInfo? {
        val cleaned = cleanSeparators(rawName)
        if (cleaned.isEmpty()) return null
        val hasExtras = EXTRAS_FOLDER_RE.containsMatchIn(cleaned)
        val withoutExtras = cleaned
            .replace(
                Regex(
                    """\b(extras?|bonus|featurettes?|special[\s._-]*features?|behind[\s._-]*the[\s._-]*scenes|deleted[\s._-]*scenes?|bloopers?|interviews?|trailers?|promos?|complete(?:\s+series|\s+season)?)\b""",
                    RegexOption.IGNORE_CASE,
                ),
                " ",
            )
            .replace(Regex("""\s{2,}"""), " ")
            .replace(Regex("""[\s\-–—:]+$"""), "")
            .trim()

        val pureMatch = Regex("""^(?:season|series|sezon|s)\s*0*(\d{1,2})$""", RegexOption.IGNORE_CASE).matchEntire(withoutExtras)
        if (pureMatch != null) {
            return FolderSeasonInfo(
                seasonNumber = pureMatch.groupValues[1].toIntOrNull(),
                isExtras = hasExtras,
            )
        }

        val prefixedMatch = Regex("""^(.*?)[\s\-–—:]+(?:season|sezon|s)\s*0*(\d{1,2})(?:\b.*)?$""", RegexOption.IGNORE_CASE).matchEntire(withoutExtras)
        if (prefixedMatch != null && prefixedMatch.groupValues[1].trim().length >= 2) {
            val prefixRaw = prefixedMatch.groupValues[1]
            val (_, rest) = extractYear(prefixRaw)
            return FolderSeasonInfo(
                seriesPrefix = cleanSeparators(rest.ifBlank { prefixRaw }),
                seasonNumber = prefixedMatch.groupValues[2].toIntOrNull(),
                isExtras = hasExtras,
            )
        }

        if (hasExtras) {
            val prefix = if (withoutExtras.length >= 2 && !GENERIC_FOLDER_RE.matches(withoutExtras.trim())) {
                val (_, rest) = extractYear(withoutExtras)
                cleanSeparators(rest.ifBlank { withoutExtras })
            } else {
                null
            }
            return FolderSeasonInfo(seriesPrefix = prefix, isExtras = true)
        }
        return null
    }

    private fun stripSeasonAndExtrasSuffix(raw: String): String {
        return cleanSeparators(
            raw
                .replace(Regex("""[\s\-–—:]+(?:season|sezon|s)\s*0*\d{1,2}\b.*$""", RegexOption.IGNORE_CASE), "")
                .replace(
                    Regex("""[\s\-–—:]+\b(extras?|bonus|featurettes?|special[\s._-]*features?|complete(?:\s+series)?)\b.*$""", RegexOption.IGNORE_CASE),
                    "",
                ),
        )
    }

    private data class PathInfo(
        val seriesTitle: String? = null,
        val seasonNumber: Int? = null,
        val inTvTree: Boolean = false,
        val inExtrasFolder: Boolean = false,
        val year: Int? = null,
    )

    private fun detectSeriesFromPath(pathParts: List<String>): PathInfo {
        var inTvTree = false
        var inExtrasFolder = false
        var seasonNumber: Int? = null
        var seriesTitle: String? = null
        var year: Int? = null

        for (i in pathParts.indices.reversed()) {
            val part = pathParts[i]
            if (TV_ROOT_FOLDER_RE.matches(part.trim())) {
                inTvTree = true
                continue
            }
            if (GENERIC_FOLDER_RE.matches(part.trim())) {
                if (EXTRAS_FOLDER_RE.containsMatchIn(part)) inExtrasFolder = true
                continue
            }
            val info = parseFolderInfo(part)
            if (info != null) {
                if (info.isExtras) inExtrasFolder = true
                if (seasonNumber == null && info.seasonNumber != null) {
                    seasonNumber = info.seasonNumber
                }
                if (seriesTitle == null && info.seriesPrefix != null) {
                    seriesTitle = titleCase(stripSeasonAndExtrasSuffix(info.seriesPrefix))
                    year = year ?: extractYear(part).first
                }
                continue
            }
            if (seriesTitle == null) {
                val (y, rest) = extractYear(part)
                val stripped = stripSeasonAndExtrasSuffix(rest.ifBlank { part })
                if (stripped.isNotBlank() && !GENERIC_FOLDER_RE.matches(stripped.trim())) {
                    seriesTitle = titleCase(stripped)
                    year = year ?: y
                }
            }
        }
        return PathInfo(seriesTitle, seasonNumber, inTvTree, inExtrasFolder, year)
    }

    private fun normalizeForCompare(input: String): String {
        val mapped = input
            .replace('ł', 'l')
            .replace('Ł', 'L')
            .replace("ß", "ss")
        val decomposed = java.text.Normalizer.normalize(mapped, java.text.Normalizer.Form.NFD)
        return decomposed
            .replace(Regex("""[\u0300-\u036f]+"""), "")
            .lowercase(Locale.US)
            .replace(Regex("""[^a-z0-9]+"""), " ")
            .trim()
    }

    private fun levenshtein(a: String, b: String, maxDist: Int = 3): Int {
        if (a == b) return 0
        if (kotlin.math.abs(a.length - b.length) > maxDist) return maxDist + 1
        val prev = IntArray(b.length + 1) { it }
        val curr = IntArray(b.length + 1)
        for (i in 1..a.length) {
            curr[0] = i
            var rowMin = curr[0]
            for (j in 1..b.length) {
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                curr[j] = minOf(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
                if (curr[j] < rowMin) rowMin = curr[j]
            }
            if (rowMin > maxDist) return maxDist + 1
            curr.copyInto(prev)
        }
        return prev[b.length]
    }

    private fun extractDigitSignature(normalized: String): String =
        Regex("""\d+""").findAll(normalized).joinToString("-") { it.value }

    private fun isFuzzySameSeriesTitle(a: String, b: String, sameFolder: Boolean): Boolean {
        val na = normalizeForCompare(a)
        val nb = normalizeForCompare(b)
        if (na.isEmpty() || nb.isEmpty()) return false
        if (na == nb) return true

        val ca = na.replace(Regex("""\s+"""), "")
        val cb = nb.replace(Regex("""\s+"""), "")
        if (ca == cb) return true

        val minLen = minOf(ca.length, cb.length)
        val maxLen = maxOf(ca.length, cb.length)

        if (sameFolder) {
            if (minLen >= 3 && (na.contains(nb) || nb.contains(na))) return true

            val aInitials = na.split(" ").filter { it.isNotEmpty() }.joinToString("") { it.take(1) }
            val bInitials = nb.split(" ").filter { it.isNotEmpty() }.joinToString("") { it.take(1) }
            val aCompact = na.replace(Regex("""\d+$"""), "").replace(Regex("""\s+"""), "")
            val bCompact = nb.replace(Regex("""\d+$"""), "").replace(Regex("""\s+"""), "")
            if (aCompact.length in 2..5 && bInitials.contains(aCompact)) return true
            if (bCompact.length in 2..5 && aInitials.contains(bCompact)) return true

            if (extractDigitSignature(na) != extractDigitSignature(nb)) return false
            val allowed = if (maxLen >= 10) 2 else 1
            if (minLen >= 5 && levenshtein(ca, cb, allowed) <= allowed) return true
            return false
        }

        if (extractDigitSignature(na) != extractDigitSignature(nb)) return false
        if (ca[0] != cb[0]) return false
        if (minLen >= 7 && levenshtein(ca, cb, 1) <= 1) return true
        if (minLen >= 12) {
            val d = levenshtein(ca, cb, 2)
            if (d <= 2 && 1.0 - d.toDouble() / maxLen >= 0.85) return true
        }
        return false
    }

    private fun getCanonicalSeriesFolderKey(folderPath: String): String? {
        val parts = folderPath.split(" / ").map { it.trim() }.filter { it.isNotEmpty() }.toMutableList()
        while (parts.isNotEmpty()) {
            val last = parts.last()
            if (TV_ROOT_FOLDER_RE.matches(last) || GENERIC_FOLDER_RE.matches(last)) {
                return null
            }
            val info = parseFolderInfo(last)
            if (info != null && info.seriesPrefix == null) {
                parts.removeAt(parts.lastIndex)
                continue
            }
            if (info?.seriesPrefix != null) {
                parts[parts.lastIndex] = info.seriesPrefix
            }
            break
        }
        if (parts.isEmpty()) return null
        val leafRaw = parts.last()
        val (_, rest) = extractYear(leafRaw)
        val leaf = stripSeasonAndExtrasSuffix(rest.ifBlank { leafRaw })
        if (leaf.isEmpty() || GENERIC_FOLDER_RE.matches(leaf) || TV_ROOT_FOLDER_RE.matches(leaf)) return null
        return parts.mapIndexed { idx, p ->
            normalizeForCompare(if (idx == parts.lastIndex) leaf else p)
        }.filter { it.isNotEmpty() }.joinToString("/")
    }

    private fun stripLeadingSeriesPrefix(
        rawTitle: String,
        candidateSeries: List<String?>,
    ): String {
        val cleaned = cleanSeparators(rawTitle)
        val tokens = cleaned.split(Regex("""\s+""")).filter { it.isNotEmpty() }
        for (series in candidateSeries) {
            if (series.isNullOrBlank()) continue
            val seriesNorm = normalizeForCompare(series)
            if (seriesNorm.isEmpty()) continue
            val k = seriesNorm.split(" ").count { it.isNotEmpty() }
            if (k > 0 && tokens.size > k) {
                val prefix = tokens.take(k).joinToString(" ")
                if (isFuzzySameSeriesTitle(prefix, series, sameFolder = true)) {
                    val rest = tokens.drop(k).joinToString(" ")
                        .replace(Regex("""^[\s\-–—:,.;]+"""), "")
                        .trim()
                    if (rest.length >= 2) return rest
                }
            }
        }
        return cleaned
    }

    fun parseMediaFile(file: MediaFile): ParsedMeta {
        val resolution = detectResolution(file.name, file.width, file.height)
        val tags = extractTechnicalTags(file.name)
        val withoutExt = file.name.replace(VIDEO_EXT_RE, "")
        val pathParts = file.folderPath.split(" / ").map { it.trim() }.filter { it.isNotEmpty() }
        val pathInfo = detectSeriesFromPath(pathParts)
        val isSample = SAMPLE_RE.containsMatchIn(withoutExt) && (file.durationMs <= 0L || file.durationMs < 5 * 60 * 1000L)
        val fileLooksExtra = EXTRA_KEYWORDS_RE.containsMatchIn(withoutExt)

        fun pickBestSeriesTitle(fromFile: String): String {
            val cleanFile = stripSeasonAndExtrasSuffix(fromFile)
            val cleanFolder = pathInfo.seriesTitle?.let { stripSeasonAndExtrasSuffix(it) }.orEmpty()
            if (cleanFolder.isNotEmpty() && cleanFile.isNotEmpty()) {
                val cf = normalizeForCompare(cleanFolder)
                val fl = normalizeForCompare(cleanFile)
                if (cf.contains(fl) && cf.length >= fl.length) return titleCase(cleanFolder)
                if (fl.contains(cf) && fl.length > cf.length) return titleCase(cleanFile)
                val flCompact = fl.replace(Regex("""\d+$"""), "").replace(Regex("""\s+"""), "")
                val initials = cf.split(" ").filter { it.isNotEmpty() }.joinToString("") { it.take(1) }
                if (flCompact.length in 2..5 && initials.contains(flCompact)) {
                    return titleCase(cleanFolder)
                }
                if (isFuzzySameSeriesTitle(cleanFile, cleanFolder, sameFolder = true)) {
                    if (cleanFile.contains(':') && !cleanFolder.contains(':')) return titleCase(cleanFile)
                    if (cleanFolder.contains(':') && !cleanFile.contains(':')) return titleCase(cleanFolder)
                    return titleCase(if (cleanFile.length >= cleanFolder.length) cleanFile else cleanFolder)
                }
            }
            return titleCase(cleanFile.ifEmpty { cleanFolder.ifEmpty { "Untitled Series" } })
        }

        if (isSample) {
            return ParsedMeta(
                cleanTitle = titleCase(stripNoise(withoutExt).ifEmpty { file.name }),
                resolution = resolution,
                tags = tags,
                isEpisode = false,
                isExtra = true,
                isSample = true,
                seriesTitle = pathInfo.seriesTitle,
            )
        }

        val hasExplicitSe = HAS_EXPLICIT_SE_RE.containsMatchIn(withoutExt)
        if ((pathInfo.inExtrasFolder || fileLooksExtra) && !hasExplicitSe) {
            val prefixMatch = Regex("""^(.*?)[\s._-]+(?:season|sezon|s)\s*0*(\d{1,2})\b""", RegexOption.IGNORE_CASE).find(withoutExt)
            val inferredSeries = pathInfo.seriesTitle ?: prefixMatch?.let {
                titleCase(stripSeasonAndExtrasSuffix(it.groupValues[1]))
            }
            val inferredSeason = pathInfo.seasonNumber ?: prefixMatch?.groupValues?.get(2)?.toIntOrNull()
            return ParsedMeta(
                cleanTitle = titleCase(stripNoise(withoutExt).ifEmpty { cleanSeparators(withoutExt).ifEmpty { file.name } }),
                year = pathInfo.year,
                resolution = resolution,
                tags = tags,
                isEpisode = false,
                isExtra = true,
                seriesTitle = inferredSeries?.takeIf { !GENERIC_FOLDER_RE.matches(it.trim()) },
                seasonNumber = inferredSeason,
            )
        }

        SE_RE.matchEntire(withoutExt)?.let { m ->
            val rawSeries = stripSeasonAndExtrasSuffix(stripNoise(m.groupValues[1]))
            val (year, rest) = extractYear(rawSeries)
            val series = pickBestSeriesTitle(rest.ifBlank { rawSeries })
            val seasonNumber = m.groupValues[2].toIntOrNull() ?: 1
            val episodeNumber = m.groupValues[3].toIntOrNull() ?: 1
            val epRest = stripNoise(m.groupValues[4])
            val epTitle = if (epRest.length >= 2) titleCase(epRest) else "Episode $episodeNumber"
            return ParsedMeta(
                cleanTitle = epTitle,
                year = year ?: pathInfo.year,
                resolution = resolution,
                tags = tags,
                isEpisode = true,
                seriesTitle = series,
                seasonNumber = seasonNumber,
                episodeNumber = episodeNumber,
                episodeTitle = epTitle,
            )
        }

        X_RE.matchEntire(withoutExt)?.let { m ->
            val rawSeries = stripSeasonAndExtrasSuffix(stripNoise(m.groupValues[1]))
            val (year, rest) = extractYear(rawSeries)
            val series = pickBestSeriesTitle(rest.ifBlank { rawSeries })
            val seasonNumber = m.groupValues[2].toIntOrNull() ?: 1
            val episodeNumber = m.groupValues[3].toIntOrNull() ?: 1
            val epRest = stripNoise(m.groupValues[4])
            val epTitle = if (epRest.length >= 2) titleCase(epRest) else "Episode $episodeNumber"
            return ParsedMeta(
                cleanTitle = epTitle,
                year = year ?: pathInfo.year,
                resolution = resolution,
                tags = tags,
                isEpisode = true,
                seriesTitle = series,
                seasonNumber = seasonNumber,
                episodeNumber = episodeNumber,
                episodeTitle = epTitle,
            )
        }

        val epNumStartRe = Regex("""^(?:(?:ep(?:isode)?|odc(?:inek)?)[\s._-]*)?0*(\d{1,3})[\s._\-–—]+(.*)$""", RegexOption.IGNORE_CASE)
        val epNumMidRe = Regex("""^(?:.*?[\s._-]+)(?:ep(?:isode)?|odc(?:inek)?)[\s._-]*0*(\d{1,3})[\s._\-–—]+(.*)$""", RegexOption.IGNORE_CASE)

        if (pathInfo.seasonNumber != null && pathInfo.seriesTitle != null) {
            val strippedForEp = stripLeadingSeriesPrefix(stripNoise(withoutExt), listOf(pathInfo.seriesTitle))
            val epNumMatch = epNumStartRe.matchEntire(withoutExt)
                ?: epNumStartRe.matchEntire(strippedForEp)
                ?: epNumMidRe.matchEntire(withoutExt)
            if (epNumMatch != null) {
                var epNum = epNumMatch.groupValues[1].toIntOrNull() ?: 0
                if (epNum >= 100 && epNum / 100 == pathInfo.seasonNumber) {
                    epNum %= 100
                }
                val epTitleRaw = stripNoise(epNumMatch.groupValues[2])
                val epTitle = if (epTitleRaw.length >= 2) titleCase(epTitleRaw) else "Episode $epNum"
                return ParsedMeta(
                    cleanTitle = epTitle,
                    year = pathInfo.year,
                    resolution = resolution,
                    tags = tags,
                    isEpisode = true,
                    seriesTitle = pathInfo.seriesTitle,
                    seasonNumber = pathInfo.seasonNumber,
                    episodeNumber = epNum,
                    episodeTitle = epTitle,
                )
            }
            val rawFallback = stripNoise(withoutExt).ifEmpty { cleanSeparators(withoutExt).ifEmpty { file.name } }
            val fallbackTitle = titleCase(stripLeadingSeriesPrefix(rawFallback, listOf(pathInfo.seriesTitle)).ifEmpty { rawFallback })
            return ParsedMeta(
                cleanTitle = fallbackTitle,
                year = pathInfo.year,
                resolution = resolution,
                tags = tags,
                isEpisode = true,
                seriesTitle = pathInfo.seriesTitle,
                seasonNumber = pathInfo.seasonNumber,
                episodeNumber = 0,
                episodeTitle = fallbackTitle,
            )
        }

        if (pathInfo.inTvTree && pathInfo.seriesTitle != null) {
            val strippedForEp = stripLeadingSeriesPrefix(stripNoise(withoutExt), listOf(pathInfo.seriesTitle))
            val epNumMatch = epNumStartRe.matchEntire(withoutExt)
                ?: epNumStartRe.matchEntire(strippedForEp)
                ?: epNumMidRe.matchEntire(withoutExt)
            val rawFallback = stripNoise(withoutExt).ifEmpty { cleanSeparators(withoutExt).ifEmpty { file.name } }
            val epTitle = titleCase(
                if (epNumMatch != null) {
                    stripNoise(epNumMatch.groupValues[2]).ifEmpty { "Episode ${epNumMatch.groupValues[1].toInt()}" }
                } else {
                    stripLeadingSeriesPrefix(rawFallback, listOf(pathInfo.seriesTitle)).ifEmpty { rawFallback }
                },
            )
            return ParsedMeta(
                cleanTitle = epTitle,
                year = pathInfo.year,
                resolution = resolution,
                tags = tags,
                isEpisode = true,
                seriesTitle = pathInfo.seriesTitle,
                seasonNumber = 1,
                episodeNumber = epNumMatch?.groupValues?.get(1)?.toIntOrNull() ?: 0,
                episodeTitle = epTitle,
            )
        }

        val (year, rest) = extractYear(withoutExt)
        val cleaned = stripNoise(rest.ifBlank { withoutExt }).ifEmpty { cleanSeparators(withoutExt).ifEmpty { file.name } }
        return ParsedMeta(
            cleanTitle = titleCase(cleaned),
            year = year,
            resolution = resolution,
            tags = tags,
            isEpisode = false,
        )
    }

    fun slugify(input: String): String =
        normalizeForCompare(input).replace(Regex("""\s+"""), "-")

    private fun inferDimensionsAndGenres(
        title: String,
        folderPath: String,
        durationSec: Int,
        isSeries: Boolean,
    ): Pair<Dimensions, List<String>> {
        val haystack = "$title $folderPath".lowercase(Locale.US)
        val genres = mutableListOf<String>()
        var pace: String? = null
        var mood: String? = null
        var complexity: String? = null

        if (Regex("""sci[\s-]?fi|science fiction|space|cyber""").containsMatchIn(haystack)) {
            genres += "Sci-Fi"
            mood = mood ?: "Atmospheric"
            complexity = complexity ?: "Layered"
        }
        if (Regex("""thriller|mystery|noir|crime|detective""").containsMatchIn(haystack)) {
            genres += "Thriller"
            mood = mood ?: "Intense"
            complexity = complexity ?: "Layered"
        }
        if (Regex("""horror|ghost|haunt|slasher""").containsMatchIn(haystack)) {
            genres += "Horror"
            mood = mood ?: "Intense"
            pace = pace ?: "Steady"
        }
        if (Regex("""comedy|sitcom|stand[\s-]?up|funny""").containsMatchIn(haystack)) {
            genres += "Comedy"
            mood = mood ?: "Light"
            complexity = complexity ?: "Relaxed"
        }
        if (Regex("""docu|documentary|nature|history|essay""").containsMatchIn(haystack)) {
            genres += "Documentary"
            pace = pace ?: "Steady"
            complexity = complexity ?: "Layered"
        }
        if (Regex("""action|adventure|marvel|heist""").containsMatchIn(haystack)) {
            genres += "Action"
            pace = pace ?: "Brisk"
            mood = mood ?: "Intense"
        }
        if (Regex("""drama|indie|arthouse|criterion|a24""").containsMatchIn(haystack)) {
            genres += "Drama"
            pace = pace ?: "Contemplative"
            mood = mood ?: "Atmospheric"
        }
        if (Regex("""romance|family|animation|anime|ghibli|pixar""").containsMatchIn(haystack)) {
            genres += if (haystack.contains("anim")) "Animation" else "Family"
            mood = mood ?: "Warm"
        }

        if (pace == null && durationSec > 0) {
            pace = when {
                isSeries || durationSec < 45 * 60 -> "Brisk"
                durationSec > 135 * 60 -> "Contemplative"
                else -> "Steady"
            }
        }
        if (complexity == null && durationSec > 150 * 60) {
            complexity = "Layered"
        }
        return Dimensions(pace, mood, complexity) to genres
    }

    private data class SeriesBucket(
        var title: String,
        var titleFromExplicit: Boolean = false,
        val seriesFolderKeys: MutableSet<String> = mutableSetOf(),
        val parentIds: MutableSet<String> = mutableSetOf(),
        var year: Int? = null,
        val folderPath: String,
        var resolutionRank: Int = 0,
        var resolution: String = "",
        val tags: MutableSet<String> = linkedSetOf(),
        val episodes: MutableList<LibraryEpisode> = mutableListOf(),
        val extras: MutableList<LibraryExtra> = mutableListOf(),
        var latestModified: Long = 0L,
        var thumbFileId: String = "",
    )

    private fun parseModifiedMs(modifiedTime: String): Long = try {
        Instant.parse(modifiedTime).toEpochMilli()
    } catch (_: Exception) {
        0L
    }

    fun buildLibraryItems(
        files: List<MediaFile>,
        userMetaMap: Map<String, ItemUserMeta> = emptyMap(),
    ): List<LibraryItem> {
        val movies = mutableListOf<LibraryMovie>()
        val buckets = mutableListOf<SeriesBucket>()
        val pendingExtras = mutableListOf<Triple<MediaFile, ParsedMeta, Int>>()
        val pendingStandalone = mutableListOf<Triple<MediaFile, ParsedMeta, Pair<Int, Long>>>()

        // Match series by exact slug, same-folder fuzzy match (handles typos like "Harry Poter" vs "Harry Potter"), or strict cross-folder fuzzy match
        fun ensureBucket(
            title: String,
            file: MediaFile,
            modMs: Long,
            resolution: String,
            tags: List<String>,
            year: Int?,
            fromExplicit: Boolean,
        ): SeriesBucket {
            val slug = slugify(title).ifEmpty { slugify(file.parentId) }
            val folderKey = getCanonicalSeriesFolderKey(file.folderPath)
            val existing = buckets.firstOrNull { slugify(it.title).ifEmpty { slugify(it.thumbFileId) } == slug }
                ?: folderKey?.let { fk ->
                    buckets.firstOrNull { fk in it.seriesFolderKeys && isFuzzySameSeriesTitle(title, it.title, sameFolder = true) }
                }
                ?: buckets.firstOrNull { isFuzzySameSeriesTitle(title, it.title, sameFolder = false) }
            if (existing == null) {
                return SeriesBucket(
                    title = title,
                    titleFromExplicit = fromExplicit,
                    seriesFolderKeys = if (folderKey != null) mutableSetOf(folderKey) else mutableSetOf(),
                    parentIds = if (file.parentId.isNotEmpty() && file.parentId != "root") mutableSetOf(file.parentId) else mutableSetOf(),
                    year = year,
                    folderPath = file.folderPath,
                    resolutionRank = RESOLUTION_RANK[resolution] ?: 0,
                    resolution = resolution,
                    tags = tags.toMutableSet(),
                    latestModified = modMs,
                    thumbFileId = file.id,
                ).also { buckets.add(it) }
            }
            if (folderKey != null) existing.seriesFolderKeys.add(folderKey)
            if (file.parentId.isNotEmpty() && file.parentId != "root") existing.parentIds.add(file.parentId)
            // Prefer canonical title with punctuation or explicit SxxExx source over folder/typo fallback
            when {
                title.contains(":") && !existing.title.contains(":") -> {
                    existing.title = title
                    if (fromExplicit) existing.titleFromExplicit = true
                }
                fromExplicit && !existing.titleFromExplicit && title.length >= existing.title.length - 1 -> {
                    existing.title = title
                    existing.titleFromExplicit = true
                }
                fromExplicit == existing.titleFromExplicit &&
                    title.length > existing.title.length &&
                    isFuzzySameSeriesTitle(title, existing.title, sameFolder = true) -> {
                    existing.title = title
                }
            }
            if (existing.year == null && year != null) existing.year = year
            val rank = RESOLUTION_RANK[resolution] ?: 0
            if (rank > existing.resolutionRank) {
                existing.resolutionRank = rank
                existing.resolution = resolution
            }
            existing.tags.addAll(tags)
            if (modMs > existing.latestModified) existing.latestModified = modMs
            if (file.hasThumbnail) existing.thumbFileId = file.id
            return existing
        }

        for (file in files) {
            val parsed = parseMediaFile(file)
            val durationSec = if (file.durationMs > 0L) (file.durationMs / 1000L).toInt() else 0
            val modMs = parseModifiedMs(file.modifiedTime)
            if (parsed.isSample) continue
            if (parsed.isExtra) {
                pendingExtras += Triple(file, parsed, durationSec)
                continue
            }

            if (parsed.isEpisode && parsed.seriesTitle != null) {
                val seasonNum = parsed.seasonNumber ?: 1
                val epNum = parsed.episodeNumber ?: 1
                val fromExplicit = HAS_EXPLICIT_SE_RE.containsMatchIn(file.name.replace(VIDEO_EXT_RE, ""))
                val bucket = ensureBucket(
                    parsed.seriesTitle,
                    file,
                    modMs,
                    parsed.resolution,
                    parsed.tags,
                    parsed.year,
                    fromExplicit,
                )
                bucket.episodes += LibraryEpisode(
                    id = file.id,
                    title = parsed.episodeTitle ?: "Episode $epNum",
                    seasonNumber = seasonNum,
                    episodeNumber = epNum,
                    file = file,
                    parsed = parsed,
                    durationSec = durationSec,
                )
            } else {
                pendingStandalone += Triple(file, parsed, durationSec to modMs)
            }
        }

        // Pass 2: promote standalone sibling files living inside a show's own folder (e.g. directly connected "Harry Poter" folder without "Seriale" parent)
        for ((file, parsed, timing) in pendingStandalone) {
            val (durationSec, modMs) = timing
            val folderKey = getCanonicalSeriesFolderKey(file.folderPath)
            val matchingBuckets = if (folderKey != null) {
                buckets.filter { b ->
                    folderKey in b.seriesFolderKeys ||
                        (file.parentId.isNotEmpty() && file.parentId != "root" && file.parentId in b.parentIds)
                }
            } else {
                emptyList()
            }

            if (matchingBuckets.size == 1) {
                val bucket = matchingBuckets.first()
                val folderLeaf = folderKey?.substringAfterLast('/').orEmpty()
                val strippedTitle = stripLeadingSeriesPrefix(parsed.cleanTitle, listOf(bucket.title, folderLeaf))
                val prefixMatched = strippedTitle != cleanSeparators(parsed.cleanTitle)
                if (isFuzzySameSeriesTitle(folderLeaf, bucket.title, sameFolder = true) || prefixMatched) {
                    val pathParts = file.folderPath.split(" / ").map { it.trim() }.filter { it.isNotEmpty() }
                    val pathInfo = detectSeriesFromPath(pathParts)
                    val epTitle = titleCase(strippedTitle.ifEmpty { parsed.cleanTitle })
                    val seasonNum = pathInfo.seasonNumber ?: 1
                    bucket.episodes += LibraryEpisode(
                        id = file.id,
                        title = epTitle,
                        seasonNumber = seasonNum,
                        episodeNumber = 0,
                        file = file,
                        parsed = parsed.copy(
                            cleanTitle = epTitle,
                            isEpisode = true,
                            seriesTitle = bucket.title,
                            seasonNumber = seasonNum,
                            episodeNumber = 0,
                            episodeTitle = epTitle,
                        ),
                        durationSec = durationSec,
                    )
                    val rank = RESOLUTION_RANK[parsed.resolution] ?: 0
                    if (rank > bucket.resolutionRank) {
                        bucket.resolutionRank = rank
                        bucket.resolution = parsed.resolution
                    }
                    bucket.tags.addAll(parsed.tags)
                    if (modMs > bucket.latestModified) bucket.latestModified = modMs
                    if (file.hasThumbnail) bucket.thumbFileId = file.id
                    continue
                }
            }

            val itemId = "movie:${file.id}"
            val override = userMetaMap[itemId]
            val (inferredDims, inferredGenres) = inferDimensionsAndGenres(parsed.cleanTitle, file.folderPath, durationSec, false)
            val hasUserDims = override?.dimensions?.let { it.pace != null || it.mood != null || it.complexity != null } == true
            movies += LibraryMovie(
                id = itemId,
                title = override?.title ?: parsed.cleanTitle,
                year = override?.year ?: parsed.year,
                resolution = parsed.resolution,
                tags = parsed.tags,
                folderPath = file.folderPath,
                file = file,
                durationSec = durationSec,
                addedAt = modMs,
                dimensions = if (hasUserDims) override!!.dimensions!! else inferredDims,
                genres = override?.genres?.takeIf { it.isNotEmpty() } ?: inferredGenres,
                overview = override?.overview.orEmpty(),
                directorNote = override?.directorNote.orEmpty(),
                inferredDimensions = override?.manuallyTagged != true,
                primaryFileId = file.id,
            )
        }

        // Attach extras to matching series buckets (never pollute Movies)
        for ((file, parsed, durationSec) in pendingExtras) {
            val seriesTitle = parsed.seriesTitle ?: continue
            val extraSlug = slugify(seriesTitle)
            val extraFolderKey = getCanonicalSeriesFolderKey(file.folderPath)
            var target = buckets.firstOrNull { slugify(it.title) == extraSlug }
                ?: extraFolderKey?.let { fk ->
                    buckets.firstOrNull { fk in it.seriesFolderKeys && isFuzzySameSeriesTitle(seriesTitle, it.title, sameFolder = true) }
                }
                ?: buckets.firstOrNull { isFuzzySameSeriesTitle(seriesTitle, it.title, sameFolder = true) }
            if (target == null && extraSlug.isNotEmpty()) {
                val extraTokens = extraSlug.split("-").filter { it.length >= 2 }
                for (bucket in buckets) {
                    val bSlug = slugify(bucket.title)
                    if (bSlug.isNotEmpty() && (bSlug.contains(extraSlug) || extraSlug.contains(bSlug))) {
                        target = bucket
                        break
                    }
                    val bTokens = bSlug.split("-")
                    val initials = bTokens.joinToString("") { it.take(1) }
                    val lastToken = extraTokens.lastOrNull()
                    if (lastToken != null &&
                        Regex("""^[a-z]{2,}\d?$""").matches(lastToken) &&
                        initials.contains(lastToken.replace(Regex("""\d+$"""), "")) &&
                        bSlug.contains(extraTokens.firstOrNull().orEmpty())
                    ) {
                        target = bucket
                        break
                    }
                }
            }
            target?.extras?.add(
                LibraryExtra(
                    id = file.id,
                    title = parsed.cleanTitle,
                    file = file,
                    durationSec = durationSec,
                    resolution = parsed.resolution,
                    seasonNumber = parsed.seasonNumber,
                ),
            )
        }

        val usedSlugs = mutableSetOf<String>()
        val seriesList = buckets.mapNotNull { bucket ->
            if (bucket.episodes.isEmpty() && bucket.extras.isEmpty()) return@mapNotNull null
            val seasons = bucket.episodes
                .groupBy { it.seasonNumber }
                .entries
                .sortedBy { it.key }
                .map { (seasonNum, eps) ->
                    val sorted = eps.sortedWith { a, b ->
                        when {
                            a.episodeNumber > 0 && b.episodeNumber > 0 && a.episodeNumber != b.episodeNumber ->
                                a.episodeNumber.compareTo(b.episodeNumber)
                            a.episodeNumber > 0 && b.episodeNumber == 0 -> -1
                            b.episodeNumber > 0 && a.episodeNumber == 0 -> 1
                            else -> a.file.name.compareTo(b.file.name, ignoreCase = true)
                        }
                    }
                    var nextNum = (sorted.maxOfOrNull { it.episodeNumber }?.coerceAtLeast(0) ?: 0) + 1
                    val normalized = sorted.map { ep ->
                        if (ep.episodeNumber > 0) {
                            ep
                        } else {
                            val assigned = nextNum
                            nextNum += 1
                            ep.copy(episodeNumber = assigned)
                        }
                    }
                    LibrarySeason(seasonNumber = seasonNum, episodes = normalized)
                }

            val baseSlug = slugify(bucket.title).ifEmpty { slugify(bucket.thumbFileId) }.ifEmpty { "series" }
            var slug = baseSlug
            var suffix = 2
            while (!usedSlugs.add(slug)) {
                slug = "$baseSlug-$suffix"
                suffix += 1
            }

            val itemId = "series:$slug"
            val override = userMetaMap[itemId]
            val avgDuration = if (bucket.episodes.isNotEmpty()) {
                bucket.episodes.sumOf { it.durationSec } / bucket.episodes.size
            } else {
                0
            }
            val (inferredDims, inferredGenres) = inferDimensionsAndGenres(bucket.title, bucket.folderPath, avgDuration, true)
            val hasUserDims = override?.dimensions?.let { it.pace != null || it.mood != null || it.complexity != null } == true

            LibrarySeries(
                id = itemId,
                title = override?.title ?: bucket.title,
                year = override?.year ?: bucket.year,
                resolution = bucket.resolution,
                tags = bucket.tags.toList(),
                folderPath = bucket.folderPath,
                seasons = seasons,
                extras = bucket.extras.sortedWith(compareBy({ it.seasonNumber ?: 99 }, { it.title })),
                episodeCount = bucket.episodes.size,
                primaryFileId = seasons.firstOrNull()?.episodes?.firstOrNull()?.id ?: bucket.thumbFileId,
                addedAt = bucket.latestModified,
                dimensions = if (hasUserDims) override!!.dimensions!! else inferredDims,
                genres = override?.genres?.takeIf { it.isNotEmpty() } ?: inferredGenres,
                overview = override?.overview.orEmpty(),
                directorNote = override?.directorNote.orEmpty(),
                inferredDimensions = override?.manuallyTagged != true,
            )
        }

        return (movies + seriesList).sortedByDescending { it.addedAt }
    }

    fun computeUpNext(
        items: List<LibraryItem>,
        progressMap: Map<String, WatchProgress>,
    ): List<UpNextEntry> {
        val entries = mutableListOf<UpNextEntry>()
        for (item in items) {
            when (item) {
                is LibraryMovie -> {
                    val p = progressMap[item.file.id]
                    if (p != null && p.positionSec >= 10.0 && !p.completed) {
                        entries += UpNextEntry(
                            key = "resume:${item.file.id}",
                            item = item,
                            file = item.file,
                            progress = p,
                            reason = "resume",
                            sortTime = p.updatedAt,
                        )
                    }
                }
                is LibrarySeries -> {
                    val allEps = item.allEpisodes
                    if (allEps.isEmpty()) continue
                    var lastActivity = 0L
                    var resumeEp: LibraryEpisode? = null
                    var lastCompletedIdx = -1

                    allEps.forEachIndexed { idx, ep ->
                        val p = progressMap[ep.id] ?: return@forEachIndexed
                        if (p.updatedAt > lastActivity) lastActivity = p.updatedAt
                        if (!p.completed && p.positionSec >= 10.0) {
                            if (resumeEp == null || p.updatedAt > (progressMap[resumeEp!!.id]?.updatedAt ?: 0L)) {
                                resumeEp = ep
                            }
                        } else if (p.completed && idx > lastCompletedIdx) {
                            lastCompletedIdx = idx
                        }
                    }

                    val activeResume = resumeEp
                    if (activeResume != null) {
                        val p = progressMap[activeResume.id]
                        entries += UpNextEntry(
                            key = "resume:${activeResume.id}",
                            item = item,
                            file = activeResume.file,
                            episode = activeResume,
                            progress = p,
                            reason = "resume",
                            sortTime = p?.updatedAt ?: lastActivity,
                        )
                    } else if (lastCompletedIdx in 0 until allEps.lastIndex) {
                        val nextEp = allEps[lastCompletedIdx + 1]
                        if (progressMap[nextEp.id]?.completed != true) {
                            entries += UpNextEntry(
                                key = "next:${nextEp.id}",
                                item = item,
                                file = nextEp.file,
                                episode = nextEp,
                                progress = progressMap[nextEp.id],
                                reason = "next-episode",
                                sortTime = lastActivity,
                            )
                        }
                    }
                }
            }
        }
        return entries.sortedByDescending { it.sortTime }
    }

    fun getItemWatchStatus(
        item: LibraryItem,
        progressMap: Map<String, WatchProgress>,
    ): String = when (item) {
        is LibraryMovie -> {
            val p = progressMap[item.file.id]
            when {
                p == null -> "unwatched"
                p.completed -> "completed"
                p.positionSec >= 10.0 -> "in-progress"
                else -> "unwatched"
            }
        }
        is LibrarySeries -> {
            val eps = item.allEpisodes
            val completed = eps.count { progressMap[it.id]?.completed == true }
            val anyProgress = eps.any { (progressMap[it.id]?.positionSec ?: 0.0) >= 10.0 }
            when {
                eps.isNotEmpty() && completed == eps.size -> "completed"
                completed > 0 || anyProgress -> "in-progress"
                else -> "unwatched"
            }
        }
    }

    fun filterAndSortItems(
        items: List<LibraryItem>,
        filters: LibraryFilters,
        progressMap: Map<String, WatchProgress>,
        artworkMap: Map<String, ArtworkMetadata> = emptyMap(),
    ): List<LibraryItem> {
        val q = filters.query.trim().lowercase(Locale.US)
        return items.filter { item ->
            if (filters.kind != "all" && item.kind != filters.kind) return@filter false
            if (filters.pace != "all" && item.dimensions.pace != filters.pace) return@filter false
            if (filters.mood != "all" && item.dimensions.mood != filters.mood) return@filter false
            if (filters.complexity != "all" && item.dimensions.complexity != filters.complexity) return@filter false
            if (filters.resolution != "all" && item.resolution != filters.resolution) return@filter false
            if (filters.status != "all" && getItemWatchStatus(item, progressMap) != filters.status) return@filter false
            if (q.isNotEmpty()) {
                val art = artworkMap[item.id]
                val haystack = buildString {
                    append(item.title).append(' ')
                    append(item.genres.joinToString(" ")).append(' ')
                    append(art?.cast.orEmpty()).append(' ')
                    append(art?.matchedTitle.orEmpty()).append(' ')
                    append(item.folderPath)
                }.lowercase(Locale.US)
                if (!haystack.contains(q)) return@filter false
            }
            true
        }.let { list ->
            when (filters.sort) {
                "title" -> list.sortedBy { it.title.lowercase(Locale.US) }
                "year" -> list.sortedByDescending { it.year ?: 0 }
                "duration" -> list.sortedByDescending {
                    when (it) {
                        is LibraryMovie -> it.durationSec
                        is LibrarySeries -> it.episodeCount * 2700
                    }
                }
                else -> list.sortedByDescending { it.addedAt }
            }
        }
    }

    fun computeSeriesState(
        item: LibrarySeries,
        progressMap: Map<String, WatchProgress>,
    ): SeriesStateRecord? {
        val eps = item.allEpisodes
        if (eps.isEmpty()) return null
        var completedCount = 0
        var lastEp = eps.first()
        var lastTs = 0L
        for (ep in eps) {
            val p = progressMap[ep.id] ?: continue
            if (p.completed) completedCount += 1
            if (p.updatedAt >= lastTs) {
                lastTs = p.updatedAt
                lastEp = ep
            }
        }
        if (lastTs == 0L) return null
        val nextEp = if (progressMap[lastEp.id]?.completed == true) {
            val idx = eps.indexOfFirst { it.id == lastEp.id }
            eps.drop(idx + 1).firstOrNull { progressMap[it.id]?.completed != true }
        } else {
            lastEp
        }
        return SeriesStateRecord(
            seriesKey = item.id,
            seriesTitle = item.title,
            lastFileId = lastEp.id,
            lastSeason = lastEp.seasonNumber,
            lastEpisode = lastEp.episodeNumber,
            nextFileId = nextEp?.id,
            nextSeason = nextEp?.seasonNumber,
            nextEpisode = nextEp?.episodeNumber,
            completedCount = completedCount,
            updatedAt = lastTs,
        )
    }

    fun extractImdbId(input: String): String? =
        Regex("""\b(tt\d{6,10})\b""", RegexOption.IGNORE_CASE)
            .find(input.trim())
            ?.groupValues
            ?.get(1)
            ?.lowercase(Locale.US)
}
