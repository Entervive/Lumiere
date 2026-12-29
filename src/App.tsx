import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { FolderPlus, RefreshCw } from 'lucide-react';
import {
  ActiveWatchRoom,
  ArtworkMetadata,
  CloudSyncStatus,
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
import {
  computeSeriesStateRecord,
  deleteProgressFromCloud,
  encodeSyncDocId,
  isQuotaExceededError,
  mergeWithCloud,
  pushArtworkToCloud,
  pushCollectionToCloud,
  pushItemMetaToCloud,
  pushPreferencesToCloud,
  pushProgressToCloud,
  pushSeriesStateToCloud,
  subscribeToCloudSync,
} from './services/cloudSync';
import { lookupArtworkMetadata } from './services/metadata';
import {
  AuthExpiredError,
  connectDriveOfflinePopup,
  createMediaSession,
  getGoogleOfflineOAuthStatus,
  restoreMediaSession,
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
  getSeriesWatchStats,
} from './services/parser';
import { SignedOutLanding } from './components/SignedOutLanding';
import { TopBar } from './components/TopBar';
import { SpotlightHero, SpotlightSlide } from './components/SpotlightHero';
import { MediaRow } from './components/MediaRow';
import { MediaCard } from './components/MediaCard';
import { FilterBar } from './components/FilterBar';
import { CollectionsView } from './components/CollectionsView';
import { FoldersView } from './components/FoldersView';
import { DetailModal } from './components/DetailModal';
import { CinemaPlayer } from './components/CinemaPlayer';
import { OpenSourceModal } from './components/OpenSourceModal';
import { GuestJoinView } from './components/GuestJoinView';
import { TvPairView } from './components/TvPairView';
import { QuickSearchModal } from './components/QuickSearchModal';
import { LegalDoc, LegalLang, LegalPage } from './components/LegalPage';
import { Toast, ToastMessage } from './components/Toast';

import emptyReelArt from './assets/images/library_empty_reel_1797840438798.webp';

const EMPTY_REEL_ART = emptyReelArt;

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

function getLegalRouteFromPath(): { doc: LegalDoc; lang: LegalLang } | null {
  try {
    const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    if (path === '/privacy' || path === '/privacy-policy') {
      return { doc: 'privacy', lang: 'en' };
    }
    if (path === '/polityka-prywatnosci') {
      return { doc: 'privacy', lang: 'pl' };
    }
    if (path === '/terms' || path === '/terms-of-service') {
      return { doc: 'terms', lang: 'en' };
    }
    if (path === '/warunki-korzystania') {
      return { doc: 'terms', lang: 'pl' };
    }
    return null;
  } catch {
    return null;
  }
}

function getTvPairRouteFromLocation(): { active: boolean; code: string | null } {
  try {
    const clean = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    if (clean !== '/tv') return { active: false, code: null };
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('code');
    const cleaned = raw ? raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) : '';
    return { active: true, code: cleaned || null };
  } catch {
    return { active: false, code: null };
  }
}

