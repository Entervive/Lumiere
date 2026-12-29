package pl.entervive.lumaire.tv.ui

import android.app.Activity
import android.content.Intent
import android.speech.RecognizerIntent
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Security
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import pl.entervive.lumaire.core.design.LumaireColors
import pl.entervive.lumaire.core.model.ArtworkMetadata
import pl.entervive.lumaire.core.model.CloudSyncStatus
import pl.entervive.lumaire.core.model.ImdbSearchCandidate
import pl.entervive.lumaire.core.model.LibraryEpisode
import pl.entervive.lumaire.core.model.LibraryExtra
import pl.entervive.lumaire.core.model.LibraryFilters
import pl.entervive.lumaire.core.model.LibraryItem
import pl.entervive.lumaire.core.model.LibraryMovie
import pl.entervive.lumaire.core.model.LibrarySeries
import pl.entervive.lumaire.core.model.LumaireFormats
import pl.entervive.lumaire.core.model.MediaParser
import pl.entervive.lumaire.core.model.PlayerEnhancements
import pl.entervive.lumaire.core.model.PlayerSettings
import pl.entervive.lumaire.core.model.UpNextEntry
import pl.entervive.lumaire.core.model.WatchProgress
import pl.entervive.lumaire.core.network.LumaireLibraryState

/**
 * 10-foot D-pad focusable button styled for Google TV with unmistakable amber focus ring.
 */
@Composable
fun TvActionButton(
    label: String,
    modifier: Modifier = Modifier,
    primary: Boolean = false,
    icon: (@Composable () -> Unit)? = null,
    onClick: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.05f else 1f, label = "tvBtnScale")
    val bg = when {
        primary -> LumaireColors.CinemaAmber
        focused -> Color(0xFF282832)
        else -> LumaireColors.CinemaRaised
    }
    val contentColor = if (primary) LumaireColors.CinemaBlack else LumaireColors.CinemaInk
    val borderColor = if (focused) LumaireColors.CinemaInk else LumaireColors.CinemaBorderStrong

    Surface(
        color = bg,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(if (focused) 2.5.dp else 1.dp, borderColor),
        modifier = modifier
            .scale(scale)
            .onFocusChanged { focused = it.isFocused || it.hasFocus }
            .clickable(onClick = onClick),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 18.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            icon?.invoke()
            Text(
                text = label,
                color = contentColor,
                fontWeight = FontWeight.SemiBold,
                fontSize = 14.sp,
                maxLines = 1,
            )
        }
    }
}

/**
 * Primary Google TV Sign-In screen: Sign in from your phone via QR code or 6-character code.
 */
