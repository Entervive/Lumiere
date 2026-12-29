export type PaceDimension = 'Contemplative' | 'Steady' | 'Brisk';
export type MoodDimension = 'Light' | 'Warm' | 'Atmospheric' | 'Intense';
export type ComplexityDimension = 'Relaxed' | 'Layered' | 'Dense';

export const PACE_OPTIONS: PaceDimension[] = ['Contemplative', 'Steady', 'Brisk'];
export const MOOD_OPTIONS: MoodDimension[] = ['Light', 'Warm', 'Atmospheric', 'Intense'];
export const COMPLEXITY_OPTIONS: ComplexityDimension[] = ['Relaxed', 'Layered', 'Dense'];

export interface Dimensions {
  pace?: PaceDimension;
  mood?: MoodDimension;
  complexity?: ComplexityDimension;
}

export interface SubtitleSidecar {
  id: string;
  name: string;
  language: string;
  format: 'srt' | 'vtt';
}

export interface MediaFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime: string;
  parentId: string;
  folderPath: string;
  durationMs: number;
  width: number;
  height: number;
  hasThumbnail: boolean;
  webViewLink?: string;
  subtitles: SubtitleSidecar[];
}

export interface DriveFolder {
  id: string;
  name: string;
  parentId?: string;
  driveId?: string;
  driveName?: string;
}

export interface ConnectedFolder {
  id: string;
  name: string;
  driveName?: string;
  isAllVideos?: boolean;
  selectedAt: string;
  lastSyncedAt?: string;
}

export interface WatchProgress {
  fileId: string;
  positionSec: number;
  durationSec: number;
  updatedAt: number;
  completed: boolean;
  mediaKind?: 'movie' | 'series';
  title?: string;
  itemKey?: string;
  seriesKey?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeTitle?: string;
}

export interface SeriesStateRecord {
  seriesKey: string;
  seriesTitle: string;
  lastFileId?: string;
  lastSeason?: number;
  lastEpisode?: number;
  nextFileId?: string;
  nextSeason?: number;
  nextEpisode?: number;
  completedCount: number;
  updatedAt: number;
}

export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error' | 'disabled';

export interface ItemUserMeta {
  title?: string;
  year?: number;
  overview?: string;
  directorNote?: string;
  genres?: string[];
  dimensions?: Dimensions;
  manuallyTagged?: boolean;
  updatedAt?: number;
}

export interface EpisodeArtwork {
  title?: string;
  imageUrl?: string;
  summary?: string;
}

export interface ArtworkMetadata {
  imdbId?: string;
  matchedTitle?: string;
  posterUrl?: string;
  backdropUrl?: string;
  hasWideBackdrop?: boolean;
  bannerChecked?: boolean;
  overview?: string;
  cast?: string;
  genres?: string[];
  year?: number;
  episodes?: Record<string, EpisodeArtwork>;
  manualMatch?: boolean;
  found: boolean;
  fetchedAt: number;
  updatedAt?: number;
}

export interface ImdbSearchCandidate {
  imdbId: string;
  title: string;
  year?: number;
  yearLabel?: string;
  kind: 'movie' | 'series';
  kindLabel: string;
  cast?: string;
  posterUrl?: string;
  backdropUrl?: string;
}

export interface Collection {
  id: string;
  name: string;
  description?: string;
  itemIds: string[];
  createdAt: number;
  updatedAt?: number;
  deleted?: boolean;
}

export interface ParsedMeta {
  cleanTitle: string;
  year?: number;
  resolution: '4K' | '1440p' | '1080p' | '720p' | 'SD' | '';
  tags: string[];
  isEpisode: boolean;
  isExtra?: boolean;
  isSample?: boolean;
  seriesTitle?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeTitle?: string;
}

export interface LibraryEpisode {
  id: string; // Drive file ID
  title: string;
  seasonNumber: number;
  episodeNumber: number;
  file: MediaFile;
  parsed: ParsedMeta;
  durationSec: number;
}

export interface LibrarySeason {
  seasonNumber: number;
  episodes: LibraryEpisode[];
}

export interface LibraryExtra {
  id: string;
  title: string;
  file: MediaFile;
  durationSec: number;
  resolution: string;
  seasonNumber?: number;
}

export interface LibraryMovie {
  id: string; // `movie:${file.id}`
  kind: 'movie';
  title: string;
  year?: number;
  resolution: string;
  tags: string[];
  folderPath: string;
  file: MediaFile;
  durationSec: number;
  addedAt: number;
  dimensions: Dimensions;
  genres: string[];
  overview: string;
  directorNote: string;
  inferredDimensions: boolean;
  primaryFileId: string;
}

export interface LibrarySeries {
  id: string; // `series:${slug}`
  kind: 'series';
  title: string;
  year?: number;
  resolution: string;
  tags: string[];
  folderPath: string;
  seasons: LibrarySeason[];
  extras?: LibraryExtra[];
  episodeCount: number;
  primaryFileId: string; // thumbnail representative
  addedAt: number;
  dimensions: Dimensions;
  genres: string[];
  overview: string;
  directorNote: string;
  inferredDimensions: boolean;
}

