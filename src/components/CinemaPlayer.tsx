import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertTriangle,
  ArrowLeft,
  Captions,
  Cast,
  ExternalLink,
  ListVideo,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Sliders,
  SkipForward,
  Sparkles,
  Tv,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ActiveWatchRoom,
  ArtworkMetadata,
  CustomPlaybackSource,
  DEFAULT_ENHANCEMENTS,
  FloatingReaction,
  LibraryEpisode,
  LibraryItem,
  MediaFile,
  MediaSegments,
  PlaybackMode,
  PlayerEnhancements,
  PlayerSettings,
  ProbeInfo,
  RoomChatMessage,
  RoomMediaInfo,
  RoomMember,
  RoomPlaybackState,
  WatchProgress,
} from '../types';
import { formatDuration, formatTimecode, getSimilarItems } from '../services/parser';
import { lookupMediaSegments } from '../services/segments';
import { closeWatchRoom, createWatchRoom, getRoomsWsUrl } from '../services/rooms';
import { isCastableNetworkUrl } from '../services/cast';
import { CastMediaDescriptor, useRemoteCast } from '../hooks/useRemoteCast';
import { WatchPartySidebar } from './WatchPartySidebar';

interface CinemaPlayerProps {
  sessionId?: string | null;
  item?: LibraryItem | null;
  file?: MediaFile | null;
  episode?: LibraryEpisode;
  imdbId?: string;
  posterUrl?: string;
  allItems?: LibraryItem[];
  artworkMap?: Record<string, ArtworkMetadata>;
  customSource?: CustomPlaybackSource | null;
  initialProgress?: WatchProgress;
  settings: PlayerSettings;
  enhancements: PlayerEnhancements;
  onUpdateEnhancements: (next: PlayerEnhancements) => void;
  hostDisplayName: string;
  initialRoom?: ActiveWatchRoom | null;
  initialRoomMedia?: RoomMediaInfo | null;
  onSaveProgress?: (fileId: string, positionSec: number, durationSec: number, completed: boolean) => void;
  onPlayEpisode?: (item: LibraryItem, ep: LibraryEpisode) => void;
  onPlayItem?: (item: LibraryItem, file: MediaFile, episode?: LibraryEpisode) => void;
  onRoomEnded?: (reason?: string) => void;
  onClose: () => void;
  onSessionExpired?: () => void;
}

interface LocalSubtitleTrack {
  id: string;
  label: string;
  url: string;
}

interface OnlineSubtitleResult {
  id: string;
  lang: string;
  languageName: string;
  fileName: string;
  url: string;
}

function appendQueryParam(url: string, key: string, value: string): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

function convertSrtToVttBlob(raw: string): string {
  const cleaned = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const vtt = cleaned.trimStart().startsWith('WEBVTT')
    ? cleaned
    : `WEBVTT\n\n${cleaned.replace(
        /(\d{2}:\d{2}:\d{2}),(\d{3})(\s*-->\s*)(\d{2}:\d{2}:\d{2}),(\d{3})/g,
        '$1.$2$3$4.$5'
      )}`;
  return URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
}

const SUB_SIZE_MAP: Record<PlayerEnhancements['subtitleStyle']['size'], string> = {
  sm: '0.95rem',
  md: '1.2rem',
  lg: '1.5rem',
  xl: '1.85rem',
};

const SUB_BG_MAP: Record<PlayerEnhancements['subtitleStyle']['bgOpacity'], string> = {
  none: 'transparent',
  soft: 'rgba(0, 0, 0, 0.62)',
  solid: 'rgba(0, 0, 0, 0.92)',
};

