import { useState } from 'react';
import { Info, Play } from 'lucide-react';
import {
  ArtworkMetadata,
  LibraryEpisode,
  LibraryItem,
  MediaFile,
  WatchProgress,
} from '../types';
import { formatDuration, getProgressRatio } from '../services/parser';
import { MediaArtwork } from './MediaArtwork';

interface SpotlightHeroProps {
  sessionId: string | null;
  item: LibraryItem;
  playFile: MediaFile;
  artwork?: ArtworkMetadata;
  episode?: LibraryEpisode;
  progress?: WatchProgress;
  onPlay: (item: LibraryItem, file: MediaFile, episode?: LibraryEpisode) => void;
  onOpenDetails: (item: LibraryItem) => void;
}

export function SpotlightHero({
  sessionId,
  item,
  playFile,
  artwork,
  episode,
  progress,
  onPlay,
  onOpenDetails,
}: SpotlightHeroProps) {
  const [accentRgb, setAccentRgb] = useState<string>('242, 169, 59');

  const ratio = getProgressRatio(progress);
  const isResume = Boolean(progress && progress.positionSec >= 10 && !progress.completed);
  const durationSec = playFile.durationMs > 0 ? playFile.durationMs / 1000 : progress?.durationSec || 0;
  const remainingSec = isResume && durationSec > 0 ? Math.max(0, durationSec - (progress?.positionSec || 0)) : 0;

  const displayYear = item.year || artwork?.year;
  const displayOverview =
    item.overview ||
    artwork?.overview ||
    `From ${item.folderPath}. ${
      item.tags.length > 0 ? `${item.tags.join(' · ')}. ` : ''
    }Direct stream from your Google Drive.`;

  const metaParts: string[] = [];
  metaParts.push(item.kind === 'series' ? 'Series' : 'Movie');
  if (displayYear) metaParts.push(String(displayYear));
  if (item.kind === 'series') {
    metaParts.push(`${item.seasons.length} Season${item.seasons.length === 1 ? '' : 's'}`);
    metaParts.push(`${item.episodeCount} Episodes`);
  } else if (durationSec > 0) {
    metaParts.push(formatDuration(durationSec));
  }
  if (item.resolution) metaParts.push(item.resolution);
  const primaryGenre = item.genres[0] || artwork?.genres?.[0];
  if (primaryGenre) metaParts.push(primaryGenre);

  const posterSrc = artwork?.posterUrl || null;
  const backdropSrc = artwork?.backdropUrl || artwork?.posterUrl || null;

  return (
    <section className="relative w-full min-h-[540px] lg:min-h-[640px] flex items-end overflow-hidden bg-[#050505]">
      {/* Blurred atmospheric backdrop (uses official artwork or Drive frame) */}
      <div className="absolute inset-0">
        <MediaArtwork
          sessionId={sessionId}
          fileId={playFile.id}
          hasThumbnail={playFile.hasThumbnail}
          title={item.title}
          year={displayYear}
          externalUrl={backdropSrc}
          variant="hero"
          onColorExtracted={setAccentRgb}
          className={`w-full h-full ${posterSrc ? 'blur-2xl scale-110 opacity-55' : 'opacity-85'}`}
        />
        {/* Dynamic ambient glow */}
        <div
          className="absolute inset-0 pointer-events-none transition-colors duration-700"
          style={{
            background: `radial-gradient(ellipse at 72% 35%, rgba(${accentRgb}, 0.28) 0%, transparent 58%)`,
          }}
        />
        {/* Measured dark contrast scrims */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#050505] via-[#050505]/84 to-[#050505]/30" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#050505] via-[#050505]/38 to-[#050505]/55" />
      </div>

      {/* Foreground split: typography + crisp framed poster */}
      <div className="relative z-10 max-w-[1440px] w-full mx-auto px-5 sm:px-8 lg:px-12 pb-12 pt-28 flex items-end justify-between gap-10">
        <div className="max-w-2xl flex-1 min-w-0">
          {episode && (
            <p className="font-mono text-xs tabular-nums text-[#f2a93b] mb-2.5 tracking-wide">
              {isResume ? 'Continue watching' : 'Up next'} · S{String(episode.seasonNumber).padStart(2, '0')}E{String(episode.episodeNumber).padStart(2, '0')} — {episode.title}
            </p>
          )}
          {!episode && isResume && (
            <p className="text-xs font-medium text-[#f2a93b] mb-2.5">
              Continue watching
            </p>
          )}

          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight text-[#f5f5f7] leading-[1.06] mb-3">
            {item.title}
          </h1>

          {/* Zero-pill unboxed metadata */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[#c4c7ce] mb-4">
            {metaParts.map((part, idx) => (
              <span key={`${part}-${idx}`} className="inline-flex items-center gap-2.5">
                {idx > 0 && (
                  <span aria-hidden="true" className="text-white/25">
                    ·
                  </span>
                )}
                <span className={/^\d/.test(part) ? 'tabular-nums' : ''}>{part}</span>
              </span>
            ))}
          </div>

          <p className="text-sm sm:text-base text-[#b4b7bf] leading-relaxed max-w-xl mb-3 line-clamp-3">
            {displayOverview}
          </p>

          {artwork?.cast && (
            <p className="text-xs text-[#9ca3af] mb-6 truncate">
              Starring {artwork.cast}
            </p>
          )}
          {!artwork?.cast && <div className="mb-3" />}

          {isResume && ratio > 0 && (
            <div className="mb-6 max-w-sm">
              <div className="h-[3px] w-full rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#f2a93b]"
                  style={{ width: `${Math.round(ratio * 100)}%` }}
                />
              </div>
              {remainingSec > 0 && (
                <p className="mt-1.5 text-xs text-[#9ca3af] tabular-nums">
                  {formatDuration(remainingSec)} remaining
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onPlay(item, playFile, episode)}
              className="inline-flex items-center gap-2.5 px-6 py-3 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-sm font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              {isResume ? 'Resume' : 'Play'}
            </button>
            <button
              type="button"
              onClick={() => onOpenDetails(item)}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-white/10 hover:bg-white/16 border border-white/12 text-[#f5f5f7] text-sm font-medium transition-colors duration-150 cursor-pointer backdrop-blur-sm whitespace-nowrap"
            >
              <Info className="w-4 h-4" aria-hidden="true" />
              Details
            </button>
          </div>
        </div>

        {/* Crisp framed 2:3 official poster on desktop */}
        {posterSrc && (
          <button
            type="button"
            onClick={() => onOpenDetails(item)}
            aria-label={`Open ${item.title} details`}
            className="hidden md:block shrink-0 w-[200px] lg:w-[245px] aspect-[2/3] rounded-xl overflow-hidden border border-white/16 shadow-[0_28px_70px_rgba(0,0,0,0.75)] transition-transform duration-200 hover:scale-[1.03] cursor-pointer"
          >
            <MediaArtwork
              sessionId={sessionId}
              fileId={playFile.id}
              hasThumbnail={playFile.hasThumbnail}
              title={item.title}
              year={displayYear}
              externalUrl={posterSrc}
              variant="poster"
              className="w-full h-full"
            />
          </button>
        )}
      </div>
    </section>
  );
}
