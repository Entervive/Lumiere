import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  Folder,
  FolderOpen,
  HardDrive,
  LogOut,
  RefreshCw,
  Trash2,
  Video,
} from 'lucide-react';
import {
  CloudSyncStatus,
  ConnectedFolder,
  DriveFolder,
  PlayerSettings,
  SyncSummary,
} from '../types';
import {
  AuthExpiredError,
  listSharedDrives,
  listSubfolders,
} from '../services/drive';
import { formatBytes } from '../services/parser';

interface FoldersViewProps {
  accessToken: string | null;
  userEmail?: string | null;
  userName?: string | null;
  isPersistentSession?: boolean;
  offlineOAuthEnabled?: boolean;
  connectedFolders: ConnectedFolder[];
  syncSummary: SyncSummary | null;
  isSyncing: boolean;
  syncProgressText: string;
  syncFoundCount: number;
  settings: PlayerSettings;
  cloudSyncEnabled: boolean;
  cloudSyncStatus: CloudSyncStatus;
  cloudSyncError: string | null;
  lastCloudSyncAt: number | null;
  onToggleCloudSync: (enabled: boolean) => void;
  onCloudSyncNow: () => void;
  onUpdateSettings: (next: PlayerSettings) => void;
  onSaveAndSyncFolders: (folders: ConnectedFolder[]) => void;
  onSyncNow: () => void;
  onClearHistory: () => void;
  onSignOut: () => void;
  onAuthExpired: () => void;
  onReconnectDrive?: () => void;
  onOpenTvPair?: () => void;
}

interface Crumb {
  id: string;
  name: string;
  driveName?: string;
}

