import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ArtworkMetadata,
  Collection,
  ConnectedFolder,
  DEFAULT_ENHANCEMENTS,
  ItemUserMeta,
  LibraryItem,
  PlayerEnhancements,
  PlayerSettings,
  SeriesStateRecord,
  WatchProgress,
} from '../types';
import { auth, db } from './auth';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isQuotaExceededError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes('quota exceeded');
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const IMDB_ID_RE = /^tt[0-9]{4,12}$/;
const SUB_SIZES = new Set(['sm', 'md', 'lg', 'xl']);
const SUB_COLORS = new Set(['#ffffff', '#f2a93b', '#e5e7eb', '#93c5fd']);
const SUB_BG = new Set(['none', 'soft', 'solid']);
const PACE_SET = new Set(['Contemplative', 'Steady', 'Brisk']);
const MOOD_SET = new Set(['Light', 'Warm', 'Atmospheric', 'Intense']);
const COMPLEXITY_SET = new Set(['Relaxed', 'Layered', 'Dense']);

export function encodeSyncDocId(rawId: string): string {
  const cleaned = rawId
    .replace(/:/g, '__')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  if (cleaned && VALID_ID_RE.test(cleaned)) return cleaned;
  let hash = 0;
  for (let i = 0; i < rawId.length; i++) {
    hash = ((hash << 5) - hash + rawId.charCodeAt(i)) | 0;
  }
  return `id_${Math.abs(hash).toString(36)}`;
}

function clamp(num: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function trimStr(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : undefined;
}

function sanitizeUrl(val: unknown, maxLen = 1000): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim().slice(0, maxLen);
  if (!trimmed) return undefined;
  if (trimmed.startsWith('https://') || trimmed.startsWith('/api/metadata/')) {
    return trimmed;
  }
  return undefined;
}

function sanitizeStringArray(arr: unknown, maxItems: number, maxLen = 180): string[] {
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const entry of arr) {
    if (typeof entry !== 'string') continue;
    const t = entry.trim().slice(0, maxLen);
    if (!t) continue;
    out.push(t);
    if (out.length >= maxItems) break;
  }
  return out;
}

function buildPreferencesDoc(
  uid: string,
  settings: PlayerSettings,
  enhancements: PlayerEnhancements,
  folders: ConnectedFolder[],
  updatedAt: number
) {
  const safeFolders = folders.slice(0, 50).map((f) => {
    const out: Record<string, string | boolean> = {
      id: String(f.id || '').slice(0, 128),
      name: String(f.name || 'Folder').slice(0, 200),
      selectedAt: String(f.selectedAt || new Date().toISOString()).slice(0, 64),
    };
    if (f.driveName) out.driveName = String(f.driveName).slice(0, 160);
    if (typeof f.isAllVideos === 'boolean') out.isAllVideos = f.isAllVideos;
    if (f.lastSyncedAt) out.lastSyncedAt = String(f.lastSyncedAt).slice(0, 64);
    return out;
  });

  const size = SUB_SIZES.has(enhancements.subtitleStyle.size)
    ? enhancements.subtitleStyle.size
    : DEFAULT_ENHANCEMENTS.subtitleStyle.size;
  const color = SUB_COLORS.has(enhancements.subtitleStyle.color)
    ? enhancements.subtitleStyle.color
    : DEFAULT_ENHANCEMENTS.subtitleStyle.color;
  const bg = SUB_BG.has(enhancements.subtitleStyle.bgOpacity)
    ? enhancements.subtitleStyle.bgOpacity
    : DEFAULT_ENHANCEMENTS.subtitleStyle.bgOpacity;

  return {
    ownerId: uid,
    schemaVersion: 1,
    autoplayNext: Boolean(settings.autoplayNext),
    defaultSpeed: clamp(Number(settings.defaultSpeed), 0.25, 4, 1),
    rememberSubtitles: Boolean(settings.rememberSubtitles),
    autoSkipIntro: Boolean(settings.autoSkipIntro),
    autoSkipRecap: Boolean(settings.autoSkipRecap),
    subtitleSize: size,
    subtitleColor: color,
    subtitleBgOpacity: bg,
    subtitleDelaySec: clamp(Number(enhancements.subtitleStyle.delaySec), -30, 30, 0),
    audioBoost: clamp(Number(enhancements.av.audioBoost), 1, 2.5, 1),
    stereoPan: clamp(Number(enhancements.av.stereoPan), -1, 1, 0),
    brightness: clamp(Number(enhancements.av.brightness), 0.5, 1.8, 1),
    contrast: clamp(Number(enhancements.av.contrast), 0.5, 1.8, 1),
    saturation: clamp(Number(enhancements.av.saturation), 0, 2, 1),
    warmth: clamp(Number(enhancements.av.warmth), 0, 0.6, 0),
    connectedFolders: safeFolders,
    updatedAt: Math.max(0, Math.round(updatedAt)),
    serverUpdatedAt: serverTimestamp(),
  };
}

