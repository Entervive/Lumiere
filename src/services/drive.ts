import {
  ConnectedFolder,
  DriveFolder,
  MediaFile,
  SubtitleSidecar,
  SyncSummary,
} from '../types';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';

export class AuthExpiredError extends Error {
  constructor(message = 'Your Google Drive session has expired. Please sign in again.') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}

interface RawDriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  parents?: string[];
  thumbnailLink?: string;
  webViewLink?: string;
  videoMediaMetadata?: {
    width?: number;
    height?: number;
    durationMillis?: string;
  };
}

const VIDEO_EXT_RE = /\.(mp4|m4v|mov|webm|mkv|avi|ogv|ts|m2ts)$/i;
const SUBTITLE_EXT_RE = /\.(srt|vtt)$/i;

async function driveFetch<T>(url: string, accessToken: string): Promise<T> {
  const isSessionProxy = accessToken.startsWith('session:') && url.startsWith(`${DRIVE_API}/`);
  const fetchUrl = isSessionProxy
    ? `/api/drive/api/${encodeURIComponent(accessToken.slice('session:'.length))}/${url.slice(DRIVE_API.length + 1)}`
    : url;

  const res = await fetch(
    fetchUrl,
    isSessionProxy
      ? { credentials: 'same-origin' }
      : {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
  );

  if (res.status === 401) {
    throw new AuthExpiredError();
  }

  if (!res.ok) {
    let errMsg = `Google Drive request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error?.message) errMsg = body.error.message;
      else if (typeof body?.error === 'string') errMsg = body.error;
    } catch {
      // Keep default message
    }
    throw new Error(errMsg);
  }

  return (await res.json()) as T;
}

export async function createMediaSession(accessToken: string): Promise<string> {
  const res = await fetch('/api/drive/media-session', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (res.status === 401) {
    throw new AuthExpiredError();
  }

  if (!res.ok) {
    throw new Error('Could not initialize cloud streaming session.');
  }

  const data = (await res.json()) as { sessionId: string };
  return data.sessionId;
}

export async function restoreMediaSession(): Promise<{
  sessionId: string;
  userEmail?: string;
  expiresAt: number;
  persistent?: boolean;
} | null> {
  try {
    const res = await fetch('/api/drive/media-session/current', {
      credentials: 'same-origin',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      sessionId?: string;
      userEmail?: string;
      expiresAt?: number;
      persistent?: boolean;
    };
    if (!data.sessionId) return null;
    return {
      sessionId: data.sessionId,
      userEmail: data.userEmail,
      expiresAt: Number(data.expiresAt || 0),
      persistent: Boolean(data.persistent),
    };
  } catch {
    return null;
  }
}

export async function getGoogleOfflineOAuthStatus(): Promise<boolean> {
  try {
    const res = await fetch('/api/auth/google/status', {
      credentials: 'same-origin',
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { offlineOAuthEnabled?: boolean };
    return Boolean(data.offlineOAuthEnabled);
  } catch {
    return false;
  }
}

export function connectDriveOfflinePopup(
  emailHint?: string
): Promise<{ sessionId: string; userEmail?: string; expiresAt: number }> {
  return new Promise((resolve, reject) => {
    const url = new URL('/api/auth/google/start', window.location.origin);
    url.searchParams.set('mode', 'popup');
    if (emailHint) url.searchParams.set('email', emailHint);

    const width = 520;
    const height = 640;
    const left = Math.max(0, window.screenX + (window.outerWidth - width) / 2);
    const top = Math.max(0, window.screenY + (window.outerHeight - height) / 2);
    const popup = window.open(
      url.toString(),
      'lumaire-drive-oauth',
      `width=${width},height=${height},left=${Math.round(left)},top=${Math.round(top)},resizable=yes,scrollbars=yes`
    );

    if (!popup) {
      reject(new Error('Popup blocked. Please allow pop-ups and try again.'));
      return;
    }

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(closeTimer);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as {
        type?: string;
        ok?: boolean;
        sessionId?: string;
        userEmail?: string;
        expiresAt?: number;
        error?: string;
      } | null;
      if (!data || data.type !== 'lumaire:drive-oauth') return;
      if (settled) return;
      settled = true;
      cleanup();
      try {
        popup.close();
      } catch {
        // ignore
      }
      if (data.ok && data.sessionId) {
        resolve({
          sessionId: data.sessionId,
          userEmail: data.userEmail,
          expiresAt: Number(data.expiresAt || 0),
        });
      } else {
        reject(new Error(data.error || 'Could not connect Google Drive.'));
      }
    };

    window.addEventListener('message', onMessage);
    const closeTimer = window.setInterval(() => {
      if (popup.closed && !settled) {
        settled = true;
        cleanup();
        reject(new Error('Google Drive authorization window was closed.'));
      }
    }, 400);
  });
}

export async function revokeMediaSession(sessionId: string | null): Promise<void> {
  try {
    const url = sessionId
      ? `/api/drive/media-session/${encodeURIComponent(sessionId)}`
      : '/api/drive/media-session';
    await fetch(url, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
  } catch {
    // Best-effort cleanup
  }
}

export async function listSharedDrives(accessToken: string): Promise<DriveFolder[]> {
  try {
    const data = await driveFetch<{ drives?: Array<{ id: string; name: string }> }>(
      `${DRIVE_API}/drives?pageSize=50&fields=drives(id,name)`,
      accessToken
    );
    return (data.drives || []).map((d) => ({
      id: d.id,
      name: d.name,
      driveId: d.id,
      driveName: d.name,
    }));
  } catch (err) {
    if (err instanceof AuthExpiredError) throw err;
    return [];
  }
}

export async function listSubfolders(
  accessToken: string,
  parentId: string,
  driveName?: string
): Promise<DriveFolder[]> {
  const folders: DriveFolder[] = [];
  let pageToken: string | undefined;
  const safeParent = parentId.replace(/'/g, "\\'");
  const q = `'${safeParent}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;

  do {
    const params = new URLSearchParams({
      q,
      pageSize: '100',
      orderBy: 'name_natural',
      fields: 'nextPageToken,files(id,name,parents)',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    if (pageToken) params.set('pageToken', pageToken);

    const data = await driveFetch<{ files?: RawDriveFile[]; nextPageToken?: string }>(
      `${DRIVE_API}/files?${params.toString()}`,
      accessToken
    );

    for (const f of data.files || []) {
      folders.push({
        id: f.id,
        name: f.name,
        parentId: f.parents?.[0] || parentId,
        driveName,
      });
    }
    pageToken = data.nextPageToken;
  } while (pageToken && folders.length < 400);

  return folders;
}

export async function countVideosInFolderQuick(
  accessToken: string,
  folderId: string
): Promise<number> {
  const safeId = folderId.replace(/'/g, "\\'");
  const q = `'${safeId}' in parents and (mimeType contains 'video/' or name contains '.mkv' or name contains '.mp4') and trashed = false`;
  const params = new URLSearchParams({
    q,
    pageSize: '25',
    fields: 'files(id)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  try {
    const data = await driveFetch<{ files?: Array<{ id: string }> }>(
      `${DRIVE_API}/files?${params.toString()}`,
      accessToken
    );
    return data.files?.length || 0;
  } catch (err) {
    if (err instanceof AuthExpiredError) throw err;
    return 0;
  }
}

function detectLanguage(subtitleName: string, baseVideoStem: string): string {
  const subStem = subtitleName.replace(SUBTITLE_EXT_RE, '');
  let suffix = subStem;
  if (subStem.toLowerCase().startsWith(baseVideoStem.toLowerCase())) {
    suffix = subStem.slice(baseVideoStem.length);
  }
  const cleaned = suffix.replace(/^[\s._-]+/, '').trim();
  if (!cleaned) return 'Subtitles';

  const token = cleaned.split(/[._\s-]+/)[0]?.toLowerCase();
  const map: Record<string, string> = {
    en: 'English',
    eng: 'English',
    english: 'English',
    es: 'Spanish',
    spa: 'Spanish',
    fr: 'French',
    fra: 'French',
    de: 'German',
    deu: 'German',
    ger: 'German',
    it: 'Italian',
    ita: 'Italian',
    pl: 'Polish',
    pol: 'Polish',
    pt: 'Portuguese',
    por: 'Portuguese',
    ja: 'Japanese',
    jpn: 'Japanese',
    ko: 'Korean',
    kor: 'Korean',
    zh: 'Chinese',
    chi: 'Chinese',
    nl: 'Dutch',
    sv: 'Swedish',
    no: 'Norwegian',
    da: 'Danish',
    ru: 'Russian',
  };
  return map[token] || cleaned.slice(0, 18);
}

function normalizeStem(filename: string): string {
  return filename
    .replace(/\.(mp4|m4v|mov|webm|mkv|avi|ogv|ts|m2ts|srt|vtt)$/i, '')
    .toLowerCase()
    .trim();
}

function extractEpisodeKey(filename: string): string | null {
  const s = filename.match(/S(\d{1,2})[\s._-]*E(\d{1,3})/i);
  if (s) return `s${Number(s[1])}e${Number(s[2])}`;
  const x = filename.match(/\b(\d{1,2})x(\d{2,3})\b/i);
  if (x) return `s${Number(x[1])}e${Number(x[2])}`;
  return null;
}

function isVideoFile(file: RawDriveFile): boolean {
  if (file.mimeType.startsWith('video/')) return true;
  if (file.mimeType === 'application/octet-stream' && VIDEO_EXT_RE.test(file.name)) return true;
  return VIDEO_EXT_RE.test(file.name);
}

function isSubtitleFile(file: RawDriveFile): boolean {
  return SUBTITLE_EXT_RE.test(file.name);
}

function attachSubtitles(
  videos: RawDriveFile[],
  subtitles: RawDriveFile[]
): Map<string, SubtitleSidecar[]> {
  const byParent = new Map<string, RawDriveFile[]>();
  for (const sub of subtitles) {
    const pid = sub.parents?.[0] || 'root';
    if (!byParent.has(pid)) byParent.set(pid, []);
    byParent.get(pid)!.push(sub);
  }

  const result = new Map<string, SubtitleSidecar[]>();
  for (const video of videos) {
    const pid = video.parents?.[0] || 'root';
    const candidates = byParent.get(pid) || [];
    if (candidates.length === 0) continue;

    const vStem = normalizeStem(video.name);
    const vEp = extractEpisodeKey(video.name);
    const matched: SubtitleSidecar[] = [];

    for (const sub of candidates) {
      const sStem = normalizeStem(sub.name);
      const sEp = extractEpisodeKey(sub.name);
      const isDirectMatch =
        sStem === vStem || sStem.startsWith(`${vStem}.`) || sStem.startsWith(`${vStem}_`) || sStem.startsWith(`${vStem} `);
      const isEpMatch = Boolean(vEp && sEp && vEp === sEp);
      const isSoleMatch =
        candidates.length === 1 && videos.filter((v) => (v.parents?.[0] || 'root') === pid).length === 1;

      if (isDirectMatch || isEpMatch || isSoleMatch) {
        const format = sub.name.toLowerCase().endsWith('.vtt') ? 'vtt' : 'srt';
        matched.push({
          id: sub.id,
          name: sub.name,
          language: detectLanguage(sub.name, video.name.replace(VIDEO_EXT_RE, '')),
          format,
        });
      }
    }
    if (matched.length > 0) {
      result.set(video.id, matched);
    }
  }
  return result;
}

export async function syncDriveLibrary(
  accessToken: string,
  connectedFolders: ConnectedFolder[],
  existingFiles: MediaFile[],
  onProgress?: (message: string, foundVideos: number) => void
): Promise<{ files: MediaFile[]; summary: SyncSummary; updatedFolders: ConnectedFolder[] }> {
  const existingById = new Map<string, MediaFile>();
  for (const f of existingFiles) {
    existingById.set(f.id, f);
  }

  const rawVideos: RawDriveFile[] = [];
  const rawSubs: RawDriveFile[] = [];
  const seenVideoIds = new Set<string>();
  const seenSubIds = new Set<string>();
  const folderPathMap = new Map<string, string>();

  const hasAllVideos = connectedFolders.some((f) => f.isAllVideos);

  if (hasAllVideos) {
    onProgress?.('Scanning all videos across your Google Drive…', 0);
    let pageToken: string | undefined;
    const fields =
      'nextPageToken,files(id,name,mimeType,size,modifiedTime,parents,thumbnailLink,webViewLink,videoMediaMetadata(width,height,durationMillis))';

    do {
      const params = new URLSearchParams({
        q: `(mimeType contains 'video/' or name contains '.mkv' or name contains '.mp4' or name contains '.mov' or name contains '.webm' or name contains '.srt' or name contains '.vtt') and trashed = false`,
        pageSize: '100',
        fields,
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
      });
      if (pageToken) params.set('pageToken', pageToken);

      const data = await driveFetch<{ files?: RawDriveFile[]; nextPageToken?: string }>(
        `${DRIVE_API}/files?${params.toString()}`,
        accessToken
      );

      for (const item of data.files || []) {
        if (isVideoFile(item) && !seenVideoIds.has(item.id)) {
          seenVideoIds.add(item.id);
          rawVideos.push(item);
        } else if (isSubtitleFile(item) && !seenSubIds.has(item.id)) {
          seenSubIds.add(item.id);
          rawSubs.push(item);
        }
      }
      onProgress?.('Scanning all videos across your Google Drive…', rawVideos.length);
      pageToken = data.nextPageToken;
    } while (pageToken && rawVideos.length < 1500);

    // Resolve parent folder names in a small batched lookup so TV show grouping works accurately
    const uniqueParentIds = Array.from(
      new Set(rawVideos.map((v) => v.parents?.[0]).filter((id): id is string => Boolean(id)))
    ).slice(0, 80);

    const parentMetaMap = new Map<string, { name: string; parentId?: string }>();
    await Promise.all(
      uniqueParentIds.map(async (pid) => {
        try {
          const meta = await driveFetch<{ id: string; name: string; parents?: string[] }>(
            `${DRIVE_API}/files/${encodeURIComponent(pid)}?fields=id,name,parents&supportsAllDrives=true`,
            accessToken
          );
          parentMetaMap.set(meta.id, { name: meta.name, parentId: meta.parents?.[0] });
        } catch {
          // Ignore individual folder lookup failures
        }
      })
    );

    // One more level up for "Season 01" -> "Show Name"
    const grandParentIds = Array.from(
      new Set(
        Array.from(parentMetaMap.values())
          .map((m) => m.parentId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0 && !parentMetaMap.has(id))
      )
    ).slice(0, 40);

    await Promise.all(
      grandParentIds.map(async (gid) => {
        try {
          const meta = await driveFetch<{ id: string; name: string; parents?: string[] }>(
            `${DRIVE_API}/files/${encodeURIComponent(gid)}?fields=id,name,parents&supportsAllDrives=true`,
            accessToken
          );
          parentMetaMap.set(meta.id, { name: meta.name, parentId: meta.parents?.[0] });
        } catch {
          // Ignore
        }
      })
    );

    for (const [id, info] of parentMetaMap.entries()) {
      const parent = info.parentId ? parentMetaMap.get(info.parentId) : undefined;
      folderPathMap.set(id, parent ? `${parent.name} / ${info.name}` : info.name);
    }
  } else {
    // BFS over selected folders and their subfolders
    const queue: Array<{ id: string; pathLabel: string; depth: number }> = connectedFolders.map(
      (folder) => ({
        id: folder.id,
        pathLabel: folder.name,
        depth: 0,
      })
    );
    const visitedFolders = new Set<string>();
    const MAX_FOLDERS = 120;
    const MAX_DEPTH = 4;

    while (queue.length > 0 && visitedFolders.size < MAX_FOLDERS) {
      const current = queue.shift()!;
      if (visitedFolders.has(current.id)) continue;
      visitedFolders.add(current.id);
      folderPathMap.set(current.id, current.pathLabel);

      onProgress?.(`Scanning ${current.pathLabel}…`, rawVideos.length);

      let pageToken: string | undefined;
      const safeId = current.id.replace(/'/g, "\\'");
      const fields =
        'nextPageToken,files(id,name,mimeType,size,modifiedTime,parents,thumbnailLink,webViewLink,videoMediaMetadata(width,height,durationMillis))';

      do {
        const params = new URLSearchParams({
          q: `'${safeId}' in parents and trashed = false`,
          pageSize: '100',
          fields,
          supportsAllDrives: 'true',
          includeItemsFromAllDrives: 'true',
        });
        if (pageToken) params.set('pageToken', pageToken);

        const data = await driveFetch<{ files?: RawDriveFile[]; nextPageToken?: string }>(
          `${DRIVE_API}/files?${params.toString()}`,
          accessToken
        );

        for (const item of data.files || []) {
          if (item.mimeType === 'application/vnd.google-apps.folder') {
            if (current.depth < MAX_DEPTH && !visitedFolders.has(item.id)) {
              queue.push({
                id: item.id,
                pathLabel: `${current.pathLabel} / ${item.name}`,
                depth: current.depth + 1,
              });
            }
          } else if (isVideoFile(item) && !seenVideoIds.has(item.id)) {
            seenVideoIds.add(item.id);
            rawVideos.push(item);
          } else if (isSubtitleFile(item) && !seenSubIds.has(item.id)) {
            seenSubIds.add(item.id);
            rawSubs.push(item);
          }
        }
        onProgress?.(`Scanning ${current.pathLabel}…`, rawVideos.length);
        pageToken = data.nextPageToken;
      } while (pageToken && rawVideos.length < 1500);
    }
  }

  const subtitleMap = attachSubtitles(rawVideos, rawSubs);
  let addedCount = 0;
  let totalBytes = 0;
  let subtitleCount = 0;

  const syncedFiles: MediaFile[] = rawVideos.map((raw) => {
    const prev = existingById.get(raw.id);
    const parentId = raw.parents?.[0] || 'root';
    const folderPath = folderPathMap.get(parentId) || prev?.folderPath || 'My Drive';
    const subs = subtitleMap.get(raw.id) || [];
    subtitleCount += subs.length;

    const size = Number(raw.size || 0);
    totalBytes += size;

    const isUnchanged =
      prev && prev.modifiedTime === raw.modifiedTime && prev.size === size && prev.folderPath === folderPath;

    if (!prev) addedCount += 1;

    if (isUnchanged) {
      return {
        ...prev,
        subtitles: subs,
        hasThumbnail: Boolean(raw.thumbnailLink) || prev.hasThumbnail,
        webViewLink: raw.webViewLink || prev.webViewLink,
      };
    }

    return {
      id: raw.id,
      name: raw.name,
      mimeType: raw.mimeType,
      size,
      modifiedTime: raw.modifiedTime || new Date().toISOString(),
      parentId,
      folderPath,
      durationMs: Number(raw.videoMediaMetadata?.durationMillis || 0),
      width: Number(raw.videoMediaMetadata?.width || 0),
      height: Number(raw.videoMediaMetadata?.height || 0),
      hasThumbnail: Boolean(raw.thumbnailLink),
      webViewLink: raw.webViewLink,
      subtitles: subs,
    };
  });

  const syncedIds = new Set(syncedFiles.map((f) => f.id));
  let removedCount = 0;
  for (const prev of existingFiles) {
    if (!syncedIds.has(prev.id)) removedCount += 1;
  }

  const nowIso = new Date().toISOString();
  const updatedFolders = connectedFolders.map((f) => ({
    ...f,
    lastSyncedAt: nowIso,
  }));

  const summary: SyncSummary = {
    lastSyncedAt: nowIso,
    totalVideos: syncedFiles.length,
    totalBytes,
    addedCount,
    removedCount,
    subtitleCount,
  };

  return { files: syncedFiles, summary, updatedFolders };
}
