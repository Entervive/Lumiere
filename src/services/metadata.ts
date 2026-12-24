import { ArtworkMetadata, EpisodeArtwork, ImdbSearchCandidate } from '../types';

export function extractImdbId(input: string): string | null {
  const m = input.trim().match(/\b(tt\d{6,10})\b/i);
  return m ? m[1].toLowerCase() : null;
}

export async function lookupArtworkMetadata(
  title: string,
  kind: 'movie' | 'series',
  year?: number,
  options?: { imdbId?: string; manualMatch?: boolean }
): Promise<ArtworkMetadata> {
  const params = new URLSearchParams({
    title,
    kind,
  });
  if (year) params.set('year', String(year));
  if (options?.imdbId) params.set('imdbId', options.imdbId);

  try {
    const res = await fetch(`/api/metadata/lookup?${params.toString()}`);
    if (!res.ok) {
      return { found: false, fetchedAt: Date.now(), manualMatch: options?.manualMatch };
    }
    const data = (await res.json()) as {
      imdbId?: string;
      matchedTitle?: string;
      posterUrl?: string;
      backdropUrl?: string;
      hasWideBackdrop?: boolean;
      bannerChecked?: boolean;
      overview?: string;
      cast?: string;
      genres?: string[];
      year?: number;
      episodes?: Record<string, EpisodeArtwork>;
      found?: boolean;
    };
    return {
      imdbId: data.imdbId,
      matchedTitle: data.matchedTitle,
      posterUrl: data.posterUrl,
      backdropUrl: data.backdropUrl,
      hasWideBackdrop: Boolean(data.hasWideBackdrop),
      bannerChecked: Boolean(data.bannerChecked),
      overview: data.overview,
      cast: data.cast,
      genres: data.genres,
      year: data.year,
      episodes: data.episodes,
      manualMatch: options?.manualMatch,
      found: Boolean(data.found),
      fetchedAt: Date.now(),
    };
  } catch {
    return { found: false, fetchedAt: Date.now(), manualMatch: options?.manualMatch };
  }
}

export async function searchImdbTitles(
  query: string,
  kind?: 'movie' | 'series'
): Promise<ImdbSearchCandidate[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const params = new URLSearchParams({ q: trimmed });
  if (kind) params.set('kind', kind);
  try {
    const res = await fetch(`/api/metadata/search?${params.toString()}`);
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: ImdbSearchCandidate[] };
    return Array.isArray(data.results) ? data.results : [];
  } catch {
    return [];
  }
}

export function getPosterDownloadUrl(posterProxyUrl: string, title: string): string | null {
  try {
    const parsed = new URL(posterProxyUrl, window.location.origin);
    const rawUpstream = parsed.searchParams.get('url');
    if (!rawUpstream) return null;
    // Upgrade IMDb UX600 -> full UX1280 for downloaded file
    const highRes = rawUpstream.replace(/_UX600_\.jpg$/i, '_UX1280_.jpg');
    const safeName = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'poster';
    return `/api/metadata/download?url=${encodeURIComponent(highRes)}&filename=${encodeURIComponent(`${safeName}.jpg`)}`;
  } catch {
    return null;
  }
}
