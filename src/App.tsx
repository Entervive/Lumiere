import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { FolderPlus, RefreshCw } from 'lucide-react';
import {
  ActiveWatchRoom,
  ArtworkMetadata,
  Collection,
  ConnectedFolder,
  CustomPlaybackSource,
  DEFAULT_FILTERS,
  ItemUserMeta,
  LibraryEpisode,
  LibraryFilters,
  LibraryItem,
  MediaFile,
  NavTab,
  PlayerEnhancements,
  PlayerSettings,
  RoomMediaInfo,
  SyncSummary,
  WatchProgress,
} from './types';
import { clearCachedToken, googleSignIn, initAuth, logout } from './services/auth';
import { storage } from './services/storage';
import { lookupArtworkMetadata } from './services/metadata';
import {
  AuthExpiredError,
  createMediaSession,
  revokeMediaSession,
  syncDriveLibrary,
} from './services/drive';
import {
  createWatchRoom,
  fetchWatchRoom,
  PublicRoomResponse,
} from './services/rooms';
import {
  buildLibraryItems,
  computeUpNext,
  filterAndSortItems,
  formatDuration,
  getItemWatchStatus,
} from './services/parser';
import { SignedOutLanding } from './components/SignedOutLanding';
import { TopBar } from './components/TopBar';
import { SpotlightHero } from './components/SpotlightHero';
import { MediaRow } from './components/MediaRow';
import { MediaCard } from './components/MediaCard';
import { FilterBar } from './components/FilterBar';
import { CollectionsView } from './components/CollectionsView';
import { FoldersView } from './components/FoldersView';
import { DetailModal } from './components/DetailModal';
import { CinemaPlayer } from './components/CinemaPlayer';
import { OpenSourceModal } from './components/OpenSourceModal';
import { GuestJoinView } from './components/GuestJoinView';
import { Toast, ToastMessage } from './components/Toast';

const EMPTY_REEL_ART = '/src/assets/images/library_empty_reel_1797840438798.jpg';

interface ActivePlayback {
  item?: LibraryItem;
  file?: MediaFile;
  episode?: LibraryEpisode;
  customSource?: CustomPlaybackSource;
  initialRoom?: ActiveWatchRoom;
  initialRoomMedia?: RoomMediaInfo;
}

function getRoomCodeFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('room');
    if (!raw) return null;
    const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return cleaned.length === 6 ? cleaned : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('library');
  const [folders, setFolders] = useState<ConnectedFolder[]>(() => storage.getFolders());
  const [files, setFiles] = useState<MediaFile[]>(() => storage.getFiles());
  const [progressMap, setProgressMap] = useState<Record<string, WatchProgress>>(() =>
    storage.getProgressMap()
  );
  const [userMetaMap, setUserMetaMap] = useState<Record<string, ItemUserMeta>>(() =>
    storage.getUserMetaMap()
  );
  const [collections, setCollections] = useState<Collection[]>(() =>
    storage.getCollections()
  );
  const [settings, setSettings] = useState<PlayerSettings>(() => storage.getSettings());
  const [enhancements, setEnhancements] = useState<PlayerEnhancements>(() =>
    storage.getEnhancements()
  );
  const [syncSummary, setSyncSummary] = useState<SyncSummary | null>(() =>
    storage.getSyncSummary()
  );
  const [artworkMap, setArtworkMap] = useState<Record<string, ArtworkMetadata>>(() =>
    storage.getArtworkMap()
  );
  const artworkInFlightRef = useRef<Set<string>>(new Set());

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncProgressText, setSyncProgressText] = useState('');
  const [syncFoundCount, setSyncFoundCount] = useState(0);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [emptyArtFailed, setEmptyArtFailed] = useState(false);

  const [filters, setFilters] = useState<LibraryFilters>(DEFAULT_FILTERS);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [activePlayback, setActivePlayback] = useState<ActivePlayback | null>(null);
  const [showOpenSource, setShowOpenSource] = useState(false);
  const [openSourceTab, setOpenSourceTab] = useState<'local' | 'url' | 'room'>('local');
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Watch Together guest invite link flow (?room=XXXXXX)
  const [pendingRoomCode, setPendingRoomCode] = useState<string | null>(() =>
    getRoomCodeFromUrl()
  );
  const [pendingRoomData, setPendingRoomData] = useState<PublicRoomResponse | null>(null);
  const [isLoadingRoom, setIsLoadingRoom] = useState(false);
  const [roomLookupError, setRoomLookupError] = useState<string | null>(null);

  const sessionIdRef = useRef<string | null>(null);
  sessionIdRef.current = sessionId;

  const showToast = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'info') => {
      setToast({ id: Date.now() + Math.random(), text, tone });
    },
    []
  );

  const handleAuthExpired = useCallback(() => {
    clearCachedToken();
    void revokeMediaSession(sessionIdRef.current);
    setSessionId(null);
    setAccessToken(null);
    setActivePlayback(null);
    setNeedsAuth(true);
    setAuthNotice('Your Google Drive session expired. Please sign in again to keep streaming.');
  }, []);

  const ensureMediaSession = useCallback(
    async (token: string): Promise<string | null> => {
      try {
        const sid = await createMediaSession(token);
        setSessionId(sid);
        return sid;
      } catch (err) {
        if (err instanceof AuthExpiredError) {
          handleAuthExpired();
          return null;
        }
        showToast('Could not start the cloud streaming session. Please try again.', 'error');
        return null;
      }
    },
    [handleAuthExpired, showToast]
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setAccessToken(token);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  // Load Watch Together room metadata when joining via ?room=CODE
  useEffect(() => {
    if (!pendingRoomCode) {
      setPendingRoomData(null);
      setRoomLookupError(null);
      return;
    }
    let cancelled = false;
    setIsLoadingRoom(true);
    setRoomLookupError(null);
    fetchWatchRoom(pendingRoomCode)
      .then((data) => {
        if (!cancelled) setPendingRoomData(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setPendingRoomData(null);
          setRoomLookupError(
            err instanceof Error ? err.message : 'Room not found or expired.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingRoom(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pendingRoomCode]);

  const runSync = useCallback(
    async (token: string, targetFolders: ConnectedFolder[], switchToLibrary = false) => {
      if (targetFolders.length === 0) return;
      setIsSyncing(true);
      setSyncError(null);
      setSyncProgressText('Connecting to Google Drive…');
      setSyncFoundCount(0);

      try {
        const { files: nextFiles, summary, updatedFolders } = await syncDriveLibrary(
          token,
          targetFolders,
          storage.getFiles(),
          (msg, count) => {
            setSyncProgressText(msg);
            setSyncFoundCount(count);
          }
        );

        setFiles(nextFiles);
        setFolders(updatedFolders);
        setSyncSummary(summary);
        storage.saveFiles(nextFiles);
        storage.saveFolders(updatedFolders);
        storage.saveSyncSummary(summary);

        if (switchToLibrary) setActiveTab('library');
        showToast(
          `Synced ${summary.totalVideos} video${summary.totalVideos === 1 ? '' : 's'} from Google Drive.`,
          'success'
        );
      } catch (err) {
        if (err instanceof AuthExpiredError) {
          handleAuthExpired();
          return;
        }
        const msg =
          err instanceof Error ? err.message : 'Unable to sync folders from Google Drive.';
        setSyncError(msg);
        showToast(msg, 'error');
      } finally {
        setIsSyncing(false);
        setSyncProgressText('');
      }
    },
    [handleAuthExpired, showToast]
  );

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setAccessToken(result.accessToken);
      setNeedsAuth(false);
      await ensureMediaSession(result.accessToken);

      const savedFolders = storage.getFolders();
      if (savedFolders.length === 0) {
        setActiveTab('folders');
      } else {
        setActiveTab('library');
        void runSync(result.accessToken, savedFolders);
      }
    } catch (err) {
      console.error('Sign-in failed:', err);
      setAuthNotice(
        'Sign-in was cancelled or blocked. Please allow pop-ups and try again.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await revokeMediaSession(sessionIdRef.current);
    await logout();
    setSessionId(null);
    setAccessToken(null);
    setUser(null);
    setActivePlayback(null);
    setSelectedItemId(null);
    setNeedsAuth(true);
    setAuthNotice(null);
  };

  const handleSaveAndSyncFolders = async (nextFolders: ConnectedFolder[]) => {
    setFolders(nextFolders);
    storage.saveFolders(nextFolders);
    if (!accessToken) {
      handleAuthExpired();
      return;
    }
    await runSync(accessToken, nextFolders, true);
  };

  const handleSyncNow = () => {
    if (!accessToken) {
      handleAuthExpired();
      return;
    }
    if (folders.length === 0) {
      setActiveTab('folders');
      return;
    }
    void runSync(accessToken, folders);
  };

  const libraryItems = useMemo(
    () => buildLibraryItems(files, userMetaMap),
    [files, userMetaMap]
  );

  const artworkMapRef = useRef<Record<string, ArtworkMetadata>>(artworkMap);
  artworkMapRef.current = artworkMap;

  // Enrich library titles in the background with official posters, backdrops, synopses, and cast
  useEffect(() => {
    if (libraryItems.length === 0) return;

    const now = Date.now();
    const RETRY_MISS_MS = 60 * 60 * 1000; // Retry misses after 1 hour
    const REFRESH_FOUND_MS = 14 * 24 * 60 * 60 * 1000; // Refresh found entries after 14 days

    const toFetch = libraryItems.filter((item) => {
      if (artworkInFlightRef.current.has(item.id)) return false;
      const existing = artworkMapRef.current[item.id];
      if (!existing) return true;
      // Never overwrite a manual IMDb selection automatically
      if (existing.manualMatch) return false;
      const age = now - existing.fetchedAt;
      // Backfill episode stills & IMDb IDs for cached entries created before this upgrade
      if (item.kind === 'series' && !existing.episodes && existing.found && age > 30 * 1000) {
        return true;
      }
      if (!existing.imdbId && existing.found && age > 60 * 1000) {
        return true;
      }
      if (existing.found && existing.posterUrl) return age > REFRESH_FOUND_MS;
      return age > RETRY_MISS_MS;
    });

    if (toFetch.length === 0) return;

    let cancelled = false;
    const queue = [...toFetch];
    const concurrency = 3;

    const worker = async () => {
      while (!cancelled && queue.length > 0) {
        const nextItem = queue.shift();
        if (!nextItem) break;
        if (artworkInFlightRef.current.has(nextItem.id)) continue;
        artworkInFlightRef.current.add(nextItem.id);
        try {
          const result = await lookupArtworkMetadata(
            nextItem.title,
            nextItem.kind,
            nextItem.year
          );
          if (!cancelled) {
            setArtworkMap((prev) => {
              const updated = { ...prev, [nextItem.id]: result };
              storage.saveArtworkMap(updated);
              return updated;
            });
          }
        } finally {
          artworkInFlightRef.current.delete(nextItem.id);
        }
      }
    };

    for (let i = 0; i < Math.min(concurrency, queue.length); i += 1) {
      void worker();
    }

    return () => {
      cancelled = true;
    };
  }, [libraryItems]);

  const selectedItem = useMemo(
    () => libraryItems.find((i) => i.id === selectedItemId) || null,
    [libraryItems, selectedItemId]
  );

  const upNextEntries = useMemo(
    () => computeUpNext(libraryItems, progressMap),
    [libraryItems, progressMap]
  );

  const movieItems = useMemo(
    () => libraryItems.filter((i) => i.kind === 'movie'),
    [libraryItems]
  );
  const seriesItems = useMemo(
    () => libraryItems.filter((i) => i.kind === 'series'),
    [libraryItems]
  );

  const filteredItems = useMemo(() => {
    const effectiveFilters: LibraryFilters =
      activeTab === 'movies'
        ? { ...filters, kind: 'movie' }
        : activeTab === 'series'
        ? { ...filters, kind: 'series' }
        : filters;
    return filterAndSortItems(libraryItems, effectiveFilters, progressMap);
  }, [libraryItems, filters, activeTab, progressMap]);

  const hasActiveFilters = useMemo(
    () =>
      filters.query.trim().length > 0 ||
      filters.kind !== 'all' ||
      filters.pace !== 'all' ||
      filters.mood !== 'all' ||
      filters.complexity !== 'all' ||
      filters.status !== 'all' ||
      filters.resolution !== 'all',
    [filters]
  );

  const spotlightData = useMemo(() => {
    if (upNextEntries.length > 0) {
      const top = upNextEntries[0];
      return {
        item: top.item,
        file: top.file,
        episode: top.episode,
        progress: top.progress,
      };
    }
    if (libraryItems.length > 0) {
      const first = libraryItems[0];
      if (first.kind === 'movie') {
        return { item: first, file: first.file };
      }
      const firstEp = first.seasons[0]?.episodes[0];
      if (firstEp) {
        return { item: first, file: firstEp.file, episode: firstEp };
      }
    }
    return null;
  }, [upNextEntries, libraryItems]);

  const handleSaveProgress = useCallback(
    (fileId: string, positionSec: number, durationSec: number, completed: boolean) => {
      setProgressMap((prev) => {
        const next: Record<string, WatchProgress> = {
          ...prev,
          [fileId]: {
            fileId,
            positionSec,
            durationSec,
            updatedAt: Date.now(),
            completed,
          },
        };
        storage.saveProgressMap(next);
        return next;
      });
    },
    []
  );

  const handleToggleWatched = useCallback(
    (fileId: string, durationSec: number, completed: boolean) => {
      setProgressMap((prev) => {
        const next = { ...prev };
        if (completed) {
          next[fileId] = {
            fileId,
            positionSec: durationSec || 1,
            durationSec: durationSec || 1,
            updatedAt: Date.now(),
            completed: true,
          };
        } else {
          delete next[fileId];
        }
        storage.saveProgressMap(next);
        return next;
      });
      showToast(completed ? 'Marked as watched.' : 'Marked as unwatched.', 'success');
    },
    [showToast]
  );

  const handleSaveUserMeta = useCallback(
    (itemId: string, meta: ItemUserMeta) => {
      setUserMetaMap((prev) => {
        const next = { ...prev, [itemId]: meta };
        storage.saveUserMetaMap(next);
        return next;
      });
      showToast('Details updated locally.', 'success');
    },
    [showToast]
  );

  const handleSaveArtwork = useCallback(
    (itemId: string, artwork: ArtworkMetadata) => {
      setArtworkMap((prev) => {
        const next = { ...prev, [itemId]: artwork };
        storage.saveArtworkMap(next);
        return next;
      });
      showToast(
        artwork.matchedTitle
          ? `Matched poster from IMDb: ${artwork.matchedTitle}.`
          : 'Poster updated from IMDb.',
        'success'
      );
    },
    [showToast]
  );

  const handleCreateCollection = useCallback(
    (name: string, description: string) => {
      const col: Collection = {
        id: `col-${Date.now()}`,
        name,
        description,
        itemIds: [],
        createdAt: Date.now(),
      };
      setCollections((prev) => {
        const next = [col, ...prev];
        storage.saveCollections(next);
        return next;
      });
      showToast(`Created “${name}”.`, 'success');
    },
    [showToast]
  );

  const handleDeleteCollection = useCallback(
    (id: string) => {
      setCollections((prev) => {
        const next = prev.filter((c) => c.id !== id);
        storage.saveCollections(next);
        return next;
      });
      showToast('Collection deleted.', 'info');
    },
    [showToast]
  );

  const handleToggleItemInCollection = useCallback(
    (collectionId: string, itemId: string) => {
      setCollections((prev) => {
        const next = prev.map((c) => {
          if (c.id !== collectionId) return c;
          const exists = c.itemIds.includes(itemId);
          return {
            ...c,
            itemIds: exists
              ? c.itemIds.filter((x) => x !== itemId)
              : [...c.itemIds, itemId],
          };
        });
        storage.saveCollections(next);
        return next;
      });
    },
    []
  );

  const handleRemoveItemFromCollection = useCallback(
    (collectionId: string, itemId: string) => {
      setCollections((prev) => {
        const next = prev.map((c) =>
          c.id === collectionId
            ? { ...c, itemIds: c.itemIds.filter((x) => x !== itemId) }
            : c
        );
        storage.saveCollections(next);
        return next;
      });
    },
    []
  );

  const handleUpdateSettings = useCallback((next: PlayerSettings) => {
    setSettings(next);
    storage.saveSettings(next);
  }, []);

  const handleUpdateEnhancements = useCallback((next: PlayerEnhancements) => {
    setEnhancements(next);
    storage.saveEnhancements(next);
  }, []);

  const handleClearHistory = useCallback(() => {
    storage.clearWatchHistory();
    setProgressMap({});
    showToast('Local watch history cleared.', 'info');
  }, [showToast]);

  const startPlayback = useCallback(
    async (item: LibraryItem, file: MediaFile, episode?: LibraryEpisode) => {
      let sid = sessionIdRef.current;
      if (!sid && accessToken) {
        sid = await ensureMediaSession(accessToken);
      }
      if (!sid) {
        handleAuthExpired();
        return;
      }
      setSelectedItemId(null);
      setActivePlayback({ item, file, episode });
    },
    [accessToken, ensureMediaSession, handleAuthExpired]
  );

  const handleHostWatchTogether = useCallback(
    async (item: LibraryItem, file: MediaFile, episode?: LibraryEpisode) => {
      let sid = sessionIdRef.current;
      if (!sid && accessToken) {
        sid = await ensureMediaSession(accessToken);
      }
      if (!sid) {
        handleAuthExpired();
        return;
      }
      const hostName = user?.displayName || user?.email?.split('@')[0] || 'Host';
      const prog = progressMap[file.id];
      const startPos = prog && prog.positionSec >= 10 && !prog.completed ? prog.positionSec : 0;
      try {
        const created = await createWatchRoom({
          hostName,
          hostSessionId: sid,
          initialPositionSec: startPos,
          isPlaying: true,
          media: {
            sourceKind: 'drive',
            title: item.title,
            subtitleLabel: episode
              ? `S${String(episode.seasonNumber).padStart(2, '0')}E${String(
                  episode.episodeNumber
                ).padStart(2, '0')} · ${episode.title}`
              : file.name,
            fileId: file.id,
            mimeType: file.mimeType,
            durationSec: file.durationMs > 0 ? file.durationMs / 1000 : 0,
            hasThumbnail: file.hasThumbnail,
            subtitles: file.subtitles,
          },
        });
        setSelectedItemId(null);
        setActivePlayback({
          item,
          file,
          episode,
          initialRoom: {
            roomId: created.roomId,
            hostSecret: created.hostSecret,
            isHost: true,
            hostName: created.hostName,
            displayName: created.hostName,
            clientId: storage.getOrCreateClientId(),
          },
          initialRoomMedia: created.media,
        });
        showToast(`Watch Together room ${created.roomId} is live.`, 'success');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Unable to start Watch Together room.',
          'error'
        );
      }
    },
    [accessToken, ensureMediaSession, handleAuthExpired, progressMap, showToast, user]
  );

  const handlePlayCustomSource = useCallback((source: CustomPlaybackSource) => {
    setShowOpenSource(false);
    setSelectedItemId(null);
    setActivePlayback({ customSource: source });
  }, []);

  const handleEnterRoomCode = useCallback((code: string) => {
    setShowOpenSource(false);
    setPendingRoomCode(code);
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('room', code);
      window.history.replaceState({}, '', nextUrl.toString());
    } catch {
      // ignore
    }
  }, []);

  const handleExitPendingRoom = useCallback(() => {
    setPendingRoomCode(null);
    setPendingRoomData(null);
    setRoomLookupError(null);
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete('room');
      window.history.replaceState({}, '', nextUrl.toString());
    } catch {
      // ignore
    }
  }, []);

  const handleJoinGuestRoom = useCallback(
    (displayName: string) => {
      if (!pendingRoomData) return;
      storage.saveGuestName(displayName);
      setActivePlayback({
        initialRoom: {
          roomId: pendingRoomData.roomId,
          isHost: false,
          hostName: pendingRoomData.hostName,
          displayName,
          clientId: storage.getOrCreateClientId(),
        },
        initialRoomMedia: pendingRoomData.media,
      });
      setPendingRoomCode(null);
    },
    [pendingRoomData]
  );

  const handleClosePlayer = useCallback(() => {
    setActivePlayback((prev) => {
      if (prev?.customSource?.sourceKind === 'local') {
        URL.revokeObjectURL(prev.customSource.url);
      }
      if (prev?.customSource?.localSubtitleUrl) {
        URL.revokeObjectURL(prev.customSource.localSubtitleUrl);
      }
      return null;
    });
  }, []);

  const quickPlayItem = useCallback(
    (item: LibraryItem) => {
      if (item.kind === 'movie') {
        void startPlayback(item, item.file);
        return;
      }
      const eps = item.seasons.flatMap((s) => s.episodes);
      const inProg = eps.find((ep) => {
        const p = progressMap[ep.id];
        return p && p.positionSec >= 10 && !p.completed;
      });
      const firstUnwatched = eps.find((ep) => !progressMap[ep.id]?.completed);
      const picked = inProg || firstUnwatched || eps[0];
      if (picked) void startPlayback(item, picked.file, picked);
    },
    [progressMap, startPlayback]
  );

  const renderPlayerAndOverlays = () => (
    <>
      {showOpenSource && (
        <OpenSourceModal
          initialTab={openSourceTab}
          onClose={() => setShowOpenSource(false)}
          onPlayCustom={handlePlayCustomSource}
          onJoinRoomCode={handleEnterRoomCode}
        />
      )}
      {activePlayback && (
        <CinemaPlayer
          sessionId={sessionId}
          item={activePlayback.item}
          file={activePlayback.file}
          episode={activePlayback.episode}
          customSource={activePlayback.customSource}
          initialProgress={
            activePlayback.file ? progressMap[activePlayback.file.id] : undefined
          }
          settings={settings}
          enhancements={enhancements}
          onUpdateEnhancements={handleUpdateEnhancements}
          hostDisplayName={
            user?.displayName || user?.email?.split('@')[0] || storage.getGuestName() || 'Host'
          }
          initialRoom={activePlayback.initialRoom}
          initialRoomMedia={activePlayback.initialRoomMedia}
          onSaveProgress={handleSaveProgress}
          onPlayEpisode={(item, ep) =>
            setActivePlayback((prev) => ({
              ...prev,
              item,
              file: ep.file,
              episode: ep,
            }))
          }
          onRoomEnded={(reason) => {
            if (reason) showToast(reason, 'info');
            handleExitPendingRoom();
          }}
          onClose={handleClosePlayer}
          onSessionExpired={handleAuthExpired}
        />
      )}
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );

  // Guest Watch Together invite view (?room=CODE) works without Google sign-in
  if (pendingRoomCode && !activePlayback) {
    return (
      <>
        <GuestJoinView
          room={pendingRoomData}
          isLoading={isLoadingRoom}
          error={roomLookupError}
          defaultName={
            storage.getGuestName() || user?.displayName || ''
          }
          onJoin={handleJoinGuestRoom}
          onBack={handleExitPendingRoom}
        />
        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  // If guest is actively watching a Watch Together room while signed out
  if (needsAuth && activePlayback) {
    return <div className="min-h-screen bg-[#050505]">{renderPlayerAndOverlays()}</div>;
  }

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-[#050505] flex flex-col items-center justify-center gap-4 text-[#f5f5f7]">
        <div className="w-9 h-9 rounded-full border-2 border-white/15 border-t-[#f2a93b] animate-spin" />
        <p className="font-display text-sm text-[#9ca3af]">Opening Lumaire…</p>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <>
        <SignedOutLanding
          onSignIn={handleLogin}
          onOpenSource={(tab = 'local') => {
            setOpenSourceTab(tab);
            setShowOpenSource(true);
          }}
          isSigningIn={isLoggingIn}
          notice={authNotice}
        />
        {renderPlayerAndOverlays()}
      </>
    );
  }

  const renderEmptyLibrary = () => (
    <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 pt-28 pb-20">
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0b0b0d] min-h-[460px] flex items-center">
        {!emptyArtFailed && (
          <img
            src={EMPTY_REEL_ART}
            alt="Cinema camera lens element illuminated softly in dark studio"
            referrerPolicy="no-referrer"
            onError={() => setEmptyArtFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-right opacity-55"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#050505] via-[#050505]/85 to-transparent" />
        <div className="relative z-10 max-w-xl p-8 sm:p-12 lg:p-16">
          <p className="text-xs font-medium text-[#f2a93b] mb-3">
            {folders.length === 0 ? 'Get started' : 'No videos found'}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#f5f5f7] leading-tight mb-4">
            {folders.length === 0
              ? 'Choose your Google Drive video folders.'
              : 'Your selected folders don’t contain supported videos yet.'}
          </h1>
          <p className="text-sm sm:text-base text-[#b4b7bf] leading-relaxed mb-7">
            {folders.length === 0
              ? 'Pick movie or TV folders (or scan all videos) to automatically group titles, attach sidecar subtitles, and start streaming directly.'
              : 'Upload MP4, WebM, MOV, or MKV files to your synced folders, or select different folders in Drive.'}
          </p>
          {syncError && (
            <p className="text-sm text-rose-300 mb-5">{syncError}</p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setActiveTab('folders')}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-sm font-semibold transition-colors cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" aria-hidden="true" />
              {folders.length === 0 ? 'Select Drive folders' : 'Manage folders'}
            </button>
            <button
              type="button"
              onClick={() => setShowOpenSource(true)}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-white/10 hover:bg-white/16 text-[#f5f5f7] text-sm font-medium transition-colors cursor-pointer"
            >
              Open file or join room
            </button>
            {folders.length > 0 && (
              <button
                type="button"
                onClick={handleSyncNow}
                disabled={isSyncing}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-white/10 hover:bg-white/16 text-[#f5f5f7] text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Re-sync Drive
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  const renderSkeletonLibrary = () => (
    <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 pt-28 pb-20 space-y-10">
      <div className="h-[380px] rounded-2xl lumaire-skeleton" />
      <div className="space-y-4">
        <div className="h-6 w-48 rounded lumaire-skeleton" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-2.5">
              <div className="aspect-video rounded-xl lumaire-skeleton" />
              <div className="h-4 w-3/4 rounded lumaire-skeleton" />
              <div className="h-3 w-1/2 rounded lumaire-skeleton" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#050505] text-[#f5f5f7]">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onSync={handleSyncNow}
        isSyncing={isSyncing}
        hasFolders={folders.length > 0}
      />

      {activeTab === 'folders' && (
        <FoldersView
          accessToken={accessToken}
          userEmail={user?.email}
          userName={user?.displayName}
          connectedFolders={folders}
          syncSummary={syncSummary}
          isSyncing={isSyncing}
          syncProgressText={syncProgressText}
          syncFoundCount={syncFoundCount}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onSaveAndSyncFolders={handleSaveAndSyncFolders}
          onSyncNow={handleSyncNow}
          onClearHistory={handleClearHistory}
          onSignOut={handleSignOut}
          onAuthExpired={handleAuthExpired}
        />
      )}

      {activeTab === 'collections' && (
        <CollectionsView
          sessionId={sessionId}
          collections={collections}
          items={libraryItems}
          artworkMap={artworkMap}
          progressMap={progressMap}
          onCreateCollection={handleCreateCollection}
          onDeleteCollection={handleDeleteCollection}
          onRemoveItemFromCollection={handleRemoveItemFromCollection}
          onOpenDetails={(item) => setSelectedItemId(item.id)}
          onQuickPlay={quickPlayItem}
        />
      )}

      {(activeTab === 'library' || activeTab === 'movies' || activeTab === 'series') && (
        <main className="pb-20">
          {isSyncing && libraryItems.length === 0 ? (
            renderSkeletonLibrary()
          ) : libraryItems.length === 0 ? (
            renderEmptyLibrary()
          ) : (
            <>
              {/* Hero spotlight only on unfiltered Library home */}
              {activeTab === 'library' && !hasActiveFilters && spotlightData && (
                <SpotlightHero
                  sessionId={sessionId}
                  item={spotlightData.item}
                  playFile={spotlightData.file}
                  episode={spotlightData.episode}
                  progress={spotlightData.progress}
                  artwork={artworkMap[spotlightData.item.id]}
                  onPlay={(item, file, ep) => void startPlayback(item, file, ep)}
                  onOpenDetails={(item) => setSelectedItemId(item.id)}
                />
              )}

              {/* Page heading when on Movies / Series tabs */}
              {(activeTab === 'movies' || activeTab === 'series') && (
                <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 pt-28 pb-2">
                  <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#f5f5f7]">
                    {activeTab === 'movies' ? 'Movies' : 'Series'}
                  </h1>
                </div>
              )}

              {/* Up Next Row (unfiltered Library home) */}
              {activeTab === 'library' && !hasActiveFilters && upNextEntries.length > 0 && (
                <div className="pt-4">
                  <MediaRow
                    title="Up Next"
                    subtitle="Pick up where you left off or jump straight to the next episode"
                  >
                    {upNextEntries.map((entry) => {
                      const dur =
                        entry.file.durationMs > 0
                          ? entry.file.durationMs / 1000
                          : entry.progress?.durationSec || 0;
                      const rem =
                        entry.reason === 'resume' && entry.progress && dur > 0
                          ? Math.max(0, dur - entry.progress.positionSec)
                          : 0;
                      const note =
                        entry.reason === 'next-episode' && entry.episode
                          ? `Next · S${String(entry.episode.seasonNumber).padStart(2, '0')}E${String(
                              entry.episode.episodeNumber
                            ).padStart(2, '0')} · ${entry.episode.title}`
                          : entry.episode
                          ? `S${String(entry.episode.seasonNumber).padStart(2, '0')}E${String(
                              entry.episode.episodeNumber
                            ).padStart(2, '0')}${rem > 0 ? ` · ${formatDuration(rem)} left` : ''}`
                          : rem > 0
                          ? `${formatDuration(rem)} left`
                          : undefined;

                      return (
                        <MediaCard
                          key={entry.key}
                          sessionId={sessionId}
                          item={entry.item}
                          fileId={entry.file.id}
                          hasThumbnail={entry.file.hasThumbnail}
                          posterUrl={
                            artworkMap[entry.item.id]?.backdropUrl ||
                            artworkMap[entry.item.id]?.posterUrl
                          }
                          aspect="video"
                          progress={entry.progress}
                          episode={entry.episode}
                          subtitleNote={note}
                          onClick={() => setSelectedItemId(entry.item.id)}
                          onQuickPlay={() =>
                            void startPlayback(entry.item, entry.file, entry.episode)
                          }
                          className="w-[270px] sm:w-[300px]"
                        />
                      );
                    })}
                  </MediaRow>
                </div>
              )}

              {/* Curated Movies & Series horizontal shelves on Library home */}
              {activeTab === 'library' && !hasActiveFilters && (
                <>
                  {movieItems.length > 0 && (
                    <MediaRow
                      title="Movies"
                      action={
                        movieItems.length > 4 ? (
                          <button
                            type="button"
                            onClick={() => setActiveTab('movies')}
                            className="text-xs text-[#9ca3af] hover:text-[#f2a93b] transition-colors cursor-pointer"
                          >
                            View all
                          </button>
                        ) : undefined
                      }
                    >
                      {movieItems.slice(0, 14).map((item) => (
                        <MediaCard
                          key={item.id}
                          sessionId={sessionId}
                          item={item}
                          fileId={item.file.id}
                          hasThumbnail={item.file.hasThumbnail}
                          posterUrl={artworkMap[item.id]?.posterUrl}
                          aspect="poster"
                          progress={progressMap[item.file.id]}
                          completed={getItemWatchStatus(item, progressMap) === 'completed'}
                          onClick={() => setSelectedItemId(item.id)}
                          onQuickPlay={() => quickPlayItem(item)}
                          className="w-[172px] sm:w-[196px]"
                        />
                      ))}
                    </MediaRow>
                  )}

                  {seriesItems.length > 0 && (
                    <MediaRow
                      title="Series"
                      action={
                        seriesItems.length > 4 ? (
                          <button
                            type="button"
                            onClick={() => setActiveTab('series')}
                            className="text-xs text-[#9ca3af] hover:text-[#f2a93b] transition-colors cursor-pointer"
                          >
                            View all
                          </button>
                        ) : undefined
                      }
                    >
                      {seriesItems.slice(0, 14).map((item) => (
                        <MediaCard
                          key={item.id}
                          sessionId={sessionId}
                          item={item}
                          fileId={item.primaryFileId}
                          hasThumbnail={item.seasons[0]?.episodes[0]?.file.hasThumbnail ?? false}
                          posterUrl={artworkMap[item.id]?.posterUrl}
                          aspect="poster"
                          completed={getItemWatchStatus(item, progressMap) === 'completed'}
                          onClick={() => setSelectedItemId(item.id)}
                          onQuickPlay={() => quickPlayItem(item)}
                          className="w-[172px] sm:w-[196px]"
                        />
                      ))}
                    </MediaRow>
                  )}
                </>
              )}

              {/* Interactive Dimensions & Browse Toolbar */}
              <div className={activeTab === 'library' && hasActiveFilters ? 'pt-24' : 'pt-4'}>
                <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 mb-1">
                  <h2 className="font-display text-lg sm:text-xl font-semibold tracking-tight text-[#f5f5f7]">
                    {activeTab === 'library' ? 'Explore Your Library' : 'Filter & Sort'}
                  </h2>
                </div>
                <FilterBar
                  filters={filters}
                  onChange={setFilters}
                  onReset={() => setFilters(DEFAULT_FILTERS)}
                  onOpenSource={() => setShowOpenSource(true)}
                  resultCount={filteredItems.length}
                  totalCount={
                    activeTab === 'movies'
                      ? movieItems.length
                      : activeTab === 'series'
                      ? seriesItems.length
                      : libraryItems.length
                  }
                  hideKindToggle={activeTab !== 'library'}
                />
              </div>

              {/* Main filtered library grid */}
              <section className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 pt-4">
                {filteredItems.length === 0 ? (
                  <div className="py-16 text-center rounded-2xl bg-[#111114]/60 border border-white/8">
                    <p className="font-display text-lg font-medium text-[#f5f5f7] mb-1.5">
                      No matching titles
                    </p>
                    <p className="text-sm text-[#9ca3af] mb-5">
                      Try clearing a Dimension or search filter to see more of your Drive library.
                    </p>
                    <button
                      type="button"
                      onClick={() => setFilters(DEFAULT_FILTERS)}
                      className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/16 text-xs font-medium text-[#f5f5f7] cursor-pointer"
                    >
                      Reset filters
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-5 gap-y-8">
                    {filteredItems.map((item) => (
                      <MediaCard
                        key={item.id}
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
                        onClick={() => setSelectedItemId(item.id)}
                        onQuickPlay={() => quickPlayItem(item)}
                      />
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </main>
      )}

      {/* Detail Modal */}
      {selectedItem && !activePlayback && (
        <DetailModal
          sessionId={sessionId}
          item={selectedItem}
          allItems={libraryItems}
          artworkMap={artworkMap}
          progressMap={progressMap}
          collections={collections}
          onClose={() => setSelectedItemId(null)}
          onPlay={(item, file, ep) => void startPlayback(item, file, ep)}
          onHostWatchTogether={(item, file, ep) => void handleHostWatchTogether(item, file, ep)}
          onToggleWatched={handleToggleWatched}
          onSaveUserMeta={handleSaveUserMeta}
          onSaveArtwork={handleSaveArtwork}
          onToggleItemInCollection={handleToggleItemInCollection}
          onOpenOtherItem={(other) => setSelectedItemId(other.id)}
        />
      )}

      {renderPlayerAndOverlays()}
    </div>
  );
}
