import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Info, Play } from 'lucide-react';
import {
  ArtworkMetadata,
  LibraryEpisode,
  LibraryItem,
  MediaFile,
  WatchProgress,
} from '../types';
import { formatDuration, getProgressRatio } from '../services/parser';
import { MediaArtwork } from './MediaArtwork';

export interface SpotlightSlide {
  item: LibraryItem;
  playFile: MediaFile;
  artwork?: ArtworkMetadata;
  episode?: LibraryEpisode;
  progress?: WatchProgress;
}

interface SpotlightHeroProps {
  sessionId: string | null;
  slides: SpotlightSlide[];
  onPlay: (item: LibraryItem, file: MediaFile, episode?: LibraryEpisode) => void;
  onOpenDetails: (item: LibraryItem) => void;
}

const ROTATE_INTERVAL_MS = 8000;

export function SpotlightHero({
  sessionId,
  slides,
  onPlay,
  onOpenDetails,
}: SpotlightHeroProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState(
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [accentRgb, setAccentRgb] = useState<string>('242, 169, 59');
  const [detectedWideMap, setDetectedWideMap] = useState<Record<string, boolean>>({});
  const [progressTick, setProgressTick] = useState(0);

  const count = slides.length;
  const safeIndex = count > 0 ? activeIndex % count : 0;
  const activeSlide = slides[safeIndex];

  useEffect(() => {
    if (safeIndex >= count && count > 0) {
      setActiveIndex(0);
    }
  }, [count, safeIndex]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const onVis = () => setIsTabHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const canAutoRotate = count > 1 && !isPaused && !isTabHidden && !prefersReducedMotion;

  useEffect(() => {
    if (!canAutoRotate) return;
    const timer = window.setTimeout(() => {
      setActiveIndex((prev) => (prev + 1) % count);
      setProgressTick((t) => t + 1);
    }, ROTATE_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [canAutoRotate, count, safeIndex, progressTick]);

  const goTo = useCallback(
    (idx: number) => {
      if (count === 0) return;
      const wrapped = ((idx % count) + count) % count;
      setActiveIndex(wrapped);
      setProgressTick((t) => t + 1);
    },
    [count]
  );

  const handleDimensionsFor = useCallback(
    (slideId: string) =>
      ({ width, height }: { width: number; height: number; isExternal: boolean }) => {
        if (height > 0 && width / height >= 1.25) {
          setDetectedWideMap((prev) => (prev[slideId] ? prev : { ...prev, [slideId]: true }));
        }
      },
    []
  );

  if (!activeSlide) return null;

  const { item, playFile, artwork, episode, progress } = activeSlide;
  const ratio = getProgressRatio(progress);
  const isResume = Boolean(progress && progress.positionSec >= 10 && !progress.completed);
  const durationSec =
    playFile.durationMs > 0 ? playFile.durationMs / 1000 : progress?.durationSec || 0;
  const remainingSec =
    isResume && durationSec > 0 ? Math.max(0, durationSec - (progress?.positionSec || 0)) : 0;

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

  const isWideActive = Boolean(artwork?.hasWideBackdrop || detectedWideMap[item.id]);

  return (
    <section
      className="group/hero relative w-full min-h-[580px] sm:min-h-[640px] lg:min-h-[720px] flex items-end overflow-hidden bg-[#050505]"
      aria-roledescription={count > 1 ? 'carousel' : undefined}
      aria-label="Featured titles"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsPaused(false);
        }
      }}
    >
      {/* Crossfading full-bleed cinema banner layers */}
      <div className="absolute inset-0">
        {slides.map((slide, idx) => {
          const isActive = idx === safeIndex;
          const sArt = slide.artwork;
          const sWide = Boolean(sArt?.hasWideBackdrop || detectedWideMap[slide.item.id]);
          const sPoster = sArt?.posterUrl || null;
          const sBackdrop = sArt?.backdropUrl || sArt?.posterUrl || null;
          const sYear = slide.item.year || sArt?.year;

          return (
            <div
              key={`${slide.item.id}-${slide.playFile.id}`}
              aria-hidden={!isActive}
              className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                isActive ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              {sWide ? (
                <MediaArtwork
                  sessionId={sessionId}
                  fileId={slide.playFile.id}
                  hasThumbnail={slide.playFile.hasThumbnail}
                  title={slide.item.title}
                  year={sYear}
                  externalUrl={sBackdrop}
                  variant="hero"
                  imgClassName="object-cover object-[center_22%]"
                  onColorExtracted={isActive ? setAccentRgb : undefined}
                  onImageDimensions={handleDimensionsFor(slide.item.id)}
                  className="w-full h-full opacity-100"
                />
              ) : (
                <>
                  <MediaArtwork
                    sessionId={sessionId}
                    fileId={slide.playFile.id}
                    hasThumbnail={slide.playFile.hasThumbnail}
                    title={slide.item.title}
                    year={sYear}
                    externalUrl={sBackdrop}
                    variant="hero"
                    onColorExtracted={isActive ? setAccentRgb : undefined}
                    onImageDimensions={handleDimensionsFor(slide.item.id)}
                    className="w-full h-full blur-2xl scale-110 opacity-50"
                  />
                  {sPoster && (
                    <div
                      className="hidden sm:block absolute inset-y-0 right-0 w-[62%] lg:w-[58%] overflow-hidden"
                      style={{
                        WebkitMaskImage:
                          'linear-gradient(to left, rgba(0,0,0,1) 52%, rgba(0,0,0,0.4) 80%, rgba(0,0,0,0) 100%)',
                        maskImage:
                          'linear-gradient(to left, rgba(0,0,0,1) 52%, rgba(0,0,0,0.4) 80%, rgba(0,0,0,0) 100%)',
                      }}
                    >
                      <MediaArtwork
                        sessionId={sessionId}
                        fileId={slide.playFile.id}
                        hasThumbnail={slide.playFile.hasThumbnail}
                        title={slide.item.title}
                        year={sYear}
                        externalUrl={sPoster}
                        variant="hero"
                        imgClassName="object-cover object-[center_18%]"
                        className="w-full h-full opacity-90"
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}

        {/* Ambient accent wash derived from active artwork */}
        <div
          className="absolute inset-0 pointer-events-none transition-colors duration-700"
          style={{
            background: isWideActive
              ? `radial-gradient(ellipse at 72% 35%, rgba(${accentRgb}, 0.14) 0%, transparent 55%)`
              : `radial-gradient(ellipse at 70% 35%, rgba(${accentRgb}, 0.28) 0%, transparent 60%)`,
          }}
        />

        {/* Measured contrast scrims */}
        <div
          className={`absolute inset-0 pointer-events-none ${
            isWideActive
              ? 'bg-gradient-to-r from-[#050505]/95 via-[#050505]/62 via-38% to-transparent'
              : 'bg-gradient-to-r from-[#050505] via-[#050505]/72 via-42% to-transparent'
          }`}
        />
        <div className="absolute inset-0 pointer-events-none bg-gradient-to-t from-[#050505] via-[#050505]/28 via-32% to-transparent" />
        <div className="absolute inset-x-0 top-0 h-32 pointer-events-none bg-gradient-to-b from-[#050505]/70 to-transparent" />
      </div>

      {/* Carousel prev/next controls on hover */}
      {count > 1 && (
        <>
          <button
            type="button"
            onClick={() => goTo(safeIndex - 1)}
            aria-label="Previous featured title"
            className="hidden sm:flex absolute left-4 lg:left-6 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/50 hover:bg-black/80 border border-white/15 items-center justify-center text-[#f5f5f7] opacity-0 group-hover/hero:opacity-100 focus-visible:opacity-100 transition-opacity duration-200 cursor-pointer backdrop-blur-sm"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => goTo(safeIndex + 1)}
            aria-label="Next featured title"
            className="hidden sm:flex absolute right-4 lg:right-6 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/50 hover:bg-black/80 border border-white/15 items-center justify-center text-[#f5f5f7] opacity-0 group-hover/hero:opacity-100 focus-visible:opacity-100 transition-opacity duration-200 cursor-pointer backdrop-blur-sm"
          >
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </>
      )}

      {/* Foreground typography and actions */}
      <div className="relative z-10 max-w-[1440px] w-full mx-auto px-5 sm:px-8 lg:px-12 pb-14 pt-32 flex flex-col sm:flex-row sm:items-end justify-between gap-8">
        <div className="max-w-2xl flex-1 min-w-0">
          {episode && (
            <p className="font-mono text-xs tabular-nums text-[#f2a93b] mb-2.5 tracking-wide">
              {isResume ? 'Continue watching' : 'Up next'} · S
              {String(episode.seasonNumber).padStart(2, '0')}E
              {String(episode.episodeNumber).padStart(2, '0')} — {episode.title}
            </p>
          )}
          {!episode && isResume && (
            <p className="text-xs font-medium text-[#f2a93b] mb-2.5">Continue watching</p>
          )}

          <h1
            className="font-display text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight text-[#f5f5f7] leading-[1.06] mb-3"
            style={{ textWrap: 'balance' }}
          >
            {item.title}
          </h1>

          {/* Zero-pill unboxed metadata */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[#d4d7de] mb-4">
            {metaParts.map((part, idx) => (
              <span key={`${part}-${idx}`} className="inline-flex items-center gap-2.5">
                {idx > 0 && (
                  <span aria-hidden="true" className="text-white/30">
                    ·
                  </span>
                )}
                <span className={/^\d/.test(part) ? 'tabular-nums' : ''}>{part}</span>
              </span>
            ))}
          </div>

          <p className="text-sm sm:text-base text-[#c4c7ce] leading-relaxed max-w-xl mb-3 line-clamp-3">
            {displayOverview}
          </p>

          {artwork?.cast && (
            <p className="text-xs text-[#a1a6b0] mb-6 truncate">Starring {artwork.cast}</p>
          )}
          {!artwork?.cast && <div className="mb-3" />}

          {isResume && ratio > 0 && (
            <div className="mb-6 max-w-sm">
              <div className="h-[3px] w-full rounded-full bg-white/18 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#f2a93b]"
                  style={{ width: `${Math.round(ratio * 100)}%` }}
                />
              </div>
              {remainingSec > 0 && (
                <p className="mt-1.5 text-xs text-[#a1a6b0] tabular-nums">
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
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-white/12 hover:bg-white/18 border border-white/15 text-[#f5f5f7] text-sm font-medium transition-colors duration-150 cursor-pointer backdrop-blur-sm whitespace-nowrap"
            >
              <Info className="w-4 h-4" aria-hidden="true" />
              Details
            </button>
          </div>
        </div>

        {/* Sleek bottom-right carousel progress indicators */}
        {count > 1 && (
          <div
            className="flex items-center gap-2 shrink-0 pb-1"
            role="tablist"
            aria-label="Choose featured title"
          >
            {slides.map((slide, idx) => {
              const isActive = idx === safeIndex;
              return (
                <button
                  key={`${slide.item.id}-${idx}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={`Show ${slide.item.title}`}
                  onClick={() => goTo(idx)}
                  className={`relative h-[3px] rounded-full overflow-hidden transition-all duration-300 cursor-pointer ${
                    isActive ? 'w-10 bg-white/25' : 'w-4 bg-white/22 hover:bg-white/40'
                  }`}
                >
                  {isActive && (
                    <span
                      key={`${safeIndex}-${progressTick}-${canAutoRotate}`}
                      className={`block h-full bg-[#f2a93b] origin-left ${
                        canAutoRotate ? 'lumaire-hero-progress' : 'w-full'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
