import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import { loadFirebaseConfig, verifyFirebaseIdToken } from './serverSyncApi.ts';
import type { GoogleTokenRefreshResult } from './serverGoogleOAuth.ts';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_RE = /^[A-Z0-9]{6}$/;
const SESSION_ID_RE = /^[a-f0-9-]{36}$/;
const TV_PAIR_TTL_MS = 5 * 60 * 1000; // 5 minutes
const POLL_INTERVAL_MS = 2000;
const MAX_PAIR_SESSIONS = 100;
const RATE_WINDOW_MS = 10 * 60 * 1000;

interface ConnectedFolderPayload {
  id: string;
  name: string;
  driveName?: string;
  isAllVideos?: boolean;
  selectedAt: string;
  lastSyncedAt?: string;
}

interface ApprovedTvPayload {
  driveAccessToken: string;
  firebaseIdToken: string;
  firebaseRefreshToken?: string;
  tvDriveRefreshToken?: string;
  mediaSessionId: string;
  mediaSessionExpiresAt: number;
  connectedFolders: ConnectedFolderPayload[];
  user: {
    uid: string;
    email?: string;
    emailVerified: boolean;
    displayName?: string;
    photoUrl?: string;
  };
}

interface TvPairingSession {
  sessionId: string;
  pollSecret: string;
  code: string;
  deviceName: string;
  createdAt: number;
  expiresAt: number;
  status: 'pending' | 'approved' | 'cancelled';
  approvedPayload?: ApprovedTvPayload;
}

export interface TvAuthDeps {
  baseDir: string;
  createMediaSession: (opts: {
    accessToken: string;
    refreshToken?: string;
    accessTokenExpiresAt?: number;
    userEmail?: string;
  }) => {
    sessionId: string;
    expiresAt: number;
  };
  resolveDriveSessionFromRequest?: (req: Request) => Promise<{
    accessToken: string;
    refreshToken?: string;
    accessTokenExpiresAt?: number;
    userEmail?: string;
  } | null>;
  sealTvDriveRefreshToken?: (payload: {
    rt: string;
    uid: string;
    email?: string;
    iat: number;
  }) => string | null;
  unsealTvDriveRefreshToken?: (sealed: string) => {
    rt: string;
    uid: string;
    email?: string;
    iat: number;
  } | null;
  refreshDriveToken?: (rt: string) => Promise<GoogleTokenRefreshResult>;
}

const sessionsById = new Map<string, TvPairingSession>();
const sessionIdByCode = new Map<string, string>();
const rateBuckets = new Map<string, number[]>();

function cleanText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
  return cleaned || fallback;
}

function normalizeCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function generateCode(): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
    }
    if (!sessionIdByCode.has(code)) return code;
  }
  throw new Error('Could not allocate pairing code.');
}

function deleteSession(session: TvPairingSession): void {
  if (session.approvedPayload) {
    session.approvedPayload.driveAccessToken = '';
    session.approvedPayload.firebaseIdToken = '';
    session.approvedPayload.firebaseRefreshToken = undefined;
    session.approvedPayload.tvDriveRefreshToken = undefined;
    session.approvedPayload = undefined;
  }
  sessionsById.delete(session.sessionId);
  if (sessionIdByCode.get(session.code) === session.sessionId) {
    sessionIdByCode.delete(session.code);
  }
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const session of sessionsById.values()) {
    if (session.expiresAt <= now) {
      deleteSession(session);
    }
  }
  for (const [key, times] of rateBuckets.entries()) {
    const fresh = times.filter((t) => now - t < RATE_WINDOW_MS);
    if (fresh.length === 0) rateBuckets.delete(key);
    else rateBuckets.set(key, fresh);
  }
}

