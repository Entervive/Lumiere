import express, { Request, Response } from 'express';
import http from 'http';
import zlib from 'zlib';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { spawn, ChildProcess } from 'child_process';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { registerSyncApiRoutes } from './serverSyncApi.ts';
import { registerTvAuthRoutes } from './serverTvAuth.ts';
import {
  REFRESH_TOKEN_COOKIE,
  clearRefreshTokenCookie,
  decryptRefreshCookie,
  isGoogleOfflineOAuthConfigured,
  refreshGoogleAccessToken,
  registerGoogleOAuthRoutes,
  revokeGoogleToken,
  setRefreshTokenCookie,
} from './serverGoogleOAuth.ts';
import {
  buildRobotsTxt,
  buildSitemapXml,
  injectRouteSeoHtml,
  resolveRouteSeo,
} from './serverSeo.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const DRIVE_FILE_ID_RE = /^[a-zA-Z0-9_-]{5,120}$/;
const ROOM_ID_RE = /^[A-Z0-9]{6}$/;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const ROOM_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const EMPTY_ROOM_GRACE_MS = 15 * 60 * 1000; // 15 minutes
const THUMB_META_TTL_MS = 15 * 60 * 1000; // 15 minutes
const INTERNAL_NONCE_TTL_MS = 3 * 60 * 60 * 1000;
const CAST_TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;
const CAST_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_SESSIONS = 200;
const MAX_ROOMS = 100;
const MAX_CAST_GRANTS = 100;
const MAX_CHAT_HISTORY = 100;

const ALLOWED_REACTIONS = new Set(['👏', '😂', '😮', '❤️', '🔥', '😢']);
const MEMBER_COLORS = ['#f2a93b', '#60a5fa', '#34d399', '#f472b6', '#c084fc', '#fb923c'];

interface MediaSession {
  accessToken: string;
  refreshToken?: string;
  accessTokenExpiresAt?: number;
  refreshPromise?: Promise<boolean>;
  userEmail?: string;
  createdAt: number;
  expiresAt: number;
  lastVerifiedAt?: number;
  thumbCache: Map<string, { url: string; cachedAt: number }>;
}

const MEDIA_SESSION_COOKIE = 'lumaire_media_sid';

function getCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  const parts = header.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return part.slice(eqIdx + 1).trim();
      }
    }
  }
  return null;
}

function isSecureRequest(req: Request): boolean {
  const fwd = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return IS_PROD || Boolean(req.secure) || fwd === 'https';
}

