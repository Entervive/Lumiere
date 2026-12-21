import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertTriangle,
  ArrowLeft,
  Captions,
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
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ActiveWatchRoom,
  CustomPlaybackSource,
  DEFAULT_ENHANCEMENTS,
  FloatingReaction,
  LibraryEpisode,
  LibraryItem,
  MediaFile,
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
import { formatTimecode } from '../services/parser';
import { closeWatchRoom, createWatchRoom, getRoomsWsUrl } from '../services/rooms';
import { WatchPartySidebar } from './WatchPartySidebar';

interface CinemaPlayerProps {
  sessionId?: string | null;
  item?: LibraryItem | null;
  file?: MediaFile | null;
  episode?: LibraryEpisode;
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
  onRoomEnded?: (reason?: string) => void;
  onClose: () => void;
  onSessionExpired?: () => void;
}

interface LocalSubtitleTrack {
  id: string;
  label: string;
  url: string;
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
  const [transcodeStartSec, setTranscodeStartSec] = useState(0);
  const [probeInfo, setProbeInfo] = useState<ProbeInfo | null>(null);
  const [isProbing, setIsProbing] = useState(false);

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
  const [openMenu, setOpenMenu] = useState<'none' | 'subs' | 'av' | 'speed' | 'mode'>('none');
  const [showEpisodeDrawer, setShowEpisodeDrawer] = useState(false);
  const [activeSubId, setActiveSubId] = useState<string>('off');
  const [localSubs, setLocalSubs] = useState<LocalSubtitleTrack[]>([]);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [isDraggingSub, setIsDraggingSub] = useState(false);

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
        mediaSrc: `/api/drive/transcode/${encodeURIComponent(sessionId)}/${encodeURIComponent(file.id)}?mode=${playbackMode}&start=${transcodeStartSec.toFixed(1)}`,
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
            mediaSrc: `${base}?start=${transcodeStartSec.toFixed(1)}`,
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
    if (file && sessionId) {
      file.subtitles.forEach((s) => {
        tracks.push({
          id: `drive:${s.id}`,
          label: s.language,
          url: `/api/drive/subtitle/${encodeURIComponent(sessionId)}/${encodeURIComponent(s.id)}`,
        });
      });
    } else if (roomMedia?.subtitles) {
      roomMedia.subtitles.forEach((s) => {
        if (s.url) {
          tracks.push({
            id: `room:${s.id}`,
            label: s.language,
            url: s.url,
          });
        }
      });
    }
    if (customSource?.localSubtitleUrl) {
      tracks.push({
        id: 'custom:local',
        label: customSource.localSubtitleLabel || 'Subtitles',
        url: customSource.localSubtitleUrl,
      });
    }
    return [...tracks, ...localSubs];
  }, [file, sessionId, roomMedia, customSource, localSubs]);

  // Reset state when switching Drive file / episode
  useEffect(() => {
    hasSeekedInitial.current = false;
    setErrorMsg(null);
    setIsBuffering(true);
    setTranscodeStartSec(0);
    setCurrentTime(0);
    setNextCountdown(null);
    setShowEpisodeDrawer(false);
    setProbeInfo(null);

    const dur = file?.durationMs
      ? file.durationMs / 1000
      : roomMedia?.durationSec || 0;
    setKnownDuration(dur);

    // Heuristic: auto-start MKV/AVI/M2TS probe before failing directly
    const filename = file?.name || roomMedia?.subtitleLabel || '';
    if (/\.(mkv|avi|m2ts|ts|flv|wmv)$/i.test(filename) && probeUrl) {
      setIsProbing(true);
      fetch(probeUrl)
        .then((r) => (r.ok ? r.json() : null))
        .then((info: ProbeInfo | null) => {
          if (!info) return;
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
        .finally(() => setIsProbing(false));
    } else {
      setPlaybackMode('direct');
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.id, customSource?.url, probeUrl]);

  // Attach HLS.js for .m3u8 streams
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !mediaSrc) return;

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
  }, [mediaSrc, isHlsSource]);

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
      localSubs.forEach((s) => URL.revokeObjectURL(s.url));
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Apply subtitle track selection AND live cue timing offset
  const applySubtitleTiming = useCallback((delaySec: number) => {
    const video = videoRef.current;
    if (!video) return;
    for (let i = 0; i < video.textTracks.length; i += 1) {
      const track = video.textTracks[i];
      track.mode = track.label === activeSubId ? 'showing' : 'disabled';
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
        const nextStart = Math.max(0, base.start + delaySec);
        const nextEnd = Math.max(nextStart + 0.1, base.end + delaySec);
        if (Math.abs(cue.startTime - nextStart) > 0.01) cue.startTime = nextStart;
        if (Math.abs(cue.endTime - nextEnd) > 0.01) cue.endTime = nextEnd;
      }
    }
  }, [activeSubId]);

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

  // Save watch progress locally for Drive files
  useEffect(() => {
    if (!file || !onSaveProgress) return;
    const persist = () => {
      const video = videoRef.current;
      if (!video) return;
      const effPos = isTranscodeMode ? transcodeStartSec + video.currentTime : video.currentTime;
      const effDur = knownDuration > 0 ? knownDuration : (Number.isFinite(video.duration) ? video.duration : 0);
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
            applyRemotePlayback(msg.playback as RoomPlaybackState, msg.serverNow as number | undefined);
          }
        } else if (msg.type === 'room:presence') {
          setMembers((msg.members as RoomMember[]) || []);
        } else if (msg.type === 'playback:update' && msg.playback) {
          applyRemotePlayback(msg.playback as RoomPlaybackState, msg.serverNow as number | undefined);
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
            applyRemotePlayback(msg.playback as RoomPlaybackState, msg.serverNow as number | undefined);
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

  // Switch between Direct / Audio Remux / Compatibility Transcode
  const switchPlaybackMode = async (nextMode: PlaybackMode) => {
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
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  };

  const seekToTime = (targetSec: number) => {
    const video = videoRef.current;
    if (!video) return;
    const clamped = Math.min(knownDuration || 86400, Math.max(0, targetSec));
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
    const cur = isTranscodeMode ? transcodeStartSec + currentTime : currentTime;
    seekToTime(cur + delta);
  };

  const toggleMute = () => {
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

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      switch (e.key.toLowerCase()) {
        case ' ':
        case 'k':
          e.preventDefault();
          togglePlay();
          break;
        case 'arrowleft':
          e.preventDefault();
          seekBy(-10);
          break;
        case 'arrowright':
          e.preventDefault();
          seekBy(10);
          break;
        case 'arrowup':
          e.preventDefault();
          if (videoRef.current) {
            const v = Math.min(1, volume + 0.1);
            setVolume(v);
            setIsMuted(false);
            videoRef.current.volume = v;
            videoRef.current.muted = false;
          }
          break;
        case 'arrowdown':
          e.preventDefault();
          if (videoRef.current) {
            const v = Math.max(0, volume - 0.1);
            setVolume(v);
            videoRef.current.volume = v;
          }
          break;
        case 'm':
          toggleMute();
          break;
        case 'f':
          toggleFullscreen();
          break;
        case 'escape':
          if (openMenu !== 'none' || showEpisodeDrawer) {
            setOpenMenu('none');
            setShowEpisodeDrawer(false);
          } else {
            onClose();
          }
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume, isMuted, openMenu, showEpisodeDrawer, currentTime, transcodeStartSec, isTranscodeMode, isPlaying]);

  const handleVideoError = async () => {
    setIsBuffering(false);
    // Auto-fallback to server compatibility mode once for Drive files
    if (supportsTranscoding && playbackMode === 'direct') {
      try {
        if (mediaSrc) {
          const probe = await fetch(mediaSrc, { headers: { Range: 'bytes=0-1' } });
          if (probe.status === 401 && onSessionExpired) {
            onSessionExpired();
            return;
          }
        }
      } catch {
        // continue to auto-transcode
      }
      const fallbackPos = initialProgress && initialProgress.positionSec >= 10 && !initialProgress.completed ? initialProgress.positionSec : 0;
      setTranscodeStartSec(fallbackPos);
      setPlaybackMode('transcode');
      return;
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
    const id = `local:${Date.now()}`;
    setLocalSubs((prev) => [...prev, { id, label: picked.name.replace(/\.(srt|vtt)$/i, ''), url }]);
    setActiveSubId(id);
    setOpenMenu('none');
  };

  const effectiveTime = isTranscodeMode ? transcodeStartSec + currentTime : currentTime;
  const effectiveDuration = knownDuration > 0 ? knownDuration : Math.max(effectiveTime, 0);
  const progressPct = effectiveDuration > 0 ? Math.min(100, (effectiveTime / effectiveDuration) * 100) : 0;
  const bufferedPct =
    !isTranscodeMode && effectiveDuration > 0
      ? Math.min(100, (bufferedEnd / effectiveDuration) * 100)
      : 0;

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
          crossOrigin={customSource?.sourceKind === 'url' ? undefined : 'anonymous'}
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
          onTimeUpdate={() => {
            const video = videoRef.current;
            if (!video) return;
            setCurrentTime(video.currentTime);
            if (!isTranscodeMode && video.buffered.length > 0) {
              setBufferedEnd(video.buffered.end(video.buffered.length - 1));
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
            setIsPlaying(false);
            if (file && onSaveProgress) onSaveProgress(file.id, effectiveDuration, effectiveDuration, true);
            emitPlaybackState(false, effectiveDuration);
            if (nextEpisode && settings.autoplayNext) {
              setNextCountdown(10);
            }
          }}
          onError={handleVideoError}
        >
          {subtitleOptions.map((sub) => (
            <track
              key={sub.id}
              kind="subtitles"
              label={sub.id}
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
        {(isBuffering || isProbing) && !errorMsg && (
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

        {/* Autoplay Next Episode countdown card */}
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
                onClick={() => setNextCountdown(null)}
                className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/16 text-xs text-[#f5f5f7] cursor-pointer"
              >
                Cancel
              </button>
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
              onClick={() => {
                if (room?.isHost && room.hostSecret) {
                  void closeWatchRoom(room.roomId, room.hostSecret);
                }
                onClose();
              }}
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
          className={`absolute bottom-0 inset-x-0 z-10 px-5 sm:px-8 pb-6 pt-16 bg-gradient-to-t from-black/94 via-black/58 to-transparent transition-opacity duration-200 ${
            showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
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
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={effectiveDuration || 100}
              step={0.5}
              value={Math.min(effectiveTime, effectiveDuration || 100)}
              aria-label="Seek timeline"
              onChange={(e) => seekToTime(Number(e.target.value))}
              className="lumaire-range w-full relative z-10"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 sm:gap-3">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-10 h-10 rounded-full bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                {isPlaying ? (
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
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  className="p-2 rounded-full hover:bg-white/12 text-[#f5f5f7] cursor-pointer"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : volume}
                  aria-label="Volume"
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setVolume(v);
                    setIsMuted(v === 0);
                    if (videoRef.current) {
                      videoRef.current.volume = v;
                      videoRef.current.muted = v === 0;
                    }
                  }}
                  className="lumaire-range w-20 bg-white/25 h-1 rounded-full"
                />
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
                        onClick={() => setActiveSubId('off')}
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
                          onClick={() => setActiveSubId(sub.id)}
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
                    </div>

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