@Composable
fun TvPairingScreen(
    pairing: TvPairingUiState,
    serverUrl: String,
    onRefreshCode: () -> Unit,
    onUpdateServerUrl: (String) -> Unit,
) {
    var showServerDialog by remember { mutableStateOf(false) }
    var serverDraft by remember(serverUrl) { mutableStateOf(serverUrl) }
    val qrBitmap = remember(pairing.session?.verificationUrl) {
        pairing.session?.verificationUrl?.let { TvQrCodeGenerator.generate(it, 512) }
    }

    if (showServerDialog) {
        AlertDialog(
            onDismissRequest = { showServerDialog = false },
            containerColor = LumaireColors.CinemaSurface,
            title = { Text("Lumaire Server URL", color = LumaireColors.CinemaInk) },
            text = {
                OutlinedTextField(
                    value = serverDraft,
                    onValueChange = { serverDraft = it },
                    label = { Text("Server URL") },
                    singleLine = true,
                    colors = tvFieldColors(),
                    modifier = Modifier.fillMaxWidth(),
                )
            },
            confirmButton = {
                TvActionButton(label = "Save", primary = true) {
                    onUpdateServerUrl(serverDraft)
                    showServerDialog = false
                }
            },
            dismissButton = {
                TvActionButton(label = "Cancel") { showServerDialog = false }
            },
        )
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.horizontalGradient(
                    listOf(LumaireColors.CinemaBlack, Color(0xFF0E0B07), LumaireColors.CinemaBlack),
                ),
            )
            .padding(horizontal = 56.dp, vertical = 28.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxSize(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(48.dp),
        ) {
            Column(
                modifier = Modifier.weight(1.15f),
                verticalArrangement = Arrangement.spacedBy(18.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(LumaireColors.CinemaBlack)
                            .border(2.dp, LumaireColors.CinemaAmber.copy(alpha = 0.5f), RoundedCornerShape(12.dp)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(Icons.Default.PlayArrow, null, tint = LumaireColors.CinemaAmber, modifier = Modifier.size(26.dp))
                    }
                    Text("Lumaire", style = MaterialTheme.typography.headlineLarge, color = LumaireColors.CinemaInk)
                }

                Text("Sign in from your phone", style = MaterialTheme.typography.displayMedium, color = LumaireColors.CinemaInk)

                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    PairingStep("1", "Scan the QR code with your phone camera, or open ${pairing.session?.shortUrl ?: "${serverUrl.removePrefix("https://").removePrefix("http://")}/tv"}")
                    PairingStep("2", "Confirm the 6-character code and approve with Google")
                    PairingStep("3", "Your read-only Drive cinema library opens automatically")
                }

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .background(LumaireColors.CinemaSurface)
                        .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(10.dp))
                        .padding(horizontal = 16.dp, vertical = 10.dp),
                ) {
                    Icon(Icons.Default.Security, null, tint = LumaireColors.CinemaAmber, modifier = Modifier.size(18.dp))
                    Text("Read-only Google Drive access · Single-use in-memory handoff", color = LumaireColors.CinemaMuted, fontSize = 13.sp)
                }

                Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    TvActionButton(
                        label = "New Code",
                        primary = pairing.error != null,
                        icon = {
                            Icon(
                                Icons.Default.Refresh,
                                null,
                                tint = if (pairing.error != null) LumaireColors.CinemaBlack else LumaireColors.CinemaInk,
                                modifier = Modifier.size(18.dp),
                            )
                        },
                        onClick = onRefreshCode,
                    )
                    TvActionButton(label = "Server URL") {
                        serverDraft = serverUrl
                        showServerDialog = true
                    }
                }
            }

            Surface(
                color = LumaireColors.CinemaSurface,
                shape = RoundedCornerShape(24.dp),
                border = BorderStroke(1.dp, LumaireColors.CinemaBorderStrong),
                modifier = Modifier.weight(0.85f),
            ) {
                Column(
                    modifier = Modifier.padding(32.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(18.dp),
                ) {
                    when {
                        pairing.isLoading -> {
                            CircularProgressIndicator(color = LumaireColors.CinemaAmber, modifier = Modifier.size(48.dp))
                            Text(pairing.statusText, color = LumaireColors.CinemaMuted, fontSize = 15.sp)
                        }
                        pairing.error != null -> {
                            Text("Code Unavailable", style = MaterialTheme.typography.headlineMedium, color = LumaireColors.CinemaInk)
                            Text(pairing.error, color = LumaireColors.Danger, textAlign = TextAlign.Center, fontSize = 14.sp)
                        }
                        pairing.session != null -> {
                            val code = pairing.session.code
                            val formattedCode = if (code.length == 6) "${code.substring(0, 3)}  ${code.substring(3)}" else code
                            if (qrBitmap != null) {
                                Box(
                                    modifier = Modifier
                                        .size(216.dp)
                                        .clip(RoundedCornerShape(16.dp))
                                        .background(Color.White)
                                        .padding(10.dp),
                                ) {
                                    Image(
                                        bitmap = qrBitmap,
                                        contentDescription = "QR code to sign in on TV",
                                        modifier = Modifier.fillMaxSize(),
                                    )
                                }
                            } else {
                                Box(
                                    modifier = Modifier
                                        .size(180.dp)
                                        .clip(RoundedCornerShape(16.dp))
                                        .background(LumaireColors.CinemaRaised)
                                        .padding(16.dp),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(
                                        "QR unavailable — enter the code below on your phone",
                                        color = LumaireColors.CinemaMuted,
                                        fontSize = 13.sp,
                                        textAlign = TextAlign.Center,
                                    )
                                }
                            }
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text("PAIRING CODE", color = LumaireColors.CinemaAmber, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 2.sp)
                                Text(
                                    text = formattedCode,
                                    color = LumaireColors.CinemaInk,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 40.sp,
                                    letterSpacing = 4.sp,
                                )
                            }
                            val frac = (pairing.secondsRemaining / 300f).coerceIn(0f, 1f)
                            LinearProgressIndicator(
                                progress = { frac },
                                color = LumaireColors.CinemaAmber,
                                trackColor = Color.White.copy(alpha = 0.14f),
                                modifier = Modifier.fillMaxWidth(0.85f).height(4.dp).clip(RoundedCornerShape(2.dp)),
                            )
                            Text(
                                text = "${pairing.statusText} · ${LumaireFormats.formatTimestamp(pairing.secondsRemaining.toDouble())}",
                                color = LumaireColors.CinemaMuted,
                                fontSize = 13.sp,
                                textAlign = TextAlign.Center,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PairingStep(number: String, text: String) {
    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(
            modifier = Modifier
                .size(26.dp)
                .clip(RoundedCornerShape(13.dp))
                .background(LumaireColors.CinemaAmber.copy(alpha = 0.18f))
                .border(1.dp, LumaireColors.CinemaAmber.copy(alpha = 0.5f), RoundedCornerShape(13.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Text(number, color = LumaireColors.CinemaAmber, fontWeight = FontWeight.Bold, fontSize = 13.sp)
        }
        Text(text, color = LumaireColors.CinemaInkSecondary, fontSize = 16.sp, lineHeight = 23.sp, modifier = Modifier.padding(top = 1.dp))
    }
}

@Composable
fun TvTopNavBar(
    selectedTab: TvTab,
    isSyncing: Boolean,
    onSelectTab: (TvTab) -> Unit,
    onSync: () -> Unit,
) {
    // Clean TV top navigation — strictly NO Cast button on Google TV!
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 48.dp, vertical = 20.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("Lumaire", style = MaterialTheme.typography.headlineMedium, color = LumaireColors.CinemaInk, modifier = Modifier.padding(end = 20.dp))
        TvTab.entries.forEach { tab ->
            var focused by remember { mutableStateOf(false) }
            val active = tab == selectedTab
            val bg = when {
                focused -> LumaireColors.CinemaAmber
                active -> Color.White.copy(alpha = 0.14f)
                else -> Color.Transparent
            }
            val fg = when {
                focused -> LumaireColors.CinemaBlack
                active -> LumaireColors.CinemaInk
                else -> LumaireColors.CinemaMuted
            }
            Surface(
                color = bg,
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier
                    .onFocusChanged { focused = it.isFocused || it.hasFocus }
                    .clickable { onSelectTab(tab) },
            ) {
                Text(
                    text = tab.label,
                    color = fg,
                    fontWeight = if (active || focused) FontWeight.SemiBold else FontWeight.Medium,
                    fontSize = 14.sp,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
        }
        Spacer(Modifier.weight(1f))
        TvActionButton(label = if (isSyncing) "Syncing…" else "Sync", onClick = onSync)
    }
}

@Composable
fun TvHomeScreen(
    state: LumaireLibraryState,
    listState: LazyListState = rememberLazyListState(),
    onOpenDetails: (LibraryItem) -> Unit,
    onQuickPlay: (LibraryItem) -> Unit,
    onResumeEntry: (UpNextEntry) -> Unit,
    onSync: () -> Unit,
    onScanAllVideos: () -> Unit,
) {
    if (state.items.isEmpty()) {
        val isLoading = state.isSyncingDrive || state.cloudSyncStatus == CloudSyncStatus.SYNCING
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.padding(horizontal = 64.dp),
            ) {
                if (isLoading) {
                    CircularProgressIndicator(color = LumaireColors.CinemaAmber, modifier = Modifier.size(44.dp))
                    Text("Syncing your Google Drive library…", style = MaterialTheme.typography.headlineLarge, color = LumaireColors.CinemaInk, textAlign = TextAlign.Center)
                    if (state.syncProgressText.isNotBlank()) {
                        Text(
                            text = if (state.syncFoundCount > 0) "${state.syncProgressText} (${state.syncFoundCount} found)" else state.syncProgressText,
                            color = LumaireColors.CinemaMuted,
                            fontSize = 15.sp,
                            textAlign = TextAlign.Center,
                        )
                    }
                } else {
                    Text("No videos found yet", style = MaterialTheme.typography.headlineLarge, color = LumaireColors.CinemaInk, textAlign = TextAlign.Center)
                    Text("Scan all videos in Google Drive or select folders on your phone or web app.", color = LumaireColors.CinemaMuted, fontSize = 15.sp, textAlign = TextAlign.Center)
                    val detailMsg = state.cloudSyncError?.takeIf { it.isNotBlank() } ?: state.statusMessage?.takeIf { it.isNotBlank() }
                    if (detailMsg != null) {
                        Text(detailMsg, color = if (state.cloudSyncError != null) LumaireColors.Danger else LumaireColors.CinemaAmber, fontSize = 13.sp, textAlign = TextAlign.Center)
                    }
                    Spacer(Modifier.height(6.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        TvActionButton(label = "Scan All Drive Videos", primary = true, onClick = onScanAllVideos)
                        TvActionButton(label = "Re-sync", onClick = onSync)
                    }
                }
            }
        }
        return
    }

    val hero = state.upNext.firstOrNull()?.item ?: state.items.first()
    val heroArt = state.artworkMap[hero.id]
    val movies = state.items.filterIsInstance<LibraryMovie>()
    val series = state.items.filterIsInstance<LibrarySeries>()

    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 48.dp),
    ) {
        item {
            TvSpotlightHero(
                item = hero,
                art = heroArt,
                onPlay = { onQuickPlay(hero) },
                onDetails = { onOpenDetails(hero) },
            )
        }

        if (state.upNext.isNotEmpty()) {
            item {
                TvRowTitle("Up Next")
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 48.dp),
                    horizontalArrangement = Arrangement.spacedBy(18.dp),
                ) {
                    items(state.upNext, key = { it.key }) { entry ->
                        TvUpNextCard(entry, state.artworkMap[entry.item.id]) { onResumeEntry(entry) }
                    }
                }
                Spacer(Modifier.height(28.dp))
            }
        }

        if (movies.isNotEmpty()) {
            item {
                TvRowTitle("Movies")
                TvPosterRow(movies, state.artworkMap, state.progressMap, onOpenDetails)
                Spacer(Modifier.height(28.dp))
            }
        }

        if (series.isNotEmpty()) {
            item {
                TvRowTitle("TV Series")
                TvPosterRow(series, state.artworkMap, state.progressMap, onOpenDetails)
            }
        }
    }
}

@Composable
private fun TvSpotlightHero(
    item: LibraryItem,
    art: ArtworkMetadata?,
    onPlay: () -> Unit,
    onDetails: () -> Unit,
) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(340.dp)
            .padding(horizontal = 48.dp, vertical = 10.dp)
            .clip(RoundedCornerShape(20.dp))
            .background(LumaireColors.CinemaSurface)
            .border(1.dp, LumaireColors.CinemaBorder, RoundedCornerShape(20.dp)),
    ) {
        val img = art?.backdropUrl ?: art?.posterUrl
        if (!img.isNullOrBlank()) {
            AsyncImage(model = img, contentDescription = item.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        }
        Box(
            modifier = Modifier.fillMaxSize().background(
                Brush.horizontalGradient(listOf(Color(0xEE050505), Color(0xAA050505), Color(0x22050505))),
            ),
        )
        Column(
            modifier = Modifier.align(Alignment.CenterStart).fillMaxWidth(0.6f).padding(36.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                text = listOfNotNull(
                    if (item.kind == "series") "SERIES" else "MOVIE",
                    (item.year ?: art?.year)?.toString(),
                    item.resolution.ifBlank { null },
                ).joinToString(" · "),
                color = LumaireColors.CinemaAmber,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 1.sp,
            )
            Text(item.title, style = MaterialTheme.typography.displayMedium, color = LumaireColors.CinemaInk, maxLines = 2, overflow = TextOverflow.Ellipsis)
            val overview = item.overview.ifBlank { art?.overview.orEmpty() }
            if (overview.isNotBlank()) {
                Text(overview, color = LumaireColors.CinemaInkSecondary, fontSize = 14.sp, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
            Spacer(Modifier.height(6.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                TvActionButton(
                    label = "Play",
                    primary = true,
                    icon = { Icon(Icons.Default.PlayArrow, null, tint = LumaireColors.CinemaBlack, modifier = Modifier.size(20.dp)) },
                    onClick = onPlay,
                )
                TvActionButton(label = "Details", onClick = onDetails)
            }
        }
    }
}

@Composable
private fun TvRowTitle(title: String) {
    Text(
        text = title,
        style = MaterialTheme.typography.titleLarge,
        color = LumaireColors.CinemaInk,
        modifier = Modifier.padding(horizontal = 48.dp, vertical = 12.dp),
    )
}

@Composable
private fun TvUpNextCard(
    entry: UpNextEntry,
    art: ArtworkMetadata?,
    onClick: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.05f else 1f, label = "upNextScale")
    val epArt = entry.episode?.let { art?.episodeArtwork(it.seasonNumber, it.episodeNumber) }
    val img = epArt?.imageUrl ?: art?.backdropUrl ?: art?.posterUrl

    Column(
        modifier = Modifier
            .width(270.dp)
            .scale(scale)
            .onFocusChanged { focused = it.isFocused || it.hasFocus }
            .clickable(onClick = onClick),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .clip(RoundedCornerShape(12.dp))
                .background(LumaireColors.CinemaSurface)
                .border(
                    width = if (focused) 3.dp else 1.dp,
                    color = if (focused) LumaireColors.CinemaAmber else LumaireColors.CinemaBorder,
                    shape = RoundedCornerShape(12.dp),
                ),
        ) {
            if (!img.isNullOrBlank()) {
                AsyncImage(model = img, contentDescription = entry.item.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            }
            val frac = entry.progress?.progressFraction ?: 0f
            if (frac > 0f) {
                Box(modifier = Modifier.align(Alignment.BottomStart).fillMaxWidth().height(4.dp).background(Color.White.copy(alpha = 0.22f))) {
                    Box(modifier = Modifier.fillMaxWidth(frac).height(4.dp).background(LumaireColors.CinemaAmber))
                }
            }
        }
        Spacer(Modifier.height(8.dp))
        Text(entry.item.title, color = if (focused) LumaireColors.CinemaAmber else LumaireColors.CinemaInk, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(
            text = entry.episode?.let { "${LumaireFormats.formatEpisodeCode(it.seasonNumber, it.episodeNumber)} · ${epArt?.title ?: it.title}" }
                ?: "Resume ${LumaireFormats.formatTimestamp(entry.progress?.positionSec ?: 0.0)}",
            color = LumaireColors.CinemaMuted,
            fontSize = 12.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun TvPosterRow(
    items: List<LibraryItem>,
    artworkMap: Map<String, ArtworkMetadata>,
    progressMap: Map<String, WatchProgress>,
    onOpenDetails: (LibraryItem) -> Unit,
) {
    LazyRow(
        contentPadding = PaddingValues(horizontal = 48.dp),
        horizontalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        items(items, key = { it.id }) { item ->
            TvPosterCard(
                item = item,
                art = artworkMap[item.id],
                status = MediaParser.getItemWatchStatus(item, progressMap),
                modifier = Modifier.width(150.dp),
                onClick = { onOpenDetails(item) },
            )
        }
    }
}

@Composable
fun TvPosterCard(
    item: LibraryItem,
    art: ArtworkMetadata?,
    status: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.06f else 1f, label = "tvPosterScale")

    Column(
        modifier = modifier
            .scale(scale)
            .onFocusChanged { focused = it.isFocused || it.hasFocus }
            .clickable(onClick = onClick),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f)
                .clip(RoundedCornerShape(12.dp))
                .background(LumaireColors.CinemaSurface)
                .border(
                    width = if (focused) 3.dp else 1.dp,
                    color = if (focused) LumaireColors.CinemaAmber else LumaireColors.CinemaBorder,
                    shape = RoundedCornerShape(12.dp),
                ),
        ) {
            if (!art?.posterUrl.isNullOrBlank()) {
                AsyncImage(model = art?.posterUrl, contentDescription = item.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            } else {
                Text(
                    text = item.title,
                    color = LumaireColors.CinemaMuted,
                    textAlign = TextAlign.Center,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.align(Alignment.Center).padding(10.dp),
                )
            }
            if (item.resolution.isNotBlank()) {
                Surface(
                    color = Color.Black.copy(alpha = 0.72f),
                    shape = RoundedCornerShape(5.dp),
                    modifier = Modifier.align(Alignment.TopStart).padding(6.dp),
                ) {
                    Text(
                        text = item.resolution,
                        color = LumaireColors.CinemaAmber,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 5.dp, vertical = 2.dp),
                    )
                }
            }
            if (status == "completed") {
                Icon(Icons.Default.CheckCircle, null, tint = LumaireColors.CinemaAmber, modifier = Modifier.align(Alignment.TopEnd).padding(8.dp).size(20.dp))
            }
        }
        Spacer(Modifier.height(7.dp))
        Text(
            text = item.title,
            color = if (focused) LumaireColors.CinemaAmber else LumaireColors.CinemaInk,
            fontWeight = FontWeight.Medium,
            fontSize = 13.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TvGridScreen(
    title: String,
    kind: String,
    state: LumaireLibraryState,
    filters: LibraryFilters = LibraryFilters(kind = kind),
    gridState: LazyGridState = rememberLazyGridState(),
    onFiltersChange: (LibraryFilters) -> Unit = {},
    onOpenDetails: (LibraryItem) -> Unit,
) {
    val items = remember(state.items, filters, state.progressMap, state.artworkMap) {
        MediaParser.filterAndSortItems(state.items, filters.copy(kind = kind), state.progressMap, state.artworkMap)
    }
    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 48.dp)) {
        Text(title, style = MaterialTheme.typography.headlineLarge, color = LumaireColors.CinemaInk, modifier = Modifier.padding(top = 8.dp, bottom = 10.dp))
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.padding(bottom = 14.dp),
        ) {
            listOf("all" to "All", "in-progress" to "In Progress", "unwatched" to "Unwatched", "completed" to "Watched").forEach { (value, label) ->
                TvActionButton(label = label, primary = filters.status == value) {
                    onFiltersChange(filters.copy(status = value))
                }
            }
            listOf("all" to "Any Res", "4K" to "4K", "1080p" to "1080p", "720p" to "720p").forEach { (value, label) ->
                TvActionButton(label = label, primary = filters.resolution == value) {
                    onFiltersChange(filters.copy(resolution = value))
                }
            }
            listOf("recent" to "Recent", "title" to "A–Z", "year" to "Year").forEach { (value, label) ->
                TvActionButton(label = "Sort: $label", primary = filters.sort == value) {
                    onFiltersChange(filters.copy(sort = value))
                }
            }
        }
        if (items.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("No matching titles", style = MaterialTheme.typography.headlineMedium, color = LumaireColors.CinemaInk)
                    Text("Try resetting filters to browse your full library.", color = LumaireColors.CinemaMuted)
                    TvActionButton(label = "Reset Filters", primary = true) {
                        onFiltersChange(LibraryFilters(kind = kind))
                    }
                }
            }
        } else {
            LazyVerticalGrid(
                state = gridState,
                columns = GridCells.Fixed(5),
                horizontalArrangement = Arrangement.spacedBy(20.dp),
                verticalArrangement = Arrangement.spacedBy(22.dp),
                contentPadding = PaddingValues(bottom = 48.dp),
            ) {
                items(items, key = { it.id }) { item ->
                    TvPosterCard(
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
fun TvSearchScreen(
    query: String,
    state: LumaireLibraryState,
    onQueryChange: (String) -> Unit,
    onOpenDetails: (LibraryItem) -> Unit,
) {
    val focusManager = LocalFocusManager.current
    val voiceLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        if (res.resultCode == Activity.RESULT_OK) {
            val spoken = res.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
            if (!spoken.isNullOrBlank()) onQueryChange(spoken)
        }
    }
    val filtered = remember(state.items, query, state.artworkMap, state.progressMap) {
        MediaParser.filterAndSortItems(state.items, LibraryFilters(query = query), state.progressMap, state.artworkMap)
    }
    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 48.dp)) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxWidth().padding(vertical = 14.dp),
        ) {
            OutlinedTextField(
                value = query,
                onValueChange = onQueryChange,
                leadingIcon = { Icon(Icons.Default.Search, null, tint = LumaireColors.CinemaAmber) },
                placeholder = { Text("Search movies, series, genres, cast…") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                colors = tvFieldColors(),
                modifier = Modifier.weight(1f),
            )
            TvActionButton(
                label = "Voice",
                icon = { Icon(Icons.Default.Mic, null, tint = LumaireColors.CinemaInk, modifier = Modifier.size(18.dp)) },
                onClick = {
                    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        putExtra(RecognizerIntent.EXTRA_PROMPT, "Search Lumaire")
                    }
                    try {
                        voiceLauncher.launch(intent)
                    } catch (_: Exception) {
                    }
                },
            )
        }
        LazyVerticalGrid(
            columns = GridCells.Fixed(5),
            horizontalArrangement = Arrangement.spacedBy(20.dp),
            verticalArrangement = Arrangement.spacedBy(22.dp),
            contentPadding = PaddingValues(bottom = 48.dp),
        ) {
            items(filtered, key = { it.id }) { item ->
                TvPosterCard(
                    item = item,
                    art = state.artworkMap[item.id],
                    status = MediaParser.getItemWatchStatus(item, state.progressMap),
                    onClick = { onOpenDetails(item) },
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TvDetailScreen(
    item: LibraryItem,
    state: LumaireLibraryState,
    imdbResults: List<ImdbSearchCandidate> = emptyList(),
    isSearchingImdb: Boolean = false,
    onBack: () -> Unit,
    onPlayMovie: (LibraryMovie) -> Unit,
    onPlayEpisode: (LibrarySeries, LibraryEpisode) -> Unit,
    onPlayExtra: (LibrarySeries, LibraryExtra) -> Unit = { _, _ -> },
    onToggleCollection: (String, String) -> Unit,
    onMarkWatched: (Boolean) -> Unit = {},
    onSearchImdb: (String) -> Unit = {},
    onSelectImdbMatch: (String) -> Unit = {},
    onClearImdbResults: () -> Unit = {},
) {
    BackHandler(onBack = onBack)

    val art = state.artworkMap[item.id]
    var seasonIdx by remember(item.id) { mutableIntStateOf(0) }
    var showImdbDialog by remember { mutableStateOf(false) }
    var imdbQuery by remember(item.id) { mutableStateOf(item.title) }
    val watchStatus = MediaParser.getItemWatchStatus(item, state.progressMap)
    val isWatched = watchStatus == "completed"

    if (showImdbDialog) {
        AlertDialog(
            onDismissRequest = {
                showImdbDialog = false
                onClearImdbResults()
            },
            containerColor = LumaireColors.CinemaSurface,
            title = { Text("Fix Poster / IMDb Match", color = LumaireColors.CinemaInk) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(
                            value = imdbQuery,
                            onValueChange = { imdbQuery = it },
                            singleLine = true,
                            placeholder = { Text("Title or tt-ID") },
                            colors = tvFieldColors(),
                            modifier = Modifier.weight(1f),
                        )
                        TvActionButton(label = "Search", primary = true) { onSearchImdb(imdbQuery) }
                    }
                    if (isSearchingImdb) {
                        CircularProgressIndicator(color = LumaireColors.CinemaAmber, modifier = Modifier.size(28.dp))
                    }
                    LazyColumn(modifier = Modifier.height(220.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(imdbResults, key = { it.imdbId }) { cand ->
                            TvActionButton(
                                label = "${cand.title}${cand.yearLabel?.let { " ($it)" } ?: ""} · ${cand.kindLabel}",
                                modifier = Modifier.fillMaxWidth(),
                                onClick = {
                                    onSelectImdbMatch(cand.imdbId)
                                    showImdbDialog = false
                                },
                            )
                        }
                    }
                }
            },
            confirmButton = {
                TvActionButton(label = "Close") {
                    showImdbDialog = false
                    onClearImdbResults()
                }
            },
        )
    }

    Box(modifier = Modifier.fillMaxSize().background(LumaireColors.CinemaBlack)) {
        val bg = art?.backdropUrl ?: art?.posterUrl
        if (!bg.isNullOrBlank()) {
            AsyncImage(model = bg, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        }
        Box(
            modifier = Modifier.fillMaxSize().background(
                Brush.verticalGradient(listOf(Color(0xBB050505), Color(0xE8050505), LumaireColors.CinemaBlack)),
            ),
        )
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 56.dp, vertical = 32.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(32.dp), verticalAlignment = Alignment.Top) {
                Box(
                    modifier = Modifier
                        .width(180.dp)
                        .aspectRatio(2f / 3f)
                        .clip(RoundedCornerShape(14.dp))
                        .background(LumaireColors.CinemaSurface)
                        .border(1.dp, LumaireColors.CinemaBorderStrong, RoundedCornerShape(14.dp)),
                ) {
                    if (!art?.posterUrl.isNullOrBlank()) {
                        AsyncImage(model = art?.posterUrl, contentDescription = item.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                    }
                }
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(item.title, style = MaterialTheme.typography.displayMedium, color = LumaireColors.CinemaInk)
                    val displayGenres = item.genres.ifEmpty { art?.genres.orEmpty() }
                    Text(
                        text = buildList {
                            (item.year ?: art?.year)?.let { add(it.toString()) }
                            if (item.resolution.isNotBlank()) add(item.resolution)
                            if (item is LibraryMovie && item.durationSec > 0) add(LumaireFormats.formatDuration(item.durationSec))
                            if (item is LibrarySeries) add("${item.seasons.size} Seasons · ${item.episodeCount} Episodes")
                            addAll(displayGenres.take(3))
                        }.joinToString(" · "),
                        color = LumaireColors.CinemaAmber,
                        fontSize = 14.sp,
                    )
                    val overview = item.overview.ifBlank { art?.overview.orEmpty() }
                    if (overview.isNotBlank()) {
                        Text(overview, color = LumaireColors.CinemaInkSecondary, fontSize = 15.sp, lineHeight = 22.sp, maxLines = 4, overflow = TextOverflow.Ellipsis)
                    }
                    if (!art?.cast.isNullOrBlank()) {
                        Text("Cast: ${art?.cast}", color = LumaireColors.CinemaMuted, fontSize = 13.sp)
                    }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        TvActionButton(
                            label = if (watchStatus == "in-progress") "Resume" else "Play",
                            primary = true,
                            icon = { Icon(Icons.Default.PlayArrow, null, tint = LumaireColors.CinemaBlack) },
                            onClick = {
                                when (item) {
                                    is LibraryMovie -> onPlayMovie(item)
                                    is LibrarySeries -> {
                                        val inProg = item.allEpisodes.firstOrNull {
                                            val p = state.progressMap[it.id]
                                            p != null && p.positionSec >= 10.0 && !p.completed
                                        }
                                        val ep = inProg
                                            ?: item.allEpisodes.firstOrNull { state.progressMap[it.id]?.completed != true }
                                            ?: item.allEpisodes.firstOrNull()
                                        if (ep != null) onPlayEpisode(item, ep)
                                    }
                                }
                            },
                        )
                        TvActionButton(
                            label = if (isWatched) "Mark Unwatched" else "Mark Watched",
                            onClick = { onMarkWatched(!isWatched) },
                        )
                        TvActionButton(label = "Fix Match") { showImdbDialog = true }
                        TvActionButton(label = "Back", onClick = onBack)
                    }
                    if (state.collections.isNotEmpty()) {
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            items(state.collections, key = { it.id }) { col ->
                                val included = item.id in col.itemIds
                                TvActionButton(
                                    label = col.name,
                                    icon = if (included) ({ Icon(Icons.Default.Check, null, tint = LumaireColors.CinemaAmber, modifier = Modifier.size(16.dp)) }) else null,
                                    onClick = { onToggleCollection(col.id, item.id) },
                                )
                            }
                        }
                    }
                }
            }

            if (item is LibrarySeries && item.seasons.isNotEmpty()) {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(item.seasons.size) { idx ->
                        val s = item.seasons[idx]
                        TvActionButton(label = "Season ${s.seasonNumber}", primary = idx == seasonIdx, onClick = { seasonIdx = idx })
                    }
                }
                val season = item.seasons.getOrNull(seasonIdx) ?: item.seasons.first()
                LazyRow(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    items(season.episodes, key = { it.id }) { ep ->
                        val prog = state.progressMap[ep.id]
                        val epArt = art?.episodeArtwork(ep.seasonNumber, ep.episodeNumber)
                        var focused by remember { mutableStateOf(false) }
                        val scale by animateFloatAsState(if (focused) 1.05f else 1f, label = "epScale")
                        Column(
                            modifier = Modifier
                                .width(250.dp)
                                .scale(scale)
                                .onFocusChanged { focused = it.isFocused || it.hasFocus }
                                .clickable { onPlayEpisode(item, ep) },
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .aspectRatio(16f / 9f)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(LumaireColors.CinemaSurface)
                                    .border(
                                        if (focused) 3.dp else 1.dp,
                                        if (focused) LumaireColors.CinemaAmber else LumaireColors.CinemaBorder,
                                        RoundedCornerShape(10.dp),
                                    ),
                            ) {
                                val img = epArt?.imageUrl ?: art?.backdropUrl ?: art?.posterUrl
                                if (!img.isNullOrBlank()) {
                                    AsyncImage(model = img, contentDescription = ep.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                                }
                                if (prog?.completed == true) {
                                    Icon(Icons.Default.CheckCircle, null, tint = LumaireColors.CinemaAmber, modifier = Modifier.align(Alignment.TopEnd).padding(6.dp).size(18.dp))
                                } else if (prog != null && prog.progressFraction > 0f) {
                                    Box(modifier = Modifier.align(Alignment.BottomStart).fillMaxWidth(prog.progressFraction).height(4.dp).background(LumaireColors.CinemaAmber))
                                }
                            }
                            Spacer(Modifier.height(6.dp))
                            Text(
                                "${LumaireFormats.formatEpisodeCode(ep.seasonNumber, ep.episodeNumber)} · ${epArt?.title ?: ep.title}",
                                color = if (focused) LumaireColors.CinemaAmber else LumaireColors.CinemaInk,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            val durLabel = if (ep.durationSec > 0) LumaireFormats.formatDuration(ep.durationSec) else ""
                            if (durLabel.isNotBlank()) {
                                Text(durLabel, color = LumaireColors.CinemaMuted, fontSize = 11.sp)
                            }
                            if (!epArt?.summary.isNullOrBlank()) {
                                Text(epArt?.summary.orEmpty(), color = LumaireColors.CinemaMuted, fontSize = 11.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
            }

            if (item is LibrarySeries && item.extras.isNotEmpty()) {
                Text("Extras & Specials", style = MaterialTheme.typography.titleMedium, color = LumaireColors.CinemaInk)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    items(item.extras, key = { it.id }) { extra ->
                        TvActionButton(
                            label = extra.title + if (extra.resolution.isNotBlank()) " · ${extra.resolution}" else "",
                            onClick = { onPlayExtra(item, extra) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun TvCollectionsScreen(
    state: LumaireLibraryState,
    onOpenDetails: (LibraryItem) -> Unit,
    onCreateCollection: (String, String?) -> Unit = { _, _ -> },
    onDeleteCollection: (String) -> Unit = {},
) {
    var showCreate by remember { mutableStateOf(false) }
    var nameDraft by remember { mutableStateOf("") }
    var descDraft by remember { mutableStateOf("") }
    var pendingDeleteId by remember { mutableStateOf<String?>(null) }

    if (showCreate) {
        AlertDialog(
            onDismissRequest = { showCreate = false },
            containerColor = LumaireColors.CinemaSurface,
            title = { Text("New Collection", color = LumaireColors.CinemaInk) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(value = nameDraft, onValueChange = { nameDraft = it }, label = { Text("Name") }, singleLine = true, colors = tvFieldColors())
                    OutlinedTextField(value = descDraft, onValueChange = { descDraft = it }, label = { Text("Description (optional)") }, singleLine = true, colors = tvFieldColors())
                }
            },
            confirmButton = {
                TvActionButton(label = "Create", primary = true) {
                    if (nameDraft.isNotBlank()) {
                        onCreateCollection(nameDraft, descDraft.ifBlank { null })
                        nameDraft = ""
                        descDraft = ""
                        showCreate = false
                    }
                }
            },
            dismissButton = {
                TvActionButton(label = "Cancel") { showCreate = false }
            },
        )
    }

    pendingDeleteId?.let { colId ->
        val colName = state.collections.find { it.id == colId }?.name ?: "this collection"
        AlertDialog(
            onDismissRequest = { pendingDeleteId = null },
            containerColor = LumaireColors.CinemaSurface,
            title = { Text("Delete Collection?", color = LumaireColors.CinemaInk) },
            text = { Text("Delete “$colName” across your synced devices?", color = LumaireColors.CinemaMuted) },
            confirmButton = {
                TvActionButton(label = "Delete", primary = true) {
                    onDeleteCollection(colId)
                    pendingDeleteId = null
                }
            },
            dismissButton = {
                TvActionButton(label = "Cancel") { pendingDeleteId = null }
            },
        )
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 48.dp),
        verticalArrangement = Arrangement.spacedBy(24.dp),
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 48.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Collections", style = MaterialTheme.typography.headlineLarge, color = LumaireColors.CinemaInk, modifier = Modifier.weight(1f))
                TvActionButton(
                    label = "New Collection",
                    primary = true,
                    icon = { Icon(Icons.Default.Add, null, tint = LumaireColors.CinemaBlack, modifier = Modifier.size(18.dp)) },
                    onClick = { showCreate = true },
                )
            }
        }
        if (state.collections.isEmpty()) {
            item {
                Box(Modifier.fillMaxWidth().padding(64.dp), contentAlignment = Alignment.Center) {
                    Text("No collections yet. Create one right here or from mobile or web.", color = LumaireColors.CinemaMuted, fontSize = 16.sp)
                }
            }
        }
        items(state.collections, key = { it.id }) { col ->
            val members = state.items.filter { it.id in col.itemIds }
            Column {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 48.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("${col.name} (${members.size})", style = MaterialTheme.typography.titleLarge, color = LumaireColors.CinemaInk)
                        if (!col.description.isNullOrBlank()) {
                            Text(col.description.orEmpty(), color = LumaireColors.CinemaMuted, fontSize = 13.sp)
                        }
                    }
                    TvActionButton(
                        label = "Delete",
                        icon = { Icon(Icons.Default.Delete, null, tint = LumaireColors.CinemaInk, modifier = Modifier.size(16.dp)) },
                        onClick = { pendingDeleteId = col.id },
                    )
                }
                if (members.isNotEmpty()) {
                    TvPosterRow(members, state.artworkMap, state.progressMap, onOpenDetails)
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TvSettingsScreen(
    state: LumaireLibraryState,
    userEmail: String?,
    onSyncDrive: () -> Unit,
    onSyncCloud: () -> Unit,
    onToggleCloudSync: (Boolean) -> Unit = {},
    onUpdateSettings: (PlayerSettings) -> Unit,
    onUpdateEnhancements: (PlayerEnhancements) -> Unit = {},
    onUpdateServerUrl: (String) -> Unit,
    onClearHistory: () -> Unit = {},
    onSignOut: () -> Unit,
) {
    var showServerDialog by remember { mutableStateOf(false) }
    var serverDraft by remember(state.serverUrl) { mutableStateOf(state.serverUrl) }
    var showClearConfirm by remember { mutableStateOf(false) }

    if (showServerDialog) {
        AlertDialog(
            onDismissRequest = { showServerDialog = false },
            containerColor = LumaireColors.CinemaSurface,
            title = { Text("Lumaire Server URL", color = LumaireColors.CinemaInk) },
            text = {
                OutlinedTextField(
                    value = serverDraft,
                    onValueChange = { serverDraft = it },
                    label = { Text("Server URL") },
                    singleLine = true,
                    colors = tvFieldColors(),
                    modifier = Modifier.fillMaxWidth(),
                )
            },
            confirmButton = {
                TvActionButton(label = "Save", primary = true) {
                    onUpdateServerUrl(serverDraft)
                    showServerDialog = false
                }
            },
            dismissButton = { TvActionButton(label = "Cancel") { showServerDialog = false } },
        )
    }

    if (showClearConfirm) {
        AlertDialog(
            onDismissRequest = { showClearConfirm = false },
            containerColor = LumaireColors.CinemaSurface,
            title = { Text("Clear Watch History?", color = LumaireColors.CinemaInk) },
            text = { Text("This clears your watch progress locally and in the cloud.", color = LumaireColors.CinemaMuted) },
            confirmButton = {
                TvActionButton(label = "Clear", primary = true) {
                    onClearHistory()
                    showClearConfirm = false
                }
            },
            dismissButton = { TvActionButton(label = "Cancel") { showClearConfirm = false } },
        )
    }

    // Strictly NO casting settings or cast controls on Google TV!
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 56.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text("Settings", style = MaterialTheme.typography.headlineLarge, color = LumaireColors.CinemaInk)
        userEmail?.let { Text("Signed in as $it", color = LumaireColors.CinemaAmber, fontSize = 14.sp) }

        FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            TvActionButton(label = if (state.isSyncingDrive) "Syncing Drive…" else "Re-sync Drive", primary = true, onClick = onSyncDrive)
            TvActionButton(label = "Sync Progress (${state.cloudSyncStatus.label})", onClick = onSyncCloud)
            TvActionButton(label = "Cloud Sync: ${if (state.cloudSyncEnabled) "ON" else "OFF"}") { onToggleCloudSync(!state.cloudSyncEnabled) }
            TvActionButton(label = "Server URL") {
                serverDraft = state.serverUrl
                showServerDialog = true
            }
            TvActionButton(label = "Clear History") { showClearConfirm = true }
            TvActionButton(label = "Sign out & Pair Phone", onClick = onSignOut)
        }

        Text("Playback", style = MaterialTheme.typography.titleMedium, color = LumaireColors.CinemaInk)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            TvActionButton(
                label = "Autoplay Next: ${if (state.settings.autoplayNext) "ON" else "OFF"}",
                onClick = { onUpdateSettings(state.settings.copy(autoplayNext = !state.settings.autoplayNext)) },
            )
            TvActionButton(
                label = "Auto-skip Intro: ${if (state.settings.autoSkipIntro) "ON" else "OFF"}",
                onClick = { onUpdateSettings(state.settings.copy(autoSkipIntro = !state.settings.autoSkipIntro)) },
            )
            TvActionButton(
                label = "Auto-skip Recap: ${if (state.settings.autoSkipRecap) "ON" else "OFF"}",
                onClick = { onUpdateSettings(state.settings.copy(autoSkipRecap = !state.settings.autoSkipRecap)) },
            )
            TvActionButton(
                label = "Remember Subtitles: ${if (state.settings.rememberSubtitles) "ON" else "OFF"}",
                onClick = { onUpdateSettings(state.settings.copy(rememberSubtitles = !state.settings.rememberSubtitles)) },
            )
        }

        Text("Subtitle Style", style = MaterialTheme.typography.titleMedium, color = LumaireColors.CinemaInk)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("sm", "md", "lg", "xl").forEach { sz ->
                TvActionButton(label = "Size ${sz.uppercase()}", primary = state.enhancements.subtitleStyle.size == sz) {
                    onUpdateEnhancements(state.enhancements.copy(subtitleStyle = state.enhancements.subtitleStyle.copy(size = sz)))
                }
            }
            listOf("none", "soft", "solid").forEach { bg ->
                TvActionButton(label = "Bg: $bg", primary = state.enhancements.subtitleStyle.bgOpacity == bg) {
                    onUpdateEnhancements(state.enhancements.copy(subtitleStyle = state.enhancements.subtitleStyle.copy(bgOpacity = bg)))
                }
            }
            listOf("#ffffff" to "White", "#f2a93b" to "Amber", "#e5e7eb" to "Silver", "#93c5fd" to "Ice").forEach { (hex, label) ->
                TvActionButton(label = label, primary = state.enhancements.subtitleStyle.color.equals(hex, ignoreCase = true)) {
                    onUpdateEnhancements(state.enhancements.copy(subtitleStyle = state.enhancements.subtitleStyle.copy(color = hex)))
                }
            }
        }
        Text("Current server: ${state.serverUrl}", color = LumaireColors.CinemaMuted, fontSize = 12.sp)
    }
}

@Composable
private fun tvFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedTextColor = LumaireColors.CinemaInk,
    unfocusedTextColor = LumaireColors.CinemaInk,
    focusedBorderColor = LumaireColors.CinemaAmber,
    unfocusedBorderColor = LumaireColors.CinemaBorderStrong,
    focusedContainerColor = LumaireColors.CinemaBlack,
    unfocusedContainerColor = LumaireColors.CinemaSurface,
    cursorColor = LumaireColors.CinemaAmber,
)