export default function App() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [driveNeedsReconnect, setDriveNeedsReconnect] = useState(false);
  const [offlineOAuthEnabled, setOfflineOAuthEnabled] = useState(false);
  const [isPersistentSession, setIsPersistentSession] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const driveCredential = accessToken || (sessionId ? `session:${sessionId}` : null);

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
  const [showQuickSearch, setShowQuickSearch] = useState(false);
  const [legalRoute, setLegalRoute] = useState<{ doc: LegalDoc; lang: LegalLang } | null>(() =>
    getLegalRouteFromPath()
  );
  const [tvPairRoute, setTvPairRoute] = useState<{ active: boolean; code: string | null }>(() =>
    getTvPairRouteFromLocation()
  );

  useEffect(() => {
    const onPopState = () => {
      setLegalRoute(getLegalRouteFromPath());
      setTvPairRoute(getTvPairRouteFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToLegal = useCallback((doc: LegalDoc, lang: LegalLang = 'en') => {
    const nextPath =
      doc === 'privacy'
        ? lang === 'pl'
          ? '/polityka-prywatnosci'
          : '/privacy'
        : lang === 'pl'
        ? '/warunki-korzystania'
        : '/terms';
    try {
      window.history.pushState({}, '', nextPath);
    } catch {
      // ignore
    }
    setLegalRoute({ doc, lang });
  }, []);

  const exitLegalRoute = useCallback(() => {
    try {
      window.history.pushState({}, '', '/');
    } catch {
      // ignore
    }
    setLegalRoute(null);
  }, []);

  // Cross-device Firestore cloud sync state
  const [cloudSyncEnabled, setCloudSyncEnabled] = useState<boolean>(() =>
    storage.getCloudSyncEnabled()
  );
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>(() =>
    storage.getCloudSyncEnabled() ? 'idle' : 'disabled'
  );
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<number | null>(() =>
    storage.getLastCloudSyncAt()
  );
  const [preferencesUpdatedAt, setPreferencesUpdatedAt] = useState<number>(() =>
    storage.getPreferencesUpdatedAt()
  );
  const [collectionTombstones, setCollectionTombstones] = useState<Record<string, number>>(() =>
    storage.getCollectionTombstones()
  );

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

  const cloudUidRef = useRef<string | null>(null);
  cloudUidRef.current = user?.uid ?? null;
  const cloudEnabledRef = useRef<boolean>(cloudSyncEnabled);
  cloudEnabledRef.current = cloudSyncEnabled;
  const settingsRef = useRef<PlayerSettings>(settings);
  settingsRef.current = settings;
  const enhancementsRef = useRef<PlayerEnhancements>(enhancements);
  enhancementsRef.current = enhancements;
  const foldersRef = useRef<ConnectedFolder[]>(folders);
  foldersRef.current = folders;
  const preferencesUpdatedAtRef = useRef<number>(preferencesUpdatedAt);
  preferencesUpdatedAtRef.current = preferencesUpdatedAt;
  const progressMapRef = useRef<Record<string, WatchProgress>>(progressMap);
  progressMapRef.current = progressMap;
  const collectionsRef = useRef<Collection[]>(collections);
  collectionsRef.current = collections;
  const tombstonesRef = useRef<Record<string, number>>(collectionTombstones);
  tombstonesRef.current = collectionTombstones;
  const userMetaMapRef = useRef<Record<string, ItemUserMeta>>(userMetaMap);
  userMetaMapRef.current = userMetaMap;
  const libraryItemsRef = useRef<LibraryItem[]>([]);
  const lastProgressPushAtRef = useRef<Record<string, number>>({});
  const pendingProgressRef = useRef<Record<string, WatchProgress>>({});
  const pendingProgressTimersRef = useRef<Record<string, number>>({});
  const pendingSeriesTimersRef = useRef<Record<string, number>>({});
  const lastCloudSyncActiveUidRef = useRef<string | null>(null);
  const authRecoveringRef = useRef(false);

  const showToast = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'info') => {
      setToast({ id: Date.now() + Math.random(), text, tone });
    },
    []
  );

  const handleAuthExpired = useCallback(() => {
    if (authRecoveringRef.current) return;
    authRecoveringRef.current = true;
    void (async () => {
      try {
        const restored = await restoreMediaSession();
        const currentEmail = user?.email?.toLowerCase();
        const emailMatches =
          !restored?.userEmail ||
          !currentEmail ||
          restored.userEmail.toLowerCase() === currentEmail;
        if (restored && emailMatches && restored.sessionId !== sessionIdRef.current) {
          setSessionId(restored.sessionId);
          setIsPersistentSession(Boolean(restored.persistent));
          setDriveNeedsReconnect(false);
          return;
        }
        clearCachedToken();
        void revokeMediaSession(sessionIdRef.current, { preserveRefresh: true });
        setSessionId(null);
        setAccessToken(null);
        setIsPersistentSession(false);
        setActivePlayback(null);
        if (cloudUidRef.current) {
          setDriveNeedsReconnect(true);
          showToast('Your Google Drive session expired. Click Reconnect Drive to continue.', 'error');
        } else {
          setNeedsAuth(true);
          setAuthNotice('Your Google Drive session expired. Please sign in again to keep streaming.');
        }
      } finally {
        authRecoveringRef.current = false;
      }
    })();
  }, [showToast, user?.email]);

  const ensureMediaSession = useCallback(
    async (token: string): Promise<string | null> => {
      try {
        const sid = await createMediaSession(token);
        setSessionId(sid);
        setDriveNeedsReconnect(false);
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

  const handleReconnectDrive = useCallback(async (): Promise<{
    accessToken: string;
    sessionId: string | null;
  } | null> => {
    setIsLoggingIn(true);
    try {
      if (offlineOAuthEnabled) {
        const connected = await connectDriveOfflinePopup(user?.email || undefined);
        if (
          connected.userEmail &&
          user?.email &&
          connected.userEmail.toLowerCase() !== user.email.toLowerCase()
        ) {
          void revokeMediaSession(connected.sessionId, { preserveRefresh: false });
          showToast(
            `Connected account (${connected.userEmail}) does not match ${user.email}.`,
            'error'
          );
          return null;
        }
        clearCachedToken();
        setAccessToken(null);
        setSessionId(connected.sessionId);
        setDriveNeedsReconnect(false);
        const persistent = Boolean(connected.persistent);
        setIsPersistentSession(persistent);
        showToast(
          persistent
            ? 'Google Drive connected (30-day persistent session).'
            : 'Google Drive connected (temporary session).',
          'success'
        );
        return {
          accessToken: `session:${connected.sessionId}`,
          sessionId: connected.sessionId,
        };
      }
      const result = await googleSignIn();
      setUser(result.user);
      setAccessToken(result.accessToken);
      setNeedsAuth(false);
      setDriveNeedsReconnect(false);
      setIsPersistentSession(false);
      const sid = await ensureMediaSession(result.accessToken);
      showToast('Google Drive reconnected.', 'success');
      return { accessToken: result.accessToken, sessionId: sid };
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Could not reconnect Google Drive. Please allow pop-ups and try again.';
      showToast(msg, 'error');
      return null;
    } finally {
      setIsLoggingIn(false);
    }
  }, [ensureMediaSession, offlineOAuthEnabled, showToast, user?.email]);

  useEffect(() => {
    let active = true;
    void getGoogleOfflineOAuthStatus().then((enabled) => {
      if (active) setOfflineOAuthEnabled(enabled);
    });
    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setNeedsAuth(false);
        if (token) {
          setAccessToken(token);
          setDriveNeedsReconnect(false);
          setIsCheckingAuth(false);
        } else {
          void restoreMediaSession()
            .then((restored) => {
              if (!active) return;
              const emailMatches =
                !restored?.userEmail ||
                !signedInUser.email ||
                restored.userEmail.toLowerCase() === signedInUser.email.toLowerCase();
              if (restored && emailMatches) {
                setSessionId(restored.sessionId);
                setIsPersistentSession(Boolean(restored.persistent));
                setDriveNeedsReconnect(false);
              } else {
                setIsPersistentSession(false);
                setDriveNeedsReconnect(true);
              }
            })
            .finally(() => {
              if (active) setIsCheckingAuth(false);
            });
        }
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setSessionId(null);
        setIsPersistentSession(false);
        setDriveNeedsReconnect(false);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return () => {
      active = false;
      unsubscribe();
    };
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
      const restored = await restoreMediaSession();
      const emailMatches =
        !restored?.userEmail ||
        !result.user.email ||
        restored.userEmail.toLowerCase() === result.user.email.toLowerCase();
      if (restored && emailMatches && restored.persistent) {
        setSessionId(restored.sessionId);
        setIsPersistentSession(true);
        setDriveNeedsReconnect(false);
      } else {
        setIsPersistentSession(false);
        await ensureMediaSession(result.accessToken);
      }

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
    Object.values(pendingProgressTimersRef.current).forEach((t) => window.clearTimeout(t));
    Object.values(pendingSeriesTimersRef.current).forEach((t) => window.clearTimeout(t));
    pendingProgressTimersRef.current = {};
    pendingSeriesTimersRef.current = {};
    pendingProgressRef.current = {};
    lastProgressPushAtRef.current = {};
    lastCloudSyncActiveUidRef.current = null;
    await revokeMediaSession(sessionIdRef.current);
    await logout();
    storage.clearAccountData();
    setFolders([]);
    setFiles([]);
    setProgressMap({});
    setUserMetaMap({});
    setCollections([]);
    setArtworkMap({});
    setSyncSummary(null);
    setCollectionTombstones({});
    setPreferencesUpdatedAt(0);
    setLastCloudSyncAt(null);
    setSessionId(null);
    setAccessToken(null);
    setIsPersistentSession(false);
    setDriveNeedsReconnect(false);
    setUser(null);
    setActivePlayback(null);
    setSelectedItemId(null);
    setNeedsAuth(true);
    setAuthNotice(null);
  };

  const handleCloudWriteError = useCallback((err: unknown) => {
    if (isQuotaExceededError(err)) {
      setCloudSyncStatus('error');
      setCloudSyncError('Daily Firestore free-tier quota reached. Resets at midnight Pacific.');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setCloudSyncStatus('offline');
      setCloudSyncError(null);
      return;
    }
    setCloudSyncStatus('error');
    setCloudSyncError('Cloud sync paused temporarily. Local changes are safe.');
  }, []);

  const markCloudSynced = useCallback(() => {
    const now = Date.now();
    setLastCloudSyncAt(now);
    storage.saveLastCloudSyncAt(now);
    setCloudSyncStatus('synced');
    setCloudSyncError(null);
  }, []);

  const handleSaveAndSyncFolders = async (nextFolders: ConnectedFolder[]) => {
    const ts = Date.now();
    setFolders(nextFolders);
    storage.saveFolders(nextFolders);
    setPreferencesUpdatedAt(ts);
    storage.savePreferencesUpdatedAt(ts);
    if (cloudUidRef.current && cloudEnabledRef.current) {
      void pushPreferencesToCloud(
        cloudUidRef.current,
        settingsRef.current,
        enhancementsRef.current,
        nextFolders,
        ts
      )
        .then(() => markCloudSynced())
        .catch(handleCloudWriteError);
    }
    let cred = driveCredential;
    if (!cred) {
      const reconnected = await handleReconnectDrive();
      if (!reconnected) return;
      cred = reconnected.accessToken;
    }
    await runSync(cred, nextFolders, true);
  };

  const handleSyncNow = async () => {
    if (folders.length === 0) {
      setActiveTab('folders');
      return;
    }
    let cred = driveCredential;
    if (!cred) {
      const reconnected = await handleReconnectDrive();
      if (!reconnected) return;
      cred = reconnected.accessToken;
    }
    void runSync(cred, folders);
  };

  const libraryItems = useMemo(
    () => buildLibraryItems(files, userMetaMap),
    [files, userMetaMap]
  );
  libraryItemsRef.current = libraryItems;

  const artworkMapRef = useRef<Record<string, ArtworkMetadata>>(artworkMap);
  artworkMapRef.current = artworkMap;

  const findMediaContext = useCallback((fileId: string): {
    item?: LibraryItem;
    episode?: LibraryEpisode;
  } => {
    for (const item of libraryItemsRef.current) {
      if (item.kind === 'movie' && item.file.id === fileId) {
        return { item };
      }
      if (item.kind === 'series') {
        for (const season of item.seasons) {
          const ep = season.episodes.find((e) => e.id === fileId);
          if (ep) return { item, episode: ep };
        }
      }
    }
    return {};
  }, []);

  const flushPendingProgress = useCallback(
    (specificFileId?: string) => {
      const uid = cloudUidRef.current;
      if (!uid || !cloudEnabledRef.current) return;
      const entries = specificFileId
        ? pendingProgressRef.current[specificFileId]
          ? [[specificFileId, pendingProgressRef.current[specificFileId]] as const]
          : []
        : Object.entries(pendingProgressRef.current);

      for (const [fid, prog] of entries) {
        const timer = pendingProgressTimersRef.current[fid];
        if (timer) {
          window.clearTimeout(timer);
          delete pendingProgressTimersRef.current[fid];
        }
        delete pendingProgressRef.current[fid];
        lastProgressPushAtRef.current[fid] = Date.now();
        void pushProgressToCloud(uid, prog)
          .then(() => markCloudSynced())
          .catch(handleCloudWriteError);
      }
    },
    [handleCloudWriteError, markCloudSynced]
  );

  const runCloudMerge = useCallback(
    async (uid: string, notify = false) => {
      if (!cloudEnabledRef.current) {
        setCloudSyncStatus('disabled');
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setCloudSyncStatus('offline');
        return;
      }
      setCloudSyncStatus('syncing');
      setCloudSyncError(null);
      try {
        const merged = await mergeWithCloud(uid, {
          settings: settingsRef.current,
          enhancements: enhancementsRef.current,
          folders: foldersRef.current,
          preferencesUpdatedAt: preferencesUpdatedAtRef.current,
          progressMap: progressMapRef.current,
          collections: collectionsRef.current,
          collectionTombstones: tombstonesRef.current,
          userMetaMap: userMetaMapRef.current,
          artworkMap: artworkMapRef.current,
        });

        setSettings(merged.settings);
        storage.saveSettings(merged.settings);
        setEnhancements(merged.enhancements);
        storage.saveEnhancements(merged.enhancements);
        setFolders(merged.folders);
        storage.saveFolders(merged.folders);
        setPreferencesUpdatedAt(merged.preferencesUpdatedAt);
        storage.savePreferencesUpdatedAt(merged.preferencesUpdatedAt);
        setProgressMap(merged.progressMap);
        storage.saveProgressMap(merged.progressMap);
        setCollections(merged.collections);
        storage.saveCollections(merged.collections);
        setCollectionTombstones(merged.collectionTombstones);
        storage.saveCollectionTombstones(merged.collectionTombstones);
        setUserMetaMap(merged.userMetaMap);
        storage.saveUserMetaMap(merged.userMetaMap);
        setArtworkMap(merged.artworkMap);
        storage.saveArtworkMap(merged.artworkMap);

        markCloudSynced();
        if (notify) {
          showToast(
            `Cloud sync complete (${merged.pulledCount} pulled, ${merged.pushedCount} pushed).`,
            'success'
          );
        }
      } catch (err) {
        handleCloudWriteError(err);
        if (notify) {
          showToast(
            isQuotaExceededError(err)
              ? 'Daily Firestore free-tier quota exceeded.'
              : 'Could not reach cloud sync right now. Local data is safe.',
            'error'
          );
        }
      }
    },
    [handleCloudWriteError, markCloudSynced, showToast]
  );

  // Automatic cloud merge & live cross-device listeners when signed in
  const activeUid = user?.uid ?? null;
  useEffect(() => {
    if (!activeUid || !cloudSyncEnabled) {
      lastCloudSyncActiveUidRef.current = null;
      if (!cloudSyncEnabled) {
        setCloudSyncStatus('disabled');
      } else {
        setCloudSyncStatus('idle');
      }
      return;
    }

    if (lastCloudSyncActiveUidRef.current !== activeUid) {
      lastCloudSyncActiveUidRef.current = activeUid;
      void runCloudMerge(activeUid, false);
    }

    const unsubscribe = subscribeToCloudSync(activeUid, {
      onPreferences: (remote) => {
        if (remote.updatedAt <= preferencesUpdatedAtRef.current) return;
        setSettings(remote.settings);
        storage.saveSettings(remote.settings);
        setEnhancements(remote.enhancements);
        storage.saveEnhancements(remote.enhancements);
        setFolders(remote.folders);
        storage.saveFolders(remote.folders);
        setPreferencesUpdatedAt(remote.updatedAt);
        storage.savePreferencesUpdatedAt(remote.updatedAt);
        markCloudSynced();
      },
      onProgressChanges: (upserts, deletes) => {
        setProgressMap((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const remote of upserts) {
            const localItem = next[remote.fileId];
            if (!localItem || remote.updatedAt > localItem.updatedAt) {
              next[remote.fileId] = remote;
              changed = true;
            }
          }
          for (const delId of deletes) {
            if (delId in next) {
              delete next[delId];
              changed = true;
            }
          }
          if (changed) storage.saveProgressMap(next);
          return changed ? next : prev;
        });
        markCloudSynced();
      },
      onCollectionChanges: (upserts) => {
        setCollectionTombstones((prevTombs) => {
          const nextTombs = { ...prevTombs };
          let tombChanged = false;
          setCollections((prevCols) => {
            const map = new Map<string, Collection>();
            prevCols.forEach((c) => map.set(encodeSyncDocId(c.id), c));
            let colChanged = false;
            for (const remote of upserts) {
              const localCol = map.get(remote.id);
              const localTs = Math.max(
                localCol?.updatedAt || localCol?.createdAt || 0,
                nextTombs[remote.id] || 0
              );
              if (remote.updatedAt >= localTs) {
                if (remote.deleted) {
                  if (map.delete(remote.id)) colChanged = true;
                  nextTombs[remote.id] = remote.updatedAt;
                  tombChanged = true;
                } else {
                  delete nextTombs[remote.id];
                  tombChanged = true;
                  map.set(remote.id, {
                    id: remote.id,
                    name: remote.name,
                    description: remote.description,
                    itemIds: remote.itemIds,
                    createdAt: remote.createdAt,
                    updatedAt: remote.updatedAt,
                  });
                  colChanged = true;
                }
              }
            }
            if (!colChanged) return prevCols;
            const nextList = Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
            storage.saveCollections(nextList);
            return nextList;
          });
          if (tombChanged) storage.saveCollectionTombstones(nextTombs);
          return tombChanged ? nextTombs : prevTombs;
        });
        markCloudSynced();
      },
      onMetaChanges: (upserts) => {
        setUserMetaMap((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const { itemId, meta } of upserts) {
            const localTs = next[itemId]?.updatedAt || 0;
            const remoteTs = meta.updatedAt || 0;
            if (!next[itemId] || remoteTs > localTs) {
              next[itemId] = meta;
              changed = true;
            }
          }
          if (changed) storage.saveUserMetaMap(next);
          return changed ? next : prev;
        });
        markCloudSynced();
      },
      onArtworkChanges: (upserts) => {
        setArtworkMap((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const { itemId, art } of upserts) {
            const existing = next[itemId];
            const localTs = existing?.updatedAt || existing?.fetchedAt || 0;
            const remoteTs = art.updatedAt || art.fetchedAt || 0;
            if (!existing || (art.manualMatch && !existing.manualMatch) || remoteTs > localTs) {
              next[itemId] = {
                ...art,
                episodes:
                  existing?.imdbId && existing.imdbId === art.imdbId
                    ? existing.episodes
                    : undefined,
              };
              changed = true;
            }
          }
          if (changed) storage.saveArtworkMap(next);
          return changed ? next : prev;
        });
        markCloudSynced();
      },
      onError: handleCloudWriteError,
    });

    return () => {
      unsubscribe();
    };
  }, [activeUid, cloudSyncEnabled, handleCloudWriteError, markCloudSynced, runCloudMerge]);

  // Flush throttled playback progress on tab hide/close & react to network status
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushPendingProgress();
    };
    const onPageHide = () => flushPendingProgress();
    const onOffline = () => {
      if (cloudEnabledRef.current) setCloudSyncStatus('offline');
    };
    const onOnline = () => {
      if (cloudUidRef.current && cloudEnabledRef.current) {
        flushPendingProgress();
        void runCloudMerge(cloudUidRef.current, false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [flushPendingProgress, runCloudMerge]);

  // Flush any buffered playback progress immediately when closing the player
  const prevPlaybackActiveRef = useRef(false);
  useEffect(() => {
    const isNowActive = Boolean(activePlayback);
    if (prevPlaybackActiveRef.current && !isNowActive) {
      flushPendingProgress();
    }
    prevPlaybackActiveRef.current = isNowActive;
  }, [activePlayback, flushPendingProgress]);

  const handleToggleCloudSync = useCallback(
    (enabled: boolean) => {
      setCloudSyncEnabled(enabled);
      storage.saveCloudSyncEnabled(enabled);
      if (!enabled) {
        setCloudSyncStatus('disabled');
        setCloudSyncError(null);
        showToast('Cloud sync paused. Changes stay in this browser.', 'info');
      } else if (cloudUidRef.current) {
        setCloudSyncStatus('idle');
        void runCloudMerge(cloudUidRef.current, true);
      }
    },
    [runCloudMerge, showToast]
  );

  const handleCloudSyncNow = useCallback(() => {
    if (!cloudUidRef.current) return;
    flushPendingProgress();
    void runCloudMerge(cloudUidRef.current, true);
  }, [flushPendingProgress, runCloudMerge]);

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
      // Backfill episode stills, widescreen banners & IMDb IDs for cached entries created before this upgrade
      if (
        item.kind === 'series' &&
        (!existing.episodes || !existing.bannerChecked) &&
        existing.found &&
        age > 10 * 1000
      ) {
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

  const spotlightSlides = useMemo<SpotlightSlide[]>(() => {
    const slides: SpotlightSlide[] = [];
    const seen = new Set<string>();
    const MAX_SLIDES = 5;

    const addItem = (
      item: LibraryItem,
      file?: MediaFile,
      episode?: LibraryEpisode,
      progress?: WatchProgress
    ) => {
      if (slides.length >= MAX_SLIDES || seen.has(item.id)) return;
      const resolvedFile =
        file || (item.kind === 'movie' ? item.file : item.seasons[0]?.episodes[0]?.file);
      if (!resolvedFile) return;
      const resolvedEp =
        episode || (item.kind === 'series' ? item.seasons[0]?.episodes[0] : undefined);
      seen.add(item.id);
      slides.push({
        item,
        playFile: resolvedFile,
        artwork: artworkMap[item.id],
        episode: resolvedEp,
        progress,
      });
    };

    // 1. Prioritize active Up Next / resume titles
    for (const entry of upNextEntries) {
      addItem(entry.item, entry.file, entry.episode, entry.progress);
    }
    // 2. Next prefer titles with verified widescreen cinema backdrops
    for (const item of libraryItems) {
      if (slides.length >= MAX_SLIDES) break;
      if (artworkMap[item.id]?.hasWideBackdrop) addItem(item);
    }
    // 3. Fill remaining slots with most recently added titles
    const recent = [...libraryItems].sort((a, b) => b.addedAt - a.addedAt);
    for (const item of recent) {
      if (slides.length >= MAX_SLIDES) break;
      addItem(item);
    }
    return slides;
  }, [upNextEntries, libraryItems, artworkMap]);

  // Global Quick Search keyboard shortcut (/ or Ctrl/Cmd+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (needsAuth || activePlayback) return;
      const target = e.target;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowQuickSearch((prev) => !prev);
        return;
      }

      if (e.key === '/' && !isEditable && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setShowQuickSearch(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [needsAuth, activePlayback]);

  const handleSaveProgress = useCallback(
    (fileId: string, positionSec: number, durationSec: number, completed: boolean) => {
      const now = Date.now();
      const ctx = findMediaContext(fileId);
      const prevProg = progressMapRef.current[fileId];
      const enriched: WatchProgress = {
        fileId,
        positionSec,
        durationSec,
        updatedAt: now,
        completed,
        mediaKind: ctx.item?.kind,
        title: ctx.item?.title,
        itemKey: ctx.item?.id,
        seriesKey: ctx.item?.kind === 'series' ? ctx.item.id : undefined,
        seasonNumber: ctx.episode?.seasonNumber,
        episodeNumber: ctx.episode?.episodeNumber,
        episodeTitle: ctx.episode?.title,
      };

      const nextMap: Record<string, WatchProgress> = {
        ...progressMapRef.current,
        [fileId]: enriched,
      };
      progressMapRef.current = nextMap;
      setProgressMap(nextMap);
      storage.saveProgressMap(nextMap);

      const uid = cloudUidRef.current;
      if (uid && cloudEnabledRef.current) {
        const lastPushAt = lastProgressPushAtRef.current[fileId] || 0;
        const completedChanged = Boolean(prevProg?.completed) !== completed;
        const shouldPushNow =
          completedChanged || positionSec === 0 || now - lastPushAt >= 15000;

        if (shouldPushNow) {
          const timer = pendingProgressTimersRef.current[fileId];
          if (timer) {
            window.clearTimeout(timer);
            delete pendingProgressTimersRef.current[fileId];
          }
          delete pendingProgressRef.current[fileId];
          lastProgressPushAtRef.current[fileId] = now;
          void pushProgressToCloud(uid, enriched)
            .then(() => markCloudSynced())
            .catch(handleCloudWriteError);
        } else {
          pendingProgressRef.current[fileId] = enriched;
          if (!pendingProgressTimersRef.current[fileId]) {
            pendingProgressTimersRef.current[fileId] = window.setTimeout(() => {
              flushPendingProgress(fileId);
            }, 15000);
          }
        }

        if (ctx.item?.kind === 'series') {
          const seriesState = computeSeriesStateRecord(ctx.item, nextMap);
          if (seriesState) {
            const sKey = seriesState.seriesKey;
            const prevTimer = pendingSeriesTimersRef.current[sKey];
            if (completedChanged) {
              if (prevTimer) {
                window.clearTimeout(prevTimer);
                delete pendingSeriesTimersRef.current[sKey];
              }
              void pushSeriesStateToCloud(uid, seriesState).catch(handleCloudWriteError);
            } else if (!prevTimer) {
              pendingSeriesTimersRef.current[sKey] = window.setTimeout(() => {
                delete pendingSeriesTimersRef.current[sKey];
                const latest = computeSeriesStateRecord(ctx.item!, progressMapRef.current);
                if (latest && cloudUidRef.current && cloudEnabledRef.current) {
                  void pushSeriesStateToCloud(cloudUidRef.current, latest).catch(
                    handleCloudWriteError
                  );
                }
              }, 16000);
            }
          }
        }
      }
    },
    [findMediaContext, flushPendingProgress, handleCloudWriteError, markCloudSynced]
  );

  const handleToggleWatched = useCallback(
    (fileId: string, durationSec: number, completed: boolean) => {
      const now = Date.now();
      const ctx = findMediaContext(fileId);
      const next = { ...progressMapRef.current };
      let nextRecord: WatchProgress | null = null;
      if (completed) {
        nextRecord = {
          fileId,
          positionSec: durationSec || 1,
          durationSec: durationSec || 1,
          updatedAt: now,
          completed: true,
          mediaKind: ctx.item?.kind,
          title: ctx.item?.title,
          itemKey: ctx.item?.id,
          seriesKey: ctx.item?.kind === 'series' ? ctx.item.id : undefined,
          seasonNumber: ctx.episode?.seasonNumber,
          episodeNumber: ctx.episode?.episodeNumber,
          episodeTitle: ctx.episode?.title,
        };
        next[fileId] = nextRecord;
      } else {
        delete next[fileId];
      }
      progressMapRef.current = next;
      setProgressMap(next);
      storage.saveProgressMap(next);

      const uid = cloudUidRef.current;
      if (uid && cloudEnabledRef.current) {
        const op = nextRecord
          ? pushProgressToCloud(uid, nextRecord)
          : deleteProgressFromCloud(uid, fileId);
        void op.then(() => markCloudSynced()).catch(handleCloudWriteError);

        if (ctx.item?.kind === 'series') {
          const seriesState = computeSeriesStateRecord(ctx.item, next);
          if (seriesState) {
            void pushSeriesStateToCloud(uid, seriesState).catch(handleCloudWriteError);
          }
        }
      }

      showToast(completed ? 'Marked as watched.' : 'Marked as unwatched.', 'success');
    },
    [findMediaContext, handleCloudWriteError, markCloudSynced, showToast]
  );

  const handleSaveUserMeta = useCallback(
    (itemId: string, meta: ItemUserMeta) => {
      const updatedAt = Date.now();
      const stamped: ItemUserMeta = { ...meta, updatedAt };
      setUserMetaMap((prev) => {
        const next = { ...prev, [itemId]: stamped };
        storage.saveUserMetaMap(next);
        return next;
      });
      if (cloudUidRef.current && cloudEnabledRef.current) {
        void pushItemMetaToCloud(cloudUidRef.current, itemId, stamped, updatedAt)
          .then(() => markCloudSynced())
          .catch(handleCloudWriteError);
      }
      showToast('Details updated and synced.', 'success');
    },
    [handleCloudWriteError, markCloudSynced, showToast]
  );

  const handleSaveArtwork = useCallback(
    (itemId: string, artwork: ArtworkMetadata) => {
      const updatedAt = Date.now();
      const stamped: ArtworkMetadata = { ...artwork, updatedAt };
      setArtworkMap((prev) => {
        const next = { ...prev, [itemId]: stamped };
        storage.saveArtworkMap(next);
        return next;
      });
      if (cloudUidRef.current && cloudEnabledRef.current) {
        void pushArtworkToCloud(cloudUidRef.current, itemId, stamped, updatedAt)
          .then(() => markCloudSynced())
          .catch(handleCloudWriteError);
      }
      showToast(
        artwork.matchedTitle
          ? `Matched poster from IMDb: ${artwork.matchedTitle}.`
          : 'Poster updated from IMDb.',
        'success'
      );
    },
    [handleCloudWriteError, markCloudSynced, showToast]
  );

  const handleCreateCollection = useCallback(
    (name: string, description: string) => {
      const now = Date.now();
      const col: Collection = {
        id: `col-${now}`,
        name,
        description,
        itemIds: [],
        createdAt: now,
        updatedAt: now,
      };
      setCollections((prev) => {
        const next = [col, ...prev];
        storage.saveCollections(next);
        return next;
      });
      if (cloudUidRef.current && cloudEnabledRef.current) {
        void pushCollectionToCloud(cloudUidRef.current, col, false, now)
          .then(() => markCloudSynced())
          .catch(handleCloudWriteError);
      }
      showToast(`Created “${name}”.`, 'success');
    },
    [handleCloudWriteError, markCloudSynced, showToast]
  );

  const handleDeleteCollection = useCallback(
    (id: string) => {
      const now = Date.now();
      const docId = encodeSyncDocId(id);
      const target = collectionsRef.current.find((c) => c.id === id);
      setCollections((prev) => {
        const next = prev.filter((c) => c.id !== id);
        storage.saveCollections(next);
        return next;
      });
      setCollectionTombstones((prev) => {
        const next = { ...prev, [docId]: now };
        storage.saveCollectionTombstones(next);
        return next;
      });
      if (cloudUidRef.current && cloudEnabledRef.current) {
        void pushCollectionToCloud(
          cloudUidRef.current,
          target || { id: docId, name: 'Collection', itemIds: [], createdAt: now },
          true,
          now
        )
          .then(() => markCloudSynced())
          .catch(handleCloudWriteError);
      }
      showToast('Collection deleted.', 'info');
    },
    [handleCloudWriteError, markCloudSynced, showToast]
  );

  const handleToggleItemInCollection = useCallback(
    (collectionId: string, itemId: string) => {
      const now = Date.now();
      let updatedCol: Collection | null = null;
      setCollections((prev) => {
        const next = prev.map((c) => {
          if (c.id !== collectionId) return c;
          const exists = c.itemIds.includes(itemId);
          updatedCol = {
            ...c,
            itemIds: exists
              ? c.itemIds.filter((x) => x !== itemId)
              : [...c.itemIds, itemId],
            updatedAt: now,
          };
          return updatedCol;
        });
        storage.saveCollections(next);
        return next;
      });
      if (updatedCol && cloudUidRef.current && cloudEnabledRef.current) {
        void pushCollectionToCloud(cloudUidRef.current, updatedCol, false, now)
          .then(() => markCloudSynced())
          .catch(handleCloudWriteError);
      }
    },
    [handleCloudWriteError, markCloudSynced]
  );

  const handleRemoveItemFromCollection = useCallback(
    (collectionId: string, itemId: string) => {
      const now = Date.now();
      let updatedCol: Collection | null = null;
      setCollections((prev) => {
        const next = prev.map((c) => {
          if (c.id !== collectionId) return c;
          updatedCol = {
            ...c,
            itemIds: c.itemIds.filter((x) => x !== itemId),
            updatedAt: now,
          };
          return updatedCol;
        });
        storage.saveCollections(next);
        return next;
      });
      if (updatedCol && cloudUidRef.current && cloudEnabledRef.current) {
        void pushCollectionToCloud(cloudUidRef.current, updatedCol, false, now)
          .then(() => markCloudSynced())
          .catch(handleCloudWriteError);
      }
    },
    [handleCloudWriteError, markCloudSynced]
  );

  const handleUpdateSettings = useCallback(
    (next: PlayerSettings) => {
      const ts = Date.now();
      setSettings(next);
      storage.saveSettings(next);
      setPreferencesUpdatedAt(ts);
      storage.savePreferencesUpdatedAt(ts);
      if (cloudUidRef.current && cloudEnabledRef.current) {
        void pushPreferencesToCloud(
          cloudUidRef.current,
          next,
          enhancementsRef.current,
          foldersRef.current,
          ts
        )
          .then(() => markCloudSynced())
          .catch(handleCloudWriteError);
      }
    },
    [handleCloudWriteError, markCloudSynced]
  );

  const handleUpdateEnhancements = useCallback(
    (next: PlayerEnhancements) => {
      const ts = Date.now();
      setEnhancements(next);
      storage.saveEnhancements(next);
      setPreferencesUpdatedAt(ts);
      storage.savePreferencesUpdatedAt(ts);
      if (cloudUidRef.current && cloudEnabledRef.current) {
        void pushPreferencesToCloud(
          cloudUidRef.current,
          settingsRef.current,
          next,
          foldersRef.current,
          ts
        )
          .then(() => markCloudSynced())
          .catch(handleCloudWriteError);
      }
    },
    [handleCloudWriteError, markCloudSynced]
  );

  const handleClearHistory = useCallback(() => {
    const existingIds = Object.keys(progressMapRef.current);
    storage.clearWatchHistory();
    progressMapRef.current = {};
    setProgressMap({});
    const uid = cloudUidRef.current;
    if (uid && cloudEnabledRef.current && existingIds.length > 0) {
      void Promise.all(
        existingIds.slice(0, 100).map((fid) => deleteProgressFromCloud(uid, fid).catch(() => {}))
      ).then(() => markCloudSynced());
    }
    showToast('Watch history cleared.', 'info');
  }, [markCloudSynced, showToast]);

  const startPlayback = useCallback(
    async (item: LibraryItem, file: MediaFile, episode?: LibraryEpisode) => {
      let sid = sessionIdRef.current;
      if (!sid && accessToken) {
        sid = await ensureMediaSession(accessToken);
      }
      if (!sid) {
        const reconnected = await handleReconnectDrive();
        sid = reconnected?.sessionId ?? null;
      }
      if (!sid) {
        return;
      }
      setSelectedItemId(null);
      setActivePlayback({ item, file, episode });
    },
    [accessToken, ensureMediaSession, handleReconnectDrive]
  );

  const handleHostWatchTogether = useCallback(
    async (item: LibraryItem, file: MediaFile, episode?: LibraryEpisode) => {
      let sid = sessionIdRef.current;
      if (!sid && accessToken) {
        sid = await ensureMediaSession(accessToken);
      }
      if (!sid) {
        const reconnected = await handleReconnectDrive();
        sid = reconnected?.sessionId ?? null;
      }
      if (!sid) {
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
    [accessToken, ensureMediaSession, handleReconnectDrive, progressMap, showToast, user]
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
      {showQuickSearch && !activePlayback && (
        <QuickSearchModal
          sessionId={sessionId}
          items={libraryItems}
          artworkMap={artworkMap}
          progressMap={progressMap}
          collections={collections}
          upNextEntries={upNextEntries}
          onClose={() => setShowQuickSearch(false)}
          onOpenDetails={(item) => setSelectedItemId(item.id)}
          onPlay={(item, file, ep) => void startPlayback(item, file, ep)}
        />
      )}
      {activePlayback && (
        <CinemaPlayer
          sessionId={sessionId}
          item={activePlayback.item}
          file={activePlayback.file}
          episode={activePlayback.episode}
          imdbId={
            activePlayback.item ? artworkMap[activePlayback.item.id]?.imdbId : undefined
          }
          posterUrl={
            activePlayback.item
              ? artworkMap[activePlayback.item.id]?.backdropUrl ||
                artworkMap[activePlayback.item.id]?.posterUrl
              : undefined
          }
          allItems={libraryItems}
          artworkMap={artworkMap}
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
          onPlayItem={(nextItem, nextFile, nextEp) =>
            setActivePlayback({
              item: nextItem,
              file: nextFile,
              episode: nextEp,
            })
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

  // Public legal pages (/privacy, /terms, /polityka-prywatnosci, /warunki-korzystania) work without signing in
  if (legalRoute) {
    return (
      <LegalPage
        doc={legalRoute.doc}
        initialLang={legalRoute.lang}
        onNavigateDoc={navigateToLegal}
        onBack={exitLegalRoute}
      />
    );
  }

  // Phone-to-TV pairing approval page (/tv?code=XXXXXX)
  if (tvPairRoute.active) {
    return (
      <TvPairView
        initialCode={tvPairRoute.code}
        signedInEmail={user?.email}
        signedInName={user?.displayName}
        onBack={() => {
          window.history.pushState({}, '', '/');
          setTvPairRoute({ active: false, code: null });
        }}
      />
    );
  }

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
        forceSolid={driveNeedsReconnect}
      />

      {!needsAuth && driveNeedsReconnect && (
        <>
          <div className="fixed top-16 inset-x-0 z-30 bg-[#1a1308]/95 backdrop-blur-md border-b border-[#f2a93b]/35 shadow-lg">
            <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs sm:text-sm text-[#f5d59c]">
                Google Drive session expired — reconnect to stream or sync
              </p>
              <button
                type="button"
                disabled={isLoggingIn}
                onClick={() => void handleReconnectDrive()}
                className="px-3.5 py-1.5 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                {isLoggingIn ? 'Reconnecting…' : 'Reconnect Drive'}
              </button>
            </div>
          </div>
          <div className="h-[52px] sm:h-[44px]" aria-hidden="true" />
        </>
      )}

      {activeTab === 'folders' && (
        <FoldersView
          accessToken={driveCredential}
          userEmail={user?.email}
          userName={user?.displayName}
          isPersistentSession={isPersistentSession}
          offlineOAuthEnabled={offlineOAuthEnabled}
          connectedFolders={folders}
          syncSummary={syncSummary}
          isSyncing={isSyncing}
          syncProgressText={syncProgressText}
          syncFoundCount={syncFoundCount}
          settings={settings}
          cloudSyncEnabled={cloudSyncEnabled}
          cloudSyncStatus={cloudSyncStatus}
          cloudSyncError={cloudSyncError}
          lastCloudSyncAt={lastCloudSyncAt}
          onToggleCloudSync={handleToggleCloudSync}
          onCloudSyncNow={handleCloudSyncNow}
          onUpdateSettings={handleUpdateSettings}
          onSaveAndSyncFolders={handleSaveAndSyncFolders}
          onSyncNow={handleSyncNow}
          onClearHistory={handleClearHistory}
          onSignOut={handleSignOut}
          onAuthExpired={handleAuthExpired}
          onReconnectDrive={() => void handleReconnectDrive()}
          onOpenTvPair={() => {
            try {
              window.history.pushState({}, '', '/tv');
            } catch {
              // ignore
            }
            setTvPairRoute({ active: true, code: null });
          }}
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
              {/* Hero spotlight carousel on unfiltered Library home */}
              {activeTab === 'library' && !hasActiveFilters && spotlightSlides.length > 0 && (
                <SpotlightHero
                  sessionId={sessionId}
                  slides={spotlightSlides}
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
                          seriesProgress={getSeriesWatchStats(item, progressMap)}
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
              <div className={activeTab === 'library' && hasActiveFilters ? 'pt-28' : 'pt-4'}>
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
                  onOpenQuickSearch={() => setShowQuickSearch(true)}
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
                        seriesProgress={getSeriesWatchStats(item, progressMap)}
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
