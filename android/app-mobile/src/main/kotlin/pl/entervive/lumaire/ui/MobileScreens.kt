package pl.entervive.lumaire.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Cloud
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Tv
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import pl.entervive.lumaire.core.design.LumaireColors
import pl.entervive.lumaire.core.model.ALL_VIDEOS_FOLDER_ID
import pl.entervive.lumaire.core.model.ArtworkMetadata
import pl.entervive.lumaire.core.model.ConnectedFolder
import pl.entervive.lumaire.core.model.Dimensions
import pl.entervive.lumaire.core.model.DriveFolder
import pl.entervive.lumaire.core.model.ImdbSearchCandidate
import pl.entervive.lumaire.core.model.ItemUserMeta
import pl.entervive.lumaire.core.model.LibraryEpisode
import pl.entervive.lumaire.core.model.LibraryExtra
import pl.entervive.lumaire.core.model.LibraryFilters
import pl.entervive.lumaire.core.model.LibraryItem
import pl.entervive.lumaire.core.model.LibraryMovie
import pl.entervive.lumaire.core.model.LibrarySeries
import pl.entervive.lumaire.core.model.LumaireFormats
import pl.entervive.lumaire.core.model.MediaParser
import pl.entervive.lumaire.core.model.PlayerSettings
import pl.entervive.lumaire.core.model.SubtitleStyle
import pl.entervive.lumaire.core.model.TvCodeLookupResponse
import pl.entervive.lumaire.core.model.UpNextEntry
import pl.entervive.lumaire.core.model.WatchProgress
import pl.entervive.lumaire.core.network.LumaireLibraryState
import java.time.Instant

@Composable
fun SignedOutScreen(
    serverUrl: String,
    isSigningIn: Boolean,
    error: String?,
    onSignIn: () -> Unit,
    onUpdateServerUrl: (String) -> Unit,
) {
    var showServerField by remember { mutableStateOf(false) }
    var serverDraft by remember(serverUrl) { mutableStateOf(serverUrl) }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(Color(0xFF141008), LumaireColors.CinemaBlack, LumaireColors.CinemaBlack),
                ),
            )
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .align(Alignment.Center),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(72.dp)
                    .clip(RoundedCornerShape(20.dp))
                    .background(LumaireColors.CinemaBlack)
                    .border(2.dp, LumaireColors.CinemaAmber.copy(alpha = 0.45f), RoundedCornerShape(20.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Default.PlayArrow,
                    contentDescription = "Lumaire",
                    tint = LumaireColors.CinemaAmber,
                    modifier = Modifier.size(40.dp),
                )
            }

            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    text = "Lumaire",
                    style = MaterialTheme.typography.displayLarge,
                    color = LumaireColors.CinemaInk,
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    text = "Your personal OLED cloud cinema for Google Drive — automatic posters, series grouping, MKV streaming, and Google Cast.",
                    style = MaterialTheme.typography.bodyLarge,
                    color = LumaireColors.CinemaMuted,
                    textAlign = TextAlign.Center,
                )
            }

            Button(
                onClick = onSignIn,
                enabled = !isSigningIn,
                colors = ButtonDefaults.buttonColors(
                    containerColor = LumaireColors.CinemaInk,
                    contentColor = LumaireColors.CinemaSurface,
                ),
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp),
            ) {
                if (isSigningIn) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = LumaireColors.CinemaSurface)
                    Spacer(Modifier.width(10.dp))
                    Text("Connecting…", fontWeight = FontWeight.SemiBold)
                } else {
                    Text("Continue with Google", fontWeight = FontWeight.SemiBold)
                }
            }

            if (!error.isNullOrBlank()) {
                Text(
                    text = error,
                    color = LumaireColors.Danger,
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center,
                )
            }

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(LumaireColors.CinemaSurface)
                    .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(10.dp))
                    .padding(horizontal = 14.dp, vertical = 10.dp),
            ) {
                Icon(Icons.Default.Security, null, tint = LumaireColors.CinemaAmber, modifier = Modifier.size(16.dp))
                Text(
                    text = "Read-only drive.readonly · Tokens stay in memory",
                    style = MaterialTheme.typography.labelMedium,
                    color = LumaireColors.CinemaMuted,
                )
            }

            TextButton(onClick = { showServerField = !showServerField }) {
                Text(
                    text = if (showServerField) "Hide server URL" else "Self-hosted server settings",
                    color = LumaireColors.CinemaMuted,
                    fontSize = 12.sp,
                )
            }
            if (showServerField) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OutlinedTextField(
                        value = serverDraft,
                        onValueChange = { serverDraft = it },
                        label = { Text("Lumaire Server URL") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                        colors = lumaireFieldColors(),
                    )
                    Button(
                        onClick = { onUpdateServerUrl(serverDraft) },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = LumaireColors.CinemaAmber,
                            contentColor = LumaireColors.CinemaBlack,
                        ),
                    ) {
                        Text("Save")
                    }
                }
            }
        }
    }
}

@Composable
fun LibraryHomeScreen(
    state: LumaireLibraryState,
    sessionId: String?,
    driveThumbUrl: (String, String) -> String,
    onOpenDetails: (LibraryItem) -> Unit,
    onQuickPlay: (LibraryItem) -> Unit,
    onResumeEntry: (UpNextEntry) -> Unit,
    onOpenFolders: () -> Unit,
) {
    if (state.items.isEmpty()) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(24.dp),
            contentAlignment = Alignment.Center,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Text(
                    text = if (state.folders.isEmpty()) "Choose your Google Drive folders" else "No videos indexed yet",
                    style = MaterialTheme.typography.headlineMedium,
                    color = LumaireColors.CinemaInk,
                    textAlign = TextAlign.Center,
                )
                Text(
                    text = "Pick movie and TV folders in Folders to turn them into a poster-rich cinema library.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = LumaireColors.CinemaMuted,
                    textAlign = TextAlign.Center,
                )
                Button(
                    onClick = onOpenFolders,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = LumaireColors.CinemaAmber,
                        contentColor = LumaireColors.CinemaBlack,
                    ),
                ) {
                    Text("Select Folders", fontWeight = FontWeight.SemiBold)
                }
            }
        }
        return
    }

    val featured = remember(state.upNext, state.items) {
        val fromUpNext = state.upNext.map { it.item }
        val combined = (fromUpNext + state.items.sortedByDescending { it.addedAt })
            .distinctBy { it.id }
            .take(5)
        combined
    }
    val movies = state.items.filterIsInstance<LibraryMovie>()
    val series = state.items.filterIsInstance<LibrarySeries>()

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 28.dp),
    ) {
        item {
            SpotlightPager(
                items = featured,
                artworkMap = state.artworkMap,
                onPlay = onQuickPlay,
                onDetails = onOpenDetails,
            )
        }

        if (state.upNext.isNotEmpty()) {
            item {
                SectionHeader("Up Next")
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    items(state.upNext, key = { it.key }) { entry ->
                        UpNextCard(
                            entry = entry,
                            sessionId = sessionId,
                            driveThumbUrl = driveThumbUrl,
                            art = state.artworkMap[entry.item.id],
                            onClick = { onResumeEntry(entry) },
                        )
                    }
                }
                Spacer(Modifier.height(22.dp))
            }
        }

        if (movies.isNotEmpty()) {
            item {
                SectionHeader("Movies")
                PosterCarousel(
                    items = movies,
                    artworkMap = state.artworkMap,
                    progressMap = state.progressMap,
                    onOpenDetails = onOpenDetails,
                )
                Spacer(Modifier.height(22.dp))
            }
        }

        if (series.isNotEmpty()) {
            item {
                SectionHeader("TV Series")
                PosterCarousel(
                    items = series,
                    artworkMap = state.artworkMap,
                    progressMap = state.progressMap,
                    onOpenDetails = onOpenDetails,
                )
                Spacer(Modifier.height(22.dp))
            }
        }
    }
}

