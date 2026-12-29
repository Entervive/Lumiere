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
  /(?<![\p{L}\p{N}])(2160p|1440p|1080p|720p|480p|576p|4k|uhd|fhd|hdr10\+?|hdr|dv|dovi|dolby[\s._-]*vision|bluray|blu[\s._-]*ray|bdrip|brrip|remux|web[\s._-]*dl|web[\s._-]*rip|webrip|hdtv|dvdrip|dvdscr|hdrip|hdcam|camrip|x264|x265|h[\s.]?264|h[\s.]?265|hevc|av1|xvid|divx|aac(?:\s*2\.0|\s*5\.1)?|ac3|eac3|ddp?[\s.]?5[\s.]?1|dts[\s._-]*hd|dts|truehd|atmos|flac|mp3|5\.1|7\.1|2\.0|10bit|8bit|proper|repack|internal|real|extended|unrated|theatrical|directors?[\s._-]*cut|imax|dual[\s._-]*audio|multi|subbed|dubbed|pl|eng|en|polish|lektor|napisy|yify|yts|rarbg|joy|ettv|eztv|amzn|nf|dsnp|hmax|atvp|pcok)(?![\p{L}\p{N}])/giu;

const ROMAN_NUMERALS = new Set(['II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII']);

function titleCase(str: string): string {
  const minor = new Set(['a', 'an', 'the', 'and', 'but', 'or', 'for', 'nor', 'of', 'on', 'in', 'to', 'at', 'by', 'vs']);
  return str
    .split(/\s+/)
    .filter(Boolean)
    .map((word, idx) => {
      const upper = word.toUpperCase();
      if (ROMAN_NUMERALS.has(upper)) return upper;
      if (/^[A-Z0-9]{2,5}$/.test(word) && !/[AEIOUY]{2}/.test(word)) return word;
      if (/^[A-Z][a-zA-Z]*\d+$/.test(word)) return word;
      const lower = word.toLowerCase();
      if (idx > 0 && minor.has(lower)) return lower;
      // Preserve hyphenated capitalization like Sci-Fi, Spider-Man
      return lower
        .split('-')
        .map((part) => {
          if (!part) return part;
          // Handle apostrophes like don't, it's, I'll
          return part.charAt(0).toUpperCase() + part.slice(1);
        })
        .join('-');
    })
    .join(' ');
}

function stripDanglingBracketsAndPunct(raw: string): string {
  return raw
    // Remove balanced square/curly brackets always
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    // Remove balanced parens unless they contain just a 4-digit year
    .replace(/\((?!(?:19|20)\d{2}\))[^)]*\)/g, ' ')
    // Remove any leftover unbalanced parens/brackets anywhere
    .replace(/[\[\](){}]+/g, ' ')
    // Replace dot/underscore separators (preserve decimals not common in titles)
    .replace(/[._]+/g, ' ')
    // Clean stray leading/trailing dashes, colons, commas
    .replace(/^[\s\-–—:,;]+/, '')
    .replace(/[\s\-–—:,;]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function cleanSeparators(raw: string): string {
  return stripDanglingBracketsAndPunct(raw);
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
  const withoutExt = raw.replace(VIDEO_EXT_RE, '');
  // First strip balanced (...) / [...] / {...} blocks that contain release noise (or all bracketed tags)
  const preCleaned = withoutExt
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\((?!(?:19|20)\d{2}\))[^)]*\)/g, ' ');

  // Reset regex lastIndex before searching
  RELEASE_NOISE_RE.lastIndex = 0;
  const noiseMatch = preCleaned.search(RELEASE_NOISE_RE);
  const clipped = noiseMatch > 2 ? preCleaned.slice(0, noiseMatch) : preCleaned;
  RELEASE_NOISE_RE.lastIndex = 0;
  const cleaned = stripDanglingBracketsAndPunct(clipped.replace(RELEASE_NOISE_RE, ' '));
  // Remove trailing single-word release tag separated by " - " (e.g., "Title - GROUP")
  return cleaned.replace(/\s+-\s+[A-Za-z0-9]{2,12}$/, '').trim();
}

