import {
  ArtworkMetadata,
  Collection,
  ConnectedFolder,
  DEFAULT_ENHANCEMENTS,
  ItemUserMeta,
  MediaFile,
  PlayerEnhancements,
  PlayerSettings,
  SyncSummary,
  WatchProgress,
} from '../types';

const KEYS = {
  folders: 'lumaire.folders.v1',
  files: 'lumaire.files.v1',
  progress: 'lumaire.progress.v1',
  userMeta: 'lumaire.userMeta.v1',
  collections: 'lumaire.collections.v1',
  settings: 'lumaire.settings.v1',
  enhancements: 'lumaire.enhancements.v1',
  syncSummary: 'lumaire.syncSummary.v1',
  artwork: 'lumaire.artwork.v1',
  guestName: 'lumaire.guestName.v1',
  clientId: 'lumaire.clientId.v1',
  cloudSyncEnabled: 'lumaire.cloudSyncEnabled.v1',
  lastCloudSyncAt: 'lumaire.lastCloudSyncAt.v1',
  collectionTombstones: 'lumaire.collectionTombstones.v1',
  preferencesUpdatedAt: 'lumaire.preferencesUpdatedAt.v1',
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export const storage = {
  getFolders: (): ConnectedFolder[] => readJson<ConnectedFolder[]>(KEYS.folders, []),
  saveFolders: (folders: ConnectedFolder[]) => writeJson(KEYS.folders, folders),

  getFiles: (): MediaFile[] => readJson<MediaFile[]>(KEYS.files, []),
  saveFiles: (files: MediaFile[]) => writeJson(KEYS.files, files),

  getProgressMap: (): Record<string, WatchProgress> =>
    readJson<Record<string, WatchProgress>>(KEYS.progress, {}),
  saveProgressMap: (map: Record<string, WatchProgress>) => writeJson(KEYS.progress, map),

  getUserMetaMap: (): Record<string, ItemUserMeta> =>
    readJson<Record<string, ItemUserMeta>>(KEYS.userMeta, {}),
  saveUserMetaMap: (map: Record<string, ItemUserMeta>) => writeJson(KEYS.userMeta, map),

  getCollections: (): Collection[] => readJson<Collection[]>(KEYS.collections, []),
  saveCollections: (collections: Collection[]) => writeJson(KEYS.collections, collections),

  getCollectionTombstones: (): Record<string, number> =>
    readJson<Record<string, number>>(KEYS.collectionTombstones, {}),
  saveCollectionTombstones: (map: Record<string, number>) =>
    writeJson(KEYS.collectionTombstones, map),

  getSettings: (): PlayerSettings => {
    const saved = readJson<Partial<PlayerSettings>>(KEYS.settings, {});
    return {
      autoplayNext: saved.autoplayNext ?? true,
      defaultSpeed: typeof saved.defaultSpeed === 'number' ? saved.defaultSpeed : 1,
      rememberSubtitles: saved.rememberSubtitles ?? false,
      autoSkipIntro: Boolean(saved.autoSkipIntro),
      autoSkipRecap: Boolean(saved.autoSkipRecap),
    };
  },
  saveSettings: (settings: PlayerSettings) => writeJson(KEYS.settings, settings),

  getEnhancements: (): PlayerEnhancements => {
    const saved = readJson<Partial<PlayerEnhancements>>(KEYS.enhancements, {});
    return {
      subtitleStyle: {
        ...DEFAULT_ENHANCEMENTS.subtitleStyle,
        ...(saved.subtitleStyle || {}),
      },
      av: {
        ...DEFAULT_ENHANCEMENTS.av,
        ...(saved.av || {}),
      },
    };
  },
  saveEnhancements: (enh: PlayerEnhancements) => writeJson(KEYS.enhancements, enh),

  getPreferencesUpdatedAt: (): number => readJson<number>(KEYS.preferencesUpdatedAt, 0),
  savePreferencesUpdatedAt: (ts: number) => writeJson(KEYS.preferencesUpdatedAt, ts),

  getCloudSyncEnabled: (): boolean => readJson<boolean>(KEYS.cloudSyncEnabled, true),
  saveCloudSyncEnabled: (enabled: boolean) => writeJson(KEYS.cloudSyncEnabled, enabled),

  getLastCloudSyncAt: (): number | null => readJson<number | null>(KEYS.lastCloudSyncAt, null),
  saveLastCloudSyncAt: (ts: number | null) => writeJson(KEYS.lastCloudSyncAt, ts),

  getGuestName: (): string => readJson<string>(KEYS.guestName, ''),
  saveGuestName: (name: string) => writeJson(KEYS.guestName, name),

  getOrCreateClientId: (): string => {
    const existing = readJson<string>(KEYS.clientId, '');
    if (existing) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `c-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    writeJson(KEYS.clientId, generated);
    return generated;
  },

  getSyncSummary: (): SyncSummary | null => readJson<SyncSummary | null>(KEYS.syncSummary, null),
  saveSyncSummary: (summary: SyncSummary | null) => writeJson(KEYS.syncSummary, summary),

  getArtworkMap: (): Record<string, ArtworkMetadata> =>
    readJson<Record<string, ArtworkMetadata>>(KEYS.artwork, {}),
  saveArtworkMap: (map: Record<string, ArtworkMetadata>) => writeJson(KEYS.artwork, map),

  clearWatchHistory: () => {
    window.localStorage.removeItem(KEYS.progress);
  },

  clearLibraryCache: () => {
    window.localStorage.removeItem(KEYS.files);
    window.localStorage.removeItem(KEYS.folders);
    window.localStorage.removeItem(KEYS.syncSummary);
  },

  clearAccountData: () => {
    for (const key of [
      KEYS.folders,
      KEYS.files,
      KEYS.progress,
      KEYS.userMeta,
      KEYS.collections,
      KEYS.settings,
      KEYS.enhancements,
      KEYS.syncSummary,
      KEYS.artwork,
      KEYS.cloudSyncEnabled,
      KEYS.lastCloudSyncAt,
      KEYS.collectionTombstones,
      KEYS.preferencesUpdatedAt,
    ]) {
      window.localStorage.removeItem(key);
    }
  },
};