@Composable
private fun SpotlightPager(
    items: List<LibraryItem>,
    artworkMap: Map<String, ArtworkMetadata>,
    onPlay: (LibraryItem) -> Unit,
    onDetails: (LibraryItem) -> Unit,
) {
    val pagerState = rememberPagerState(pageCount = { items.size })
    Box(modifier = Modifier.fillMaxWidth()) {
        HorizontalPager(state = pagerState, modifier = Modifier.fillMaxWidth()) { page ->
            val item = items[page]
            SpotlightHero(
                item = item,
                art = artworkMap[item.id],
                onPlay = { onPlay(item) },
                onDetails = { onDetails(item) },
            )
        }
        if (items.size > 1) {
            Row(
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(end = 18.dp, bottom = 26.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                repeat(items.size) { idx ->
                    val active = pagerState.currentPage == idx
                    Box(
                        modifier = Modifier
                            .size(width = if (active) 16.dp else 6.dp, height = 6.dp)
                            .clip(CircleShape)
                            .background(if (active) LumaireColors.CinemaAmber else Color.White.copy(alpha = 0.35f)),
                    )
                }
            }
        }
    }
}

@Composable
private fun SpotlightHero(
    item: LibraryItem,
    art: ArtworkMetadata?,
    onPlay: () -> Unit,
    onDetails: () -> Unit,
) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(410.dp),
    ) {
        val backdrop = art?.backdropUrl ?: art?.posterUrl
        if (!backdrop.isNullOrBlank()) {
            AsyncImage(
                model = backdrop,
                contentDescription = item.title,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        listOf(
                            Color(0x66050505),
                            Color(0x88050505),
                            LumaireColors.CinemaBlack,
                        ),
                    ),
                ),
        )
        Column(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = if (item.kind == "series") "SERIES" else "MOVIE",
                    color = LumaireColors.CinemaAmber,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.Bold,
                )
                (item.year ?: art?.year)?.let {
                    Text(it.toString(), color = LumaireColors.CinemaInkSecondary, style = MaterialTheme.typography.labelMedium)
                }
                if (item.resolution.isNotBlank()) {
                    Text(item.resolution, color = LumaireColors.CinemaInkSecondary, style = MaterialTheme.typography.labelMedium)
                }
            }
            Text(
                text = item.title,
                style = MaterialTheme.typography.headlineLarge,
                color = LumaireColors.CinemaInk,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            val overview = item.overview.ifBlank { art?.overview.orEmpty() }
            if (overview.isNotBlank()) {
                Text(
                    text = overview,
                    style = MaterialTheme.typography.bodyMedium,
                    color = LumaireColors.CinemaInkSecondary,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.height(4.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(
                    onClick = onPlay,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = LumaireColors.CinemaAmber,
                        contentColor = LumaireColors.CinemaBlack,
                    ),
                    shape = RoundedCornerShape(8.dp),
                ) {
                    Icon(Icons.Default.PlayArrow, null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("Play", fontWeight = FontWeight.SemiBold)
                }
                OutlinedButton(
                    onClick = onDetails,
                    shape = RoundedCornerShape(8.dp),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = LumaireColors.CinemaInk),
                ) {
                    Text("Details")
                }
            }
        }
    }
}

@Composable
private fun SectionHeader(title: String) {
    Text(
        text = title,
        style = MaterialTheme.typography.titleLarge,
        color = LumaireColors.CinemaInk,
        modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
    )
}

