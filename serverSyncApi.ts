import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Express, NextFunction, Request, Response } from 'express';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const IMDB_ID_RE = /^tt[0-9]{4,12}$/;
const SUB_SIZES = new Set(['sm', 'md', 'lg', 'xl']);
const SUB_COLORS = new Set(['#ffffff', '#f2a93b', '#e5e7eb', '#93c5fd']);
const SUB_BG = new Set(['none', 'soft', 'solid']);
const PACE_SET = new Set(['Contemplative', 'Steady', 'Brisk']);
const MOOD_SET = new Set(['Light', 'Warm', 'Atmospheric', 'Intense']);
const COMPLEXITY_SET = new Set(['Relaxed', 'Layered', 'Dense']);

interface FirebaseConfigInfo {
  projectId: string;
  databaseId: string;
}

interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
  idToken: string;
}

interface AuthedRequest extends Request {
  syncUser?: VerifiedFirebaseUser;
}

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

export function loadFirebaseConfig(baseDir: string): FirebaseConfigInfo {
  const envProject = (process.env.FIREBASE_PROJECT_ID || '').trim();
  const envDb = (process.env.FIREBASE_DATABASE_ID || '').trim();
  if (envProject && envDb) {
    return { projectId: envProject, databaseId: envDb };
  }
  const candidates = [
    path.resolve(baseDir, 'firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
          projectId?: string;
          firestoreDatabaseId?: string;
        };
        const projectId = envProject || parsed.projectId || '';
        const databaseId = envDb || parsed.firestoreDatabaseId || '(default)';
        if (projectId) return { projectId, databaseId };
      }
    } catch {
      // Ignore unreadable config file
    }
  }
  return { projectId: envProject, databaseId: envDb || '(default)' };
}

function base64UrlDecode(input: string): Buffer {
  const padLen = (4 - (input.length % 4)) % 4;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64');
}

async function getGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error('Unable to fetch Firebase public signing certificates.');
  }
  const certs = (await res.json()) as Record<string, string>;
  const cc = res.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(21600, Math.max(300, Number(maxAgeMatch[1]))) : 3600;
  cachedCerts = { certs, expiresAt: now + maxAgeSec * 1000 };
  return certs;
}

export async function verifyFirebaseIdToken(
  token: string,
  projectId: string
): Promise<VerifiedFirebaseUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };
  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString('utf8'));
    payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));
  } catch {
    throw new Error('Invalid token encoding.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported token algorithm.');
  }

  let certs = await getGooglePublicCerts(false);
  let cert = certs[header.kid];
  if (!cert) {
    certs = await getGooglePublicCerts(true);
    cert = certs[header.kid];
  }
  if (!cert) {
    throw new Error('Unknown token signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureValid = verifier.verify(cert, base64UrlDecode(sigB64));
  if (!signatureValid) {
    throw new Error('Invalid token signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Invalid token issuer.');
  }
  if (payload.aud !== projectId) {
    throw new Error('Invalid token audience.');
  }
  if (typeof payload.sub !== 'string' || !VALID_ID_RE.test(payload.sub)) {
    throw new Error('Invalid token subject.');
  }
  if (typeof payload.exp !== 'number' || payload.exp < nowSec - 30) {
    throw new Error('Token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) {
    throw new Error('Token issued in the future.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    emailVerified: Boolean(payload.email_verified),
    idToken: token,
  };
}

// ---------- Firestore REST value converters ----------

type FsValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FsValue[] } }
  | { mapValue: { fields?: Record<string, FsValue> } };

function toFsValue(val: unknown): FsValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val) && Number.isSafeInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: Number.isFinite(val) ? val : 0 };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((v) => toFsValue(v)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { nullValue: null };
}

function fromFsValue(val: FsValue | undefined): unknown {
  if (!val) return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('stringValue' in val) return val.stringValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map((v) => fromFsValue(v));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = fromFsValue(v);
    }
    return out;
  }
  return undefined;
}

function fromFsDoc(doc: { name?: string; fields?: Record<string, FsValue> }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields || {})) {
    if (k === 'serverUpdatedAt') continue; // omit internal Firestore Timestamp string
    out[k] = fromFsValue(v);
  }
  return out;
}

function toFsFields(obj: Record<string, unknown>): Record<string, FsValue> {
  const fields: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = toFsValue(v);
  }
  return fields;
}

function encodeSyncDocId(rawId: string): string {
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
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    const t = item.trim().slice(0, maxLen);
    if (!t) continue;
    out.push(t);
    if (out.length >= maxItems) break;
  }
  return out;
}

