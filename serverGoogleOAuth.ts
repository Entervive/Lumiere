import crypto from 'crypto';
import type { Express, Request, Response } from 'express';

export const REFRESH_TOKEN_COOKIE = 'lumaire_drive_rt';
export const REFRESH_COOKIE_TTL_SEC = 30 * 24 * 60 * 60; // 30 days

const OAUTH_STATE_COOKIE = 'lumaire_oauth_state';
const OAUTH_STATE_DOMAIN = 'lumaire-oauth-state-v1';
const REFRESH_TOKEN_DOMAIN = 'lumaire-drive-rt-v1';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

interface PendingOAuthState {
  state: string;
  codeVerifier: string;
  iat: number;
  mode: 'popup' | 'redirect';
}

interface RefreshCookiePayload {
  rt: string;
  email?: string;
  iat: number;
}

export type GoogleTokenRefreshResult =
  | { ok: true; accessToken: string; expiresInSec: number; refreshToken?: string }
  | { ok: false; permanent: boolean; status?: number; error?: string };

export interface GoogleOAuthRouteDeps {
  isSecureRequest: (req: Request) => boolean;
  getCookie: (req: Request, name: string) => string | null;
  setMediaSessionCookie: (req: Request, res: Response, sessionId: string) => void;
  createSessionFromOAuth: (data: {
    accessToken: string;
    refreshToken?: string;
    accessTokenExpiresAt: number;
    userEmail?: string;
  }) => { sessionId: string; expiresAt: number };
}

export function isGoogleOfflineOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() &&
      process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim()
  );
}

function getEncryptionKey(domain = REFRESH_TOKEN_DOMAIN): Buffer | null {
  const secret =
    process.env.SESSION_SECRET?.trim() ||
    process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() ||
    '';
  if (!secret) return null;
  return crypto.createHash('sha256').update(`${domain}:${secret}`).digest();
}

export function encryptSealedPayload<T>(domain: string, payload: T): string | null {
  const key = getEncryptionKey(domain);
  if (!key) return null;
  try {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}`;
  } catch {
    return null;
  }
}

export function decryptSealedPayload<T>(domain: string, raw: string | null): T | null {
  if (!raw) return null;
  const key = getEncryptionKey(domain);
  if (!key) return null;
  const parts = raw.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return JSON.parse(decrypted) as T;
  } catch {
    return null;
  }
}

export function encryptRefreshCookie(payload: RefreshCookiePayload): string | null {
  if (!payload.rt) return null;
  return encryptSealedPayload(REFRESH_TOKEN_DOMAIN, payload);
}

export function decryptRefreshCookie(raw: string | null): RefreshCookiePayload | null {
  const parsed = decryptSealedPayload<Partial<RefreshCookiePayload>>(REFRESH_TOKEN_DOMAIN, raw);
  if (!parsed || typeof parsed.rt !== 'string' || !parsed.rt) return null;
  return {
    rt: parsed.rt,
    email: typeof parsed.email === 'string' ? parsed.email : undefined,
    iat: typeof parsed.iat === 'number' ? parsed.iat : 0,
  };
}

export function appendSetCookie(res: Response, cookieValue: string) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieValue);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieValue]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieValue]);
  }
}

export function setRefreshTokenCookie(
  _req: Request,
  res: Response,
  payload: RefreshCookiePayload,
  isSecure: boolean
): boolean {
  const sealed = encryptRefreshCookie(payload);
  if (!sealed) return false;
  const parts = [
    `${REFRESH_TOKEN_COOKIE}=${sealed}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${REFRESH_COOKIE_TTL_SEC}`,
  ];
  if (isSecure) parts.push('Secure');
  appendSetCookie(res, parts.join('; '));
  return true;
}

export function clearRefreshTokenCookie(_req: Request, res: Response, isSecure: boolean) {
  const parts = [
    `${REFRESH_TOKEN_COOKIE}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
  ];
  if (isSecure) parts.push('Secure');
  appendSetCookie(res, parts.join('; '));
}

function setStateCookie(res: Response, sealedState: string, isSecure: boolean) {
  const parts = [
    `${OAUTH_STATE_COOKIE}=${sealedState}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/api/auth/google',
    `Max-Age=${Math.floor(OAUTH_STATE_TTL_MS / 1000)}`,
  ];
  if (isSecure) parts.push('Secure');
  appendSetCookie(res, parts.join('; '));
}

function clearStateCookie(res: Response, isSecure: boolean) {
  const parts = [
    `${OAUTH_STATE_COOKIE}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/api/auth/google',
    'Max-Age=0',
  ];
  if (isSecure) parts.push('Secure');
  appendSetCookie(res, parts.join('; '));
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getRedirectUri(req: Request, isSecure: boolean): string {
  const configured = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return `${configured}/api/auth/google/callback`;
  }
  const host = req.get('host') || 'localhost:3000';
  return `${isSecure ? 'https' : 'http'}://${host}/api/auth/google/callback`;
}