@Composable
private fun UpNextCard(
    entry: UpNextEntry,
    sessionId: String?,
    driveThumbUrl: (String, String) -> String,
    art: ArtworkMetadata?,
    onClick: () -> Unit,
) {
    val epArt = entry.episode?.let { art?.episodeArtwork(it.seasonNumber, it.episodeNumber) }
    val imgUrl = epArt?.imageUrl
        ?: if (entry.file.hasThumbnail && sessionId != null) driveThumbUrl(sessionId, entry.file.id) else null
        ?: art?.backdropUrl
        ?: art?.posterUrl
    Column(
        modifier = Modifier
            .width(230.dp)
            .clickable(onClick = onClick),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .clip(RoundedCornerShape(10.dp))
                .background(LumaireColors.CinemaSurface)
                .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(10.dp)),
        ) {
            if (!imgUrl.isNullOrBlank()) {
                AsyncImage(
                    model = imgUrl,
                    contentDescription = entry.item.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            }
            Box(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .height(3.dp)
                    .background(Color.White.copy(alpha = 0.2f)),
            ) {
                val frac = entry.progress?.progressFraction ?: 0f
                if (frac > 0f) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(frac)
                            .height(3.dp)
                            .background(LumaireColors.CinemaAmber),
                    )
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            text = entry.item.title,
            style = MaterialTheme.typography.titleMedium,
            color = LumaireColors.CinemaInk,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            text = entry.episode?.let {
                "${LumaireFormats.formatEpisodeCode(it.seasonNumber, it.episodeNumber)} · ${epArt?.title ?: it.title}"
            } ?: "Resume ${LumaireFormats.formatTimestamp(entry.progress?.positionSec ?: 0.0)}",
            style = MaterialTheme.typography.bodyMedium,
            color = LumaireColors.CinemaMuted,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun PosterCarousel(
    items: List<LibraryItem>,
    artworkMap: Map<String, ArtworkMetadata>,
    progressMap: Map<String, WatchProgress>,
    onOpenDetails: (LibraryItem) -> Unit,
    onRemoveItem: ((LibraryItem) -> Unit)? = null,
) {
    LazyRow(
        contentPadding = PaddingValues(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        items(items, key = { it.id }) { item ->
            Box(modifier = Modifier.width(126.dp)) {
                PosterCard(
                    item = item,
                    art = artworkMap[item.id],
                    status = MediaParser.getItemWatchStatus(item, progressMap),
                    modifier = Modifier.fillMaxWidth(),
                    onClick = { onOpenDetails(item) },
                )
                if (onRemoveItem != null) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(4.dp)
                            .size(22.dp)
                            .clip(CircleShape)
                            .background(Color(0xCC050505))
                            .border(1.dp, LumaireColors.CinemaBorderStrong, CircleShape)
                            .clickable { onRemoveItem(item) },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Default.Close,
                            contentDescription = "Remove from collection",
                            tint = LumaireColors.CinemaInk,
                            modifier = Modifier.size(13.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun PosterCard(
    item: LibraryItem,
    art: ArtworkMetadata?,
    status: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Column(modifier = modifier.clickable(onClick = onClick)) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f)
                .clip(RoundedCornerShape(10.dp))
                .background(LumaireColors.CinemaSurface)
                .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(10.dp)),
        ) {
            if (!art?.posterUrl.isNullOrBlank()) {
                AsyncImage(
                    model = art?.posterUrl,
                    contentDescription = item.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            } else {
                Text(
                    text = item.title,
                    color = LumaireColors.CinemaMuted,
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .align(Alignment.Center)
                        .padding(8.dp),
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (item.resolution.isNotBlank()) {
                Surface(
                    color = LumaireColors.CinemaBlack.copy(alpha = 0.78f),
                    shape = RoundedCornerShape(5.dp),
                    modifier = Modifier
                        .align(Alignment.TopStart)
                        .padding(6.dp)
                        .border(0.5.dp, LumaireColors.CinemaBorderStrong, RoundedCornerShape(5.dp)),
                ) {
                    Text(
                        text = item.resolution,
                        color = LumaireColors.CinemaInk,
                        fontSize = 9.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 5.dp, vertical = 2.dp),
                    )
                }
            }
            if (status == "completed") {
                Icon(
                    imageVector = Icons.Default.CheckCircle,
                    contentDescription = "Watched",
                    tint = LumaireColors.CinemaAmber,
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(6.dp)
                        .size(18.dp),
                )
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            text = item.title,
            style = MaterialTheme.typography.bodyMedium,
            color = LumaireColors.CinemaInk,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        val sub = when (item) {
            is LibraryMovie -> listOfNotNull((item.year ?: art?.year)?.toString(), item.resolution.ifBlank { null }).joinToString(" · ")
            is LibrarySeries -> "${item.seasons.size}S · ${item.episodeCount}E"
        }
        if (sub.isNotBlank()) {
            Text(text = sub, style = MaterialTheme.typography.labelMedium, color = LumaireColors.CinemaMuted)
        }
    }
}

@Composable
fun BrowseGridScreen(
    title: String,
    kind: String,
    state: LumaireLibraryState,
    filters: LibraryFilters,
    onUpdateFilters: (LibraryFilters) -> Unit,
    onOpenDetails: (LibraryItem) -> Unit,
) {
    val filtered = remember(state.items, filters, kind, state.progressMap, state.artworkMap) {
        MediaParser.filterAndSortItems(
            items = state.items,
            filters = filters.copy(kind = kind),
            progressMap = state.progressMap,
            artworkMap = state.artworkMap,
        )
    }
    val hasActiveFilter = filters.query.isNotBlank() ||
        filters.status != "all" ||
        filters.resolution != "all" ||
        filters.sort != "recent"

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 12.dp, bottom = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.headlineMedium,
                color = LumaireColors.CinemaInk,
                modifier = Modifier.weight(1f),
            )
            Text(
                text = "${filtered.size}",
                color = LumaireColors.CinemaMuted,
                style = MaterialTheme.typography.labelMedium,
            )
        }
        OutlinedTextField(
            value = filters.query,
            onValueChange = { onUpdateFilters(filters.copy(query = it)) },
            placeholder = { Text("Search title, genre, cast…") },
            leadingIcon = { Icon(Icons.Default.Search, null, tint = LumaireColors.CinemaMuted) },
            trailingIcon = {
                if (filters.query.isNotEmpty()) {
                    IconButton(onClick = { onUpdateFilters(filters.copy(query = "")) }) {
                        Icon(Icons.Default.Close, "Clear search", tint = LumaireColors.CinemaMuted)
                    }
                }
            },
            singleLine = true,
            colors = lumaireFieldColors(),
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(10.dp))
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(
                listOf(
                    "all" to "All",
                    "in-progress" to "Watching",
                    "unwatched" to "Unwatched",
                    "completed" to "Watched",
                ),
            ) { (code, label) ->
                FilterChipPill(label, filters.status == code) {
                    onUpdateFilters(filters.copy(status = code))
                }
            }
            items(listOf("4K", "1080p", "720p")) { res ->
                FilterChipPill(res, filters.resolution == res) {
                    onUpdateFilters(filters.copy(resolution = if (filters.resolution == res) "all" else res))
                }
            }
            items(
                listOf(
                    "recent" to "Recent",
                    "title" to "A–Z",
                    "year" to "Year",
                    "duration" to "Length",
                ),
            ) { (code, label) ->
                FilterChipPill("Sort: $label", filters.sort == code) {
                    onUpdateFilters(filters.copy(sort = code))
                }
            }
            if (hasActiveFilter) {
                item {
                    FilterChipPill("Reset", false) {
                        onUpdateFilters(LibraryFilters(kind = kind))
                    }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        if (filtered.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("No matching titles", color = LumaireColors.CinemaInk, style = MaterialTheme.typography.titleMedium)
                    Text("Try clearing search or filter chips.", color = LumaireColors.CinemaMuted, style = MaterialTheme.typography.bodyMedium)
                    if (hasActiveFilter) {
                        TextButton(onClick = { onUpdateFilters(LibraryFilters(kind = kind)) }) {
                            Text("Reset filters", color = LumaireColors.CinemaAmber)
                        }
                    }
                }
            }
        } else {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 112.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
                contentPadding = PaddingValues(bottom = 24.dp),
            ) {
                items(filtered, key = { it.id }) { item ->
                    PosterCard(
                        item = item,
                        art = state.artworkMap[item.id],
                        status = MediaParser.getItemWatchStatus(item, state.progressMap),
                        onClick = { onOpenDetails(item) },
                    )
                }
            }
        }
    }
}

@Composable
private fun FilterChipPill(label: String, active: Boolean, onClick: () -> Unit) {
    Surface(
        color = if (active) LumaireColors.CinemaAmber else LumaireColors.CinemaSurface,
        shape = RoundedCornerShape(8.dp),
        modifier = Modifier
            .border(
                1.dp,
                if (active) LumaireColors.CinemaAmber else LumaireColors.CinemaBorder,
                RoundedCornerShape(8.dp),
            )
            .clickable(onClick = onClick),
    ) {
        Text(
            text = label,
            color = if (active) LumaireColors.CinemaBlack else LumaireColors.CinemaInk,
            fontSize = 12.sp,
            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
            modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DetailScreen(
    item: LibraryItem,
    state: LumaireLibraryState,
    sessionId: String?,
    driveThumbUrl: (String, String) -> String,
    imdbResults: List<ImdbSearchCandidate>,
    onBack: () -> Unit,
    onPlayMovie: (LibraryMovie) -> Unit,
    onPlayEpisode: (LibrarySeries, LibraryEpisode) -> Unit,
    onPlayExtra: (LibrarySeries, LibraryExtra) -> Unit,
    onMarkWatched: (Boolean) -> Unit,
    onUpdateItemMeta: (ItemUserMeta) -> Unit,
    onSearchImdb: (String) -> Unit,
    onSelectImdb: (String) -> Unit,
    onToggleCollection: (collectionId: String, itemId: String) -> Unit,
    onOpenDetails: (LibraryItem) -> Unit,
) {
    val art = state.artworkMap[item.id]
    val watchStatus = MediaParser.getItemWatchStatus(item, state.progressMap)
    val isCompleted = watchStatus == "completed"
    val resumeTargetEpisode = remember(item, state.progressMap) {
        if (item is LibrarySeries) {
            val eps = item.allEpisodes
            eps.firstOrNull {
                val p = state.progressMap[it.id]
                p != null && p.positionSec >= 10.0 && !p.completed
            } ?: eps.firstOrNull { state.progressMap[it.id]?.completed != true } ?: eps.firstOrNull()
        } else {
            null
        }
    }
    val isInProgress = when (item) {
        is LibraryMovie -> {
            val p = state.progressMap[item.file.id]
            p != null && p.positionSec >= 10.0 && !p.completed
        }
        is LibrarySeries -> {
            val ep = resumeTargetEpisode
            val p = ep?.let { state.progressMap[it.id] }
            p != null && p.positionSec >= 10.0 && !p.completed
        }
    }
    val effectiveYear = item.year ?: art?.year
    val effectiveGenres = item.genres.ifEmpty { art?.genres.orEmpty() }
    val relatedItems = remember(item, state.items) {
        val myGenres = effectiveGenres.map { it.lowercase() }.toSet()
        state.items.filter { it.id != item.id }
            .sortedByDescending { cand ->
                val gScore = cand.genres.count { it.lowercase() in myGenres } * 2
                val moodScore = if (item.dimensions.mood != null && cand.dimensions.mood == item.dimensions.mood) 1 else 0
                val kindScore = if (cand.kind == item.kind) 1 else 0
                gScore + moodScore + kindScore
            }
            .take(10)
    }

    var selectedSeasonIdx by remember(item.id) { mutableIntStateOf(0) }
    var showImdbPicker by remember(item.id) { mutableStateOf(false) }
    var showEditor by remember(item.id) { mutableStateOf(false) }
    var imdbQuery by remember(item.id) { mutableStateOf(item.title) }

    val existingMeta = state.userMetaMap[item.id]
    var draftTitle by remember(item.id, existingMeta) { mutableStateOf(existingMeta?.title ?: item.title) }
    var draftYear by remember(item.id, existingMeta) { mutableStateOf((existingMeta?.year ?: item.year)?.toString().orEmpty()) }
    var draftOverview by remember(item.id, existingMeta) { mutableStateOf(existingMeta?.overview ?: item.overview) }
    var draftNote by remember(item.id, existingMeta) { mutableStateOf(existingMeta?.directorNote ?: item.directorNote) }
    var draftGenres by remember(item.id, existingMeta) { mutableStateOf(effectiveGenres.joinToString(", ")) }
    var draftPace by remember(item.id, existingMeta) { mutableStateOf(existingMeta?.dimensions?.pace ?: item.dimensions.pace) }
    var draftMood by remember(item.id, existingMeta) { mutableStateOf(existingMeta?.dimensions?.mood ?: item.dimensions.mood) }
    var draftComplexity by remember(item.id, existingMeta) { mutableStateOf(existingMeta?.dimensions?.complexity ?: item.dimensions.complexity) }

    BackHandler(onBack = onBack)

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(LumaireColors.CinemaBlack)
            .navigationBarsPadding()
            .imePadding(),
        contentPadding = PaddingValues(bottom = 36.dp),
    ) {
        item {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(270.dp),
            ) {
                val heroImg = art?.backdropUrl ?: art?.posterUrl
                if (!heroImg.isNullOrBlank()) {
                    AsyncImage(
                        model = heroImg,
                        contentDescription = item.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize(),
                    )
                }
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(Brush.verticalGradient(listOf(Color(0x88050505), Color(0x44050505), LumaireColors.CinemaBlack))),
                )
                IconButton(
                    onClick = onBack,
                    modifier = Modifier
                        .statusBarsPadding()
                        .padding(horizontal = 14.dp, vertical = 10.dp)
                        .size(40.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(LumaireColors.CinemaBlack.copy(alpha = 0.78f))
                        .border(1.dp, LumaireColors.CinemaBorderStrong, RoundedCornerShape(12.dp)),
                ) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back", tint = LumaireColors.CinemaInk)
                }
            }
        }

        item {
            Column(
                modifier = Modifier.padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                    verticalAlignment = Alignment.Bottom,
                ) {
                    if (!art?.posterUrl.isNullOrBlank()) {
                        Box(
                            modifier = Modifier
                                .size(width = 88.dp, height = 132.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(LumaireColors.CinemaSurface)
                                .border(1.dp, LumaireColors.CinemaBorderStrong, RoundedCornerShape(10.dp)),
                        ) {
                            AsyncImage(
                                model = art?.posterUrl,
                                contentDescription = item.title,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.fillMaxSize(),
                            )
                        }
                    }
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(item.title, style = MaterialTheme.typography.headlineMedium, color = LumaireColors.CinemaInk)
                        val metaParts = buildList {
                            effectiveYear?.let { add(it.toString()) }
                            if (item.resolution.isNotBlank()) add(item.resolution)
                            if (item is LibraryMovie && item.durationSec > 0) add(LumaireFormats.formatDuration(item.durationSec))
                            if (item is LibrarySeries) add("${item.seasons.size}S · ${item.episodeCount}E")
                            addAll(item.tags.take(2))
                        }
                        Text(metaParts.joinToString(" · "), style = MaterialTheme.typography.bodyMedium, color = LumaireColors.CinemaAmber)
                        if (effectiveGenres.isNotEmpty()) {
                            Text(effectiveGenres.take(4).joinToString(" · "), style = MaterialTheme.typography.labelMedium, color = LumaireColors.CinemaMuted)
                        }
                    }
                }

                val overview = item.overview.ifBlank { art?.overview.orEmpty() }
                if (overview.isNotBlank()) {
                    Text(overview, style = MaterialTheme.typography.bodyLarge, color = LumaireColors.CinemaInkSecondary)
                }
                if (item.directorNote.isNotBlank()) {
                    Text("Note: ${item.directorNote}", style = MaterialTheme.typography.bodyMedium, color = LumaireColors.CinemaAmber.copy(alpha = 0.85f))
                }
                if (!art?.cast.isNullOrBlank()) {
                    Text("Cast: ${art?.cast}", style = MaterialTheme.typography.bodyMedium, color = LumaireColors.CinemaMuted)
                }

                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Button(
                        onClick = {
                            when (item) {
                                is LibraryMovie -> onPlayMovie(item)
                                is LibrarySeries -> resumeTargetEpisode?.let { onPlayEpisode(item, it) }
                            }
                        },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = LumaireColors.CinemaAmber,
                            contentColor = LumaireColors.CinemaBlack,
                        ),
                    ) {
                        Icon(Icons.Default.PlayArrow, null)
                        Spacer(Modifier.width(4.dp))
                        val playLabel = when {
                            isInProgress && resumeTargetEpisode != null ->
                                "Resume ${LumaireFormats.formatEpisodeCode(resumeTargetEpisode.seasonNumber, resumeTargetEpisode.episodeNumber)}"
                            isInProgress -> "Resume"
                            else -> "Play"
                        }
                        Text(playLabel, fontWeight = FontWeight.SemiBold)
                    }
                    OutlinedButton(onClick = { onMarkWatched(!isCompleted) }) {
                        Icon(Icons.Default.CheckCircle, null, tint = if (isCompleted) LumaireColors.CinemaAmber else LumaireColors.CinemaMuted, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(if (isCompleted) "Watched" else "Mark Watched", color = LumaireColors.CinemaInk)
                    }
                    OutlinedButton(onClick = {
                        showImdbPicker = !showImdbPicker
                        if (showImdbPicker) onSearchImdb(imdbQuery)
                    }) {
                        Text("Match IMDb", color = LumaireColors.CinemaInk)
                    }
                    OutlinedButton(onClick = { showEditor = !showEditor }) {
                        Icon(Icons.Default.Edit, null, tint = LumaireColors.CinemaInk, modifier = Modifier.size(15.dp))
                        Spacer(Modifier.width(5.dp))
                        Text("Edit Details", color = LumaireColors.CinemaInk)
                    }
                }

                if (showImdbPicker) {
                    Surface(
                        color = LumaireColors.CinemaSurface,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(12.dp)),
                    ) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                OutlinedTextField(
                                    value = imdbQuery,
                                    onValueChange = { imdbQuery = it },
                                    label = { Text("Title or tt-ID") },
                                    singleLine = true,
                                    modifier = Modifier.weight(1f),
                                    colors = lumaireFieldColors(),
                                )
                                Button(
                                    onClick = { onSearchImdb(imdbQuery) },
                                    colors = ButtonDefaults.buttonColors(containerColor = LumaireColors.CinemaAmber, contentColor = LumaireColors.CinemaBlack),
                                ) { Text("Find") }
                            }
                            imdbResults.take(5).forEach { cand ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(8.dp))
                                        .clickable {
                                            onSelectImdb(cand.imdbId)
                                            showImdbPicker = false
                                        }
                                        .padding(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                ) {
                                    AsyncImage(
                                        model = cand.posterUrl,
                                        contentDescription = cand.title,
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier
                                            .size(width = 36.dp, height = 54.dp)
                                            .clip(RoundedCornerShape(4.dp))
                                            .background(LumaireColors.CinemaRaised),
                                    )
                                    Column(Modifier.weight(1f)) {
                                        Text(cand.title, color = LumaireColors.CinemaInk, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text(
                                            listOfNotNull(cand.yearLabel, cand.kindLabel, cand.imdbId).joinToString(" · "),
                                            style = MaterialTheme.typography.labelMedium,
                                            color = LumaireColors.CinemaMuted,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                if (showEditor) {
                    Surface(
                        color = LumaireColors.CinemaSurface,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(12.dp)),
                    ) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Edit Metadata & Dimensions", color = LumaireColors.CinemaAmber, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                            OutlinedTextField(value = draftTitle, onValueChange = { draftTitle = it }, label = { Text("Title") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = lumaireFieldColors())
                            OutlinedTextField(value = draftYear, onValueChange = { draftYear = it.filter(Char::isDigit).take(4) }, label = { Text("Year") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = lumaireFieldColors())
                            OutlinedTextField(value = draftGenres, onValueChange = { draftGenres = it }, label = { Text("Genres (comma-separated)") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = lumaireFieldColors())
                            OutlinedTextField(value = draftOverview, onValueChange = { draftOverview = it }, label = { Text("Overview") }, modifier = Modifier.fillMaxWidth(), colors = lumaireFieldColors())
                            OutlinedTextField(value = draftNote, onValueChange = { draftNote = it }, label = { Text("Director / personal note") }, singleLine = true, modifier = Modifier.fillMaxWidth(), colors = lumaireFieldColors())
                            Text("Pace", color = LumaireColors.CinemaMuted, fontSize = 11.sp)
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Dimensions.PACE_OPTIONS.forEach { opt ->
                                    FilterChipPill(opt, draftPace == opt) { draftPace = if (draftPace == opt) null else opt }
                                }
                            }
                            Text("Mood", color = LumaireColors.CinemaMuted, fontSize = 11.sp)
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Dimensions.MOOD_OPTIONS.forEach { opt ->
                                    FilterChipPill(opt, draftMood == opt) { draftMood = if (draftMood == opt) null else opt }
                                }
                            }
                            Text("Complexity", color = LumaireColors.CinemaMuted, fontSize = 11.sp)
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Dimensions.COMPLEXITY_OPTIONS.forEach { opt ->
                                    FilterChipPill(opt, draftComplexity == opt) { draftComplexity = if (draftComplexity == opt) null else opt }
                                }
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    onClick = {
                                        onUpdateItemMeta(
                                            ItemUserMeta(
                                                title = draftTitle.trim().takeIf { it.isNotEmpty() },
                                                year = draftYear.toIntOrNull(),
                                                overview = draftOverview.trim().takeIf { it.isNotEmpty() },
                                                directorNote = draftNote.trim().takeIf { it.isNotEmpty() },
                                                genres = draftGenres.split(",").map { it.trim() }.filter { it.isNotEmpty() },
                                                dimensions = Dimensions(draftPace, draftMood, draftComplexity),
                                                manuallyTagged = true,
                                            ),
                                        )
                                        showEditor = false
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = LumaireColors.CinemaAmber, contentColor = LumaireColors.CinemaBlack),
                                ) { Text("Save") }
                                OutlinedButton(onClick = { showEditor = false }) {
                                    Text("Cancel", color = LumaireColors.CinemaInk)
                                }
                            }
                        }
                    }
                }

                if (state.collections.isNotEmpty()) {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(state.collections, key = { it.id }) { col ->
                            val included = item.id in col.itemIds
                            Surface(
                                color = if (included) LumaireColors.CinemaAmber.copy(alpha = 0.2f) else LumaireColors.CinemaSurface,
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier
                                    .border(
                                        1.dp,
                                        if (included) LumaireColors.CinemaAmber else LumaireColors.CinemaBorder,
                                        RoundedCornerShape(8.dp),
                                    )
                                    .clickable { onToggleCollection(col.id, item.id) },
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    if (included) Icon(Icons.Default.Check, null, tint = LumaireColors.CinemaAmber, modifier = Modifier.size(14.dp))
                                    Text(col.name, color = if (included) LumaireColors.CinemaAmber else LumaireColors.CinemaInk, fontSize = 12.sp)
                                }
                            }
                        }
                    }
                }
            }
        }

        if (item is LibrarySeries && item.seasons.isNotEmpty()) {
            val season = item.seasons.getOrNull(selectedSeasonIdx) ?: item.seasons.first()
            item {
                Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text("Episodes", style = MaterialTheme.typography.titleLarge, color = LumaireColors.CinemaInk)
                        Text(
                            "${season.episodes.size} episode${if (season.episodes.size == 1) "" else "s"}",
                            style = MaterialTheme.typography.labelMedium,
                            color = LumaireColors.CinemaMuted,
                        )
                    }
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(item.seasons.size) { idx ->
                            val s = item.seasons[idx]
                            val selected = idx == selectedSeasonIdx
                            Surface(
                                color = if (selected) LumaireColors.CinemaAmber else LumaireColors.CinemaSurface,
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier
                                    .border(1.dp, if (selected) LumaireColors.CinemaAmber else LumaireColors.CinemaBorder, RoundedCornerShape(8.dp))
                                    .clickable { selectedSeasonIdx = idx },
                            ) {
                                Text(
                                    text = "Season ${s.seasonNumber}",
                                    color = if (selected) LumaireColors.CinemaBlack else LumaireColors.CinemaInk,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 13.sp,
                                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                                )
                            }
                        }
                    }
                }
            }
            items(season.episodes, key = { it.id }) { ep ->
                val prog = state.progressMap[ep.id]
                val epArt = art?.episodeArtwork(ep.seasonNumber, ep.episodeNumber)
                val img = epArt?.imageUrl
                    ?: if (ep.file.hasThumbnail && sessionId != null) driveThumbUrl(sessionId, ep.file.id) else null
                    ?: art?.backdropUrl
                    ?: art?.posterUrl
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 5.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(LumaireColors.CinemaSurface)
                        .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(12.dp))
                        .clickable { onPlayEpisode(item, ep) }
                        .padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(width = 118.dp, height = 68.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(LumaireColors.CinemaRaised),
                    ) {
                        if (!img.isNullOrBlank()) {
                            AsyncImage(model = img, contentDescription = ep.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                        }
                        if (prog?.completed == true) {
                            Icon(
                                Icons.Default.CheckCircle,
                                "Watched",
                                tint = LumaireColors.CinemaAmber,
                                modifier = Modifier.align(Alignment.TopEnd).padding(4.dp).size(16.dp),
                            )
                        } else if (prog != null && prog.progressFraction > 0f) {
                            Box(
                                modifier = Modifier
                                    .align(Alignment.BottomStart)
                                    .fillMaxWidth(prog.progressFraction)
                                    .height(3.dp)
                                    .background(LumaireColors.CinemaAmber),
                            )
                        }
                    }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = "${LumaireFormats.formatEpisodeCode(ep.seasonNumber, ep.episodeNumber)} · ${epArt?.title ?: ep.title}",
                            color = LumaireColors.CinemaInk,
                            style = MaterialTheme.typography.titleMedium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        val dur = LumaireFormats.formatDuration(ep.durationSec)
                        Text(
                            text = buildList {
                                if (prog?.completed == true) add("Watched")
                                if (dur.isNotBlank()) add(dur)
                            }.joinToString(" · "),
                            color = LumaireColors.CinemaAmber.copy(alpha = 0.85f),
                            style = MaterialTheme.typography.labelMedium,
                        )
                        if (!epArt?.summary.isNullOrBlank()) {
                            Text(
                                text = epArt?.summary.orEmpty(),
                                color = LumaireColors.CinemaMuted,
                                fontSize = 11.sp,
                                lineHeight = 14.sp,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    Icon(Icons.Default.PlayArrow, "Play", tint = LumaireColors.CinemaAmber)
                }
            }

            if (item.extras.isNotEmpty()) {
                item {
                    Text(
                        "Extras & Featurettes",
                        style = MaterialTheme.typography.titleLarge,
                        color = LumaireColors.CinemaInk,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                    )
                }
                items(item.extras, key = { it.id }) { extra ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 4.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(LumaireColors.CinemaSurface)
                            .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(10.dp))
                            .clickable { onPlayExtra(item, extra) }
                            .padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Icon(Icons.Default.PlayArrow, "Play extra", tint = LumaireColors.CinemaAmber, modifier = Modifier.size(20.dp))
                        Column(Modifier.weight(1f)) {
                            Text(extra.title, color = LumaireColors.CinemaInk, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(
                                listOfNotNull(extra.seasonNumber?.let { "Season $it" }, LumaireFormats.formatDuration(extra.durationSec).ifBlank { null }).joinToString(" · "),
                                color = LumaireColors.CinemaMuted,
                                style = MaterialTheme.typography.labelMedium,
                            )
                        }
                    }
                }
            }
        }

        // Technical Info card
        item {
            val fileRef = when (item) {
                is LibraryMovie -> item.file
                is LibrarySeries -> item.allEpisodes.firstOrNull()?.file
            }
            val totalBytes = when (item) {
                is LibraryMovie -> item.file.size
                is LibrarySeries -> item.allEpisodes.sumOf { it.file.size }
            }
            val totalSubs = when (item) {
                is LibraryMovie -> item.file.subtitles.size
                is LibrarySeries -> item.allEpisodes.sumOf { it.file.subtitles.size }
            }
            Surface(
                color = LumaireColors.CinemaSurface,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 14.dp)
                    .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(12.dp)),
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("TECHNICAL INFO", color = LumaireColors.CinemaAmber, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                    fileRef?.let { Text("File: ${it.name}", color = LumaireColors.CinemaInkSecondary, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis) }
                    Text("Size: ${LumaireFormats.formatBytes(totalBytes)} · Resolution: ${item.resolution.ifBlank { "Unknown" }} · Subtitles: $totalSubs", color = LumaireColors.CinemaMuted, fontSize = 12.sp)
                    if (item is LibraryMovie && item.durationSec > 0) {
                        Text("Duration: ${LumaireFormats.formatDuration(item.durationSec)}", color = LumaireColors.CinemaMuted, fontSize = 12.sp)
                    }
                    Text("Folder: ${item.folderPath}", color = LumaireColors.CinemaMuted, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }

        if (relatedItems.isNotEmpty()) {
            item {
                SectionHeader("More Like This")
                PosterCarousel(
                    items = relatedItems,
                    artworkMap = state.artworkMap,
                    progressMap = state.progressMap,
                    onOpenDetails = onOpenDetails,
                )
            }
        }
    }
}

