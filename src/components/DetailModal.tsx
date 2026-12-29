import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  FolderPlus,
  Loader2,
  Pencil,
  Play,
  RotateCcw,
  Search,
  Users,
  X,
} from 'lucide-react';
import {
  ArtworkMetadata,
  COMPLEXITY_OPTIONS,
  Collection,
  Dimensions,
  ImdbSearchCandidate,
  ItemUserMeta,
  LibraryEpisode,
  LibraryItem,
  MOOD_OPTIONS,
  MediaFile,
  PACE_OPTIONS,
  WatchProgress,
} from '../types';
import {
  formatBytes,
  formatDuration,
  getItemWatchStatus,
  getProgressRatio,
  getSeriesWatchStats,
  getSimilarItems,
} from '../services/parser';
import {
  extractImdbId,
  getPosterDownloadUrl,
  lookupArtworkMetadata,
  searchImdbTitles,
} from '../services/metadata';
import { MediaArtwork } from './MediaArtwork';
import { MediaCard } from './MediaCard';

interface DetailModalProps {
  sessionId: string | null;
  item: LibraryItem;
  allItems: LibraryItem[];
  artworkMap?: Record<string, ArtworkMetadata>;
  progressMap: Record<string, WatchProgress>;
  collections: Collection[];
  onClose: () => void;
  onPlay: (item: LibraryItem, file: MediaFile, episode?: LibraryEpisode) => void;
  onHostWatchTogether?: (item: LibraryItem, file: MediaFile, episode?: LibraryEpisode) => void;
  onToggleWatched: (fileId: string, durationSec: number, completed: boolean) => void;
  onSaveUserMeta: (itemId: string, meta: ItemUserMeta) => void;
  onSaveArtwork?: (itemId: string, artwork: ArtworkMetadata) => void;
  onToggleItemInCollection: (collectionId: string, itemId: string) => void;
  onOpenOtherItem: (item: LibraryItem) => void;
}