export function FoldersView({
  accessToken,
  userEmail,
  userName,
  isPersistentSession = false,
  offlineOAuthEnabled = false,
  connectedFolders,
  syncSummary,
  isSyncing,
  syncProgressText,
  syncFoundCount,
  settings,
  cloudSyncEnabled,
  cloudSyncStatus,
  cloudSyncError,
  lastCloudSyncAt,
  onToggleCloudSync,
  onCloudSyncNow,
  onUpdateSettings,
  onSaveAndSyncFolders,
  onSyncNow,
  onClearHistory,
  onSignOut,
  onAuthExpired,
  onReconnectDrive,
  onOpenTvPair,
}: FoldersViewProps) {
  const [sourceMode, setSourceMode] = useState<'my-drive' | 'shared-drives'>('my-drive');
  const [breadcrumbs, setBreadcrumbs] = useState<Crumb[]>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [sharedDrives, setSharedDrives] = useState<DriveFolder[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedMap, setSelectedMap] = useState<Map<string, ConnectedFolder>>(() => {
    const map = new Map<string, ConnectedFolder>();
    connectedFolders.forEach((f) => map.set(f.id, f));
    return map;
  });
  const [confirmClear, setConfirmClear] = useState(false);
  const [showApiRef, setShowApiRef] = useState(false);
  const [copiedApiUrl, setCopiedApiUrl] = useState(false);

  const syncApiBaseUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/sync/v1` : '/api/sync/v1';

  const handleCopyApiUrl = async () => {
    try {
      await navigator.clipboard.writeText(syncApiBaseUrl);
      setCopiedApiUrl(true);
      window.setTimeout(() => setCopiedApiUrl(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const syncStatusLabel: Record<CloudSyncStatus, string> = {
    idle: 'Ready to sync',
    syncing: 'Syncing with cloud…',
    synced: 'Synced across devices',
    offline: 'Offline — queued locally',
    error: 'Sync paused',
    disabled: 'Disabled (browser only)',
  };

  useEffect(() => {
    const map = new Map<string, ConnectedFolder>();
    connectedFolders.forEach((f) => map.set(f.id, f));
    setSelectedMap(map);
  }, [connectedFolders]);

  const currentCrumb = breadcrumbs[breadcrumbs.length - 1];

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;

    const load = async () => {
      setIsLoading(true);
      setError(null);
      try {
        if (sourceMode === 'shared-drives' && breadcrumbs.length === 1 && currentCrumb.id === 'shared-root') {
          const drives = await listSharedDrives(accessToken);
          if (!cancelled) {
            setSharedDrives(drives);
            setFolders(drives);
          }
        } else {
          const list = await listSubfolders(
            accessToken,
            currentCrumb.id,
            currentCrumb.driveName
          );
          if (!cancelled) setFolders(list);
        }
      } catch (err) {
        if (err instanceof AuthExpiredError) {
          onAuthExpired();
          return;
        }
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Could not browse Google Drive folders.'
          );
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [accessToken, sourceMode, currentCrumb, breadcrumbs.length, onAuthExpired]);

  const switchSource = (mode: 'my-drive' | 'shared-drives') => {
    setSourceMode(mode);
    if (mode === 'my-drive') {
      setBreadcrumbs([{ id: 'root', name: 'My Drive' }]);
    } else {
      setBreadcrumbs([{ id: 'shared-root', name: 'Shared Drives' }]);
    }
  };

  const openFolder = (folder: DriveFolder) => {
    setBreadcrumbs((prev) => [
      ...prev,
      { id: folder.id, name: folder.name, driveName: folder.driveName },
    ]);
  };

  const jumpToCrumb = (idx: number) => {
    setBreadcrumbs((prev) => prev.slice(0, idx + 1));
  };

  const toggleSelectFolder = (folder: DriveFolder) => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      next.delete('__all_videos__');
      if (next.has(folder.id)) {
        next.delete(folder.id);
      } else {
        next.set(folder.id, {
          id: folder.id,
          name: folder.name,
          driveName: folder.driveName,
          selectedAt: new Date().toISOString(),
        });
      }
      return next;
    });
  };

  const toggleAllVideos = () => {
    setSelectedMap((prev) => {
      if (prev.has('__all_videos__')) {
        return new Map();
      }
      const next = new Map<string, ConnectedFolder>();
      next.set('__all_videos__', {
        id: '__all_videos__',
        name: 'All Videos in Google Drive',
        isAllVideos: true,
        selectedAt: new Date().toISOString(),
      });
      return next;
    });
  };

  const removeConnected = (id: string) => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  };

  const selectedList = Array.from(selectedMap.values());
  const isAllVideosSelected = selectedMap.has('__all_videos__');

  return (
    <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 pt-28 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-white/8 mb-8">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#f5f5f7]">
            Drive Folders & Settings
          </h1>
          <p className="text-sm text-[#9ca3af] mt-1.5">
            Choose which read-only Google Drive folders Lumaire indexes into your cinema library.
          </p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-[#f5f5f7] transition-colors cursor-pointer self-start sm:self-auto"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          Sign out
        </button>
      </div>

      {/* Sync progress banner */}
      {isSyncing && (
        <div className="mb-8 p-4 rounded-xl bg-[#18181d] border border-[#f2a93b]/35 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <RefreshCw className="w-4 h-4 text-[#f2a93b] animate-spin shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#f5f5f7] truncate">
                {syncProgressText || 'Syncing Google Drive…'}
              </p>
              <p className="text-xs text-[#9ca3af] tabular-nums">
                {syncFoundCount} video{syncFoundCount === 1 ? '' : 's'} discovered so far
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Live Google Drive Folder Browser */}
        <section className="lg:col-span-7 rounded-2xl bg-[#111114] border border-white/8 overflow-hidden">
          <div className="p-5 border-b border-white/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex items-center p-1 rounded-lg bg-[#050505] border border-white/8 self-start">
              <button
                type="button"
                onClick={() => switchSource('my-drive')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  sourceMode === 'my-drive'
                    ? 'bg-white/14 text-[#f5f5f7]'
                    : 'text-[#9ca3af] hover:text-[#f5f5f7]'
                }`}
              >
                My Drive
              </button>
              <button
                type="button"
                onClick={() => switchSource('shared-drives')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  sourceMode === 'shared-drives'
                    ? 'bg-white/14 text-[#f5f5f7]'
                    : 'text-[#9ca3af] hover:text-[#f5f5f7]'
                }`}
              >
                Shared Drives
              </button>
            </div>

            <button
              type="button"
              onClick={toggleAllVideos}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                isAllVideosSelected
                  ? 'bg-[#f2a93b]/15 border-[#f2a93b]/50 text-[#f2a93b]'
                  : 'bg-white/5 border-white/10 text-[#b4b7bf] hover:text-[#f5f5f7]'
              }`}
            >
              <Video className="w-3.5 h-3.5" aria-hidden="true" />
              {isAllVideosSelected ? 'Scanning all Drive videos' : 'Scan all videos instead'}
            </button>
          </div>

          {/* Breadcrumb navigation */}
          <div className="px-5 py-3 border-b border-white/6 flex items-center gap-1.5 overflow-x-auto no-scrollbar text-xs">
            {breadcrumbs.map((crumb, idx) => (
              <span key={crumb.id} className="inline-flex items-center gap-1.5 shrink-0">
                {idx > 0 && (
                  <ChevronRight className="w-3.5 h-3.5 text-white/30" aria-hidden="true" />
                )}
                <button
                  type="button"
                  onClick={() => jumpToCrumb(idx)}
                  className={`transition-colors cursor-pointer ${
                    idx === breadcrumbs.length - 1
                      ? 'text-[#f5f5f7] font-medium'
                      : 'text-[#9ca3af] hover:text-[#f5f5f7]'
                  }`}
                >
                  {crumb.name}
                </button>
              </span>
            ))}
          </div>

          {/* Folder listing */}
          <div className="divide-y divide-white/6 max-h-[430px] overflow-y-auto">
            {!accessToken ? (
              <div className="p-8 text-center space-y-3">
                <FolderOpen className="w-7 h-7 text-[#f2a93b]/80 mx-auto" aria-hidden="true" />
                <p className="text-sm text-[#f5f5f7] font-medium">
                  Connect Google Drive to browse folders
                </p>
                <p className="text-xs text-[#9ca3af] max-w-sm mx-auto">
                  Your Drive session needs to be reconnected before loading folders or syncing new files.
                </p>
                {onReconnectDrive && (
                  <button
                    type="button"
                    onClick={onReconnectDrive}
                    className="inline-flex items-center px-4 py-2 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Reconnect Drive
                  </button>
                )}
              </div>
            ) : isLoading ? (
              <div className="p-5 space-y-3">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-11 rounded-lg lumaire-skeleton" />
                ))}
              </div>
            ) : error ? (
              <div className="p-6 text-sm text-rose-300">
                <p>{error}</p>
              </div>
            ) : folders.length === 0 ? (
              <div className="p-10 text-center">
                <FolderOpen className="w-7 h-7 text-white/25 mx-auto mb-2.5" aria-hidden="true" />
                <p className="text-sm text-[#9ca3af]">
                  {sourceMode === 'shared-drives' && currentCrumb.id === 'shared-root' && sharedDrives.length === 0
                    ? 'No Shared Drives found for this account.'
                    : 'No subfolders inside this folder.'}
                </p>
                {currentCrumb.id !== 'root' && currentCrumb.id !== 'shared-root' && (
                  <button
                    type="button"
                    onClick={() =>
                      toggleSelectFolder({
                        id: currentCrumb.id,
                        name: currentCrumb.name,
                        driveName: currentCrumb.driveName,
                      })
                    }
                    className="mt-4 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/16 text-xs font-medium text-[#f5f5f7] cursor-pointer"
                  >
                    {selectedMap.has(currentCrumb.id)
                      ? `Unselect “${currentCrumb.name}”`
                      : `Select “${currentCrumb.name}”`}
                  </button>
                )}
              </div>
            ) : (
              folders.map((folder) => {
                const isSelected = selectedMap.has(folder.id);
                return (
                  <div
                    key={folder.id}
                    className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-white/[0.04] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => openFolder(folder)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer py-1"
                    >
                      <Folder
                        className="w-4 h-4 text-[#f2a93b]/85 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="text-sm text-[#f5f5f7] truncate">
                        {folder.name}
                      </span>
                      <ChevronRight
                        className="w-3.5 h-3.5 text-white/25 ml-auto shrink-0"
                        aria-hidden="true"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSelectFolder(folder)}
                      aria-pressed={isSelected}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors shrink-0 cursor-pointer ${
                        isSelected
                          ? 'bg-[#f2a93b] border-[#f2a93b] text-[#050505]'
                          : 'bg-transparent border-white/12 text-[#b4b7bf] hover:text-[#f5f5f7] hover:border-white/25'
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                      {isSelected ? 'Selected' : 'Select'}
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="p-5 border-t border-white/8 bg-[#0b0b0e] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-xs text-[#9ca3af] tabular-nums">
              {selectedList.length === 0
                ? 'Select at least one folder or scan all videos'
                : isAllVideosSelected
                ? 'Ready to scan all video files in Google Drive'
                : `${selectedList.length} folder${selectedList.length === 1 ? '' : 's'} selected`}
            </span>
            <button
              type="button"
              disabled={selectedList.length === 0 || isSyncing}
              onClick={() => onSaveAndSyncFolders(selectedList)}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {isSyncing ? 'Syncing…' : 'Save & Sync Library'}
            </button>
          </div>
        </section>

        {/* Right: Connected Summary & Local Settings */}
        <aside className="lg:col-span-5 space-y-6">
          {/* Selected folders summary */}
          <div className="p-5 rounded-2xl bg-[#111114] border border-white/8">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-semibold text-[#f5f5f7]">
                Active Sources
              </h2>
              {connectedFolders.length > 0 && (
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={onSyncNow}
                  className="text-xs text-[#f2a93b] hover:text-[#f5b95b] font-medium cursor-pointer disabled:opacity-50"
                >
                  Re-sync now
                </button>
              )}
            </div>

            {selectedList.length === 0 ? (
              <p className="text-sm text-[#71717a]">
                No Drive folders selected yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {selectedList.map((f) => (
                  <li
                    key={f.id}
                    className="flex items-center justify-between gap-3 py-2 border-b border-white/6 last:border-b-0"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <HardDrive className="w-4 h-4 text-[#f2a93b]/80 shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-sm text-[#f5f5f7] truncate">{f.name}</p>
                        {f.driveName && (
                          <p className="text-[11px] text-[#9ca3af] truncate">{f.driveName}</p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeConnected(f.id)}
                      aria-label={`Remove ${f.name}`}
                      className="text-[#9ca3af] hover:text-rose-400 p-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {syncSummary && (
              <div className="mt-5 pt-4 border-t border-white/8 grid grid-cols-3 gap-3 text-left">
                <div>
                  <p className="font-mono text-base font-medium text-[#f5f5f7] tabular-nums">
                    {syncSummary.totalVideos}
                  </p>
                  <p className="text-[11px] text-[#9ca3af]">Videos</p>
                </div>
                <div>
                  <p className="font-mono text-base font-medium text-[#f5f5f7] tabular-nums">
                    {formatBytes(syncSummary.totalBytes)}
                  </p>
                  <p className="text-[11px] text-[#9ca3af]">Total size</p>
                </div>
                <div>
                  <p className="font-mono text-base font-medium text-[#f5f5f7] tabular-nums">
                    {syncSummary.subtitleCount}
                  </p>
                  <p className="text-[11px] text-[#9ca3af]">Subtitles</p>
                </div>
                <p className="col-span-3 text-[11px] text-[#71717a] mt-1 tabular-nums">
                  Last synced {new Date(syncSummary.lastSyncedAt).toLocaleString()}
                </p>
              </div>
            )}
          </div>

          {/* Playback & Browser Preferences */}
          <div className="p-5 rounded-2xl bg-[#111114] border border-white/8 space-y-4">
            <h2 className="font-display text-lg font-semibold text-[#f5f5f7]">
              Playback Preferences
            </h2>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <p className="text-sm text-[#f5f5f7]">Autoplay next episode</p>
                <p className="text-xs text-[#9ca3af]">
                  Starts the next episode with a short countdown.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.autoplayNext}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, autoplayNext: e.target.checked })
                }
                className="w-4 h-4 accent-[#f2a93b]"
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <p className="text-sm text-[#f5f5f7]">Auto-load sidecar subtitles</p>
                <p className="text-xs text-[#9ca3af]">
                  Enable matching .srt or .vtt files in the same folder.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.rememberSubtitles}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    rememberSubtitles: e.target.checked,
                  })
                }
                className="w-4 h-4 accent-[#f2a93b]"
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <p className="text-sm text-[#f5f5f7]">Auto-skip intros</p>
                <p className="text-xs text-[#9ca3af]">
                  Automatically jump past verified opening credits when IntroDB or TheIntroDB matches exist.
                </p>
              </div>
              <input
                type="checkbox"
                checked={Boolean(settings.autoSkipIntro)}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    autoSkipIntro: e.target.checked,
                  })
                }
                className="w-4 h-4 accent-[#f2a93b]"
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <p className="text-sm text-[#f5f5f7]">Auto-skip recaps</p>
                <p className="text-xs text-[#9ca3af]">
                  Automatically jump past previously-on recaps when database timestamps exist.
                </p>
              </div>
              <input
                type="checkbox"
                checked={Boolean(settings.autoSkipRecap)}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    autoSkipRecap: e.target.checked,
                  })
                }
                className="w-4 h-4 accent-[#f2a93b]"
              />
            </label>

            <div className="flex items-center justify-between gap-4 pt-1">
              <span className="text-sm text-[#f5f5f7]">Default speed</span>
              <select
                value={settings.defaultSpeed}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    defaultSpeed: Number(e.target.value),
                  })
                }
                className="px-3 py-1.5 rounded-lg bg-[#050505] border border-white/12 text-xs font-mono tabular-nums text-[#f5f5f7]"
              >
                {[0.75, 1, 1.25, 1.5, 1.75, 2].map((s) => (
                  <option key={s} value={s}>
                    {s}×
                  </option>
                ))}
              </select>
            </div>

            <div className="pt-4 border-t border-white/8 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-[#f5f5f7] truncate">
                  {userName || userEmail || 'Signed in with Google'}
                </p>
                {userEmail && userName && (
                  <p className="text-[11px] text-[#9ca3af] truncate">{userEmail}</p>
                )}
                {accessToken && (
                  <div className="flex flex-wrap items-center gap-2 mt-1.5">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium ${
                        isPersistentSession
                          ? 'bg-[#f2a93b]/15 text-[#f2a93b]'
                          : 'bg-white/8 text-[#b4b7bf]'
                      }`}
                    >
                      {isPersistentSession ? '30-day persistent' : 'Temporary session'}
                    </span>
                    {offlineOAuthEnabled && !isPersistentSession && onReconnectDrive && (
                      <button
                        type="button"
                        onClick={onReconnectDrive}
                        className="text-[11px] text-[#f2a93b] hover:text-[#f5b95b] font-medium cursor-pointer"
                      >
                        Enable 30-day session
                      </button>
                    )}
                  </div>
                )}
              </div>

              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="text-xs text-[#9ca3af] hover:text-rose-400 cursor-pointer shrink-0"
                >
                  Clear history
                </button>
              ) : (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onClearHistory();
                      setConfirmClear(false);
                    }}
                    className="px-2.5 py-1 rounded bg-rose-500/20 text-rose-300 text-xs font-medium cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-2 py-1 text-xs text-[#9ca3af] hover:text-[#f5f5f7] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Cross-Device Cloud Sync & Mobile REST API */}
          <div className="p-5 rounded-2xl bg-[#111114] border border-white/8 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#f5f5f7] flex items-center gap-2">
                  <Cloud className="w-4 h-4 text-[#f2a93b]" aria-hidden="true" />
                  Cross-Device Sync
                </h2>
                <p className="text-xs text-[#9ca3af] mt-0.5">
                  {syncStatusLabel[cloudSyncStatus]}
                </p>
              </div>
              <button
                type="button"
                onClick={onCloudSyncNow}
                disabled={!cloudSyncEnabled || cloudSyncStatus === 'syncing'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 disabled:opacity-45 text-xs font-medium text-[#f5f5f7] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`w-3 h-3 ${cloudSyncStatus === 'syncing' ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Sync now
              </button>
            </div>

            <label className="flex items-center justify-between gap-4 cursor-pointer pt-1">
              <div>
                <p className="text-sm text-[#f5f5f7]">Cloud sync (Firestore)</p>
                <p className="text-xs text-[#9ca3af]">
                  Sync resume points, episodes, collections, folders, IMDb matches, and settings.
                </p>
              </div>
              <input
                type="checkbox"
                checked={cloudSyncEnabled}
                onChange={(e) => onToggleCloudSync(e.target.checked)}
                className="w-4 h-4 accent-[#f2a93b]"
              />
            </label>

            {lastCloudSyncAt && (
              <p className="text-[11px] text-[#9ca3af] tabular-nums">
                Last cloud sync {new Date(lastCloudSyncAt).toLocaleString()}
              </p>
            )}

            {cloudSyncError && (
              <p role="alert" className="text-xs text-rose-300 leading-relaxed">
                {cloudSyncError}
              </p>
            )}

            <div className="pt-3 border-t border-white/8 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm text-[#f5f5f7]">Pair Google TV</p>
                  <p className="text-xs text-[#9ca3af]">
                    Approve a 6-character sign-in code shown on Lumaire for TV.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenTvPair) {
                      onOpenTvPair();
                    } else {
                      window.location.href = '/tv';
                    }
                  }}
                  className="inline-flex items-center px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-[#f5f5f7] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Link a TV
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#9ca3af]">
                <a
                  href="https://github.com/Entervive/Lumiere/releases/download/android-latest/lumaire-android.apk"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#f2a93b] hover:text-[#f5b95b] transition-colors"
                >
                  Download Android APK
                </a>
                <a
                  href="https://github.com/Entervive/Lumiere/releases/download/android-latest/lumaire-tv.apk"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#f2a93b] hover:text-[#f5b95b] transition-colors"
                >
                  Download Google TV APK
                </a>
              </div>
            </div>

            <div className="pt-3 border-t border-white/8">
              <button
                type="button"
                onClick={() => setShowApiRef((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-medium text-[#b4b7bf] hover:text-[#f5f5f7] transition-colors cursor-pointer"
              >
                <span>Mobile &amp; external app REST API</span>
                {showApiRef ? (
                  <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
              </button>

              {showApiRef && (
                <div className="mt-3 space-y-3 text-xs">
                  <p className="text-[#9ca3af] leading-relaxed">
                    Sign in with Google on Android, iOS, or desktop to obtain a Firebase ID token,
                    then send it in <code className="font-mono text-[#f5f5f7]">Authorization: Bearer &lt;token&gt;</code>.
                  </p>

                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#050505] border border-white/10">
                    <code className="font-mono text-[11px] text-[#f2a93b] truncate">
                      {syncApiBaseUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyApiUrl()}
                      className="inline-flex items-center gap-1 text-[11px] text-[#b4b7bf] hover:text-[#f5f5f7] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedApiUrl ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#f2a93b]" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          Copy URL
                        </>
                      )}
                    </button>
                  </div>

                  <div className="space-y-1.5 font-mono text-[11px] text-[#9ca3af] pt-1">
                    <p>
                      <span className="text-[#f5f5f7]">GET</span> /snapshot?since=&lt;ms&gt;
                    </p>
                    <p>
                      <span className="text-[#f5f5f7]">PUT</span> /progress/:fileId
                    </p>
                    <p>
                      <span className="text-[#f5f5f7]">GET</span> /series-state
                    </p>
                    <p>
                      <span className="text-[#f5f5f7]">POST</span> /batch
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="px-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#9ca3af]">
            <a href="/privacy" className="hover:text-[#f5f5f7] transition-colors">
              Privacy Policy
            </a>
            <a href="/terms" className="hover:text-[#f5f5f7] transition-colors">
              Terms of Service
            </a>
          </div>
        </aside>
      </div>
    </div>
  );
}