@Composable
fun CollectionsScreen(
    state: LumaireLibraryState,
    onCreateCollection: (name: String, description: String?) -> Unit,
    onDeleteCollection: (String) -> Unit,
    onRemoveItemFromCollection: (collectionId: String, itemId: String) -> Unit,
    onOpenDetails: (LibraryItem) -> Unit,
) {
    var newName by remember { mutableStateOf("") }
    var newDesc by remember { mutableStateOf("") }
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .imePadding()
            .padding(horizontal = 16.dp),
        contentPadding = PaddingValues(top = 12.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            Text("Collections", style = MaterialTheme.typography.headlineMedium, color = LumaireColors.CinemaInk)
            Spacer(Modifier.height(10.dp))
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = newName,
                        onValueChange = { newName = it },
                        placeholder = { Text("New collection name") },
                        singleLine = true,
                        colors = lumaireFieldColors(),
                        modifier = Modifier.weight(1f),
                    )
                    Button(
                        onClick = {
                            if (newName.isNotBlank()) {
                                onCreateCollection(newName, newDesc.trim().takeIf { it.isNotEmpty() })
                                newName = ""
                                newDesc = ""
                            }
                        },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = LumaireColors.CinemaAmber,
                            contentColor = LumaireColors.CinemaBlack,
                        ),
                    ) {
                        Icon(Icons.Default.Add, null)
                    }
                }
                OutlinedTextField(
                    value = newDesc,
                    onValueChange = { newDesc = it },
                    placeholder = { Text("Optional description") },
                    singleLine = true,
                    colors = lumaireFieldColors(),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        if (state.collections.isEmpty()) {
            item {
                Text("No collections yet. Group your favorite movies and series here.", color = LumaireColors.CinemaMuted)
            }
        }
        items(state.collections, key = { it.id }) { col ->
            val members = state.items.filter { it.id in col.itemIds }
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(LumaireColors.CinemaSurface)
                    .padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(col.name, style = MaterialTheme.typography.titleLarge, color = LumaireColors.CinemaInk)
                        if (!col.description.isNullOrBlank()) {
                            Text(col.description.orEmpty(), style = MaterialTheme.typography.bodyMedium, color = LumaireColors.CinemaInkSecondary)
                        }
                        Text("${members.size} item${if (members.size == 1) "" else "s"}", style = MaterialTheme.typography.labelMedium, color = LumaireColors.CinemaMuted)
                    }
                    IconButton(onClick = { onDeleteCollection(col.id) }) {
                        Icon(Icons.Default.Delete, "Delete", tint = LumaireColors.CinemaMuted)
                    }
                }
                if (members.isNotEmpty()) {
                    PosterCarousel(
                        items = members,
                        artworkMap = state.artworkMap,
                        progressMap = state.progressMap,
                        onOpenDetails = onOpenDetails,
                        onRemoveItem = { removed -> onRemoveItemFromCollection(col.id, removed.id) },
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun FoldersSettingsScreen(
    state: LumaireLibraryState,
    userEmail: String?,
    onListSharedDrives: suspend () -> List<DriveFolder>,
    onListSubfolders: suspend (parentId: String, driveName: String?) -> List<DriveFolder>,
    onSaveAndSync: (List<ConnectedFolder>) -> Unit,
    onSyncNow: () -> Unit,
    onCloudSyncNow: () -> Unit,
    onToggleCloudSync: (Boolean) -> Unit,
    onUpdateSettings: (PlayerSettings) -> Unit,
    onUpdateSubtitleStyle: (SubtitleStyle) -> Unit,
    onUpdateServerUrl: (String) -> Unit,
    onOpenLinkTv: () -> Unit,
    onClearHistory: () -> Unit,
    onSignOut: () -> Unit,
) {
    var sourceShared by remember { mutableStateOf(false) }
    var breadcrumbs by remember { mutableStateOf(listOf(DriveFolder("root", "My Drive"))) }
    var listedFolders by remember { mutableStateOf<List<DriveFolder>>(emptyList()) }
    var isLoading by remember { mutableStateOf(false) }
    var dirty by remember { mutableStateOf(false) }
    var showClearDialog by remember { mutableStateOf(false) }
    val selected = remember {
        mutableStateMapOf<String, ConnectedFolder>().apply {
            state.folders.forEach { put(it.id, it) }
        }
    }
    LaunchedEffect(state.folders) {
        if (!dirty) {
            selected.clear()
            state.folders.forEach { selected[it.id] = it }
        }
    }
    var serverDraft by remember(state.serverUrl) { mutableStateOf(state.serverUrl) }

    BackHandler(enabled = breadcrumbs.size > 1) {
        breadcrumbs = breadcrumbs.dropLast(1)
    }

    val currentCrumb = breadcrumbs.last()
    LaunchedEffect(sourceShared, currentCrumb.id) {
        isLoading = true
        listedFolders = if (sourceShared && breadcrumbs.size == 1) {
            onListSharedDrives()
        } else {
            onListSubfolders(currentCrumb.id, currentCrumb.driveName)
        }
        isLoading = false
    }

    if (showClearDialog) {
        AlertDialog(
            onDismissRequest = { showClearDialog = false },
            containerColor = LumaireColors.CinemaSurface,
            title = { Text("Clear watch history?", color = LumaireColors.CinemaInk) },
            text = { Text("This clears local and synced progress for your library.", color = LumaireColors.CinemaMuted) },
            confirmButton = {
                Button(
                    onClick = {
                        showClearDialog = false
                        onClearHistory()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = LumaireColors.Danger, contentColor = Color.White),
                ) { Text("Clear") }
            },
            dismissButton = {
                TextButton(onClick = { showClearDialog = false }) { Text("Cancel", color = LumaireColors.CinemaInk) }
            },
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.weight(1f)) {
                Text("Folders & Settings", style = MaterialTheme.typography.headlineMedium, color = LumaireColors.CinemaInk)
                userEmail?.let { Text(it, style = MaterialTheme.typography.labelMedium, color = LumaireColors.CinemaMuted) }
            }
            OutlinedButton(onClick = onSignOut) {
                Text("Sign out", color = LumaireColors.CinemaInk, fontSize = 12.sp)
            }
        }

        // Pair Google TV Card
        Surface(
            color = LumaireColors.CinemaSurface,
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LumaireColors.CinemaAmber.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
                .clickable(onClick = onOpenLinkTv),
        ) {
            Row(
                modifier = Modifier.padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Icon(Icons.Default.Tv, null, tint = LumaireColors.CinemaAmber, modifier = Modifier.size(28.dp))
                Column(Modifier.weight(1f)) {
                    Text("Sign in on Google TV", style = MaterialTheme.typography.titleMedium, color = LumaireColors.CinemaInk)
                    Text("Approve a 6-character TV code from your phone", style = MaterialTheme.typography.bodyMedium, color = LumaireColors.CinemaMuted)
                }
                Icon(Icons.Default.ChevronRight, null, tint = LumaireColors.CinemaMuted)
            }
        }

        state.syncSummary?.let { sum ->
            Surface(
                color = LumaireColors.CinemaSurface,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(12.dp)),
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("LIBRARY SUMMARY", color = LumaireColors.CinemaAmber, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                    Text(
                        "${sum.totalVideos} videos · ${LumaireFormats.formatBytes(sum.totalBytes)} · ${sum.subtitleCount} subtitles",
                        color = LumaireColors.CinemaInk,
                        fontSize = 13.sp,
                    )
                    if (sum.lastSyncedAt.isNotBlank()) {
                        Text("Last synced: ${sum.lastSyncedAt}", color = LumaireColors.CinemaMuted, fontSize = 11.sp)
                    }
                }
            }
        }

        if (state.isSyncingDrive) {
            Surface(color = LumaireColors.CinemaRaised, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(state.syncProgressText.ifBlank { "Syncing Google Drive…" }, color = LumaireColors.CinemaInk, fontSize = 13.sp)
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth(), color = LumaireColors.CinemaAmber)
                    Text("${state.syncFoundCount} video(s) found", color = LumaireColors.CinemaMuted, fontSize = 11.sp)
                }
            }
        }

        // Drive folder browser
        Surface(
            color = LumaireColors.CinemaSurface,
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(14.dp)),
        ) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = {
                        sourceShared = false
                        breadcrumbs = listOf(DriveFolder("root", "My Drive"))
                    }) { Text("My Drive", color = if (!sourceShared) LumaireColors.CinemaAmber else LumaireColors.CinemaMuted) }
                    OutlinedButton(onClick = {
                        sourceShared = true
                        breadcrumbs = listOf(DriveFolder("shared", "Shared Drives"))
                    }) { Text("Shared", color = if (sourceShared) LumaireColors.CinemaAmber else LumaireColors.CinemaMuted) }
                    val allSelected = ALL_VIDEOS_FOLDER_ID in selected
                    OutlinedButton(onClick = {
                        dirty = true
                        if (allSelected) {
                            selected.remove(ALL_VIDEOS_FOLDER_ID)
                        } else {
                            selected.clear()
                            selected[ALL_VIDEOS_FOLDER_ID] = ConnectedFolder(
                                ALL_VIDEOS_FOLDER_ID,
                                "All Videos in Google Drive",
                                isAllVideos = true,
                                selectedAt = Instant.now().toString(),
                            )
                        }
                    }) { Text("All Videos", color = if (allSelected) LumaireColors.CinemaAmber else LumaireColors.CinemaMuted) }
                }
                if (selected.isNotEmpty()) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        selected.values.forEach { folder ->
                            Surface(
                                color = LumaireColors.CinemaRaised,
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier.border(1.dp, LumaireColors.CinemaAmber.copy(alpha = 0.45f), RoundedCornerShape(8.dp)),
                            ) {
                                Row(
                                    modifier = Modifier.padding(start = 10.dp, end = 6.dp, top = 4.dp, bottom = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Text(folder.name, color = LumaireColors.CinemaInk, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Icon(
                                        Icons.Default.Close,
                                        "Remove ${folder.name}",
                                        tint = LumaireColors.CinemaMuted,
                                        modifier = Modifier
                                            .size(14.dp)
                                            .clickable {
                                                dirty = true
                                                selected.remove(folder.id)
                                            },
                                    )
                                }
                            }
                        }
                    }
                }
                Text(
                    breadcrumbs.joinToString(" / ") { it.name },
                    style = MaterialTheme.typography.labelMedium,
                    color = LumaireColors.CinemaMuted,
                )
                if (breadcrumbs.size > 1) {
                    TextButton(onClick = { breadcrumbs = breadcrumbs.dropLast(1) }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Up one folder")
                    }
                }
                if (isLoading) {
                    Box(Modifier.fillMaxWidth().padding(20.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(color = LumaireColors.CinemaAmber, modifier = Modifier.size(24.dp))
                    }
                } else {
                    listedFolders.forEach { folder ->
                        val isSel = folder.id in selected
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Row(
                                modifier = Modifier
                                    .weight(1f)
                                    .clickable { breadcrumbs = breadcrumbs + folder }
                                    .padding(vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Icon(Icons.Default.Folder, null, tint = LumaireColors.CinemaAmber, modifier = Modifier.size(18.dp))
                                Text(folder.name, color = LumaireColors.CinemaInk, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            TextButton(onClick = {
                                dirty = true
                                selected.remove(ALL_VIDEOS_FOLDER_ID)
                                if (isSel) selected.remove(folder.id)
                                else selected[folder.id] = ConnectedFolder(folder.id, folder.name, folder.driveName, selectedAt = Instant.now().toString())
                            }) {
                                Text(if (isSel) "Selected" else "Select", color = if (isSel) LumaireColors.CinemaAmber else LumaireColors.CinemaMuted)
                            }
                        }
                        HorizontalDivider(color = LumaireColors.CinemaBorder)
                    }
                }
                Button(
                    onClick = {
                        dirty = false
                        onSaveAndSync(selected.values.toList())
                    },
                    enabled = selected.isNotEmpty() && !state.isSyncingDrive,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = LumaireColors.CinemaAmber,
                        contentColor = LumaireColors.CinemaBlack,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Icon(Icons.Default.Refresh, null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Save & Sync (${selected.size})", fontWeight = FontWeight.SemiBold)
                }
            }
        }

        // Cloud Sync & Playback preferences
        Surface(
            color = LumaireColors.CinemaSurface,
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(14.dp)),
        ) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Default.Cloud, null, tint = LumaireColors.CinemaAmber)
                    Column(Modifier.weight(1f)) {
                        Text("Cross-Device Sync", style = MaterialTheme.typography.titleMedium, color = LumaireColors.CinemaInk)
                        Text(state.cloudSyncStatus.label, style = MaterialTheme.typography.labelMedium, color = LumaireColors.CinemaMuted)
                    }
                    TextButton(onClick = onCloudSyncNow) { Text("Sync") }
                }
                if (!state.cloudSyncError.isNullOrBlank()) {
                    Text(state.cloudSyncError.orEmpty(), color = LumaireColors.Danger, fontSize = 12.sp)
                }
                PreferenceToggle("Cloud sync (Firestore)", state.cloudSyncEnabled, onToggleCloudSync)
                PreferenceToggle("Autoplay next episode", state.settings.autoplayNext) {
                    onUpdateSettings(state.settings.copy(autoplayNext = it))
                }
                PreferenceToggle("Auto-skip intros", state.settings.autoSkipIntro) {
                    onUpdateSettings(state.settings.copy(autoSkipIntro = it))
                }
                PreferenceToggle("Auto-skip recaps", state.settings.autoSkipRecap) {
                    onUpdateSettings(state.settings.copy(autoSkipRecap = it))
                }
                PreferenceToggle("Auto-load sidecar subtitles", state.settings.rememberSubtitles) {
                    onUpdateSettings(state.settings.copy(rememberSubtitles = it))
                }

                Text("Default Playback Speed", color = LumaireColors.CinemaMuted, fontSize = 11.sp)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf(0.75, 1.0, 1.25, 1.5, 2.0).forEach { spd ->
                        FilterChipPill("${spd}×", state.settings.defaultSpeed == spd) {
                            onUpdateSettings(state.settings.copy(defaultSpeed = spd))
                        }
                    }
                }

                val subStyle = state.enhancements.subtitleStyle
                Text("Subtitle Style", color = LumaireColors.CinemaMuted, fontSize = 11.sp)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("sm" to "S", "md" to "M", "lg" to "L", "xl" to "XL").forEach { (code, label) ->
                        FilterChipPill(label, subStyle.size == code) {
                            onUpdateSubtitleStyle(subStyle.copy(size = code))
                        }
                    }
                    listOf("none" to "No BG", "soft" to "Soft", "solid" to "Solid").forEach { (code, label) ->
                        FilterChipPill(label, subStyle.bgOpacity == code) {
                            onUpdateSubtitleStyle(subStyle.copy(bgOpacity = code))
                        }
                    }
                    listOf("#ffffff" to "White", "#f5c542" to "Amber", "#60a5fa" to "Blue").forEach { (hex, label) ->
                        FilterChipPill(label, subStyle.color.equals(hex, ignoreCase = true)) {
                            onUpdateSubtitleStyle(subStyle.copy(color = hex))
                        }
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = serverDraft,
                        onValueChange = { serverDraft = it },
                        label = { Text("Server URL") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                        colors = lumaireFieldColors(),
                    )
                    OutlinedButton(onClick = { onUpdateServerUrl(serverDraft) }) { Text("Save") }
                }
                Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                    TextButton(onClick = onSyncNow) { Text("Re-sync Drive", color = LumaireColors.CinemaAmber) }
                    TextButton(onClick = { showClearDialog = true }) { Text("Clear history", color = LumaireColors.Danger) }
                }
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun PreferenceToggle(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Text(label, color = LumaireColors.CinemaInk, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        Switch(
            checked = checked,
            onCheckedChange = onChange,
            colors = SwitchDefaults.colors(checkedTrackColor = LumaireColors.CinemaAmber, checkedThumbColor = LumaireColors.CinemaBlack),
        )
    }
}