// ---------- Sanitizers (aligned with firebase-blueprint.json & firestore.rules) ----------

function sanitizePreferencesBody(uid: string, raw: Record<string, unknown>) {
  const settings = (raw.settings && typeof raw.settings === 'object'
    ? raw.settings
    : raw) as Record<string, unknown>;
  const enhancements = (raw.enhancements && typeof raw.enhancements === 'object'
    ? raw.enhancements
    : {}) as Record<string, unknown>;
  const sub = (enhancements.subtitleStyle && typeof enhancements.subtitleStyle === 'object'
    ? enhancements.subtitleStyle
    : raw) as Record<string, unknown>;
  const av = (enhancements.av && typeof enhancements.av === 'object'
    ? enhancements.av
    : raw) as Record<string, unknown>;

  const rawFolders = Array.isArray(raw.connectedFolders)
    ? raw.connectedFolders
    : Array.isArray(raw.folders)
      ? raw.folders
      : [];
  const connectedFolders = rawFolders
    .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
    .slice(0, 50)
    .map((f) => {
      const id = trimStr(f.id, 128);
      const name = trimStr(f.name, 200);
      if (!id || !name) return null;
      const out: Record<string, unknown> = {
        id,
        name,
        selectedAt: trimStr(f.selectedAt, 64) || new Date().toISOString(),
      };
      const driveName = trimStr(f.driveName, 160);
      if (driveName) out.driveName = driveName;
      if (typeof f.isAllVideos === 'boolean') out.isAllVideos = f.isAllVideos;
      const lastSyncedAt = trimStr(f.lastSyncedAt, 64);
      if (lastSyncedAt) out.lastSyncedAt = lastSyncedAt;
      return out;
    })
    .filter((f): f is Record<string, unknown> => f !== null);

  const size = String(sub.subtitleSize ?? sub.size ?? 'md');
  const color = String(sub.subtitleColor ?? sub.color ?? '#ffffff');
  const bg = String(sub.subtitleBgOpacity ?? sub.bgOpacity ?? 'soft');

  return {
    ownerId: uid,
    schemaVersion: 1,
    autoplayNext: Boolean(settings.autoplayNext ?? true),
    defaultSpeed: clamp(Number(settings.defaultSpeed ?? 1), 0.25, 4, 1),
    rememberSubtitles: Boolean(settings.rememberSubtitles ?? false),
    autoSkipIntro: Boolean(settings.autoSkipIntro ?? false),
    autoSkipRecap: Boolean(settings.autoSkipRecap ?? false),
    subtitleSize: SUB_SIZES.has(size) ? size : 'md',
    subtitleColor: SUB_COLORS.has(color) ? color : '#ffffff',
    subtitleBgOpacity: SUB_BG.has(bg) ? bg : 'soft',
    subtitleDelaySec: clamp(Number(sub.subtitleDelaySec ?? sub.delaySec ?? 0), -30, 30, 0),
    audioBoost: clamp(Number(av.audioBoost ?? 1), 1, 2.5, 1),
    stereoPan: clamp(Number(av.stereoPan ?? 0), -1, 1, 0),
    brightness: clamp(Number(av.brightness ?? 1), 0.5, 1.8, 1),
    contrast: clamp(Number(av.contrast ?? 1), 0.5, 1.8, 1),
    saturation: clamp(Number(av.saturation ?? 1), 0, 2, 1),
    warmth: clamp(Number(av.warmth ?? 0), 0, 0.6, 0),
    connectedFolders,
    updatedAt: Math.max(0, Math.round(Number(raw.updatedAt) || Date.now())),
  };
}

function sanitizeProgressBody(uid: string, fileId: string, raw: Record<string, unknown>) {
  const safeId = encodeSyncDocId(fileId);
  const out: Record<string, unknown> = {
    ownerId: uid,
    fileId: safeId,
    positionSec: clamp(Number(raw.positionSec ?? 0), 0, 604800, 0),
    durationSec: clamp(Number(raw.durationSec ?? 0), 0, 604800, 0),
    completed: Boolean(raw.completed),
    updatedAt: Math.max(0, Math.round(Number(raw.updatedAt) || Date.now())),
  };
  if (raw.mediaKind === 'movie' || raw.mediaKind === 'series') out.mediaKind = raw.mediaKind;
  const title = trimStr(raw.title, 240);
  if (title) out.title = title;
  const itemKey = trimStr(raw.itemKey, 180);
  if (itemKey) out.itemKey = itemKey;
  const seriesKey = trimStr(raw.seriesKey, 180);
  if (seriesKey) out.seriesKey = seriesKey;
  if (typeof raw.seasonNumber === 'number' && Number.isFinite(raw.seasonNumber)) {
    out.seasonNumber = clamp(raw.seasonNumber, 0, 500, 0);
  }
  if (typeof raw.episodeNumber === 'number' && Number.isFinite(raw.episodeNumber)) {
    out.episodeNumber = clamp(raw.episodeNumber, 0, 5000, 0);
  }
  const episodeTitle = trimStr(raw.episodeTitle, 240);
  if (episodeTitle) out.episodeTitle = episodeTitle;
  return { docId: safeId, data: out };
}