function parsePreferencesDoc(data: Record<string, unknown>): {
  settings: PlayerSettings;
  enhancements: PlayerEnhancements;
  folders: ConnectedFolder[];
  updatedAt: number;
} {
  const foldersRaw = Array.isArray(data.connectedFolders) ? data.connectedFolders : [];
  const folders: ConnectedFolder[] = [];
  for (const raw of foldersRaw.slice(0, 50)) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    if (typeof obj.id !== 'string' || typeof obj.name !== 'string') continue;
    folders.push({
      id: obj.id,
      name: obj.name,
      driveName: typeof obj.driveName === 'string' ? obj.driveName : undefined,
      isAllVideos: typeof obj.isAllVideos === 'boolean' ? obj.isAllVideos : undefined,
      selectedAt: typeof obj.selectedAt === 'string' ? obj.selectedAt : new Date().toISOString(),
      lastSyncedAt: typeof obj.lastSyncedAt === 'string' ? obj.lastSyncedAt : undefined,
    });
  }

  return {
    settings: {
      autoplayNext: Boolean(data.autoplayNext ?? true),
      defaultSpeed: clamp(Number(data.defaultSpeed), 0.25, 4, 1),
      rememberSubtitles: Boolean(data.rememberSubtitles ?? false),
      autoSkipIntro: Boolean(data.autoSkipIntro ?? false),
      autoSkipRecap: Boolean(data.autoSkipRecap ?? false),
    },
    enhancements: {
      subtitleStyle: {
        size: (SUB_SIZES.has(String(data.subtitleSize))
          ? data.subtitleSize
          : 'md') as PlayerEnhancements['subtitleStyle']['size'],
        color: (SUB_COLORS.has(String(data.subtitleColor))
          ? data.subtitleColor
          : '#ffffff') as PlayerEnhancements['subtitleStyle']['color'],
        bgOpacity: (SUB_BG.has(String(data.subtitleBgOpacity))
          ? data.subtitleBgOpacity
          : 'soft') as PlayerEnhancements['subtitleStyle']['bgOpacity'],
        delaySec: clamp(Number(data.subtitleDelaySec), -30, 30, 0),
      },
      av: {
        audioBoost: clamp(Number(data.audioBoost), 1, 2.5, 1),
        stereoPan: clamp(Number(data.stereoPan), -1, 1, 0),
        brightness: clamp(Number(data.brightness), 0.5, 1.8, 1),
        contrast: clamp(Number(data.contrast), 0.5, 1.8, 1),
        saturation: clamp(Number(data.saturation), 0, 2, 1),
        warmth: clamp(Number(data.warmth), 0, 0.6, 0),
      },
    },
    folders,
    updatedAt: Math.max(0, Number(data.updatedAt) || 0),
  };
}

function buildProgressDoc(uid: string, prog: WatchProgress) {
  const fileId = encodeSyncDocId(prog.fileId);
  const out: Record<string, unknown> = {
    ownerId: uid,
    fileId,
    positionSec: clamp(Number(prog.positionSec), 0, 604800, 0),
    durationSec: clamp(Number(prog.durationSec), 0, 604800, 0),
    completed: Boolean(prog.completed),
    updatedAt: Math.max(0, Math.round(prog.updatedAt || Date.now())),
    serverUpdatedAt: serverTimestamp(),
  };
  if (prog.mediaKind === 'movie' || prog.mediaKind === 'series') out.mediaKind = prog.mediaKind;
  const title = trimStr(prog.title, 240);
  if (title) out.title = title;
  const itemKey = trimStr(prog.itemKey, 180);
  if (itemKey) out.itemKey = itemKey;
  const seriesKey = trimStr(prog.seriesKey, 180);
  if (seriesKey) out.seriesKey = seriesKey;
  if (typeof prog.seasonNumber === 'number' && Number.isFinite(prog.seasonNumber)) {
    out.seasonNumber = clamp(prog.seasonNumber, 0, 500, 0);
  }
  if (typeof prog.episodeNumber === 'number' && Number.isFinite(prog.episodeNumber)) {
    out.episodeNumber = clamp(prog.episodeNumber, 0, 5000, 0);
  }
  const epTitle = trimStr(prog.episodeTitle, 240);
  if (epTitle) out.episodeTitle = epTitle;
  return { docId: fileId, payload: out };
}