export function DetailModal({
  sessionId,
  item,
  allItems,
  artworkMap = {},
  progressMap,
  collections,
  onClose,
  onPlay,
  onHostWatchTogether,
  onToggleWatched,
  onSaveUserMeta,
  onSaveArtwork,
  onToggleItemInCollection,
  onOpenOtherItem,
}: DetailModalProps) {
  const [accentRgb, setAccentRgb] = useState('242, 169, 59');
  const [detectedWideBanner, setDetectedWideBanner] = useState(false);
  const [activeSeason, setActiveSeason] = useState<number>(
    item.kind === 'series' ? item.seasons[0]?.seasonNumber ?? 1 : 1
  );
  const [isEditing, setIsEditing] = useState(false);
  const [showImdbMatcher, setShowImdbMatcher] = useState(false);
  const [imdbQuery, setImdbQuery] = useState(item.title);
  const [imdbResults, setImdbResults] = useState<ImdbSearchCandidate[]>([]);
  const [imdbSearching, setImdbSearching] = useState(false);
  const [imdbApplyingId, setImdbApplyingId] = useState<string | null>(null);
  const [imdbSearchedOnce, setImdbSearchedOnce] = useState(false);
  const [imdbUpdateText, setImdbUpdateText] = useState(true);
  const [imdbError, setImdbError] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState(item.title);
  const [draftYear, setDraftYear] = useState(item.year ? String(item.year) : '');
  const [draftOverview, setDraftOverview] = useState(item.overview);
  const [draftDirector, setDraftDirector] = useState(item.directorNote);
  const [draftGenres, setDraftGenres] = useState(item.genres.join(', '));
  const [showCollectionsMenu, setShowCollectionsMenu] = useState(false);

  useEffect(() => {
    setActiveSeason(item.kind === 'series' ? item.seasons[0]?.seasonNumber ?? 1 : 1);
    setDraftTitle(item.title);
    setDraftYear(item.year ? String(item.year) : '');
    setDraftOverview(item.overview);
    setDraftDirector(item.directorNote);
    setDraftGenres(item.genres.join(', '));
    setIsEditing(false);
    setShowImdbMatcher(false);
    setImdbQuery(item.title);
    setImdbResults([]);
    setImdbSearchedOnce(false);
    setImdbError(null);
    setShowCollectionsMenu(false);
    setDetectedWideBanner(false);
  }, [item.id]);

  const handleBannerDimensions = useCallback(
    ({ width, height }: { width: number; height: number; isExternal: boolean }) => {
      if (height > 0 && width / height >= 1.25) {
        setDetectedWideBanner(true);
      }
    },
    []
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  const primaryActionTarget = useMemo<{ file: MediaFile; episode?: LibraryEpisode }>(() => {
    if (item.kind === 'movie') return { file: item.file };
    const eps = item.seasons.flatMap((s) => s.episodes);
    const inProg = eps.find((ep) => {
      const p = progressMap[ep.id];
      return p && p.positionSec >= 10 && !p.completed;
    });
    if (inProg) return { file: inProg.file, episode: inProg };
    const firstUnwatched = eps.find((ep) => !progressMap[ep.id]?.completed);
    const picked = firstUnwatched || eps[0];
    return { file: picked.file, episode: picked };
  }, [item, progressMap]);

  const activeProgress = progressMap[primaryActionTarget.file.id];
  const isResume = Boolean(
    activeProgress && activeProgress.positionSec >= 10 && !activeProgress.completed
  );
  const itemCompleted = getItemWatchStatus(item, progressMap) === 'completed';

  const currentSeasonObj =
    item.kind === 'series'
      ? item.seasons.find((s) => s.seasonNumber === activeSeason) || item.seasons[0]
      : null;

  const similarItems = useMemo(() => getSimilarItems(item, allItems, 6), [item, allItems]);

  const updateDimension = <K extends keyof Dimensions>(key: K, value: Dimensions[K]) => {
    const current: Dimensions = { ...item.dimensions };
    const nextValue = current[key] === value ? undefined : value;
    onSaveUserMeta(item.id, {
      title: item.title,
      year: item.year,
      overview: item.overview,
      directorNote: item.directorNote,
      genres: item.genres,
      dimensions: { ...current, [key]: nextValue },
      manuallyTagged: true,
    });
  };

  const handleSaveEdits = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedYear = Number(draftYear.trim());
    onSaveUserMeta(item.id, {
      title: draftTitle.trim() || item.title,
      year: parsedYear >= 1900 && parsedYear <= 2035 ? parsedYear : undefined,
      overview: draftOverview.trim(),
      directorNote: draftDirector.trim(),
      genres: draftGenres
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean),
      dimensions: item.dimensions,
      manuallyTagged: !item.inferredDimensions,
    });
    setIsEditing(false);
  };

  const primaryFile = primaryActionTarget.file;
  const itemArtwork = artworkMap[item.id];
  const displayOverview = item.overview || itemArtwork?.overview || '';
  const displayGenres = item.genres.length > 0 ? item.genres : itemArtwork?.genres || [];
  const posterDownloadUrl = itemArtwork?.posterUrl
    ? getPosterDownloadUrl(itemArtwork.posterUrl, item.title)
    : null;

  const runImdbSearch = async (raw: string) => {
    const q = raw.trim();
    if (q.length < 2) return;
    setImdbSearching(true);
    setImdbError(null);
    setImdbSearchedOnce(true);
    try {
      const directId = extractImdbId(q);
      const list = await searchImdbTitles(directId || q, item.kind);
      setImdbResults(list);
    } catch {
      setImdbError('Could not reach IMDb right now. Please try again.');
    } finally {
      setImdbSearching(false);
    }
  };

  const handleOpenImdbMatcher = () => {
    const next = !showImdbMatcher;
    setShowImdbMatcher(next);
    if (next) {
      setIsEditing(false);
      if (!imdbSearchedOnce && imdbQuery.trim().length >= 2) {
        void runImdbSearch(imdbQuery);
      }
    }
  };

  const handleApplyImdbCandidate = async (candidate: ImdbSearchCandidate) => {
    setImdbApplyingId(candidate.imdbId);
    setImdbError(null);
    try {
      const enriched = await lookupArtworkMetadata(
        candidate.title,
        item.kind,
        candidate.year,
        { imdbId: candidate.imdbId, manualMatch: true }
      );
      const finalArtwork: ArtworkMetadata = {
        ...enriched,
        imdbId: enriched.imdbId || candidate.imdbId,
        matchedTitle: enriched.matchedTitle || candidate.title,
        posterUrl: enriched.posterUrl || candidate.posterUrl,
        backdropUrl: enriched.backdropUrl || candidate.backdropUrl || candidate.posterUrl,
        cast: enriched.cast || candidate.cast,
        year: enriched.year || candidate.year,
        manualMatch: true,
        found: true,
        fetchedAt: Date.now(),
      };
      onSaveArtwork?.(item.id, finalArtwork);
      if (imdbUpdateText) {
        onSaveUserMeta(item.id, {
          title: candidate.title || item.title,
          year: candidate.year ?? item.year,
          overview: enriched.overview || item.overview,
          directorNote: item.directorNote,
          genres:
            enriched.genres && enriched.genres.length > 0 ? enriched.genres : item.genres,
          dimensions: item.dimensions,
          manuallyTagged: !item.inferredDimensions,
        });
      }
      setShowImdbMatcher(false);
    } catch {
      setImdbError('Failed to download metadata for that title. Please try again.');
    } finally {
      setImdbApplyingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${item.title} details`}
      className="fixed inset-0 z-50 bg-black/82 backdrop-blur-sm overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative max-w-5xl mx-auto my-0 sm:my-10 rounded-none sm:rounded-2xl overflow-hidden bg-[#0c0c0f] border border-white/10 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close details"
          className="absolute top-4 right-4 z-20 w-10 h-10 rounded-full bg-black/65 hover:bg-black/85 border border-white/15 text-[#f5f5f7] flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>

        {/* Backdrop header with crisp widescreen banner or ambient portrait fallback */}
        <div className="relative h-[300px] sm:h-[400px] w-full overflow-hidden">
          <MediaArtwork
            sessionId={sessionId}
            fileId={primaryFile.id}
            hasThumbnail={primaryFile.hasThumbnail}
            title={item.title}
            year={item.year || itemArtwork?.year}
            externalUrl={itemArtwork?.backdropUrl || itemArtwork?.posterUrl}
            variant="hero"
            imgClassName={
              itemArtwork?.hasWideBackdrop || detectedWideBanner
                ? 'object-cover object-[center_22%]'
                : 'object-cover object-center'
            }
            onColorExtracted={setAccentRgb}
            onImageDimensions={handleBannerDimensions}
            className={`w-full h-full ${
              itemArtwork?.hasWideBackdrop || detectedWideBanner
                ? 'opacity-100'
                : itemArtwork?.posterUrl
                ? 'blur-xl scale-105 opacity-70'
                : ''
            }`}
          />
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                itemArtwork?.hasWideBackdrop || detectedWideBanner
                  ? `radial-gradient(ellipse at 70% 25%, rgba(${accentRgb}, 0.14), transparent 55%)`
                  : `radial-gradient(ellipse at 70% 20%, rgba(${accentRgb}, 0.28), transparent 60%)`,
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0c0c0f] via-[#0c0c0f]/35 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0c0c0f]/60 via-transparent to-transparent" />

          <div className="absolute bottom-6 left-6 right-6 sm:left-8 sm:right-8 flex items-end gap-5">
            {itemArtwork?.posterUrl && (
              <div className="hidden sm:block w-28 lg:w-32 aspect-[2/3] rounded-lg overflow-hidden border border-white/15 shadow-2xl shrink-0">
                <MediaArtwork
                  sessionId={sessionId}
                  fileId={primaryFile.id}
                  hasThumbnail={primaryFile.hasThumbnail}
                  title={item.title}
                  year={item.year || itemArtwork?.year}
                  externalUrl={itemArtwork.posterUrl}
                  variant="poster"
                  className="w-full h-full"
                />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#f5f5f7] leading-tight mb-2">
                {item.title}
              </h2>
              <p className="text-sm text-[#b4b7bf] tabular-nums">
                {[
                  item.kind === 'series' ? 'Series' : 'Movie',
                  item.year || itemArtwork?.year ? String(item.year || itemArtwork?.year) : '',
                  item.kind === 'movie' && item.durationSec > 0 ? formatDuration(item.durationSec) : '',
                  item.kind === 'series' ? `${item.seasons.length} Season${item.seasons.length === 1 ? '' : 's'}` : '',
                  item.kind === 'series' ? `${item.episodeCount} Episodes` : '',
                  item.resolution,
                  displayGenres.join(', '),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>
        </div>

        <div className="px-6 sm:px-8 pb-10 pt-2 space-y-8">
          {/* Primary action bar */}
          <div className="flex flex-wrap items-center gap-3 pb-6 border-b border-white/8">
            <button
              type="button"
              onClick={() => onPlay(item, primaryActionTarget.file, primaryActionTarget.episode)}
              className="inline-flex items-center gap-2.5 px-6 py-3 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-sm font-semibold transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              {primaryActionTarget.episode
                ? `${isResume ? 'Resume' : 'Play'} S${String(
                    primaryActionTarget.episode.seasonNumber
                  ).padStart(2, '0')}E${String(
                    primaryActionTarget.episode.episodeNumber
                  ).padStart(2, '0')}`
                : isResume
                ? 'Resume'
                : 'Play'}
            </button>

            {onHostWatchTogether && (
              <button
                type="button"
                onClick={() =>
                  onHostWatchTogether(item, primaryActionTarget.file, primaryActionTarget.episode)
                }
                className="inline-flex items-center gap-2 px-4 py-3 rounded-lg bg-white/10 hover:bg-white/16 border border-white/12 text-sm text-[#f5f5f7] font-medium transition-colors cursor-pointer"
              >
                <Users className="w-4 h-4 text-[#f2a93b]" aria-hidden="true" />
                Watch Together
              </button>
            )}

            {item.kind === 'movie' && (
              <button
                type="button"
                onClick={() =>
                  onToggleWatched(
                    item.file.id,
                    item.durationSec,
                    !itemCompleted
                  )
                }
                className="inline-flex items-center gap-2 px-4 py-3 rounded-lg bg-white/8 hover:bg-white/14 text-sm text-[#f5f5f7] font-medium transition-colors cursor-pointer"
              >
                {itemCompleted ? (
                  <>
                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    Mark unwatched
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" aria-hidden="true" />
                    Mark watched
                  </>
                )}
              </button>
            )}

            {/* Add to collection menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowCollectionsMenu((v) => !v)}
                className="inline-flex items-center gap-2 px-4 py-3 rounded-lg bg-white/8 hover:bg-white/14 text-sm text-[#f5f5f7] font-medium transition-colors cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" aria-hidden="true" />
                Collections
              </button>
              {showCollectionsMenu && (
                <div className="absolute left-0 top-full mt-2 w-60 rounded-xl bg-[#18181d] border border-white/12 shadow-2xl p-2 z-20">
                  {collections.length === 0 ? (
                    <p className="text-xs text-[#9ca3af] px-3 py-2">
                      Create a collection in the Collections tab first.
                    </p>
                  ) : (
                    collections.map((col) => {
                      const included = col.itemIds.includes(item.id);
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => onToggleItemInCollection(col.id, item.id)}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs text-left text-[#f5f5f7] hover:bg-white/8 cursor-pointer"
                        >
                          <span className="truncate">{col.name}</span>
                          {included && <Check className="w-3.5 h-3.5 text-[#f2a93b] shrink-0" aria-hidden="true" />}
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleOpenImdbMatcher}
              className={`inline-flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                showImdbMatcher
                  ? 'bg-[#f2a93b]/18 text-[#f2a93b] border border-[#f2a93b]/40'
                  : 'bg-white/6 hover:bg-white/12 text-[#b4b7bf] hover:text-[#f5f5f7]'
              }`}
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              Match from IMDb
            </button>

            <button
              type="button"
              onClick={() => {
                setShowImdbMatcher(false);
                if (!isEditing) {
                  setDraftTitle(item.title);
                  setDraftYear(item.year ? String(item.year) : '');
                  setDraftOverview(item.overview || itemArtwork?.overview || '');
                  setDraftDirector(item.directorNote);
                  setDraftGenres(
                    (item.genres.length > 0 ? item.genres : itemArtwork?.genres || []).join(', ')
                  );
                }
                setIsEditing((v) => !v);
              }}
              className="inline-flex items-center gap-2 px-4 py-3 rounded-lg bg-white/6 hover:bg-white/12 text-sm text-[#b4b7bf] hover:text-[#f5f5f7] transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              Edit details
            </button>

            <div className="ml-auto flex items-center gap-4">
              {posterDownloadUrl && (
                <a
                  href={posterDownloadUrl}
                  download
                  className="inline-flex items-center gap-1.5 text-xs text-[#9ca3af] hover:text-[#f2a93b] transition-colors"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Download poster
                </a>
              )}
              {itemArtwork?.imdbId && (
                <a
                  href={`https://www.imdb.com/title/${itemArtwork.imdbId}/`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-[#9ca3af] hover:text-[#f2a93b] transition-colors"
                >
                  IMDb
                </a>
              )}
              {primaryFile.webViewLink && (
                <a
                  href={primaryFile.webViewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-[#9ca3af] hover:text-[#f2a93b] transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  Drive
                </a>
              )}
            </div>
          </div>

          {/* Interactive IMDb Match & Download Panel */}
          {showImdbMatcher && (
            <div className="p-5 rounded-xl bg-[#111114] border border-white/10 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#f5f5f7]">
                    Match & download poster from IMDb
                  </h3>
                  <p className="text-xs text-[#9ca3af] mt-0.5">
                    Search by title or paste an IMDb ID / link (e.g. tt0244365).
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-[#b4b7bf] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={imdbUpdateText}
                    onChange={(e) => setImdbUpdateText(e.target.checked)}
                    className="accent-[#f2a93b]"
                  />
                  Update title, year & synopsis
                </label>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runImdbSearch(imdbQuery);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={imdbQuery}
                  onChange={(e) => setImdbQuery(e.target.value)}
                  placeholder="Title or IMDb URL / tt-ID…"
                  className="flex-1 px-3.5 py-2 rounded-lg bg-[#050505] border border-white/12 text-sm text-[#f5f5f7] placeholder:text-[#71717a] focus:border-[#f2a93b] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={imdbSearching || imdbQuery.trim().length < 2}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {imdbSearching ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Search className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  Search IMDb
                </button>
              </form>

              {imdbError && <p className="text-xs text-rose-300">{imdbError}</p>}

              {imdbSearching ? (
                <p className="text-xs text-[#9ca3af] py-3">Searching IMDb…</p>
              ) : imdbSearchedOnce && imdbResults.length === 0 ? (
                <p className="text-xs text-[#9ca3af] py-3">
                  No matches found. Try a shorter title or paste the exact IMDb link.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
                  {imdbResults.map((cand) => {
                    const isApplying = imdbApplyingId === cand.imdbId;
                    const isCurrent = itemArtwork?.imdbId === cand.imdbId;
                    return (
                      <button
                        key={cand.imdbId}
                        type="button"
                        disabled={Boolean(imdbApplyingId)}
                        onClick={() => void handleApplyImdbCandidate(cand)}
                        className={`flex items-center gap-3 p-2.5 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                          isCurrent
                            ? 'bg-[#f2a93b]/12 border-[#f2a93b]/50'
                            : 'bg-[#08080a] border-white/8 hover:border-white/25 hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="w-11 h-16 rounded overflow-hidden bg-[#18181d] shrink-0">
                          {cand.posterUrl ? (
                            <img
                              src={cand.posterUrl}
                              alt={cand.title}
                              className="w-full h-full object-cover object-top"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] text-[#71717a]">
                              —
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-[#f5f5f7] truncate">
                            {cand.title}
                          </p>
                          <p className="text-[11px] text-[#9ca3af] tabular-nums truncate">
                            {[cand.yearLabel, cand.kindLabel, cand.imdbId]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          {cand.cast && (
                            <p className="text-[11px] text-[#71717a] truncate mt-0.5">
                              {cand.cast}
                            </p>
                          )}
                        </div>
                        {isApplying ? (
                          <Loader2 className="w-4 h-4 text-[#f2a93b] animate-spin shrink-0" aria-hidden="true" />
                        ) : isCurrent ? (
                          <Check className="w-4 h-4 text-[#f2a93b] shrink-0" aria-hidden="true" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Editable metadata form */}
          {isEditing ? (
            <form onSubmit={handleSaveEdits} className="space-y-4 p-5 rounded-xl bg-[#111114] border border-white/10">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div className="sm:col-span-3">
                  <label className="block text-xs text-[#9ca3af] mb-1">Display title</label>
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#050505] border border-white/12 text-sm text-[#f5f5f7]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#9ca3af] mb-1">Year</label>
                  <input
                    type="number"
                    value={draftYear}
                    onChange={(e) => setDraftYear(e.target.value)}
                    placeholder="2024"
                    className="w-full px-3 py-2 rounded-lg bg-[#050505] border border-white/12 text-sm font-mono tabular-nums text-[#f5f5f7]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#9ca3af] mb-1">Synopsis / personal notes</label>
                <textarea
                  rows={3}
                  value={draftOverview}
                  onChange={(e) => setDraftOverview(e.target.value)}
                  placeholder="Add a short synopsis or screening note…"
                  className="w-full px-3 py-2 rounded-lg bg-[#050505] border border-white/12 text-sm text-[#f5f5f7]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#9ca3af] mb-1">Director / creator note</label>
                  <input
                    type="text"
                    value={draftDirector}
                    onChange={(e) => setDraftDirector(e.target.value)}
                    placeholder="Used for internal library matches"
                    className="w-full px-3 py-2 rounded-lg bg-[#050505] border border-white/12 text-sm text-[#f5f5f7]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#9ca3af] mb-1">Genres (comma separated)</label>
                  <input
                    type="text"
                    value={draftGenres}
                    onChange={(e) => setDraftGenres(e.target.value)}
                    placeholder="Sci-Fi, Thriller"
                    className="w-full px-3 py-2 rounded-lg bg-[#050505] border border-white/12 text-sm text-[#f5f5f7]"
                  />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-xs font-semibold cursor-pointer"
                >
                  Save changes
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="px-4 py-2 rounded-lg bg-white/8 text-xs text-[#f5f5f7] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              {/* Overview & technical specs */}
              <div className="lg:col-span-7 space-y-4">
                <p className="text-sm sm:text-base text-[#d1d5db] leading-relaxed">
                  {displayOverview ||
                    `Stored in ${item.folderPath}. Add a synopsis or personal notes via “Edit details”.`}
                </p>
                {itemArtwork?.cast && (
                  <p className="text-xs text-[#9ca3af]">
                    Starring: <span className="text-[#f5f5f7]">{itemArtwork.cast}</span>
                  </p>
                )}
                {item.directorNote && (
                  <p className="text-xs text-[#9ca3af]">
                    Director / creator: <span className="text-[#f5f5f7]">{item.directorNote}</span>
                  </p>
                )}

                <div className="pt-4 border-t border-white/8 grid grid-cols-2 sm:grid-cols-3 gap-y-3 gap-x-4 text-xs">
                  <div>
                    <p className="text-[#71717a] mb-0.5">Drive Folder</p>
                    <p className="text-[#f5f5f7] truncate" title={item.folderPath}>
                      {item.folderPath}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#71717a] mb-0.5">File size</p>
                    <p className="font-mono tabular-nums text-[#f5f5f7]">
                      {formatBytes(primaryFile.size)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#71717a] mb-0.5">Resolution</p>
                    <p className="font-mono tabular-nums text-[#f5f5f7]">
                      {primaryFile.width > 0 && primaryFile.height > 0
                        ? `${primaryFile.width}×${primaryFile.height}`
                        : item.resolution || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#71717a] mb-0.5">Subtitles</p>
                    <p className="text-[#f5f5f7]">
                      {primaryFile.subtitles.length > 0
                        ? primaryFile.subtitles.map((s) => s.language).join(', ')
                        : 'None detected'}
                    </p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-[#71717a] mb-0.5">Source file</p>
                    <p className="font-mono text-[11px] text-[#b4b7bf] truncate" title={primaryFile.name}>
                      {primaryFile.name}
                    </p>
                  </div>
                </div>
              </div>

              {/* Dimensions tagging */}
              <div className="lg:col-span-5 space-y-4">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#f5f5f7]">
                    Dimensions
                  </h3>
                  <p className="text-xs text-[#9ca3af] mt-0.5">
                    {item.inferredDimensions
                      ? 'Quick tags based on folder cues — tap to customize.'
                      : 'Custom tags synced across your devices.'}
                  </p>
                </div>

                <div className="space-y-3">
                  <div>
                    <span className="block text-[11px] text-[#71717a] mb-1.5">Pace</span>
                    <div className="flex flex-wrap gap-1.5">
                      {PACE_OPTIONS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => updateDimension('pace', p)}
                          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                            item.dimensions.pace === p
                              ? 'bg-[#f2a93b] text-[#050505]'
                              : 'bg-white/6 text-[#b4b7bf] hover:bg-white/12'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="block text-[11px] text-[#71717a] mb-1.5">Mood</span>
                    <div className="flex flex-wrap gap-1.5">
                      {MOOD_OPTIONS.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => updateDimension('mood', m)}
                          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                            item.dimensions.mood === m
                              ? 'bg-[#f2a93b] text-[#050505]'
                              : 'bg-white/6 text-[#b4b7bf] hover:bg-white/12'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="block text-[11px] text-[#71717a] mb-1.5">Complexity</span>
                    <div className="flex flex-wrap gap-1.5">
                      {COMPLEXITY_OPTIONS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => updateDimension('complexity', c)}
                          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                            item.dimensions.complexity === c
                              ? 'bg-[#f2a93b] text-[#050505]'
                              : 'bg-white/6 text-[#b4b7bf] hover:bg-white/12'
                          }`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TV Series Seasons & Episodes list */}
          {item.kind === 'series' && currentSeasonObj && (
            <section className="pt-6 border-t border-white/8">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
                <h3 className="font-display text-xl font-semibold text-[#f5f5f7]">
                  Episodes
                </h3>
                {item.seasons.length > 1 && (
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-[#111114] border border-white/8 overflow-x-auto no-scrollbar">
                    {item.seasons.map((s) => (
                      <button
                        key={s.seasonNumber}
                        type="button"
                        onClick={() => setActiveSeason(s.seasonNumber)}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                          activeSeason === s.seasonNumber
                            ? 'bg-white/14 text-[#f5f5f7]'
                            : 'text-[#9ca3af] hover:text-[#f5f5f7]'
                        }`}
                      >
                        Season {s.seasonNumber}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="divide-y divide-white/6">
                {currentSeasonObj.episodes.map((ep) => {
                  const epProg = progressMap[ep.id];
                  const epRatio = getProgressRatio(epProg);
                  const epDone = Boolean(epProg?.completed);
                  const epKey = `S${String(ep.seasonNumber).padStart(2, '0')}E${String(
                    ep.episodeNumber
                  ).padStart(2, '0')}`;
                  const epMeta = itemArtwork?.episodes?.[epKey];
                  const epDisplayTitle = epMeta?.title || ep.title;

                  return (
                    <div
                      key={ep.id}
                      className="py-3.5 flex items-center gap-4 group/ep hover:bg-white/[0.03] -mx-3 px-3 rounded-xl transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onPlay(item, ep.file, ep)}
                        className="relative w-32 sm:w-40 aspect-video rounded-lg overflow-hidden shrink-0 cursor-pointer bg-[#111114]"
                      >
                        <MediaArtwork
                          sessionId={sessionId}
                          fileId={ep.file.id}
                          hasThumbnail={ep.file.hasThumbnail}
                          title={epDisplayTitle}
                          externalUrl={
                            epMeta?.imageUrl ||
                            (!ep.file.hasThumbnail ? itemArtwork?.backdropUrl : undefined)
                          }
                          variant="compact"
                          className="w-full h-full"
                        />
                        <div className="absolute inset-0 bg-black/30 group-hover/ep:bg-black/50 flex items-center justify-center transition-colors">
                          <Play className="w-5 h-5 text-[#f5f5f7] fill-current opacity-85 group-hover/ep:scale-110 transition-transform" aria-hidden="true" />
                        </div>
                        {epRatio > 0 && !epDone && (
                          <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
                            <div
                              className="h-full bg-[#f2a93b]"
                              style={{ width: `${Math.round(epRatio * 100)}%` }}
                            />
                          </div>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onPlay(item, ep.file, ep)}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2 text-xs text-[#9ca3af] font-mono tabular-nums">
                          <span>Episode {ep.episodeNumber}</span>
                          {ep.durationSec > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{formatDuration(ep.durationSec)}</span>
                            </>
                          )}
                          {ep.parsed.resolution && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{ep.parsed.resolution}</span>
                            </>
                          )}
                        </div>
                        <p className="text-sm sm:text-base font-medium text-[#f5f5f7] truncate mt-0.5 group-hover/ep:text-[#f2a93b] transition-colors">
                          {epDisplayTitle}
                        </p>
                        {epMeta?.summary && (
                          <p className="text-xs text-[#9ca3af] line-clamp-1 mt-0.5">
                            {epMeta.summary}
                          </p>
                        )}
                      </button>

                      <button
                        type="button"
                        title={epDone ? 'Mark unwatched' : 'Mark watched'}
                        onClick={() => onToggleWatched(ep.id, ep.durationSec, !epDone)}
                        className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          epDone
                            ? 'bg-[#f2a93b]/20 border-[#f2a93b] text-[#f2a93b]'
                            : 'border-white/15 text-[#9ca3af] hover:text-[#f5f5f7] hover:border-white/35'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* TV Series Extras & Featurettes (never counted as Movies) */}
          {item.kind === 'series' && item.extras && item.extras.length > 0 && (
            <section className="pt-6 border-t border-white/8">
              <h3 className="font-display text-lg font-semibold text-[#f5f5f7] mb-3">
                Extras & Featurettes
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {item.extras.map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => onPlay(item, ex.file)}
                    className="flex items-center gap-3 p-3 rounded-xl bg-[#111114] border border-white/8 hover:border-white/22 hover:bg-white/[0.04] text-left transition-colors cursor-pointer group/ex"
                  >
                    <div className="w-9 h-9 rounded-lg bg-white/8 group-hover/ex:bg-[#f2a93b]/20 flex items-center justify-center shrink-0 transition-colors">
                      <Play className="w-3.5 h-3.5 text-[#f5f5f7] group-hover/ex:text-[#f2a93b] fill-current ml-0.5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#f5f5f7] truncate group-hover/ex:text-[#f2a93b] transition-colors">
                        {ex.title}
                      </p>
                      <p className="text-[11px] text-[#9ca3af] font-mono tabular-nums truncate">
                        {[
                          ex.seasonNumber ? `Season ${ex.seasonNumber}` : '',
                          ex.durationSec > 0 ? formatDuration(ex.durationSec) : '',
                          ex.resolution,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Internal library-only recommendations */}
          {similarItems.length > 0 && (
            <section className="pt-6 border-t border-white/8">
              <h3 className="font-display text-lg font-semibold text-[#f5f5f7] mb-4">
                Similar in Your Library
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
                {similarItems.map(({ item: sim, reason }) => (
                  <MediaCard
                    key={sim.id}
                    sessionId={sessionId}
                    item={sim}
                    fileId={sim.primaryFileId}
                    hasThumbnail={
                      sim.kind === 'movie'
                        ? sim.file.hasThumbnail
                        : sim.seasons[0]?.episodes[0]?.file.hasThumbnail ?? false
                    }
                    posterUrl={artworkMap[sim.id]?.posterUrl}
                    aspect="poster"
                    subtitleNote={reason}
                    completed={getItemWatchStatus(sim, progressMap) === 'completed'}
                    seriesProgress={getSeriesWatchStats(sim, progressMap)}
                    onClick={() => onOpenOtherItem(sim)}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