export async function refreshGoogleAccessToken(
  refreshToken: string
): Promise<GoogleTokenRefreshResult> {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret || !refreshToken) {
    return { ok: false, permanent: false, error: 'OAuth credentials not configured.' };
  }

  try {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      let errCode = '';
      try {
        const errData = (await res.json()) as { error?: string };
        if (typeof errData.error === 'string') errCode = errData.error;
      } catch {
        // non-JSON response
      }
      const permanent =
        (res.status === 400 || res.status === 401) &&
        (errCode === 'invalid_grant' ||
          errCode === 'unauthorized_client' ||
          errCode === 'invalid_client' ||
          !errCode);
      return { ok: false, permanent, status: res.status, error: errCode || `HTTP ${res.status}` };
    }
    const data = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
      refresh_token?: string;
    };
    if (!data.access_token) {
      return { ok: false, permanent: false, error: 'Missing access_token in response.' };
    }
    return {
      ok: true,
      accessToken: data.access_token,
      expiresInSec: Number(data.expires_in) > 0 ? Number(data.expires_in) : 3600,
      refreshToken: typeof data.refresh_token === 'string' && data.refresh_token ? data.refresh_token : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      permanent: false,
      error: err instanceof Error ? err.message : 'Network error refreshing token.',
    };
  }
}

export async function revokeGoogleToken(token: string): Promise<void> {
  if (!token) return;
  try {
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // Best-effort revocation
  }
}

function escapeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function renderPopupResultHtml(
  payload:
    | {
        type: 'lumaire:drive-oauth';
        ok: true;
        sessionId: string;
        userEmail?: string;
        expiresAt: number;
        persistent: boolean;
      }
    | { type: 'lumaire:drive-oauth'; ok: false; error: string },
  mode: 'popup' | 'redirect'
): string {
  const safeJson = escapeJsonForScript(payload);
  const title = payload.ok ? 'Google Drive connected' : 'Connection failed';
  const bodyText = payload.ok
    ? payload.persistent
      ? 'Google Drive is connected with a persistent 30-day session. You can close this window.'
      : 'Google Drive is connected. You can close this window.'
    : payload.error;
  const fallbackScript =
    mode === 'redirect' && payload.ok
      ? 'window.location.replace("/");'
      : 'if (!window.opener) { setTimeout(function () { window.location.replace("/"); }, 1200); }';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title} — Lumaire</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #050505; color: #f5f5f7; display: grid; place-items: center; min-height: 100vh; padding: 24px; text-align: center; }
    .card { max-width: 420px; border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.04); border-radius: 16px; padding: 28px 24px; }
    h1 { font-size: 18px; margin: 0 0 10px; }
    p { font-size: 14px; color: rgba(245,245,247,0.72); margin: 0; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${bodyText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
  </div>
  <script>
    (function () {
      var msg = ${safeJson};
      try {
        if (window.opener && window.opener !== window) {
          window.opener.postMessage(msg, window.location.origin);
          if (msg.ok) {
            window.close();
          }
          return;
        }
      } catch (e) {}
      ${fallbackScript}
    })();
  </script>
</body>
</html>`;
}

export function registerGoogleOAuthRoutes(app: Express, deps: GoogleOAuthRouteDeps) {
  app.get('/api/auth/google/status', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ offlineOAuthEnabled: isGoogleOfflineOAuthConfigured() });
  });

  app.get('/api/auth/google/start', (req: Request, res: Response) => {
    if (!isGoogleOfflineOAuthConfigured()) {
      res.status(503).json({ error: 'Offline Google OAuth is not configured on this server.' });
      return;
    }

    const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID!.trim();
    const isSecure = deps.isSecureRequest(req);
    const mode: 'popup' | 'redirect' = req.query.mode === 'popup' ? 'popup' : 'redirect';
    const state = crypto.randomBytes(24).toString('hex');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

    const sealedState = encryptSealedPayload<PendingOAuthState>(OAUTH_STATE_DOMAIN, {
      state,
      codeVerifier,
      iat: Date.now(),
      mode,
    });
    if (!sealedState) {
      res.status(503).json({ error: 'OAuth state encryption is unavailable on this server.' });
      return;
    }
    setStateCookie(res, sealedState, isSecure);

    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', getRedirectUri(req, isSecure));
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'https://www.googleapis.com/auth/drive.readonly email');
    authUrl.searchParams.set('access_type', 'offline');
    authUrl.searchParams.set('prompt', 'consent');
    authUrl.searchParams.set('include_granted_scopes', 'true');
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('code_challenge', codeChallenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');

    const emailHint = typeof req.query.email === 'string' ? req.query.email.trim() : '';
    if (emailHint && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailHint) && emailHint.length <= 160) {
      authUrl.searchParams.set('login_hint', emailHint);
    }

    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, authUrl.toString());
  });

  app.get('/api/auth/google/callback', async (req: Request, res: Response) => {
    const isSecure = deps.isSecureRequest(req);
    const stateCookieRaw = deps.getCookie(req, OAUTH_STATE_COOKIE);
    clearStateCookie(res, isSecure);
    res.setHeader('Cache-Control', 'no-store');

    const stateParam = typeof req.query.state === 'string' ? req.query.state : '';
    const storedState = decryptSealedPayload<PendingOAuthState>(OAUTH_STATE_DOMAIN, stateCookieRaw);
    const mode: 'popup' | 'redirect' = storedState?.mode === 'redirect' ? 'redirect' : 'popup';

    if (
      !isGoogleOfflineOAuthConfigured() ||
      !stateParam ||
      !storedState ||
      typeof storedState.state !== 'string' ||
      typeof storedState.codeVerifier !== 'string' ||
      typeof storedState.iat !== 'number' ||
      Date.now() - storedState.iat > OAUTH_STATE_TTL_MS ||
      !safeEqualString(stateParam, storedState.state)
    ) {
      res
        .status(400)
        .type('html')
        .send(
          renderPopupResultHtml(
            {
              type: 'lumaire:drive-oauth',
              ok: false,
              error: 'OAuth session expired or invalid. Please close this window and try again.',
            },
            mode
          )
        );
      return;
    }

    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    if (oauthError) {
      res
        .status(400)
        .type('html')
        .send(
          renderPopupResultHtml(
            {
              type: 'lumaire:drive-oauth',
              ok: false,
              error:
                oauthError === 'access_denied'
                  ? 'Google Drive access was cancelled.'
                  : 'Google authorization failed. Please try again.',
            },
            mode
          )
        );
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (!code) {
      res
        .status(400)
        .type('html')
        .send(
          renderPopupResultHtml(
            {
              type: 'lumaire:drive-oauth',
              ok: false,
              error: 'Missing authorization code from Google.',
            },
            mode
          )
        );
      return;
    }

    try {
      const tokenBody = new URLSearchParams({
        client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!.trim(),
        client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!.trim(),
        code,
        code_verifier: storedState.codeVerifier,
        grant_type: 'authorization_code',
        redirect_uri: getRedirectUri(req, isSecure),
      });

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString(),
        signal: AbortSignal.timeout(10000),
      });

      if (!tokenRes.ok) {
        console.error('Google OAuth token exchange failed:', tokenRes.status);
        res
          .status(502)
          .type('html')
          .send(
            renderPopupResultHtml(
              {
                type: 'lumaire:drive-oauth',
                ok: false,
                error: 'Could not complete Google Drive authorization.',
              },
              mode
            )
          );
        return;
      }

      const tokenData = (await tokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
      };
      if (!tokenData.access_token) {
        throw new Error('Missing access_token in Google response');
      }

      const verifyRes = await fetch(
        'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',
        {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!verifyRes.ok) {
        res
          .status(verifyRes.status === 401 ? 401 : 403)
          .type('html')
          .send(
            renderPopupResultHtml(
              {
                type: 'lumaire:drive-oauth',
                ok: false,
                error: 'Google Drive read permission was not granted.',
              },
              mode
            )
          );
        return;
      }

      const verifyData = (await verifyRes.json()) as { user?: { emailAddress?: string } };
      const userEmail = verifyData.user?.emailAddress;
      const expiresInSec = Number(tokenData.expires_in) > 0 ? Number(tokenData.expires_in) : 3600;
      const refreshToken =
        typeof tokenData.refresh_token === 'string' && tokenData.refresh_token
          ? tokenData.refresh_token
          : undefined;

      const { sessionId, expiresAt } = deps.createSessionFromOAuth({
        accessToken: tokenData.access_token,
        refreshToken,
        accessTokenExpiresAt: Date.now() + expiresInSec * 1000,
        userEmail,
      });

      deps.setMediaSessionCookie(req, res, sessionId);
      if (refreshToken) {
        setRefreshTokenCookie(
          req,
          res,
          { rt: refreshToken, email: userEmail, iat: Date.now() },
          isSecure
        );
      }

      res
        .status(200)
        .type('html')
        .send(
          renderPopupResultHtml(
            {
              type: 'lumaire:drive-oauth',
              ok: true,
              sessionId,
              userEmail,
              expiresAt,
              persistent: Boolean(refreshToken),
            },
            mode
          )
        );
    } catch (err) {
      console.error('Google OAuth callback error:', err);
      res
        .status(502)
        .type('html')
        .send(
          renderPopupResultHtml(
            {
              type: 'lumaire:drive-oauth',
              ok: false,
              error: 'Unable to reach Google right now. Please try again.',
            },
            mode
          )
        );
    }
  });
}
