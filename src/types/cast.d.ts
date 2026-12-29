declare global {
  interface Window {
    __onGCastApiAvailable?: (isAvailable: boolean) => void;
    cast?: {
      framework?: {
        CastContext: {
          getInstance(): CastContextInstance;
        };
        CastContextEventType: {
          CAST_STATE_CHANGED: string;
          SESSION_STATE_CHANGED: string;
        };
        CastState: {
          NO_DEVICES_AVAILABLE: string;
          NOT_CONNECTED: string;
          CONNECTING: string;
          CONNECTED: string;
        };
        SessionState: {
          SESSION_STARTED: string;
          SESSION_RESUMED: string;
          SESSION_ENDED: string;
        };
        RemotePlayer: new () => RemotePlayerInstance;
        RemotePlayerController: new (player: RemotePlayerInstance) => RemotePlayerControllerInstance;
        RemotePlayerEventType: {
          ANY_CHANGE: string;
          IS_CONNECTED_CHANGED: string;
          IS_PAUSED_CHANGED: string;
          CURRENT_TIME_CHANGED: string;
          DURATION_CHANGED: string;
          VOLUME_LEVEL_CHANGED: string;
          IS_MUTED_CHANGED: string;
          PLAYER_STATE_CHANGED: string;
        };
      };
    };
    chrome?: {
      cast?: {
        AutoJoinPolicy: {
          ORIGIN_SCOPED: string;
          TAB_AND_ORIGIN_SCOPED: string;
          PAGE_SCOPED: string;
        };
        media: {
          DEFAULT_MEDIA_RECEIVER_APP_ID: string;
          MediaInfo: new (contentId: string, contentType: string) => CastMediaInfo;
          GenericMediaMetadata: new () => CastGenericMediaMetadata;
          LoadRequest: new (mediaInfo: CastMediaInfo) => CastLoadRequest;
          Track: new (trackId: number, trackType: string) => CastTrack;
          TrackType: {
            TEXT: string;
          };
          TextTrackType: {
            SUBTITLES: string;
            CAPTIONS: string;
          };
          StreamType: {
            BUFFERED: string;
            LIVE: string;
          };
          EditTracksInfoRequest: new (activeTrackIds: number[]) => unknown;
          TextTrackStyle: new () => CastTextTrackStyle;
        };
        Image: new (url: string) => { url: string };
      };
    };
  }

  interface HTMLVideoElement {
    webkitShowPlaybackTargetPicker?: () => void;
    webkitCurrentPlaybackTargetIsWireless?: boolean;
  }
}

export interface CastContextInstance {
  setOptions(options: {
    receiverApplicationId: string;
    autoJoinPolicy?: string;
  }): void;
  getCastState(): string;
  getCurrentSession(): CastSessionInstance | null;
  requestSession(): Promise<void>;
  endCurrentSession(stopCasting: boolean): void;
  addEventListener(type: string, handler: (event: CastStateEvent) => void): void;
  removeEventListener(type: string, handler: (event: CastStateEvent) => void): void;
}

export interface CastStateEvent {
  castState?: string;
  sessionState?: string;
}

export interface CastSessionInstance {
  getCastDevice(): { friendlyName?: string } | null;
  getMediaSession(): CastMediaSessionInstance | null;
  loadMedia(request: CastLoadRequest): Promise<void>;
  endSession(stopCasting: boolean): void;
}

export interface CastMediaSessionInstance {
  idleReason?: string;
  editTracksInfo(
    request: unknown,
    successCallback?: () => void,
    errorCallback?: (err: unknown) => void
  ): void;
}

export interface CastMediaInfo {
  metadata?: CastGenericMediaMetadata;
  streamType?: string;
  tracks?: CastTrack[];
  textTrackStyle?: CastTextTrackStyle;
  contentId: string;
  contentType: string;
}

export interface CastGenericMediaMetadata {
  title?: string;
  subtitle?: string;
  images?: Array<{ url: string }>;
}

export interface CastLoadRequest {
  currentTime?: number;
  autoplay?: boolean;
  activeTrackIds?: number[];
}

export interface CastTrack {
  trackContentId: string;
  trackContentType: string;
  subtype: string;
  name: string;
  language: string;
}

export interface CastTextTrackStyle {
  backgroundColor?: string;
  foregroundColor?: string;
  fontScale?: number;
  windowType?: string;
  edgeType?: string;
}

export interface RemotePlayerInstance {
  isConnected: boolean;
  isPaused: boolean;
  isMuted: boolean;
  isMediaLoaded: boolean;
  currentTime: number;
  duration: number;
  volumeLevel: number;
  playerState: string;
  savedPlayerState?: { currentTime?: number; isPaused?: boolean } | null;
}

export interface RemotePlayerControllerInstance {
  playOrPause(): void;
  seek(): void;
  setVolumeLevel(): void;
  muteOrUnmute(): void;
  stop(): void;
  addEventListener(type: string, handler: () => void): void;
  removeEventListener(type: string, handler: () => void): void;
}

export {};
