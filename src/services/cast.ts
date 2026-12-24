export const DEFAULT_MEDIA_RECEIVER_APP_ID = 'CC1AD845';

export interface CastSubtitleGrant {
  id: string;
  name: string;
  language: string;
  format: 'srt' | 'vtt';
  url: string;
}

export interface CastGrantResponse {
  token: string;
  expiresAt: number;
  streamUrl: string;
  audioRemuxUrl: string;
  transcodeUrl: string;
  thumbUrl?: string;
  subtitles: CastSubtitleGrant[];
}

export interface CreateCastTokenPayload {
  sessionId?: string;
  fileId?: string;
  roomId?: string;
  title?: string;
  subtitleLabel?: string;
  mimeType?: string;
  hasThumbnail?: boolean;
  subtitles?: Array<{
    id: string;
    name: string;
    language: string;
    format: 'srt' | 'vtt';
  }>;
}

export function isCastableNetworkUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  if (url.startsWith('/api/')) return true;
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function toAbsoluteCastUrl(rawUrl: string): string {
  if (rawUrl.startsWith('/')) {
    return new URL(rawUrl, window.location.origin).toString();
  }
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http and https media streams can be cast to a TV.');
  }
  return parsed.toString();
}

export function inferCastMimeType(url: string, fallbackMime?: string, isHls?: boolean): string {
  if (isHls || /\.m3u8(\?|$)/i.test(url)) return 'application/x-mpegURL';
  if (fallbackMime && /^(video|application)\//.test(fallbackMime)) {
    // Default Media Receiver expects video/mp4 for most H.264/remuxed streams
    if (fallbackMime === 'video/x-matroska') return 'video/x-matroska';
    return fallbackMime;
  }
  if (/\.webm(\?|$)/i.test(url)) return 'video/webm';
  if (/\.mkv(\?|$)/i.test(url)) return 'video/x-matroska';
  return 'video/mp4';
}

export async function createCastToken(payload: CreateCastTokenPayload): Promise<CastGrantResponse> {
  const res = await fetch('/api/cast/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || 'Could not prepare a secure TV stream.');
  }

  return (await res.json()) as CastGrantResponse;
}

export function revokeCastToken(token: string | null | undefined): void {
  if (!token) return;
  try {
    void fetch(`/api/cast/token/${encodeURIComponent(token)}`, {
      method: 'DELETE',
      keepalive: true,
    }).catch(() => {});
  } catch {
    // ignore cleanup failures
  }
}

export function normalizeCastError(err: unknown): string {
  if (!err) return 'Unable to start casting to this display.';
  if (typeof err === 'string') {
    if (err === 'cancel') return '';
    if (err.includes('NO_DEVICES')) return 'No Chromecast devices were found on your network.';
    if (err.includes('LOAD_FAILED')) {
      return 'The TV could not play this stream directly. Try Compatibility Mode on TV.';
    }
    return err;
  }
  if (err instanceof Error) return err.message;
  const code = (err as { code?: string }).code;
  if (code === 'cancel') return '';
  if (code === 'session_error' || code === 'receiver_unavailable') {
    return 'No Chromecast device responded. Make sure both devices are on the same Wi-Fi network.';
  }
  return 'Unable to connect to the TV display.';
}
