import { useState } from 'react';
import { Film, FolderLock, PlayCircle, SlidersHorizontal } from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';

const HERO_BACKDROP = '/src/assets/images/cinema_connect_hero_1797840438164.jpg';

interface SignedOutLandingProps {
  onSignIn: () => void;
  onOpenSource?: () => void;
  isSigningIn: boolean;
  notice?: string | null;
}

export function SignedOutLanding({
  onSignIn,
  onOpenSource,
  isSigningIn,
  notice,
}: SignedOutLandingProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="relative min-h-screen w-full bg-[#050505] text-[#f5f5f7] flex flex-col">
      {/* Full-bleed moody cinema backdrop */}
      <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none">
        {!imgFailed ? (
          <img
            src={HERO_BACKDROP}
            alt="Private dark screening room with warm projector light"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center opacity-70 scale-[1.02]"
          />
        ) : (
          <div className="w-full h-full bg-[radial-gradient(ellipse_at_75%_28%,rgba(242,169,59,0.22),transparent_52%),linear-gradient(135deg,#050505_0%,#111114_100%)]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#050505] via-[#050505]/82 to-[#050505]/35" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#050505] via-transparent to-[#050505]/55" />
      </div>

      {/* Minimal single-line header */}
      <header className="relative z-10 flex items-center justify-between px-6 sm:px-10 lg:px-16 py-6">
        <span className="font-display text-xl font-semibold tracking-tight text-[#f5f5f7] whitespace-nowrap shrink-0">
          Lumaire
        </span>
        <span className="text-xs text-[#9ca3af] whitespace-nowrap shrink-0">
          Personal cloud cinema
        </span>
      </header>

      {/* Editorial connect content */}
      <main className="relative z-10 flex-1 flex items-center px-6 sm:px-10 lg:px-16 pb-16 pt-6">
        <div className="max-w-2xl">
          <p className="text-sm text-[#f2a93b] font-medium mb-4 tracking-wide">
            Your library, not a feed
          </p>
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight text-[#f5f5f7] leading-[1.08] mb-6">
            Stream your Google Drive like a private cinema.
          </h1>
          <p className="text-base sm:text-lg text-[#b4b7bf] leading-relaxed max-w-xl mb-8">
            Connect Google Drive in read-only mode to organize your own movie and series folders,
            resume right where you left off, and stream video smoothly without running a home server.
          </p>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 mb-6">
            <GoogleSignInButton
              onClick={onSignIn}
              isLoading={isSigningIn}
              label="Sign in with Google"
            />
            {onOpenSource && (
              <button
                type="button"
                onClick={onOpenSource}
                className="px-5 h-[46px] rounded-lg bg-white/8 hover:bg-white/14 border border-white/12 text-sm font-medium text-[#f5f5f7] transition-colors cursor-pointer whitespace-nowrap"
              >
                Open file or join room
              </button>
            )}
          </div>
          <p className="text-xs text-[#9ca3af] mb-2">
            Read-only Drive access · Watch history stays in this browser
          </p>

          {notice && (
            <div
              role="alert"
              className="mt-4 max-w-lg px-4 py-3 rounded-lg bg-[#18181d]/95 border border-[#f2a93b]/40 text-sm text-[#f5f5f7]"
            >
              {notice}
            </div>
          )}

          {/* Capability summary — unboxed hairline grid */}
          <div className="mt-14 pt-8 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 max-w-3xl">
            <div>
              <FolderLock className="w-4 h-4 text-[#f2a93b] mb-2.5" aria-hidden="true" />
              <h2 className="text-sm font-medium text-[#f5f5f7] mb-1">Read-only Drive</h2>
              <p className="text-xs text-[#9ca3af] leading-relaxed">
                Pick folders to scan. Lumaire never modifies or deletes your files.
              </p>
            </div>
            <div>
              <PlayCircle className="w-4 h-4 text-[#f2a93b] mb-2.5" aria-hidden="true" />
              <h2 className="text-sm font-medium text-[#f5f5f7] mb-1">Up Next queue</h2>
              <p className="text-xs text-[#9ca3af] leading-relaxed">
                Pick up in-progress films or jump straight to the next episode.
              </p>
            </div>
            <div>
              <Film className="w-4 h-4 text-[#f2a93b] mb-2.5" aria-hidden="true" />
              <h2 className="text-sm font-medium text-[#f5f5f7] mb-1">Smart grouping</h2>
              <p className="text-xs text-[#9ca3af] leading-relaxed">
                Automatically groups seasons, episodes, resolutions, and subtitles.
              </p>
            </div>
            <div>
              <SlidersHorizontal className="w-4 h-4 text-[#f2a93b] mb-2.5" aria-hidden="true" />
              <h2 className="text-sm font-medium text-[#f5f5f7] mb-1">Dimensions</h2>
              <p className="text-xs text-[#9ca3af] leading-relaxed">
                Filter your library by pace, mood, and story complexity.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