function sanitizeSeriesStateBody(uid: string, seriesKey: string, raw: Record<string, unknown>) {
  const key = trimStr(seriesKey, 180) || trimStr(raw.seriesKey, 180);
  if (!key) return null;
  const docId = encodeSyncDocId(key);
  const out: Record<string, unknown> = {
    ownerId: uid,
    seriesKey: key,
    seriesTitle: trimStr(raw.seriesTitle, 240) || 'Series',
    completedCount: clamp(Math.round(Number(raw.completedCount) || 0), 0, 20000, 0),
    updatedAt: Math.max(0, Math.round(Number(raw.updatedAt) || Date.now())),
  };
  const lastFileId = trimStr(raw.lastFileId, 128);
  if (lastFileId) out.lastFileId = lastFileId;
  if (typeof raw.lastSeason === 'number' && Number.isFinite(raw.lastSeason)) {
    out.lastSeason = clamp(raw.lastSeason, 0, 500, 0);
  }
  if (typeof raw.lastEpisode === 'number' && Number.isFinite(raw.lastEpisode)) {
    out.lastEpisode = clamp(raw.lastEpisode, 0, 5000, 0);
  }
  const nextFileId = trimStr(raw.nextFileId, 128);
  if (nextFileId) out.nextFileId = nextFileId;
  if (typeof raw.nextSeason === 'number' && Number.isFinite(raw.nextSeason)) {
    out.nextSeason = clamp(raw.nextSeason, 0, 500, 0);
  }
  if (typeof raw.nextEpisode === 'number' && Number.isFinite(raw.nextEpisode)) {
    out.nextEpisode = clamp(raw.nextEpisode, 0, 5000, 0);
  }
  return { docId, data: out };
}

function sanitizeCollectionBody(
  uid: string,
  collectionId: string,
  raw: Record<string, unknown>,
  existingCreatedAt?: number
) {
  const docId = encodeSyncDocId(collectionId);
  const updatedAt = Math.max(0, Math.round(Number(raw.updatedAt) || Date.now()));
  const createdAt =
    typeof existingCreatedAt === 'number' && existingCreatedAt >= 0
      ? Math.round(existingCreatedAt)
      : Math.max(0, Math.round(Number(raw.createdAt) || updatedAt));
  const out: Record<string, unknown> = {
    ownerId: uid,
    id: docId,
    name: trimStr(raw.name, 120) || 'Collection',
    itemIds: sanitizeStringArray(raw.itemIds, 250, 180),
    createdAt,
    updatedAt,
    deleted: Boolean(raw.deleted),
  };
  const description = trimStr(raw.description, 500);
  if (description) out.description = description;
  return { docId, data: out };
}

function sanitizeItemMetaBody(uid: string, itemId: string, raw: Record<string, unknown>) {
  const safeItemId = trimStr(itemId, 180) || trimStr(raw.itemId, 180);
  if (!safeItemId) return null;
  const docId = encodeSyncDocId(safeItemId);
  const dims = (raw.dimensions && typeof raw.dimensions === 'object'
    ? raw.dimensions
    : raw) as Record<string, unknown>;
  const out: Record<string, unknown> = {
    ownerId: uid,
    itemId: safeItemId,
    updatedAt: Math.max(0, Math.round(Number(raw.updatedAt) || Date.now())),
  };
  const title = trimStr(raw.title, 240);
  if (title) out.title = title;
  if (typeof raw.year === 'number' && Number.isFinite(raw.year) && raw.year >= 1880 && raw.year <= 2100) {
    out.year = Math.round(raw.year);
  }
  const overview = trimStr(raw.overview, 2000);
  if (overview) out.overview = overview;
  const directorNote = trimStr(raw.directorNote, 1000);
  if (directorNote) out.directorNote = directorNote;
  const genres = sanitizeStringArray(raw.genres, 20, 60);
  if (genres.length > 0) out.genres = genres;
  if (typeof dims.pace === 'string' && PACE_SET.has(dims.pace)) out.pace = dims.pace;
  if (typeof dims.mood === 'string' && MOOD_SET.has(dims.mood)) out.mood = dims.mood;
  if (typeof dims.complexity === 'string' && COMPLEXITY_SET.has(dims.complexity)) {
    out.complexity = dims.complexity;
  }
  if (typeof raw.manuallyTagged === 'boolean') out.manuallyTagged = raw.manuallyTagged;
  return { docId, data: out };
}

