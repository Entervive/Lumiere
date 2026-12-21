import {
  ComplexityDimension,
  Dimensions,
  ItemUserMeta,
  LibraryEpisode,
  LibraryFilters,
  LibraryItem,
  LibraryMovie,
  LibrarySeason,
  LibrarySeries,
  MediaFile,
  MoodDimension,
  PaceDimension,
  ParsedMeta,
  UpNextEntry,
  WatchProgress,
} from '../types';

const VIDEO_EXT_RE = /\.(mp4|m4v|mov|webm|mkv|avi|ogv|ts|m2ts)$/i;

const RELEASE_NOISE_RE =
  /\b(2160p|1440p|1080p|720p|480p|4k|uhd|fhd|hd|sd|hdr10\+?|hdr|dv|dovi|dolby[\s._-]*vision|bluray|blu[\s._-]*ray|bdrip|brrip|remux|web[\s._-]*dl|web[\s._-]*rip|webrip|hdtv|dvdrip|x264|x265|h\.?264|h\.?265|hevc|av1|aac|ac3|eac3|dts[\s._-]*hd|dts|truehd|atmos|flac|5\.1|7\.1|10bit|8bit|proper|repack|extended|unrated|directors?[\s._-]*cut|imax|dual[\s._-]*audio|multi|subbed|dubbed)\b/gi;

