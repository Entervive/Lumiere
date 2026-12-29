import { RefObject, useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_MEDIA_RECEIVER_APP_ID,
  CastGrantResponse,
  CreateCastTokenPayload,
  createCastToken,
  inferCastMimeType,
  normalizeCastError,
  revokeCastToken,
  toAbsoluteCastUrl,
} from '../services/cast';
import type {
  CastContextInstance,
  CastSessionInstance,
  RemotePlayerControllerInstance,
  RemotePlayerInstance,
} from '../types/cast';
import type { PlaybackMode } from '../types';

export interface CastMediaDescriptor {
  title: string;
  subtitle?: string;
  posterUrl?: string;
  mimeType?: string;
  isHls?: boolean;
  isCastable: boolean;
  unsupportedReason?: string;
  directUrl?: string;
  tokenPayload?: CreateCastTokenPayload;
}

interface UseRemoteCastOptions {
  videoRef: RefObject<HTMLVideoElement | null>;
  descriptor: CastMediaDescriptor;
  activeSubId: string;
  onRemoteEnded?: () => void;
  onDisconnectResume?: (positionSec: number) => void;
}

let castSdkInitialized = false;

function toBcp47Lang(label?: string): string {
  const token = (label || '').trim().toLowerCase().split(/[\s._(-]/)[0] || '';
  const map: Record<string, string> = {
    en: 'en', eng: 'en', english: 'en',
    pl: 'pl', pol: 'pl', polish: 'pl',
    es: 'es', spa: 'es', spanish: 'es',
    fr: 'fr', fra: 'fr', fre: 'fr', french: 'fr',
    de: 'de', deu: 'de', ger: 'de', german: 'de',
    it: 'it', ita: 'it', italian: 'it',
    pt: 'pt', por: 'pt', pob: 'pt-BR', portuguese: 'pt',
    nl: 'nl', nld: 'nl', dut: 'nl', dutch: 'nl',
    ja: 'ja', jpn: 'ja', japanese: 'ja',
    ko: 'ko', kor: 'ko', korean: 'ko',
    zh: 'zh', zho: 'zh', chi: 'zh', chinese: 'zh',
    ru: 'ru', rus: 'ru', russian: 'ru',
    uk: 'uk', ukr: 'uk', ukrainian: 'uk',
    cs: 'cs', ces: 'cs', cze: 'cs', czech: 'cs',
    sv: 'sv', swe: 'sv', swedish: 'sv',
    no: 'no', nor: 'no', norwegian: 'no',
    da: 'da', dan: 'da', danish: 'da',
    fi: 'fi', fin: 'fi', finnish: 'fi',
  };
  return map[token] || 'en';
}

export function useRemoteCast({
  videoRef,
  descriptor,
  activeSubId,
  onRemoteEnded,
  onDisconnectResume,
}: UseRemoteCastOptions) {
  const [castSdkReady, setCastSdkReady] = useState(false);
  const [chromecastAvailable, setChromecastAvailable] = useState(false);
  const [castConnected, setCastConnected] = useState(false);
  const [castConnecting, setCastConnecting] = useState(false);
  const [castDeviceName, setCastDeviceName] = useState<string>('');
  const [castError, setCastError] = useState<string | null>(null);
  const [castMode, setCastMode] = useState<PlaybackMode>('direct');
  const [castLoadFailed, setCastLoadFailed] = useState(false);

  const [remoteIsPaused, setRemoteIsPaused] = useState(true);
  const [remoteTime, setRemoteTime] = useState(0);
  const [remoteDuration, setRemoteDuration] = useState(0);
  const [remoteVolume, setRemoteVolume] = useState(1);
  const [remoteMuted, setRemoteMuted] = useState(false);
  const [remotePlayerState, setRemotePlayerState] = useState<string>('IDLE');

  const [airplayAvailable, setAirplayAvailable] = useState(false);
  const [airplayActive, setAirplayActive] = useState(false);

  const contextRef = useRef<CastContextInstance | null>(null);
  const remotePlayerRef = useRef<RemotePlayerInstance | null>(null);
  const remoteControllerRef = useRef<RemotePlayerControllerInstance | null>(null);
  const activeGrantRef = useRef<CastGrantResponse | null>(null);
  const trackIdMapRef = useRef<Map<string, number>>(new Map());
  const lastRemoteTimeRef = useRef(0);
  const castTranscodeOffsetRef = useRef(0);
  const descriptorRef = useRef(descriptor);
  const activeSubIdRef = useRef(activeSubId);
  const onDisconnectResumeRef = useRef(onDisconnectResume);
  const onRemoteEndedRef = useRef(onRemoteEnded);
  const prevPlayerStateRef = useRef<string>('IDLE');
  const wasConnectedRef = useRef(false);

  descriptorRef.current = descriptor;
  activeSubIdRef.current = activeSubId;
  onDisconnectResumeRef.current = onDisconnectResume;
  onRemoteEndedRef.current = onRemoteEnded;

  const revokeActiveGrant = useCallback(() => {
    if (activeGrantRef.current) {
      revokeCastToken(activeGrantRef.current.token);
      activeGrantRef.current = null;
    }
    trackIdMapRef.current.clear();
  }, []);

  // Load media descriptor onto an active Google Cast session
  const loadMediaOnSession = useCallback(
    async (
      session: CastSessionInstance,
      startSec: number,
      mode: PlaybackMode
    ): Promise<void> => {
      const castMedia = window.chrome?.cast?.media;
      const castImg = window.chrome?.cast?.Image;
      if (!castMedia || !castImg) {
        throw new Error('Google Cast framework is still initializing. Please try again.');
      }

      const desc = descriptorRef.current;
      if (!desc.isCastable) {
        throw new Error(desc.unsupportedReason || 'This video source cannot be cast.');
      }

      setCastError(null);
      setCastLoadFailed(false);
      setCastConnecting(true);

      let contentUrl = '';
      let posterUrl = desc.posterUrl;
      let subtitleTracks: Array<{ id: string; label: string; url: string; lang: string }> = [];

      if (desc.tokenPayload) {
        revokeActiveGrant();
        const grant = await createCastToken(desc.tokenPayload);
        activeGrantRef.current = grant;
        castTranscodeOffsetRef.current = mode === 'direct' ? 0 : Math.max(0, startSec);

        if (mode === 'direct') {
          contentUrl = toAbsoluteCastUrl(grant.streamUrl);
        } else if (mode === 'audio-remux') {
          contentUrl = toAbsoluteCastUrl(`${grant.audioRemuxUrl}&start=${Math.max(0, startSec).toFixed(1)}`);
        } else {
          contentUrl = toAbsoluteCastUrl(`${grant.transcodeUrl}&start=${Math.max(0, startSec).toFixed(1)}`);
        }

        if (!posterUrl && grant.thumbUrl) {
          posterUrl = toAbsoluteCastUrl(grant.thumbUrl);
        }
        subtitleTracks = grant.subtitles.map((s) => {
          const baseSubUrl = toAbsoluteCastUrl(s.url);
          const subUrl =
            mode !== 'direct' && startSec > 0.25
              ? `${baseSubUrl}${baseSubUrl.includes('?') ? '&' : '?'}offset=${startSec.toFixed(2)}`
              : baseSubUrl;
          return {
            id: s.id,
            label: s.language || s.name,
            url: subUrl,
            lang: toBcp47Lang(s.language || s.name),
          };
        });
      } else if (desc.directUrl) {
        revokeActiveGrant();
        castTranscodeOffsetRef.current = 0;
        contentUrl = toAbsoluteCastUrl(desc.directUrl);
      } else {
        throw new Error('No network stream URL is available for casting.');
      }

      const contentType =
        mode === 'direct'
          ? inferCastMimeType(contentUrl, desc.mimeType, desc.isHls)
          : 'video/mp4';

      const mediaInfo = new castMedia.MediaInfo(contentUrl, contentType);
      mediaInfo.streamType = castMedia.StreamType.BUFFERED;

      const metadata = new castMedia.GenericMediaMetadata();
      metadata.title = desc.title;
      if (desc.subtitle) metadata.subtitle = desc.subtitle;
      if (posterUrl) {
        try {
          const absPoster = toAbsoluteCastUrl(posterUrl);
          metadata.images = [new castImg(absPoster)];
        } catch {
          // skip invalid poster url
        }
      }
      mediaInfo.metadata = metadata;

      // Map WebVTT subtitles for Default Media Receiver
      trackIdMapRef.current.clear();
      const activeTrackIds: number[] = [];
      if (subtitleTracks.length > 0) {
        const tracks = subtitleTracks.map((sub, idx) => {
          const numericId = idx + 1;
          trackIdMapRef.current.set(`drive:${sub.id}`, numericId);
          trackIdMapRef.current.set(`room:${sub.id}`, numericId);
          if (
            activeSubIdRef.current === `drive:${sub.id}` ||
            activeSubIdRef.current === `room:${sub.id}`
          ) {
            activeTrackIds.push(numericId);
          }
          const track = new castMedia.Track(numericId, castMedia.TrackType.TEXT);
          track.trackContentId = sub.url;
          track.trackContentType = 'text/vtt';
          track.subtype = castMedia.TextTrackType.SUBTITLES;
          track.name = sub.label;
          track.language = sub.lang;
          return track;
        });
        mediaInfo.tracks = tracks;

        const style = new castMedia.TextTrackStyle();
        style.backgroundColor = '#00000080';
        style.foregroundColor = '#FFFFFFFF';
        style.fontScale = 1.05;
        style.edgeType = 'DROP_SHADOW';
        mediaInfo.textTrackStyle = style;
      }

      const req = new castMedia.LoadRequest(mediaInfo);
      req.autoplay = true;
      req.currentTime = mode === 'direct' ? Math.max(0, startSec) : 0;
      if (activeTrackIds.length > 0) {
        req.activeTrackIds = activeTrackIds;
      }

      try {
        await session.loadMedia(req);
        setCastMode(mode);
        setCastLoadFailed(false);
        const device = session.getCastDevice();
        setCastDeviceName(device?.friendlyName || 'TV Display');
        setCastConnected(true);
        wasConnectedRef.current = true;
        lastRemoteTimeRef.current = Math.max(0, startSec);
        setRemoteTime(Math.max(0, startSec));
      } catch (err) {
        setCastLoadFailed(true);
        setCastError(
          mode === 'direct'
            ? 'The TV could not decode this format directly. Try Compatibility Mode on TV.'
            : normalizeCastError(err) || 'The TV could not load this stream.'
        );
      } finally {
        setCastConnecting(false);
      }
    },
    [revokeActiveGrant]
  );

  // Initialize Google Cast Sender SDK
  useEffect(() => {
    let cancelled = false;
    let pollTimer: number | null = null;
    let detachCastListeners: (() => void) | null = null;

    const setupFramework = () => {
      if (cancelled) return;
      const fw = window.cast?.framework;
      const chromeCast = window.chrome?.cast;
      if (!fw || !chromeCast) return;

      const ctx = fw.CastContext.getInstance();
      contextRef.current = ctx;

      if (!castSdkInitialized) {
        try {
          ctx.setOptions({
            receiverApplicationId: DEFAULT_MEDIA_RECEIVER_APP_ID,
            autoJoinPolicy: chromeCast.AutoJoinPolicy.ORIGIN_SCOPED,
          });
          castSdkInitialized = true;
        } catch {
          // ignore duplicate init errors
        }
      }

      const player = new fw.RemotePlayer();
      const controller = new fw.RemotePlayerController(player);
      remotePlayerRef.current = player;
      remoteControllerRef.current = controller;

      const syncCastState = () => {
        if (cancelled) return;
        const st = ctx.getCastState();
        setChromecastAvailable(st !== fw.CastState.NO_DEVICES_AVAILABLE);
        const connected = st === fw.CastState.CONNECTED;
        setCastConnected(connected);
        setCastConnecting(st === fw.CastState.CONNECTING);
        if (connected) {
          const dev = ctx.getCurrentSession()?.getCastDevice();
          setCastDeviceName(dev?.friendlyName || 'TV Display');
          wasConnectedRef.current = true;
        } else if (wasConnectedRef.current) {
          wasConnectedRef.current = false;
          const resumeAt = lastRemoteTimeRef.current;
          setCastDeviceName('');
          revokeActiveGrant();
          onDisconnectResumeRef.current?.(resumeAt);
        }
      };

      const onAnyChange = () => {
        if (cancelled) return;
        setRemoteIsPaused(Boolean(player.isPaused));
        const pos = castTranscodeOffsetRef.current + (Number(player.currentTime) || 0);
        if (player.isConnected && Number.isFinite(pos) && pos >= 0) {
          setRemoteTime(pos);
          if (pos > 0) lastRemoteTimeRef.current = pos;
        }
        if (Number.isFinite(player.duration) && player.duration > 0) {
          setRemoteDuration(player.duration);
        }
        if (Number.isFinite(player.volumeLevel)) {
          setRemoteVolume(player.volumeLevel);
        }
        setRemoteMuted(Boolean(player.isMuted));
        const st = String(player.playerState || 'IDLE');
        setRemotePlayerState(st);
        const idleReason = ctx.getCurrentSession()?.getMediaSession()?.idleReason;
        if (
          prevPlayerStateRef.current === 'PLAYING' &&
          st === 'IDLE' &&
          player.isConnected &&
          idleReason === 'FINISHED'
        ) {
          onRemoteEndedRef.current?.();
        }
        prevPlayerStateRef.current = st;
      };

      ctx.addEventListener(fw.CastContextEventType.CAST_STATE_CHANGED, syncCastState);
      controller.addEventListener(fw.RemotePlayerEventType.ANY_CHANGE, onAnyChange);

      setCastSdkReady(true);
      syncCastState();

      detachCastListeners = () => {
        try {
          ctx.removeEventListener(fw.CastContextEventType.CAST_STATE_CHANGED, syncCastState);
          controller.removeEventListener(fw.RemotePlayerEventType.ANY_CHANGE, onAnyChange);
        } catch {
          // ignore
        }
      };
    };

    if (window.cast?.framework && window.chrome?.cast) {
      setupFramework();
    } else {
      const prevCallback = window.__onGCastApiAvailable;
      window.__onGCastApiAvailable = (isAvailable: boolean) => {
        prevCallback?.(isAvailable);
        if (isAvailable) setupFramework();
      };
      // Gentle fallback poll in case SDK finishes loading before callback swap
      let attempts = 0;
      pollTimer = window.setInterval(() => {
        attempts += 1;
        if (window.cast?.framework && window.chrome?.cast) {
          if (pollTimer) window.clearInterval(pollTimer);
          setupFramework();
        } else if (attempts >= 12 && pollTimer) {
          window.clearInterval(pollTimer);
        }
      }, 800);
    }

    return () => {
      cancelled = true;
      if (pollTimer) window.clearInterval(pollTimer);
      detachCastListeners?.();
    };
  }, [revokeActiveGrant]);

  // Detect Apple AirPlay (WebKit) and W3C RemotePlayback API
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const cleanups: Array<() => void> = [];

    if (typeof video.webkitShowPlaybackTargetPicker === 'function') {
      const onAvailability = (evt: Event) => {
        const avail = (evt as Event & { availability?: string }).availability;
        setAirplayAvailable(avail === 'available');
      };
      const onWireless = () => {
        setAirplayActive(Boolean(video.webkitCurrentPlaybackTargetIsWireless));
      };
      video.addEventListener('webkitplaybacktargetavailabilitychanged', onAvailability);
      video.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWireless);
      setAirplayActive(Boolean(video.webkitCurrentPlaybackTargetIsWireless));
      // Safari exposes the picker button whenever the API exists on iOS/macOS
      setAirplayAvailable(true);
      cleanups.push(() => {
        video.removeEventListener('webkitplaybacktargetavailabilitychanged', onAvailability);
        video.removeEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWireless);
      });
    } else if (video.remote && typeof video.remote.watchAvailability === 'function') {
      let watchId: number | null = null;
      video.remote
        .watchAvailability((avail) => {
          setAirplayAvailable(avail);
        })
        .then((id) => {
          watchId = id;
        })
        .catch(() => {
          // Browsers may reject watchAvailability when disabled in settings
        });
      const onConnect = () => setAirplayActive(video.remote?.state === 'connected');
      video.remote.addEventListener('connect', onConnect);
      video.remote.addEventListener('disconnect', onConnect);
      cleanups.push(() => {
        if (watchId !== null) {
          video.remote?.cancelWatchAvailability(watchId).catch(() => {});
        }
        video.remote?.removeEventListener('connect', onConnect);
        video.remote?.removeEventListener('disconnect', onConnect);
      });
    }

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [videoRef]);

  // Revoke active cast grant cleanly on unmount
  useEffect(() => {
    return () => {
      const ctx = contextRef.current;
      if (ctx?.getCurrentSession()) {
        try {
          ctx.endCurrentSession(true);
        } catch {
          // ignore
        }
      }
      revokeActiveGrant();
    };
  }, [revokeActiveGrant]);

  const startChromecast = useCallback(
    async (startSec: number, mode: PlaybackMode = 'direct') => {
      const ctx = contextRef.current;
      if (!ctx) {
        setCastError('Chromecast requires Google Chrome or a Cast-enabled browser on HTTPS.');
        return false;
      }
      setCastError(null);
      setCastLoadFailed(false);

      try {
        let session = ctx.getCurrentSession();
        if (!session) {
          setCastConnecting(true);
          await ctx.requestSession();
          session = ctx.getCurrentSession();
        }
        if (!session) {
          setCastConnecting(false);
          return false;
        }
        await loadMediaOnSession(session, startSec, mode);
        return true;
      } catch (err) {
        setCastConnecting(false);
        const msg = normalizeCastError(err);
        if (msg) setCastError(msg);
        return false;
      }
    },
    [loadMediaOnSession]
  );

  const stopChromecast = useCallback((): number => {
    const resumeAt = lastRemoteTimeRef.current;
    const ctx = contextRef.current;
    if (ctx) {
      try {
        ctx.endCurrentSession(true);
      } catch {
        // ignore
      }
    }
    wasConnectedRef.current = false;
    setCastConnected(false);
    setCastConnecting(false);
    setCastDeviceName('');
    setCastError(null);
    setCastLoadFailed(false);
    setCastMode('direct');
    castTranscodeOffsetRef.current = 0;
    revokeActiveGrant();
    return resumeAt;
  }, [revokeActiveGrant]);

  const castReloadMode = useCallback(
    async (mode: PlaybackMode, startSec?: number) => {
      const session = contextRef.current?.getCurrentSession();
      if (!session) return;
      await loadMediaOnSession(session, startSec ?? lastRemoteTimeRef.current, mode);
    },
    [loadMediaOnSession]
  );

  const castTogglePlay = useCallback(() => {
    remoteControllerRef.current?.playOrPause();
  }, []);

  const castSeekTo = useCallback(
    async (targetSec: number) => {
      const player = remotePlayerRef.current;
      const controller = remoteControllerRef.current;
      if (!player || !controller) return;
      if (castMode !== 'direct') {
        await castReloadMode(castMode, targetSec);
        return;
      }
      const clamped = Math.max(0, targetSec);
      player.currentTime = clamped;
      lastRemoteTimeRef.current = clamped;
      setRemoteTime(clamped);
      controller.seek();
    },
    [castMode, castReloadMode]
  );

  const castSetVolume = useCallback((vol: number) => {
    const player = remotePlayerRef.current;
    const controller = remoteControllerRef.current;
    if (!player || !controller) return;
    player.volumeLevel = Math.min(1, Math.max(0, vol));
    setRemoteVolume(player.volumeLevel);
    controller.setVolumeLevel();
  }, []);

  const castToggleMute = useCallback(() => {
    remoteControllerRef.current?.muteOrUnmute();
  }, []);

  const castSelectSubtitle = useCallback((subId: string) => {
    const session = contextRef.current?.getCurrentSession();
    const mediaSession = session?.getMediaSession();
    const EditReq = window.chrome?.cast?.media?.EditTracksInfoRequest;
    if (!mediaSession || !EditReq) return;
    const numericId = subId === 'off' ? undefined : trackIdMapRef.current.get(subId);
    const req = new EditReq(numericId ? [numericId] : []);
    mediaSession.editTracksInfo(req);
  }, []);

  const openAirPlayPicker = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    setCastError(null);
    if (typeof video.webkitShowPlaybackTargetPicker === 'function') {
      try {
        video.webkitShowPlaybackTargetPicker();
      } catch {
        setCastError('Unable to open AirPlay device picker.');
      }
      return;
    }
    if (video.remote && typeof video.remote.prompt === 'function') {
      try {
        await video.remote.prompt();
      } catch {
        // User dismissed or no devices available
      }
      return;
    }
    setCastError('AirPlay is available in Safari on macOS, iPhone, and iPad.');
  }, [videoRef]);

  return {
    castSdkReady,
    chromecastAvailable,
    castConnected,
    castConnecting,
    castDeviceName,
    castMode,
    castLoadFailed,
    castError,
    clearCastError: () => setCastError(null),

    remoteIsPaused,
    remoteTime,
    remoteDuration,
    remoteVolume,
    remoteMuted,
    remotePlayerState,

    airplayAvailable,
    airplayActive,
    isCastingAny: castConnected || airplayActive,

    startChromecast,
    stopChromecast,
    castReloadMode,
    castTogglePlay,
    castSeekTo,
    castSetVolume,
    castToggleMute,
    castSelectSubtitle,
    openAirPlayPicker,
  };
}