function sanitizeArtworkBody(uid: string, itemId: string, raw: Record<string, unknown>) {
  const safeItemId = trimStr(itemId, 180) || trimStr(raw.itemId, 180);
  if (!safeItemId) return null;
  const docId = encodeSyncDocId(safeItemId);
  const now = Date.now();
  const out: Record<string, unknown> = {
    ownerId: uid,
    itemId: safeItemId,
    found: Boolean(raw.found),
    fetchedAt: Math.max(0, Math.round(Number(raw.fetchedAt) || now)),
    updatedAt: Math.max(0, Math.round(Number(raw.updatedAt) || now)),
  };
  const imdbId = trimStr(raw.imdbId, 32)?.toLowerCase();
  if (imdbId && IMDB_ID_RE.test(imdbId)) out.imdbId = imdbId;
  const matchedTitle = trimStr(raw.matchedTitle, 240);
  if (matchedTitle) out.matchedTitle = matchedTitle;
  const posterUrl = sanitizeUrl(raw.posterUrl, 1000);
  if (posterUrl) out.posterUrl = posterUrl;
  const backdropUrl = sanitizeUrl(raw.backdropUrl, 1000);
  if (backdropUrl) out.backdropUrl = backdropUrl;
  const overview = trimStr(raw.overview, 2500);
  if (overview) out.overview = overview;
  const cast = trimStr(raw.cast, 500);
  if (cast) out.cast = cast;
  const genres = sanitizeStringArray(raw.genres, 20, 60);
  if (genres.length > 0) out.genres = genres;
  if (typeof raw.year === 'number' && Number.isFinite(raw.year) && raw.year >= 1880 && raw.year <= 2100) {
    out.year = Math.round(raw.year);
  }
  if (typeof raw.manualMatch === 'boolean') out.manualMatch = raw.manualMatch;
  return { docId, data: out };
}

// ---------- Firestore REST client helpers ----------

function firestoreBaseUrl(cfg: FirebaseConfigInfo): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(cfg.databaseId)}/documents`;
}

function firestoreDocResourceName(cfg: FirebaseConfigInfo, relativePath: string): string {
  return `projects/${cfg.projectId}/databases/${cfg.databaseId}/documents/${relativePath}`;
}

async function fsGetDoc(
  cfg: FirebaseConfigInfo,
  idToken: string,
  relativePath: string
): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${firestoreBaseUrl(cfg)}/${relativePath}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Firestore read failed (${res.status}): ${txt.slice(0, 180)}`);
  }
  const doc = (await res.json()) as { fields?: Record<string, FsValue> };
  return fromFsDoc(doc);
}

