import { ArtworkMetadata } from '../types';

export async function lookupArtworkMetadata(
  title: string,
  kind: 'movie' | 'series',
  year?: number
): Promise<ArtworkMetadata> {
  const params = new URLSearchParams({
    title,
    kind,
  });
  if (year) params.set('year', String(year));

  try {
    const res = await fetch(`/api/metadata/lookup?${params.toString()}`);
    if (!res.ok) {
      return { found: false, fetchedAt: Date.now() };
    }
    const data = (await res.json()) as {
      posterUrl?: string;
      backdropUrl?: string;
      overview?: string;
      cast?: string;
      genres?: string[];
      year?: number;
      found?: boolean;
    };
    return {
      posterUrl: data.posterUrl,
      backdropUrl: data.backdropUrl,
      overview: data.overview,
      cast: data.cast,
      genres: data.genres,
      year: data.year,
      found: Boolean(data.found),
      fetchedAt: Date.now(),
    };
  } catch {
    return { found: false, fetchedAt: Date.now() };
  }
}