export type LibraryItem = LibraryMovie | LibrarySeries;

export interface UpNextEntry {
  key: string;
  item: LibraryItem;
  file: MediaFile;
  episode?: LibraryEpisode;
  progress?: WatchProgress;
  reason: 'resume' | 'next-episode';
  sortTime: number;
}

export type PlaybackMode = 'direct' | 'audio-remux' | 'transcode';

export interface ProbeInfo {
  videoCodec: string;
  audioCodec: string;
  container: string;
  width: number;
  height: number;
  durationSec: number;
  needsAudioTranscode: boolean;
  needsVideoTranscode: boolean;
  recommendedMode: PlaybackMode;
}

export interface SubtitleStyle {
  size: 'sm' | 'md' | 'lg' | 'xl';
  color: '#ffffff' | '#f2a93b' | '#e5e7eb' | '#93c5fd';
  bgOpacity: 'none' | 'soft' | 'solid';
  delaySec: number;
}

export interface AudioPictureSettings {
  audioBoost: number; // 1.0 to 2.5
  stereoPan: number; // -1 to 1
  brightness: number; // 0.6 to 1.5
  contrast: number; // 0.6 to 1.5
  saturation: number; // 0 to 1.8
  warmth: number; // 0 to 0.5 sepia tint
}

export interface PlayerEnhancements {
  subtitleStyle: SubtitleStyle;
  av: AudioPictureSettings;
}

export const DEFAULT_ENHANCEMENTS: PlayerEnhancements = {
  subtitleStyle: {
    size: 'md',
    color: '#ffffff',
    bgOpacity: 'soft',
    delaySec: 0,
  },
  av: {
    audioBoost: 1,
    stereoPan: 0,
    brightness: 1,
    contrast: 1,
    saturation: 1,
    warmth: 0,
  },
};

export interface SegmentRange {
  startSec: number;
  endSec: number | null;
  source: 'introdb' | 'theintrodb';
  confidence?: number;
}

export interface MediaSegments {
  imdbId: string;
  mediaType: 'movie' | 'episode';
  season?: number;
  episode?: number;
  intro?: SegmentRange;
  recap?: SegmentRange;
  outro?: SegmentRange;
  postCredits?: SegmentRange;
  sources: Array<'introdb' | 'theintrodb'>;
  found: boolean;
  fetchedAt: number;
}

export interface PlayerSettings {
  autoplayNext: boolean;
  defaultSpeed: number;
  rememberSubtitles: boolean;
  autoSkipIntro?: boolean;
  autoSkipRecap?: boolean;
}

export interface CustomPlaybackSource {
  sourceKind: 'local' | 'url';
  title: string;
  url: string;
  isHls?: boolean;
  mimeType?: string;
  localSubtitleUrl?: string;
  localSubtitleLabel?: string;
}

export interface RoomSubtitle {
  id: string;
  name: string;
  language: string;
  format: 'srt' | 'vtt';
  url?: string;
}

export interface RoomMediaInfo {
  mediaKey?: string;
  sourceKind: 'drive' | 'url';
  title: string;
  subtitleLabel?: string;
  mimeType?: string;
  durationSec: number;
  isHls?: boolean;
  hasThumbnail?: boolean;
  directStreamUrl?: string;
  audioRemuxUrl?: string;
  transcodeUrl?: string;
  probeUrl?: string;
  thumbUrl?: string;
  directUrl?: string;
  subtitles: RoomSubtitle[];
}

export interface RoomMember {
  clientId: string;
  name: string;
  color: string;
  isHost: boolean;
  joinedAt: number;
}

export interface RoomChatMessage {
  id: string;
  clientId: string;
  senderName: string;
  senderColor: string;
  text: string;
  sentAt: number;
}

export interface RoomPlaybackState {
  isPlaying: boolean;
  positionSec: number;
  playbackRate: number;
  updatedAt: number;
  updatedBy: string;
}

export interface FloatingReaction {
  id: string;
  emoji: string;
  senderName: string;
  senderColor: string;
}

export interface ActiveWatchRoom {
  roomId: string;
  hostSecret?: string;
  isHost: boolean;
  hostName: string;
  displayName: string;
  clientId: string;
}

export interface SyncSummary {
  lastSyncedAt: string;
  totalVideos: number;
  totalBytes: number;
  addedCount: number;
  removedCount: number;
  subtitleCount: number;
}

export type NavTab = 'library' | 'movies' | 'series' | 'collections' | 'folders';

export interface LibraryFilters {
  query: string;
  kind: 'all' | 'movie' | 'series';
  pace: PaceDimension | 'all';
  mood: MoodDimension | 'all';
  complexity: ComplexityDimension | 'all';
  status: 'all' | 'in-progress' | 'unwatched' | 'completed';
  resolution: 'all' | '4K' | '1080p' | '720p';
  sort: 'recent' | 'title' | 'year' | 'duration';
}

export const DEFAULT_FILTERS: LibraryFilters = {
  query: '',
  kind: 'all',
  pace: 'all',
  mood: 'all',
  complexity: 'all',
  status: 'all',
  resolution: 'all',
  sort: 'recent',
};
