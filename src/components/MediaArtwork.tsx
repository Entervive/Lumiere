import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Film } from 'lucide-react';

interface MediaArtworkProps {
  sessionId: string | null;
  fileId: string;
  hasThumbnail: boolean;
  title: string;
  year?: number;
  externalUrl?: string | null;
  className?: string;
  imgClassName?: string;
  variant?: 'card' | 'hero' | 'compact' | 'poster';
  onColorExtracted?: (rgb: string) => void;
  onImageDimensions?: (dims: { width: number; height: number; isExternal: boolean }) => void;
}

const FALLBACK_PALETTES = [
  ['#1c1712', '#3a2915', '#0b0b0d'],
  ['#131922', '#20364c', '#090b0f'],
  ['#1d1417', '#42222a', '#0b080a'],
  ['#121c19', '#1e3e37', '#090d0c'],
  ['#191620', '#332844', '#0a090d'],
  ['#1f1914', '#423020', '#0c0a09'],
];

function hashTitle(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) {
    h = (h * 31 + text.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function MediaArtwork({
  sessionId,
  fileId,
  hasThumbnail: _hasThumbnail,
  title,
  year,
  externalUrl,
  className = '',
  imgClassName = '',
  variant = 'card',
  onColorExtracted,
  onImageDimensions,
}: MediaArtworkProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [attemptIndex, setAttemptIndex] = useState(0);

  // Candidate cascade: official poster/backdrop -> Drive thumbnail/ffmpeg frame
  const candidates = useMemo(() => {
    const list: string[] = [];
    if (externalUrl) list.push(externalUrl);
    if (sessionId && fileId) {
      // Always include Drive proxy even if hasThumbnail flag was false (server falls back to ffmpeg frame grab)
      list.push(`/api/drive/thumb/${encodeURIComponent(sessionId)}/${encodeURIComponent(fileId)}`);
    }
    return list;
  }, [externalUrl, sessionId, fileId]);

  const activeSrc = candidates[attemptIndex] || null;
  const loaded = Boolean(activeSrc && loadedSrc === activeSrc);

  // Reset attempt index only when the underlying media source identity changes
  useEffect(() => {
    setAttemptIndex(0);
  }, [externalUrl, sessionId, fileId]);

  const palette = useMemo(() => {
    const idx = hashTitle(title || fileId) % FALLBACK_PALETTES.length;
    return FALLBACK_PALETTES[idx];
  }, [title, fileId]);

  const extractColor = useCallback(
    (img: HTMLImageElement) => {
      if (!onColorExtracted) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 24;
        canvas.height = 14;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 24, 14);
        const { data } = ctx.getImageData(0, 0, 24, 14);
        let r = 0;
        let g = 0;
        let b = 0;
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          if (lum > 24 && lum < 225) {
            r += data[i];
            g += data[i + 1];
            b += data[i + 2];
            count += 1;
          }
        }
        if (count > 0) {
          onColorExtracted(
            `${Math.round(r / count)}, ${Math.round(g / count)}, ${Math.round(b / count)}`
          );
        }
      } catch {
        // Ignore extraction failures
      }
    },
    [onColorExtracted]
  );

  // Handle images that are already cached/decoded synchronously before React attaches onLoad
  useEffect(() => {
    if (!activeSrc) return;
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setLoadedSrc(activeSrc);
      extractColor(img);
      onImageDimensions?.({
        width: img.naturalWidth,
        height: img.naturalHeight,
        isExternal: Boolean(externalUrl && activeSrc === externalUrl),
      });
    }
  }, [activeSrc, externalUrl, extractColor, onImageDimensions]);

  const handleLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    if (activeSrc) setLoadedSrc(activeSrc);
    extractColor(e.currentTarget);
    onImageDimensions?.({
      width: e.currentTarget.naturalWidth,
      height: e.currentTarget.naturalHeight,
      isExternal: Boolean(externalUrl && activeSrc === externalUrl),
    });
  };

  const handleError = () => {
    if (attemptIndex + 1 < candidates.length) {
      setAttemptIndex((i) => i + 1);
    } else {
      setAttemptIndex(candidates.length);
    }
  };

  const showFallback = !activeSrc;

  return (
    <div
      className={`relative overflow-hidden bg-[#111114] ${className}`}
      style={{
        backgroundImage: `radial-gradient(ellipse at 25% 20%, ${palette[1]} 0%, ${palette[0]} 52%, ${palette[2]} 100%)`,
      }}
    >
      {!showFallback && (
        <>
          {!loaded && <div className="absolute inset-0 lumaire-skeleton" aria-hidden="true" />}
          <img
            ref={imgRef}
            key={activeSrc}
            src={activeSrc}
            alt={title}
            loading={variant === 'hero' || variant === 'poster' ? 'eager' : 'lazy'}
            referrerPolicy="no-referrer"
            onLoad={handleLoad}
            onError={handleError}
            className={`w-full h-full object-cover transition-opacity duration-300 ${
              imgClassName || (variant === 'poster' ? 'object-top' : 'object-center')
            } ${loaded ? 'opacity-100' : 'opacity-0'}`}
          />
        </>
      )}

      {showFallback && variant !== 'hero' && (
        <div className="absolute inset-0 flex flex-col justify-between p-4">
          <div className="flex items-center justify-between text-white/30">
            <Film className={variant === 'compact' ? 'w-3.5 h-3.5' : 'w-4 h-4'} aria-hidden="true" />
            {year && (
              <span className="font-mono text-[11px] tabular-nums text-white/35">{year}</span>
            )}
          </div>
          {variant !== 'compact' && (
            <p className="font-display text-base sm:text-lg font-semibold leading-snug text-white/85 line-clamp-3">
              {title}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
