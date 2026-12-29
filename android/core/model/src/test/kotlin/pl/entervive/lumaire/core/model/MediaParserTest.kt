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

    @Test
    fun mergesTypoFolderAndExplicitEpisodeInBothOrders() {
        val tiara = MediaFile(
            id = "hp1",
            name = "Harry Poter Tiara przydziału.mp4",
            mimeType = "video/mp4",
            parentId = "folder-hp",
            folderPath = "Seriale / Harry Poter",
            width = 1280,
            height = 720,
            durationMs = 2700_000L,
        )
        val boy = MediaFile(
            id = "hp2",
            name = "Harry Potter s01e01 Chłopiec kóry przeżył.mp4",
            mimeType = "video/mp4",
            parentId = "folder-hp",
            folderPath = "Seriale / Harry Poter",
            durationMs = 2600_000L,
        )

        for (input in listOf(listOf(tiara, boy), listOf(boy, tiara))) {
            val items = MediaParser.buildLibraryItems(input)
            assertEquals("Expected 1 merged series for order ${input.map { it.id }}", 1, items.size)
            val series = items.first() as LibrarySeries
            assertEquals("series:harry-potter", series.id)
            assertEquals("Harry Potter", series.title)
            assertEquals("720p", series.resolution)
            assertEquals(2, series.episodeCount)
            val eps = series.seasons.single().episodes
            assertEquals(1, eps[0].episodeNumber)
            assertEquals("Chłopiec Kóry Przeżył", eps[0].title)
            assertEquals(2, eps[1].episodeNumber)
            assertEquals("Tiara Przydziału", eps[1].title)
        }
    }

    @Test
    fun promotesStandaloneSiblingInsideDirectlyConnectedShowFolder() {
        val tiara = MediaFile(
            id = "hp1",
            name = "Harry Poter Tiara przydziału.mp4",
            mimeType = "video/mp4",
            parentId = "folder-hp",
            folderPath = "Harry Poter",
            width = 1280,
            height = 720,
            durationMs = 2700_000L,
        )
        val boy = MediaFile(
            id = "hp2",
            name = "Harry Potter s01e01 Chłopiec kóry przeżył.mp4",
            mimeType = "video/mp4",
            parentId = "folder-hp",
            folderPath = "Harry Poter",
            durationMs = 2600_000L,
        )

        val items = MediaParser.buildLibraryItems(listOf(tiara, boy))
        assertEquals(1, items.size)
        val series = items.first() as LibrarySeries
        assertEquals("series:harry-potter", series.id)
        assertEquals("Harry Potter", series.title)
        assertEquals(2, series.episodeCount)
        assertEquals(0, items.filterIsInstance<LibraryMovie>().size)
        val eps = series.seasons.single().episodes
        assertEquals(1, eps[0].episodeNumber)
        assertEquals(2, eps[1].episodeNumber)
        assertEquals("Tiara Przydziału", eps[1].title)
    }

    @Test
    fun keepsDistinctShowsAndNumberedTitlesSeparate() {
        val files = listOf(
            MediaFile(id = "s1", name = "Severance S01E01.mkv", mimeType = "video/x-matroska", parentId = "scifi", folderPath = "Sci-Fi Watchlist"),
            MediaFile(id = "s2", name = "Silo S01E01.mkv", mimeType = "video/x-matroska", parentId = "scifi", folderPath = "Sci-Fi Watchlist"),
            MediaFile(id = "s3", name = "Lost S01E01.mkv", mimeType = "video/x-matroska", parentId = "tv", folderPath = "Series / Lost"),
            MediaFile(id = "s4", name = "Host S01E01.mkv", mimeType = "video/x-matroska", parentId = "tv2", folderPath = "Series / Host"),
            MediaFile(id = "s5", name = "Mob Psycho 100 S01E01.mkv", mimeType = "video/x-matroska", parentId = "a1", folderPath = "Anime / Mob Psycho 100"),
            MediaFile(id = "s6", name = "Mob Psycho 200 S01E01.mkv", mimeType = "video/x-matroska", parentId = "a2", folderPath = "Anime / Mob Psycho 200"),
        )
        val items = MediaParser.buildLibraryItems(files).filterIsInstance<LibrarySeries>()
        assertEquals(6, items.size)
        assertEquals(
            setOf(
                "series:severance",
                "series:silo",
                "series:lost",
                "series:host",
                "series:mob-psycho-100",
                "series:mob-psycho-200",
            ),
            items.map { it.id }.toSet(),
        )
    }

    @Test
    fun preservesPolishWordStartingWithPlBeforeDiacritic() {
        val movie = MediaFile(
            id = "pl1",
            name = "Plątanina.2024.1080p.WEB-DL.PL.mkv",
            mimeType = "video/x-matroska",
            folderPath = "Filmy",
        )
        val parsed = MediaParser.parseMediaFile(movie)
        assertFalse(parsed.isEpisode)
        assertEquals("Plątanina", parsed.cleanTitle)
        assertEquals(2024, parsed.year)
        assertEquals("1080p", parsed.resolution)
    }
}