function extractYear(raw: string): { year?: number; rest: string } {
  const match = raw.match(/(?:^|[\s._(\[-])((?:19\d{2}|20[0-3]\d))(?:$|[\s._)\]-])/);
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

const EXTRA_KEYWORDS_RE =
  /\b(extras?|bonus|featurettes?|behind[\s._-]*the[\s._-]*scenes|deleted[\s._-]*scenes?|bloopers?|gag[\s._-]*reel|outtakes?|special[\s._-]*features?|making[\s._-]*of|interviews?|commentar(y|ies)|trailers?|teasers?|promos?|recap|mini[\s._-]*doc)\b/i;

const SAMPLE_RE = /\bsample\b/i;

const TV_ROOT_FOLDER_RE = /^(series|tv|tv shows?|shows?|seriale|anime|seasons?)$/i;

function isGenericMediaFolder(name: string): boolean {
  return /^(movies?|films?|filmy|series|tv|tv shows?|shows?|seriale|videos?|downloads?|media|my drive|shared|extras?|bonus|featurettes?|specials?)$/i.test(
    name.trim()
  );
}

function isExtrasFolderName(name: string): boolean {
  return /\b(extras?|bonus|featurettes?|special[\s._-]*features?|behind[\s._-]*the[\s._-]*scenes|deleted[\s._-]*scenes?|bloopers?|interviews?|trailers?|promos?|samples?)\b/i.test(
    name.trim()
  );
}

interface ParsedFolderSeason {
  seasonNumber?: number;
  seriesPrefix?: string;
  isExtras: boolean;
}

function parseFolderInfo(rawName: string): ParsedFolderSeason | null {
  const cleaned = cleanSeparators(rawName);
  if (!cleaned) return null;

  // Detect extras suffix/folder (e.g. "Season 4 Extras", "Extras", "Bonus", "Featurettes")
  const hasExtras = isExtrasFolderName(cleaned);
  const withoutExtras = cleaned
    .replace(
      /\b(extras?|bonus|featurettes?|special[\s._-]*features?|behind[\s._-]*the[\s._-]*scenes|deleted[\s._-]*scenes?|bloopers?|interviews?|trailers?|promos?|complete(?:\s+series|\s+season)?)\b/gi,
      ' '
    )
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s\-–—:]+$/, '')
    .trim();

  // Pure "Season 1" / "Sezon 02" / "S03"
  const pureMatch = withoutExtras.match(/^(?:season|series|sezon|s)\s*0*(\d{1,2})$/i);
  if (pureMatch) {
    return { seasonNumber: Number(pureMatch[1]), isExtras: hasExtras };
  }

  // Prefixed "Star Trek Enterprise Season 1" / "Star Trek DS9 Season 4 Extras"
  const prefixedMatch = withoutExtras.match(/^(.*?)[\s\-–—:]+(?:season|sezon|s)\s*0*(\d{1,2})(?:\b.*)?$/i);
  if (prefixedMatch && prefixedMatch[1].trim().length >= 2) {
    return {
      seriesPrefix: cleanSeparators(extractYear(prefixedMatch[1]).rest || prefixedMatch[1]),
      seasonNumber: Number(prefixedMatch[2]),
      isExtras: hasExtras,
    };
  }

  if (hasExtras) {
    return {
      seriesPrefix:
        withoutExtras.length >= 2 && !isGenericMediaFolder(withoutExtras)
          ? cleanSeparators(extractYear(withoutExtras).rest || withoutExtras)
          : undefined,
      isExtras: true,
    };
  }

  return null;
}

function stripSeasonAndExtrasSuffix(raw: string): string {
  return cleanSeparators(
    raw
      .replace(/[\s\-–—:]+(?:season|sezon|s)\s*0*\d{1,2}\b.*$/i, '')
      .replace(
        /[\s\-–—:]+\b(extras?|bonus|featurettes?|special[\s._-]*features?|complete(?:\s+series)?)\b.*$/i,
        ''
      )
  );
}

function detectSeriesFromPath(pathParts: string[]): {
  seriesTitle?: string;
  seasonNumber?: number;
  inTvTree: boolean;
  inExtrasFolder: boolean;
  year?: number;
} {
  let inTvTree = false;
  let inExtrasFolder = false;
  let seasonNumber: number | undefined;
  let seriesTitle: string | undefined;
  let year: number | undefined;

  for (let i = pathParts.length - 1; i >= 0; i -= 1) {
    const part = pathParts[i];
    if (TV_ROOT_FOLDER_RE.test(part.trim())) {
      inTvTree = true;
      continue;
    }
    if (isGenericMediaFolder(part)) {
      if (isExtrasFolderName(part)) inExtrasFolder = true;
      continue;
    }

    const info = parseFolderInfo(part);
    if (info) {
      if (info.isExtras) inExtrasFolder = true;
      if (seasonNumber === undefined && info.seasonNumber !== undefined) {
        seasonNumber = info.seasonNumber;
      }
      if (!seriesTitle && info.seriesPrefix) {
        seriesTitle = titleCase(stripSeasonAndExtrasSuffix(info.seriesPrefix));
        year = year ?? extractYear(part).year;
      }
      continue;
    }

    // Regular named folder (e.g. "Star Trek: Enterprise" or "Star Trek DS9")
    if (!seriesTitle) {
      const stripped = stripSeasonAndExtrasSuffix(extractYear(part).rest || part);
      if (stripped && !isGenericMediaFolder(stripped)) {
        seriesTitle = titleCase(stripped);
        year = year ?? extractYear(part).year;
      }
    }
  }

  return {
    seriesTitle,
    seasonNumber,
    inTvTree,
    inExtrasFolder,
    year,
  };
}