async function fsListCollection(
  cfg: FirebaseConfigInfo,
  idToken: string,
  uid: string,
  collectionId: string,
  pageSize = 300
): Promise<Array<Record<string, unknown>>> {
  const url = `${firestoreBaseUrl(cfg)}/users/${encodeURIComponent(uid)}:runQuery`;
  const chunkLimit = Math.min(500, Math.max(1, pageSize));
  const maxDocs = 2000;
  const out: Array<Record<string, unknown>> = [];
  let cursorName: string | null = null;
  let useOrderedPagination = true;

  while (out.length < maxDocs) {
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'ownerId' },
          op: 'EQUAL',
          value: { stringValue: uid },
        },
      },
      limit: Math.min(chunkLimit, maxDocs - out.length),
    };
    if (useOrderedPagination) {
      structuredQuery.orderBy = [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }];
      if (cursorName) {
        structuredQuery.startAt = {
          values: [{ referenceValue: cursorName }],
          before: false,
        };
      }
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ structuredQuery }),
    });
    if (res.status === 404) return out;
    if (res.status === 400 && useOrderedPagination && !cursorName) {
      // Fall back cleanly if Firestore rejects ordered __name__ pagination on this database
      useOrderedPagination = false;
      continue;
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Firestore list failed (${res.status}): ${txt.slice(0, 180)}`);
    }
    const rows = (await res.json()) as Array<{
      document?: { name?: string; fields?: Record<string, FsValue> };
    }>;
    if (!Array.isArray(rows) || rows.length === 0) break;

    let pageCount = 0;
    let lastDocName: string | null = null;
    for (const row of rows) {
      if (row?.document) {
        out.push(fromFsDoc(row.document));
        if (typeof row.document.name === 'string') lastDocName = row.document.name;
        pageCount += 1;
      }
    }
    if (!useOrderedPagination || pageCount < chunkLimit || !lastDocName || lastDocName === cursorName) {
      break;
    }
    cursorName = lastDocName;
  }
  return out;
}

async function fsCommitWrites(
  cfg: FirebaseConfigInfo,
  idToken: string,
  writes: Array<{ path: string; data: Record<string, unknown> }>
): Promise<void> {
  if (writes.length === 0) return;
  const commitUrl = `${firestoreBaseUrl(cfg)}:commit`;
  const payload = {
    writes: writes.map((w) => ({
      update: {
        name: firestoreDocResourceName(cfg, w.path),
        fields: toFsFields(w.data),
      },
      updateTransforms: [
        {
          fieldPath: 'serverUpdatedAt',
          setToServerValue: 'REQUEST_TIME',
        },
      ],
    })),
  };
  const res = await fetch(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Firestore write failed (${res.status}): ${txt.slice(0, 220)}`);
  }
}

async function fsDeleteDoc(
  cfg: FirebaseConfigInfo,
  idToken: string,
  relativePath: string
): Promise<void> {
  const res = await fetch(`${firestoreBaseUrl(cfg)}/${relativePath}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404) return;
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Firestore delete failed (${res.status}): ${txt.slice(0, 180)}`);
  }
}

function filterSince(items: Array<Record<string, unknown>>, since: number): Array<Record<string, unknown>> {
  if (!since || since <= 0) return items;
  return items.filter((item) => (Number(item.updatedAt) || 0) > since);
}

