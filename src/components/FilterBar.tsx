import { FolderUp, Search, SlidersHorizontal, X } from 'lucide-react';
import {
  COMPLEXITY_OPTIONS,
  LibraryFilters,
  MOOD_OPTIONS,
  PACE_OPTIONS,
} from '../types';
import { useState } from 'react';

interface FilterBarProps {
  filters: LibraryFilters;
  onChange: (next: LibraryFilters) => void;
  onReset: () => void;
  onOpenSource?: () => void;
  onOpenQuickSearch?: () => void;
  resultCount: number;
  totalCount: number;
  hideKindToggle?: boolean;
}

function SegmentedRow<T extends string>({
  label,
  value,
  options,
  onSelect,
}: {
  label: string;
  value: T | 'all';
  options: T[];
  onSelect: (v: T | 'all') => void;
}) {
  return (
    <div className="flex items-center gap-3 flex-wrap">
      <span className="text-xs text-[#9ca3af] w-20 shrink-0">{label}</span>
      <div className="flex items-center gap-1 flex-wrap">
        <button
          type="button"
          onClick={() => onSelect('all')}
          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            value === 'all'
              ? 'bg-[#f2a93b] text-[#050505]'
              : 'bg-white/5 text-[#b4b7bf] hover:bg-white/10 hover:text-[#f5f5f7]'
          }`}
        >
          Any
        </button>
        {options.map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => onSelect(opt)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              value === opt
                ? 'bg-[#f2a93b] text-[#050505]'
                : 'bg-white/5 text-[#b4b7bf] hover:bg-white/10 hover:text-[#f5f5f7]'
            }`}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
}

export function FilterBar({
  filters,
  onChange,
  onReset,
  onOpenSource,
  onOpenQuickSearch,
  resultCount,
  totalCount,
  hideKindToggle = false,
}: FilterBarProps) {
  const [showDimensions, setShowDimensions] = useState(
    filters.pace !== 'all' || filters.mood !== 'all' || filters.complexity !== 'all'
  );

  const activeFilterCount = [
    filters.pace !== 'all',
    filters.mood !== 'all',
    filters.complexity !== 'all',
    filters.status !== 'all',
    filters.resolution !== 'all',
    !hideKindToggle && filters.kind !== 'all',
    filters.query.trim().length > 0,
  ].filter(Boolean).length;

  return (
    <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 py-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-white/8">
        {/* Search + quick type toggle */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-[#9ca3af] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={filters.query}
              onChange={(e) => onChange({ ...filters, query: e.target.value })}
              placeholder="Search titles, folders, genres…"
              aria-label="Search library"
              className="w-full pl-10 pr-9 py-2 rounded-lg bg-[#111114] border border-white/10 text-sm text-[#f5f5f7] placeholder:text-[#71717a] focus:border-[#f2a93b] focus:outline-none transition-colors"
            />
            {filters.query ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => onChange({ ...filters, query: '' })}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9ca3af] hover:text-[#f5f5f7] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : onOpenQuickSearch ? (
              <button
                type="button"
                onClick={onOpenQuickSearch}
                title="Open Quick Search (/)"
                className="absolute right-2 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-white/8 hover:bg-white/15 font-mono text-[10px] text-[#9ca3af] hover:text-[#f5f5f7] cursor-pointer transition-colors"
              >
                /
              </button>
            ) : null}
          </div>

          {!hideKindToggle && (
            <div className="inline-flex items-center p-1 rounded-lg bg-[#111114] border border-white/8 self-start">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'movie', label: 'Movies' },
                  { id: 'series', label: 'Series' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ ...filters, kind: opt.id })}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filters.kind === opt.id
                      ? 'bg-white/14 text-[#f5f5f7]'
                      : 'text-[#9ca3af] hover:text-[#f5f5f7]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Dimensions toggle, open source, status, sort */}
        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenSource && (
            <button
              type="button"
              onClick={onOpenSource}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#111114] border border-white/10 text-[#b4b7bf] hover:text-[#f5f5f7] hover:border-white/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderUp className="w-3.5 h-3.5 text-[#f2a93b]" aria-hidden="true" />
              Open / Join
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowDimensions((prev) => !prev)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showDimensions ||
              filters.pace !== 'all' ||
              filters.mood !== 'all' ||
              filters.complexity !== 'all'
                ? 'bg-[#f2a93b]/15 border-[#f2a93b]/40 text-[#f2a93b]'
                : 'bg-[#111114] border-white/10 text-[#b4b7bf] hover:text-[#f5f5f7]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            Dimensions
          </button>

          <select
            aria-label="Filter by watch status"
            value={filters.status}
            onChange={(e) =>
              onChange({
                ...filters,
                status: e.target.value as LibraryFilters['status'],
              })
            }
            className="px-3 py-2 rounded-lg bg-[#111114] border border-white/10 text-xs text-[#f5f5f7] cursor-pointer"
          >
            <option value="all">All statuses</option>
            <option value="in-progress">In progress</option>
            <option value="unwatched">Unwatched</option>
            <option value="completed">Watched</option>
          </select>

          <select
            aria-label="Filter by resolution"
            value={filters.resolution}
            onChange={(e) =>
              onChange({
                ...filters,
                resolution: e.target.value as LibraryFilters['resolution'],
              })
            }
            className="px-3 py-2 rounded-lg bg-[#111114] border border-white/10 text-xs text-[#f5f5f7] cursor-pointer"
          >
            <option value="all">Any quality</option>
            <option value="4K">4K UHD</option>
            <option value="1080p">1080p HD</option>
            <option value="720p">720p</option>
          </select>

          <select
            aria-label="Sort library"
            value={filters.sort}
            onChange={(e) =>
              onChange({
                ...filters,
                sort: e.target.value as LibraryFilters['sort'],
              })
            }
            className="px-3 py-2 rounded-lg bg-[#111114] border border-white/10 text-xs text-[#f5f5f7] cursor-pointer"
          >
            <option value="recent">Recently updated</option>
            <option value="title">Title A–Z</option>
            <option value="year">Release year</option>
            <option value="duration">Longest</option>
          </select>
        </div>
      </div>

      {/* Expandable Dimensions drawer (Pace / Mood / Complexity) */}
      {showDimensions && (
        <div className="py-4 border-b border-white/8 space-y-3 bg-[#0c0c0f]/70 -mx-5 sm:-mx-8 lg:-mx-12 px-5 sm:px-8 lg:px-12">
          <SegmentedRow
            label="Pace"
            value={filters.pace}
            options={PACE_OPTIONS}
            onSelect={(pace) => onChange({ ...filters, pace })}
          />
          <SegmentedRow
            label="Mood"
            value={filters.mood}
            options={MOOD_OPTIONS}
            onSelect={(mood) => onChange({ ...filters, mood })}
          />
          <SegmentedRow
            label="Complexity"
            value={filters.complexity}
            options={COMPLEXITY_OPTIONS}
            onSelect={(complexity) => onChange({ ...filters, complexity })}
          />
        </div>
      )}

      {/* Quiet result count & reset */}
      <div className="pt-3 flex items-center justify-between text-xs text-[#9ca3af]">
        <span className="tabular-nums">
          {resultCount === totalCount
            ? `${totalCount} title${totalCount === 1 ? '' : 's'} in your library`
            : `Showing ${resultCount} of ${totalCount} titles`}
        </span>
        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={onReset}
            className="text-[#f2a93b] hover:text-[#f5b95b] font-medium transition-colors cursor-pointer"
          >
            Reset filters
          </button>
        )}
      </div>
    </div>
  );
}
