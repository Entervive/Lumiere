package pl.entervive.lumaire.core.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MediaParserTest {
    @Test
    fun parsesMovieWithYearAndReleaseNoise() {
        val file = MediaFile(
            id = "m1",
            name = "[GROUP] Blade.Runner.2049.2017.2160p.UHD.BluRay.x265.{HDR}.Atmos.mkv",
            mimeType = "video/x-matroska",
            durationMs = 9800_000L,
            folderPath = "Movies",
        )
        val parsed = MediaParser.parseMediaFile(file)
        assertFalse(parsed.isEpisode)
        assertFalse(parsed.isExtra)
        assertEquals("Blade Runner 2049", parsed.cleanTitle)
        assertEquals(2017, parsed.year)
        assertEquals("4K", parsed.resolution)
        assertTrue(parsed.tags.contains("HDR"))
        assertTrue(parsed.tags.contains("Atmos"))
        assertTrue(parsed.tags.contains("HEVC"))
    }

    @Test
    fun groupsSeriesAbbreviationAndExtrasWithoutPollutingMovies() {
        val ep1 = MediaFile(
            id = "e1",
            name = "DS9.S01E01.Emissary.1080p.WEB-DL.mkv",
            mimeType = "video/x-matroska",
            durationMs = 5400_000L,
            folderPath = "TV Shows / Star Trek: Deep Space Nine / Season 1",
        )
        val ep2 = MediaFile(
            id = "e2",
            name = "102 - Past Prologue.mkv",
            mimeType = "video/x-matroska",
            durationMs = 2700_000L,
            folderPath = "TV Shows / Star Trek: Deep Space Nine / Season 1",
        )
        val extra = MediaFile(
            id = "x1",
            name = "Season 1 Behind the Scenes Featurette.mp4",
            mimeType = "video/mp4",
            durationMs = 600_000L,
            folderPath = "TV Shows / Star Trek: Deep Space Nine / Season 1 Extras",
        )
        val items = MediaParser.buildLibraryItems(listOf(ep1, ep2, extra))
        assertEquals(1, items.size)
        val series = items.first() as LibrarySeries
        assertEquals("Star Trek: Deep Space Nine", series.title)
        assertEquals(2, series.episodeCount)
        assertEquals(1, series.extras.size)
        assertEquals("Emissary", series.seasons.first().episodes.first().title)
        assertEquals(2, series.seasons.first().episodes[1].episodeNumber)
    }

    @Test
    fun computesUpNextResumeAndNextEpisode() {
        val ep1 = MediaFile(
            id = "ep1",
            name = "Severance.S01E01.Good.News.About.Hell.mkv",
            mimeType = "video/x-matroska",
            durationMs = 3400_000L,
            folderPath = "Series / Severance / Season 1",
        )
        val ep2 = MediaFile(
            id = "ep2",
            name = "Severance.S01E02.Half.Loop.mkv",
            mimeType = "video/x-matroska",
            durationMs = 3300_000L,
            folderPath = "Series / Severance / Season 1",
        )
        val items = MediaParser.buildLibraryItems(listOf(ep1, ep2))
        val progress = mapOf(
            "ep1" to WatchProgress(fileId = "ep1", positionSec = 3390.0, durationSec = 3400.0, completed = true, updatedAt = 100L),
        )
        val upNext = MediaParser.computeUpNext(items, progress)
        assertEquals(1, upNext.size)
        assertEquals("next-episode", upNext.first().reason)
        assertEquals("ep2", upNext.first().file.id)
    }
}