function parseProgressDoc(data: Record<string, unknown>): WatchProgress | null {
  if (typeof data.fileId !== 'string' || !data.fileId) return null;
  const prog: WatchProgress = {
    fileId: data.fileId,
    positionSec: clamp(Number(data.positionSec), 0, 604800, 0),
    durationSec: clamp(Number(data.durationSec), 0, 604800, 0),
    completed: Boolean(data.completed),
    updatedAt: Math.max(0, Number(data.updatedAt) || 0),
  };
  if (data.mediaKind === 'movie' || data.mediaKind === 'series') prog.mediaKind = data.mediaKind;
  if (typeof data.title === 'string') prog.title = data.title;
  if (typeof data.itemKey === 'string') prog.itemKey = data.itemKey;
  if (typeof data.seriesKey === 'string') prog.seriesKey = data.seriesKey;
  if (typeof data.seasonNumber === 'number') prog.seasonNumber = data.seasonNumber;
  if (typeof data.episodeNumber === 'number') prog.episodeNumber = data.episodeNumber;
  if (typeof data.episodeTitle === 'string') prog.episodeTitle = data.episodeTitle;
  return prog;
}

function buildSeriesStateDoc(uid: string, state: SeriesStateRecord) {
  const docId = encodeSyncDocId(state.seriesKey);
  const out: Record<string, unknown> = {
    ownerId: uid,
    seriesKey: String(state.seriesKey).slice(0, 180),
    seriesTitle: String(state.seriesTitle || 'Series').slice(0, 240),
    completedCount: clamp(Math.round(Number(state.completedCount) || 0), 0, 20000, 0),
    updatedAt: Math.max(0, Math.round(state.updatedAt || Date.now())),
    serverUpdatedAt: serverTimestamp(),
  };
  const lastFileId = trimStr(state.lastFileId, 128);
  if (lastFileId) out.lastFileId = lastFileId;
  if (typeof state.lastSeason === 'number' && Number.isFinite(state.lastSeason)) {
    out.lastSeason = clamp(state.lastSeason, 0, 500, 0);
  }
  if (typeof state.lastEpisode === 'number' && Number.isFinite(state.lastEpisode)) {
    out.lastEpisode = clamp(state.lastEpisode, 0, 5000, 0);
  }
  const nextFileId = trimStr(state.nextFileId, 128);
  if (nextFileId) out.nextFileId = nextFileId;
  if (typeof state.nextSeason === 'number' && Number.isFinite(state.nextSeason)) {
    out.nextSeason = clamp(state.nextSeason, 0, 500, 0);
  }
  if (typeof state.nextEpisode === 'number' && Number.isFinite(state.nextEpisode)) {
    out.nextEpisode = clamp(state.nextEpisode, 0, 5000, 0);
  }
  return { docId, payload: out };
}

function buildCollectionDoc(uid: string, col: Collection, deleted: boolean, updatedAt: number) {
  const docId = encodeSyncDocId(col.id);
  const out: Record<string, unknown> = {
    ownerId: uid,
    id: docId,
    name: String(col.name || 'Collection').trim().slice(0, 120) || 'Collection',
    itemIds: sanitizeStringArray(col.itemIds, 250, 180),
    createdAt: Math.max(0, Math.round(col.createdAt || updatedAt)),
    updatedAt: Math.max(0, Math.round(updatedAt)),
    deleted: Boolean(deleted),
    serverUpdatedAt: serverTimestamp(),
  };
  const desc = trimStr(col.description, 500);
  if (desc) out.description = desc;
  return { docId, payload: out };
}

function parseCollectionDoc(data: Record<string, unknown>): (Collection & { deleted: boolean; updatedAt: number }) | null {
  if (typeof data.id !== 'string' || typeof data.name !== 'string') return null;
  return {
    id: data.id,
    name: data.name,
    description: typeof data.description === 'string' ? data.description : undefined,
    itemIds: sanitizeStringArray(data.itemIds, 250, 180),
    createdAt: Math.max(0, Number(data.createdAt) || 0),
    updatedAt: Math.max(0, Number(data.updatedAt) || 0),
    deleted: Boolean(data.deleted),
  };
}

function buildItemMetaDoc(uid: string, itemId: string, meta: ItemUserMeta, updatedAt: number) {
  const docId = encodeSyncDocId(itemId);
  const out: Record<string, unknown> = {
    ownerId: uid,
    itemId: String(itemId).slice(0, 180),
    updatedAt: Math.max(0, Math.round(updatedAt)),
    serverUpdatedAt: serverTimestamp(),
  };
  const title = trimStr(meta.title, 240);
  if (title) out.title = title;
  if (typeof meta.year === 'number' && Number.isFinite(meta.year) && meta.year >= 1880 && meta.year <= 2100) {
    out.year = Math.round(meta.year);
  }
  const overview = trimStr(meta.overview, 2000);
  if (overview) out.overview = overview;
  const directorNote = trimStr(meta.directorNote, 1000);
  if (directorNote) out.directorNote = directorNote;
  const genres = sanitizeStringArray(meta.genres, 20, 60);
  if (genres.length > 0) out.genres = genres;
  if (meta.dimensions?.pace && PACE_SET.has(meta.dimensions.pace)) out.pace = meta.dimensions.pace;
  if (meta.dimensions?.mood && MOOD_SET.has(meta.dimensions.mood)) out.mood = meta.dimensions.mood;
  if (meta.dimensions?.complexity && COMPLEXITY_SET.has(meta.dimensions.complexity)) {
    out.complexity = meta.dimensions.complexity;
  }
  if (typeof meta.manuallyTagged === 'boolean') out.manuallyTagged = meta.manuallyTagged;
  return { docId, payload: out };
}

