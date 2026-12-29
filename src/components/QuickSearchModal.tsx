import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Film, Folder, Play, Search, Tv, X } from 'lucide-react';
import {
  ArtworkMetadata,
  Collection,
  LibraryEpisode,
  LibraryItem,
  MediaFile,
  UpNextEntry,
  WatchProgress,
} from '../types';
import { formatDuration, getSeriesWatchStats } from '../services/parser';
import { MediaArtwork } from './MediaArtwork';

interface SearchResult {
  key: string;
  item: LibraryItem;
  playFile: MediaFile;
  episode?: LibraryEpisode;
  subtitle: string;
  tag: string;
  score: number;
}

interface QuickSearchModalProps {
  sessionId: string | null;
  items: LibraryItem[];
  artworkMap: Record<string, ArtworkMetadata>;
  progressMap: Record<string, WatchProgress>;
  collections: Collection[];
  upNextEntries: UpNextEntry[];
  onClose: () => void;
  onOpenDetails: (item: LibraryItem) => void;
  onPlay: (item: LibraryItem, file: MediaFile, episode?: LibraryEpisode) => void;
}

export function QuickSearchModal({
  sessionId,
  items,
  artworkMap,
  progressMap,
  collections,
  upNextEntries,
  onClose,
  onOpenDetails,
  onPlay,
}: QuickSearchModalProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const collectionNamesByItem = useMemo(() => {
    const map = new Map<string, string[]>();
    collections.forEach((c) => {
      c.itemIds.forEach((id) => {
        const list = map.get(id) || [];
        list.push(c.name);
        map.set(id, list);
      });
    });
    return map;
  }, [collections]);

  const results = useMemo<SearchResult[]>(() => {
    const q = query.trim().toLowerCase();

    if (!q) {
      const defaults: SearchResult[] = [];
      const seen = new Set<string>();

      for (const entry of upNextEntries.slice(0, 4)) {
        seen.add(entry.item.id);
        defaults.push({
          key: `upnext:${entry.key}`,
          item: entry.item,
          playFile: entry.file,
          episode: entry.episode,
          subtitle: entry.episode
            ? `S${String(entry.episode.seasonNumber).padStart(2, '0')}E${String(
                entry.episode.episodeNumber
              ).padStart(2, '0')} · ${entry.episode.title}`
            : [
                entry.item.year,
                entry.item.kind === 'movie' ? formatDuration(entry.item.durationSec) : '',
              ]
                .filter(Boolean)
                .join(' · '),
          tag: entry.reason === 'resume' ? 'Resume' : 'Up next',
          score: 100,
        });
      }

      const recent = [...items].sort((a, b) => b.addedAt - a.addedAt);
      for (const item of recent) {
        if (defaults.length >= 8) break;
        if (seen.has(item.id)) continue;
        const playFile =
          item.kind === 'movie'
            ? item.file
            : item.seasons[0]?.episodes[0]?.file;
        if (!playFile) continue;
        const stats = getSeriesWatchStats(item, progressMap);
        defaults.push({
          key: `recent:${item.id}`,
          item,
          playFile,
          episode: item.kind === 'series' ? item.seasons[0]?.episodes[0] : undefined,
          subtitle:
            item.kind === 'series'
              ? [
                  item.year,
                  stats && stats.watchedCount > 0
                    ? `${stats.watchedCount}/${stats.totalCount} watched`
                    : `${item.episodeCount} episodes`,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : [item.year, formatDuration(item.durationSec), item.resolution]
                  .filter(Boolean)
                  .join(' · '),
          tag: 'Recent',
          score: 50,
        });
      }
      return defaults;
    }

    const out: SearchResult[] = [];
    for (const item of items) {
      const art = artworkMap[item.id];
      const colNames = collectionNamesByItem.get(item.id) || [];
      const titleLower = item.title.toLowerCase();
      const castLower = (art?.cast || '').toLowerCase();
      const genresLower = [...item.genres, ...(art?.genres || [])].join(' ').toLowerCase();
      const folderLower = item.folderPath.toLowerCase();
      const colLower = colNames.join(' ').toLowerCase();
      const yearStr = String(item.year || art?.year || '');
      const defaultPlayFile =
        item.kind === 'movie' ? item.file : item.seasons[0]?.episodes[0]?.file;
      if (!defaultPlayFile) continue;

      let score = 0;
      let matchTag = item.kind === 'series' ? 'Series' : 'Movie';

      if (titleLower === q) score = 120;
      else if (titleLower.startsWith(q)) score = 100;
      else if (titleLower.includes(q)) score = 85;
      else if (yearStr && yearStr === q) {
        score = 70;
        matchTag = yearStr;
      } else if (castLower.includes(q)) {
        score = 65;
        matchTag = 'Cast';
      } else if (genresLower.includes(q)) {
        score = 60;
        matchTag = 'Genre';
      } else if (colLower.includes(q)) {
        score = 55;
        matchTag = 'Collection';
      } else if (folderLower.includes(q)) {
        score = 45;
        matchTag = 'Folder';
      } else if (item.overview.toLowerCase().includes(q) || (art?.overview || '').toLowerCase().includes(q)) {
        score = 30;
      }

      if (score > 0) {
        const stats = getSeriesWatchStats(item, progressMap);
        out.push({
          key: `item:${item.id}`,
          item,
          playFile: defaultPlayFile,
          episode: item.kind === 'series' ? item.seasons[0]?.episodes[0] : undefined,
          subtitle:
            item.kind === 'series'
              ? [
                  item.year || art?.year,
                  stats && stats.watchedCount > 0
                    ? `${stats.watchedCount}/${stats.totalCount} watched`
                    : `${item.episodeCount} eps`,
                  item.folderPath.split(' / ')[0],
                ]
                  .filter(Boolean)
                  .join(' · ')
              : [item.year || art?.year, formatDuration(item.durationSec), item.resolution]
                  .filter(Boolean)
                  .join(' · '),
          tag: matchTag,
          score,
        });
      }

      // Also match individual TV episodes by code (S01E01 / 1x01) or episode title
      if (item.kind === 'series') {
        let epMatchesForSeries = 0;
        for (const season of item.seasons) {
          for (const ep of season.episodes) {
            if (epMatchesForSeries >= 3) break;
            const code = `s${String(ep.seasonNumber).padStart(2, '0')}e${String(
              ep.episodeNumber
            ).padStart(2, '0')}`;
            const epArtTitle =
              art?.episodes?.[code.toUpperCase()]?.title ||
              art?.episodes?.[`${ep.seasonNumber}x${ep.episodeNumber}`]?.title ||
              ep.title;
            const epHay = `${code} ${ep.seasonNumber}x${ep.episodeNumber} ${epArtTitle} ${ep.title}`.toLowerCase();
            if (epHay.includes(q)) {
              epMatchesForSeries += 1;
              out.push({
                key: `ep:${ep.id}`,
                item,
                playFile: ep.file,
                episode: ep,
                subtitle: `${code.toUpperCase()} · ${epArtTitle}`,
                tag: 'Episode',
                score: epHay.startsWith(q) || code === q ? 95 : 58,
              });
            }
          }
        }
      }
    }

    return out.sort((a, b) => b.score - a.score).slice(0, 12);
  }, [query, items, artworkMap, progressMap, collectionNamesByItem, upNextEntries]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector(`[data-idx="${selectedIndex}"]`);
    if (activeEl instanceof HTMLElement) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length > 0) setSelectedIndex((i) => (i + 1) % results.length);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length > 0) setSelectedIndex((i) => (i - 1 + results.length) % results.length);
      return;
    }
    if (e.key === 'Enter' && results[selectedIndex]) {
      e.preventDefault();
      const picked = results[selectedIndex];
      if (e.shiftKey) {
        onClose();
        onPlay(picked.item, picked.playFile, picked.episode);
      } else {
        onClose();
        if (picked.episode) {
          onPlay(picked.item, picked.playFile, picked.episode);
        } else {
          onOpenDetails(picked.item);
        }
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-[55] bg-black/80 backdrop-blur-md flex items-start justify-center pt-[10vh] px-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick search library"
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-[#111114] border border-white/14 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search input header */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/10">
          <Search className="w-4 h-4 text-[#f2a93b] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search movies, series, episodes (S01E01), cast, genres, folders…"
            aria-label="Quick search"
            className="flex-1 bg-transparent text-sm sm:text-base text-[#f5f5f7] placeholder:text-[#71717a] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search query"
              className="p-1 text-[#9ca3af] hover:text-[#f5f5f7] cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-0.5 rounded bg-white/8 text-[11px] font-mono text-[#9ca3af] hover:text-[#f5f5f7] cursor-pointer"
          >
            Esc
          </button>
        </div>

        {/* Results list */}
        <div ref={listRef} className="max-h-[58vh] overflow-y-auto p-2">
          {!query.trim() && results.length > 0 && (
            <p className="px-3 pt-1.5 pb-1 text-[11px] font-medium text-[#9ca3af] uppercase tracking-wider">
              {upNextEntries.length > 0 ? 'Continue & Recently Added' : 'Recently Added'}
            </p>
          )}

          {results.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm text-[#f5f5f7] mb-1">No matches for “{query}”</p>
              <p className="text-xs text-[#9ca3af]">
                Try a title, episode code like S01E01, actor, genre, or folder name.
              </p>
            </div>
          ) : (
            <div className="space-y-0.5">
              {results.map((res, idx) => {
                const isSelected = idx === selectedIndex;
                const art = artworkMap[res.item.id];
                const epStill = res.episode
                  ? art?.episodes?.[
                      `S${String(res.episode.seasonNumber).padStart(2, '0')}E${String(
                        res.episode.episodeNumber
                      ).padStart(2, '0')}`
                    ]?.imageUrl ||
                    art?.episodes?.[`${res.episode.seasonNumber}x${res.episode.episodeNumber}`]
                      ?.imageUrl
                  : undefined;

                return (
                  <div
                    key={res.key}
                    data-idx={idx}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => {
                      onClose();
                      if (res.episode) {
                        onPlay(res.item, res.playFile, res.episode);
                      } else {
                        onOpenDetails(res.item);
                      }
                    }}
                    className={`flex items-center gap-3.5 px-3 py-2.5 rounded-xl cursor-pointer transition-colors ${
                      isSelected ? 'bg-white/10' : 'hover:bg-white/6'
                    }`}
                  >
                    <div className="w-14 h-9 rounded-md overflow-hidden bg-[#18181d] shrink-0">
                      <MediaArtwork
                        sessionId={sessionId}
                        fileId={res.playFile.id}
                        hasThumbnail={res.playFile.hasThumbnail}
                        title={res.item.title}
                        externalUrl={epStill || art?.backdropUrl || art?.posterUrl}
                        variant="compact"
                        className="w-full h-full"
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-display text-sm font-medium text-[#f5f5f7] truncate">
                          {res.item.title}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#9ca3af] shrink-0">
                          {res.tag === 'Folder' ? (
                            <Folder className="w-3 h-3" aria-hidden="true" />
                          ) : res.item.kind === 'series' ? (
                            <Tv className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <Film className="w-3 h-3" aria-hidden="true" />
                          )}
                          {res.tag}
                        </span>
                      </div>
                      <p className="text-xs text-[#9ca3af] truncate tabular-nums">
                        {res.subtitle}
                      </p>
                    </div>

                    <button
                      type="button"
                      aria-label={`Play ${res.item.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onClose();
                        onPlay(res.item, res.playFile, res.episode);
                      }}
                      className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#f2a93b] text-[#050505]'
                          : 'bg-white/8 text-[#f5f5f7] hover:bg-[#f2a93b] hover:text-[#050505]'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Keyboard hint footer */}
        <div className="px-4 py-2.5 border-t border-white/8 bg-[#0b0b0e] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9ca3af]">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded bg-white/8 font-mono text-[10px]">↑↓</kbd>
              Navigate
            </span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded bg-white/8 font-mono text-[10px]">
                <CornerDownLeft className="w-2.5 h-2.5 inline" aria-hidden="true" />
              </kbd>
              Open
            </span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded bg-white/8 font-mono text-[10px]">
                Shift+Enter
              </kbd>
              Play now
            </span>
          </div>
          <span className="font-mono text-[10px] text-[#71717a]">Press / anytime</span>
        </div>
      </div>
    </div>
  );
}