function normalizeForCompare(input: string): string {
  return input
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string, maxDist = 3): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

function extractDigitSignature(normalized: string): string {
  return (normalized.match(/\d+/g) || []).join('-');
}

function isFuzzySameSeriesTitle(a: string, b: string, sameFolder: boolean): boolean {
  const na = normalizeForCompare(a);
  const nb = normalizeForCompare(b);
  if (!na || !nb) return false;
  if (na === nb) return true;

  const ca = na.replace(/\s+/g, '');
  const cb = nb.replace(/\s+/g, '');
  if (ca === cb) return true;

  const minLen = Math.min(ca.length, cb.length);
  const maxLen = Math.max(ca.length, cb.length);

  if (sameFolder) {
    if (minLen >= 3 && (na.includes(nb) || nb.includes(na))) return true;

    const aInitials = na.split(' ').filter(Boolean).map((w) => w[0]).join('');
    const bInitials = nb.split(' ').filter(Boolean).map((w) => w[0]).join('');
    const aCompact = na.replace(/\d+$/g, '').replace(/\s+/g, '');
    const bCompact = nb.replace(/\d+$/g, '').replace(/\s+/g, '');
    if (aCompact.length >= 2 && aCompact.length <= 5 && bInitials.includes(aCompact)) return true;
    if (bCompact.length >= 2 && bCompact.length <= 5 && aInitials.includes(bCompact)) return true;

    if (extractDigitSignature(na) !== extractDigitSignature(nb)) return false;
    const allowed = maxLen >= 10 ? 2 : 1;
    if (minLen >= 5 && levenshtein(ca, cb, allowed) <= allowed) return true;
    return false;
  }

  if (extractDigitSignature(na) !== extractDigitSignature(nb)) return false;
  if (ca[0] !== cb[0]) return false;
  if (minLen >= 7 && levenshtein(ca, cb, 1) <= 1) return true;
  if (minLen >= 12) {
    const d = levenshtein(ca, cb, 2);
    if (d <= 2 && 1 - d / maxLen >= 0.85) return true;
  }
  return false;
}

function getCanonicalSeriesFolderKey(folderPath: string): string | null {
  const parts = folderPath
    .split(' / ')
    .map((s) => s.trim())
    .filter(Boolean);
  while (parts.length > 0) {
    const last = parts[parts.length - 1];
    if (TV_ROOT_FOLDER_RE.test(last) || isGenericMediaFolder(last)) {
      return null;
    }
    const info = parseFolderInfo(last);
    if (info && !info.seriesPrefix) {
      parts.pop();
      continue;
    }
    if (info?.seriesPrefix) {
      parts[parts.length - 1] = info.seriesPrefix;
    }
    break;
  }
  if (parts.length === 0) return null;
  const leafRaw = parts[parts.length - 1];
  const leaf = stripSeasonAndExtrasSuffix(extractYear(leafRaw).rest || leafRaw);
  if (!leaf || isGenericMediaFolder(leaf) || TV_ROOT_FOLDER_RE.test(leaf)) return null;
  return parts
    .map((p, i) => normalizeForCompare(i === parts.length - 1 ? leaf : p))
    .filter(Boolean)
    .join('/');
}

function stripLeadingSeriesPrefix(
  rawTitle: string,
  candidateSeries: Array<string | undefined>
): string {
  const cleaned = cleanSeparators(rawTitle);
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  for (const series of candidateSeries) {
    if (!series) continue;
    const seriesNorm = normalizeForCompare(series);
    if (!seriesNorm) continue;
    const k = seriesNorm.split(' ').filter(Boolean).length;
    if (k > 0 && tokens.length > k) {
      const prefix = tokens.slice(0, k).join(' ');
      if (isFuzzySameSeriesTitle(prefix, series, true)) {
        const rest = tokens
          .slice(k)
          .join(' ')
          .replace(/^[\s\-–—:,.;]+/, '')
          .trim();
        if (rest.length >= 2) return rest;
      }
    }
  }
  return cleaned;
}