function parseItemMetaDoc(data: Record<string, unknown>): { itemId: string; meta: ItemUserMeta } | null {
  if (typeof data.itemId !== 'string' || !data.itemId) return null;
  const dimensions: ItemUserMeta['dimensions'] = {};
  if (typeof data.pace === 'string' && PACE_SET.has(data.pace)) {
    dimensions.pace = data.pace as NonNullable<ItemUserMeta['dimensions']>['pace'];
  }
  if (typeof data.mood === 'string' && MOOD_SET.has(data.mood)) {
    dimensions.mood = data.mood as NonNullable<ItemUserMeta['dimensions']>['mood'];
  }
  if (typeof data.complexity === 'string' && COMPLEXITY_SET.has(data.complexity)) {
    dimensions.complexity = data.complexity as NonNullable<ItemUserMeta['dimensions']>['complexity'];
  }
  return {
    itemId: data.itemId,
    meta: {
      title: typeof data.title === 'string' ? data.title : undefined,
      year: typeof data.year === 'number' ? data.year : undefined,
      overview: typeof data.overview === 'string' ? data.overview : undefined,
      directorNote: typeof data.directorNote === 'string' ? data.directorNote : undefined,
      genres: sanitizeStringArray(data.genres, 20, 60),
      dimensions: Object.keys(dimensions).length > 0 ? dimensions : undefined,
      manuallyTagged: typeof data.manuallyTagged === 'boolean' ? data.manuallyTagged : undefined,
      updatedAt: Math.max(0, Number(data.updatedAt) || 0),
    },
  };
}

function buildArtworkDoc(uid: string, itemId: string, art: ArtworkMetadata, updatedAt: number) {
  const docId = encodeSyncDocId(itemId);
  const out: Record<string, unknown> = {
    ownerId: uid,
    itemId: String(itemId).slice(0, 180),
    found: Boolean(art.found),
    fetchedAt: Math.max(0, Math.round(art.fetchedAt || updatedAt)),
    updatedAt: Math.max(0, Math.round(updatedAt)),
    serverUpdatedAt: serverTimestamp(),
  };
  if (typeof art.imdbId === 'string' && IMDB_ID_RE.test(art.imdbId.trim().toLowerCase())) {
    out.imdbId = art.imdbId.trim().toLowerCase();
  }
  const matchedTitle = trimStr(art.matchedTitle, 240);
  if (matchedTitle) out.matchedTitle = matchedTitle;
  const posterUrl = sanitizeUrl(art.posterUrl, 1000);
  if (posterUrl) out.posterUrl = posterUrl;
  const backdropUrl = sanitizeUrl(art.backdropUrl, 1000);
  if (backdropUrl) out.backdropUrl = backdropUrl;
  const overview = trimStr(art.overview, 2500);
  if (overview) out.overview = overview;
  const cast = trimStr(art.cast, 500);
  if (cast) out.cast = cast;
  const genres = sanitizeStringArray(art.genres, 20, 60);
  if (genres.length > 0) out.genres = genres;
  if (typeof art.year === 'number' && Number.isFinite(art.year) && art.year >= 1880 && art.year <= 2100) {
    out.year = Math.round(art.year);
  }
  if (typeof art.manualMatch === 'boolean') out.manualMatch = art.manualMatch;
  return { docId, payload: out };
}

function parseArtworkDoc(data: Record<string, unknown>): { itemId: string; art: ArtworkMetadata } | null {
  if (typeof data.itemId !== 'string' || !data.itemId) return null;
  return {
    itemId: data.itemId,
    art: {
      imdbId: typeof data.imdbId === 'string' ? data.imdbId : undefined,
      matchedTitle: typeof data.matchedTitle === 'string' ? data.matchedTitle : undefined,
      posterUrl: sanitizeUrl(data.posterUrl),
      backdropUrl: sanitizeUrl(data.backdropUrl),
      overview: typeof data.overview === 'string' ? data.overview : undefined,
      cast: typeof data.cast === 'string' ? data.cast : undefined,
      genres: sanitizeStringArray(data.genres, 20, 60),
      year: typeof data.year === 'number' ? data.year : undefined,
      manualMatch: typeof data.manualMatch === 'boolean' ? data.manualMatch : undefined,
      found: Boolean(data.found),
      fetchedAt: Math.max(0, Number(data.fetchedAt) || 0),
      updatedAt: Math.max(0, Number(data.updatedAt) || 0),
    },
  };
}