export function CinemaPlayer({
  sessionId = null,
  item = null,
  file = null,
  episode,
  imdbId,
  posterUrl,
  allItems = [],
  artworkMap = {},
  customSource = null,
  initialProgress,
  settings,
  enhancements,
  onUpdateEnhancements,
  hostDisplayName,
  initialRoom = null,
  initialRoomMedia = null,
  onSaveProgress,
  onPlayEpisode,
  onPlayItem,
  onRoomEnded,
  onClose,
  onSessionExpired,
}: CinemaPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const hasSeekedInitial = useRef(false);
  const hlsRef = useRef<Hls | null>(null);

  // Web Audio boost refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const panNodeRef = useRef<StereoPannerNode | null>(null);
  const audioConnectedRef = useRef(false);

  // Subtitle timing baseline storage
  const cueBaselinesRef = useRef<WeakMap<VTTCue, { start: number; end: number }>>(new WeakMap());

  // Watch Together WebSocket refs
  const wsRef = useRef<WebSocket | null>(null);
  const isRemoteUpdateRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const shouldStayConnectedRef = useRef(false);
  const lastBroadcastPosRef = useRef(0);

  // Playback state
  const [playbackMode, setPlaybackMode] = useState<PlaybackMode>('direct');
  const triedModesRef = useRef<Set<PlaybackMode>>(new Set());
  const userSelectedModeRef = useRef(false);
  const audioCheckDoneRef = useRef(false);
  const blackScreenCheckedRef = useRef(false);
  const blackScreenTimerRef = useRef<number | null>(null);
  const [transcodeStartSec, setTranscodeStartSec] = useState(0);
  const [scrubPreviewSec, setScrubPreviewSec] = useState<number | null>(null);
  const [probeInfo, setProbeInfo] = useState<ProbeInfo | null>(null);
  const [isProbing, setIsProbing] = useState(false);
  const localSubUrlsRef = useRef<string[]>([]);
  const [onlineSubs, setOnlineSubs] = useState<OnlineSubtitleResult[]>([]);
  const [onlineSubsLoading, setOnlineSubsLoading] = useState(false);
  const [onlineSubsError, setOnlineSubsError] = useState<string | null>(null);
  const [onlineSubsSearched, setOnlineSubsSearched] = useState(false);
  const [loadedOnlineSubs, setLoadedOnlineSubs] = useState<Array<{ id: string; label: string; sourceUrl: string }>>([]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [knownDuration, setKnownDuration] = useState(
    initialRoomMedia?.durationSec || (file?.durationMs ? file.durationMs / 1000 : 0)
  );
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [speed, setSpeed] = useState(settings.defaultSpeed || 1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Overlay drawers/menus
  const [openMenu, setOpenMenu] = useState<'none' | 'subs' | 'av' | 'speed' | 'mode' | 'cast'>('none');
  const [showEpisodeDrawer, setShowEpisodeDrawer] = useState(false);
  const [activeSubId, setActiveSubId] = useState<string>('off');
  const [localSubs, setLocalSubs] = useState<LocalSubtitleTrack[]>([]);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [isDraggingSub, setIsDraggingSub] = useState(false);

  // Smart skip markers (IntroDB + TheIntroDB) & end-of-movie suggestions
  const [segments, setSegments] = useState<MediaSegments | null>(null);
  const [undoSkip, setUndoSkip] = useState<{ label: string; returnSec: number } | null>(null);
  const [dismissedMovieRecs, setDismissedMovieRecs] = useState(false);
  const [movieEnded, setMovieEnded] = useState(false);
  const hasAutoSkippedIntroRef = useRef(false);
  const hasAutoSkippedRecapRef = useRef(false);
  const dismissedOutroRef = useRef(false);
  const triggeredOutroCountdownRef = useRef(false);

  // Watch Together state
  const [room, setRoom] = useState<ActiveWatchRoom | null>(initialRoom);
  const [roomMedia, setRoomMedia] = useState<RoomMediaInfo | null>(initialRoomMedia);
  const [showPartySidebar, setShowPartySidebar] = useState(Boolean(initialRoom));
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsReconnecting, setWsReconnecting] = useState(false);
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [messages, setMessages] = useState<RoomChatMessage[]>([]);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);

  const isGuestMode = Boolean(initialRoom && !file && !customSource);
  const isTranscodeMode = playbackMode !== 'direct';

  // Determine display title & subtitle
  const displayTitle = roomMedia?.title || item?.title || customSource?.title || 'Now Playing';
  const displaySubtitle =
    roomMedia?.subtitleLabel ||
    (episode
      ? `Season ${episode.seasonNumber}, Episode ${episode.episodeNumber} · ${episode.title}`
      : file?.name || (customSource?.isHls ? 'HLS Adaptive Stream' : customSource?.sourceKind === 'local' ? 'Local File' : 'Direct Stream'));

  const canShareInRoom = Boolean(
    !room && ((file && sessionId) || customSource?.sourceKind === 'url')
  );

  const supportsTranscoding = Boolean(
    (file && sessionId) || (roomMedia?.sourceKind === 'drive' && roomMedia.transcodeUrl)
  );

  // Probe URL for Drive or room-relayed Drive video
  const probeUrl = useMemo(() => {
    if (file && sessionId) {
      return `/api/drive/probe/${encodeURIComponent(sessionId)}/${encodeURIComponent(file.id)}`;
    }
    if (roomMedia?.sourceKind === 'drive' && roomMedia.probeUrl) {
      return roomMedia.probeUrl;
    }
    return null;
  }, [file, sessionId, roomMedia]);

  // Active video stream URL
  const { mediaSrc, isHlsSource } = useMemo(() => {
    if (file && sessionId) {
      if (playbackMode === 'direct') {
        return {
          mediaSrc: `/api/drive/stream/${encodeURIComponent(sessionId)}/${encodeURIComponent(file.id)}`,
          isHlsSource: false,
        };
      }
      return {
        mediaSrc: appendQueryParam(
          appendQueryParam(
            `/api/drive/transcode/${encodeURIComponent(sessionId)}/${encodeURIComponent(file.id)}`,
            'mode',
            playbackMode
          ),
          'start',
          transcodeStartSec.toFixed(1)
        ),
        isHlsSource: false,
      };
    }

    if (roomMedia) {
      if (roomMedia.sourceKind === 'drive') {
        if (playbackMode === 'direct' && roomMedia.directStreamUrl) {
          return { mediaSrc: roomMedia.directStreamUrl, isHlsSource: false };
        }
        const base =
          playbackMode === 'audio-remux' ? roomMedia.audioRemuxUrl : roomMedia.transcodeUrl;
        if (base) {
          return {
            mediaSrc: appendQueryParam(base, 'start', transcodeStartSec.toFixed(1)),
            isHlsSource: false,
          };
        }
      } else if (roomMedia.directUrl) {
        return {
          mediaSrc: roomMedia.directUrl,
          isHlsSource: Boolean(roomMedia.isHls || /\.m3u8(\?|$)/i.test(roomMedia.directUrl)),
        };
      }
    }

    if (customSource) {
      return {
        mediaSrc: customSource.url,
        isHlsSource: Boolean(customSource.isHls || /\.m3u8(\?|$)/i.test(customSource.url)),
      };
    }

    return { mediaSrc: '', isHlsSource: false };
  }, [file, sessionId, roomMedia, customSource, playbackMode, transcodeStartSec]);

  const allEpisodes = useMemo(
    () => (item && item.kind === 'series' ? item.seasons.flatMap((s) => s.episodes) : []),
    [item]
  );

  const nextEpisode = useMemo(() => {
    if (!episode || allEpisodes.length === 0) return null;
    const idx = allEpisodes.findIndex((e) => e.id === episode.id);
    if (idx >= 0 && idx + 1 < allEpisodes.length) return allEpisodes[idx + 1];
    return null;
  }, [episode, allEpisodes]);

  // Unified subtitle tracks
  const subtitleOptions = useMemo(() => {
    const tracks: LocalSubtitleTrack[] = [];
    const offsetParam = isTranscodeMode && transcodeStartSec > 0.25 ? transcodeStartSec.toFixed(2) : null;
    const withOffset = (rawUrl: string) =>
      offsetParam ? appendQueryParam(rawUrl, 'offset', offsetParam) : rawUrl;
    if (file && sessionId) {
      file.subtitles.forEach((s) => {
        tracks.push({
          id: `drive:${s.id}`,
          label: s.language,
          url: withOffset(`/api/drive/subtitle/${encodeURIComponent(sessionId)}/${encodeURIComponent(s.id)}`),
        });
      });
    } else if (roomMedia?.subtitles) {
      roomMedia.subtitles.forEach((s) => {
        if (s.url) {
          tracks.push({
            id: `room:${s.id}`,
            label: s.language,
            url: withOffset(s.url),
          });
        }
      });
    }
    loadedOnlineSubs.forEach((s) => {
      tracks.push({
        id: s.id,
        label: s.label,
        url: withOffset(`/api/subtitles/fetch?url=${encodeURIComponent(s.sourceUrl)}`),
      });
    });
    if (customSource?.localSubtitleUrl) {
      tracks.push({
        id: 'custom:local',
        label: customSource.localSubtitleLabel || 'Subtitles',
        url: customSource.localSubtitleUrl,
      });
    }
    return [...tracks, ...localSubs];
  }, [file, sessionId, roomMedia, customSource, localSubs, loadedOnlineSubs, isTranscodeMode, transcodeStartSec]);

  // Build Chromecast/AirPlay media descriptor for active playback item
  const resolvedPosterUrl = posterUrl || roomMedia?.thumbUrl || undefined;
  const castDescriptor = useMemo<CastMediaDescriptor>(() => {
    if (file && sessionId) {
      return {
        title: displayTitle,
        subtitle: displaySubtitle,
        posterUrl: resolvedPosterUrl,
        mimeType: file.mimeType,
        isHls: false,
        isCastable: true,
        tokenPayload: {
          sessionId,
          fileId: file.id,
          title: displayTitle,
          subtitleLabel: displaySubtitle,
          mimeType: file.mimeType,
          hasThumbnail: Boolean(file.hasThumbnail),
          subtitles: file.subtitles.map((s) => ({
            id: s.id,
            name: s.name,
            language: s.language,
            format: s.format,
          })),
        },
      };
    }

    if (roomMedia && room) {
      if (roomMedia.sourceKind === 'drive') {
        return {
          title: displayTitle,
          subtitle: displaySubtitle,
          posterUrl: resolvedPosterUrl,
          mimeType: roomMedia.mimeType,
          isHls: false,
          isCastable: true,
          tokenPayload: {
            roomId: room.roomId,
            title: displayTitle,
            subtitleLabel: displaySubtitle,
            mimeType: roomMedia.mimeType,
            hasThumbnail: Boolean(roomMedia.hasThumbnail),
          },
        };
      }
      if (roomMedia.directUrl && isCastableNetworkUrl(roomMedia.directUrl)) {
        return {
          title: displayTitle,
          subtitle: displaySubtitle,
          posterUrl: resolvedPosterUrl,
          mimeType: roomMedia.mimeType,
          isHls: Boolean(roomMedia.isHls || /\.m3u8(\?|$)/i.test(roomMedia.directUrl)),
          isCastable: true,
          directUrl: roomMedia.directUrl,
        };
      }
    }

    if (customSource) {
      if (customSource.sourceKind === 'local') {
        return {
          title: displayTitle,
          subtitle: displaySubtitle,
          isCastable: false,
          unsupportedReason: 'Local device files cannot be sent directly to a TV. Use Google Drive or a stream URL to cast.',
        };
      }
      if (isCastableNetworkUrl(customSource.url)) {
        return {
          title: displayTitle,
          subtitle: displaySubtitle,
          posterUrl: resolvedPosterUrl,
          isHls: Boolean(customSource.isHls || /\.m3u8(\?|$)/i.test(customSource.url)),
          isCastable: true,
          directUrl: customSource.url,
        };
      }
    }

    return {
      title: displayTitle,
      subtitle: displaySubtitle,
      isCastable: false,
      unsupportedReason: 'This video source is not available for TV casting.',
    };
  }, [file, sessionId, roomMedia, room, customSource, resolvedPosterUrl, displayTitle, displaySubtitle]);

  const remoteCast = useRemoteCast({
    videoRef,
    descriptor: castDescriptor,
    activeSubId,
    onRemoteEnded: () => {
      if (file && onSaveProgress && knownDuration > 0) {
        onSaveProgress(file.id, knownDuration, knownDuration, true);
      }
      if (nextEpisode && settings.autoplayNext) {
        setNextCountdown(10);
      }
    },
    onDisconnectResume: (posSec) => {
      const video = videoRef.current;
      if (video && posSec > 0) {
        if (isTranscodeMode) {
          setTranscodeStartSec(posSec);
          setCurrentTime(0);
        } else {
          video.currentTime = Math.min(posSec, Math.max(0, (video.duration || knownDuration || posSec)));
          setCurrentTime(posSec);
        }
      }
    },
  });

  // Pause local <video> element whenever Chromecast takes over to prevent double audio
  useEffect(() => {
    if (remoteCast.castConnected && videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
  }, [remoteCast.castConnected]);

  // If user switches episodes while casting to Chromecast, automatically load the new episode on TV
  const prevCastFileIdRef = useRef<string | undefined>(file?.id);
  useEffect(() => {
    if (
      remoteCast.castConnected &&
      file?.id &&
      prevCastFileIdRef.current &&
      prevCastFileIdRef.current !== file.id
    ) {
      const resumeStart =
        initialProgress && initialProgress.positionSec >= 10 && !initialProgress.completed
          ? initialProgress.positionSec
          : 0;
      void remoteCast.startChromecast(resumeStart, remoteCast.castMode || 'direct');
    }
    prevCastFileIdRef.current = file?.id;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.id, remoteCast.castConnected]);

  // Reset state when switching Drive file / episode / Watch Together media
  useEffect(() => {
    hasSeekedInitial.current = false;
    triedModesRef.current.clear();
    userSelectedModeRef.current = false;
    audioCheckDoneRef.current = false;
    blackScreenCheckedRef.current = false;
    if (blackScreenTimerRef.current) {
      window.clearTimeout(blackScreenTimerRef.current);
      blackScreenTimerRef.current = null;
    }
    setErrorMsg(null);
    setIsBuffering(true);
    setTranscodeStartSec(0);
    setScrubPreviewSec(null);
    setCurrentTime(0);
    setNextCountdown(null);
    setShowEpisodeDrawer(false);
    setProbeInfo(null);
    setPlaybackMode('direct');
    setOnlineSubs([]);
    setOnlineSubsError(null);
    setOnlineSubsSearched(false);
    setLoadedOnlineSubs([]);

    const dur = file?.durationMs
      ? file.durationMs / 1000
      : roomMedia?.durationSec || 0;
    setKnownDuration(dur);

    let abortController: AbortController | null = null;
    let probeDone = false;

    // Probe all Drive-backed videos (including MP4/MOV which can contain HEVC/10-bit/AC3)
    if (probeUrl) {
      abortController = new AbortController();
      setIsProbing(true);
      fetch(probeUrl, { signal: abortController.signal })
        .then((r) => {
          if (r.status === 401 && onSessionExpired) {
            onSessionExpired();
            return null;
          }
          return r.ok ? r.json() : null;
        })
        .then((info: ProbeInfo | null) => {
          if (abortController?.signal.aborted || !info) return;
          setProbeInfo(info);
          if (info.durationSec > 0) setKnownDuration(info.durationSec);
          if (info.recommendedMode !== 'direct') {
            const startPos =
              initialProgress && initialProgress.positionSec >= 10 && !initialProgress.completed
                ? initialProgress.positionSec
                : 0;
            setTranscodeStartSec(startPos);
            setPlaybackMode(info.recommendedMode);
          }
        })
        .catch(() => {})
        .finally(() => {
          probeDone = true;
          if (!abortController?.signal.aborted) setIsProbing(false);
        });
    } else {
      setIsProbing(false);
    }

    if (customSource?.localSubtitleUrl) {
      setActiveSubId('custom:local');
    } else if (settings.rememberSubtitles && file?.subtitles.length) {
      setActiveSubId(`drive:${file.subtitles[0].id}`);
    } else if (settings.rememberSubtitles && roomMedia?.subtitles.length) {
      setActiveSubId(`room:${roomMedia.subtitles[0].id}`);
    } else {
      setActiveSubId('off');
    }

    // If host changes episode while inside a Watch Together room, sync the room!
    if (room?.isHost && room.hostSecret && file && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'playback:change-media',
          hostSecret: room.hostSecret,
          media: {
            sourceKind: 'drive',
            title: item?.title || file.name,
            subtitleLabel: episode
              ? `S${String(episode.seasonNumber).padStart(2, '0')}E${String(episode.episodeNumber).padStart(2, '0')} · ${episode.title}`
              : file.name,
            fileId: file.id,
            mimeType: file.mimeType,
            durationSec: file.durationMs > 0 ? file.durationMs / 1000 : 0,
            hasThumbnail: file.hasThumbnail,
            subtitles: file.subtitles,
          },
        })
      );
    }

    return () => {
      if (abortController && !probeDone) {
        abortController.abort();
      }
      if (blackScreenTimerRef.current) {
        window.clearTimeout(blackScreenTimerRef.current);
        blackScreenTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.id, customSource?.url, probeUrl, roomMedia?.mediaKey]);

  // Attach HLS.js for .m3u8 streams (defer until initial codec probe finishes to avoid wasted direct download)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !mediaSrc || isProbing) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (isHlsSource) {
      if (Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true });
        hlsRef.current = hls;
        hls.loadSource(mediaSrc);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          setIsBuffering(false);
          video.play().catch(() => {});
        });
        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data.fatal) {
            setIsBuffering(false);
            setErrorMsg('Unable to load this HLS stream. Verify the URL allows browser playback.');
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = mediaSrc;
      } else {
        setErrorMsg('HLS streams are not supported in this browser.');
      }
    } else {
      video.src = mediaSrc;
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [mediaSrc, isHlsSource, isProbing]);

  // Web Audio boost & stereo balance setup
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const { audioBoost, stereoPan } = enhancements.av;
    const needsGraph = audioBoost > 1.01 || Math.abs(stereoPan) > 0.02 || audioConnectedRef.current;
    if (!needsGraph) return;

    try {
      if (!audioCtxRef.current) {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        audioCtxRef.current = new Ctx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      if (!audioConnectedRef.current) {
        const source = ctx.createMediaElementSource(video);
        const panner = ctx.createStereoPanner();
        const gain = ctx.createGain();
        source.connect(panner);
        panner.connect(gain);
        gain.connect(ctx.destination);
        panNodeRef.current = panner;
        gainNodeRef.current = gain;
        audioConnectedRef.current = true;
      }
      if (gainNodeRef.current) gainNodeRef.current.gain.value = audioBoost;
      if (panNodeRef.current) panNodeRef.current.pan.value = stereoPan;
    } catch {
      // Ignore if external stream lacks CORS headers for Web Audio analysis
    }
  }, [enhancements.av.audioBoost, enhancements.av.stereoPan]);

  // Cleanup local subtitle blobs and AudioContext on unmount
  useEffect(() => {
    return () => {
      localSubUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      localSubUrlsRef.current = [];
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  // Apply subtitle track selection AND live cue timing offset
  const applySubtitleTiming = useCallback((delaySec: number) => {
    const video = videoRef.current;
    if (!video) return;
    for (let i = 0; i < video.textTracks.length; i += 1) {
      const track = video.textTracks[i];
      const trackId = (track as TextTrack & { id?: string }).id || '';
      const matched = trackId ? trackId === activeSubId : track.label === activeSubId;
      track.mode = matched ? 'showing' : 'disabled';
      const isLocalBlob =
        (trackId || track.label).startsWith('local:') ||
        (trackId || track.label) === 'custom:local';
      const effectiveDelay = isLocalBlob && isTranscodeMode ? delaySec - transcodeStartSec : delaySec;
      const cues = track.cues;
      if (!cues) continue;
      for (let j = 0; j < cues.length; j += 1) {
        const cue = cues[j] as VTTCue;
        if (typeof cue.startTime !== 'number' || typeof cue.endTime !== 'number') continue;
        let base = cueBaselinesRef.current.get(cue);
        if (!base) {
          base = { start: cue.startTime, end: cue.endTime };
          cueBaselinesRef.current.set(cue, base);
        }
        const nextStart = Math.max(0, base.start + effectiveDelay);
        const nextEnd = Math.max(nextStart + 0.1, base.end + effectiveDelay);
        if (Math.abs(cue.startTime - nextStart) > 0.01) cue.startTime = nextStart;
        if (Math.abs(cue.endTime - nextEnd) > 0.01) cue.endTime = nextEnd;
      }
    }
  }, [activeSubId, isTranscodeMode, transcodeStartSec]);

  useEffect(() => {
    applySubtitleTiming(enhancements.subtitleStyle.delaySec);
    const t = window.setInterval(() => {
      if (activeSubId !== 'off') applySubtitleTiming(enhancements.subtitleStyle.delaySec);
    }, 1000);
    return () => window.clearInterval(t);
  }, [activeSubId, enhancements.subtitleStyle.delaySec, subtitleOptions, applySubtitleTiming]);

  // Apply playback rate
  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed]);

  const castStateRef = useRef({
    connected: remoteCast.castConnected,
    time: remoteCast.remoteTime,
    duration: remoteCast.remoteDuration,
  });
  castStateRef.current = {
    connected: remoteCast.castConnected,
    time: remoteCast.remoteTime,
    duration: remoteCast.remoteDuration,
  };

  // Save watch progress locally for Drive files (supports both local video and Chromecast TV playback)
  useEffect(() => {
    if (!file || !onSaveProgress) return;
    const persist = () => {
      const video = videoRef.current;
      const cs = castStateRef.current;
      const effPos = cs.connected
        ? cs.time
        : video
        ? isTranscodeMode
          ? transcodeStartSec + video.currentTime
          : video.currentTime
        : 0;
      const effDur =
        cs.connected && cs.duration > 0
          ? cs.duration
          : knownDuration > 0
          ? knownDuration
          : video && Number.isFinite(video.duration)
          ? video.duration
          : 0;
      if (effPos >= 3 && effDur > 0) {
        onSaveProgress(file.id, effPos, effDur, effPos / effDur >= 0.92);
      }
    };
    const interval = window.setInterval(persist, 5000);
    return () => {
      window.clearInterval(interval);
      persist();
    };
  }, [file, onSaveProgress, isTranscodeMode, transcodeStartSec, knownDuration]);

  // Autoplay next episode countdown
  useEffect(() => {
    if (nextCountdown === null || !nextEpisode || !item || !onPlayEpisode) return;
    if (nextCountdown <= 0) {
      onPlayEpisode(item, nextEpisode);
      return;
    }
    const timer = window.setTimeout(() => setNextCountdown((v) => (v !== null ? v - 1 : null)), 1000);
    return () => window.clearTimeout(timer);
  }, [nextCountdown, nextEpisode, item, onPlayEpisode]);

  // Fetch verified skip markers (IntroDB + TheIntroDB) when IMDb ID is known
  const segmentLookupKey = `${imdbId || ''}:${item?.kind || ''}:${file?.id || ''}:${episode?.seasonNumber || 0}:${episode?.episodeNumber || 0}`;
  useEffect(() => {
    setSegments(null);
    setUndoSkip(null);
    setDismissedMovieRecs(false);
    setMovieEnded(false);
    setNextCountdown(null);
    hasAutoSkippedIntroRef.current = false;
    hasAutoSkippedRecapRef.current = false;
    dismissedOutroRef.current = false;
    triggeredOutroCountdownRef.current = false;

    if (!imdbId || !item || !file || isGuestMode) return;
    const isMovie = item.kind === 'movie';
    if (!isMovie && (!episode || episode.seasonNumber < 1 || episode.episodeNumber < 1)) return;

    const controller = new AbortController();
    void lookupMediaSegments({
      imdbId,
      isMovie,
      season: isMovie ? undefined : episode?.seasonNumber,
      episode: isMovie ? undefined : episode?.episodeNumber,
      signal: controller.signal,
    }).then((res) => {
      if (!controller.signal.aborted && res?.found) {
        setSegments(res);
      }
    });

    return () => controller.abort();
  }, [segmentLookupKey, imdbId, item, file, episode, isGuestMode]);

  // Auto-dismiss Undo Skip toast after 5 seconds
  useEffect(() => {
    if (!undoSkip) return;
    const t = window.setTimeout(() => setUndoSkip(null), 5000);
    return () => window.clearTimeout(t);
  }, [undoSkip]);

  // ===== Watch Together WebSocket lifecycle =====
  const emitPlaybackState = useCallback(
    (playing: boolean, posSec: number, rate = speed) => {
      if (!room || isRemoteUpdateRef.current) return;
      if (wsRef.current?.readyState !== WebSocket.OPEN) return;
      lastBroadcastPosRef.current = posSec;
      wsRef.current.send(
        JSON.stringify({
          type: 'playback:update',
          isPlaying: playing,
          positionSec: Math.max(0, posSec),
          playbackRate: rate,
        })
      );
    },
    [room, speed]
  );

  const applyRemotePlayback = useCallback((pb: RoomPlaybackState, serverNow?: number) => {
    const video = videoRef.current;
    if (!video) return;
    const elapsed = serverNow ? Math.max(0, (serverNow - pb.updatedAt) / 1000) : 0;
    const targetPos = pb.isPlaying ? pb.positionSec + elapsed * pb.playbackRate : pb.positionSec;

    isRemoteUpdateRef.current = true;
    try {
      setSpeed(pb.playbackRate);
      video.playbackRate = pb.playbackRate;

      const curPos = isTranscodeMode ? transcodeStartSec + video.currentTime : video.currentTime;
      if (Math.abs(curPos - targetPos) > 1.6) {
        if (isTranscodeMode) {
          setTranscodeStartSec(targetPos);
        } else {
          video.currentTime = targetPos;
        }
        setCurrentTime(targetPos);
      }

      if (pb.isPlaying && video.paused) {
        video.play().catch(() => {});
      } else if (!pb.isPlaying && !video.paused) {
        video.pause();
      }
    } finally {
      window.setTimeout(() => {
        isRemoteUpdateRef.current = false;
      }, 450);
    }
  }, [isTranscodeMode, transcodeStartSec]);

  const applyRemotePlaybackRef = useRef(applyRemotePlayback);
  applyRemotePlaybackRef.current = applyRemotePlayback;

  useEffect(() => {
    if (!room) {
      shouldStayConnectedRef.current = false;
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    shouldStayConnectedRef.current = true;

    const connect = (isReconnect = false) => {
      if (!shouldStayConnectedRef.current) return;
      if (isReconnect) setWsReconnecting(true);
      const ws = new WebSocket(getRoomsWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        setWsReconnecting(false);
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomId: room.roomId,
            clientId: room.clientId,
            name: room.displayName,
            hostSecret: room.hostSecret,
          })
        );
      };

      ws.onmessage = (evt) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(evt.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.type === 'room:init') {
          setMembers((msg.members as RoomMember[]) || []);
          setMessages((msg.messages as RoomChatMessage[]) || []);
          if (isGuestMode && msg.media) {
            const rm = msg.media as RoomMediaInfo;
            setRoomMedia(rm);
            if (rm.durationSec > 0) setKnownDuration(rm.durationSec);
          }
          if (msg.playback) {
            applyRemotePlaybackRef.current(msg.playback as RoomPlaybackState, msg.serverNow as number | undefined);
          }
        } else if (msg.type === 'room:presence') {
          setMembers((msg.members as RoomMember[]) || []);
        } else if (msg.type === 'playback:update' && msg.playback) {
          applyRemotePlaybackRef.current(msg.playback as RoomPlaybackState, msg.serverNow as number | undefined);
        } else if (msg.type === 'playback:change-media') {
          if (isGuestMode && msg.media) {
            const rm = msg.media as RoomMediaInfo;
            setRoomMedia(rm);
            setTranscodeStartSec(0);
            setPlaybackMode('direct');
            setCurrentTime(0);
            if (rm.durationSec > 0) setKnownDuration(rm.durationSec);
          }
          if (msg.playback) {
            applyRemotePlaybackRef.current(msg.playback as RoomPlaybackState, msg.serverNow as number | undefined);
          }
        } else if (msg.type === 'chat:message' && msg.message) {
          const incoming = msg.message as RoomChatMessage;
          setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
        } else if (msg.type === 'reaction:burst' && msg.reaction) {
          const rx = msg.reaction as FloatingReaction;
          setReactions((prev) => [...prev.slice(-14), rx]);
          window.setTimeout(() => {
            setReactions((prev) => prev.filter((itemRx) => itemRx.id !== rx.id));
          }, 2900);
        } else if (msg.type === 'room:closed' || msg.type === 'room:error') {
          shouldStayConnectedRef.current = false;
          setRoom(null);
          setWsConnected(false);
          const reason = String(msg.reason || msg.message || 'Watch Together room ended.');
          if (isGuestMode) {
            onRoomEnded?.(reason);
          } else {
            onRoomEnded?.(reason);
          }
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (shouldStayConnectedRef.current) {
          setWsReconnecting(true);
          reconnectTimerRef.current = window.setTimeout(() => connect(true), 2000);
        }
      };
    };

    connect(false);

    return () => {
      shouldStayConnectedRef.current = false;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.roomId]);

  const handleStartWatchTogether = async () => {
    if (room) {
      setShowPartySidebar((v) => !v);
      return;
    }
    if (!canShareInRoom) return;
    setIsCreatingRoom(true);
    try {
      const clientId =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `host-${Date.now()}`;

      const payload = file && sessionId
        ? {
            hostName: hostDisplayName || 'Host',
            hostSessionId: sessionId,
            initialPositionSec: isTranscodeMode ? transcodeStartSec + currentTime : currentTime,
            isPlaying,
            media: {
              sourceKind: 'drive' as const,
              title: item?.title || file.name,
              subtitleLabel: episode
                ? `S${String(episode.seasonNumber).padStart(2, '0')}E${String(episode.episodeNumber).padStart(2, '0')} · ${episode.title}`
                : file.name,
              fileId: file.id,
              mimeType: file.mimeType,
              durationSec: knownDuration,
              hasThumbnail: file.hasThumbnail,
              subtitles: file.subtitles,
            },
          }
        : {
            hostName: hostDisplayName || 'Host',
            initialPositionSec: currentTime,
            isPlaying,
            media: {
              sourceKind: 'url' as const,
              title: customSource!.title,
              directUrl: customSource!.url,
              isHls: customSource!.isHls,
              durationSec: knownDuration,
            },
          };

      const created = await createWatchRoom(payload);
      setRoomMedia(created.media);
      setRoom({
        roomId: created.roomId,
        hostSecret: created.hostSecret,
        isHost: true,
        hostName: created.hostName,
        displayName: created.hostName,
        clientId,
      });
      setShowPartySidebar(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not start Watch Together.');
    } finally {
      setIsCreatingRoom(false);
    }
  };

  const handleLeaveOrEndRoom = async () => {
    const active = room;
    shouldStayConnectedRef.current = false;
    wsRef.current?.close();
    wsRef.current = null;
    setRoom(null);
    setShowPartySidebar(false);
    if (active?.isHost && active.hostSecret) {
      await closeWatchRoom(active.roomId, active.hostSecret);
    }
    if (isGuestMode) {
      onRoomEnded?.();
      onClose();
    }
  };

  const sendChatMessage = (text: string) => {
    if (wsRef.current?.readyState !== WebSocket.OPEN) return;
    const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `m-${Date.now()}`;
    wsRef.current.send(JSON.stringify({ type: 'chat:send', id, text }));
  };

  const sendReaction = (emoji: string) => {
    if (wsRef.current?.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'reaction:send', emoji }));
  };

  const handleExitPlayer = useCallback(() => {
    if (room?.isHost && room.hostSecret) {
      void closeWatchRoom(room.roomId, room.hostSecret);
    }
    onClose();
  }, [room, onClose]);

  // Switch between Direct / Audio Remux / Compatibility Transcode
  const switchPlaybackMode = async (nextMode: PlaybackMode) => {
    userSelectedModeRef.current = true;
    const curPos = isTranscodeMode ? transcodeStartSec + (videoRef.current?.currentTime || 0) : (videoRef.current?.currentTime || currentTime);
    setOpenMenu('none');
    setErrorMsg(null);
    setIsBuffering(true);
    if (nextMode === 'direct') {
      setTranscodeStartSec(0);
      setPlaybackMode('direct');
      window.setTimeout(() => {
        if (videoRef.current && curPos > 0) {
          videoRef.current.currentTime = curPos;
        }
      }, 250);
    } else {
      setTranscodeStartSec(curPos);
      setPlaybackMode(nextMode);
    }
  };

  const handleRunProbe = async () => {
    if (!probeUrl) return;
    setIsProbing(true);
    try {
      const r = await fetch(probeUrl);
      if (r.ok) {
        const info = (await r.json()) as ProbeInfo;
        setProbeInfo(info);
        if (info.durationSec > 0) setKnownDuration(info.durationSec);
      }
    } finally {
      setIsProbing(false);
    }
  };

  // Controls auto-hide
  const revealControls = () => {
    setShowControls(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (isPlaying && openMenu === 'none' && !showEpisodeDrawer) {
      hideTimerRef.current = window.setTimeout(() => setShowControls(false), 3000);
    }
  };

  useEffect(() => {
    if (!isPlaying || openMenu !== 'none' || showEpisodeDrawer) {
      setShowControls(true);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    } else {
      revealControls();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, openMenu, showEpisodeDrawer]);

  const togglePlay = () => {
    if (remoteCast.castConnected) {
      remoteCast.castTogglePlay();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  };

  const seekToTime = (targetSec: number) => {
    const dur = remoteCast.castConnected
      ? remoteCast.remoteDuration || knownDuration || 86400
      : knownDuration || 86400;
    const clamped = Math.min(dur, Math.max(0, targetSec));
    if (remoteCast.castConnected) {
      void remoteCast.castSeekTo(clamped);
      emitPlaybackState(!remoteCast.remoteIsPaused, clamped);
      revealControls();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (isTranscodeMode) {
      setTranscodeStartSec(clamped);
      setCurrentTime(0);
      setIsBuffering(true);
    } else {
      video.currentTime = clamped;
      setCurrentTime(clamped);
    }
    emitPlaybackState(isPlaying, clamped);
    revealControls();
  };

  const seekBy = (delta: number) => {
    const cur = remoteCast.castConnected
      ? remoteCast.remoteTime
      : isTranscodeMode
      ? transcodeStartSec + currentTime
      : currentTime;
    seekToTime(cur + delta);
  };

  const toggleMute = () => {
    if (remoteCast.castConnected) {
      remoteCast.castToggleMute();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    const next = !isMuted;
    setIsMuted(next);
    video.muted = next;
  };

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) await el.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      // ignore
    }
  };

  const togglePiP = async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Lock body scroll once for player lifetime
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  const keyHandlersRef = useRef({
    togglePlay: () => {},
    seekBy: (_d: number) => {},
    toggleMute: () => {},
    toggleFullscreen: () => {},
    handleExitPlayer: () => {},
    triggerSkip: () => {},
    openMenu,
    showEpisodeDrawer,
    volume,
    castConnected: remoteCast.castConnected,
    remoteVolume: remoteCast.remoteVolume,
    castSetVolume: remoteCast.castSetVolume,
  });

  // Keyboard shortcuts (bound once via refs)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      const kh = keyHandlersRef.current;
      switch (e.key.toLowerCase()) {
        case ' ':
        case 'k':
          e.preventDefault();
          kh.togglePlay();
          break;
        case 'arrowleft':
          e.preventDefault();
          kh.seekBy(-10);
          break;
        case 'arrowright':
          e.preventDefault();
          kh.seekBy(10);
          break;
        case 'arrowup':
          e.preventDefault();
          if (kh.castConnected) {
            kh.castSetVolume(Math.min(1, kh.remoteVolume + 0.1));
          } else if (videoRef.current) {
            const v = Math.min(1, kh.volume + 0.1);
            setVolume(v);
            setIsMuted(false);
            videoRef.current.volume = v;
            videoRef.current.muted = false;
          }
          break;
        case 'arrowdown':
          e.preventDefault();
          if (kh.castConnected) {
            kh.castSetVolume(Math.max(0, kh.remoteVolume - 0.1));
          } else if (videoRef.current) {
            const v = Math.max(0, kh.volume - 0.1);
            setVolume(v);
            videoRef.current.volume = v;
          }
          break;
        case 'm':
          kh.toggleMute();
          break;
        case 'f':
          kh.toggleFullscreen();
          break;
        case 's':
          kh.triggerSkip();
          break;
        case 'escape':
          if (kh.openMenu !== 'none' || kh.showEpisodeDrawer) {
            setOpenMenu('none');
            setShowEpisodeDrawer(false);
          } else {
            kh.handleExitPlayer();
          }
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const handleVideoError = async () => {
    setIsBuffering(false);
    // Auto-cycle through untried playback modes for Drive files
    if (supportsTranscoding) {
      if (file && sessionId) {
        try {
          const check = await fetch('/api/drive/media-session/current', { credentials: 'same-origin' });
          if (check.status === 401 && onSessionExpired) {
            onSessionExpired();
            return;
          }
        } catch {
          // ignore transient network check error
        }
      }
      triedModesRef.current.add(playbackMode);
      const nextMode = (['direct', 'audio-remux', 'transcode'] as PlaybackMode[]).find(
        (m) => m !== playbackMode && !triedModesRef.current.has(m)
      );
      if (nextMode) {
        triedModesRef.current.add(nextMode);
        const curPos = isTranscodeMode
          ? transcodeStartSec + (videoRef.current?.currentTime || 0)
          : videoRef.current?.currentTime || 0;
        const resumePos =
          curPos > 1
            ? curPos
            : initialProgress && initialProgress.positionSec >= 10 && !initialProgress.completed
            ? initialProgress.positionSec
            : 0;
        setTranscodeStartSec(nextMode === 'direct' ? 0 : resumePos);
        setPlaybackMode(nextMode);
        return;
      }
    }

    setErrorMsg(
      supportsTranscoding
        ? 'Could not decode this file in Compatibility Mode. You can open it directly in Google Drive’s player.'
        : 'Unable to play this video source in the browser. It may be blocked by CORS or use an unsupported codec.'
    );
  };

  const attachSubtitleFile = async (picked: File) => {
    const text = await picked.text();
    const url = convertSrtToVttBlob(text);
    localSubUrlsRef.current.push(url);
    const id = `local:${Date.now()}`;
    setLocalSubs((prev) => [...prev, { id, label: picked.name.replace(/\.(srt|vtt)$/i, ''), url }]);
    setActiveSubId(id);
    setOpenMenu('none');
  };

  const handleSearchOnlineSubtitles = async () => {
    if (!imdbId || onlineSubsLoading) return;
    setOnlineSubsLoading(true);
    setOnlineSubsError(null);
    setOnlineSubsSearched(true);
    try {
      const params = new URLSearchParams({
        imdbId,
        kind: item?.kind === 'series' ? 'series' : 'movie',
      });
      if (item?.kind === 'series' && episode) {
        params.set('season', String(episode.seasonNumber));
        params.set('episode', String(episode.episodeNumber));
      }
      const res = await fetch(`/api/subtitles/search?${params.toString()}`);
      const data = (await res.json().catch(() => ({}))) as { results?: OnlineSubtitleResult[]; error?: string };
      if (!res.ok) {
        setOnlineSubs([]);
        setOnlineSubsError(data.error || 'Could not search online subtitles.');
        return;
      }
      setOnlineSubs(Array.isArray(data.results) ? data.results : []);
    } catch {
      setOnlineSubs([]);
      setOnlineSubsError('Unable to reach online subtitle search.');
    } finally {
      setOnlineSubsLoading(false);
    }
  };

  const handleSelectOnlineSubtitle = (sub: OnlineSubtitleResult) => {
    const id = `online:${sub.id}`;
    setLoadedOnlineSubs((prev) =>
      prev.some((s) => s.id === id)
        ? prev
        : [...prev, { id, label: `${sub.languageName} (Online)`, sourceUrl: sub.url }]
    );
    setActiveSubId(id);
  };

  const effectivePlaying = remoteCast.castConnected ? !remoteCast.remoteIsPaused : isPlaying;
  const effectiveMuted = remoteCast.castConnected ? remoteCast.remoteMuted : isMuted;
  const effectiveVolume = remoteCast.castConnected ? remoteCast.remoteVolume : volume;
  const effectiveTime = remoteCast.castConnected
    ? remoteCast.remoteTime
    : isTranscodeMode
    ? transcodeStartSec + currentTime
    : currentTime;
  const effectiveDuration =
    remoteCast.castConnected && remoteCast.castMode === 'direct' && remoteCast.remoteDuration > 0
      ? remoteCast.remoteDuration
      : knownDuration > 0
      ? knownDuration
      : Math.max(effectiveTime, 0);
  const progressPct = effectiveDuration > 0 ? Math.min(100, (effectiveTime / effectiveDuration) * 100) : 0;
  const bufferedPct =
    !remoteCast.castConnected && !isTranscodeMode && effectiveDuration > 0
      ? Math.min(100, (bufferedEnd / effectiveDuration) * 100)
      : 0;

  // Derive active verified skip prompt (strictly database-backed via IntroDB / TheIntroDB)
  const activeSkipPrompt = useMemo(() => {
    if (!segments || isGuestMode) return null;
    const t = effectiveTime;
    const dur = effectiveDuration;

    if (segments.recap) {
      const end = segments.recap.endSec ?? (dur > 0 ? dur : null);
      if (end !== null && t >= segments.recap.startSec && t < end - 1) {
        return {
          kind: 'recap' as const,
          label: 'Skip Recap',
          endSec: end,
          source: segments.recap.source,
        };
      }
    }

    if (segments.intro) {
      const end = segments.intro.endSec ?? (dur > 0 ? dur : null);
      if (end !== null && t >= segments.intro.startSec && t < end - 1) {
        return {
          kind: 'intro' as const,
          label: 'Skip Intro',
          endSec: end,
          source: segments.intro.source,
        };
      }
    }

    return null;
  }, [segments, isGuestMode, effectiveTime, effectiveDuration]);

  const inOutroWindow = useMemo(() => {
    if (!segments?.outro || isGuestMode) return false;
    const t = effectiveTime;
    const end = segments.outro.endSec ?? (effectiveDuration > 0 ? effectiveDuration : Infinity);
    return t >= segments.outro.startSec && t < end;
  }, [segments, isGuestMode, effectiveTime, effectiveDuration]);

  const postCreditsTargetSec = useMemo(() => {
    if (!segments?.postCredits || !inOutroWindow) return null;
    return effectiveTime < segments.postCredits.startSec - 1
      ? segments.postCredits.startSec
      : null;
  }, [segments, inOutroWindow, effectiveTime]);

  const similarMovies = useMemo(() => {
    if (!item || item.kind !== 'movie' || allItems.length <= 1) return [];
    const moviesOnly = allItems.filter((it) => it.kind === 'movie' && it.id !== item.id);
    const matches = getSimilarItems(item, moviesOnly, 3);
    if (matches.length >= 3) return matches;
    // Pad up to 3 from user's own movie library if fewer than 3 shared dimensions/genres
    const usedIds = new Set(matches.map((m) => m.item.id));
    const padded = [...matches];
    for (const m of moviesOnly) {
      if (padded.length >= 3) break;
      if (usedIds.has(m.id)) continue;
      usedIds.add(m.id);
      padded.push({
        item: m,
        reason: m.genres[0] || m.folderPath.split(' / ')[0] || 'In your library',
      });
    }
    return padded;
  }, [item, allItems]);

  const triggerSkipSegment = (kind: 'intro' | 'recap', targetEndSec: number, isAuto = false) => {
    const returnSec = effectiveTime;
    seekToTime(targetEndSec);
    if (isAuto) {
      setUndoSkip({
        label: kind === 'recap' ? 'Skipped recap' : 'Skipped intro',
        returnSec,
      });
    } else {
      setUndoSkip(null);
    }
  };

  keyHandlersRef.current = {
    togglePlay,
    seekBy,
    toggleMute,
    toggleFullscreen,
    handleExitPlayer,
    triggerSkip: () => {
      if (activeSkipPrompt && activeSkipPrompt.endSec !== null) {
        triggerSkipSegment(activeSkipPrompt.kind, activeSkipPrompt.endSec, false);
      }
    },
    openMenu,
    showEpisodeDrawer,
    volume,
    castConnected: remoteCast.castConnected,
    remoteVolume: remoteCast.remoteVolume,
    castSetVolume: remoteCast.castSetVolume,
  };

  // Optional auto-skip for intros & recaps (runs once per episode/movie per segment)
  useEffect(() => {
    if (!activeSkipPrompt || !effectivePlaying || room) return;
    if (
      activeSkipPrompt.kind === 'recap' &&
      settings.autoSkipRecap &&
      !hasAutoSkippedRecapRef.current
    ) {
      hasAutoSkippedRecapRef.current = true;
      triggerSkipSegment('recap', activeSkipPrompt.endSec, true);
    } else if (
      activeSkipPrompt.kind === 'intro' &&
      settings.autoSkipIntro &&
      !hasAutoSkippedIntroRef.current
    ) {
      hasAutoSkippedIntroRef.current = true;
      triggerSkipSegment('intro', activeSkipPrompt.endSec, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSkipPrompt, effectivePlaying, settings.autoSkipIntro, settings.autoSkipRecap, room]);

  // Early TV Up Next countdown when entering verified credits/outro window
  useEffect(() => {
    if (
      !inOutroWindow ||
      item?.kind !== 'series' ||
      !nextEpisode ||
      !settings.autoplayNext ||
      dismissedOutroRef.current ||
      triggeredOutroCountdownRef.current ||
      nextCountdown !== null ||
      room
    ) {
      return;
    }
    triggeredOutroCountdownRef.current = true;
    setNextCountdown(10);
  }, [inOutroWindow, item?.kind, nextEpisode, settings.autoplayNext, nextCountdown, room]);

  const showMovieRecommendations = Boolean(
    item?.kind === 'movie' &&
      similarMovies.length > 0 &&
      !dismissedMovieRecs &&
      (movieEnded || inOutroWindow)
  );

  const handleStopChromecast = () => {
    const resumeAt = remoteCast.stopChromecast();
    const video = videoRef.current;
    if (video && resumeAt > 0) {
      if (isTranscodeMode) {
        setTranscodeStartSec(resumeAt);
        setCurrentTime(0);
      } else {
        video.currentTime = Math.min(resumeAt, Math.max(0, video.duration || effectiveDuration || resumeAt));
        setCurrentTime(resumeAt);
      }
    }
    setOpenMenu('none');
  };

  const videoFilterCss = `brightness(${enhancements.av.brightness}) contrast(${enhancements.av.contrast}) saturate(${enhancements.av.saturation}) sepia(${enhancements.av.warmth})`;
  const subtitleCssVars = {
    '--lum-sub-size': SUB_SIZE_MAP[enhancements.subtitleStyle.size],
    '--lum-sub-color': enhancements.subtitleStyle.color,
    '--lum-sub-bg': SUB_BG_MAP[enhancements.subtitleStyle.bgOpacity],
  } as React.CSSProperties;

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-[60] bg-black text-[#f5f5f7] flex select-none"
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).includes('Files')) {
          e.preventDefault();
          setIsDraggingSub(true);
        }
      }}
      onDragLeave={() => setIsDraggingSub(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingSub(false);
        const f = e.dataTransfer.files?.[0];
        if (f && /\.(srt|vtt)$/i.test(f.name)) void attachSubtitleFile(f);
      }}
    >
      {/* Main video stage */}
      <div
        className="relative flex-1 min-w-0 h-full overflow-hidden bg-black"
        onMouseMove={revealControls}
        onClick={() => {
          if (openMenu !== 'none') setOpenMenu('none');
        }}
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          x-webkit-airplay="allow"
          disableRemotePlayback={false}
          crossOrigin={customSource?.sourceKind === 'url' || roomMedia?.sourceKind === 'url' ? undefined : 'anonymous'}
          style={{ ...subtitleCssVars, filter: videoFilterCss }}
          className="lumaire-video w-full h-full object-contain bg-black cursor-pointer"
          onClick={togglePlay}
          onDoubleClick={toggleFullscreen}
          onPlay={() => {
            setIsPlaying(true);
            emitPlaybackState(true, effectiveTime);
          }}
          onPause={() => {
            setIsPlaying(false);
            if (file && onSaveProgress && effectiveDuration > 0) {
              onSaveProgress(file.id, effectiveTime, effectiveDuration, effectiveTime / effectiveDuration >= 0.92);
            }
            emitPlaybackState(false, effectiveTime);
          }}
          onWaiting={() => setIsBuffering(true)}
          onCanPlay={() => setIsBuffering(false)}
          onLoadedMetadata={() => {
            const video = videoRef.current;
            if (!video) return;
            if (!isTranscodeMode && Number.isFinite(video.duration) && video.duration > 0) {
              setKnownDuration(video.duration);
            }
            video.playbackRate = speed;
            if (
              !hasSeekedInitial.current &&
              !isTranscodeMode &&
              !room &&
              initialProgress &&
              initialProgress.positionSec >= 10 &&
              !initialProgress.completed
            ) {
              hasSeekedInitial.current = true;
              video.currentTime = Math.min(
                initialProgress.positionSec,
                Math.max(0, (video.duration || effectiveDuration) - 5)
              );
            }
            applySubtitleTiming(enhancements.subtitleStyle.delaySec);
          }}
          onLoadedData={() => {
            const video = videoRef.current;
            if (!video || !supportsTranscoding || playbackMode === 'transcode' || blackScreenCheckedRef.current) return;
            if (video.readyState >= 2 && (video.videoWidth === 0 || video.videoHeight === 0)) {
              blackScreenCheckedRef.current = true;
              const curPos = isTranscodeMode ? transcodeStartSec + video.currentTime : video.currentTime;
              const resumePos =
                curPos > 1
                  ? curPos
                  : initialProgress && initialProgress.positionSec >= 10 && !initialProgress.completed
                  ? initialProgress.positionSec
                  : 0;
              triedModesRef.current.add(playbackMode);
              setTranscodeStartSec(resumePos);
              setPlaybackMode('transcode');
            }
          }}
          onPlaying={() => {
            if (blackScreenTimerRef.current) window.clearTimeout(blackScreenTimerRef.current);
            if (!supportsTranscoding || playbackMode === 'transcode' || blackScreenCheckedRef.current) return;
            blackScreenTimerRef.current = window.setTimeout(() => {
              const video = videoRef.current;
              if (!video || video.paused || blackScreenCheckedRef.current) return;
              if (video.readyState >= 2 && (video.videoWidth === 0 || video.videoHeight === 0)) {
                blackScreenCheckedRef.current = true;
                const curPos = isTranscodeMode ? transcodeStartSec + video.currentTime : video.currentTime;
                triedModesRef.current.add(playbackMode);
                setTranscodeStartSec(curPos > 1 ? curPos : 0);
                setPlaybackMode('transcode');
              }
            }, 900);
          }}
          onTimeUpdate={() => {
            const video = videoRef.current;
            if (!video) return;
            setCurrentTime(video.currentTime);
            if (!isTranscodeMode && video.buffered.length > 0) {
              setBufferedEnd(video.buffered.end(video.buffered.length - 1));
            }
            // Runtime silent-audio check for Direct Play files with unsupported audio codec (e.g. AC3/DTS/EAC3)
            if (
              supportsTranscoding &&
              !userSelectedModeRef.current &&
              playbackMode === 'direct' &&
              (!probeInfo || probeInfo.needsAudioTranscode) &&
              !audioCheckDoneRef.current &&
              !video.paused &&
              !video.muted &&
              video.volume > 0 &&
              video.currentTime >= 2.0
            ) {
              const vAny = video as HTMLVideoElement & {
                webkitAudioDecodedByteCount?: number;
                webkitVideoDecodedByteCount?: number;
                audioTracks?: { length: number };
              };
              const hasAudioEvidence =
                Boolean(probeInfo?.audioCodec) ||
                (typeof vAny.webkitVideoDecodedByteCount === 'number' && vAny.webkitVideoDecodedByteCount > 0);
              if (hasAudioEvidence) {
                const zeroDecodedAudio =
                  typeof vAny.webkitAudioDecodedByteCount === 'number' &&
                  vAny.webkitAudioDecodedByteCount === 0;
                const emptyAudioTracks =
                  vAny.audioTracks !== undefined && vAny.audioTracks.length === 0;
                if (zeroDecodedAudio || emptyAudioTracks) {
                  audioCheckDoneRef.current = true;
                  triedModesRef.current.add('direct');
                  const nextMode = (['audio-remux', 'transcode'] as PlaybackMode[]).find(
                    (m) => !triedModesRef.current.has(m)
                  );
                  if (nextMode) {
                    triedModesRef.current.add(nextMode);
                    setTranscodeStartSec(video.currentTime);
                    setPlaybackMode(nextMode);
                    return;
                  }
                }
              }
              if (video.currentTime >= 4.0) {
                audioCheckDoneRef.current = true;
              }
            }
            // Gentle periodic host heartbeat so late joiners stay closely aligned
            if (
              room?.isHost &&
              isPlaying &&
              Math.abs((isTranscodeMode ? transcodeStartSec + video.currentTime : video.currentTime) - lastBroadcastPosRef.current) > 12
            ) {
              emitPlaybackState(true, isTranscodeMode ? transcodeStartSec + video.currentTime : video.currentTime);
            }
          }}
          onEnded={() => {
            if (isTranscodeMode && knownDuration > 60 && effectiveTime < knownDuration - 15) {
              void handleVideoError();
              return;
            }
            setIsPlaying(false);
            if (file && onSaveProgress) onSaveProgress(file.id, effectiveDuration, effectiveDuration, true);
            emitPlaybackState(false, effectiveDuration);
            if (item?.kind === 'movie') {
              setMovieEnded(true);
            } else if (nextEpisode && settings.autoplayNext) {
              setNextCountdown(10);
            }
          }}
          onError={handleVideoError}
        >
          {subtitleOptions.map((sub) => (
            <track
              key={sub.id}
              id={sub.id}
              kind="subtitles"
              label={sub.label}
              src={sub.url}
              default={activeSubId === sub.id}
            />
          ))}
        </video>

        {/* Subtitle drag-drop indicator */}
        {isDraggingSub && (
          <div className="pointer-events-none absolute inset-6 z-40 rounded-2xl border-2 border-dashed border-[#f2a93b] bg-black/75 flex items-center justify-center">
            <p className="font-display text-lg font-medium text-[#f2a93b]">
              Drop .srt or .vtt subtitle file to load
            </p>
          </div>
        )}

        {/* Floating Watch Together reactions */}
        <div className="pointer-events-none absolute right-6 bottom-28 z-20 flex flex-col items-end gap-1">
          {reactions.map((rx) => (
            <div
              key={rx.id}
              className="lumaire-reaction-float flex items-center gap-1.5"
            >
              <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-black/65 text-white/90">
                {rx.senderName}
              </span>
              <span className="text-3xl drop-shadow-lg">{rx.emoji}</span>
            </div>
          ))}
        </div>

        {/* Buffering spinner */}
        {(isBuffering || isProbing) && !errorMsg && !remoteCast.castConnected && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3">
            <div className="w-11 h-11 rounded-full border-2 border-white/18 border-t-[#f2a93b] animate-spin" />
            {(isProbing || playbackMode !== 'direct') && (
              <span className="text-xs text-[#d1d5db] bg-black/60 px-3 py-1 rounded-full backdrop-blur-sm">
                {isProbing
                  ? 'Analyzing video codecs…'
                  : playbackMode === 'audio-remux'
                  ? 'Audio remux active'
                  : 'Compatibility stream starting…'}
              </span>
            )}
          </div>
        )}

        {/* OLED-dark Chromecast TV stage overlay */}
        {remoteCast.castConnected && (
          <div
            className="absolute inset-0 z-10 flex items-center justify-center bg-[#050505] p-6"
            onClick={() => {
              if (openMenu !== 'none') setOpenMenu('none');
            }}
          >
            {resolvedPosterUrl && (
              <img
                src={resolvedPosterUrl}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-cover opacity-20 blur-2xl scale-105 pointer-events-none"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black via-black/75 to-black/65 pointer-events-none" />

            <div className="relative z-10 max-w-md w-full text-center px-4">
              <div className="w-16 h-16 rounded-2xl bg-[#111114] border border-[#f2a93b]/35 flex items-center justify-center mx-auto mb-5 shadow-2xl">
                <Tv className="w-7 h-7 text-[#f2a93b]" aria-hidden="true" />
              </div>

              <p className="text-xs font-medium text-[#f2a93b] tracking-wide mb-1.5">
                {remoteCast.castConnecting
                  ? 'Connecting to TV…'
                  : `Casting to ${remoteCast.castDeviceName || 'TV Display'}`}
              </p>
              <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#f5f5f7] leading-tight">
                {displayTitle}
              </h3>
              <p className="text-sm text-[#9ca3af] mt-2 truncate">{displaySubtitle}</p>

              <p className="mt-4 font-mono text-xs tabular-nums text-[#b4b7bf]">
                {remoteCast.remotePlayerState === 'BUFFERING'
                  ? 'Buffering on TV…'
                  : remoteCast.remoteIsPaused
                  ? 'Paused on TV'
                  : 'Playing on TV'}
                {remoteCast.castMode !== 'direct'
                  ? ` · ${remoteCast.castMode === 'audio-remux' ? 'Audio remux' : 'Compatibility mode'}`
                  : ''}
              </p>

              {remoteCast.castError && (
                <div className="mt-4 rounded-xl bg-[#18181d] border border-[#f2a93b]/35 px-4 py-3 text-xs text-[#e5e7eb]">
                  {remoteCast.castError}
                </div>
              )}

              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                {remoteCast.castLoadFailed && supportsTranscoding && remoteCast.castMode !== 'transcode' && (
                  <button
                    type="button"
                    onClick={() => void remoteCast.castReloadMode('transcode')}
                    className="px-4 py-2.5 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-xs font-semibold cursor-pointer transition-colors"
                  >
                    Try Compatibility Mode on TV
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleStopChromecast}
                  className="px-4 py-2.5 rounded-lg bg-white/10 hover:bg-white/16 border border-white/12 text-xs font-medium text-[#f5f5f7] cursor-pointer transition-colors"
                >
                  Stop casting
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Codec / playback error fallback */}
        {errorMsg && (
          <div className="absolute inset-0 bg-black/92 flex items-center justify-center p-6 z-30">
            <div className="max-w-md w-full rounded-2xl bg-[#111114] border border-white/12 p-7 text-center">
              <AlertTriangle className="w-9 h-9 text-[#f2a93b] mx-auto mb-4" aria-hidden="true" />
              <h2 className="font-display text-xl font-semibold text-[#f5f5f7] mb-2">
                Playback Issue
              </h2>
              <p className="text-sm text-[#9ca3af] leading-relaxed mb-6">{errorMsg}</p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {supportsTranscoding && playbackMode !== 'transcode' && (
                  <button
                    type="button"
                    onClick={() => void switchPlaybackMode('transcode')}
                    className="px-5 py-2.5 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-sm font-semibold cursor-pointer"
                  >
                    Try Compatibility Mode
                  </button>
                )}
                {file?.webViewLink && (
                  <a
                    href={file.webViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white/10 hover:bg-white/16 text-sm text-[#f5f5f7]"
                  >
                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                    Open in Drive
                  </a>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-lg bg-white/10 hover:bg-white/16 text-sm text-[#f5f5f7] cursor-pointer"
                >
                  Exit
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Non-blocking cast status toast when menu is closed */}
        {remoteCast.castError && !remoteCast.castConnected && openMenu !== 'cast' && (
          <div className="absolute right-5 sm:right-8 bottom-28 z-30 max-w-sm rounded-xl bg-[#18181d]/95 border border-[#f2a93b]/40 backdrop-blur-md px-4 py-3 shadow-2xl flex items-start gap-3">
            <Cast className="w-4 h-4 text-[#f2a93b] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-xs text-[#e5e7eb] leading-relaxed flex-1">
              {remoteCast.castError}
            </p>
            <button
              type="button"
              onClick={remoteCast.clearCastError}
              aria-label="Dismiss cast message"
              className="text-[#9ca3af] hover:text-[#f5f5f7] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Smart Skip Prompt (Intro / Recap) — shown strictly when DB match exists */}
        {activeSkipPrompt && !errorMsg && nextCountdown === null && !showMovieRecommendations && (
          <div className="absolute right-6 bottom-28 z-30 flex flex-col items-end gap-2">
            <button
              type="button"
              onClick={() =>
                triggerSkipSegment(activeSkipPrompt.kind, activeSkipPrompt.endSec, false)
              }
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#111114]/92 hover:bg-[#f2a93b] text-[#f5f5f7] hover:text-[#050505] border border-white/18 hover:border-[#f2a93b] backdrop-blur-md shadow-2xl text-sm font-semibold transition-all duration-150 cursor-pointer"
            >
              <SkipForward className="w-4 h-4" aria-hidden="true" />
              {activeSkipPrompt.label}
              <span className="ml-1 px-1.5 py-0.5 rounded bg-white/12 text-[10px] font-mono opacity-80">
                S
              </span>
            </button>
          </div>
        )}

        {/* Auto-skip Undo toast (5s) */}
        {undoSkip && !activeSkipPrompt && (
          <div className="absolute left-6 bottom-28 z-30 inline-flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[#18181d]/95 border border-white/14 backdrop-blur-md shadow-2xl">
            <span className="text-xs text-[#e5e7eb] font-medium">{undoSkip.label}</span>
            <button
              type="button"
              onClick={() => {
                seekToTime(undoSkip.returnSec);
                if (undoSkip.label.toLowerCase().includes('recap')) {
                  hasAutoSkippedRecapRef.current = true;
                } else {
                  hasAutoSkippedIntroRef.current = true;
                }
                setUndoSkip(null);
              }}
              className="text-xs font-semibold text-[#f2a93b] hover:text-[#f5b95b] cursor-pointer"
            >
              Undo
            </button>
          </div>
        )}

        {/* Manual Skip Credits / Next Episode button when inside verified outro and countdown isn't running */}
        {inOutroWindow &&
          item?.kind === 'series' &&
          nextEpisode &&
          item &&
          onPlayEpisode &&
          nextCountdown === null &&
          !errorMsg && (
            <button
              type="button"
              onClick={() => onPlayEpisode(item, nextEpisode)}
              className="absolute right-6 bottom-28 z-30 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] shadow-2xl text-sm font-semibold transition-colors cursor-pointer"
            >
              <SkipForward className="w-4 h-4" aria-hidden="true" />
              Next episode · S{String(nextEpisode.seasonNumber).padStart(2, '0')}E
              {String(nextEpisode.episodeNumber).padStart(2, '0')}
            </button>
          )}

        {/* Skip to Post-Credits button for movies when verified post-credits timestamp exists */}
        {postCreditsTargetSec !== null && !showMovieRecommendations && !errorMsg && (
          <button
            type="button"
            onClick={() => seekToTime(postCreditsTargetSec)}
            className="absolute right-6 bottom-28 z-30 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#111114]/92 hover:bg-[#f2a93b] text-[#f5f5f7] hover:text-[#050505] border border-white/18 hover:border-[#f2a93b] backdrop-blur-md shadow-2xl text-sm font-semibold transition-colors cursor-pointer"
          >
            <SkipForward className="w-4 h-4" aria-hidden="true" />
            Skip to Post-Credits
          </button>
        )}

        {/* Autoplay Next Episode countdown card (TV Series) */}
        {nextCountdown !== null && nextEpisode && item && onPlayEpisode && (
          <div className="absolute right-6 bottom-28 z-30 w-80 rounded-2xl bg-[#111114]/95 border border-white/12 backdrop-blur-md p-5 shadow-2xl">
            <p className="text-xs text-[#f2a93b] font-medium mb-1 tabular-nums">
              Up next in {nextCountdown}s
            </p>
            <h3 className="font-display text-base font-semibold text-[#f5f5f7] truncate">
              S{String(nextEpisode.seasonNumber).padStart(2, '0')}E
              {String(nextEpisode.episodeNumber).padStart(2, '0')} · {nextEpisode.title}
            </h3>
            <div className="mt-4 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onPlayEpisode(item, nextEpisode)}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-xs font-semibold cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                Play now
              </button>
              <button
                type="button"
                onClick={() => {
                  dismissedOutroRef.current = true;
                  setNextCountdown(null);
                }}
                className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/16 text-xs text-[#f5f5f7] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* End-of-movie 3 similar movies panel (NO autoplay countdown) */}
        {showMovieRecommendations && !errorMsg && (
          <div className="absolute right-5 sm:right-8 bottom-28 z-30 w-[min(92vw,420px)] rounded-2xl bg-[#111114]/95 border border-white/14 backdrop-blur-md p-4 sm:p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3 mb-3.5">
              <div>
                <p className="text-[11px] font-medium text-[#f2a93b] tracking-wide">
                  Watch next from your library
                </p>
                <h3 className="font-display text-base font-semibold text-[#f5f5f7]">
                  Similar movies
                </h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {postCreditsTargetSec !== null && (
                  <button
                    type="button"
                    onClick={() => seekToTime(postCreditsTargetSec)}
                    className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-[#f2a93b] text-[11px] font-medium text-[#f5f5f7] hover:text-[#050505] transition-colors cursor-pointer"
                  >
                    Post-credits
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDismissedMovieRecs(true)}
                  aria-label="Dismiss suggestions"
                  className="w-7 h-7 rounded-full bg-white/8 hover:bg-white/16 flex items-center justify-center text-[#9ca3af] hover:text-[#f5f5f7] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {similarMovies.map(({ item: sim, reason }) => {
                if (sim.kind !== 'movie') return null;
                const simArt = artworkMap[sim.id];
                const simThumb = simArt?.posterUrl || simArt?.backdropUrl;
                return (
                  <button
                    key={sim.id}
                    type="button"
                    onClick={() => {
                      if (onPlayItem) {
                        onPlayItem(sim, sim.file);
                      }
                    }}
                    className="w-full flex items-center gap-3 p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/6 hover:border-[#f2a93b]/40 text-left transition-colors group/rec cursor-pointer"
                  >
                    <div className="w-11 h-16 rounded-md overflow-hidden bg-[#18181d] shrink-0">
                      {simThumb ? (
                        <img
                          src={simThumb}
                          alt={sim.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[#71717a] text-[10px]">
                          <Play className="w-3.5 h-3.5" aria-hidden="true" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-sm font-semibold text-[#f5f5f7] truncate group-hover/rec:text-[#f2a93b] transition-colors">
                        {sim.title}
                      </p>
                      <p className="text-[11px] text-[#9ca3af] truncate tabular-nums mt-0.5">
                        {[sim.year || simArt?.year, formatDuration(sim.durationSec), reason]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <div className="w-8 h-8 rounded-full bg-white/8 group-hover/rec:bg-[#f2a93b] text-[#f5f5f7] group-hover/rec:text-[#050505] flex items-center justify-center shrink-0 transition-colors">
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" aria-hidden="true" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Top overlay bar */}
        <div
          className={`absolute top-0 inset-x-0 z-10 px-5 sm:px-8 pt-5 pb-14 bg-gradient-to-b from-black/88 via-black/45 to-transparent flex items-start justify-between gap-4 transition-opacity duration-200 ${
            showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={handleExitPlayer}
              aria-label="Exit player"
              className="w-10 h-10 rounded-full bg-black/50 hover:bg-white/16 border border-white/12 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-[#f5f5f7] truncate">
                {displayTitle}
              </h2>
              <p className="text-xs text-[#b4b7bf] truncate tabular-nums">
                {displaySubtitle}
                {playbackMode !== 'direct' &&
                  ` · ${playbackMode === 'audio-remux' ? 'Audio remux' : 'Compatibility mode'}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {remoteCast.airplayActive && (
              <button
                type="button"
                onClick={() => void remoteCast.openAirPlayPicker()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#f2a93b]/18 border border-[#f2a93b]/40 text-xs font-medium text-[#f2a93b] cursor-pointer whitespace-nowrap"
              >
                <Tv className="w-3.5 h-3.5" aria-hidden="true" />
                AirPlay active
              </button>
            )}
            {(canShareInRoom || room) && (
              <button
                type="button"
                disabled={isCreatingRoom}
                onClick={handleStartWatchTogether}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  room
                    ? 'bg-[#f2a93b]/20 border border-[#f2a93b]/45 text-[#f2a93b]'
                    : 'bg-white/10 hover:bg-white/18 text-[#f5f5f7]'
                }`}
              >
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                {isCreatingRoom
                  ? 'Starting…'
                  : room
                  ? `Party (${members.length || 1})`
                  : 'Watch Together'}
              </button>
            )}
            {nextEpisode && item && onPlayEpisode && (
              <button
                type="button"
                onClick={() => onPlayEpisode(item, nextEpisode)}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/18 text-xs font-medium text-[#f5f5f7] cursor-pointer whitespace-nowrap"
              >
                <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                Next
              </button>
            )}
            {item && item.kind === 'series' && (
              <button
                type="button"
                onClick={() => setShowEpisodeDrawer((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/18 text-xs font-medium text-[#f5f5f7] cursor-pointer whitespace-nowrap"
              >
                <ListVideo className="w-4 h-4" aria-hidden="true" />
                Episodes
              </button>
            )}
          </div>
        </div>

        {/* Bottom control deck */}
        <div
          className={`absolute bottom-0 inset-x-0 z-20 px-5 sm:px-8 pb-6 pt-16 bg-gradient-to-t from-black/94 via-black/58 to-transparent transition-opacity duration-200 ${
            showControls || remoteCast.castConnected ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Timeline scrubber */}
          <div className="relative flex items-center h-6 mb-2">
            <div className="absolute inset-x-0 h-[4px] rounded-full bg-white/20 overflow-hidden pointer-events-none">
              <div
                className="absolute inset-y-0 left-0 bg-white/28"
                style={{ width: `${bufferedPct}%` }}
              />
              <div
                className="absolute inset-y-0 left-0 bg-[#f2a93b]"
                style={{
                  width: `${
                    effectiveDuration > 0
                      ? Math.min(100, ((scrubPreviewSec ?? effectiveTime) / effectiveDuration) * 100)
                      : progressPct
                  }%`,
                }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={effectiveDuration || 100}
              step={0.5}
              value={Math.min(scrubPreviewSec ?? effectiveTime, effectiveDuration || 100)}
              aria-label="Seek timeline"
              onChange={(e) => {
                const nextSec = Number(e.target.value);
                if (isTranscodeMode && !remoteCast.castConnected) {
                  setScrubPreviewSec(nextSec);
                } else {
                  seekToTime(nextSec);
                }
              }}
              onPointerUp={() => {
                if (scrubPreviewSec !== null) {
                  const target = scrubPreviewSec;
                  setScrubPreviewSec(null);
                  seekToTime(target);
                }
              }}
              onMouseUp={() => {
                if (scrubPreviewSec !== null) {
                  const target = scrubPreviewSec;
                  setScrubPreviewSec(null);
                  seekToTime(target);
                }
              }}
              onTouchEnd={() => {
                if (scrubPreviewSec !== null) {
                  const target = scrubPreviewSec;
                  setScrubPreviewSec(null);
                  seekToTime(target);
                }
              }}
              onKeyUp={() => {
                if (scrubPreviewSec !== null) {
                  const target = scrubPreviewSec;
                  setScrubPreviewSec(null);
                  seekToTime(target);
                }
              }}
              className="lumaire-range lumaire-range-bare w-full relative z-10"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 sm:gap-3">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={effectivePlaying ? 'Pause' : 'Play'}
                className="w-10 h-10 rounded-full bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                {effectivePlaying ? (
                  <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={() => seekBy(-10)}
                aria-label="Back 10 seconds"
                className="p-2 rounded-full hover:bg-white/12 text-[#f5f5f7] cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => seekBy(10)}
                aria-label="Forward 10 seconds"
                className="p-2 rounded-full hover:bg-white/12 text-[#f5f5f7] cursor-pointer"
              >
                <RotateCw className="w-4 h-4" aria-hidden="true" />
              </button>

              <div className="hidden md:flex items-center gap-2 ml-1">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={effectiveMuted ? 'Unmute' : 'Mute'}
                  className="p-2 rounded-full hover:bg-white/12 text-[#f5f5f7] cursor-pointer"
                >
                  {effectiveMuted || effectiveVolume === 0 ? (
                    <VolumeX className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
                <div className="relative w-20 h-5 flex items-center">
                  <div className="absolute inset-x-0 h-[4px] rounded-full bg-white/25 overflow-hidden pointer-events-none">
                    <div
                      className="absolute inset-y-0 left-0 bg-[#f2a93b]"
                      style={{
                        width: `${Math.round((effectiveMuted ? 0 : effectiveVolume) * 100)}%`,
                      }}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={effectiveMuted ? 0 : effectiveVolume}
                    aria-label="Volume"
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (remoteCast.castConnected) {
                        remoteCast.castSetVolume(v);
                      } else {
                        setVolume(v);
                        setIsMuted(v === 0);
                        if (videoRef.current) {
                          videoRef.current.volume = v;
                          videoRef.current.muted = v === 0;
                        }
                      }
                    }}
                    className="lumaire-range lumaire-range-bare w-full relative z-10"
                  />
                </div>
              </div>

              <span className="ml-1 font-mono text-xs tabular-nums text-[#d1d5db] whitespace-nowrap">
                {formatTimecode(effectiveTime)}{' '}
                <span className="text-white/35">/</span>{' '}
                {effectiveDuration > 0 ? formatTimecode(effectiveDuration) : 'LIVE'}
              </span>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5">
              {/* Stream Mode / Codec switcher */}
              {supportsTranscoding && (
                <div className="relative">
                  <button
                    type="button"
                    aria-label="Stream mode"
                    onClick={() => {
                      setOpenMenu((m) => (m === 'mode' ? 'none' : 'mode'));
                      if (!probeInfo) void handleRunProbe();
                    }}
                    className={`p-2 rounded-lg hover:bg-white/12 transition-colors cursor-pointer ${
                      playbackMode !== 'direct' ? 'text-[#f2a93b]' : 'text-[#f5f5f7]'
                    }`}
                    title="Stream & Codec Mode"
                  >
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                  </button>
                  {openMenu === 'mode' && (
                    <div className="absolute right-0 bottom-full mb-2 w-72 rounded-xl bg-[#18181d] border border-white/12 shadow-2xl p-3 z-30 space-y-2">
                      <p className="text-xs font-medium text-[#f5f5f7]">Stream Engine</p>
                      {(
                        [
                          { id: 'direct', title: 'Direct stream', desc: 'Original quality, fastest seek' },
                          { id: 'audio-remux', title: 'Audio remux', desc: 'Keep video, convert DTS/AC3 to AAC' },
                          { id: 'transcode', title: 'Compatibility stream', desc: 'Full H.264/AAC for MKV & HEVC' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void switchPlaybackMode(opt.id)}
                          className={`w-full px-3 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                            playbackMode === opt.id
                              ? 'bg-[#f2a93b]/16 border border-[#f2a93b]/40 text-[#f2a93b]'
                              : 'bg-white/4 hover:bg-white/8 text-[#f5f5f7] border border-transparent'
                          }`}
                        >
                          <p className="text-xs font-medium">{opt.title}</p>
                          <p className="text-[11px] text-[#9ca3af] mt-0.5">{opt.desc}</p>
                        </button>
                      ))}
                      {probeInfo && (
                        <p className="pt-2 border-t border-white/8 font-mono text-[10px] text-[#9ca3af] tabular-nums">
                          {probeInfo.videoCodec || '—'} · {probeInfo.audioCodec || '—'}
                          {probeInfo.width > 0 ? ` · ${probeInfo.width}×${probeInfo.height}` : ''}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Subtitles & Styling menu */}
              <div className="relative">
                <button
                  type="button"
                  aria-label="Subtitles and styling"
                  onClick={() => setOpenMenu((m) => (m === 'subs' ? 'none' : 'subs'))}
                  className={`p-2 rounded-lg hover:bg-white/12 transition-colors cursor-pointer ${
                    activeSubId !== 'off' ? 'text-[#f2a93b]' : 'text-[#f5f5f7]'
                  }`}
                >
                  <Captions className="w-4 h-4" aria-hidden="true" />
                </button>
                {openMenu === 'subs' && (
                  <div className="absolute right-0 bottom-full mb-2 w-72 rounded-xl bg-[#18181d] border border-white/12 shadow-2xl p-3 z-30 space-y-3">
                    <div className="space-y-1 max-h-36 overflow-y-auto">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSubId('off');
                          if (remoteCast.castConnected) remoteCast.castSelectSubtitle('off');
                        }}
                        className={`w-full px-3 py-1.5 rounded-lg text-left text-xs cursor-pointer ${
                          activeSubId === 'off' ? 'bg-[#f2a93b]/15 text-[#f2a93b]' : 'text-[#f5f5f7] hover:bg-white/8'
                        }`}
                      >
                        Off
                      </button>
                      {subtitleOptions.map((sub) => (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => {
                            setActiveSubId(sub.id);
                            if (remoteCast.castConnected) remoteCast.castSelectSubtitle(sub.id);
                          }}
                          className={`w-full px-3 py-1.5 rounded-lg text-left text-xs truncate cursor-pointer ${
                            activeSubId === sub.id ? 'bg-[#f2a93b]/15 text-[#f2a93b]' : 'text-[#f5f5f7] hover:bg-white/8'
                          }`}
                        >
                          {sub.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full px-3 py-1.5 rounded-lg text-left text-xs text-[#b4b7bf] hover:text-[#f5f5f7] hover:bg-white/8 cursor-pointer"
                      >
                        Load .srt / .vtt from device…
                      </button>
                      {imdbId && !isGuestMode && (
                        <button
                          type="button"
                          disabled={onlineSubsLoading}
                          onClick={() => void handleSearchOnlineSubtitles()}
                          className="w-full px-3 py-1.5 rounded-lg text-left text-xs text-[#f2a93b] hover:bg-white/8 cursor-pointer disabled:opacity-60"
                        >
                          {onlineSubsLoading ? 'Searching OpenSubtitles…' : 'Search online subtitles…'}
                        </button>
                      )}
                    </div>

                    {imdbId && !isGuestMode && onlineSubsSearched && (
                      <div className="pt-2 border-t border-white/8 space-y-1 max-h-32 overflow-y-auto">
                        {onlineSubsError ? (
                          <p className="px-2 text-[11px] text-rose-300">{onlineSubsError}</p>
                        ) : onlineSubs.length === 0 && !onlineSubsLoading ? (
                          <p className="px-2 text-[11px] text-[#9ca3af]">No online subtitles found.</p>
                        ) : (
                          onlineSubs.map((sub) => {
                            const subTrackId = `online:${sub.id}`;
                            return (
                              <button
                                key={sub.id}
                                type="button"
                                onClick={() => handleSelectOnlineSubtitle(sub)}
                                className={`w-full px-2.5 py-1.5 rounded-lg text-left text-[11px] truncate cursor-pointer ${
                                  activeSubId === subTrackId
                                    ? 'bg-[#f2a93b]/15 text-[#f2a93b]'
                                    : 'text-[#d1d5db] hover:bg-white/8'
                                }`}
                                title={sub.fileName}
                              >
                                <span className="font-medium">{sub.languageName}</span>
                                <span className="text-[#9ca3af]"> · {sub.fileName}</span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}

                    <div className="pt-2.5 border-t border-white/8 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#9ca3af]">Size</span>
                        <div className="flex gap-1">
                          {(['sm', 'md', 'lg', 'xl'] as const).map((sz) => (
                            <button
                              key={sz}
                              type="button"
                              onClick={() =>
                                onUpdateEnhancements({
                                  ...enhancements,
                                  subtitleStyle: { ...enhancements.subtitleStyle, size: sz },
                                })
                              }
                              className={`px-2 py-1 rounded text-[11px] uppercase cursor-pointer ${
                                enhancements.subtitleStyle.size === sz
                                  ? 'bg-[#f2a93b] text-[#050505] font-semibold'
                                  : 'bg-white/8 text-[#d1d5db]'
                              }`}
                            >
                              {sz}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#9ca3af]">Backdrop</span>
                        <div className="flex gap-1">
                          {(['none', 'soft', 'solid'] as const).map((bg) => (
                            <button
                              key={bg}
                              type="button"
                              onClick={() =>
                                onUpdateEnhancements({
                                  ...enhancements,
                                  subtitleStyle: { ...enhancements.subtitleStyle, bgOpacity: bg },
                                })
                              }
                              className={`px-2 py-1 rounded text-[11px] capitalize cursor-pointer ${
                                enhancements.subtitleStyle.bgOpacity === bg
                                  ? 'bg-[#f2a93b] text-[#050505] font-semibold'
                                  : 'bg-white/8 text-[#d1d5db]'
                              }`}
                            >
                              {bg}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#9ca3af]">Color</span>
                        <div className="flex gap-1.5">
                          {(['#ffffff', '#f2a93b', '#e5e7eb', '#93c5fd'] as const).map((c) => (
                            <button
                              key={c}
                              type="button"
                              aria-label={`Subtitle color ${c}`}
                              onClick={() =>
                                onUpdateEnhancements({
                                  ...enhancements,
                                  subtitleStyle: { ...enhancements.subtitleStyle, color: c },
                                })
                              }
                              className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                                enhancements.subtitleStyle.color === c ? 'border-[#f2a93b] scale-110' : 'border-white/20'
                              }`}
                              style={{ backgroundColor: c }}
                            />
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-[11px] mb-1">
                          <span className="text-[#9ca3af]">Timing offset</span>
                          <span className="font-mono tabular-nums text-[#f5f5f7]">
                            {enhancements.subtitleStyle.delaySec > 0 ? '+' : ''}
                            {enhancements.subtitleStyle.delaySec.toFixed(2)}s
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-5}
                          max={5}
                          step={0.25}
                          value={enhancements.subtitleStyle.delaySec}
                          onChange={(e) =>
                            onUpdateEnhancements({
                              ...enhancements,
                              subtitleStyle: {
                                ...enhancements.subtitleStyle,
                                delaySec: Number(e.target.value),
                              },
                            })
                          }
                          className="lumaire-range w-full bg-white/20 h-1 rounded-full"
                        />
                      </div>
                    </div>
                  </div>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".srt,.vtt"
                  className="hidden"
                  onChange={(e) => {
                    const picked = e.target.files?.[0];
                    if (picked) void attachSubtitleFile(picked);
                    e.target.value = '';
                  }}
                />
              </div>

              {/* Audio boost & Picture controls */}
              <div className="relative">
                <button
                  type="button"
                  aria-label="Audio boost and picture controls"
                  onClick={() => setOpenMenu((m) => (m === 'av' ? 'none' : 'av'))}
                  className={`p-2 rounded-lg hover:bg-white/12 transition-colors cursor-pointer ${
                    enhancements.av.audioBoost > 1 ||
                    enhancements.av.brightness !== 1 ||
                    enhancements.av.contrast !== 1 ||
                    enhancements.av.saturation !== 1 ||
                    enhancements.av.warmth > 0
                      ? 'text-[#f2a93b]'
                      : 'text-[#f5f5f7]'
                  }`}
                >
                  <Sliders className="w-4 h-4" aria-hidden="true" />
                </button>
                {openMenu === 'av' && (
                  <div className="absolute right-0 bottom-full mb-2 w-72 rounded-xl bg-[#18181d] border border-white/12 shadow-2xl p-4 z-30 space-y-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[#f5f5f7]">Audio & Picture</span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateEnhancements({
                            ...enhancements,
                            av: DEFAULT_ENHANCEMENTS.av,
                          })
                        }
                        className="text-[11px] text-[#f2a93b] hover:text-[#f5b95b] cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>

                    {(
                      [
                        {
                          key: 'audioBoost',
                          label: 'Audio boost',
                          min: 1,
                          max: 2.5,
                          step: 0.1,
                          fmt: (v: number) => `${Math.round(v * 100)}%`,
                        },
                        {
                          key: 'stereoPan',
                          label: 'Stereo balance',
                          min: -1,
                          max: 1,
                          step: 0.1,
                          fmt: (v: number) => (v === 0 ? 'Center' : v < 0 ? `L ${Math.round(-v * 100)}` : `R ${Math.round(v * 100)}`),
                        },
                        {
                          key: 'brightness',
                          label: 'Brightness',
                          min: 0.6,
                          max: 1.5,
                          step: 0.05,
                          fmt: (v: number) => `${Math.round(v * 100)}%`,
                        },
                        {
                          key: 'contrast',
                          label: 'Contrast',
                          min: 0.6,
                          max: 1.5,
                          step: 0.05,
                          fmt: (v: number) => `${Math.round(v * 100)}%`,
                        },
                        {
                          key: 'saturation',
                          label: 'Saturation',
                          min: 0,
                          max: 1.8,
                          step: 0.05,
                          fmt: (v: number) => `${Math.round(v * 100)}%`,
                        },
                        {
                          key: 'warmth',
                          label: 'Warmth',
                          min: 0,
                          max: 0.45,
                          step: 0.05,
                          fmt: (v: number) => `${Math.round(v * 100)}%`,
                        },
                      ] as const
                    ).map((ctrl) => (
                      <div key={ctrl.key}>
                        <div className="flex items-center justify-between text-[11px] mb-1">
                          <span className="text-[#9ca3af]">{ctrl.label}</span>
                          <span className="font-mono tabular-nums text-[#f5f5f7]">
                            {ctrl.fmt(enhancements.av[ctrl.key])}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={ctrl.min}
                          max={ctrl.max}
                          step={ctrl.step}
                          value={enhancements.av[ctrl.key]}
                          onChange={(e) =>
                            onUpdateEnhancements({
                              ...enhancements,
                              av: {
                                ...enhancements.av,
                                [ctrl.key]: Number(e.target.value),
                              },
                            })
                          }
                          className="lumaire-range w-full bg-white/20 h-1 rounded-full"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Playback speed */}
              <div className="relative">
                <button
                  type="button"
                  aria-label="Playback speed"
                  onClick={() => setOpenMenu((m) => (m === 'speed' ? 'none' : 'speed'))}
                  className="px-2 py-1.5 rounded-lg hover:bg-white/12 text-xs font-mono tabular-nums text-[#f5f5f7] cursor-pointer"
                >
                  {speed}×
                </button>
                {openMenu === 'speed' && (
                  <div className="absolute right-0 bottom-full mb-2 w-28 rounded-xl bg-[#18181d] border border-white/12 shadow-2xl p-1.5 z-30">
                    {[0.75, 1, 1.25, 1.5, 1.75, 2].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          setSpeed(s);
                          emitPlaybackState(isPlaying, effectiveTime, s);
                          setOpenMenu('none');
                        }}
                        className={`w-full px-3 py-1.5 rounded-lg text-left text-xs font-mono tabular-nums cursor-pointer ${
                          speed === s ? 'bg-[#f2a93b]/15 text-[#f2a93b]' : 'text-[#f5f5f7] hover:bg-white/8'
                        }`}
                      >
                        {s}×
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Cast to TV (Chromecast & AirPlay) */}
              <div className="relative">
                <button
                  type="button"
                  aria-label={
                    remoteCast.castConnected
                      ? `Casting to ${remoteCast.castDeviceName}`
                      : remoteCast.airplayActive
                      ? 'AirPlay active'
                      : 'Cast to TV'
                  }
                  onClick={() => {
                    remoteCast.clearCastError();
                    setOpenMenu((m) => (m === 'cast' ? 'none' : 'cast'));
                  }}
                  className={`p-2 rounded-lg hover:bg-white/12 transition-colors cursor-pointer ${
                    remoteCast.isCastingAny ? 'text-[#f2a93b]' : 'text-[#f5f5f7]'
                  }`}
                  title="Cast to TV (Chromecast & AirPlay)"
                >
                  <Cast className="w-4 h-4" aria-hidden="true" />
                </button>
                {openMenu === 'cast' && (
                  <div className="absolute right-0 bottom-full mb-2 w-72 rounded-xl bg-[#18181d] border border-white/12 shadow-2xl p-3 z-30 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[#f5f5f7]">Cast to TV</span>
                      {remoteCast.isCastingAny && (
                        <span className="text-[11px] font-medium text-[#f2a93b]">Connected</span>
                      )}
                    </div>

                    {!castDescriptor.isCastable ? (
                      <p className="text-[11px] text-[#9ca3af] leading-relaxed">
                        {castDescriptor.unsupportedReason}
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {/* Chromecast */}
                        <button
                          type="button"
                          disabled={remoteCast.castConnecting}
                          onClick={() => {
                            if (remoteCast.castConnected) {
                              handleStopChromecast();
                            } else {
                              setOpenMenu('none');
                              void remoteCast.startChromecast(effectiveTime, playbackMode);
                            }
                          }}
                          className={`w-full px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                            remoteCast.castConnected
                              ? 'bg-[#f2a93b]/16 border border-[#f2a93b]/40 text-[#f2a93b]'
                              : 'bg-white/4 hover:bg-white/10 text-[#f5f5f7] border border-transparent'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium flex items-center gap-2">
                              <Cast className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              {remoteCast.castConnected ? 'Stop Chromecast' : 'Chromecast'}
                            </p>
                            <p className="text-[11px] text-[#9ca3af] mt-0.5 truncate">
                              {remoteCast.castConnected
                                ? remoteCast.castDeviceName || 'TV Display'
                                : remoteCast.castConnecting
                                ? 'Connecting…'
                                : remoteCast.chromecastAvailable
                                ? 'Beam to a Google Cast display'
                                : remoteCast.castSdkReady
                                ? 'No Chromecast found on network'
                                : 'Open in Chrome on HTTPS to cast'}
                            </p>
                          </div>
                        </button>

                        {/* AirPlay / Remote Playback */}
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu('none');
                            void remoteCast.openAirPlayPicker();
                          }}
                          className={`w-full px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                            remoteCast.airplayActive
                              ? 'bg-[#f2a93b]/16 border border-[#f2a93b]/40 text-[#f2a93b]'
                              : 'bg-white/4 hover:bg-white/10 text-[#f5f5f7] border border-transparent'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium flex items-center gap-2">
                              <Tv className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              {remoteCast.airplayActive ? 'Switch AirPlay device' : 'AirPlay'}
                            </p>
                            <p className="text-[11px] text-[#9ca3af] mt-0.5 truncate">
                              {remoteCast.airplayActive
                                ? 'Currently playing wirelessly'
                                : remoteCast.airplayAvailable
                                ? 'Send to Apple TV or AirPlay 2'
                                : 'Available in Safari on Apple devices'}
                            </p>
                          </div>
                        </button>

                        {remoteCast.castConnected && supportsTranscoding && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenu('none');
                              const nextMode: PlaybackMode =
                                remoteCast.castMode === 'direct' ? 'transcode' : 'direct';
                              void remoteCast.castReloadMode(nextMode);
                            }}
                            className="w-full px-3 py-2 rounded-lg text-left text-[11px] text-[#d1d5db] hover:bg-white/8 transition-colors cursor-pointer"
                          >
                            {remoteCast.castMode === 'direct'
                              ? 'Switch TV to Compatibility Mode (MKV/HEVC)'
                              : 'Switch TV back to Direct Stream'}
                          </button>
                        )}
                      </div>
                    )}

                    {remoteCast.castError && (
                      <p className="text-[11px] text-[#f2a93b] leading-relaxed pt-1 border-t border-white/8">
                        {remoteCast.castError}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={togglePiP}
                aria-label="Picture in picture"
                className="hidden sm:flex p-2 rounded-lg hover:bg-white/12 text-[#f5f5f7] cursor-pointer"
              >
                <PictureInPicture2 className="w-4 h-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                className="p-2 rounded-lg hover:bg-white/12 text-[#f5f5f7] cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Maximize className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Episode drawer inside player */}
        {showEpisodeDrawer && item && item.kind === 'series' && onPlayEpisode && (
          <aside
            className="absolute right-0 top-0 bottom-0 z-30 w-80 max-w-[90vw] bg-[#0c0c0f]/96 backdrop-blur-md border-l border-white/12 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-white/8 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-[#f5f5f7]">Episodes</h3>
              <button
                type="button"
                onClick={() => setShowEpisodeDrawer(false)}
                className="p-1.5 text-[#9ca3af] hover:text-[#f5f5f7] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              {item.seasons.map((season) => (
                <div key={season.seasonNumber}>
                  <p className="px-2 pb-1.5 text-xs font-medium text-[#9ca3af]">
                    Season {season.seasonNumber}
                  </p>
                  <div className="space-y-1">
                    {season.episodes.map((ep) => {
                      const active = ep.id === file?.id;
                      return (
                        <button
                          key={ep.id}
                          type="button"
                          onClick={() => onPlayEpisode(item, ep)}
                          className={`w-full px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#f2a93b]/16 text-[#f2a93b]'
                              : 'text-[#f5f5f7] hover:bg-white/6'
                          }`}
                        >
                          <p className="text-xs font-mono tabular-nums opacity-75">
                            Episode {ep.episodeNumber}
                          </p>
                          <p className="text-sm font-medium truncate mt-0.5">{ep.title}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>

      {/* Watch Together collapsible sidebar */}
      {room && showPartySidebar && (
        <WatchPartySidebar
          roomId={room.roomId}
          isHost={room.isHost}
          connected={wsConnected}
          reconnecting={wsReconnecting}
          members={members}
          messages={messages}
          selfClientId={room.clientId}
          onSendMessage={sendChatMessage}
          onSendReaction={sendReaction}
          onLeaveRoom={() => void handleLeaveOrEndRoom()}
          onCloseSidebar={() => setShowPartySidebar(false)}
        />
      )}
    </div>
  );
}