const HAS_EXPLICIT_SE_RE = /S\d{1,2}[\s._-]*E\d{1,3}|\b\d{1,2}x\d{2,3}\b/i;

export function parseMediaFile(file: MediaFile): ParsedMeta {
  const resolution = detectResolution(file.name, file.width, file.height);
  const tags = extractTechnicalTags(file.name);
  const withoutExt = file.name.replace(VIDEO_EXT_RE, '');

  const pathParts = file.folderPath
    .split(' / ')
    .map((s) => s.trim())
    .filter(Boolean);

  const pathInfo = detectSeriesFromPath(pathParts);
  const isSample = SAMPLE_RE.test(withoutExt) && (file.durationMs <= 0 || file.durationMs < 5 * 60 * 1000);
  const fileLooksExtra = EXTRA_KEYWORDS_RE.test(withoutExt);

  const pickBestSeriesTitle = (fromFile: string): string => {
    const cleanFile = stripSeasonAndExtrasSuffix(fromFile);
    const cleanFolder = pathInfo.seriesTitle ? stripSeasonAndExtrasSuffix(pathInfo.seriesTitle) : '';
    if (cleanFolder && cleanFile) {
      const cf = normalizeForCompare(cleanFolder);
      const fl = normalizeForCompare(cleanFile);
      // Prefer longer canonical folder name when it contains the file's short name (e.g. "Star Trek: Enterprise" over "Enterprise")
      if (cf.includes(fl) && cf.length >= fl.length) {
        return titleCase(cleanFolder);
      }
      if (fl.includes(cf) && fl.length > cf.length) {
        return titleCase(cleanFile);
      }
      // Match initials/abbreviations like "DS9", "TNG", "TOS", "VOY" against folder words
      const flCompact = fl.replace(/\d+$/g, '').replace(/\s+/g, '');
      const folderInitials = cf
        .split(' ')
        .filter(Boolean)
        .map((w) => w[0])
        .join('');
      if (flCompact.length >= 2 && flCompact.length <= 5 && folderInitials.includes(flCompact)) {
        return titleCase(cleanFolder);
      }
      // Fuzzy typo match (e.g. "Harry Potter" vs folder "Harry Poter")
      if (isFuzzySameSeriesTitle(cleanFile, cleanFolder, true)) {
        if (cleanFile.includes(':') && !cleanFolder.includes(':')) return titleCase(cleanFile);
        if (cleanFolder.includes(':') && !cleanFile.includes(':')) return titleCase(cleanFolder);
        return titleCase(cleanFile.length >= cleanFolder.length ? cleanFile : cleanFolder);
      }
    }
    return titleCase(cleanFile || cleanFolder || 'Untitled Series');
  };

  // Skip samples from cluttering library
  if (isSample) {
    return {
      cleanTitle: titleCase(stripNoise(withoutExt) || file.name),
      resolution,
      tags,
      isEpisode: false,
      isExtra: true,
      isSample: true,
      seriesTitle: pathInfo.seriesTitle,
    };
  }

  // Extras / featurettes / bonus clips (never count as Movies!)
  const hasExplicitSeasonEp = HAS_EXPLICIT_SE_RE.test(withoutExt);
  if ((pathInfo.inExtrasFolder || fileLooksExtra) && !hasExplicitSeasonEp) {
    // Try extracting series prefix from filename if path didn't provide one
    const fileSeasonPrefixMatch = withoutExt.match(/^(.*?)[\s._-]+(?:season|sezon|s)\s*0*(\d{1,2})\b/i);
    const inferredSeries =
      pathInfo.seriesTitle ||
      (fileSeasonPrefixMatch ? titleCase(stripSeasonAndExtrasSuffix(fileSeasonPrefixMatch[1])) : undefined);
    const inferredSeason =
      pathInfo.seasonNumber ?? (fileSeasonPrefixMatch ? Number(fileSeasonPrefixMatch[2]) : undefined);

    return {
      cleanTitle: titleCase(stripNoise(withoutExt) || cleanSeparators(withoutExt) || file.name),
      year: pathInfo.year,
      resolution,
      tags,
      isEpisode: false,
      isExtra: true,
      seriesTitle: inferredSeries && !isGenericMediaFolder(inferredSeries) ? inferredSeries : undefined,
      seasonNumber: inferredSeason,
    };
  }

  // Pattern 1: Standard S01E02 / S1 E02 / S01E02-E03
  const seMatch = withoutExt.match(/^(.*?)[\s._-]*S(\d{1,2})[\s._-]*E(\d{1,3})(?:[-E\d]*)(.*)$/i);
  if (seMatch) {
    const rawSeries = stripSeasonAndExtrasSuffix(stripNoise(seMatch[1]));
    const { year, rest } = extractYear(rawSeries);
    const cleanedSeries = pickBestSeriesTitle(rest || rawSeries);
    const seasonNumber = Number(seMatch[2]);
    const episodeNumber = Number(seMatch[3]);
    const epRest = stripNoise(seMatch[4]);
    const episodeTitle = epRest.length >= 2 ? titleCase(epRest) : `Episode ${episodeNumber}`;

    return {
      cleanTitle: episodeTitle,
      year: year ?? pathInfo.year,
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
    const rawSeries = stripSeasonAndExtrasSuffix(stripNoise(xMatch[1]));
    const { year, rest } = extractYear(rawSeries);
    const cleanedSeries = pickBestSeriesTitle(rest || rawSeries);
    const seasonNumber = Number(xMatch[2]);
    const episodeNumber = Number(xMatch[3]);
    const epRest = stripNoise(xMatch[4]);
    const episodeTitle = epRest.length >= 2 ? titleCase(epRest) : `Episode ${episodeNumber}`;

    return {
      cleanTitle: episodeTitle,
      year: year ?? pathInfo.year,
      resolution,
      tags,
      isEpisode: true,
      seriesTitle: cleanedSeries,
      seasonNumber,
      episodeNumber,
      episodeTitle,
    };
  }

  const epNumStartRe = /^(?:(?:ep(?:isode)?|odc(?:inek)?)[\s._-]*)?0*(\d{1,3})(?:[\s._\-–—]+)(.*)$/i;
  const epNumMidRe = /^(?:.*?[\s._-]+)(?:ep(?:isode)?|odc(?:inek)?)[\s._-]*0*(\d{1,3})(?:[\s._\-–—]+)(.*)$/i;

  // Pattern 3: Inside a Season folder (e.g. "My Show / Season 01 / 02 - Pilot.mp4", "02. Pilot.mkv", "102 Pilot.mkv", "Ep 02 Pilot.mkv", "Odc 02 Pilot.mkv")
  if (pathInfo.seasonNumber !== undefined && pathInfo.seriesTitle) {
    const strippedForEp = stripLeadingSeriesPrefix(stripNoise(withoutExt), [pathInfo.seriesTitle]);
    const epNumMatch =
      withoutExt.match(epNumStartRe) ||
      strippedForEp.match(epNumStartRe) ||
      withoutExt.match(epNumMidRe);
    if (epNumMatch) {
      let episodeNumber = Number(epNumMatch[1]);
      // Handle 3-digit season+episode numbering like "101" inside Season 1
      if (episodeNumber >= 100 && Math.floor(episodeNumber / 100) === pathInfo.seasonNumber) {
        episodeNumber = episodeNumber % 100;
      }
      const epTitleRaw = stripNoise(epNumMatch[2]);
      return {
        cleanTitle: epTitleRaw.length >= 2 ? titleCase(epTitleRaw) : `Episode ${episodeNumber}`,
        year: pathInfo.year,
        resolution,
        tags,
        isEpisode: true,
        seriesTitle: pathInfo.seriesTitle,
        seasonNumber: pathInfo.seasonNumber,
        episodeNumber,
        episodeTitle: epTitleRaw.length >= 2 ? titleCase(epTitleRaw) : `Episode ${episodeNumber}`,
      };
    }

    // No explicit episode number, yet NOT inside an Extras folder and doesn't look like an extra:
    // keep it as an episode inside the series so a show never disappears!
    const fallbackRaw = stripNoise(withoutExt) || cleanSeparators(withoutExt) || file.name;
    const fallbackTitle = stripLeadingSeriesPrefix(fallbackRaw, [pathInfo.seriesTitle]) || fallbackRaw;
    return {
      cleanTitle: titleCase(fallbackTitle),
      year: pathInfo.year,
      resolution,
      tags,
      isEpisode: true,
      seriesTitle: pathInfo.seriesTitle,
      seasonNumber: pathInfo.seasonNumber,
      episodeNumber: 0, // assigned sequentially in buildLibraryItems
      episodeTitle: titleCase(fallbackTitle),
    };
  }

  // Pattern 4: Any unnumbered non-extra file living inside a TV/Seriale tree — keep it grouped in the series (never drop it and never count it as a Movie!)
  if (pathInfo.inTvTree && pathInfo.seriesTitle) {
    const strippedForEp = stripLeadingSeriesPrefix(stripNoise(withoutExt), [pathInfo.seriesTitle]);
    const epNumMatch =
      withoutExt.match(epNumStartRe) ||
      strippedForEp.match(epNumStartRe) ||
      withoutExt.match(epNumMidRe);
    const rawFallback = stripNoise(withoutExt) || cleanSeparators(withoutExt) || file.name;
    const cleanedEpTitle = epNumMatch
      ? stripNoise(epNumMatch[2]) || `Episode ${Number(epNumMatch[1])}`
      : stripLeadingSeriesPrefix(rawFallback, [pathInfo.seriesTitle]) || rawFallback;
    return {
      cleanTitle: titleCase(cleanedEpTitle),
      year: pathInfo.year,
      resolution,
      tags,
      isEpisode: true,
      seriesTitle: pathInfo.seriesTitle,
      seasonNumber: 1,
      episodeNumber: epNumMatch ? Number(epNumMatch[1]) : 0,
      episodeTitle: titleCase(cleanedEpTitle),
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
  return normalizeForCompare(input).replace(/\s+/g, '-');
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
  interface SeriesBucket {
    title: string;
    titleFromExplicit: boolean;
    seriesFolderKeys: Set<string>;
    parentIds: Set<string>;
    year?: number;
    folderPath: string;
    resolutionRank: number;
    resolution: string;
    tags: Set<string>;
    episodes: LibraryEpisode[];
    extras: Array<{
      id: string;
      title: string;
      file: MediaFile;
      durationSec: number;
      resolution: string;
      seasonNumber?: number;
    }>;
    latestModified: number;
    thumbFileId: string;
  }
  const seriesBuckets: SeriesBucket[] = [];

  const resRank: Record<string, number> = {
    '': 0,
    SD: 1,
    '720p': 2,
    '1080p': 3,
    '1440p': 4,
    '4K': 5,
  };

  // Match series by exact slug, same-folder fuzzy match (handles typos like "Harry Poter" vs "Harry Potter"), or strict cross-folder fuzzy match
  const ensureSeriesBucket = (
    title: string,
    file: MediaFile,
    modMs: number,
    resolution: string,
    tags: string[],
    year: number | undefined,
    fromExplicit: boolean
  ) => {
    const slug = slugify(title) || slugify(file.parentId);
    const folderKey = getCanonicalSeriesFolderKey(file.folderPath);

    let bucket =
      seriesBuckets.find((b) => (slugify(b.title) || slugify(b.thumbFileId)) === slug) ||
      (folderKey
        ? seriesBuckets.find(
            (b) => b.seriesFolderKeys.has(folderKey) && isFuzzySameSeriesTitle(title, b.title, true)
          )
        : undefined) ||
      seriesBuckets.find((b) => isFuzzySameSeriesTitle(title, b.title, false));

    if (!bucket) {
      bucket = {
        title,
        titleFromExplicit: fromExplicit,
        seriesFolderKeys: new Set(folderKey ? [folderKey] : []),
        parentIds: new Set(file.parentId && file.parentId !== 'root' ? [file.parentId] : []),
        year,
        folderPath: file.folderPath,
        resolutionRank: resRank[resolution] || 0,
        resolution,
        tags: new Set(tags),
        episodes: [],
        extras: [],
        latestModified: modMs,
        thumbFileId: file.id,
      };
      seriesBuckets.push(bucket);
    } else {
      if (folderKey) bucket.seriesFolderKeys.add(folderKey);
      if (file.parentId && file.parentId !== 'root') bucket.parentIds.add(file.parentId);
      // Prefer canonical title with punctuation or explicit SxxExx source over folder/typo fallback
      if (title.includes(':') && !bucket.title.includes(':')) {
        bucket.title = title;
        if (fromExplicit) bucket.titleFromExplicit = true;
      } else if (fromExplicit && !bucket.titleFromExplicit && title.length >= bucket.title.length - 1) {
        bucket.title = title;
        bucket.titleFromExplicit = true;
      } else if (
        fromExplicit === bucket.titleFromExplicit &&
        title.length > bucket.title.length &&
        isFuzzySameSeriesTitle(title, bucket.title, true)
      ) {
        bucket.title = title;
      }
      if (!bucket.year && year) bucket.year = year;
      const r = resRank[resolution] || 0;
      if (r > bucket.resolutionRank) {
        bucket.resolutionRank = r;
        bucket.resolution = resolution;
      }
      tags.forEach((t) => bucket!.tags.add(t));
      if (modMs > bucket.latestModified) bucket.latestModified = modMs;
      if (file.hasThumbnail) bucket.thumbFileId = file.id;
    }
    return bucket;
  };

  const pendingExtras: Array<{
    file: MediaFile;
    parsed: ParsedMeta;
    durationSec: number;
    modMs: number;
  }> = [];

  const pendingStandalone: Array<{
    file: MediaFile;
    parsed: ParsedMeta;
    durationSec: number;
    modMs: number;
  }> = [];

  for (const file of files) {
    const parsed = parseMediaFile(file);
    const durationSec = file.durationMs > 0 ? Math.round(file.durationMs / 1000) : 0;
    const modMs = Date.parse(file.modifiedTime) || Date.now();

    // Skip tiny sample clips entirely
    if (parsed.isSample) continue;

    if (parsed.isExtra) {
      pendingExtras.push({ file, parsed, durationSec, modMs });
      continue;
    }

    if (parsed.isEpisode && parsed.seriesTitle) {
      const seasonNumber = parsed.seasonNumber ?? 1;
      const episodeNumber = parsed.episodeNumber ?? 1;
      const fromExplicit = HAS_EXPLICIT_SE_RE.test(file.name.replace(VIDEO_EXT_RE, ''));
      const episode: LibraryEpisode = {
        id: file.id,
        title: parsed.episodeTitle || `Episode ${episodeNumber}`,
        seasonNumber,
        episodeNumber,
        file,
        parsed,
        durationSec,
      };
      const bucket = ensureSeriesBucket(
        parsed.seriesTitle,
        file,
        modMs,
        parsed.resolution,
        parsed.tags,
        parsed.year,
        fromExplicit
      );
      bucket.episodes.push(episode);
    } else {
      pendingStandalone.push({ file, parsed, durationSec, modMs });
    }
  }

  // Pass 2: promote standalone sibling files living inside a show's own folder (e.g. directly connected "Harry Poter" folder without "Seriale" parent)
  for (const entry of pendingStandalone) {
    const { file, parsed, durationSec, modMs } = entry;
    const folderKey = getCanonicalSeriesFolderKey(file.folderPath);
    const matchingBuckets = folderKey
      ? seriesBuckets.filter(
          (b) =>
            b.seriesFolderKeys.has(folderKey) ||
            (file.parentId && file.parentId !== 'root' && b.parentIds.has(file.parentId))
        )
      : [];

    if (matchingBuckets.length === 1) {
      const bucket = matchingBuckets[0];
      const folderLeaf = folderKey ? folderKey.split('/').pop() || '' : '';
      const strippedTitle = stripLeadingSeriesPrefix(parsed.cleanTitle, [bucket.title, folderLeaf]);
      const prefixMatched = strippedTitle !== cleanSeparators(parsed.cleanTitle);
      if (isFuzzySameSeriesTitle(folderLeaf, bucket.title, true) || prefixMatched) {
        const pathParts = file.folderPath
          .split(' / ')
          .map((s) => s.trim())
          .filter(Boolean);
        const pathInfo = detectSeriesFromPath(pathParts);
        const epTitle = titleCase(strippedTitle || parsed.cleanTitle);
        bucket.episodes.push({
          id: file.id,
          title: epTitle,
          seasonNumber: pathInfo.seasonNumber ?? 1,
          episodeNumber: 0,
          file,
          parsed: {
            ...parsed,
            cleanTitle: epTitle,
            isEpisode: true,
            seriesTitle: bucket.title,
            seasonNumber: pathInfo.seasonNumber ?? 1,
            episodeNumber: 0,
            episodeTitle: epTitle,
          },
          durationSec,
        });
        const r = resRank[parsed.resolution] || 0;
        if (r > bucket.resolutionRank) {
          bucket.resolutionRank = r;
          bucket.resolution = parsed.resolution;
        }
        parsed.tags.forEach((t) => bucket.tags.add(t));
        if (modMs > bucket.latestModified) bucket.latestModified = modMs;
        if (file.hasThumbnail) bucket.thumbFileId = file.id;
        continue;
      }
    }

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

  // Attach extras to their matching series bucket (never pollute the Movies list!)
  for (const extra of pendingExtras) {
    if (!extra.parsed.seriesTitle) continue;
    const extraSlug = slugify(extra.parsed.seriesTitle);
    const extraFolderKey = getCanonicalSeriesFolderKey(extra.file.folderPath);
    let targetBucket =
      seriesBuckets.find((b) => slugify(b.title) === extraSlug) ||
      (extraFolderKey
        ? seriesBuckets.find(
            (b) =>
              b.seriesFolderKeys.has(extraFolderKey) &&
              isFuzzySameSeriesTitle(extra.parsed.seriesTitle!, b.title, true)
          )
        : undefined) ||
      seriesBuckets.find((b) => isFuzzySameSeriesTitle(extra.parsed.seriesTitle!, b.title, true));

    if (!targetBucket) {
      // Match acronym or partial series folder (e.g. "star-trek-ds9" -> "star-trek-deep-space-nine")
      const extraTokens = extraSlug.split('-').filter((t) => t.length >= 2);
      for (const b of seriesBuckets) {
        const bSlug = slugify(b.title);
        if (bSlug.includes(extraSlug) || extraSlug.includes(bSlug)) {
          targetBucket = b;
          break;
        }
        // Check initials match like "ds9" in "deep-space-nine"
        const bTokens = bSlug.split('-');
        const initials = bTokens.map((t) => t[0]).join('');
        const lastToken = extraTokens[extraTokens.length - 1];
        if (
          lastToken &&
          /^[a-z]{2,}\d?$/.test(lastToken) &&
          initials.includes(lastToken.replace(/\d+$/, '')) &&
          bSlug.includes(extraTokens[0] || '')
        ) {
          targetBucket = b;
          break;
        }
      }
    }

    if (targetBucket) {
      targetBucket.extras.push({
        id: extra.file.id,
        title: extra.parsed.cleanTitle,
        file: extra.file,
        durationSec: extra.durationSec,
        resolution: extra.parsed.resolution,
        seasonNumber: extra.parsed.seasonNumber,
      });
    }
  }

  const seriesList: LibrarySeries[] = [];
  const usedSlugs = new Set<string>();
  for (const bucket of seriesBuckets) {
    if (bucket.episodes.length === 0 && bucket.extras.length === 0) continue;
    const seasonMap = new Map<number, LibraryEpisode[]>();
    for (const ep of bucket.episodes) {
      if (!seasonMap.has(ep.seasonNumber)) seasonMap.set(ep.seasonNumber, []);
      seasonMap.get(ep.seasonNumber)!.push(ep);
    }

    const seasons: LibrarySeason[] = Array.from(seasonMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([seasonNumber, eps]) => {
        const sorted = eps.sort((a, b) => {
          if (a.episodeNumber > 0 && b.episodeNumber > 0 && a.episodeNumber !== b.episodeNumber) {
            return a.episodeNumber - b.episodeNumber;
          }
          if (a.episodeNumber > 0 && b.episodeNumber === 0) return -1;
          if (b.episodeNumber > 0 && a.episodeNumber === 0) return 1;
          return a.file.name.localeCompare(b.file.name, undefined, { numeric: true });
        });
        // Assign strictly increasing non-colliding numbers for any unnumbered episodes (episodeNumber === 0)
        let nextNum = sorted.reduce((max, ep) => (ep.episodeNumber > max ? ep.episodeNumber : max), 0) + 1;
        const normalized = sorted.map((ep) => {
          if (ep.episodeNumber > 0) return ep;
          const assigned = nextNum;
          nextNum += 1;
          return { ...ep, episodeNumber: assigned };
        });
        return { seasonNumber, episodes: normalized };
      });

    const baseSlug = slugify(bucket.title) || slugify(bucket.thumbFileId) || 'series';
    let slug = baseSlug;
    let suffix = 2;
    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    usedSlugs.add(slug);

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

    const sortedExtras = bucket.extras.sort((a, b) => {
      const sa = a.seasonNumber ?? 99;
      const sb = b.seasonNumber ?? 99;
      if (sa !== sb) return sa - sb;
      return a.title.localeCompare(b.title);
    });

    seriesList.push({
      id: itemId,
      kind: 'series',
      title: override?.title || bucket.title,
      year: override?.year ?? bucket.year,
      resolution: bucket.resolution,
      tags: Array.from(bucket.tags),
      folderPath: bucket.folderPath,
      seasons,
      extras: sortedExtras.length > 0 ? sortedExtras : undefined,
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

export interface SeriesWatchStats {
  watchedCount: number;
  totalCount: number;
  ratio: number;
  hasInProgress: boolean;
}

export function getSeriesWatchStats(
  item: LibraryItem,
  progressMap: Record<string, WatchProgress>
): SeriesWatchStats | undefined {
  if (item.kind !== 'series') return undefined;
  const eps = item.seasons.flatMap((s) => s.episodes);
  if (eps.length === 0) return undefined;
  let watchedCount = 0;
  let hasInProgress = false;
  for (const ep of eps) {
    const p = progressMap[ep.id];
    if (p?.completed) watchedCount += 1;
    else if (p && p.positionSec >= 10) hasInProgress = true;
  }
  return {
    watchedCount,
    totalCount: eps.length,
    ratio: eps.length > 0 ? Math.min(1, Math.max(0, watchedCount / eps.length)) : 0,
    hasInProgress,
  };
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
