import { useState } from 'react';
import { FolderPlus, Plus, Trash2, X } from 'lucide-react';
import { ArtworkMetadata, Collection, LibraryItem, WatchProgress } from '../types';
import { MediaCard } from './MediaCard';
import { getItemWatchStatus, getSeriesWatchStats } from '../services/parser';

interface CollectionsViewProps {
  sessionId: string | null;
  collections: Collection[];
  items: LibraryItem[];
  artworkMap?: Record<string, ArtworkMetadata>;
  progressMap: Record<string, WatchProgress>;
  onCreateCollection: (name: string, description: string) => void;
  onDeleteCollection: (id: string) => void;
  onRemoveItemFromCollection: (collectionId: string, itemId: string) => void;
  onOpenDetails: (item: LibraryItem) => void;
  onQuickPlay: (item: LibraryItem) => void;
}

export function CollectionsView({
  sessionId,
  collections,
  items,
  artworkMap = {},
  progressMap,
  onCreateCollection,
  onDeleteCollection,
  onRemoveItemFromCollection,
  onOpenDetails,
  onQuickPlay,
}: CollectionsViewProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const itemsById = new Map<string, LibraryItem>();
  items.forEach((it) => itemsById.set(it.id, it));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreateCollection(trimmed, description.trim());
    setName('');
    setDescription('');
    setIsCreating(false);
  };

  return (
    <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 pt-28 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-white/8 mb-8">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#f5f5f7]">
            Collections
          </h1>
          <p className="text-sm text-[#9ca3af] mt-1.5">
            Group films and series into custom shelves saved locally in this browser.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsCreating((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-xs font-semibold transition-colors cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          New Collection
        </button>
      </div>

      {isCreating && (
        <form
          onSubmit={handleSubmit}
          className="mb-10 p-5 rounded-xl bg-[#111114] border border-white/10 max-w-xl space-y-4"
        >
          <div>
            <label htmlFor="col-name" className="block text-xs text-[#9ca3af] mb-1.5">
              Collection name
            </label>
            <input
              id="col-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Late Night Sci-Fi, Rainy Sunday Classics…"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#050505] border border-white/12 text-sm text-[#f5f5f7] placeholder:text-[#71717a] focus:border-[#f2a93b] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="col-desc" className="block text-xs text-[#9ca3af] mb-1.5">
              Description (optional)
            </label>
            <input
              id="col-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="A short note about this shelf"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#050505] border border-white/12 text-sm text-[#f5f5f7] placeholder:text-[#71717a] focus:border-[#f2a93b] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-3">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-xs font-semibold cursor-pointer"
            >
              Create Collection
            </button>
            <button
              type="button"
              onClick={() => setIsCreating(false)}
              className="px-4 py-2 rounded-lg bg-white/8 hover:bg-white/14 text-[#f5f5f7] text-xs font-medium cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {collections.length === 0 ? (
        <div className="py-20 text-center rounded-2xl bg-[#111114]/70 border border-white/8 px-6">
          <FolderPlus className="w-8 h-8 text-[#f2a93b]/80 mx-auto mb-4" aria-hidden="true" />
          <h2 className="font-display text-xl font-semibold text-[#f5f5f7] mb-2">
            No collections yet
          </h2>
          <p className="text-sm text-[#9ca3af] max-w-md mx-auto mb-6">
            Create a collection above, then add any movie or series directly from its detail sheet.
          </p>
          <button
            type="button"
            onClick={() => setIsCreating(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white/10 hover:bg-white/16 text-sm font-medium text-[#f5f5f7] cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Create your first collection
          </button>
        </div>
      ) : (
        <div className="space-y-12">
          {collections.map((col) => {
            const colItems = col.itemIds
              .map((id) => itemsById.get(id))
              .filter((it): it is LibraryItem => Boolean(it));

            return (
              <section key={col.id} className="pb-8 border-b border-white/8 last:border-b-0">
                <div className="flex items-start justify-between gap-4 mb-5">
                  <div>
                    <h2 className="font-display text-2xl font-semibold text-[#f5f5f7]">
                      {col.name}
                    </h2>
                    <p className="text-xs text-[#9ca3af] mt-1 tabular-nums">
                      {col.description ? `${col.description} · ` : ''}
                      {colItems.length} title{colItems.length === 1 ? '' : 's'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteCollection(col.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs text-[#9ca3af] hover:text-rose-400 hover:bg-white/6 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Delete
                  </button>
                </div>

                {colItems.length === 0 ? (
                  <p className="text-sm text-[#71717a] py-6">
                    Open any title in your library and choose “Add to collection” to populate this shelf.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-5">
                    {colItems.map((item) => (
                      <div key={item.id} className="relative group/colitem">
                        <MediaCard
                          sessionId={sessionId}
                          item={item}
                          fileId={item.primaryFileId}
                          hasThumbnail={
                            item.kind === 'movie'
                              ? item.file.hasThumbnail
                              : item.seasons[0]?.episodes[0]?.file.hasThumbnail ?? false
                          }
                          posterUrl={artworkMap[item.id]?.posterUrl}
                          aspect="poster"
                          progress={
                            item.kind === 'movie' ? progressMap[item.file.id] : undefined
                          }
                          completed={getItemWatchStatus(item, progressMap) === 'completed'}
                          seriesProgress={getSeriesWatchStats(item, progressMap)}
                          onClick={() => onOpenDetails(item)}
                          onQuickPlay={() => onQuickPlay(item)}
                        />
                        <button
                          type="button"
                          title="Remove from collection"
                          onClick={() => onRemoveItemFromCollection(col.id, item.id)}
                          className="absolute top-2.5 left-2.5 w-7 h-7 rounded-full bg-black/75 text-[#f5f5f7] hover:text-rose-400 flex items-center justify-center opacity-0 group-hover/colitem:opacity-100 transition-opacity cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
