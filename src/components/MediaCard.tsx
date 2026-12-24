import { Check, Play } from 'lucide-react';
import { LibraryEpisode, LibraryItem, WatchProgress } from '../types';
import { formatDuration, getProgressRatio } from '../services/parser';
import { MediaArtwork } from './MediaArtwork';

interface MediaCardProps {
  sessionId: string | null;
  item: LibraryItem;
  fileId: string;
  hasThumbnail: boolean;
  posterUrl?: string | null;
  aspect?: 'video' | 'poster';
  progress?: WatchProgress;
  episode?: LibraryEpisode;
  subtitleNote?: string;
  completed?: boolean;
  seriesProgress?: {
    watchedCount: number;
    totalCount: number;
    ratio: number;
    hasInProgress?: boolean;
  };
  onClick: () => void;
  onQuickPlay?: () => void;
  className?: string;
}

export function MediaCard({
  sessionId,
  item,
  fileId,
  hasThumbnail,
  posterUrl,
  aspect = 'video',
  progress,
  episode,
  subtitleNote,
  completed = false,
  seriesProgress,
  onClick,
  onQuickPlay,
  className = '',
}: MediaCardProps) {
  const ratio = getProgressRatio(progress);
  const inProgress = Boolean(progress && progress.positionSec >= 10 && !progress.completed);
  const isDone =
    completed ||
    Boolean(progress?.completed) ||
    Boolean(seriesProgress && seriesProgress.totalCount > 0 && seriesProgress.watchedCount >= seriesProgress.totalCount);
  const showSeriesBar =
    Boolean(seriesProgress) &&
    !isDone &&
    ((seriesProgress?.watchedCount || 0) > 0 || Boolean(seriesProgress?.hasInProgress));
  const seriesBarPct = showSeriesBar
    ? Math.max(4, Math.round((seriesProgress?.ratio || 0) * 100))
    : 0;

  const metaParts: string[] = [];
  if (episode) {
    metaParts.push(
      `S${String(episode.seasonNumber).padStart(2, '0')}E${String(episode.episodeNumber).padStart(2, '0')}`
    );
    metaParts.push(episode.title);
  } else {
    if (item.year) metaParts.push(String(item.year));
    if (item.kind === 'series') {
      if (seriesProgress && seriesProgress.totalCount > 0 && seriesProgress.watchedCount > 0) {
        metaParts.push(
          seriesProgress.watchedCount >= seriesProgress.totalCount
            ? `${seriesProgress.totalCount} eps · Watched`
            : `${seriesProgress.watchedCount} / ${seriesProgress.totalCount} watched`
        );
      } else {
        metaParts.push(`${item.episodeCount} ep${item.episodeCount === 1 ? '' : 's'}`);
      }
    } else if (item.durationSec > 0) {
      metaParts.push(formatDuration(item.durationSec));
    }
    if (item.resolution) metaParts.push(item.resolution);
  }

  return (
    <div className={`group flex flex-col text-left shrink-0 ${className}`}>
      <div
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        }}
        className={`relative w-full rounded-xl overflow-hidden bg-[#111114] border border-white/8 transition-transform duration-200 ease-out group-hover:scale-[1.03] group-focus-visible:scale-[1.03] cursor-pointer ${
          aspect === 'poster' ? 'aspect-[2/3]' : 'aspect-video'
        }`}
      >
        <MediaArtwork
          sessionId={sessionId}
          fileId={fileId}
          hasThumbnail={hasThumbnail}
          title={item.title}
          year={item.year}
          externalUrl={posterUrl}
          variant={aspect === 'poster' ? 'poster' : 'card'}
          className="w-full h-full"
        />

        {/* Subtle bottom scrim on hover */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-35 group-hover:opacity-85 transition-opacity duration-200" />

        {/* Quick play button on hover */}
        {onQuickPlay && (
          <button
            type="button"
            aria-label={`Play ${item.title}`}
            onClick={(e) => {
              e.stopPropagation();
              onQuickPlay();
            }}
            className="absolute right-3 bottom-4 w-10 h-10 rounded-full bg-[#f2a93b] text-[#050505] flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 group-focus-within:opacity-100 transition-all duration-180 shadow-xl cursor-pointer hover:bg-[#f5b95b]"
          >
            <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
          </button>
        )}

        {/* Watched badge */}
        {isDone && (
          <span
            title="Watched"
            className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/75 backdrop-blur-sm text-[11px] font-medium text-[#f2a93b]"
          >
            <Check className="w-3 h-3" aria-hidden="true" />
            Watched
          </span>
        )}

        {/* Resume / Series watched progress bar */}
        {inProgress && ratio > 0 ? (
          <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/18">
            <div
              className="h-full bg-[#f2a93b]"
              style={{ width: `${Math.round(ratio * 100)}%` }}
            />
          </div>
        ) : showSeriesBar ? (
          <div
            className="absolute inset-x-0 bottom-0 h-[3px] bg-white/18"
            title={`${seriesProgress?.watchedCount ?? 0} of ${seriesProgress?.totalCount ?? 0} episodes watched`}
          >
            <div
              className="h-full bg-[#f2a93b] transition-[width] duration-300"
              style={{ width: `${seriesBarPct}%` }}
            />
          </div>
        ) : null}
      </div>

      {/* Unboxed title and metadata */}
      <button
        type="button"
        onClick={onClick}
        className="mt-2.5 text-left focus:outline-none cursor-pointer"
      >
        <h3 className="font-display text-sm sm:text-[15px] font-medium text-[#f5f5f7] truncate group-hover:text-[#f2a93b] transition-colors">
          {item.title}
        </h3>
        <p className="mt-0.5 text-xs text-[#9ca3af] truncate tabular-nums">
          {subtitleNote || metaParts.join(' · ') || (item.kind === 'series' ? 'Series' : 'Movie')}
        </p>
      </button>
    </div>
  );
}
