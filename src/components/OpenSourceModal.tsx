import { useRef, useState } from 'react';
import { FileVideo, Link2, Upload, Users, X } from 'lucide-react';
import { CustomPlaybackSource } from '../types';

interface OpenSourceModalProps {
  onClose: () => void;
  onPlayCustom: (source: CustomPlaybackSource) => void;
  onJoinRoomCode: (code: string) => void;
  initialTab?: 'local' | 'url' | 'room';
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

export function OpenSourceModal({
  onClose,
  onPlayCustom,
  onJoinRoomCode,
  initialTab = 'local',
}: OpenSourceModalProps) {
  const [tab, setTab] = useState<'local' | 'url' | 'room'>(initialTab);
  const [urlInput, setUrlInput] = useState('');
  const [urlTitle, setUrlTitle] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [attachedSubFile, setAttachedSubFile] = useState<File | null>(null);

  const videoInputRef = useRef<HTMLInputElement>(null);
  const subInputRef = useRef<HTMLInputElement>(null);

  const launchLocalFile = async (file: File) => {
    setError(null);
    const objectUrl = URL.createObjectURL(file);
    let localSubtitleUrl: string | undefined;
    let localSubtitleLabel: string | undefined;
    if (attachedSubFile) {
      try {
        const text = await attachedSubFile.text();
        localSubtitleUrl = convertSrtToVttBlob(text);
        localSubtitleLabel = attachedSubFile.name.replace(/\.(srt|vtt)$/i, '');
      } catch {
        // Ignore bad subtitle
      }
    }
    const cleanTitle = file.name.replace(/\.(mp4|m4v|mov|webm|mkv|avi|ogv|ts|m2ts)$/i, '');
    onPlayCustom({
      sourceKind: 'local',
      title: cleanTitle || file.name,
      url: objectUrl,
      mimeType: file.type || undefined,
      localSubtitleUrl,
      localSubtitleLabel,
    });
  };

  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = urlInput.trim();
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      setError('Please enter a valid video or HLS stream URL.');
      return;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      setError('Only http and https URLs are supported.');
      return;
    }
    const isHls = /\.m3u8(\?|$)/i.test(trimmed);
    let localSubtitleUrl: string | undefined;
    let localSubtitleLabel: string | undefined;
    if (attachedSubFile) {
      try {
        const text = await attachedSubFile.text();
        localSubtitleUrl = convertSrtToVttBlob(text);
        localSubtitleLabel = attachedSubFile.name.replace(/\.(srt|vtt)$/i, '');
      } catch {
        // ignore
      }
    }
    const inferredTitle =
      urlTitle.trim() ||
      decodeURIComponent(parsed.pathname.split('/').pop() || 'Network Stream').replace(
        /\.(mp4|webm|mov|m3u8)$/i,
        ''
      );