function parseSinceQuery(req: Request): number {
  const raw = req.query.since;
  const n = typeof raw === 'string' ? Number(raw) : 0;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function handleApiError(res: Response, err: unknown): void {
  const msg = err instanceof Error ? err.message : 'Sync request failed.';
  console.error('Sync API error:', msg);
  if (msg.toLowerCase().includes('quota exceeded')) {
    res.status(429).json({
      error: 'Daily Firestore free-tier quota exceeded. Try again after midnight Pacific.',
    });
    return;
  }
  if (msg.includes('(403)') || msg.includes('PERMISSION_DENIED')) {
    res.status(403).json({ error: 'Permission denied by Firestore security rules.' });
    return;
  }
  res.status(502).json({ error: 'Unable to reach cloud sync storage. Please retry.' });
}

export function registerSyncApiRoutes(app: Express, baseDir: string): void {
  const cfg = loadFirebaseConfig(baseDir);

  // Public capability & discovery endpoint (no secrets exposed)
  app.get('/api/sync/v1/health', (_req: Request, res: Response) => {
    res.json({
      ok: Boolean(cfg.projectId && cfg.databaseId),
      apiVersion: 'v1',
      projectId: cfg.projectId || null,
      auth: 'Authorization: Bearer <Firebase ID Token>',
      endpoints: [
        'GET  /api/sync/v1/snapshot?since=<epochMs>',
        'GET  /api/sync/v1/preferences',
        'PUT  /api/sync/v1/preferences',
        'GET  /api/sync/v1/progress?since=<epochMs>',
        'PUT  /api/sync/v1/progress/:fileId',
        'DELETE /api/sync/v1/progress/:fileId',
        'GET  /api/sync/v1/series-state?since=<epochMs>',
        'PUT  /api/sync/v1/series-state/:seriesKey',
        'GET  /api/sync/v1/collections?since=<epochMs>',
        'PUT  /api/sync/v1/collections/:id',
        'DELETE /api/sync/v1/collections/:id',
        'GET  /api/sync/v1/meta?since=<epochMs>',
        'PUT  /api/sync/v1/meta/:itemKey',
        'GET  /api/sync/v1/artwork?since=<epochMs>',
        'PUT  /api/sync/v1/artwork/:itemKey',
        'POST /api/sync/v1/batch',
      ],
    });
  });

  // Token authentication middleware for all protected /api/sync/v1/* endpoints
  const requireFirebaseAuth = async (
    req: AuthedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    // Same-origin / configured-origin check only — never wildcard CORS
    const origin = req.headers.origin;
    const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
    const isProd = process.env.NODE_ENV === 'production';
    if (origin && typeof hostHeader === 'string') {
      const hostName = hostHeader.split(',')[0].trim();
      const allowed =
        (Boolean(appUrl) && origin === appUrl) ||
        origin === `https://${hostName}` ||
        origin === `http://${hostName}` ||
        (!isProd &&
          (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')));
      if (allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
      }
    }

    if (!cfg.projectId || !cfg.databaseId) {
      res.status(503).json({ error: 'Cloud sync is not configured on this server.' });
      return;
    }

    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(\S+)$/i);
    if (!match) {
      res.status(401).json({
        error: 'Missing Authorization: Bearer <Firebase ID Token> header.',
      });
      return;
    }

    try {
      const verified = await verifyFirebaseIdToken(match[1], cfg.projectId);
      if (req.method !== 'GET' && !verified.emailVerified) {
        res.status(403).json({ error: 'A verified email account is required to sync changes.' });
        return;
      }
      req.syncUser = verified;
      next();
    } catch {
      res.status(401).json({ error: 'Invalid or expired Firebase ID token.' });
    }
  };

  // Preflight handler (never wildcard)
  app.options('/api/sync/v1/*', (req: Request, res: Response) => {
    const origin = req.headers.origin;
    const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
    const isProd = process.env.NODE_ENV === 'production';
    if (origin && typeof hostHeader === 'string') {
      const hostName = hostHeader.split(',')[0].trim();
      const allowed =
        (Boolean(appUrl) && origin === appUrl) ||
        origin === `https://${hostName}` ||
        origin === `http://${hostName}` ||
        (!isProd &&
          (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')));
      if (allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
      }
    }
    res.status(204).end();
  });

  // Full or delta snapshot for mobile launch/refresh
  app.get('/api/sync/v1/snapshot', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const since = parseSinceQuery(req);
    try {
      const [preferences, progress, seriesState, collections, itemMeta, artwork] =
        await Promise.all([
          fsGetDoc(cfg, user.idToken, `users/${user.uid}/config/preferences`),
          fsListCollection(cfg, user.idToken, user.uid, 'progress', 500),
          fsListCollection(cfg, user.idToken, user.uid, 'seriesState', 300),
          fsListCollection(cfg, user.idToken, user.uid, 'collections', 200),
          fsListCollection(cfg, user.idToken, user.uid, 'itemMeta', 500),
          fsListCollection(cfg, user.idToken, user.uid, 'artwork', 500),
        ]);

      const prefUpdatedAt = preferences ? Number(preferences.updatedAt) || 0 : 0;
      res.json({
        uid: user.uid,
        serverNow: Date.now(),
        since,
        preferences: !since || prefUpdatedAt > since ? preferences : null,
        progress: filterSince(progress, since),
        seriesState: filterSince(seriesState, since),
        collections: filterSince(collections, since),
        itemMeta: filterSince(itemMeta, since),
        artwork: filterSince(artwork, since),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // Preferences & connected folders
  app.get('/api/sync/v1/preferences', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    try {
      const pref = await fsGetDoc(cfg, user.idToken, `users/${user.uid}/config/preferences`);
      res.json({ preferences: pref, serverNow: Date.now() });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.put('/api/sync/v1/preferences', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
    if (!body) {
      res.status(400).json({ error: 'Invalid JSON body.' });
      return;
    }
    try {
      const data = sanitizePreferencesBody(user.uid, body);
      await fsCommitWrites(cfg, user.idToken, [
        { path: `users/${user.uid}/config/preferences`, data },
      ]);
      res.json({ ok: true, preferences: data, serverNow: Date.now() });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // Watch progress
  app.get('/api/sync/v1/progress', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const since = parseSinceQuery(req);
    try {
      const items = await fsListCollection(cfg, user.idToken, user.uid, 'progress', 500);
      res.json({ progress: filterSince(items, since), serverNow: Date.now() });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.put('/api/sync/v1/progress/:fileId', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const fileId = String(req.params.fileId || '');
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
    if (!fileId || !body) {
      res.status(400).json({ error: 'fileId and JSON body are required.' });
      return;
    }
    try {
      const built = sanitizeProgressBody(user.uid, fileId, body);
      await fsCommitWrites(cfg, user.idToken, [
        { path: `users/${user.uid}/progress/${built.docId}`, data: built.data },
      ]);
      res.json({ ok: true, progress: built.data, serverNow: Date.now() });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.delete('/api/sync/v1/progress/:fileId', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const docId = encodeSyncDocId(String(req.params.fileId || ''));
    try {
      await fsDeleteDoc(cfg, user.idToken, `users/${user.uid}/progress/${docId}`);
      res.json({ ok: true, deleted: docId, serverNow: Date.now() });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // Series Up Next rollup
  app.get('/api/sync/v1/series-state', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const since = parseSinceQuery(req);
    try {
      const items = await fsListCollection(cfg, user.idToken, user.uid, 'seriesState', 300);
      res.json({ seriesState: filterSince(items, since), serverNow: Date.now() });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.put('/api/sync/v1/series-state/:seriesKey', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
    if (!body) {
      res.status(400).json({ error: 'Invalid JSON body.' });
      return;
    }
    const built = sanitizeSeriesStateBody(user.uid, String(req.params.seriesKey || ''), body);
    if (!built) {
      res.status(400).json({ error: 'Valid seriesKey is required.' });
      return;
    }
    try {
      await fsCommitWrites(cfg, user.idToken, [
        { path: `users/${user.uid}/seriesState/${built.docId}`, data: built.data },
      ]);
      res.json({ ok: true, seriesState: built.data, serverNow: Date.now() });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // Collections (with soft-delete tombstone)
  app.get('/api/sync/v1/collections', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const since = parseSinceQuery(req);
    try {
      const items = await fsListCollection(cfg, user.idToken, user.uid, 'collections', 200);
      res.json({ collections: filterSince(items, since), serverNow: Date.now() });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.put('/api/sync/v1/collections/:id', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const rawId = String(req.params.id || '');
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
    if (!rawId || !body) {
      res.status(400).json({ error: 'Collection id and JSON body are required.' });
      return;
    }
    try {
      const docId = encodeSyncDocId(rawId);
      const existingDoc = await fsGetDoc(cfg, user.idToken, `users/${user.uid}/collections/${docId}`);
      const existingCreatedAt =
        existingDoc && typeof existingDoc.createdAt === 'number' ? existingDoc.createdAt : undefined;
      const built = sanitizeCollectionBody(user.uid, docId, body, existingCreatedAt);
      await fsCommitWrites(cfg, user.idToken, [
        { path: `users/${user.uid}/collections/${built.docId}`, data: built.data },
      ]);
      res.json({ ok: true, collection: built.data, serverNow: Date.now() });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.delete('/api/sync/v1/collections/:id', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const docId = encodeSyncDocId(String(req.params.id || ''));
    try {
      const existingDoc = await fsGetDoc(cfg, user.idToken, `users/${user.uid}/collections/${docId}`);
      const now = Date.now();
      const built = sanitizeCollectionBody(
        user.uid,
        docId,
        {
          name: (existingDoc?.name as string) || 'Collection',
          description: existingDoc?.description,
          itemIds: [],
          deleted: true,
          updatedAt: now,
        },
        typeof existingDoc?.createdAt === 'number' ? existingDoc.createdAt : now
      );
      await fsCommitWrites(cfg, user.idToken, [
        { path: `users/${user.uid}/collections/${built.docId}`, data: built.data },
      ]);
      res.json({ ok: true, collection: built.data, serverNow: now });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // Custom item metadata & Dimensions
  app.get('/api/sync/v1/meta', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const since = parseSinceQuery(req);
    try {
      const items = await fsListCollection(cfg, user.idToken, user.uid, 'itemMeta', 500);
      res.json({ itemMeta: filterSince(items, since), serverNow: Date.now() });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.put('/api/sync/v1/meta/:itemKey', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
    if (!body) {
      res.status(400).json({ error: 'Invalid JSON body.' });
      return;
    }
    const built = sanitizeItemMetaBody(user.uid, String(req.params.itemKey || ''), body);
    if (!built) {
      res.status(400).json({ error: 'Valid itemKey is required.' });
      return;
    }
    try {
      await fsCommitWrites(cfg, user.idToken, [
        { path: `users/${user.uid}/itemMeta/${built.docId}`, data: built.data },
      ]);
      res.json({ ok: true, itemMeta: built.data, serverNow: Date.now() });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // IMDb artwork matches
  app.get('/api/sync/v1/artwork', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const since = parseSinceQuery(req);
    try {
      const items = await fsListCollection(cfg, user.idToken, user.uid, 'artwork', 500);
      res.json({ artwork: filterSince(items, since), serverNow: Date.now() });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.put('/api/sync/v1/artwork/:itemKey', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
    if (!body) {
      res.status(400).json({ error: 'Invalid JSON body.' });
      return;
    }
    const built = sanitizeArtworkBody(user.uid, String(req.params.itemKey || ''), body);
    if (!built) {
      res.status(400).json({ error: 'Valid itemKey is required.' });
      return;
    }
    try {
      await fsCommitWrites(cfg, user.idToken, [
        { path: `users/${user.uid}/artwork/${built.docId}`, data: built.data },
      ]);
      res.json({ ok: true, artwork: built.data, serverNow: Date.now() });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // Batch upsert for native mobile offline queues (max 50 writes per call)
  app.post('/api/sync/v1/batch', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.syncUser!;
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
    if (!body) {
      res.status(400).json({ error: 'Invalid JSON body.' });
      return;
    }

    const writes: Array<{ path: string; data: Record<string, unknown> }> = [];
    const skipped: string[] = [];

    try {
      if (body.preferences && typeof body.preferences === 'object') {
        const incomingPref = sanitizePreferencesBody(
          user.uid,
          body.preferences as Record<string, unknown>
        );
        const existingPref = await fsGetDoc(cfg, user.idToken, `users/${user.uid}/config/preferences`);
        if (!existingPref || Number(incomingPref.updatedAt) >= (Number(existingPref.updatedAt) || 0)) {
          writes.push({ path: `users/${user.uid}/config/preferences`, data: incomingPref });
        } else {
          skipped.push('preferences');
        }
      }

      if (Array.isArray(body.progress)) {
        for (const item of body.progress.slice(0, 25)) {
          if (!item || typeof item !== 'object') continue;
          const raw = item as Record<string, unknown>;
          const fileId = trimStr(raw.fileId, 128);
          if (!fileId) continue;
          const built = sanitizeProgressBody(user.uid, fileId, raw);
          writes.push({ path: `users/${user.uid}/progress/${built.docId}`, data: built.data });
        }
      }

      if (Array.isArray(body.seriesState)) {
        for (const item of body.seriesState.slice(0, 10)) {
          if (!item || typeof item !== 'object') continue;
          const raw = item as Record<string, unknown>;
          const built = sanitizeSeriesStateBody(user.uid, String(raw.seriesKey || ''), raw);
          if (built) {
            writes.push({ path: `users/${user.uid}/seriesState/${built.docId}`, data: built.data });
          }
        }
      }

      if (Array.isArray(body.collections)) {
        for (const item of body.collections.slice(0, 10)) {
          if (!item || typeof item !== 'object') continue;
          const raw = item as Record<string, unknown>;
          const rawId = trimStr(raw.id, 128);
          if (!rawId) continue;
          const docId = encodeSyncDocId(rawId);
          const existingDoc = await fsGetDoc(
            cfg,
            user.idToken,
            `users/${user.uid}/collections/${docId}`
          );
          const existingCreatedAt =
            existingDoc && typeof existingDoc.createdAt === 'number'
              ? existingDoc.createdAt
              : undefined;
          const built = sanitizeCollectionBody(user.uid, docId, raw, existingCreatedAt);
          writes.push({ path: `users/${user.uid}/collections/${built.docId}`, data: built.data });
        }
      }

      if (Array.isArray(body.itemMeta)) {
        for (const item of body.itemMeta.slice(0, 10)) {
          if (!item || typeof item !== 'object') continue;
          const raw = item as Record<string, unknown>;
          const built = sanitizeItemMetaBody(user.uid, String(raw.itemId || ''), raw);
          if (built) {
            writes.push({ path: `users/${user.uid}/itemMeta/${built.docId}`, data: built.data });
          }
        }
      }

      if (Array.isArray(body.artwork)) {
        for (const item of body.artwork.slice(0, 10)) {
          if (!item || typeof item !== 'object') continue;
          const raw = item as Record<string, unknown>;
          const built = sanitizeArtworkBody(user.uid, String(raw.itemId || ''), raw);
          if (built) {
            writes.push({ path: `users/${user.uid}/artwork/${built.docId}`, data: built.data });
          }
        }
      }

      const cappedWrites = writes.slice(0, 50);
      await fsCommitWrites(cfg, user.idToken, cappedWrites);
      res.json({
        ok: true,
        applied: cappedWrites.length,
        skipped,
        serverNow: Date.now(),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });
}