function setMediaSessionCookie(req: Request, res: Response, sessionId: string) {
  const parts = [
    `${MEDIA_SESSION_COOKIE}=${encodeURIComponent(sessionId)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearMediaSessionCookie(req: Request, res: Response) {
  const parts = [
    `${MEDIA_SESSION_COOKIE}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

interface InternalStreamGrant {
  accessToken: string;
  fileId: string;
  expiresAt: number;
}

interface CastGrantSubtitle {
  id: string;
  name: string;
  language: string;
  format: 'srt' | 'vtt';
}

interface CastGrant {
  token: string;
  hostSessionId: string;
  fileId: string;
  title: string;
  subtitleLabel?: string;
  mimeType?: string;
  hasThumbnail: boolean;
  subtitles: CastGrantSubtitle[];
  createdAt: number;
  expiresAt: number;
}

interface RoomSubtitle {
  id: string;
  name: string;
  language: string;
  format: 'srt' | 'vtt';
}

interface RoomMedia {
  sourceKind: 'drive' | 'url';
  title: string;
  subtitleLabel?: string;
  fileId?: string;
  mimeType?: string;
  durationSec: number;
  directUrl?: string;
  isHls?: boolean;
  hasThumbnail?: boolean;
  subtitles: RoomSubtitle[];
}

interface RoomMember {
  clientId: string;
  name: string;
  color: string;
  isHost: boolean;
  joinedAt: number;
}

interface RoomMessage {
  id: string;
  clientId: string;
  senderName: string;
  senderColor: string;
  text: string;
  sentAt: number;
}

interface RoomPlayback {
  isPlaying: boolean;
  positionSec: number;
  playbackRate: number;
  updatedAt: number;
  updatedBy: string;
}

interface WatchRoom {
  roomId: string;
  hostSecret: string;
  hostSessionId?: string;
  hostName: string;
  media: RoomMedia;
  playback: RoomPlayback;
  members: Map<string, RoomMember>;
  sockets: Map<WebSocket, { clientId: string; isAlive: boolean; lastChatTimes: number[]; lastReactionTime: number }>;
  messages: RoomMessage[];
  createdAt: number;
  expiresAt: number;
  lastEmptyAt: number | null;
}

interface ProbeInfo {
  videoCodec: string;
  audioCodec: string;
  container: string;
  width: number;
  height: number;
  durationSec: number;
  needsAudioTranscode: boolean;
  needsVideoTranscode: boolean;
  recommendedMode: 'direct' | 'audio-remux' | 'transcode';
}

const sessions = new Map<string, MediaSession>();
const internalGrants = new Map<string, InternalStreamGrant>();
const castGrants = new Map<string, CastGrant>();
const rooms = new Map<string, WatchRoom>();

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += chars[crypto.randomInt(0, chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function isLoopback(addr?: string): boolean {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function isSafeHttpUrl(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function sanitizePlainText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length > 12 ? token : null;
}

function getValidSession(sessionId?: string): MediaSession | null {
  if (!sessionId || !/^[a-f0-9-]{36}$/.test(sessionId)) return null;
  const session = sessions.get(sessionId);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return session;
}

async function ensureFreshSessionToken(session: MediaSession, force = false): Promise<boolean> {
  if (!session.refreshToken || !isGoogleOfflineOAuthConfigured()) return false;
  if (
    !force &&
    session.accessTokenExpiresAt &&
    Date.now() < session.accessTokenExpiresAt - 120_000
  ) {
    return true;
  }
  if (session.refreshPromise) {
    return session.refreshPromise;
  }

  session.refreshPromise = (async () => {
    try {
      const refreshed = await refreshGoogleAccessToken(session.refreshToken!);
      if (!refreshed) return false;
      const now = Date.now();
      session.accessToken = refreshed.accessToken;
      session.accessTokenExpiresAt = now + refreshed.expiresInSec * 1000;
      session.expiresAt = now + SESSION_TTL_MS;
      session.lastVerifiedAt = now;
      if (refreshed.refreshToken) {
        session.refreshToken = refreshed.refreshToken;
      }
      return true;
    } finally {
      session.refreshPromise = undefined;
    }
  })();

  return session.refreshPromise;
}

async function getFreshSession(sessionId?: string): Promise<MediaSession | null> {
  const session = getValidSession(sessionId);
  if (!session) return null;
  if (
    session.refreshToken &&
    (!session.accessTokenExpiresAt || Date.now() >= session.accessTokenExpiresAt - 120_000)
  ) {
    await ensureFreshSessionToken(session);
  }
  return session;
}

function isAllowedGoogleThumbUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith('.googleusercontent.com') ||
      host === 'googleusercontent.com' ||
      host.endsWith('.google.com')
    );
  } catch {
    return false;
  }
}

function srtToVtt(raw: string): string {
  const cleaned = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (cleaned.trimStart().startsWith('WEBVTT')) {
    return cleaned;
  }
  const converted = cleaned.replace(
    /(\d{2}:\d{2}:\d{2}),(\d{3})(\s*-->\s*)(\d{2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2$3$4.$5'
  );
  return `WEBVTT\n\n${converted.trim()}\n`;
}

function createInternalGrant(accessToken: string, fileId: string): string {
  const nonce = crypto.randomBytes(24).toString('hex');
  internalGrants.set(nonce, {
    accessToken,
    fileId,
    expiresAt: Date.now() + INTERNAL_NONCE_TTL_MS,
  });
  return nonce;
}

function computeLivePosition(playback: RoomPlayback, now = Date.now()): number {
  if (!playback.isPlaying) return playback.positionSec;
  const elapsedSec = Math.max(0, (now - playback.updatedAt) / 1000);
  return playback.positionSec + elapsedSec * playback.playbackRate;
}

function serializeRoomMedia(room: WatchRoom) {
  const base: Record<string, unknown> = {
    sourceKind: room.media.sourceKind,
    title: room.media.title,
    subtitleLabel: room.media.subtitleLabel,
    mimeType: room.media.mimeType,
    durationSec: room.media.durationSec,
    isHls: Boolean(room.media.isHls),
    hasThumbnail: Boolean(room.media.hasThumbnail),
    subtitles: room.media.subtitles.map((s) => ({
      id: s.id,
      name: s.name,
      language: s.language,
      format: s.format,
      url:
        room.media.sourceKind === 'drive'
          ? `/api/drive/room-subtitle/${room.roomId}/${encodeURIComponent(s.id)}`
          : undefined,
    })),
  };

  if (room.media.sourceKind === 'drive') {
    base.directStreamUrl = `/api/drive/room-stream/${room.roomId}/direct`;
    base.audioRemuxUrl = `/api/drive/room-stream/${room.roomId}/audio-remux`;
    base.transcodeUrl = `/api/drive/room-stream/${room.roomId}/transcode`;
    base.probeUrl = `/api/drive/room-probe/${room.roomId}`;
    base.thumbUrl = room.media.hasThumbnail ? `/api/drive/room-thumb/${room.roomId}` : undefined;
  } else {
    base.directUrl = room.media.directUrl;
  }
  return base;
}

function broadcastToRoom(room: WatchRoom, payload: unknown, excludeWs?: WebSocket) {
  const serialized = JSON.stringify(payload);
  for (const ws of room.sockets.keys()) {
    if (ws !== excludeWs && ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

function closeRoom(roomId: string, reason = 'Host ended the watch party.') {
  const room = rooms.get(roomId);
  if (!room) return;
  broadcastToRoom(room, { type: 'room:closed', reason });
  for (const ws of room.sockets.keys()) {
    try {
      ws.close(1000, 'Room closed');
    } catch {
      // ignore
    }
  }
  rooms.delete(roomId);
}

// Periodically prune expired sessions, grants, and stale/empty rooms
setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (session.expiresAt <= now) {
      sessions.delete(id);
      // Revoke rooms tied to expired host session
      for (const [roomId, room] of rooms.entries()) {
        if (room.hostSessionId === id) {
          closeRoom(roomId, 'The host’s Google Drive session expired.');
        }
      }
    }
  }
  for (const [nonce, grant] of internalGrants.entries()) {
    if (grant.expiresAt <= now) internalGrants.delete(nonce);
  }
  for (const [token, grant] of castGrants.entries()) {
    if (grant.expiresAt <= now || !getValidSession(grant.hostSessionId)) {
      castGrants.delete(token);
    }
  }
  for (const [roomId, room] of rooms.entries()) {
    if (room.expiresAt <= now) {
      closeRoom(roomId, 'This Watch Together room has expired.');
    } else if (room.members.size === 0 && room.lastEmptyAt && now - room.lastEmptyAt > EMPTY_ROOM_GRACE_MS) {
      rooms.delete(roomId);
    }
  }
}, 5 * 60 * 1000).unref?.();

function setCastCorsHeaders(res: Response) {
  // Opaque, short-lived, single-file cast tokens carry no browser cookies or auth headers.
  // Cast receivers fetch media cross-origin from device origins (e.g., gstatic.com).
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges, Content-Type');
}

function resolveCastGrant(token: string): { grant: CastGrant; session: MediaSession } | null {
  if (!token || !CAST_TOKEN_RE.test(token)) return null;
  const grant = castGrants.get(token);
  if (!grant) return null;
  if (grant.expiresAt <= Date.now()) {
    castGrants.delete(token);
    return null;
  }
  const session = getValidSession(grant.hostSessionId);
  if (!session) {
    castGrants.delete(token);
    return null;
  }
  return { grant, session };
}

async function proxyDriveDirectStream(
  req: Request,
  res: Response,
  accessToken: string,
  fileId: string,
  onUnauthorized?: () => void
) {
  const controller = new AbortController();
  req.on('close', () => controller.abort());

  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
  };
  const rangeHeader = req.headers.range;
  if (typeof rangeHeader === 'string' && /^bytes=\d*-\d*$/.test(rangeHeader.trim())) {
    headers.Range = rangeHeader.trim();
  }

  try {
    const upstream = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
      { headers, signal: controller.signal }
    );

    if (upstream.status === 401) {
      onUnauthorized?.();
      res.status(401).json({ error: 'Google Drive session expired.' });
      return;
    }

    if (!upstream.ok && upstream.status !== 206) {
      res.status(upstream.status).json({ error: 'Failed to stream file from Google Drive.' });
      return;
    }

    res.status(upstream.status);
    for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag']) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    if (!upstream.headers.get('accept-ranges')) {
      res.setHeader('Accept-Ranges', 'bytes');
    }
    res.setHeader('Cache-Control', 'no-store');

    if (!upstream.body) {
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(upstream.body as unknown as import('stream/web').ReadableStream);
    nodeStream.on('error', () => {
      if (!res.headersSent) res.status(502).end();
      else res.destroy();
    });
    nodeStream.pipe(res);
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === 'AbortError') return;
    console.error('Stream proxy error:', err);
    if (!res.headersSent) res.status(502).json({ error: 'Stream interrupted.' });
  }
}

const PROBE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_PROBE_CACHE = 500;
const probeCache = new Map<string, { info: ProbeInfo; cachedAt: number }>();

let internalBaseUrlPromise: Promise<string> | null = null;

function getInternalBaseUrl(): Promise<string> {
  if (internalBaseUrlPromise) return internalBaseUrlPromise;

  internalBaseUrlPromise = new Promise<string>((resolve, reject) => {
    const internalApp = express();
    internalApp.disable('x-powered-by');
    internalApp.get('/api/drive/internal/:nonce', async (req: Request, res: Response) => {
      if (!isLoopback(req.socket.remoteAddress)) {
        res.status(403).end();
        return;
      }
      const { nonce } = req.params;
      const grant = internalGrants.get(nonce);
      if (!grant || grant.expiresAt <= Date.now()) {
        internalGrants.delete(nonce);
        res.status(404).end();
        return;
      }
      await proxyDriveDirectStream(req, res, grant.accessToken, grant.fileId);
    });

    const internalServer = http.createServer(internalApp);
    // Phusion Passenger replaces http.Server.prototype.listen and stashes the real one as originalListen.
    // Call originalListen directly so our loopback server always binds to TCP 127.0.0.1 for ffmpeg/ffprobe.
    const listenFn = ((
      internalServer as http.Server & { originalListen?: (...args: unknown[]) => http.Server }
    ).originalListen ?? internalServer.listen) as (
      port: number,
      host: string,
      cb: () => void
    ) => http.Server;

    internalServer.once('error', (err) => {
      internalBaseUrlPromise = null;
      reject(err);
    });

    listenFn.call(internalServer, 0, '127.0.0.1', () => {
      const addr = internalServer.address();
      if (!addr || typeof addr === 'string') {
        internalBaseUrlPromise = null;
        reject(new Error('Failed to bind internal loopback server.'));
        return;
      }
      internalServer.unref();
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });

  return internalBaseUrlPromise;
}

async function runFfprobe(accessToken: string, fileId: string): Promise<ProbeInfo> {
  const cached = probeCache.get(fileId);
  if (cached && Date.now() - cached.cachedAt < PROBE_CACHE_TTL_MS) {
    return cached.info;
  }

  const internalBaseUrl = await getInternalBaseUrl();
  const nonce = createInternalGrant(accessToken, fileId);
  const inputUrl = `${internalBaseUrl}/api/drive/internal/${nonce}`;

  return new Promise<ProbeInfo>((resolve, reject) => {
    const proc = spawn(
      'ffprobe',
      [
        '-v',
        'error',
        '-probesize',
        '3000000',
        '-analyzeduration',
        '3000000',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        inputUrl,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      internalGrants.delete(nonce);
      reject(new Error('Probe timed out'));
    }, 12000);

    proc.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    proc.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      internalGrants.delete(nonce);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      internalGrants.delete(nonce);
      if (code !== 0) {
        reject(new Error(stderr.slice(0, 200) || `ffprobe exited with ${code}`));
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as {
          streams?: Array<{
            codec_type?: string;
            codec_name?: string;
            pix_fmt?: string;
            profile?: string;
            width?: number;
            height?: number;
          }>;
          format?: { format_name?: string; duration?: string };
        };
        const video = (parsed.streams || []).find((s) => s.codec_type === 'video');
        const audio = (parsed.streams || []).find((s) => s.codec_type === 'audio');
        const videoCodec = (video?.codec_name || '').toLowerCase();
        const audioCodec = (audio?.codec_name || '').toLowerCase();
        const pixFmt = (video?.pix_fmt || '').toLowerCase();
        const profile = (video?.profile || '').toLowerCase();
        const container = (parsed.format?.format_name || '').toLowerCase();
        const durationSec = Number(parsed.format?.duration || 0) || 0;

        const browserVideoCodecs = new Set(['h264', 'vp8', 'vp9', 'av1']);
        const browserAudioCodecs = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac', '']);
        const unsupportedH264PixFmt =
          videoCodec === 'h264' &&
          ((pixFmt !== '' && !['yuv420p', 'yuvj420p', 'nv12'].includes(pixFmt)) ||
            /10|4:2:2|4:4:4/i.test(profile));
        const needsVideoTranscode = Boolean(
          (videoCodec && !browserVideoCodecs.has(videoCodec)) || unsupportedH264PixFmt
        );
        const needsAudioTranscode = Boolean(audioCodec && !browserAudioCodecs.has(audioCodec));
        const isNativeWebm =
          container.includes('webm') &&
          ['vp8', 'vp9', 'av1'].includes(videoCodec) &&
          (!audioCodec || ['opus', 'vorbis'].includes(audioCodec));
        const nonNativeContainer =
          !isNativeWebm && /matroska|avi|mpegts|flv|wmv|asf|mpeg/.test(container);
        const canRemuxVideoToMp4 = videoCodec === 'h264' && !needsVideoTranscode;

        let recommendedMode: ProbeInfo['recommendedMode'] = 'direct';
        if (needsVideoTranscode) {
          recommendedMode = 'transcode';
        } else if (needsAudioTranscode || nonNativeContainer) {
          recommendedMode = canRemuxVideoToMp4 ? 'audio-remux' : 'transcode';
        }

        const info: ProbeInfo = {
          videoCodec,
          audioCodec,
          container,
          width: Number(video?.width || 0),
          height: Number(video?.height || 0),
          durationSec,
          needsAudioTranscode,
          needsVideoTranscode,
          recommendedMode,
        };
        if (probeCache.size >= MAX_PROBE_CACHE) {
          const oldest = probeCache.keys().next().value;
          if (oldest) probeCache.delete(oldest);
        }
        probeCache.set(fileId, { info, cachedAt: Date.now() });
        resolve(info);
      } catch {
        reject(new Error('Failed to parse media info'));
      }
    });
  });
}

async function streamFfmpegTranscode(
  req: Request,
  res: Response,
  accessToken: string,
  fileId: string,
  mode: 'audio-remux' | 'transcode',
  startSecRaw: unknown
) {
  const parsedStart = Number(startSecRaw);
  const startSec =
    Number.isFinite(parsedStart) && parsedStart > 0
      ? Math.min(86400, parsedStart)
      : 0;

  let internalBaseUrl: string;
  try {
    internalBaseUrl = await getInternalBaseUrl();
  } catch (err) {
    console.error('Internal loopback server error:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Compatibility streaming unavailable.' });
    return;
  }

  const nonce = createInternalGrant(accessToken, fileId);
  const inputUrl = `${internalBaseUrl}/api/drive/internal/${nonce}`;

  const args: string[] = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-probesize',
    '3000000',
    '-analyzeduration',
    '3000000',
    '-fflags',
    '+genpts+discardcorrupt',
  ];
  if (startSec > 0.25) {
    args.push('-ss', startSec.toFixed(2));
  }
  args.push('-i', inputUrl, '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn');

  if (mode === 'audio-remux') {
    args.push('-c:v', 'copy');
  } else {
    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'superfast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-profile:v',
      'high',
      '-level:v',
      '4.1',
      '-vf',
      'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-maxrate',
      '6500k',
      '-bufsize',
      '13000k',
      '-g',
      '48',
      '-keyint_min',
      '48',
      '-sc_threshold',
      '0',
      '-threads',
      '0'
    );
  }

  args.push(
    '-c:a',
    'aac',
    '-ar',
    '48000',
    '-b:a',
    mode === 'audio-remux' ? '192k' : '160k',
    '-ac',
    '2',
    '-avoid_negative_ts',
    'make_zero',
    '-max_muxing_queue_size',
    '2048',
    '-movflags',
    'frag_keyframe+empty_moov+default_base_moof',
    '-flush_packets',
    '1',
    '-f',
    'mp4',
    'pipe:1'
  );

  const proc: ChildProcess = spawn('ffmpeg', args, {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let headersSent = false;
  let clientClosed = false;

  const cleanup = () => {
    clientClosed = true;
    internalGrants.delete(nonce);
    if (!proc.killed) {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
  };

  req.on('close', cleanup);

  proc.stdout?.on('data', (chunk: Buffer) => {
    if (clientClosed || res.writableEnded) return;
    if (!headersSent) {
      headersSent = true;
      res.status(200);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Lumaire-Mode', mode);
    }
    if (!res.write(chunk)) {
      proc.stdout?.pause();
      res.once('drain', () => {
        if (!clientClosed) proc.stdout?.resume();
      });
    }
  });

  proc.stderr?.on('data', (chunk) => {
    const msg = String(chunk).trim();
    if (msg) console.error('ffmpeg:', msg.slice(0, 240));
  });

  proc.on('error', (err) => {
    console.error('ffmpeg spawn error:', err);
    cleanup();
    if (!headersSent && !res.headersSent) {
      res.status(500).json({ error: 'Compatibility streaming unavailable.' });
    } else if (!res.writableEnded) {
      res.end();
    }
  });

  proc.on('close', () => {
    internalGrants.delete(nonce);
    if (clientClosed) return;
    if (!headersSent && !res.headersSent) {
      res.status(502).json({ error: 'Compatibility streaming failed to start.' });
    } else if (!res.writableEnded) {
      res.end();
    }
  });
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '128kb' }));

  // Loopback-only internal stream endpoint for local ffmpeg/ffprobe child processes.
  // Keeps Google OAuth tokens strictly out of subprocess CLI arguments.
  app.get('/api/drive/internal/:nonce', async (req: Request, res: Response) => {
    if (!isLoopback(req.socket.remoteAddress)) {
      res.status(403).end();
      return;
    }
    const { nonce } = req.params;
    const grant = internalGrants.get(nonce);
    if (!grant || grant.expiresAt <= Date.now()) {
      internalGrants.delete(nonce);
      res.status(404).end();
      return;
    }
    await proxyDriveDirectStream(req, res, grant.accessToken, grant.fileId);
  });

  // Create opaque server-memory media session
  app.post('/api/drive/media-session', async (req: Request, res: Response) => {
    const accessToken = extractBearerToken(req);
    if (!accessToken) {
      res.status(401).json({ error: 'Missing bearer access token.' });
      return;
    }

    try {
      const verifyRes = await fetch(
        'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );

      if (!verifyRes.ok) {
        const status = verifyRes.status === 401 ? 401 : 403;
        res.status(status).json({ error: 'Google Drive authorization is invalid or expired.' });
        return;
      }

      const verifyData = (await verifyRes.json()) as { user?: { emailAddress?: string } };
      if (sessions.size >= MAX_SESSIONS) {
        const oldestKey = sessions.keys().next().value;
        if (oldestKey) sessions.delete(oldestKey);
      }

      const sessionId = crypto.randomUUID();
      const now = Date.now();
      sessions.set(sessionId, {
        accessToken,
        userEmail: verifyData.user?.emailAddress,
        createdAt: now,
        expiresAt: now + SESSION_TTL_MS,
        lastVerifiedAt: now,
        thumbCache: new Map(),
      });

      setMediaSessionCookie(req, res, sessionId);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ sessionId, expiresAt: now + SESSION_TTL_MS });
    } catch (err) {
      console.error('Error creating media session:', err);
      res.status(502).json({ error: 'Unable to verify Google Drive session.' });
    }
  });

  // Restore opaque server-memory media session from HttpOnly cookie (or encrypted 30-day refresh cookie)
  app.get('/api/drive/media-session/current', async (req: Request, res: Response) => {
    const isSecure = isSecureRequest(req);
    const sid = getCookie(req, MEDIA_SESSION_COOKIE);
    const session = sid ? getValidSession(sid) : null;

    if (sid && session) {
      const now = Date.now();
      if (
        session.refreshToken &&
        (!session.accessTokenExpiresAt || now >= session.accessTokenExpiresAt - 120_000)
      ) {
        await ensureFreshSessionToken(session);
      }

      if (!session.lastVerifiedAt || now - session.lastVerifiedAt > 5 * 60 * 1000) {
        try {
          const verifyRes = await fetch(
            'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',
            {
              headers: { Authorization: `Bearer ${session.accessToken}` },
              signal: AbortSignal.timeout(5000),
            }
          );
          if (verifyRes.status === 401 && session.refreshToken) {
            const refreshed = await ensureFreshSessionToken(session, true);
            if (!refreshed) {
              sessions.delete(sid);
              clearMediaSessionCookie(req, res);
              clearRefreshTokenCookie(req, res, isSecure);
              res.status(401).json({ error: 'Google Drive session expired.' });
              return;
            }
          } else if (!verifyRes.ok) {
            sessions.delete(sid);
            clearMediaSessionCookie(req, res);
            res.status(401).json({ error: 'Google Drive session expired.' });
            return;
          } else {
            session.lastVerifiedAt = now;
          }
        } catch {
          // Keep session if Google check transiently fails
        }
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        sessionId: sid,
        userEmail: session.userEmail,
        expiresAt: session.expiresAt,
        persistent: Boolean(session.refreshToken),
      });
      return;
    }

    // Attempt transparent recovery from encrypted HttpOnly refresh-token cookie (e.g. after server restart)
    const rtRaw = getCookie(req, REFRESH_TOKEN_COOKIE);
    const rtPayload = decryptRefreshCookie(rtRaw);
    if (rtPayload && isGoogleOfflineOAuthConfigured()) {
      const refreshed = await refreshGoogleAccessToken(rtPayload.rt);
      if (refreshed) {
        if (sessions.size >= MAX_SESSIONS) {
          const oldestKey = sessions.keys().next().value;
          if (oldestKey) sessions.delete(oldestKey);
        }
        const now = Date.now();
        const newSid = crypto.randomUUID();
        const activeRt = refreshed.refreshToken || rtPayload.rt;
        const expiresAt = now + SESSION_TTL_MS;
        sessions.set(newSid, {
          accessToken: refreshed.accessToken,
          refreshToken: activeRt,
          accessTokenExpiresAt: now + refreshed.expiresInSec * 1000,
          userEmail: rtPayload.email,
          createdAt: now,
          expiresAt,
          lastVerifiedAt: now,
          thumbCache: new Map(),
        });
        setMediaSessionCookie(req, res, newSid);
        setRefreshTokenCookie(
          req,
          res,
          { rt: activeRt, email: rtPayload.email, iat: now },
          isSecure
        );
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          sessionId: newSid,
          userEmail: rtPayload.email,
          expiresAt,
          persistent: true,
        });
        return;
      }
      clearRefreshTokenCookie(req, res, isSecure);
    }

    if (sid) clearMediaSessionCookie(req, res);
    res.status(401).json({ error: 'No active media session.' });
  });

  const revokeSessionById = (sessionId: string) => {
    const existing = sessions.get(sessionId);
    sessions.delete(sessionId);
    if (existing?.refreshToken) {
      void revokeGoogleToken(existing.refreshToken);
    }
    for (const [roomId, room] of rooms.entries()) {
      if (room.hostSessionId === sessionId) {
        closeRoom(roomId, 'The host signed out.');
      }
    }
    for (const [token, grant] of castGrants.entries()) {
      if (grant.hostSessionId === sessionId) {
        castGrants.delete(token);
      }
    }
  };

  // Revoke session from cookie (when client has no sessionId in memory)
  app.delete('/api/drive/media-session', (req: Request, res: Response) => {
    const isSecure = isSecureRequest(req);
    const sid = getCookie(req, MEDIA_SESSION_COOKIE);
    const hadSessionRt = Boolean(sid && sessions.get(sid)?.refreshToken);
    if (sid && sessions.has(sid)) revokeSessionById(sid);
    if (!hadSessionRt) {
      const rtPayload = decryptRefreshCookie(getCookie(req, REFRESH_TOKEN_COOKIE));
      if (rtPayload?.rt) void revokeGoogleToken(rtPayload.rt);
    }
    clearMediaSessionCookie(req, res);
    clearRefreshTokenCookie(req, res, isSecure);
    res.status(204).end();
  });

  // Revoke session and close any Watch Together rooms hosted by this session
  app.delete('/api/drive/media-session/:sessionId', (req: Request, res: Response) => {
    const isSecure = isSecureRequest(req);
    const { sessionId } = req.params;
    const hadSessionRt = Boolean(sessionId && sessions.get(sessionId)?.refreshToken);
    if (sessionId && sessions.has(sessionId)) {
      revokeSessionById(sessionId);
    }
    if (!hadSessionRt) {
      const rtPayload = decryptRefreshCookie(getCookie(req, REFRESH_TOKEN_COOKIE));
      if (rtPayload?.rt) void revokeGoogleToken(rtPayload.rt);
    }
    clearMediaSessionCookie(req, res);
    clearRefreshTokenCookie(req, res, isSecure);
    res.status(204).end();
  });

  // Read-only Google Drive v3 JSON proxy using opaque server-side session
  app.get('/api/drive/api/:sessionId/*', async (req: Request, res: Response) => {
    const { sessionId } = req.params;
    const session = await getFreshSession(sessionId);
    if (!session) {
      res.status(401).json({ error: 'Media session expired. Please reconnect Google Drive.' });
      return;
    }

    const resource = String((req.params as Record<string, string>)[0] || '').replace(/^\/+/, '');
    if (!/^(drives|files|files\/[a-zA-Z0-9_-]{1,128}|about)$/.test(resource)) {
      res.status(400).json({ error: 'Unsupported Drive API resource.' });
      return;
    }
    if (String(req.query.alt || '').toLowerCase() === 'media') {
      res.status(400).json({ error: 'Use the streaming endpoint for file media.' });
      return;
    }

    const qIdx = req.originalUrl.indexOf('?');
    const qs = qIdx >= 0 ? req.originalUrl.slice(qIdx) : '';
    try {
      const upstream = await fetch(`https://www.googleapis.com/drive/v3/${resource}${qs}`, {
        headers: { Authorization: `Bearer ${session.accessToken}` },
        signal: AbortSignal.timeout(15000),
      });
      if (upstream.status === 401) {
        revokeSessionById(sessionId);
        clearMediaSessionCookie(req, res);
        res.status(401).json({ error: 'Google Drive session expired.' });
        return;
      }
      const text = await upstream.text();
      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(text);
    } catch (err) {
      console.error('Drive API proxy error:', err);
      res.status(502).json({ error: 'Unable to reach Google Drive.' });
    }
  });

  // Direct HTTP 206 Byte-Range streaming proxy
  app.get('/api/drive/stream/:sessionId/:fileId', async (req: Request, res: Response) => {
    const { sessionId, fileId } = req.params;
    const session = await getFreshSession(sessionId);
    if (!session) {
      res.status(401).json({ error: 'Media session expired. Please reconnect Google Drive.' });
      return;
    }
    if (!DRIVE_FILE_ID_RE.test(fileId)) {
      res.status(400).json({ error: 'Invalid file identifier.' });
      return;
    }
    await proxyDriveDirectStream(req, res, session.accessToken, fileId, () => {
      sessions.delete(sessionId);
    });
  });

  // Probe codec/container details via ffprobe
  app.get('/api/drive/probe/:sessionId/:fileId', async (req: Request, res: Response) => {
    const { sessionId, fileId } = req.params;
    const session = await getFreshSession(sessionId);
    if (!session) {
      res.status(401).json({ error: 'Media session expired.' });
      return;
    }
    if (!DRIVE_FILE_ID_RE.test(fileId)) {
      res.status(400).json({ error: 'Invalid file identifier.' });
      return;
    }
    try {
      const info = await runFfprobe(session.accessToken, fileId);
      res.json(info);
    } catch (err) {
      console.error('Probe failed:', err);
      res.status(502).json({ error: 'Unable to analyze media codecs.' });
    }
  });

  // Live fMP4 compatibility transcoding / audio remux
  app.get('/api/drive/transcode/:sessionId/:fileId', async (req: Request, res: Response) => {
    const { sessionId, fileId } = req.params;
    const session = await getFreshSession(sessionId);
    if (!session) {
      res.status(401).json({ error: 'Media session expired.' });
      return;
    }
    if (!DRIVE_FILE_ID_RE.test(fileId)) {
      res.status(400).json({ error: 'Invalid file identifier.' });
      return;
    }
    const modeParam = req.query.mode === 'audio-remux' ? 'audio-remux' : 'transcode';
    void streamFfmpegTranscode(req, res, session.accessToken, fileId, modeParam, req.query.start);
  });

  // Subtitle proxy with SRT -> WebVTT conversion
  app.get('/api/drive/subtitle/:sessionId/:fileId', async (req: Request, res: Response) => {
    const { sessionId, fileId } = req.params;
    const session = await getFreshSession(sessionId);
    if (!session) {
      res.status(401).json({ error: 'Media session expired.' });
      return;
    }
    if (!DRIVE_FILE_ID_RE.test(fileId)) {
      res.status(400).json({ error: 'Invalid subtitle file identifier.' });
      return;
    }

    try {
      const upstream = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
        { headers: { Authorization: `Bearer ${session.accessToken}` } }
      );
      if (upstream.status === 401) {
        sessions.delete(sessionId);
        res.status(401).json({ error: 'Google Drive session expired.' });
        return;
      }
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Unable to load subtitle file.' });
        return;
      }
      const vtt = srtToVtt(await upstream.text());
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(vtt);
    } catch (err) {
      console.error('Subtitle proxy error:', err);
      res.status(502).json({ error: 'Failed to load subtitle track.' });
    }
  });

  const ALLOWED_META_IMG_HOSTS = new Set([
    'm.media-amazon.com',
    'static.tvmaze.com',
    'upload.wikimedia.org',
  ]);

  const CACHE_ROOT = path.resolve(__dirname, '.cache');
  const POSTER_CACHE_DIR = path.join(CACHE_ROOT, 'posters');
  const META_CACHE_DIR = path.join(CACHE_ROOT, 'metadata');
  const FRAME_CACHE_DIR = path.join(CACHE_ROOT, 'frames');
  const SEGMENTS_CACHE_DIR = path.join(CACHE_ROOT, 'segments');
  try {
    fs.mkdirSync(POSTER_CACHE_DIR, { recursive: true });
    fs.mkdirSync(META_CACHE_DIR, { recursive: true });
    fs.mkdirSync(FRAME_CACHE_DIR, { recursive: true });
    fs.mkdirSync(SEGMENTS_CACHE_DIR, { recursive: true });
  } catch {
    // ignore if read-only fs
  }

  const resolveConfinedPath = (baseDir: string, fileName: string): string | null => {
    const resolvedBase = path.resolve(baseDir);
    const candidate = path.resolve(resolvedBase, fileName);
    return candidate.startsWith(resolvedBase + path.sep) ? candidate : null;
  };

  let lastPruneMs = 0;
  const pruneCacheDir = (dir: string, maxFiles: number, maxBytes: number) => {
    const now = Date.now();
    if (now - lastPruneMs < 5 * 60 * 1000) return;
    lastPruneMs = now;
    try {
      const entries = fs
        .readdirSync(dir)
        .filter((name) => !name.includes('.tmp.'))
        .map((name) => {
          const full = resolveConfinedPath(dir, name);
          if (!full) return null;
          const st = fs.statSync(full);
          if (!st.isFile()) return null;
          return { full, size: st.size, mtimeMs: st.mtimeMs };
        })
        .filter((e): e is { full: string; size: number; mtimeMs: number } => Boolean(e))
        .sort((a, b) => a.mtimeMs - b.mtimeMs);

      let totalBytes = entries.reduce((sum, e) => sum + e.size, 0);
      let count = entries.length;
      for (const e of entries) {
        if (count <= maxFiles && totalBytes <= maxBytes) break;
        try {
          fs.unlinkSync(e.full);
          totalBytes -= e.size;
          count -= 1;
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
  };

  const hashCacheKey = (key: string) =>
    crypto.createHash('sha256').update(key).digest('hex');

  const metadataCache = new Map<string, { data: Record<string, unknown>; cachedAt: number }>();
  const METADATA_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days for hits
  const METADATA_MISS_TTL_MS = 60 * 60 * 1000; // 1 hour for misses
  const inFlightImages = new Map<string, Promise<{ buf: Buffer; contentType: string } | null>>();
  const frameCache = new Map<string, { buf: Buffer; cachedAt: number }>();

  const readMetaDiskCache = (cacheKey: string): { data: Record<string, unknown>; cachedAt: number } | null => {
    const mem = metadataCache.get(cacheKey);
    if (mem) {
      const ttl = (mem.data as { found?: boolean }).found ? METADATA_TTL_MS : METADATA_MISS_TTL_MS;
      if (Date.now() - mem.cachedAt < ttl) return mem;
      metadataCache.delete(cacheKey);
    }
    try {
      const fp = path.join(META_CACHE_DIR, `${hashCacheKey(cacheKey)}.json`);
      if (!fs.existsSync(fp)) return null;
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf8')) as {
        data?: Record<string, unknown>;
        cachedAt?: number;
      };
      if (!parsed.data || typeof parsed.cachedAt !== 'number') return null;
      const ttl = (parsed.data as { found?: boolean }).found ? METADATA_TTL_MS : METADATA_MISS_TTL_MS;
      if (Date.now() - parsed.cachedAt >= ttl) return null;
      const entry = { data: parsed.data, cachedAt: parsed.cachedAt };
      metadataCache.set(cacheKey, entry);
      return entry;
    } catch {
      return null;
    }
  };

  const writeMetaDiskCache = (cacheKey: string, data: Record<string, unknown>) => {
    const entry = { data, cachedAt: Date.now() };
    if (metadataCache.size >= 400) {
      const oldest = metadataCache.keys().next().value;
      if (oldest) metadataCache.delete(oldest);
    }
    metadataCache.set(cacheKey, entry);
    try {
      const fp = path.join(META_CACHE_DIR, `${hashCacheKey(cacheKey)}.json`);
      fs.writeFileSync(fp, JSON.stringify(entry), 'utf8');
    } catch {
      // ignore disk write errors
    }
  };

  // Limit concurrent ffmpeg frame grabs to avoid saturating CPU / Drive bandwidth
  let activeFrameJobs = 0;
  const MAX_CONCURRENT_FRAME_JOBS = 2;
  const frameJobWaiters: Array<() => void> = [];
  const acquireFrameSlot = (): Promise<void> =>
    new Promise((resolve) => {
      if (activeFrameJobs < MAX_CONCURRENT_FRAME_JOBS) {
        activeFrameJobs += 1;
        resolve();
      } else {
        frameJobWaiters.push(() => {
          activeFrameJobs += 1;
          resolve();
        });
      }
    });
  const releaseFrameSlot = () => {
    activeFrameJobs = Math.max(0, activeFrameJobs - 1);
    const next = frameJobWaiters.shift();
    if (next) next();
  };

  async function extractVideoFrameJpeg(accessToken: string, fileId: string): Promise<Buffer | null> {
    await acquireFrameSlot();
    let internalBaseUrl: string;
    try {
      internalBaseUrl = await getInternalBaseUrl();
    } catch {
      releaseFrameSlot();
      return null;
    }
    const nonce = createInternalGrant(accessToken, fileId);
    const inputUrl = `${internalBaseUrl}/api/drive/internal/${nonce}`;
    return new Promise((resolve) => {
      const trySeek = (seekSec: number): Promise<Buffer | null> =>
        new Promise((resolve) => {
          const proc = spawn(
            'ffmpeg',
            [
              '-hide_banner',
              '-loglevel',
              'error',
              '-ss',
              String(seekSec),
              '-i',
              inputUrl,
              '-frames:v',
              '1',
              '-vf',
              'scale=640:-2',
              '-f',
              'image2',
              '-c:v',
              'mjpeg',
              '-q:v',
              '4',
              'pipe:1',
            ],
            { stdio: ['ignore', 'pipe', 'ignore'] }
          );
          const chunks: Buffer[] = [];
          let size = 0;
          const timer = setTimeout(() => {
            proc.kill('SIGKILL');
            resolve(null);
          }, 7500);

          proc.stdout.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size < 2 * 1024 * 1024) chunks.push(chunk);
          });
          proc.on('error', () => {
            clearTimeout(timer);
            resolve(null);
          });
          proc.on('close', (code) => {
            clearTimeout(timer);
            if (code === 0 && chunks.length > 0) {
              resolve(Buffer.concat(chunks));
            } else {
              resolve(null);
            }
          });
        });

      const runAll = async (): Promise<Buffer | null> => {
        try {
          for (const sec of [90, 15, 3]) {
            const buf = await trySeek(sec);
            // Tiny JPEGs (< ~2.5 KB at 640px wide) are almost always solid black fade-in frames
            if (buf && buf.length > 2600) return buf;
          }
          return null;
        } finally {
          internalGrants.delete(nonce);
          releaseFrameSlot();
        }
      };

      void runAll().then(resolve);
    });
  }

  // Authenticated thumbnail proxy with unmodified signed-URL fallback and ffmpeg frame capture
  async function serveDriveThumbnail(res: Response, session: MediaSession, sessionId: string, fileId: string) {
    const now = Date.now();
    const cached = session.thumbCache.get(fileId);
    let thumbUrl = cached && now - cached.cachedAt < THUMB_META_TTL_MS ? cached.url : null;

    const fetchDriveThumbLink = async (): Promise<string | null> => {
      const metaRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=thumbnailLink&supportsAllDrives=true`,
        { headers: { Authorization: `Bearer ${session.accessToken}` } }
      );
      if (metaRes.status === 401) {
        sessions.delete(sessionId);
        res.status(401).end();
        return '__UNAUTHORIZED__';
      }
      if (!metaRes.ok) return null;
      const meta = (await metaRes.json()) as { thumbnailLink?: string };
      return meta.thumbnailLink || null;
    };

    const tryFetchImage = async (rawUrl: string, withAuth: boolean): Promise<globalThis.Response | null> => {
      if (!isAllowedGoogleThumbUrl(rawUrl)) return null;
      try {
        const imgRes = await fetch(rawUrl, {
          headers: withAuth ? { Authorization: `Bearer ${session.accessToken}` } : undefined,
        });
        const ct = imgRes.headers.get('content-type') || '';
        if (imgRes.ok && imgRes.body && ct.startsWith('image/')) {
          return imgRes;
        }
      } catch {
        // try next fallback
      }
      return null;
    };

    try {
      if (!thumbUrl) {
        const fetched = await fetchDriveThumbLink();
        if (fetched === '__UNAUTHORIZED__') return;
        thumbUrl = fetched;
        if (thumbUrl) session.thumbCache.set(fileId, { url: thumbUrl, cachedAt: now });
      }

      let imgRes: globalThis.Response | null = null;
      if (thumbUrl) {
        const upscaled = thumbUrl.replace(/=s\d+$/, '=s1280');
        if (upscaled !== thumbUrl) {
          imgRes = await tryFetchImage(upscaled, false);
        }
        // Fallback to exact unmodified signed Google URL
        if (!imgRes) {
          imgRes = await tryFetchImage(thumbUrl, false);
        }
        if (!imgRes) {
          imgRes = await tryFetchImage(thumbUrl, true);
        }
      }

      if (imgRes && imgRes.body) {
        res.setHeader('Content-Type', imgRes.headers.get('content-type') || 'image/jpeg');
        res.setHeader('Cache-Control', 'private, max-age=900');
        const nodeStream = Readable.fromWeb(imgRes.body as unknown as import('stream/web').ReadableStream);
        nodeStream.on('error', () => res.destroy());
        nodeStream.pipe(res);
        return;
      }

      // Last-resort real frame grab from video using ffmpeg (cached on disk + in memory)
      const cachedFrame = frameCache.get(fileId);
      if (cachedFrame && now - cachedFrame.cachedAt < THUMB_META_TTL_MS) {
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.send(cachedFrame.buf);
        return;
      }

      const diskFramePath = resolveConfinedPath(FRAME_CACHE_DIR, `${fileId}.jpg`);
      if (diskFramePath) {
        try {
          if (fs.existsSync(diskFramePath)) {
            const buf = fs.readFileSync(diskFramePath);
            if (buf.length > 2600) {
              frameCache.set(fileId, { buf, cachedAt: now });
              res.setHeader('Content-Type', 'image/jpeg');
              res.setHeader('Cache-Control', 'private, max-age=86400');
              res.send(buf);
              return;
            }
          }
        } catch {
          // continue to extract
        }
      }

      const buf = await extractVideoFrameJpeg(session.accessToken, fileId);
      if (buf && buf.length > 0) {
        if (frameCache.size >= 80) {
          const oldest = frameCache.keys().next().value;
          if (oldest) frameCache.delete(oldest);
        }
        frameCache.set(fileId, { buf, cachedAt: now });
        if (diskFramePath) {
          try {
            fs.writeFileSync(diskFramePath, buf);
            pruneCacheDir(FRAME_CACHE_DIR, 200, 60 * 1024 * 1024);
          } catch {
            // ignore
          }
        }
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.send(buf);
        return;
      }

      res.status(404).end();
    } catch {
      if (!res.headersSent) res.status(404).end();
    }
  }

  app.get('/api/drive/thumb/:sessionId/:fileId', async (req: Request, res: Response) => {
    const { sessionId, fileId } = req.params;
    const session = await getFreshSession(sessionId);
    if (!session || !DRIVE_FILE_ID_RE.test(fileId)) {
      res.status(session ? 400 : 401).end();
      return;
    }
    await serveDriveThumbnail(res, session, sessionId, fileId);
  });

  // ===== Automatic & Manual IMDb / TVMaze / Wikipedia Metadata Enrichment =====

  type ImdbSuggestionItem = {
    id?: string;
    l?: string;
    y?: number;
    yr?: string;
    q?: string;
    qid?: string;
    s?: string;
    i?: { imageUrl?: string; width?: number; height?: number };
  };

  const wrapAllowedMetaProxy = (u?: string): string | undefined => {
    if (!u) return undefined;
    try {
      const parsed = new URL(u);
      if (parsed.protocol === 'https:' && ALLOWED_META_IMG_HOSTS.has(parsed.hostname.toLowerCase())) {
        return `/api/metadata/image?url=${encodeURIComponent(u)}`;
      }
    } catch {
      return undefined;
    }
    return undefined;
  };

  const resizeImdbImage = (rawUrl: string, widthPx: number): string =>
    rawUrl.replace(/\._V1_.*\.jpg$/i, `._V1_QL80_UX${widthPx}_.jpg`);

  const fetchImdbSuggestions = async (query: string): Promise<ImdbSuggestionItem[]> => {
    const cleaned = query.trim();
    if (cleaned.length < 2) return [];
    const firstChar = cleaned.toLowerCase().replace(/[^a-z0-9]/g, '').charAt(0) || 'x';
    const url = `https://v3.sg.media-imdb.com/suggestion/${firstChar}/${encodeURIComponent(
      cleaned.toLowerCase()
    )}.json`;
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Lumaire/1.0' } });
      if (!r.ok) return [];
      const data = (await r.json()) as { d?: ImdbSuggestionItem[] };
      return Array.isArray(data.d) ? data.d : [];
    } catch {
      return [];
    }
  };

  const parseImdbIdFromInput = (raw: string): string | undefined => {
    const m = raw.trim().match(/\b(tt\d{6,10})\b/i);
    return m ? m[1].toLowerCase() : undefined;
  };

  const normalizeForCompare = (text: string): string =>
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  // Interactive IMDb search endpoint (supports title query or pasted tt-ID / IMDb URL)
  app.get('/api/metadata/search', async (req: Request, res: Response) => {
    const rawQuery = sanitizePlainText(req.query.q, 160);
    const kindParam = req.query.kind === 'series' ? 'series' : req.query.kind === 'movie' ? 'movie' : undefined;
    if (!rawQuery || rawQuery.length < 2) {
      res.json({ results: [] });
      return;
    }

    const directId = parseImdbIdFromInput(rawQuery);
    const suggestions = await fetchImdbSuggestions(directId || rawQuery);
    const validQids = new Set(['movie', 'tvMovie', 'video', 'short', 'tvSeries', 'tvMiniSeries', 'tvSpecial']);
    const seriesQids = new Set(['tvSeries', 'tvMiniSeries', 'tvSpecial']);

    const seen = new Set<string>();
    const results = suggestions
      .filter((c) => {
        if (!c.id || !/^tt\d+$/i.test(c.id)) return false;
        if (seen.has(c.id)) return false;
        if (c.qid && !validQids.has(c.qid)) return false;
        seen.add(c.id);
        return true;
      })
      .map((c) => {
        const isSeries = Boolean(c.qid && seriesQids.has(c.qid));
        const rawImg = c.i?.imageUrl;
        return {
          imdbId: c.id!,
          title: c.l || c.id!,
          year: c.y,
          yearLabel: c.yr || (c.y ? String(c.y) : undefined),
          kind: isSeries ? ('series' as const) : ('movie' as const),
          kindLabel: c.q || (isSeries ? 'TV series' : 'Movie'),
          cast: c.s || undefined,
          posterUrl: rawImg ? wrapAllowedMetaProxy(resizeImdbImage(rawImg, 600)) : undefined,
          backdropUrl: rawImg ? wrapAllowedMetaProxy(resizeImdbImage(rawImg, 1280)) : undefined,
          scoreBoost: kindParam && (isSeries ? 'series' : 'movie') === kindParam ? 1 : 0,
        };
      })
      .sort((a, b) => (b.posterUrl ? 2 : 0) + b.scoreBoost - ((a.posterUrl ? 2 : 0) + a.scoreBoost))
      .slice(0, 12)
      .map(({ scoreBoost: _scoreBoost, ...rest }) => rest);

    res.json({ results });
  });

  app.get('/api/metadata/lookup', async (req: Request, res: Response) => {
    const titleRaw = sanitizePlainText(req.query.title, 120);
    const kind = req.query.kind === 'series' ? 'series' : 'movie';
    const yearNum = Number(req.query.year);
    const year = Number.isFinite(yearNum) && yearNum >= 1900 && yearNum <= 2035 ? yearNum : undefined;
    const imdbIdParam = typeof req.query.imdbId === 'string' ? parseImdbIdFromInput(req.query.imdbId) : undefined;

    if ((!titleRaw || titleRaw.length < 2) && !imdbIdParam) {
      res.status(400).json({ error: 'Title or IMDb ID is required.' });
      return;
    }

    const cacheKey = imdbIdParam
      ? `imdb:${imdbIdParam}:${kind}`
      : `${kind}:${titleRaw.toLowerCase()}:${year || ''}`;
    const cached = readMetaDiskCache(cacheKey);
    if (cached && (kind !== 'series' || cached.data.bannerChecked)) {
      res.json(cached.data);
      return;
    }

    let imdbId = imdbIdParam;
    let posterUrl: string | undefined;
    let backdropUrl: string | undefined;
    let hasWideBackdrop = false;
    let bannerChecked = false;
    let overview = '';
    let cast = '';
    let genres: string[] = [];
    let matchedYear = year;
    let matchedTitle = titleRaw;
    let episodes: Record<string, { title?: string; imageUrl?: string; summary?: string }> | undefined;

    // 1. IMDb public suggestion lookup (supports direct tt-ID or multi-variant title search)
    const wantedQids =
      kind === 'series'
        ? new Set(['tvSeries', 'tvMiniSeries', 'tvSpecial'])
        : new Set(['movie', 'tvMovie', 'video', 'short']);

    if (imdbIdParam) {
      const items = await fetchImdbSuggestions(imdbIdParam);
      const exact = items.find((c) => c.id?.toLowerCase() === imdbIdParam) || items[0];
      if (exact) {
        imdbId = exact.id;
        if (exact.i?.imageUrl) {
          posterUrl = resizeImdbImage(exact.i.imageUrl, 600);
          if (exact.i.width && exact.i.height && exact.i.width / exact.i.height >= 1.25) {
            backdropUrl = resizeImdbImage(exact.i.imageUrl, 1600);
            hasWideBackdrop = true;
          } else {
            backdropUrl = resizeImdbImage(exact.i.imageUrl, 1280);
          }
        }
        if (exact.s) cast = exact.s;
        if (exact.y) matchedYear = exact.y;
        if (exact.l) matchedTitle = exact.l;
      }
    } else {
      const queryVariants: string[] = [titleRaw];
      const noPunct = titleRaw.replace(/[:\-–—]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
      if (noPunct !== titleRaw) queryVariants.push(noPunct);
      if (titleRaw.includes(':')) {
        const afterColon = titleRaw.split(':').pop()?.trim();
        if (afterColon && afterColon.length >= 3) queryVariants.push(afterColon);
      }

      const normalizedTarget = normalizeForCompare(titleRaw);
      let bestItem: ImdbSuggestionItem | undefined;
      let bestScore = -1;

      for (const variant of queryVariants.slice(0, 3)) {
        const candidates = await fetchImdbSuggestions(variant);
        for (const c of candidates) {
          if (!c.i?.imageUrl) continue;
          let score = 0;
          if (c.qid && wantedQids.has(c.qid)) score += 6;
          else if (c.qid && (c.qid === 'movie' || c.qid === 'tvSeries' || c.qid === 'tvMiniSeries')) score += 2;
          const cTitle = normalizeForCompare(c.l || '');
          if (cTitle === normalizedTarget) score += 10;
          else if (cTitle.startsWith(normalizedTarget) || normalizedTarget.startsWith(cTitle)) score += 5;
          else if (cTitle.includes(normalizedTarget) || normalizedTarget.includes(cTitle)) score += 3;
          // Word overlap boost for subtitles / slight differences
          const targetWords = normalizedTarget.split(' ').filter((w) => w.length >= 3);
          const candWords = new Set(cTitle.split(' '));
          if (targetWords.length > 0) {
            const overlap = targetWords.filter((w) => candWords.has(w)).length / targetWords.length;
            if (overlap >= 0.75) score += 5;
            else if (overlap >= 0.5) score += 2;
          }
          if (year && c.y) {
            if (c.y === year) score += 10;
            else if (Math.abs(c.y - year) === 1) score += 4;
            else score -= 4;
          }
          if (score > bestScore) {
            bestScore = score;
            bestItem = c;
          }
        }
        if (bestScore >= 14) break;
      }

      if (bestItem && bestScore >= 4 && bestItem.i?.imageUrl) {
        imdbId = bestItem.id;
        posterUrl = resizeImdbImage(bestItem.i.imageUrl, 600);
        if (
          bestItem.i.width &&
          bestItem.i.height &&
          bestItem.i.width / bestItem.i.height >= 1.25
        ) {
          backdropUrl = resizeImdbImage(bestItem.i.imageUrl, 1600);
          hasWideBackdrop = true;
        } else {
          backdropUrl = resizeImdbImage(bestItem.i.imageUrl, 1280);
        }
        if (bestItem.s) cast = bestItem.s;
        if (bestItem.y && !matchedYear) matchedYear = bestItem.y;
        if (bestItem.l) matchedTitle = bestItem.l;
      }
    }

    // 2. TVMaze for TV series summaries, genres, fallback poster, AND official episode titles/stills
    if (kind === 'series') {
      try {
        type TvMazeShow = {
          id?: number;
          name?: string;
          premiered?: string;
          genres?: string[];
          summary?: string;
          image?: { original?: string; medium?: string };
        };
        let tv: TvMazeShow | null = null;

        if (imdbId) {
          const byImdb = await fetch(`https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(imdbId)}`);
          if (byImdb.ok) tv = (await byImdb.json()) as TvMazeShow;
        }
        if (!tv && (matchedTitle || titleRaw)) {
          const q = matchedTitle || titleRaw;
          const byQuery = await fetch(
            `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(q)}`
          );
          if (byQuery.ok) tv = (await byQuery.json()) as TvMazeShow;
        }

        if (tv) {
          if (tv.summary) {
            overview = tv.summary.replace(/<[^>]+>/g, '').trim();
          }
          if (Array.isArray(tv.genres) && tv.genres.length > 0) {
            genres = tv.genres.slice(0, 4);
          }
          if (!posterUrl && (tv.image?.original || tv.image?.medium)) {
            posterUrl = tv.image.original || tv.image.medium;
          }
          if (!matchedYear && tv.premiered) {
            const yr = Number(tv.premiered.slice(0, 4));
            if (yr >= 1900) matchedYear = yr;
          }
          if (!matchedTitle && tv.name) matchedTitle = tv.name;

          // Fetch official widescreen backgrounds, episode titles & landscape stills
          if (tv.id) {
            bannerChecked = true;
            const [epFetchResult, imgFetchResult] = await Promise.allSettled([
              fetch(`https://api.tvmaze.com/shows/${tv.id}/episodes`),
              fetch(`https://api.tvmaze.com/shows/${tv.id}/images`),
            ]);

            if (imgFetchResult.status === 'fulfilled' && imgFetchResult.value.ok) {
              try {
                const rawImgs = (await imgFetchResult.value.json()) as Array<{
                  type?: string;
                  main?: boolean;
                  resolutions?: {
                    original?: { url?: string; width?: number; height?: number };
                  };
                }>;
                const backgrounds = rawImgs
                  .filter((img) => {
                    const orig = img.resolutions?.original;
                    if (img.type !== 'background' || !orig?.url) return false;
                    if (orig.width && orig.height && orig.width / orig.height < 1.35) return false;
                    return true;
                  })
                  .sort((a, b) => {
                    const wa = a.resolutions?.original?.width || 0;
                    const wb = b.resolutions?.original?.width || 0;
                    // Prefer crisp 1080p–2K widescreen (fast load) over massive 4K files, then main
                    const scoreA = wa >= 1200 && wa <= 2560 ? 3 : wa > 2560 ? 2 : 1;
                    const scoreB = wb >= 1200 && wb <= 2560 ? 3 : wb > 2560 ? 2 : 1;
                    if (scoreA !== scoreB) return scoreB - scoreA;
                    if (Boolean(a.main) !== Boolean(b.main)) return a.main ? -1 : 1;
                    return wb - wa;
                  });
                const chosenBg = backgrounds[0]?.resolutions?.original?.url;
                if (chosenBg) {
                  backdropUrl = chosenBg;
                  hasWideBackdrop = true;
                }
              } catch {
                // ignore image parse error
              }
            }

            if (epFetchResult.status === 'fulfilled' && epFetchResult.value.ok) {
              try {
                const rawEps = (await epFetchResult.value.json()) as Array<{
                  season?: number;
                  number?: number;
                  name?: string;
                  summary?: string;
                  image?: { medium?: string; original?: string };
                }>;
                const map: Record<string, { title?: string; imageUrl?: string; summary?: string }> = {};
                for (const ep of rawEps.slice(0, 400)) {
                  if (typeof ep.season !== 'number' || typeof ep.number !== 'number') continue;
                  const key = `S${String(ep.season).padStart(2, '0')}E${String(ep.number).padStart(2, '0')}`;
                  const img = ep.image?.medium || ep.image?.original;
                  map[key] = {
                    title: ep.name?.trim() || undefined,
                    imageUrl: wrapAllowedMetaProxy(img),
                    summary: ep.summary ? ep.summary.replace(/<[^>]+>/g, '').trim().slice(0, 260) : undefined,
                  };
                }
                if (Object.keys(map).length > 0) episodes = map;
              } catch {
                // ignore episode fetch error
              }
            }
          }
        }
      } catch {
        // ignore
      }
    }

    // 3. Wikipedia REST summary for movie synopses (and poster fallback)
    if (!overview || !posterUrl) {
      const wikiCandidateTitle = matchedTitle || titleRaw;
      try {
        const slug = encodeURIComponent(wikiCandidateTitle.replace(/\s+/g, '_'));
        const wikiRes = await fetch(
          `https://en.wikipedia.org/api/rest_v1/page/summary/${slug}`,
          { headers: { 'User-Agent': 'Lumaire/1.0' } }
        );
        if (wikiRes.ok) {
          const wiki = (await wikiRes.json()) as {
            extract?: string;
            type?: string;
            thumbnail?: { source?: string };
            originalimage?: { source?: string };
          };
          if (wiki.type === 'standard') {
            if (!overview && wiki.extract) {
              const firstPara = wiki.extract.split('\n')[0].trim();
              if (firstPara.length <= 420) {
                overview = firstPara;
              } else {
                const clipped = firstPara.slice(0, 420);
                // Prefer sentence boundary avoiding single-letter initials like "James T."
                const sentenceMatch = [...clipped.matchAll(/(?<![A-Z])[.!?]\s/g)];
                const lastEnd = sentenceMatch.length > 0 ? sentenceMatch[sentenceMatch.length - 1].index : -1;
                if (typeof lastEnd === 'number' && lastEnd >= 140) {
                  overview = clipped.slice(0, lastEnd + 1).trim();
                } else {
                  const lastSpace = clipped.lastIndexOf(' ');
                  overview = `${(lastSpace > 0 ? clipped.slice(0, lastSpace) : clipped).trim()}…`;
                }
              }
            }
            if (!posterUrl && (wiki.originalimage?.source || wiki.thumbnail?.source)) {
              const rawWikiImg = wiki.originalimage?.source || wiki.thumbnail?.source;
              if (rawWikiImg) posterUrl = rawWikiImg.split('?')[0];
            }
          }
        }
      } catch {
        // ignore
      }
    }

    const result = {
      imdbId,
      matchedTitle,
      year: matchedYear,
      posterUrl: wrapAllowedMetaProxy(posterUrl),
      backdropUrl: wrapAllowedMetaProxy(backdropUrl || posterUrl),
      hasWideBackdrop,
      bannerChecked,
      overview,
      cast,
      genres,
      episodes,
      found: Boolean(posterUrl || overview || imdbId),
    };

    writeMetaDiskCache(cacheKey, result);
    res.json(result);
  });

  // === Smart Skip Markers API (IntroDB + TheIntroDB) ===
  const SEGMENTS_IMDB_RE = /^tt[0-9]{4,12}$/;
  const SEGMENTS_HIT_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
  const SEGMENTS_MISS_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
  const segmentsMemCache = new Map<string, { data: Record<string, unknown>; cachedAt: number }>();

  interface NormalizedSegmentRange {
    startSec: number;
    endSec: number | null;
    source: 'introdb' | 'theintrodb';
    confidence?: number;
  }

  const normalizeIntroDbRange = (raw: unknown): NormalizedSegmentRange | null => {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    const startSec =
      typeof obj.start_sec === 'number' && Number.isFinite(obj.start_sec)
        ? obj.start_sec
        : typeof obj.start_ms === 'number' && Number.isFinite(obj.start_ms)
        ? obj.start_ms / 1000
        : NaN;
    const rawEndSec =
      typeof obj.end_sec === 'number' && Number.isFinite(obj.end_sec)
        ? obj.end_sec
        : typeof obj.end_ms === 'number' && Number.isFinite(obj.end_ms)
        ? obj.end_ms / 1000
        : obj.end_sec === null || obj.end_ms === null
        ? null
        : NaN;
    if (!Number.isFinite(startSec) || startSec < 0) return null;
    if (rawEndSec !== null && (!Number.isFinite(rawEndSec) || rawEndSec <= startSec + 1)) return null;
    const confidence =
      typeof obj.confidence === 'number' && Number.isFinite(obj.confidence)
        ? obj.confidence
        : undefined;
    return {
      startSec: Math.round(startSec * 100) / 100,
      endSec: rawEndSec === null ? null : Math.round(rawEndSec * 100) / 100,
      source: 'introdb',
      confidence,
    };
  };

  const normalizeTheIntroDbRange = (arr: unknown): NormalizedSegmentRange | null => {
    if (!Array.isArray(arr) || arr.length === 0) return null;
    const first = arr[0];
    if (!first || typeof first !== 'object') return null;
    const obj = first as Record<string, unknown>;
    if (typeof obj.start_ms !== 'number' || !Number.isFinite(obj.start_ms) || obj.start_ms < 0) {
      return null;
    }
    const startSec = obj.start_ms / 1000;
    const endSec =
      obj.end_ms === null || obj.end_ms === undefined
        ? null
        : typeof obj.end_ms === 'number' && Number.isFinite(obj.end_ms)
        ? obj.end_ms / 1000
        : NaN;
    if (endSec !== null && (!Number.isFinite(endSec) || endSec <= startSec + 1)) return null;
    return {
      startSec: Math.round(startSec * 100) / 100,
      endSec: endSec === null ? null : Math.round(endSec * 100) / 100,
      source: 'theintrodb',
    };
  };

  const pickBestSegment = (
    introDbSeg: NormalizedSegmentRange | null,
    theIntroDbSeg: NormalizedSegmentRange | null
  ): NormalizedSegmentRange | null => {
    if (introDbSeg && theIntroDbSeg) {
      return (introDbSeg.confidence ?? 0) >= 0.6 ? introDbSeg : theIntroDbSeg;
    }
    return introDbSeg || theIntroDbSeg || null;
  };

  const readSegmentsCache = (cacheKey: string): Record<string, unknown> | null => {
    const now = Date.now();
    const mem = segmentsMemCache.get(cacheKey);
    if (mem) {
      const ttl = (mem.data as { found?: boolean }).found ? SEGMENTS_HIT_TTL_MS : SEGMENTS_MISS_TTL_MS;
      if (now - mem.cachedAt < ttl) return mem.data;
      segmentsMemCache.delete(cacheKey);
    }
    try {
      const fp = resolveConfinedPath(SEGMENTS_CACHE_DIR, `${hashCacheKey(cacheKey)}.json`);
      if (!fp || !fs.existsSync(fp)) return null;
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf8')) as {
        data?: Record<string, unknown>;
        cachedAt?: number;
      };
      if (!parsed.data || typeof parsed.cachedAt !== 'number') return null;
      const ttl = (parsed.data as { found?: boolean }).found ? SEGMENTS_HIT_TTL_MS : SEGMENTS_MISS_TTL_MS;
      if (now - parsed.cachedAt >= ttl) return null;
      segmentsMemCache.set(cacheKey, { data: parsed.data, cachedAt: parsed.cachedAt });
      return parsed.data;
    } catch {
      return null;
    }
  };

  const writeSegmentsCache = (cacheKey: string, data: Record<string, unknown>) => {
    const entry = { data, cachedAt: Date.now() };
    if (segmentsMemCache.size >= 500) {
      const oldest = segmentsMemCache.keys().next().value;
      if (oldest) segmentsMemCache.delete(oldest);
    }
    segmentsMemCache.set(cacheKey, entry);
    try {
      const fp = resolveConfinedPath(SEGMENTS_CACHE_DIR, `${hashCacheKey(cacheKey)}.json`);
      if (!fp) return;
      fs.writeFileSync(fp, JSON.stringify(entry), 'utf8');
      pruneCacheDir(SEGMENTS_CACHE_DIR, 1000, 20 * 1024 * 1024);
    } catch {
      // ignore disk write errors
    }
  };

  app.get('/api/segments/lookup', async (req: Request, res: Response) => {
    const rawImdbId = typeof req.query.imdbId === 'string' ? req.query.imdbId.trim() : '';
    if (!SEGMENTS_IMDB_RE.test(rawImdbId)) {
      res.status(400).json({ error: 'Invalid IMDb identifier.' });
      return;
    }

    const isMovie = req.query.isMovie === 'true' || req.query.isMovie === '1';
    let season: number | undefined;
    let episode: number | undefined;

    if (!isMovie) {
      const sRaw = Number(req.query.season);
      const eRaw = Number(req.query.episode);
      if (
        !Number.isInteger(sRaw) ||
        sRaw < 1 ||
        sRaw > 500 ||
        !Number.isInteger(eRaw) ||
        eRaw < 1 ||
        eRaw > 5000
      ) {
        res.status(400).json({ error: 'Valid season and episode numbers are required.' });
        return;
      }
      season = sRaw;
      episode = eRaw;
    }

    const cacheKey = isMovie
      ? `segments:movie:${rawImdbId}`
      : `segments:ep:${rawImdbId}:s${season}:e${episode}`;

    const cached = readSegmentsCache(cacheKey);
    if (cached) {
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.json(cached);
      return;
    }

    const introDbUrl = isMovie
      ? `https://api.introdb.app/segments?imdb_id=${encodeURIComponent(rawImdbId)}&is_movie=true`
      : `https://api.introdb.app/segments?imdb_id=${encodeURIComponent(rawImdbId)}&season=${season}&episode=${episode}`;

    const theIntroDbUrl = isMovie
      ? `https://api.theintrodb.org/v4/media?imdb_id=${encodeURIComponent(rawImdbId)}`
      : `https://api.theintrodb.org/v4/media?imdb_id=${encodeURIComponent(rawImdbId)}&season=${season}&episode=${episode}`;

    const fetchUpstreamJson = async (url: string): Promise<Record<string, unknown> | null> => {
      try {
        const upstream = await fetch(url, {
          headers: { Accept: 'application/json', 'User-Agent': 'Lumaire/1.0' },
          signal: AbortSignal.timeout(5000),
        });
        if (!upstream.ok) return null;
        const json = await upstream.json();
        return json && typeof json === 'object' ? (json as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    };

    const [introDbData, theIntroDbData] = await Promise.all([
      fetchUpstreamJson(introDbUrl),
      fetchUpstreamJson(theIntroDbUrl),
    ]);

    const introDbIntro = introDbData ? normalizeIntroDbRange(introDbData.intro) : null;
    const introDbRecap = introDbData ? normalizeIntroDbRange(introDbData.recap) : null;
    const introDbOutro = introDbData ? normalizeIntroDbRange(introDbData.outro) : null;
    const introDbPostCredits = introDbData ? normalizeIntroDbRange(introDbData.post_credits) : null;

    const theIntroDbIntro = theIntroDbData ? normalizeTheIntroDbRange(theIntroDbData.intro) : null;
    const theIntroDbRecap = theIntroDbData ? normalizeTheIntroDbRange(theIntroDbData.recap) : null;
    const theIntroDbCredits = theIntroDbData ? normalizeTheIntroDbRange(theIntroDbData.credits) : null;

    // Note: Do NOT let IntroDB's `no_intro` suppress a verified TheIntroDB segment.
    const intro = pickBestSegment(introDbIntro, theIntroDbIntro);
    const recap = pickBestSegment(introDbRecap, theIntroDbRecap);
    const outro = pickBestSegment(introDbOutro, theIntroDbCredits);
    const postCredits = introDbPostCredits;

    const sourceSet = new Set<'introdb' | 'theintrodb'>();
    [intro, recap, outro, postCredits].forEach((seg) => {
      if (seg) sourceSet.add(seg.source);
    });

    const payload: Record<string, unknown> = {
      imdbId: rawImdbId,
      mediaType: isMovie ? 'movie' : 'episode',
      ...(isMovie ? {} : { season, episode }),
      intro: intro || undefined,
      recap: recap || undefined,
      outro: outro || undefined,
      postCredits: postCredits || undefined,
      sources: Array.from(sourceSet),
      found: Boolean(intro || recap || outro || postCredits),
      fetchedAt: Date.now(),
    };

    writeSegmentsCache(cacheKey, payload);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.json(payload);
  });


  // Allowlisted poster download endpoint (streams IMDb/TVMaze/Wikipedia image as attachment)
  app.get('/api/metadata/download', async (req: Request, res: Response) => {
    const raw = typeof req.query.url === 'string' ? req.query.url : '';
    const rawName = sanitizePlainText(req.query.filename, 80).replace(/[^a-zA-Z0-9._-]/g, '_') || 'poster.jpg';
    const filename = rawName.endsWith('.jpg') || rawName.endsWith('.png') || rawName.endsWith('.webp')
      ? rawName
      : `${rawName}.jpg`;

    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      res.status(400).end();
      return;
    }
    if (parsed.protocol !== 'https:' || !ALLOWED_META_IMG_HOSTS.has(parsed.hostname.toLowerCase())) {
      res.status(403).end();
      return;
    }

    try {
      const upstream = await fetch(parsed.toString(), {
        headers: { 'User-Agent': 'Lumaire/1.0' },
      });
      const ct = upstream.headers.get('content-type') || '';
      if (!upstream.ok || !upstream.body || !ct.startsWith('image/')) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', ct);
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      const nodeStream = Readable.fromWeb(upstream.body as unknown as import('stream/web').ReadableStream);
      nodeStream.on('error', () => res.destroy());
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) res.status(404).end();
    }
  });

  // Strict allowlisted image proxy with persistent disk cache (never re-downloads cached posters/stills)
  app.get('/api/metadata/image', async (req: Request, res: Response) => {
    const raw = typeof req.query.url === 'string' ? req.query.url : '';
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      res.status(400).end();
      return;
    }
    if (parsed.protocol !== 'https:' || !ALLOWED_META_IMG_HOSTS.has(parsed.hostname.toLowerCase())) {
      res.status(403).end();
      return;
    }

    const urlStr = parsed.toString();
    const key = hashCacheKey(urlStr);
    const dataPath = resolveConfinedPath(POSTER_CACHE_DIR, key);
    const metaPath = resolveConfinedPath(POSTER_CACHE_DIR, `${key}.ct`);
    if (!dataPath || !metaPath) {
      res.status(400).end();
      return;
    }

    // 1. Serve instantly from persistent disk cache
    try {
      if (fs.existsSync(dataPath) && fs.existsSync(metaPath)) {
        const ct = fs.readFileSync(metaPath, 'utf8').trim() || 'image/jpeg';
        const buf = fs.readFileSync(dataPath);
        if (buf.length > 0 && ct.startsWith('image/')) {
          res.setHeader('Content-Type', ct);
          res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
          res.setHeader('X-Lumaire-Cache', 'HIT');
          res.send(buf);
          return;
        }
      }
    } catch {
      // fall through to fetch
    }

    // 2. Deduplicate concurrent downloads for the same URL
    let downloadPromise = inFlightImages.get(urlStr);
    if (!downloadPromise) {
      downloadPromise = (async () => {
        try {
          const upstream = await fetch(urlStr, {
            headers: { 'User-Agent': 'Lumaire/1.0' },
          });
          const ct = (upstream.headers.get('content-type') || '').split(';')[0].trim();
          if (!upstream.ok || !ct.startsWith('image/')) return null;
          const arrBuf = await upstream.arrayBuffer();
          const buf = Buffer.from(arrBuf);
          if (buf.length === 0 || buf.length > 10 * 1024 * 1024) return null;
          // Persist atomically to disk so restarts never re-download this poster/still
          try {
            const tmp = `${dataPath}.tmp.${process.pid}.${Date.now()}`;
            fs.writeFileSync(tmp, buf);
            fs.renameSync(tmp, dataPath);
            fs.writeFileSync(metaPath, ct, 'utf8');
            pruneCacheDir(POSTER_CACHE_DIR, 1200, 250 * 1024 * 1024);
          } catch {
            // ignore cache write failure
          }
          return { buf, contentType: ct };
        } catch {
          return null;
        } finally {
          inFlightImages.delete(urlStr);
        }
      })();
      inFlightImages.set(urlStr, downloadPromise);
    }

    const result = await downloadPromise;
    if (!result) {
      if (!res.headersSent) res.status(404).end();
      return;
    }

    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
    res.setHeader('X-Lumaire-Cache', 'MISS');
    res.send(result.buf);
  });

  // ===== Watch Together Rooms REST API =====

  app.post('/api/rooms', (req: Request, res: Response) => {
    const body = req.body as {
      hostName?: unknown;
      hostSessionId?: unknown;
      media?: {
        sourceKind?: unknown;
        title?: unknown;
        subtitleLabel?: unknown;
        fileId?: unknown;
        mimeType?: unknown;
        durationSec?: unknown;
        directUrl?: unknown;
        isHls?: unknown;
        hasThumbnail?: unknown;
        subtitles?: Array<{ id?: unknown; name?: unknown; language?: unknown; format?: unknown }>;
      };
      initialPositionSec?: unknown;
      isPlaying?: unknown;
    };

    const rawMedia = body?.media;
    if (!rawMedia || (rawMedia.sourceKind !== 'drive' && rawMedia.sourceKind !== 'url')) {
      res.status(400).json({ error: 'Only Google Drive or direct HTTPS videos can be shared in a Watch Together room.' });
      return;
    }

    let hostSessionId: string | undefined;
    let fileId: string | undefined;
    let directUrl: string | undefined;

    if (rawMedia.sourceKind === 'drive') {
      const sid = typeof body.hostSessionId === 'string' ? body.hostSessionId : '';
      const session = getValidSession(sid);
      if (!session) {
        res.status(401).json({ error: 'Please sign in with Google Drive before hosting a room.' });
        return;
      }
      if (typeof rawMedia.fileId !== 'string' || !DRIVE_FILE_ID_RE.test(rawMedia.fileId)) {
        res.status(400).json({ error: 'Invalid Google Drive file ID.' });
        return;
      }
      hostSessionId = sid;
      fileId = rawMedia.fileId;
    } else {
      if (!isSafeHttpUrl(rawMedia.directUrl as string)) {
        res.status(400).json({ error: 'Please provide a valid http or https video URL.' });
        return;
      }
      directUrl = rawMedia.directUrl as string;
    }

    if (rooms.size >= MAX_ROOMS) {
      const oldestKey = rooms.keys().next().value;
      if (oldestKey) closeRoom(oldestKey, 'Server room limit reached.');
    }

    const subtitles: RoomSubtitle[] = Array.isArray(rawMedia.subtitles)
      ? rawMedia.subtitles
          .filter(
            (s): s is { id: string; name?: string; language?: string; format?: string } =>
              typeof s?.id === 'string' && DRIVE_FILE_ID_RE.test(s.id)
          )
          .slice(0, 12)
          .map((s) => ({
            id: s.id,
            name: sanitizePlainText(s.name, 120) || 'Subtitles',
            language: sanitizePlainText(s.language, 40) || 'Subtitles',
            format: s.format === 'vtt' ? 'vtt' : 'srt',
          }))
      : [];

    const roomId = generateRoomCode();
    const hostSecret = crypto.randomBytes(24).toString('hex');
    const hostName = sanitizePlainText(body.hostName, 32) || 'Host';
    const now = Date.now();
    const initialPos = Number(body.initialPositionSec);

    const room: WatchRoom = {
      roomId,
      hostSecret,
      hostSessionId,
      hostName,
      media: {
        sourceKind: rawMedia.sourceKind,
        title: sanitizePlainText(rawMedia.title, 140) || 'Untitled',
        subtitleLabel: sanitizePlainText(rawMedia.subtitleLabel, 140) || undefined,
        fileId,
        mimeType: sanitizePlainText(rawMedia.mimeType, 80) || undefined,
        durationSec: Math.max(0, Number(rawMedia.durationSec) || 0),
        directUrl,
        isHls: Boolean(rawMedia.isHls),
        hasThumbnail: Boolean(rawMedia.hasThumbnail),
        subtitles,
      },
      playback: {
        isPlaying: Boolean(body.isPlaying),
        positionSec: Number.isFinite(initialPos) && initialPos > 0 ? initialPos : 0,
        playbackRate: 1,
        updatedAt: now,
        updatedBy: hostName,
      },
      members: new Map(),
      sockets: new Map(),
      messages: [],
      createdAt: now,
      expiresAt: now + ROOM_TTL_MS,
      lastEmptyAt: now,
    };

    rooms.set(roomId, room);

    res.status(201).json({
      roomId,
      hostSecret,
      invitePath: `/?room=${roomId}`,
      hostName,
      media: serializeRoomMedia(room),
      playback: room.playback,
    });
  });

  app.get('/api/rooms/:roomId', (req: Request, res: Response) => {
    const roomId = String(req.params.roomId || '').toUpperCase();
    if (!ROOM_ID_RE.test(roomId)) {
      res.status(400).json({ error: 'Invalid room code.' });
      return;
    }
    const room = rooms.get(roomId);
    if (!room || room.expiresAt <= Date.now()) {
      res.status(404).json({ error: 'This Watch Together room was not found or has ended.' });
      return;
    }
    res.json({
      roomId: room.roomId,
      hostName: room.hostName,
      memberCount: room.members.size,
      media: serializeRoomMedia(room),
      playback: {
        ...room.playback,
        positionSec: computeLivePosition(room.playback),
      },
      serverNow: Date.now(),
    });
  });

  app.delete('/api/rooms/:roomId', (req: Request, res: Response) => {
    const roomId = String(req.params.roomId || '').toUpperCase();
    const room = rooms.get(roomId);
    if (!room) {
      res.status(204).end();
      return;
    }
    const secret = extractBearerToken(req);
    if (!secret || secret !== room.hostSecret) {
      res.status(403).json({ error: 'Only the host can close this room.' });
      return;
    }
    closeRoom(roomId, 'The host ended the Watch Together session.');
    res.status(204).end();
  });

  // Guest read-only stream relay for a room's single shared Drive video
  app.get('/api/drive/room-stream/:roomId/:mode', async (req: Request, res: Response) => {
    const roomId = String(req.params.roomId || '').toUpperCase();
    const mode = req.params.mode;
    const room = rooms.get(roomId);
    if (!room || room.expiresAt <= Date.now() || room.media.sourceKind !== 'drive' || !room.media.fileId || !room.hostSessionId) {
      res.status(404).json({ error: 'Room stream is no longer available.' });
      return;
    }
    const session = await getFreshSession(room.hostSessionId);
    if (!session) {
      closeRoom(roomId, 'The host’s Google Drive session expired.');
      res.status(401).json({ error: 'Host session expired.' });
      return;
    }

    if (mode === 'direct') {
      await proxyDriveDirectStream(req, res, session.accessToken, room.media.fileId, () => {
        closeRoom(roomId, 'The host’s Google Drive session expired.');
      });
    } else if (mode === 'audio-remux' || mode === 'transcode') {
      void streamFfmpegTranscode(req, res, session.accessToken, room.media.fileId, mode, req.query.start);
    } else {
      res.status(400).json({ error: 'Unsupported stream mode.' });
    }
  });

  app.get('/api/drive/room-probe/:roomId', async (req: Request, res: Response) => {
    const roomId = String(req.params.roomId || '').toUpperCase();
    const room = rooms.get(roomId);
    if (!room || room.media.sourceKind !== 'drive' || !room.media.fileId || !room.hostSessionId) {
      res.status(404).json({ error: 'Room stream unavailable.' });
      return;
    }
    const session = await getFreshSession(room.hostSessionId);
    if (!session) {
      res.status(401).json({ error: 'Host session expired.' });
      return;
    }
    try {
      const info = await runFfprobe(session.accessToken, room.media.fileId);
      res.json(info);
    } catch {
      res.status(502).json({ error: 'Unable to probe stream.' });
    }
  });

  app.get('/api/drive/room-thumb/:roomId', async (req: Request, res: Response) => {
    const roomId = String(req.params.roomId || '').toUpperCase();
    const room = rooms.get(roomId);
    if (!room || room.media.sourceKind !== 'drive' || !room.media.fileId || !room.hostSessionId) {
      res.status(404).end();
      return;
    }
    const session = await getFreshSession(room.hostSessionId);
    if (!session) {
      res.status(401).end();
      return;
    }
    await serveDriveThumbnail(res, session, room.hostSessionId, room.media.fileId);
  });

  app.get('/api/drive/room-subtitle/:roomId/:subId', async (req: Request, res: Response) => {
    const roomId = String(req.params.roomId || '').toUpperCase();
    const { subId } = req.params;
    const room = rooms.get(roomId);
    if (!room || !room.hostSessionId) {
      res.status(404).end();
      return;
    }
    const allowed = room.media.subtitles.some((s) => s.id === subId);
    if (!allowed || !DRIVE_FILE_ID_RE.test(subId)) {
      res.status(404).end();
      return;
    }
    const session = await getFreshSession(room.hostSessionId);
    if (!session) {
      res.status(401).end();
      return;
    }
    try {
      const upstream = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(subId)}?alt=media&supportsAllDrives=true`,
        { headers: { Authorization: `Bearer ${session.accessToken}` } }
      );
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(srtToVtt(await upstream.text()));
    } catch {
      res.status(502).end();
    }
  });

  // ===== Chromecast & AirPlay revocable cast grants =====

  app.post('/api/cast/token', (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      sessionId?: unknown;
      fileId?: unknown;
      roomId?: unknown;
      title?: unknown;
      subtitleLabel?: unknown;
      mimeType?: unknown;
      hasThumbnail?: unknown;
      subtitles?: Array<{ id?: unknown; name?: unknown; language?: unknown; format?: unknown }>;
    };

    let hostSessionId = '';
    let fileId = '';
    let title = 'Now Playing';
    let subtitleLabel: string | undefined;
    let mimeType: string | undefined;
    let hasThumbnail = false;
    let subtitles: CastGrantSubtitle[] = [];

    if (typeof body.roomId === 'string' && body.roomId.trim()) {
      const roomId = body.roomId.trim().toUpperCase();
      if (!ROOM_ID_RE.test(roomId)) {
        res.status(400).json({ error: 'Invalid room code.' });
        return;
      }
      const room = rooms.get(roomId);
      if (
        !room ||
        room.expiresAt <= Date.now() ||
        room.media.sourceKind !== 'drive' ||
        !room.media.fileId ||
        !room.hostSessionId
      ) {
        res.status(404).json({ error: 'Room stream is no longer available for casting.' });
        return;
      }
      if (!getValidSession(room.hostSessionId)) {
        res.status(401).json({ error: 'The host’s Google Drive session has expired.' });
        return;
      }
      hostSessionId = room.hostSessionId;
      fileId = room.media.fileId;
      title = room.media.title;
      subtitleLabel = room.media.subtitleLabel;
      mimeType = room.media.mimeType;
      hasThumbnail = Boolean(room.media.hasThumbnail);
      subtitles = room.media.subtitles.map((s) => ({
        id: s.id,
        name: s.name,
        language: s.language,
        format: s.format,
      }));
    } else {
      const sid = typeof body.sessionId === 'string' ? body.sessionId : '';
      if (!getValidSession(sid)) {
        res.status(401).json({ error: 'Google Drive session expired. Please reconnect to cast.' });
        return;
      }
      if (typeof body.fileId !== 'string' || !DRIVE_FILE_ID_RE.test(body.fileId)) {
        res.status(400).json({ error: 'Invalid file identifier.' });
        return;
      }
      hostSessionId = sid;
      fileId = body.fileId;
      title = sanitizePlainText(body.title, 140) || 'Now Playing';
      subtitleLabel = sanitizePlainText(body.subtitleLabel, 140) || undefined;
      mimeType = sanitizePlainText(body.mimeType, 80) || undefined;
      hasThumbnail = Boolean(body.hasThumbnail);
      subtitles = Array.isArray(body.subtitles)
        ? body.subtitles
            .filter(
              (s): s is { id: string; name?: string; language?: string; format?: string } =>
                typeof s?.id === 'string' && DRIVE_FILE_ID_RE.test(s.id)
            )
            .slice(0, 12)
            .map((s) => ({
              id: s.id,
              name: sanitizePlainText(s.name, 120) || 'Subtitles',
              language: sanitizePlainText(s.language, 40) || 'Subtitles',
              format: s.format === 'vtt' ? 'vtt' : 'srt',
            }))
        : [];
    }

    if (castGrants.size >= MAX_CAST_GRANTS) {
      const oldestKey = castGrants.keys().next().value;
      if (oldestKey) castGrants.delete(oldestKey);
    }

    const token = crypto.randomBytes(24).toString('base64url');
    const now = Date.now();
    const grant: CastGrant = {
      token,
      hostSessionId,
      fileId,
      title,
      subtitleLabel,
      mimeType,
      hasThumbnail,
      subtitles,
      createdAt: now,
      expiresAt: now + CAST_TTL_MS,
    };
    castGrants.set(token, grant);

    res.status(201).json({
      token,
      expiresAt: grant.expiresAt,
      streamUrl: `/api/cast/stream/${token}`,
      audioRemuxUrl: `/api/cast/transcode/${token}?mode=audio-remux`,
      transcodeUrl: `/api/cast/transcode/${token}?mode=transcode`,
      thumbUrl: hasThumbnail ? `/api/cast/thumb/${token}` : undefined,
      subtitles: subtitles.map((s) => ({
        id: s.id,
        name: s.name,
        language: s.language,
        format: s.format,
        url: `/api/cast/subtitle/${token}/${encodeURIComponent(s.id)}`,
      })),
    });
  });

  app.delete('/api/cast/token/:token', (req: Request, res: Response) => {
    const { token } = req.params;
    if (token && CAST_TOKEN_RE.test(token)) {
      castGrants.delete(token);
    }
    res.status(204).end();
  });

  app.options('/api/cast/stream/:token', (_req: Request, res: Response) => {
    setCastCorsHeaders(res);
    res.status(204).end();
  });

  app.get('/api/cast/stream/:token', async (req: Request, res: Response) => {
    setCastCorsHeaders(res);
    const resolved = resolveCastGrant(req.params.token);
    if (!resolved) {
      res.status(404).json({ error: 'Cast stream expired or stopped.' });
      return;
    }
    const { grant, session } = resolved;
    await proxyDriveDirectStream(req, res, session.accessToken, grant.fileId, () => {
      castGrants.delete(grant.token);
      sessions.delete(grant.hostSessionId);
    });
  });

  app.options('/api/cast/transcode/:token', (_req: Request, res: Response) => {
    setCastCorsHeaders(res);
    res.status(204).end();
  });

  app.get('/api/cast/transcode/:token', (req: Request, res: Response) => {
    setCastCorsHeaders(res);
    const resolved = resolveCastGrant(req.params.token);
    if (!resolved) {
      res.status(404).json({ error: 'Cast stream expired or stopped.' });
      return;
    }
    const { grant, session } = resolved;
    const modeParam = req.query.mode === 'audio-remux' ? 'audio-remux' : 'transcode';
    void streamFfmpegTranscode(req, res, session.accessToken, grant.fileId, modeParam, req.query.start);
  });

  app.options('/api/cast/subtitle/:token/:subId', (_req: Request, res: Response) => {
    setCastCorsHeaders(res);
    res.status(204).end();
  });

  app.get('/api/cast/subtitle/:token/:subId', async (req: Request, res: Response) => {
    setCastCorsHeaders(res);
    const resolved = resolveCastGrant(req.params.token);
    const { subId } = req.params;
    if (!resolved) {
      res.status(404).end();
      return;
    }
    const { grant, session } = resolved;
    const allowed = grant.subtitles.some((s) => s.id === subId);
    if (!allowed || !DRIVE_FILE_ID_RE.test(subId)) {
      res.status(404).end();
      return;
    }
    try {
      const upstream = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(subId)}?alt=media&supportsAllDrives=true`,
        { headers: { Authorization: `Bearer ${session.accessToken}` } }
      );
      if (upstream.status === 401) {
        castGrants.delete(grant.token);
        sessions.delete(grant.hostSessionId);
        res.status(401).end();
        return;
      }
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(srtToVtt(await upstream.text()));
    } catch {
      res.status(502).end();
    }
  });

  app.get('/api/cast/thumb/:token', async (req: Request, res: Response) => {
    setCastCorsHeaders(res);
    const resolved = resolveCastGrant(req.params.token);
    if (!resolved) {
      res.status(404).end();
      return;
    }
    const { grant, session } = resolved;
    await serveDriveThumbnail(res, session, grant.hostSessionId, grant.fileId);
  });

  // Online subtitle search (keyless OpenSubtitles v3 mirror via Stremio addon)
  const SUBTITLE_LANG_NAMES: Record<string, string> = {
    eng: 'English',
    en: 'English',
    pol: 'Polish',
    pl: 'Polish',
    spa: 'Spanish',
    es: 'Spanish',
    fra: 'French',
    fre: 'French',
    fr: 'French',
    deu: 'German',
    ger: 'German',
    de: 'German',
    ita: 'Italian',
    it: 'Italian',
    por: 'Portuguese',
    pt: 'Portuguese',
    pob: 'Portuguese (BR)',
    nld: 'Dutch',
    dut: 'Dutch',
    nl: 'Dutch',
    rus: 'Russian',
    ru: 'Russian',
    ukr: 'Ukrainian',
    uk: 'Ukrainian',
    ces: 'Czech',
    cze: 'Czech',
    cs: 'Czech',
    swe: 'Swedish',
    sv: 'Swedish',
    nor: 'Norwegian',
    no: 'Norwegian',
    dan: 'Danish',
    da: 'Danish',
    fin: 'Finnish',
    fi: 'Finnish',
    jpn: 'Japanese',
    ja: 'Japanese',
    kor: 'Korean',
    ko: 'Korean',
    zho: 'Chinese',
    chi: 'Chinese',
    zh: 'Chinese',
    ara: 'Arabic',
    ar: 'Arabic',
    tur: 'Turkish',
    tr: 'Turkish',
  };

  app.get('/api/subtitles/search', async (req: Request, res: Response) => {
    const rawImdbId = typeof req.query.imdbId === 'string' ? req.query.imdbId.trim() : '';
    if (!SEGMENTS_IMDB_RE.test(rawImdbId)) {
      res.status(400).json({ error: 'Invalid IMDb identifier.' });
      return;
    }

    const kind = req.query.kind === 'series' ? 'series' : 'movie';
    const langFilter = typeof req.query.lang === 'string' ? req.query.lang.trim().toLowerCase() : '';
    let upstreamUrl = `https://opensubtitles-v3.strem.io/subtitles/movie/${encodeURIComponent(rawImdbId)}.json`;

    if (kind === 'series') {
      const season = Number(req.query.season);
      const episode = Number(req.query.episode);
      if (
        !Number.isInteger(season) ||
        season < 1 ||
        season > 500 ||
        !Number.isInteger(episode) ||
        episode < 1 ||
        episode > 5000
      ) {
        res.status(400).json({ error: 'Valid season and episode numbers are required.' });
        return;
      }
      upstreamUrl = `https://opensubtitles-v3.strem.io/subtitles/series/${encodeURIComponent(rawImdbId)}:${season}:${episode}.json`;
    }

    try {
      const upstream = await fetch(upstreamUrl, {
        headers: { Accept: 'application/json', 'User-Agent': 'Lumaire/1.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) {
        res.json({ results: [] });
        return;
      }
      const data = (await upstream.json()) as {
        subtitles?: Array<{
          id?: string;
          lang?: string;
          url?: string;
          subtitleFileName?: string;
          movieReleaseName?: string;
        }>;
      };
      const rawList = Array.isArray(data.subtitles) ? data.subtitles : [];
      const results = rawList
        .filter((s) => typeof s.url === 'string' && s.url.startsWith('https://'))
        .map((s) => {
          const langCode = String(s.lang || 'und').trim().toLowerCase();
          const languageName = SUBTITLE_LANG_NAMES[langCode] || langCode.toUpperCase();
          return {
            id: String(s.id || s.url),
            lang: langCode,
            languageName,
            fileName: sanitizePlainText(s.subtitleFileName || s.movieReleaseName || `${languageName} subtitles`, 160),
            url: String(s.url),
          };
        })
        .filter((item) => {
          if (!langFilter || langFilter === 'all') return true;
          return (
            item.lang === langFilter ||
            item.lang.startsWith(langFilter) ||
            item.languageName.toLowerCase().includes(langFilter)
          );
        })
        .slice(0, 25);

      res.setHeader('Cache-Control', 'private, max-age=1800');
      res.json({ results });
    } catch {
      res.status(502).json({ error: 'Unable to search online subtitles.' });
    }
  });

  app.get('/api/subtitles/fetch', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid subtitle URL.' });
      return;
    }
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:' || (!host.endsWith('.strem.io') && host !== 'strem.io')) {
      res.status(403).json({ error: 'Subtitle source host is not allowed.' });
      return;
    }

    try {
      const upstream = await fetch(parsed.toString(), {
        headers: { 'User-Agent': 'Lumaire/1.0' },
        signal: AbortSignal.timeout(10000),
      });
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Unable to download subtitle file.' });
        return;
      }
      const vtt = srtToVtt(await upstream.text());
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(vtt);
    } catch {
      res.status(502).json({ error: 'Failed to fetch subtitle file.' });
    }
  });

  // Cross-platform cloud sync REST API (/api/sync/v1/*)
  registerSyncApiRoutes(app, __dirname);

  // Server-side Google OAuth2 offline refresh-token flow (/api/auth/google/*)
  registerGoogleOAuthRoutes(app, {
    isSecureRequest,
    getCookie,
    setMediaSessionCookie,
    createSessionFromOAuth: ({ accessToken, refreshToken, accessTokenExpiresAt, userEmail }) => {
      if (sessions.size >= MAX_SESSIONS) {
        const oldestKey = sessions.keys().next().value;
        if (oldestKey) sessions.delete(oldestKey);
      }
      const sessionId = crypto.randomUUID();
      const now = Date.now();
      const expiresAt = now + SESSION_TTL_MS;
      sessions.set(sessionId, {
        accessToken,
        refreshToken,
        accessTokenExpiresAt,
        userEmail,
        createdAt: now,
        expiresAt,
        lastVerifiedAt: now,
        thumbCache: new Map(),
      });
      return { sessionId, expiresAt };
    },
  });

  // Ephemeral in-memory TV phone-to-TV sign-in pairing API (/api/tv-auth/*)
  registerTvAuthRoutes(app, {
    baseDir: __dirname,
    createMediaSession: (accessToken: string, userEmail?: string) => {
      if (sessions.size >= MAX_SESSIONS) {
        const oldestKey = sessions.keys().next().value;
        if (oldestKey) sessions.delete(oldestKey);
      }
      const sessionId = crypto.randomUUID();
      const now = Date.now();
      sessions.set(sessionId, {
        accessToken,
        userEmail,
        createdAt: now,
        expiresAt: now + SESSION_TTL_MS,
        lastVerifiedAt: now,
        thumbCache: new Map(),
      });
      return { sessionId, expiresAt: now + SESSION_TTL_MS };
    },
    resolveDriveTokenFromRequest: (req: Request) => {
      const sid = getCookie(req, MEDIA_SESSION_COOKIE);
      const s = sid ? getValidSession(sid) : null;
      return s?.accessToken || null;
    },
  });

  // Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // === SEO crawl endpoints ===
  app.get('/robots.txt', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buildRobotsTxt());
  });

  app.get('/sitemap.xml', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buildSitemapXml());
  });

  const isPublicHtmlPath = (req: Request): boolean => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    const p = req.path;
    if (
      p.startsWith('/api/') ||
      p.startsWith('/ws/') ||
      p.startsWith('/@') ||
      p.startsWith('/src/') ||
      p.startsWith('/node_modules/') ||
      p.startsWith('/assets/')
    ) {
      return false;
    }
    if (path.extname(p)) return false;
    const accept = String(req.headers.accept || '');
    return !accept || accept.includes('text/html') || accept.includes('*/*');
  };

  // Mount Vite middleware in dev, dist static in production
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.use(async (req: Request, res: Response, next) => {
      if (!isPublicHtmlPath(req)) {
        next();
        return;
      }
      try {
        const templatePath = path.resolve(__dirname, 'index.html');
        const rawTemplate = fs.readFileSync(templatePath, 'utf8');
        const hasRoom =
          typeof req.query.room === 'string' && req.query.room.trim().length > 0;
        const spec = resolveRouteSeo(req.path, hasRoom);
        if (spec.robots.startsWith('noindex')) {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        }
        const enriched = injectRouteSeoHtml(rawTemplate, spec);
        const transformed = await vite.transformIndexHtml(req.originalUrl, enriched);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').end(transformed);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexFile = path.join(distDir, 'index.html');
    const cachedIndexHtml = fs.existsSync(indexFile) ? fs.readFileSync(indexFile, 'utf8') : null;

    // Lightweight built-in gzip/brotli compression for HTML, CSS, JS, JSON, SVG (never touches media streams)
    const COMPRESSIBLE_CT_RE = /^(text\/|application\/(javascript|json|xml|manifest\+json)|image\/svg\+xml)/i;
    const compressResponse = (req: Request, res: Response, body: Buffer, contentType: string) => {
      if (body.length < 1024 || !COMPRESSIBLE_CT_RE.test(contentType)) {
        res.setHeader('Content-Type', contentType);
        res.send(body);
        return;
      }
      const accept = String(req.headers['accept-encoding'] || '');
      res.setHeader('Content-Type', contentType);
      res.vary('Accept-Encoding');
      if (accept.includes('br')) {
        res.setHeader('Content-Encoding', 'br');
        res.send(zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }));
      } else if (accept.includes('gzip')) {
        res.setHeader('Content-Encoding', 'gzip');
        res.send(zlib.gzipSync(body, { level: 6 }));
      } else {
        res.send(body);
      }
    };

    const STATIC_CT_MAP: Record<string, string> = {
      '.js': 'application/javascript; charset=utf-8',
      '.mjs': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.xml': 'application/xml; charset=utf-8',
      '.txt': 'text/plain; charset=utf-8',
    };

    // Serve pre-compressed JS/CSS/SVG assets with immutable caching for hashed /assets/* files
    app.get(/^\/assets\/.+/, (req: Request, res: Response, next) => {
      const ext = path.extname(req.path).toLowerCase();
      const ct = STATIC_CT_MAP[ext];
      if (!ct) {
        next();
        return;
      }
      const filePath = path.join(distDir, req.path);
      if (!filePath.startsWith(distDir + path.sep) || !fs.existsSync(filePath)) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      compressResponse(req, res, fs.readFileSync(filePath), ct);
    });

    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (/\.(webp|jpg|jpeg|png|svg|ico|woff2?)$/i.test(normalized)) {
            res.setHeader('Cache-Control', 'public, max-age=2592000');
          } else if (/\.html$/i.test(normalized)) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (req: Request, res: Response) => {
      if (!cachedIndexHtml) {
        res.status(404).send('Build output not found.');
        return;
      }
      const hasRoom =
        typeof req.query.room === 'string' && req.query.room.trim().length > 0;
      const spec = resolveRouteSeo(req.path, hasRoom);
      if (spec.robots.startsWith('noindex')) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      }
      res.setHeader('Cache-Control', 'no-cache');
      const htmlBuf = Buffer.from(injectRouteSeoHtml(cachedIndexHtml, spec), 'utf8');
      compressResponse(req, res, htmlBuf, 'text/html; charset=utf-8');
    });
  }

  // Create HTTP server and attach WebSocket hub for Watch Together
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/rooms' });

  wss.on('connection', (ws: WebSocket) => {
    let joinedRoom: WatchRoom | null = null;
    let clientId = '';

    ws.on('pong', () => {
      if (joinedRoom) {
        const meta = joinedRoom.sockets.get(ws);
        if (meta) meta.isAlive = true;
      }
    });

    ws.on('message', (rawBuf) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(rawBuf)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;

      if (type === 'room:join') {
        const roomId = String(msg.roomId || '').toUpperCase();
        const room = rooms.get(roomId);
        if (!room || room.expiresAt <= Date.now()) {
          ws.send(JSON.stringify({ type: 'room:error', message: 'Room not found or expired.' }));
          ws.close();
          return;
        }

        const cid = sanitizePlainText(msg.clientId, 64) || crypto.randomUUID();
        const name = sanitizePlainText(msg.name, 32) || 'Guest';
        const isHost = Boolean(typeof msg.hostSecret === 'string' && msg.hostSecret === room.hostSecret);

        joinedRoom = room;
        clientId = cid;
        room.lastEmptyAt = null;

        const existingMember = room.members.get(cid);
        const color =
          existingMember?.color || MEMBER_COLORS[room.members.size % MEMBER_COLORS.length];

        const member: RoomMember = {
          clientId: cid,
          name,
          color,
          isHost: existingMember?.isHost || isHost,
          joinedAt: existingMember?.joinedAt || Date.now(),
        };

        room.members.set(cid, member);
        room.sockets.set(ws, {
          clientId: cid,
          isAlive: true,
          lastChatTimes: [],
          lastReactionTime: 0,
        });

        // Initial authoritative state sync
        ws.send(
          JSON.stringify({
            type: 'room:init',
            roomId: room.roomId,
            selfClientId: cid,
            isHost: member.isHost,
            hostName: room.hostName,
            media: serializeRoomMedia(room),
            playback: {
              ...room.playback,
              positionSec: computeLivePosition(room.playback),
            },
            members: Array.from(room.members.values()),
            messages: room.messages,
            serverNow: Date.now(),
          })
        );

        broadcastToRoom(
          room,
          {
            type: 'room:presence',
            members: Array.from(room.members.values()),
          },
          ws
        );
        return;
      }

      if (!joinedRoom || !clientId) return;
      const socketMeta = joinedRoom.sockets.get(ws);
      const member = joinedRoom.members.get(clientId);
      if (!socketMeta || !member) return;

      if (type === 'room:sync-request') {
        ws.send(
          JSON.stringify({
            type: 'playback:update',
            playback: {
              ...joinedRoom.playback,
              positionSec: computeLivePosition(joinedRoom.playback),
            },
            serverNow: Date.now(),
          })
        );
        return;
      }

      if (type === 'playback:update') {
        const isPlaying = Boolean(msg.isPlaying);
        const rawPos = Number(msg.positionSec);
        const rawRate = Number(msg.playbackRate);
        const positionSec = Number.isFinite(rawPos) && rawPos >= 0 ? Math.min(86400, rawPos) : joinedRoom.playback.positionSec;
        const playbackRate =
          Number.isFinite(rawRate) && rawRate >= 0.5 && rawRate <= 2 ? rawRate : joinedRoom.playback.playbackRate;

        joinedRoom.playback = {
          isPlaying,
          positionSec,
          playbackRate,
          updatedAt: Date.now(),
          updatedBy: member.name,
        };

        broadcastToRoom(
          joinedRoom,
          {
            type: 'playback:update',
            playback: joinedRoom.playback,
            serverNow: Date.now(),
          },
          ws
        );
        return;
      }

      if (type === 'playback:change-media') {
        if (typeof msg.hostSecret !== 'string' || msg.hostSecret !== joinedRoom.hostSecret) {
          return;
        }
        const nextMedia = msg.media as {
          sourceKind?: unknown;
          title?: unknown;
          subtitleLabel?: unknown;
          fileId?: unknown;
          mimeType?: unknown;
          durationSec?: unknown;
          hasThumbnail?: unknown;
          subtitles?: Array<{ id?: unknown; name?: unknown; language?: unknown; format?: unknown }>;
        };
        if (nextMedia?.sourceKind === 'drive' && typeof nextMedia.fileId === 'string' && DRIVE_FILE_ID_RE.test(nextMedia.fileId)) {
          joinedRoom.media = {
            sourceKind: 'drive',
            title: sanitizePlainText(nextMedia.title, 140) || 'Untitled',
            subtitleLabel: sanitizePlainText(nextMedia.subtitleLabel, 140) || undefined,
            fileId: nextMedia.fileId,
            mimeType: sanitizePlainText(nextMedia.mimeType, 80) || undefined,
            durationSec: Math.max(0, Number(nextMedia.durationSec) || 0),
            hasThumbnail: Boolean(nextMedia.hasThumbnail),
            subtitles: Array.isArray(nextMedia.subtitles)
              ? nextMedia.subtitles
                  .filter(
                    (s): s is { id: string; name?: string; language?: string; format?: string } =>
                      typeof s?.id === 'string' && DRIVE_FILE_ID_RE.test(s.id)
                  )
                  .slice(0, 12)
                  .map((s) => ({
                    id: s.id,
                    name: sanitizePlainText(s.name, 120) || 'Subtitles',
                    language: sanitizePlainText(s.language, 40) || 'Subtitles',
                    format: s.format === 'vtt' ? 'vtt' : 'srt',
                  }))
              : [],
          };
          joinedRoom.playback = {
            isPlaying: true,
            positionSec: 0,
            playbackRate: 1,
            updatedAt: Date.now(),
            updatedBy: member.name,
          };
          broadcastToRoom(joinedRoom, {
            type: 'playback:change-media',
            media: serializeRoomMedia(joinedRoom),
            playback: joinedRoom.playback,
            serverNow: Date.now(),
          });
        }
        return;
      }

      if (type === 'chat:send') {
        const now = Date.now();
        socketMeta.lastChatTimes = socketMeta.lastChatTimes.filter((t) => now - t < 5000);
        if (socketMeta.lastChatTimes.length >= 6) return;

        const text = sanitizePlainText(msg.text, 400);
        if (!text) return;
        const msgId = sanitizePlainText(msg.id, 64) || crypto.randomUUID();
        if (joinedRoom.messages.some((m) => m.id === msgId)) return; // idempotent

        socketMeta.lastChatTimes.push(now);
        const chatMsg: RoomMessage = {
          id: msgId,
          clientId,
          senderName: member.name,
          senderColor: member.color,
          text,
          sentAt: now,
        };
        joinedRoom.messages.push(chatMsg);
        if (joinedRoom.messages.length > MAX_CHAT_HISTORY) {
          joinedRoom.messages = joinedRoom.messages.slice(-MAX_CHAT_HISTORY);
        }

        broadcastToRoom(joinedRoom, { type: 'chat:message', message: chatMsg });
        return;
      }

      if (type === 'reaction:send') {
        const now = Date.now();
        if (now - socketMeta.lastReactionTime < 220) return;
        const emoji = typeof msg.emoji === 'string' ? msg.emoji : '';
        if (!ALLOWED_REACTIONS.has(emoji)) return;
        socketMeta.lastReactionTime = now;

        broadcastToRoom(joinedRoom, {
          type: 'reaction:burst',
          reaction: {
            id: crypto.randomUUID(),
            emoji,
            senderName: member.name,
            senderColor: member.color,
          },
        });
      }
    });

    ws.on('close', () => {
      if (!joinedRoom) return;
      joinedRoom.sockets.delete(ws);

      // Keep member if they still have another open tab/socket
      const stillConnected = Array.from(joinedRoom.sockets.values()).some(
        (meta) => meta.clientId === clientId
      );
      if (!stillConnected) {
        joinedRoom.members.delete(clientId);
      }
      if (joinedRoom.members.size === 0) {
        joinedRoom.lastEmptyAt = Date.now();
      }
      broadcastToRoom(joinedRoom, {
        type: 'room:presence',
        members: Array.from(joinedRoom.members.values()),
      });
    });
  });

  // WebSocket heartbeat
  setInterval(() => {
    for (const room of rooms.values()) {
      for (const [ws, meta] of room.sockets.entries()) {
        if (!meta.isAlive) {
          ws.terminate();
          continue;
        }
        meta.isAlive = false;
        try {
          ws.ping();
        } catch {
          // ignore
        }
      }
    }
  }, 30000).unref?.();

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Lumaire server + Watch Together WebSocket running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Lumaire server:', err);
  process.exit(1);
});