function titleCase(str: string): string {
  const minor = new Set(['a', 'an', 'the', 'and', 'but', 'or', 'for', 'nor', 'of', 'on', 'in', 'to', 'at', 'by']);
  return str
    .split(/\s+/)
    .filter(Boolean)
    .map((word, idx) => {
      if (/^[A-Z0-9]{2,5}$/.test(word)) return word;
      const lower = word.toLowerCase();
      if (idx > 0 && minor.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

function cleanSeparators(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\((?!(?:19|20)\d{2}\))[^)]*\)/g, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/\s*-\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectResolution(name: string, width: number, height: number): ParsedMeta['resolution'] {
  if (width >= 3200 || height >= 1800 || /\b(2160p|4k|uhd)\b/i.test(name)) return '4K';
  if (width >= 2200 || height >= 1300 || /\b1440p\b/i.test(name)) return '1440p';
  if (width >= 1600 || height >= 900 || /\b1080p\b/i.test(name)) return '1080p';
  if (width >= 1000 || height >= 600 || /\b720p\b/i.test(name)) return '720p';
  if (width > 0 || height > 0) return 'SD';
  return '';
}

function extractTechnicalTags(name: string): string[] {
  const tags: string[] = [];
  if (/\b(dv|dovi|dolby[\s._-]*vision)\b/i.test(name)) tags.push('Dolby Vision');
  else if (/\bhdr10\+?\b|\bhdr\b/i.test(name)) tags.push('HDR');
  if (/\batmos\b/i.test(name)) tags.push('Atmos');
  if (/\bremux\b/i.test(name)) tags.push('Remux');
  if (/\bimax\b/i.test(name)) tags.push('IMAX');
  if (/\b(x265|h\.?265|hevc)\b/i.test(name)) tags.push('HEVC');
  if (/\bav1\b/i.test(name)) tags.push('AV1');
  if (/\b60fps\b/i.test(name)) tags.push('60fps');
  return tags;
}

function stripNoise(raw: string): string {
  // Trim trailing release group after hyphen only when noise follows
  const withoutExt = raw.replace(VIDEO_EXT_RE, '');
  const noiseMatch = withoutExt.search(RELEASE_NOISE_RE);
  const clipped = noiseMatch > 2 ? withoutExt.slice(0, noiseMatch) : withoutExt;
  return cleanSeparators(clipped.replace(RELEASE_NOISE_RE, ' '));
}

function extractYear(raw: string): { year?: number; rest: string } {
  const match = raw.match(/(?:^|[\s._(\[-])((?:19\d{2}|20[0-2]\d))(?:$|[\s._)\]-])/);
  if (!match) return { rest: raw };
  const year = Number(match[1]);
  const index = raw.indexOf(match[1]);
  // Only split on year if it's after at least 2 characters (so "2001 A Space Odyssey" keeps title)
  if (index <= 2) {
    return { year, rest: raw };
  }
  return {
    year,
    rest: raw.slice(0, index).replace(/[\s._(\[-]+$/, ''),
  };
}

function isSeasonFolderName(name: string): number | null {
  const m = name.trim().match(/^(?:season|series|s)\s*0*(\d{1,2})$/i);
  return m ? Number(m[1]) : null;
}

export function parseMediaFile(file: MediaFile): ParsedMeta {
  const resolution = detectResolution(file.name, file.width, file.height);
  const tags = extractTechnicalTags(file.name);
  const withoutExt = file.name.replace(VIDEO_EXT_RE, '');

  const pathParts = file.folderPath
    .split(' / ')
    .map((s) => s.trim())
    .filter(Boolean);
  const immediateFolder = pathParts[pathParts.length - 1] || '';
  const parentFolder = pathParts[pathParts.length - 2] || '';
  const folderSeasonNum = isSeasonFolderName(immediateFolder);

  // Pattern 1: Standard S01E02 / S1 E02 / S01E02-E03
  const seMatch = withoutExt.match(/^(.*?)[\s._-]*S(\d{1,2})[\s._-]*E(\d{1,3})(?:[-E\d]*)(.*)$/i);
  if (seMatch) {
    const rawSeries = stripNoise(seMatch[1]) || (folderSeasonNum !== null ? parentFolder : '');
    const { year, rest } = extractYear(rawSeries);
    const cleanedSeries = titleCase(cleanSeparators(rest || rawSeries) || 'Untitled Series');
    const seasonNumber = Number(seMatch[2]);
    const episodeNumber = Number(seMatch[3]);
    const epRest = stripNoise(seMatch[4]);
    const episodeTitle = epRest.length >= 2 ? titleCase(epRest) : `Episode ${episodeNumber}`;

    return {
      cleanTitle: episodeTitle,
      year,
      resolution,
      tags,
      isEpisode: true,
      seriesTitle: cleanedSeries,
      seasonNumber,
      episodeNumber,
      episodeTitle,
    };
  }

  // Pattern 2: 1x02 format
  const xMatch = withoutExt.match(/^(.*?)[\s._-]+(\d{1,2})x(\d{2,3})(.*)$/i);
  if (xMatch) {
    const rawSeries = stripNoise(xMatch[1]);
    const { year, rest } = extractYear(rawSeries);
    const cleanedSeries = titleCase(cleanSeparators(rest || rawSeries) || 'Untitled Series');
    const seasonNumber = Number(xMatch[2]);
    const episodeNumber = Number(xMatch[3]);
    const epRest = stripNoise(xMatch[4]);
    const episodeTitle = epRest.length >= 2 ? titleCase(epRest) : `Episode ${episodeNumber}`;

    return {
      cleanTitle: episodeTitle,
      year,
      resolution,
      tags,
      isEpisode: true,
      seriesTitle: cleanedSeries,
      seasonNumber,
      episodeNumber,
      episodeTitle,
    };
  }

  // Pattern 3: Inside a "Season XX" folder (e.g. "My Show / Season 01 / 02 - Pilot.mp4")
  if (folderSeasonNum !== null && parentFolder) {
    const epNumMatch = withoutExt.match(/^(?:ep(?:isode)?[\s._-]*)?0*(\d{1,3})[\s._-]+(.*)$/i);
    const seriesClean = titleCase(cleanSeparators(extractYear(parentFolder).rest || parentFolder));
    const episodeNumber = epNumMatch ? Number(epNumMatch[1]) : 1;
    const epTitleRaw = epNumMatch ? stripNoise(epNumMatch[2]) : stripNoise(withoutExt);

    return {
      cleanTitle: epTitleRaw.length >= 2 ? titleCase(epTitleRaw) : `Episode ${episodeNumber}`,
      year: extractYear(parentFolder).year,
      resolution,
      tags,
      isEpisode: true,
      seriesTitle: seriesClean,
      seasonNumber: folderSeasonNum,
      episodeNumber,
      episodeTitle: epTitleRaw.length >= 2 ? titleCase(epTitleRaw) : `Episode ${episodeNumber}`,
    };
  }

  // Standalone Movie / Video
  const { year, rest } = extractYear(withoutExt);
  const cleaned = stripNoise(rest || withoutExt) || cleanSeparators(withoutExt) || file.name;

  return {
    cleanTitle: titleCase(cleaned),
    year,
    resolution,
    tags,
    isEpisode: false,
  };
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function inferDimensionsAndGenres(
  title: string,
  folderPath: string,
  durationSec: number,
  isSeries: boolean
): { dimensions: Dimensions; genres: string[] } {
  const haystack = `${title} ${folderPath}`.toLowerCase();
  const genres: string[] = [];
  let pace: PaceDimension | undefined;
  let mood: MoodDimension | undefined;
  let complexity: ComplexityDimension | undefined;

  if (/sci[\s-]?fi|science fiction|space|cyber/.test(haystack)) {
    genres.push('Sci-Fi');
    mood = mood || 'Atmospheric';
    complexity = complexity || 'Layered';
  }
  if (/thriller|mystery|noir|crime|detective/.test(haystack)) {
    genres.push('Thriller');
    mood = mood || 'Intense';
    complexity = complexity || 'Layered';
  }
  if (/horror|ghost|haunt|slasher/.test(haystack)) {
    genres.push('Horror');
    mood = mood || 'Intense';
    pace = pace || 'Steady';
  }
  if (/comedy|sitcom|stand[\s-]?up|funny/.test(haystack)) {
    genres.push('Comedy');
    mood = mood || 'Light';
    complexity = complexity || 'Relaxed';
  }
  if (/docu|documentary|nature|history|essay/.test(haystack)) {
    genres.push('Documentary');
    pace = pace || 'Steady';
    complexity = complexity || 'Layered';
  }
  if (/action|adventure|marvel|heist/.test(haystack)) {
    genres.push('Action');
    pace = pace || 'Brisk';
    mood = mood || 'Intense';
  }
  if (/drama|indie|arthouse|criterion|a24/.test(haystack)) {
    genres.push('Drama');
    pace = pace || 'Contemplative';
    mood = mood || 'Atmospheric';
  }
  if (/romance|family|animation|anime|ghibli|pixar/.test(haystack)) {
    genres.push(/anim/.test(haystack) ? 'Animation' : 'Family');
    mood = mood || 'Warm';
  }

  // Fallback gentle pace heuristic from runtime only
  if (!pace && durationSec > 0) {
    if (isSeries || durationSec < 45 * 60) pace = 'Brisk';
    else if (durationSec > 135 * 60) pace = 'Contemplative';
    else pace = 'Steady';
  }

  if (!mood && genres.length === 0) mood = undefined;
  if (!complexity && durationSec > 150 * 60) complexity = 'Layered';

  return {
    dimensions: { pace, mood, complexity },
    genres,
  };
}

export function buildLibraryItems(
  files: MediaFile[],
  userMetaMap: Record<string, ItemUserMeta>
): LibraryItem[] {
  const movies: LibraryMovie[] = [];
  const seriesBuckets = new Map<
    string,
    {
      title: string;
      year?: number;
      folderPath: string;
      resolutionRank: number;
      resolution: string;
      tags: Set<string>;
      episodes: LibraryEpisode[];
      latestModified: number;
      thumbFileId: string;
    }
  >();

  const resRank: Record<string, number> = {
    '': 0,
    SD: 1,
    '720p': 2,
    '1080p': 3,
    '1440p': 4,
    '4K': 5,
  };

  for (const file of files) {
    const parsed = parseMediaFile(file);
    const durationSec = file.durationMs > 0 ? Math.round(file.durationMs / 1000) : 0;
    const modMs = Date.parse(file.modifiedTime) || Date.now();

    if (parsed.isEpisode && parsed.seriesTitle) {
      const slug = slugify(parsed.seriesTitle) || slugify(file.parentId);
      const seasonNumber = parsed.seasonNumber ?? 1;
      const episodeNumber = parsed.episodeNumber ?? 1;
      const episode: LibraryEpisode = {
        id: file.id,
        title: parsed.episodeTitle || `Episode ${episodeNumber}`,
        seasonNumber,
        episodeNumber,
        file,
        parsed,
        durationSec,
      };

      const bucket = seriesBuckets.get(slug);
      if (!bucket) {
        seriesBuckets.set(slug, {
          title: parsed.seriesTitle,
          year: parsed.year,
          folderPath: file.folderPath,
          resolutionRank: resRank[parsed.resolution] || 0,
          resolution: parsed.resolution,
          tags: new Set(parsed.tags),
          episodes: [episode],
          latestModified: modMs,
          thumbFileId: file.hasThumbnail ? file.id : file.id,
        });
      } else {
        bucket.episodes.push(episode);
        if (!bucket.year && parsed.year) bucket.year = parsed.year;
        const r = resRank[parsed.resolution] || 0;
        if (r > bucket.resolutionRank) {
          bucket.resolutionRank = r;
          bucket.resolution = parsed.resolution;
        }
        parsed.tags.forEach((t) => bucket.tags.add(t));
        if (modMs > bucket.latestModified) bucket.latestModified = modMs;
        if (file.hasThumbnail) bucket.thumbFileId = file.id;
      }
    } else {
      const itemId = `movie:${file.id}`;
      const override = userMetaMap[itemId];
      const inferred = inferDimensionsAndGenres(parsed.cleanTitle, file.folderPath, durationSec, false);
      const hasUserDims = Boolean(
        override?.dimensions &&
          (override.dimensions.pace || override.dimensions.mood || override.dimensions.complexity)
      );

      movies.push({
        id: itemId,
        kind: 'movie',
        title: override?.title || parsed.cleanTitle,
        year: override?.year ?? parsed.year,
        resolution: parsed.resolution,
        tags: parsed.tags,
        folderPath: file.folderPath,
        file,
        durationSec,
        addedAt: modMs,
        dimensions: hasUserDims ? override!.dimensions! : inferred.dimensions,
        genres: override?.genres?.length ? override.genres : inferred.genres,
        overview: override?.overview || '',
        directorNote: override?.directorNote || '',
        inferredDimensions: !override?.manuallyTagged,
        primaryFileId: file.id,
      });
    }
  }

  const seriesList: LibrarySeries[] = [];
  for (const [slug, bucket] of seriesBuckets.entries()) {
    const seasonMap = new Map<number, LibraryEpisode[]>();
    for (const ep of bucket.episodes) {
      if (!seasonMap.has(ep.seasonNumber)) seasonMap.set(ep.seasonNumber, []);
      seasonMap.get(ep.seasonNumber)!.push(ep);
    }

    const seasons: LibrarySeason[] = Array.from(seasonMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([seasonNumber, eps]) => ({
        seasonNumber,
        episodes: eps.sort((a, b) => a.episodeNumber - b.episodeNumber),
      }));

    const itemId = `series:${slug}`;
    const override = userMetaMap[itemId];
    const avgDuration =
      bucket.episodes.reduce((sum, ep) => sum + ep.durationSec, 0) /
      Math.max(1, bucket.episodes.length);
    const inferred = inferDimensionsAndGenres(bucket.title, bucket.folderPath, avgDuration, true);
    const hasUserDims = Boolean(
      override?.dimensions &&
        (override.dimensions.pace || override.dimensions.mood || override.dimensions.complexity)
    );

    seriesList.push({
      id: itemId,
      kind: 'series',
      title: override?.title || bucket.title,
      year: override?.year ?? bucket.year,
      resolution: bucket.resolution,
      tags: Array.from(bucket.tags),
      folderPath: bucket.folderPath,
      seasons,
      episodeCount: bucket.episodes.length,
      primaryFileId: seasons[0]?.episodes[0]?.id || bucket.thumbFileId,
      addedAt: bucket.latestModified,
      dimensions: hasUserDims ? override!.dimensions! : inferred.dimensions,
      genres: override?.genres?.length ? override.genres : inferred.genres,
      overview: override?.overview || '',
      directorNote: override?.directorNote || '',
      inferredDimensions: !override?.manuallyTagged,
    });
  }

  return [...movies, ...seriesList].sort((a, b) => b.addedAt - a.addedAt);
}

export function computeUpNext(
  items: LibraryItem[],
  progressMap: Record<string, WatchProgress>
): UpNextEntry[] {
  const entries: UpNextEntry[] = [];

  for (const item of items) {
    if (item.kind === 'movie') {
      const p = progressMap[item.file.id];
      if (p && p.positionSec >= 10 && !p.completed) {
        entries.push({
          key: `resume:${item.file.id}`,
          item,
          file: item.file,
          progress: p,
          reason: 'resume',
          sortTime: p.updatedAt,
        });
      }
    } else {
      const flatEpisodes = item.seasons.flatMap((s) => s.episodes);
      if (flatEpisodes.length === 0) continue;

      let latestActive: { ep: LibraryEpisode; prog: WatchProgress } | null = null;
      let latestCompletedIndex = -1;
      let latestCompletedTime = 0;

      flatEpisodes.forEach((ep, idx) => {
        const p = progressMap[ep.id];
        if (!p) return;
        if (p.positionSec >= 10 && !p.completed) {
          if (!latestActive || p.updatedAt > latestActive.prog.updatedAt) {
            latestActive = { ep, prog: p };
          }
        } else if (p.completed && p.updatedAt >= latestCompletedTime) {
          latestCompletedIndex = idx;
          latestCompletedTime = p.updatedAt;
        }
      });

      if (latestActive) {
        const { ep, prog } = latestActive as { ep: LibraryEpisode; prog: WatchProgress };
        entries.push({
          key: `resume:${ep.id}`,
          item,
          file: ep.file,
          episode: ep,
          progress: prog,
          reason: 'resume',
          sortTime: prog.updatedAt,
        });
      } else if (latestCompletedIndex >= 0 && latestCompletedIndex + 1 < flatEpisodes.length) {
        const nextEp = flatEpisodes[latestCompletedIndex + 1];
        if (!progressMap[nextEp.id]?.completed) {
          entries.push({
            key: `next:${nextEp.id}`,
            item,
            file: nextEp.file,
            episode: nextEp,
            reason: 'next-episode',
            sortTime: latestCompletedTime,
          });
        }
      }
    }
  }

  return entries.sort((a, b) => b.sortTime - a.sortTime);
}

export function getItemWatchStatus(
  item: LibraryItem,
  progressMap: Record<string, WatchProgress>
): 'in-progress' | 'completed' | 'unwatched' {
  if (item.kind === 'movie') {
    const p = progressMap[item.file.id];
    if (!p) return 'unwatched';
    if (p.completed) return 'completed';
    if (p.positionSec >= 10) return 'in-progress';
    return 'unwatched';
  }
  const eps = item.seasons.flatMap((s) => s.episodes);
  if (eps.length === 0) return 'unwatched';
  let completedCount = 0;
  let hasActive = false;
  for (const ep of eps) {
    const p = progressMap[ep.id];
    if (p?.completed) completedCount += 1;
    else if (p && p.positionSec >= 10) hasActive = true;
  }
  if (completedCount === eps.length) return 'completed';
  if (hasActive || completedCount > 0) return 'in-progress';
  return 'unwatched';
}

export function filterAndSortItems(
  items: LibraryItem[],
  filters: LibraryFilters,
  progressMap: Record<string, WatchProgress>
): LibraryItem[] {
  const q = filters.query.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (filters.kind !== 'all' && item.kind !== filters.kind) return false;
    if (filters.pace !== 'all' && item.dimensions.pace !== filters.pace) return false;
    if (filters.mood !== 'all' && item.dimensions.mood !== filters.mood) return false;
    if (filters.complexity !== 'all' && item.dimensions.complexity !== filters.complexity)
      return false;
    if (filters.resolution !== 'all' && item.resolution !== filters.resolution) return false;
    if (filters.status !== 'all' && getItemWatchStatus(item, progressMap) !== filters.status)
      return false;

    if (q) {
      const hay = [
        item.title,
        item.folderPath,
        item.directorNote,
        item.overview,
        item.year ? String(item.year) : '',
        ...item.genres,
        ...item.tags,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  return filtered.sort((a, b) => {
    switch (filters.sort) {
      case 'title':
        return a.title.localeCompare(b.title);
      case 'year':
        return (b.year || 0) - (a.year || 0);
      case 'duration': {
        const da = a.kind === 'movie' ? a.durationSec : a.episodeCount * 60;
        const db = b.kind === 'movie' ? b.durationSec : b.episodeCount * 60;
        return db - da;
      }
      case 'recent':
      default:
        return b.addedAt - a.addedAt;
    }
  });
}

export function getSimilarItems(
  target: LibraryItem,
  allItems: LibraryItem[],
  limit = 6
): Array<{ item: LibraryItem; reason: string }> {
  const scored: Array<{ item: LibraryItem; score: number; reason: string }> = [];

  for (const other of allItems) {
    if (other.id === target.id) continue;
    let score = 0;
    const reasons: string[] = [];

    if (target.directorNote && other.directorNote && target.directorNote.toLowerCase() === other.directorNote.toLowerCase()) {
      score += 5;
      reasons.push(`Same note: ${target.directorNote}`);
    }
    const sharedGenre = other.genres.find((g) => target.genres.includes(g));
    if (sharedGenre) {
      score += 3;
      reasons.push(sharedGenre);
    }
    if (target.dimensions.mood && other.dimensions.mood === target.dimensions.mood) {
      score += 2;
      reasons.push(`${target.dimensions.mood} mood`);
    }
    if (target.dimensions.pace && other.dimensions.pace === target.dimensions.pace) {
      score += 1.5;
      if (reasons.length === 0) reasons.push(`${target.dimensions.pace} pace`);
    }
    if (target.dimensions.complexity && other.dimensions.complexity === target.dimensions.complexity) {
      score += 1;
    }
    const tRoot = target.folderPath.split(' / ')[0];
    const oRoot = other.folderPath.split(' / ')[0];
    if (tRoot && oRoot && tRoot === oRoot) {
      score += 1;
      if (reasons.length === 0) reasons.push(`In ${tRoot}`);
    }

    if (score >= 1.5) {
      scored.push({
        item: other,
        score,
        reason: reasons.slice(0, 2).join(' · '),
      });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ item, reason }) => ({ item, reason }));
}

export function formatDuration(seconds: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function getProgressRatio(progress?: WatchProgress): number {
  if (!progress || !progress.durationSec || progress.durationSec <= 0) return 0;
  if (progress.completed) return 1;
  return Math.min(1, Math.max(0, progress.positionSec / progress.durationSec));
}