export function computeSeriesStateRecord(
  item: LibraryItem,
  progressMap: Record<string, WatchProgress>
): SeriesStateRecord | null {
  if (item.kind !== 'series') return null;
  const episodes = item.seasons.flatMap((s) => s.episodes);
  if (episodes.length === 0) return null;

  let completedCount = 0;
  let lastWatchedEp = episodes[0];
  let lastUpdatedAt = 0;
  let nextUnwatchedEp = episodes.find((ep) => !progressMap[ep.id]?.completed);

  for (const ep of episodes) {
    const p = progressMap[ep.id];
    if (!p) continue;
    if (p.completed) completedCount += 1;
    if (p.updatedAt >= lastUpdatedAt) {
      lastUpdatedAt = p.updatedAt;
      lastWatchedEp = ep;
    }
  }

  if (lastUpdatedAt === 0) return null;

  // Prefer the episode immediately after the last watched episode if incomplete
  if (progressMap[lastWatchedEp.id]?.completed) {
    const idx = episodes.findIndex((ep) => ep.id === lastWatchedEp.id);
    if (idx >= 0) {
      const after = episodes.slice(idx + 1).find((ep) => !progressMap[ep.id]?.completed);
      if (after) nextUnwatchedEp = after;
    }
  } else {
    nextUnwatchedEp = lastWatchedEp;
  }

  return {
    seriesKey: item.id,
    seriesTitle: item.title,
    lastFileId: lastWatchedEp.id,
    lastSeason: lastWatchedEp.seasonNumber,
    lastEpisode: lastWatchedEp.episodeNumber,
    nextFileId: nextUnwatchedEp?.id,
    nextSeason: nextUnwatchedEp?.seasonNumber,
    nextEpisode: nextUnwatchedEp?.episodeNumber,
    completedCount,
    updatedAt: lastUpdatedAt,
  };
}

export interface LocalSyncSnapshot {
  settings: PlayerSettings;
  enhancements: PlayerEnhancements;
  folders: ConnectedFolder[];
  preferencesUpdatedAt: number;
  progressMap: Record<string, WatchProgress>;
  collections: Collection[];
  collectionTombstones: Record<string, number>;
  userMetaMap: Record<string, ItemUserMeta>;
  artworkMap: Record<string, ArtworkMetadata>;
}

export interface MergedSyncResult {
  settings: PlayerSettings;
  enhancements: PlayerEnhancements;
  folders: ConnectedFolder[];
  preferencesUpdatedAt: number;
  progressMap: Record<string, WatchProgress>;
  collections: Collection[];
  collectionTombstones: Record<string, number>;
  userMetaMap: Record<string, ItemUserMeta>;
  artworkMap: Record<string, ArtworkMetadata>;
  pushedCount: number;
  pulledCount: number;
}

