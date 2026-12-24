import { MediaSegments } from '../types';

const IMDB_ID_RE = /^tt[0-9]{4,12}$/;
const clientSegmentsCache = new Map<string, { data: MediaSegments; cachedAt: number }>();
const HIT_TTL_MS = 12 * 60 * 60 * 1000;
const MISS_TTL_MS = 60 * 60 * 1000;

export async function lookupMediaSegments(params: {
  imdbId?: string;
  isMovie: boolean;
  season?: number;
  episode?: number;
  signal?: AbortSignal;
}): Promise<MediaSegments | null> {
  const imdbId = (params.imdbId || '').trim();
  if (!IMDB_ID_RE.test(imdbId)) return null;

  if (!params.isMovie) {
    if (
      typeof params.season !== 'number' ||
      !Number.isInteger(params.season) ||
      params.season < 1 ||
      typeof params.episode !== 'number' ||
      !Number.isInteger(params.episode) ||
      params.episode < 1
    ) {
      return null;
    }
  }

  const cacheKey = params.isMovie
    ? `movie:${imdbId}`
    : `ep:${imdbId}:s${params.season}:e${params.episode}`;
  const cached = clientSegmentsCache.get(cacheKey);
  if (cached) {
    const ttl = cached.data.found ? HIT_TTL_MS : MISS_TTL_MS;
    if (Date.now() - cached.cachedAt < ttl) {
      return cached.data;
    }
    clientSegmentsCache.delete(cacheKey);
  }

  const qs = new URLSearchParams({
    imdbId,
    isMovie: params.isMovie ? 'true' : 'false',
  });
  if (!params.isMovie && params.season && params.episode) {
    qs.set('season', String(params.season));
    qs.set('episode', String(params.episode));
  }

  try {
    const res = await fetch(`/api/segments/lookup?${qs.toString()}`, {
      signal: params.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as MediaSegments;
    if (clientSegmentsCache.size >= 200) {
      const oldest = clientSegmentsCache.keys().next().value;
      if (oldest) clientSegmentsCache.delete(oldest);
    }
    clientSegmentsCache.set(cacheKey, { data, cachedAt: Date.now() });
    return data;
  } catch {
    return null;
  }
}