function checkRateLimit(bucket: string, ip: string, maxRequests: number): boolean {
  const now = Date.now();
  const key = `${bucket}:${ip || 'unknown'}`;
  const prev = rateBuckets.get(key) || [];
  const fresh = prev.filter((t) => now - t < RATE_WINDOW_MS);
  if (fresh.length >= maxRequests) {
    rateBuckets.set(key, fresh);
    return false;
  }
  fresh.push(now);
  rateBuckets.set(key, fresh);
  return true;
}

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function resolveVerificationOrigin(req: Request): string {
  const envUrl = (process.env.APP_URL || '').trim();
  if (envUrl) {
    try {
      const parsed = new URL(envUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall through
    }
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = forwardedProto === 'https' || forwardedProto === 'http'
    ? forwardedProto
    : req.protocol || 'http';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000')
    .split(',')[0]
    .trim();
  if (/^[a-zA-Z0-9.:-]+$/.test(host)) {
    return `${proto}://${host}`;
  }
  return 'https://lumaire.entervive.pl';
}

export function registerTvAuthRoutes(app: Express, deps: TvAuthDeps): void {
  const pruneTimer = setInterval(pruneExpiredSessions, 60 * 1000);
  if (typeof pruneTimer.unref === 'function') {
    pruneTimer.unref();
  }

  // TV requests a fresh short-lived pairing code + QR URL
  app.post('/api/tv-auth/sessions', (req: Request, res: Response) => {
    pruneExpiredSessions();
    if (!checkRateLimit('create', req.ip || '', 20)) {
      res.status(429).json({ error: 'Too many TV sign-in requests. Please wait a moment.' });
      return;
    }

    if (sessionsById.size >= MAX_PAIR_SESSIONS) {
      const oldest = sessionsById.values().next().value;
      if (oldest) deleteSession(oldest);
    }

    const deviceName = cleanText(req.body?.deviceName, 64, 'Google TV');
    const sessionId = crypto.randomUUID();
    const pollSecret = crypto.randomBytes(32).toString('base64url');
    const code = generateCode();
    const now = Date.now();
    const expiresAt = now + TV_PAIR_TTL_MS;

    const session: TvPairingSession = {
      sessionId,
      pollSecret,
      code,
      deviceName,
      createdAt: now,
      expiresAt,
      status: 'pending',
    };
    sessionsById.set(sessionId, session);
    sessionIdByCode.set(code, sessionId);

    const origin = resolveVerificationOrigin(req);
    const verificationUrl = `${origin}/tv?code=${encodeURIComponent(code)}`;

    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({
      sessionId,
      pollSecret,
      code,
      deviceName,
      verificationUrl,
      shortUrl: `${origin.replace(/^https?:\/\//, '')}/tv`,
      expiresAt,
      pollIntervalMs: POLL_INTERVAL_MS,
    });
  });

  // Phone checks whether a 6-character code is valid & still pending (never exposes secrets)
  app.get('/api/tv-auth/codes/:code', (req: Request, res: Response) => {
    pruneExpiredSessions();
    if (!checkRateLimit('lookup', req.ip || '', 40)) {
      res.status(429).json({ error: 'Too many code lookups. Please wait a moment.' });
      return;
    }
    const code = normalizeCode(req.params.code);
    if (!CODE_RE.test(code)) {
      res.status(400).json({ error: 'Enter a valid 6-character TV code.' });
      return;
    }
    const sessionId = sessionIdByCode.get(code);
    const session = sessionId ? sessionsById.get(sessionId) : undefined;
    if (!session || session.expiresAt <= Date.now()) {
      res.status(404).json({ error: 'Code not found or expired. Refresh the code on your TV.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      valid: session.status === 'pending',
      code: session.code,
      deviceName: session.deviceName,
      status: session.status,
      expiresAt: session.expiresAt,
    });
  });

  // Phone approves a pending TV code by supplying verified Firebase ID token + read-only Drive access token
  app.post('/api/tv-auth/authorize', async (req: Request, res: Response) => {
    pruneExpiredSessions();
    if (!checkRateLimit('authorize', req.ip || '', 15)) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a moment.' });
      return;
    }

    const code = normalizeCode(req.body?.code);
    const firebaseIdToken =
      typeof req.body?.firebaseIdToken === 'string' ? req.body.firebaseIdToken.trim() : '';
    const firebaseRefreshTokenRaw =
      typeof req.body?.firebaseRefreshToken === 'string' ? req.body.firebaseRefreshToken.trim() : '';
    const firebaseRefreshToken =
      firebaseRefreshTokenRaw.length >= 16 && firebaseRefreshTokenRaw.length <= 2048
        ? firebaseRefreshTokenRaw
        : undefined;
    const bodyDriveToken =
      typeof req.body?.driveAccessToken === 'string' ? req.body.driveAccessToken.trim() : '';
    const reqDriveSession = deps.resolveDriveSessionFromRequest
      ? await deps.resolveDriveSessionFromRequest(req)
      : null;
    const driveAccessToken = bodyDriveToken || (reqDriveSession?.accessToken || '').trim();
    const requestedDisplayName = cleanText(req.body?.displayName, 80);

    const rawFolders = Array.isArray(req.body?.connectedFolders) ? req.body.connectedFolders : [];
    const connectedFolders: ConnectedFolderPayload[] = rawFolders
      .filter((f: unknown): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
      .slice(0, 50)
      .map((f: Record<string, unknown>): ConnectedFolderPayload | null => {
        const id = cleanText(f.id, 128);
        const name = cleanText(f.name, 200);
        if (!id || !name) return null;
        const out: ConnectedFolderPayload = {
          id,
          name,
          selectedAt: cleanText(f.selectedAt, 64, new Date().toISOString()),
        };
        const driveName = cleanText(f.driveName, 160);
        if (driveName) out.driveName = driveName;
        if (typeof f.isAllVideos === 'boolean') out.isAllVideos = f.isAllVideos;
        const lastSyncedAt = cleanText(f.lastSyncedAt, 64);
        if (lastSyncedAt) out.lastSyncedAt = lastSyncedAt;
        return out;
      })
      .filter((f: ConnectedFolderPayload | null): f is ConnectedFolderPayload => f !== null);

    if (!CODE_RE.test(code)) {
      res.status(400).json({ error: 'Invalid 6-character TV code.' });
      return;
    }
    if (!firebaseIdToken || firebaseIdToken.length < 20 || !driveAccessToken || driveAccessToken.length < 16) {
      res.status(400).json({ error: 'Missing Google sign-in credentials.' });
      return;
    }

    const sessionId = sessionIdByCode.get(code);
    const session = sessionId ? sessionsById.get(sessionId) : undefined;
    if (!session || session.expiresAt <= Date.now()) {
      res.status(404).json({ error: 'TV code expired or not found. Generate a new code on your TV.' });
      return;
    }
    if (session.status !== 'pending') {
      res.status(409).json({ error: 'This TV code has already been used.' });
      return;
    }

    const firebaseConfig = loadFirebaseConfig(deps.baseDir);
    if (!firebaseConfig.projectId) {
      res.status(503).json({ error: 'Firebase authentication is not configured on this server.' });
      return;
    }

    try {
      const verifiedUser = await verifyFirebaseIdToken(firebaseIdToken, firebaseConfig.projectId);

      // Validate read-only Drive token directly against Google before releasing to TV
      const driveRes = await fetch(
        'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName,photoLink)',
        {
          headers: { Authorization: `Bearer ${driveAccessToken}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!driveRes.ok) {
        res.status(401).json({ error: 'Google Drive authorization could not be verified. Please sign in again.' });
        return;
      }
      const driveAbout = (await driveRes.json()) as {
        user?: { emailAddress?: string; displayName?: string; photoLink?: string };
      };

      // Re-check session status after async verification
      if (!sessionsById.has(session.sessionId) || session.status !== 'pending' || session.expiresAt <= Date.now()) {
        res.status(409).json({ error: 'TV code expired while verifying. Please refresh the code on your TV.' });
        return;
      }

      const email = verifiedUser.email || driveAbout.user?.emailAddress;
      const canInheritRt = Boolean(
        reqDriveSession?.refreshToken &&
          (!reqDriveSession.userEmail ||
            !email ||
            reqDriveSession.userEmail.toLowerCase() === email.toLowerCase())
      );
      const inheritedRt = canInheritRt ? reqDriveSession?.refreshToken : undefined;
      const inheritedExpiresAt = canInheritRt ? reqDriveSession?.accessTokenExpiresAt : undefined;

      const mediaSession = deps.createMediaSession({
        accessToken: driveAccessToken,
        refreshToken: inheritedRt,
        accessTokenExpiresAt: inheritedExpiresAt,
        userEmail: email,
      });
      const tvDriveRefreshToken =
        inheritedRt && deps.sealTvDriveRefreshToken
          ? deps.sealTvDriveRefreshToken({
              rt: inheritedRt,
              uid: verifiedUser.uid,
              email,
              iat: Date.now(),
            }) || undefined
          : undefined;

      session.status = 'approved';
      session.approvedPayload = {
        driveAccessToken,
        firebaseIdToken,
        firebaseRefreshToken,
        tvDriveRefreshToken,
        mediaSessionId: mediaSession.sessionId,
        mediaSessionExpiresAt: mediaSession.expiresAt,
        connectedFolders,
        user: {
          uid: verifiedUser.uid,
          email,
          emailVerified: verifiedUser.emailVerified,
          displayName: requestedDisplayName || driveAbout.user?.displayName || email?.split('@')[0],
          photoUrl: driveAbout.user?.photoLink,
        },
      };

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        deviceName: session.deviceName,
        email,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify sign-in.';
      res.status(401).json({ error: msg });
    }
  });

  // TV refreshes its read-only Drive access token + media session using a server-sealed refresh token
  app.post('/api/tv-auth/refresh', async (req: Request, res: Response) => {
    pruneExpiredSessions();
    if (!checkRateLimit('refresh', req.ip || '', 30)) {
      res.status(429).json({ error: 'Too many token refresh attempts. Please wait a moment.' });
      return;
    }

    const firebaseIdToken =
      typeof req.body?.firebaseIdToken === 'string' ? req.body.firebaseIdToken.trim() : '';
    const sealedRt =
      typeof req.body?.tvDriveRefreshToken === 'string' ? req.body.tvDriveRefreshToken.trim() : '';

    if (!firebaseIdToken || !sealedRt) {
      res.status(400).json({ error: 'Missing refresh credentials.' });
      return;
    }
    if (!deps.unsealTvDriveRefreshToken || !deps.refreshDriveToken) {
      res.status(503).json({ error: 'TV token refresh is not configured on this server.' });
      return;
    }

    const firebaseConfig = loadFirebaseConfig(deps.baseDir);
    if (!firebaseConfig.projectId) {
      res.status(503).json({ error: 'Firebase authentication is not configured on this server.' });
      return;
    }

    try {
      const verifiedUser = await verifyFirebaseIdToken(firebaseIdToken, firebaseConfig.projectId);
      const unsealed = deps.unsealTvDriveRefreshToken(sealedRt);
      if (!unsealed || unsealed.uid !== verifiedUser.uid) {
        res.status(401).json({ error: 'Invalid TV refresh token.' });
        return;
      }

      const refreshed = await deps.refreshDriveToken(unsealed.rt);
      if (!refreshed.ok) {
        res.status(refreshed.permanent ? 401 : 503).json({
          error: refreshed.permanent
            ? 'Google Drive access expired. Please re-pair your TV.'
            : 'Temporarily unable to refresh Google Drive session.',
        });
        return;
      }

      const activeRt = refreshed.refreshToken || unsealed.rt;
      const driveTokenExpiresAt = Date.now() + refreshed.expiresInSec * 1000;
      const email = verifiedUser.email || unsealed.email;
      const mediaSession = deps.createMediaSession({
        accessToken: refreshed.accessToken,
        refreshToken: activeRt,
        accessTokenExpiresAt: driveTokenExpiresAt,
        userEmail: email,
      });
      const nextSealedRt =
        refreshed.refreshToken && deps.sealTvDriveRefreshToken
          ? deps.sealTvDriveRefreshToken({
              rt: activeRt,
              uid: verifiedUser.uid,
              email,
              iat: Date.now(),
            }) || sealedRt
          : sealedRt;

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        driveAccessToken: refreshed.accessToken,
        driveTokenExpiresAt,
        mediaSessionId: mediaSession.sessionId,
        mediaSessionExpiresAt: mediaSession.expiresAt,
        tvDriveRefreshToken: nextSealedRt,
      });
    } catch {
      res.status(401).json({ error: 'Invalid or expired Firebase ID token.' });
    }
  });

  // TV polls status with X-TV-Poll-Secret header (single-use claim on approval)
  app.get('/api/tv-auth/sessions/:sessionId/status', (req: Request, res: Response) => {
    pruneExpiredSessions();
    const { sessionId } = req.params;
    const pollSecret = String(req.headers['x-tv-poll-secret'] || '').trim();
    if (!SESSION_ID_RE.test(sessionId) || !pollSecret) {
      res.status(401).json({ error: 'Invalid pairing session credentials.' });
      return;
    }

    const session = sessionsById.get(sessionId);
    if (!session || session.expiresAt <= Date.now()) {
      if (session) deleteSession(session);
      res.status(404).json({ status: 'expired', error: 'Pairing code expired.' });
      return;
    }
    if (!timingSafeEquals(session.pollSecret, pollSecret)) {
      res.status(403).json({ error: 'Unauthorized pairing session poll.' });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');

    if (session.status === 'pending') {
      res.json({
        status: 'pending',
        expiresAt: session.expiresAt,
      });
      return;
    }

    if (session.status === 'approved' && session.approvedPayload) {
      const payload = session.approvedPayload;
      // Single-use claim: return once and wipe all tokens from server pairing memory immediately
      const responseBody = {
        status: 'approved',
        driveAccessToken: payload.driveAccessToken,
        firebaseIdToken: payload.firebaseIdToken,
        firebaseRefreshToken: payload.firebaseRefreshToken,
        tvDriveRefreshToken: payload.tvDriveRefreshToken,
        mediaSessionId: payload.mediaSessionId,
        mediaSessionExpiresAt: payload.mediaSessionExpiresAt,
        connectedFolders: payload.connectedFolders,
        user: payload.user,
      };
      deleteSession(session);
      res.json(responseBody);
      return;
    }

    deleteSession(session);
    res.status(404).json({ status: 'cancelled', error: 'Pairing session was cancelled.' });
  });

  // TV cancels an active pairing session
  app.delete('/api/tv-auth/sessions/:sessionId', (req: Request, res: Response) => {
    const { sessionId } = req.params;
    const pollSecret = String(req.headers['x-tv-poll-secret'] || '').trim();
    if (!SESSION_ID_RE.test(sessionId) || !pollSecret) {
      res.status(401).end();
      return;
    }
    const session = sessionsById.get(sessionId);
    if (!session) {
      res.status(204).end();
      return;
    }
    if (!timingSafeEquals(session.pollSecret, pollSecret)) {
      res.status(403).end();
      return;
    }
    deleteSession(session);
    res.status(204).end();
  });
}