export async function mergeWithCloud(
  uid: string,
  local: LocalSyncSnapshot
): Promise<MergedSyncResult> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('Authentication required for cloud sync.');
  }

  const prefPath = `users/${uid}/config/preferences`;
  const progPath = `users/${uid}/progress`;
  const colPath = `users/${uid}/collections`;
  const metaPath = `users/${uid}/itemMeta`;
  const artPath = `users/${uid}/artwork`;

  let pulledCount = 0;
  let pushedCount = 0;

  // Read remote state using bounded queries
  const [prefSnap, progSnap, colSnap, metaSnap, artSnap] = await Promise.all([
    getDoc(doc(db, 'users', uid, 'config', 'preferences')).catch((e) =>
      handleFirestoreError(e, OperationType.GET, prefPath)
    ),
    getDocs(query(collection(db, progPath), where('ownerId', '==', uid), limit(500))).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, progPath)
    ),
    getDocs(query(collection(db, colPath), where('ownerId', '==', uid), limit(200))).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, colPath)
    ),
    getDocs(query(collection(db, metaPath), where('ownerId', '==', uid), limit(500))).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, metaPath)
    ),
    getDocs(query(collection(db, artPath), where('ownerId', '==', uid), limit(500))).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, artPath)
    ),
  ]);

  const batchOps: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];

  // 1. Preferences + connected folders
  let mergedSettings = local.settings;
  let mergedEnhancements = local.enhancements;
  let mergedFolders = local.folders;
  let mergedPrefTs = local.preferencesUpdatedAt || 0;

  if (prefSnap.exists()) {
    const remote = parsePreferencesDoc(prefSnap.data() as Record<string, unknown>);
    if (remote.updatedAt >= mergedPrefTs) {
      mergedSettings = remote.settings;
      mergedEnhancements = remote.enhancements;
      mergedFolders = remote.folders;
      mergedPrefTs = remote.updatedAt;
      pulledCount += 1;
    } else {
      batchOps.push({
        ref: doc(db, 'users', uid, 'config', 'preferences'),
        data: buildPreferencesDoc(uid, mergedSettings, mergedEnhancements, mergedFolders, mergedPrefTs),
      });
      pushedCount += 1;
    }
  } else if (mergedFolders.length > 0 || mergedPrefTs > 0) {
    const ts = mergedPrefTs || Date.now();
    mergedPrefTs = ts;
    batchOps.push({
      ref: doc(db, 'users', uid, 'config', 'preferences'),
      data: buildPreferencesDoc(uid, mergedSettings, mergedEnhancements, mergedFolders, ts),
    });
    pushedCount += 1;
  }

  // 2. Watch progress
  const mergedProgress: Record<string, WatchProgress> = { ...local.progressMap };
  const remoteProgressIds = new Set<string>();
  progSnap.forEach((snap) => {
    const remote = parseProgressDoc(snap.data() as Record<string, unknown>);
    if (!remote) return;
    remoteProgressIds.add(remote.fileId);
    const localItem = mergedProgress[remote.fileId];
    if (!localItem || remote.updatedAt > localItem.updatedAt) {
      mergedProgress[remote.fileId] = remote;
      pulledCount += 1;
    } else if (localItem.updatedAt > remote.updatedAt) {
      const built = buildProgressDoc(uid, localItem);
      batchOps.push({ ref: doc(db, progPath, built.docId), data: built.payload });
      pushedCount += 1;
    }
  });
  for (const [fileId, localItem] of Object.entries(local.progressMap)) {
    if (!remoteProgressIds.has(fileId)) {
      const built = buildProgressDoc(uid, localItem);
      batchOps.push({ ref: doc(db, progPath, built.docId), data: built.payload });
      pushedCount += 1;
    }
  }

  // 3. Collections (with soft-delete tombstones)
  const localColMap = new Map<string, Collection>();
  local.collections.forEach((c) => localColMap.set(encodeSyncDocId(c.id), c));
  const mergedTombstones: Record<string, number> = { ...local.collectionTombstones };
  const mergedColMap = new Map<string, Collection>();
  const remoteColIds = new Set<string>();

  colSnap.forEach((snap) => {
    const remote = parseCollectionDoc(snap.data() as Record<string, unknown>);
    if (!remote) return;
    remoteColIds.add(remote.id);
    const localCol = localColMap.get(remote.id);
    const localTombTs = mergedTombstones[remote.id] || 0;
    const localTs = Math.max(localCol?.updatedAt || localCol?.createdAt || 0, localTombTs);

    if (remote.updatedAt >= localTs) {
      if (remote.deleted) {
        mergedTombstones[remote.id] = remote.updatedAt;
      } else {
        delete mergedTombstones[remote.id];
        mergedColMap.set(remote.id, {
          id: remote.id,
          name: remote.name,
          description: remote.description,
          itemIds: remote.itemIds,
          createdAt: remote.createdAt,
          updatedAt: remote.updatedAt,
        });
      }
      pulledCount += 1;
    } else if (localTombTs >= (localCol?.updatedAt || localCol?.createdAt || 0)) {
      const built = buildCollectionDoc(
        uid,
        localCol || { id: remote.id, name: remote.name, itemIds: [], createdAt: remote.createdAt },
        true,
        localTombTs
      );
      batchOps.push({ ref: doc(db, colPath, built.docId), data: built.payload });
      pushedCount += 1;
    } else if (localCol) {
      mergedColMap.set(remote.id, localCol);
      const built = buildCollectionDoc(uid, localCol, false, localCol.updatedAt || localCol.createdAt);
      batchOps.push({ ref: doc(db, colPath, built.docId), data: built.payload });
      pushedCount += 1;
    }
  });
  for (const [docId, localCol] of localColMap.entries()) {
    if (!remoteColIds.has(docId)) {
      const tombTs = mergedTombstones[docId] || 0;
      const localTs = localCol.updatedAt || localCol.createdAt || Date.now();
      if (tombTs >= localTs) continue;
      mergedColMap.set(docId, { ...localCol, id: docId, updatedAt: localTs });
      const built = buildCollectionDoc(uid, { ...localCol, id: docId }, false, localTs);
      batchOps.push({ ref: doc(db, colPath, built.docId), data: built.payload });
      pushedCount += 1;
    }
  }

  // 4. Item metadata & Dimensions
  const mergedMeta: Record<string, ItemUserMeta> = { ...local.userMetaMap };
  const remoteMetaIds = new Set<string>();
  metaSnap.forEach((snap) => {
    const parsed = parseItemMetaDoc(snap.data() as Record<string, unknown>);
    if (!parsed) return;
    remoteMetaIds.add(parsed.itemId);
    const localItem = mergedMeta[parsed.itemId];
    const localTs = localItem?.updatedAt || 0;
    const remoteTs = parsed.meta.updatedAt || 0;
    if (!localItem || remoteTs >= localTs) {
      mergedMeta[parsed.itemId] = parsed.meta;
      pulledCount += 1;
    } else {
      const built = buildItemMetaDoc(uid, parsed.itemId, localItem, localTs);
      batchOps.push({ ref: doc(db, metaPath, built.docId), data: built.payload });
      pushedCount += 1;
    }
  });
  for (const [itemId, localItem] of Object.entries(local.userMetaMap)) {
    if (!remoteMetaIds.has(itemId)) {
      const ts = localItem.updatedAt || Date.now();
      const built = buildItemMetaDoc(uid, itemId, localItem, ts);
      batchOps.push({ ref: doc(db, metaPath, built.docId), data: built.payload });
      pushedCount += 1;
    }
  }

  // 5. Artwork / IMDb matches (preserve local episode stills!)
  const mergedArtwork: Record<string, ArtworkMetadata> = { ...local.artworkMap };
  const remoteArtIds = new Set<string>();
  artSnap.forEach((snap) => {
    const parsed = parseArtworkDoc(snap.data() as Record<string, unknown>);
    if (!parsed) return;
    remoteArtIds.add(parsed.itemId);
    const localItem = mergedArtwork[parsed.itemId];
    const localTs = localItem?.updatedAt || localItem?.fetchedAt || 0;
    const remoteTs = parsed.art.updatedAt || parsed.art.fetchedAt || 0;
    const shouldTakeRemote =
      !localItem ||
      (parsed.art.manualMatch && !localItem.manualMatch) ||
      remoteTs > localTs;

    if (shouldTakeRemote) {
      mergedArtwork[parsed.itemId] = {
        ...parsed.art,
        // Keep cached episode stills if IMDb ID matches
        episodes:
          localItem?.imdbId && localItem.imdbId === parsed.art.imdbId
            ? localItem.episodes
            : undefined,
      };
      pulledCount += 1;
    } else if (localItem && localItem.found && (localItem.manualMatch || localTs > remoteTs)) {
      const built = buildArtworkDoc(uid, parsed.itemId, localItem, localTs || Date.now());
      batchOps.push({ ref: doc(db, artPath, built.docId), data: built.payload });
      pushedCount += 1;
    }
  });
  for (const [itemId, localItem] of Object.entries(local.artworkMap)) {
    if (!remoteArtIds.has(itemId) && localItem.found && localItem.manualMatch) {
      const ts = localItem.updatedAt || localItem.fetchedAt || Date.now();
      const built = buildArtworkDoc(uid, itemId, localItem, ts);
      batchOps.push({ ref: doc(db, artPath, built.docId), data: built.payload });
      pushedCount += 1;
    }
  }

  // Commit pushed local records in chunks of 400
  for (let i = 0; i < batchOps.length; i += 400) {
    const chunk = batchOps.slice(i, i + 400);
    const wb = writeBatch(db);
    for (const op of chunk) {
      wb.set(op.ref, op.data);
    }
    try {
      await wb.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/batch`);
    }
  }

  return {
    settings: mergedSettings,
    enhancements: mergedEnhancements,
    folders: mergedFolders,
    preferencesUpdatedAt: mergedPrefTs,
    progressMap: mergedProgress,
    collections: Array.from(mergedColMap.values()).sort((a, b) => b.createdAt - a.createdAt),
    collectionTombstones: mergedTombstones,
    userMetaMap: mergedMeta,
    artworkMap: mergedArtwork,
    pushedCount,
    pulledCount,
  };
}

export async function pushPreferencesToCloud(
  uid: string,
  settings: PlayerSettings,
  enhancements: PlayerEnhancements,
  folders: ConnectedFolder[],
  updatedAt: number
): Promise<void> {
  const path = `users/${uid}/config/preferences`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'config', 'preferences'),
      buildPreferencesDoc(uid, settings, enhancements, folders, updatedAt)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushProgressToCloud(uid: string, prog: WatchProgress): Promise<void> {
  const built = buildProgressDoc(uid, prog);
  const path = `users/${uid}/progress/${built.docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'progress', built.docId), built.payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteProgressFromCloud(uid: string, fileId: string): Promise<void> {
  const docId = encodeSyncDocId(fileId);
  const path = `users/${uid}/progress/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'progress', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function pushSeriesStateToCloud(uid: string, state: SeriesStateRecord): Promise<void> {
  const built = buildSeriesStateDoc(uid, state);
  const path = `users/${uid}/seriesState/${built.docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'seriesState', built.docId), built.payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushCollectionToCloud(
  uid: string,
  col: Collection,
  deleted: boolean,
  updatedAt: number
): Promise<void> {
  const built = buildCollectionDoc(uid, col, deleted, updatedAt);
  const path = `users/${uid}/collections/${built.docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'collections', built.docId), built.payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushItemMetaToCloud(
  uid: string,
  itemId: string,
  meta: ItemUserMeta,
  updatedAt: number
): Promise<void> {
  const built = buildItemMetaDoc(uid, itemId, meta, updatedAt);
  const path = `users/${uid}/itemMeta/${built.docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'itemMeta', built.docId), built.payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushArtworkToCloud(
  uid: string,
  itemId: string,
  art: ArtworkMetadata,
  updatedAt: number
): Promise<void> {
  const built = buildArtworkDoc(uid, itemId, art, updatedAt);
  const path = `users/${uid}/artwork/${built.docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'artwork', built.docId), built.payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface LiveSyncCallbacks {
  onPreferences: (data: ReturnType<typeof parsePreferencesDoc>) => void;
  onProgressChanges: (upserts: WatchProgress[], deletes: string[]) => void;
  onCollectionChanges: (
    upserts: Array<Collection & { deleted: boolean; updatedAt: number }>
  ) => void;
  onMetaChanges: (upserts: Array<{ itemId: string; meta: ItemUserMeta }>) => void;
  onArtworkChanges: (upserts: Array<{ itemId: string; art: ArtworkMetadata }>) => void;
  onError: (err: unknown) => void;
}

export function subscribeToCloudSync(uid: string, callbacks: LiveSyncCallbacks): () => void {
  const unsubs: Array<() => void> = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'users', uid, 'config', 'preferences'),
      (snap) => {
        if (snap.metadata.hasPendingWrites || !snap.exists()) return;
        callbacks.onPreferences(parsePreferencesDoc(snap.data() as Record<string, unknown>));
      },
      (err) => callbacks.onError(err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, `users/${uid}/progress`), where('ownerId', '==', uid), limit(500)),
      (snap) => {
        if (snap.metadata.hasPendingWrites) return;
        const upserts: WatchProgress[] = [];
        const deletes: string[] = [];
        for (const change of snap.docChanges()) {
          if (change.type === 'removed') {
            deletes.push(change.doc.id);
          } else {
            const parsed = parseProgressDoc(change.doc.data() as Record<string, unknown>);
            if (parsed) upserts.push(parsed);
          }
        }
        if (upserts.length > 0 || deletes.length > 0) {
          callbacks.onProgressChanges(upserts, deletes);
        }
      },
      (err) => callbacks.onError(err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, `users/${uid}/collections`), where('ownerId', '==', uid), limit(200)),
      (snap) => {
        if (snap.metadata.hasPendingWrites) return;
        const upserts: Array<Collection & { deleted: boolean; updatedAt: number }> = [];
        for (const change of snap.docChanges()) {
          if (change.type === 'removed') continue;
          const parsed = parseCollectionDoc(change.doc.data() as Record<string, unknown>);
          if (parsed) upserts.push(parsed);
        }
        if (upserts.length > 0) callbacks.onCollectionChanges(upserts);
      },
      (err) => callbacks.onError(err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, `users/${uid}/itemMeta`), where('ownerId', '==', uid), limit(500)),
      (snap) => {
        if (snap.metadata.hasPendingWrites) return;
        const upserts: Array<{ itemId: string; meta: ItemUserMeta }> = [];
        for (const change of snap.docChanges()) {
          if (change.type === 'removed') continue;
          const parsed = parseItemMetaDoc(change.doc.data() as Record<string, unknown>);
          if (parsed) upserts.push(parsed);
        }
        if (upserts.length > 0) callbacks.onMetaChanges(upserts);
      },
      (err) => callbacks.onError(err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, `users/${uid}/artwork`), where('ownerId', '==', uid), limit(500)),
      (snap) => {
        if (snap.metadata.hasPendingWrites) return;
        const upserts: Array<{ itemId: string; art: ArtworkMetadata }> = [];
        for (const change of snap.docChanges()) {
          if (change.type === 'removed') continue;
          const parsed = parseArtworkDoc(change.doc.data() as Record<string, unknown>);
          if (parsed) upserts.push(parsed);
        }
        if (upserts.length > 0) callbacks.onArtworkChanges(upserts);
      },
      (err) => callbacks.onError(err)
    )
  );

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}