@Composable
fun LinkTvScreen(
    initialCode: String?,
    lookup: TvCodeLookupResponse?,
    isApproving: Boolean,
    approvedDevice: String?,
    userEmail: String?,
    onCodeChange: (String) -> Unit,
    onApprove: (String) -> Unit,
    onClose: () -> Unit,
) {
    var code by remember { mutableStateOf(initialCode.orEmpty()) }
    LaunchedEffect(initialCode) {
        val cleaned = initialCode.orEmpty()
        if (cleaned.isNotBlank() && cleaned != code) {
            code = cleaned
        }
    }

    BackHandler(onBack = onClose)

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(LumaireColors.CinemaBlack)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
    ) {
        IconButton(onClick = onClose, modifier = Modifier.align(Alignment.TopEnd)) {
            Icon(Icons.Default.Close, "Close", tint = LumaireColors.CinemaInk)
        }
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .align(Alignment.Center),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            Icon(
                imageVector = if (approvedDevice != null) Icons.Default.CheckCircle else Icons.Default.Tv,
                contentDescription = null,
                tint = LumaireColors.CinemaAmber,
                modifier = Modifier.size(56.dp),
            )
            if (approvedDevice != null) {
                Text("TV Connected", style = MaterialTheme.typography.headlineLarge, color = LumaireColors.CinemaInk)
                Text(
                    "$approvedDevice is now signing into your Lumaire library.",
                    color = LumaireColors.CinemaMuted,
                    textAlign = TextAlign.Center,
                )
                Button(
                    onClick = onClose,
                    colors = ButtonDefaults.buttonColors(containerColor = LumaireColors.CinemaAmber, contentColor = LumaireColors.CinemaBlack),
                ) { Text("Done", fontWeight = FontWeight.SemiBold) }
            } else {
                Text("Pair your Google TV", style = MaterialTheme.typography.headlineLarge, color = LumaireColors.CinemaInk)
                Text(
                    "Enter the 6-character code displayed on Lumaire for TV.",
                    color = LumaireColors.CinemaMuted,
                    textAlign = TextAlign.Center,
                )
                OutlinedTextField(
                    value = code,
                    onValueChange = { raw ->
                        val cleaned = raw.uppercase().filter { it.isLetterOrDigit() }.take(6)
                        code = cleaned
                        onCodeChange(cleaned)
                    },
                    placeholder = { Text("AB3K9P", fontFamily = FontFamily.Monospace) },
                    singleLine = true,
                    textStyle = MaterialTheme.typography.headlineMedium.copy(
                        fontFamily = FontFamily.Monospace,
                        letterSpacing = 6.sp,
                        textAlign = TextAlign.Center,
                    ),
                    colors = lumaireFieldColors(),
                    modifier = Modifier.fillMaxWidth(0.85f),
                )
                if (lookup != null) {
                    if (lookup.valid) {
                        Text("Ready to connect ${lookup.deviceName}", color = LumaireColors.CinemaAmber, fontSize = 13.sp)
                        Button(
                            onClick = { onApprove(code) },
                            enabled = !isApproving && userEmail != null,
                            colors = ButtonDefaults.buttonColors(containerColor = LumaireColors.CinemaAmber, contentColor = LumaireColors.CinemaBlack),
                            modifier = Modifier.fillMaxWidth(0.85f).height(48.dp),
                        ) {
                            Text(if (isApproving) "Connecting…" else "Approve ${lookup.deviceName}", fontWeight = FontWeight.SemiBold)
                        }
                    } else if (!lookup.error.isNullOrBlank()) {
                        Text(lookup.error.orEmpty(), color = LumaireColors.Danger, textAlign = TextAlign.Center, fontSize = 13.sp)
                    }
                }
                userEmail?.let {
                    Text("Account: $it (read-only Drive)", color = LumaireColors.CinemaMuted, fontSize = 12.sp)
                }
            }
        }
    }
}

@Composable
private fun lumaireFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedTextColor = LumaireColors.CinemaInk,
    unfocusedTextColor = LumaireColors.CinemaInk,
    focusedBorderColor = LumaireColors.CinemaAmber,
    unfocusedBorderColor = LumaireColors.CinemaBorderStrong,
    focusedContainerColor = LumaireColors.CinemaBlack,
    unfocusedContainerColor = LumaireColors.CinemaSurface,
    cursorColor = LumaireColors.CinemaAmber,
)