    onPlayCustom({
      sourceKind: 'url',
      title: inferredTitle,
      url: trimmed,
      isHls,
      localSubtitleUrl,
      localSubtitleLabel,
    });
  };

  const handleRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length !== 6) {
      setError('Enter a valid 6-character room code.');
      return;
    }
    onJoinRoomCode(cleaned);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Open media source or join room"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#111114] border border-white/12 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-5 border-b border-white/8 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-[#f5f5f7]">
            Open Video Source
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-full text-[#9ca3af] hover:text-[#f5f5f7] hover:bg-white/8 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tab strip */}
        <div className="px-6 pt-5">
          <div className="grid grid-cols-3 p-1 rounded-lg bg-[#050505] border border-white/8 gap-1">
            {(
              [
                { id: 'local', label: 'Local File', icon: FileVideo },
                { id: 'url', label: 'Stream URL', icon: Link2 },
                { id: 'room', label: 'Join Room', icon: Users },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  setError(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  tab === id
                    ? 'bg-white/14 text-[#f5f5f7]'
                    : 'text-[#9ca3af] hover:text-[#f5f5f7]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-6 space-y-4">
          {tab === 'local' && (
            <>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) void launchLocalFile(dropped);
                }}
                onClick={() => videoInputRef.current?.click()}
                className={`rounded-xl border border-dashed p-8 text-center transition-colors cursor-pointer ${
                  isDragging
                    ? 'border-[#f2a93b] bg-[#f2a93b]/10'
                    : 'border-white/20 bg-[#050505]/70 hover:border-white/35'
                }`}
              >
                <Upload className="w-7 h-7 text-[#f2a93b] mx-auto mb-3" aria-hidden="true" />
                <p className="text-sm font-medium text-[#f5f5f7]">
                  Drop a video file here or click to browse
                </p>
                <p className="text-xs text-[#9ca3af] mt-1">
                  MP4, WebM, MOV, M4V, MKV · Plays directly in this browser
                </p>
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/*,.mkv,.avi,.mov,.mp4,.webm,.m4v"
                  className="hidden"
                  onChange={(e) => {
                    const picked = e.target.files?.[0];
                    if (picked) void launchLocalFile(picked);
                  }}
                />
              </div>
              <p className="text-[11px] text-[#71717a]">
                Local files stay private on your device and are never uploaded.
              </p>
            </>
          )}

          {tab === 'url' && (
            <form onSubmit={handleUrlSubmit} className="space-y-4">
              <div>
                <label htmlFor="stream-url" className="block text-xs text-[#9ca3af] mb-1.5">
                  Direct video or HLS (.m3u8) URL
                </label>
                <input
                  id="stream-url"
                  type="url"
                  required
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://example.com/movie.m3u8 or .mp4"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#050505] border border-white/12 text-sm text-[#f5f5f7] placeholder:text-[#71717a] focus:border-[#f2a93b] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="stream-title" className="block text-xs text-[#9ca3af] mb-1.5">
                  Title (optional)
                </label>
                <input
                  id="stream-title"
                  type="text"
                  value={urlTitle}
                  onChange={(e) => setUrlTitle(e.target.value)}
                  placeholder="Movie Night Stream"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#050505] border border-white/12 text-sm text-[#f5f5f7] placeholder:text-[#71717a] focus:border-[#f2a93b] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-sm font-semibold transition-colors cursor-pointer"
              >
                Play Stream
              </button>
            </form>
          )}

          {tab === 'room' && (
            <form onSubmit={handleRoomSubmit} className="space-y-4">
              <div>
                <label htmlFor="join-code" className="block text-xs text-[#9ca3af] mb-1.5">
                  6-character Watch Together code
                </label>
                <input
                  id="join-code"
                  type="text"
                  maxLength={6}
                  required
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="K7M9PX"
                  className="w-full px-4 py-3 rounded-lg bg-[#050505] border border-white/12 text-center font-mono text-xl tracking-[0.25em] text-[#f5f5f7] placeholder:text-[#52525b] focus:border-[#f2a93b] focus:outline-none uppercase"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-sm font-semibold transition-colors cursor-pointer"
              >
                Join Watch Party
              </button>
            </form>
          )}

          {tab !== 'room' && (
            <div className="pt-3 border-t border-white/8 flex items-center justify-between gap-3">
              <span className="text-xs text-[#9ca3af] truncate">
                {attachedSubFile
                  ? `Subtitle: ${attachedSubFile.name}`
                  : 'Optional: attach .srt or .vtt subtitles'}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {attachedSubFile && (
                  <button
                    type="button"
                    onClick={() => setAttachedSubFile(null)}
                    className="text-xs text-[#9ca3af] hover:text-rose-400 cursor-pointer"
                  >
                    Remove
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => subInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-md bg-white/8 hover:bg-white/14 text-xs text-[#f5f5f7] cursor-pointer"
                >
                  Choose file
                </button>
              </div>
              <input
                ref={subInputRef}
                type="file"
                accept=".srt,.vtt"
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files?.[0];
                  if (picked) setAttachedSubFile(picked);
                }}
              />
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs text-rose-300">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
