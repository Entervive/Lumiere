import { useEffect, useState } from 'react';
import { ArrowRight, Download, Lock, MonitorPlay, Smartphone, Tv, Users } from 'lucide-react';
import heroBackdrop from '../assets/images/cinema_connect_hero_1797840438164.webp';
import archiveShelfImg from '../assets/images/landing_archive_shelf_1797844833034.webp';
import watchTogetherImg from '../assets/images/landing_watch_together_1797844830909.webp';
import playbackLensImg from '../assets/images/landing_playback_lens_1797844832688.webp';
import { GoogleSignInButton } from './GoogleSignInButton';

type OpenSourceTab = 'local' | 'url' | 'room';

interface SignedOutLandingProps {
  onSignIn: () => void;
  onOpenSource?: (tab?: OpenSourceTab) => void;
  isSigningIn: boolean;
  notice?: string | null;
}

function ImageWithFallback({
  src,
  alt,
  className,
  fallbackClassName,
  priority = false,
}: {
  src: string;
  alt: string;
  className: string;
  fallbackClassName: string;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return <div className={fallbackClassName} aria-hidden="true" />;
  }

  return (
    <img
      src={src}
      alt={alt}
      width={1376}
      height={768}
      decoding="async"
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

const GROUPING_EXAMPLES = [
  {
    source: 'Star Trek Enterprise Season 1–4',
    result: '1 series · 97 episodes',
  },
  {
    source: 'Star Trek DS9 Season 4 Extras',
    result: 'Extras shelf',
  },
  {
    source: 'Star.Trek.Generations.1994.1080p.mkv',
    result: 'Movie · 1994 · Cached poster',
  },
];

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Connect Drive and pick folders',
    description:
      'Sign in with read-only Google Drive access and select the movie or TV folders you want to browse.',
  },
  {
    step: '02',
    title: 'Automatic grouping and artwork',
    description:
      'Seasons merge into one series, extras stay out of your movie grid, and IMDb or TVMaze posters cache locally.',
  },
  {
    step: '03',
    title: 'Press play or share a room link',
    description:
      'Stream directly with subtitle controls and audio boost, or invite friends into a synced Watch Together room.',
  },
];

const SPECS = [
  { label: 'Video formats', value: 'MP4, MKV, WebM, MOV, AVI' },
  { label: 'Media sources', value: 'Google Drive, HLS, Direct URL, Local file' },
  { label: 'Subtitles', value: 'SRT & WebVTT with offset & styling' },
  { label: 'License', value: 'MIT Open Source' },
];

const ANDROID_APK_URL =
  'https://github.com/Entervive/Lumiere/releases/download/android-latest/lumaire-android.apk';
const TV_APK_URL =
  'https://github.com/Entervive/Lumiere/releases/download/android-latest/lumaire-tv.apk';
const RELEASES_URL =
  'https://github.com/Entervive/Lumiere/releases/tag/android-latest';

export function SignedOutLanding({
  onSignIn,
  onOpenSource,
  isSigningIn,
  notice,
}: SignedOutLandingProps) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 24);
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <div className="min-h-screen w-full bg-[#050505] text-[#f5f5f7] flex flex-col">
      {/* Three-zone sticky top navigation bar */}
      <header
        className={`sticky top-0 z-40 h-16 w-full transition-colors duration-200 ${
          scrolled
            ? 'bg-[#050505]/92 backdrop-blur-md border-b border-white/10'
            : 'bg-gradient-to-b from-[#050505]/85 to-transparent border-b border-transparent'
        }`}
      >
        <div className="max-w-[1440px] mx-auto h-full px-6 sm:px-10 lg:px-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-xl font-semibold tracking-tight text-[#f5f5f7] whitespace-nowrap shrink-0"
          >
            Lumaire
          </a>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-8 text-sm text-[#b4b7bf]"
          >
            <a
              href="#features"
              className="hover:text-[#f5f5f7] hover:underline underline-offset-4 decoration-white/30 transition-colors whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <a
              href="#watch-together"
              className="hover:text-[#f5f5f7] hover:underline underline-offset-4 decoration-white/30 transition-colors whitespace-nowrap shrink-0"
            >
              Watch Together
            </a>
            <a
              href="#playback"
              className="hover:text-[#f5f5f7] hover:underline underline-offset-4 decoration-white/30 transition-colors whitespace-nowrap shrink-0"
            >
              Playback
            </a>
            <a
              href="#privacy"
              className="hover:text-[#f5f5f7] hover:underline underline-offset-4 decoration-white/30 transition-colors whitespace-nowrap shrink-0"
            >
              Privacy
            </a>
            <a
              href="#apps"
              className="hover:text-[#f5f5f7] hover:underline underline-offset-4 decoration-white/30 transition-colors whitespace-nowrap shrink-0"
            >
              Apps
            </a>
          </nav>

          <button
            type="button"
            onClick={onSignIn}
            disabled={isSigningIn}
            className="px-4 h-10 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] disabled:opacity-60 text-[#050505] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {isSigningIn ? 'Connecting…' : 'Sign in'}
          </button>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero section */}
        <section className="relative min-h-[calc(100svh-4rem)] max-h-[920px] flex items-center overflow-hidden -mt-16 pt-16">
          <div className="absolute inset-0 z-0 pointer-events-none">
            <ImageWithFallback
              src={heroBackdrop}
              alt="Dark private screening room illuminated by a warm amber projector beam"
              className="w-full h-full object-cover object-center opacity-75"
              fallbackClassName="w-full h-full bg-[radial-gradient(ellipse_at_75%_28%,rgba(242,169,59,0.22),transparent_55%),linear-gradient(135deg,#050505_0%,#111114_100%)]"
              priority
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#050505] via-[#050505]/84 to-[#050505]/28" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#050505] via-transparent to-[#050505]/60" />
          </div>

          <div className="relative z-10 max-w-[1440px] w-full mx-auto px-6 sm:px-10 lg:px-16 py-20 lg:py-24">
            <div className="max-w-2xl">
              <p className="text-sm text-[#b4b7bf] mb-5 flex flex-wrap items-center gap-2">
                <span className="text-[#f2a93b] font-medium">lumaire.entervive.pl</span>
                <span aria-hidden="true">·</span>
                <span>Personal cloud cinema</span>
              </p>

              <h1
                className="font-display font-semibold tracking-tight text-[#f5f5f7] leading-[1.05] mb-6"
                style={{ fontSize: 'clamp(2.5rem, 5vw, 4.15rem)' }}
              >
                Your Google Drive, turned into a private cinema.
              </h1>

              <p className="text-base sm:text-lg text-[#b4b7bf] leading-relaxed max-w-[60ch] mb-9">
                Connect your Drive in read-only mode to group movies and series automatically,
                cache posters and episode stills, transcode MKV files on the fly, and host synced
                watch nights from a single link.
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
                    onClick={() => onOpenSource('local')}
                    className="px-5 h-[46px] rounded-lg bg-[#111114]/85 hover:bg-[#1a1a1f] border border-white/15 text-sm font-medium text-[#f5f5f7] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Open file or join room
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#9ca3af]">
                <span>Read-only Drive access</span>
                <span aria-hidden="true">·</span>
                <span>Optional cross-device sync</span>
                <span aria-hidden="true">·</span>
                <a
                  href="#apps"
                  className="text-[#f2a93b] hover:text-[#f5b95b] transition-colors inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Android &amp; Google TV APKs
                </a>
              </div>

              {notice && (
                <div
                  role="alert"
                  className="mt-6 max-w-lg px-4 py-3 rounded-lg bg-[#18181d]/95 border border-[#f2a93b]/40 text-sm text-[#f5f5f7]"
                >
                  {notice}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Core capabilities — asymmetric editorial bento grid */}
        <section id="features" className="scroll-mt-20 border-t border-white/8">
          <div className="max-w-[1440px] mx-auto px-6 sm:px-10 lg:px-16 py-20 lg:py-28">
            <div className="max-w-2xl mb-12 lg:mb-14">
              <h2
                className="font-display font-semibold tracking-tight text-[#f5f5f7] leading-tight mb-4"
                style={{ fontSize: 'clamp(1.75rem, 3vw, 2.5rem)' }}
              >
                Built for folders you already own.
              </h2>
              <p className="text-base text-[#9ca3af] leading-relaxed">
                No home server to maintain, no transcoding appliance in the closet, and no
                algorithm deciding what sits at the top of your screen.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* 01. Automatic library grouping (wide) */}
              <article className="lg:col-span-7 rounded-2xl overflow-hidden bg-[#0c0c0f] border border-white/10 flex flex-col">
                <div className="relative h-64 sm:h-72 overflow-hidden">
                  <ImageWithFallback
                    src={archiveShelfImg}
                    alt="Minimalist dark shelving lit by a warm amber linear light strip"
                    className="w-full h-full object-cover object-center"
                    fallbackClassName="w-full h-full bg-[radial-gradient(ellipse_at_40%_60%,rgba(242,169,59,0.16),transparent_60%),#111114]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0c0c0f] via-[#0c0c0f]/35 to-transparent" />
                </div>

                <div className="p-7 sm:p-9 pt-2 flex-1 flex flex-col justify-between gap-7">
                  <div>
                    <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#f5f5f7] mb-3">
                      01. Automatic library grouping
                    </h3>
                    <p className="text-sm sm:text-base text-[#9ca3af] leading-relaxed max-w-[58ch]">
                      Messy release filenames and split season folders collapse into clean series
                      and movie entries. Extras stay out of your film shelf, and posters and
                      episode stills from IMDb and TVMaze cache on disk so they load instantly on
                      every visit.
                    </p>
                  </div>

                  <div className="border-t border-white/10 pt-5 space-y-3">
                    {GROUPING_EXAMPLES.map((row) => (
                      <div
                        key={row.source}
                        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs sm:text-sm"
                      >
                        <span className="font-mono text-[#b4b7bf] truncate">{row.source}</span>
                        <span className="text-[#f2a93b] whitespace-nowrap shrink-0 tabular-nums">
                          {row.result}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </article>

              {/* 02. Watch Together rooms */}
              <article
                id="watch-together"
                className="scroll-mt-24 lg:col-span-5 rounded-2xl overflow-hidden bg-[#0c0c0f] border border-white/10 flex flex-col"
              >
                <div className="relative h-64 sm:h-72 overflow-hidden">
                  <ImageWithFallback
                    src={watchTogetherImg}
                    alt="Two viewers watching a projected film together in a dark room"
                    className="w-full h-full object-cover object-center"
                    fallbackClassName="w-full h-full bg-[radial-gradient(ellipse_at_60%_40%,rgba(242,169,59,0.18),transparent_60%),#111114]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0c0c0f] via-[#0c0c0f]/35 to-transparent" />
                </div>

                <div className="p-7 sm:p-9 pt-2 flex-1 flex flex-col justify-between gap-6">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-[#9ca3af] mb-2.5">
                      <Users className="w-3.5 h-3.5 text-[#f2a93b]" aria-hidden="true" />
                      <span>Temporary room codes · Shared pause &amp; seek</span>
                    </div>
                    <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#f5f5f7] mb-3">
                      02. Watch Together rooms
                    </h3>
                    <p className="text-sm sm:text-base text-[#9ca3af] leading-relaxed">
                      Create an invite link straight from the player. Friends watch in sync with
                      live side chat, floating reactions, and shared playback controls—no Google
                      Drive account required for guests.
                    </p>
                  </div>

                  {onOpenSource && (
                    <div>
                      <button
                        type="button"
                        onClick={() => onOpenSource('room')}
                        className="inline-flex items-center gap-2 text-sm font-medium text-[#f2a93b] hover:text-[#f5b95b] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span>Join with room code</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              </article>

              {/* 03. Expanded playback engine */}
              <article
                id="playback"
                className="scroll-mt-24 lg:col-span-5 rounded-2xl overflow-hidden bg-[#0c0c0f] border border-white/10 flex flex-col"
              >
                <div className="relative h-60 sm:h-64 overflow-hidden">
                  <ImageWithFallback
                    src={playbackLensImg}
                    alt="Close-up of a matte black cinema projector lens with warm amber rim reflection"
                    className="w-full h-full object-cover object-center"
                    fallbackClassName="w-full h-full bg-[radial-gradient(ellipse_at_50%_50%,rgba(242,169,59,0.16),transparent_60%),#111114]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0c0c0f] via-[#0c0c0f]/35 to-transparent" />
                </div>

                <div className="p-7 sm:p-9 pt-2 flex-1 flex flex-col justify-between gap-6">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-[#9ca3af] mb-2.5">
                      <MonitorPlay className="w-3.5 h-3.5 text-[#f2a93b]" aria-hidden="true" />
                      <span>MKV transcoding · Audio boost · Subtitles</span>
                    </div>
                    <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#f5f5f7] mb-3">
                      03. Expanded playback
                    </h3>
                    <p className="text-sm sm:text-base text-[#9ca3af] leading-relaxed">
                      Stream MP4, WebM, MOV, HLS streams, or local files directly—and let on-the-fly
                      remuxing handle MKV and tricky codecs. Adjust subtitle size, color, timing
                      offset, volume boost, and picture balance mid-scene.
                    </p>
                  </div>

                  {onOpenSource && (
                    <div>
                      <button
                        type="button"
                        onClick={() => onOpenSource('local')}
                        className="inline-flex items-center gap-2 text-sm font-medium text-[#f2a93b] hover:text-[#f5b95b] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span>Open local file or URL</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              </article>

              {/* 04. Private by design (wide calm panel) */}
              <article
                id="privacy"
                className="scroll-mt-24 lg:col-span-7 rounded-2xl bg-[#0c0c0f] border border-white/10 p-7 sm:p-9 lg:p-11 flex flex-col justify-between gap-8"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs text-[#9ca3af] mb-2.5">
                    <Lock className="w-3.5 h-3.5 text-[#f2a93b]" aria-hidden="true" />
                    <span>No ads or tracking · Self-hostable</span>
                  </div>
                  <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#f5f5f7] mb-3">
                    04. Private by architecture
                  </h3>
                  <p className="text-sm sm:text-base text-[#9ca3af] leading-relaxed max-w-[60ch]">
                    Lumaire reads only what you choose to share and never uploads your videos to a
                    third-party service. The entire codebase is published under the MIT License so
                    you can inspect or host your own copy.
                  </p>
                </div>

                <div className="border-t border-white/10 divide-y divide-white/8">
                  <div className="py-4 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1.5">
                    <h4 className="text-sm font-medium text-[#f5f5f7]">Read-only Drive scope</h4>
                    <p className="text-sm text-[#9ca3af] sm:text-right max-w-md">
                      Never modifies, renames, moves, or deletes files in your Google Drive.
                    </p>
                  </div>
                  <div className="py-4 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1.5">
                    <h4 className="text-sm font-medium text-[#f5f5f7]">In-memory credentials</h4>
                    <p className="text-sm text-[#9ca3af] sm:text-right max-w-md">
                      Access tokens stay in memory only—never saved to browser storage or URLs.
                    </p>
                  </div>
                  <div className="py-4 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1.5">
                    <h4 className="text-sm font-medium text-[#f5f5f7]">Owner-scoped sync</h4>
                    <p className="text-sm text-[#9ca3af] sm:text-right max-w-md">
                      Watch progress, Dimensions filters, and subtitle preferences stay local or
                      sync securely only to your own account.
                    </p>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* How it works — clean horizontal hairline steps */}
        <section className="border-t border-white/8">
          <div className="max-w-[1440px] mx-auto px-6 sm:px-10 lg:px-16 py-20 lg:py-24">
            <h2
              className="font-display font-semibold tracking-tight text-[#f5f5f7] mb-12"
              style={{ fontSize: 'clamp(1.6rem, 2.6vw, 2.15rem)' }}
            >
              From Drive folder to first screening
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-10 lg:gap-14">
              {WORKFLOW_STEPS.map((item) => (
                <div key={item.step} className="pt-6 border-t border-white/15">
                  <span className="font-mono text-xs text-[#f2a93b] tabular-nums block mb-3">
                    {item.step}
                  </span>
                  <h3 className="font-display text-lg font-semibold text-[#f5f5f7] mb-2.5">
                    {item.title}
                  </h3>
                  <p className="text-sm text-[#9ca3af] leading-relaxed">{item.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Native Android & Google TV downloads */}
        <section id="apps" className="scroll-mt-20 border-t border-white/8 bg-[#08080a]">
          <div className="max-w-[1440px] mx-auto px-6 sm:px-10 lg:px-16 py-16 lg:py-20">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
              <div className="max-w-2xl">
                <p className="text-xs font-medium text-[#f2a93b] mb-2.5">
                  Native apps · Built via GitHub Actions
                </p>
                <h2
                  className="font-display font-semibold tracking-tight text-[#f5f5f7] leading-tight"
                  style={{ fontSize: 'clamp(1.6rem, 2.8vw, 2.3rem)' }}
                >
                  Take Lumaire to your phone and Google TV.
                </h2>
                <p className="text-sm sm:text-base text-[#9ca3af] leading-relaxed mt-3">
                  Download the latest APK straight from GitHub Releases — no app store wait.
                  Enable <span className="text-[#f5f5f7]">Install unknown apps</span> when
                  sideloading.
                </p>
              </div>
              <a
                href={RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-[#b4b7bf] hover:text-[#f5f5f7] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                View release on GitHub
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="rounded-2xl bg-[#111114] border border-white/10 p-6 sm:p-7 flex flex-col justify-between gap-6">
                <div className="space-y-2.5">
                  <div className="inline-flex items-center gap-2 text-xs text-[#f2a93b] font-medium">
                    <Smartphone className="w-4 h-4" aria-hidden="true" />
                    Android Phone &amp; Tablet
                  </div>
                  <h3 className="font-display text-xl font-semibold text-[#f5f5f7]">
                    Lumaire for Android
                  </h3>
                  <p className="text-sm text-[#9ca3af] leading-relaxed">
                    Browse your Drive library, stream with subtitles and compatibility mode, cast
                    to Chromecast, and approve Google TV sign-in codes right from your phone.
                  </p>
                </div>
                <div>
                  <a
                    href={ANDROID_APK_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-5 h-11 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    Download Android APK
                  </a>
                </div>
              </div>

              <div className="rounded-2xl bg-[#111114] border border-white/10 p-6 sm:p-7 flex flex-col justify-between gap-6">
                <div className="space-y-2.5">
                  <div className="inline-flex items-center gap-2 text-xs text-[#f2a93b] font-medium">
                    <Tv className="w-4 h-4" aria-hidden="true" />
                    Google TV &amp; Android TV
                  </div>
                  <h3 className="font-display text-xl font-semibold text-[#f5f5f7]">
                    Lumaire for TV
                  </h3>
                  <p className="text-sm text-[#9ca3af] leading-relaxed">
                    10-foot OLED cinema interface built for your remote with QR code sign-in from
                    your phone, D-pad playback controls, and zero casting clutter.
                  </p>
                </div>
                <div>
                  <a
                    href={TV_APK_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-5 h-11 rounded-lg bg-white/10 hover:bg-white/16 border border-white/12 text-[#f5f5f7] text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    Download Google TV APK
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Supported formats quiet reference strip */}
        <section className="border-t border-white/8 bg-[#08080a]">
          <div className="max-w-[1440px] mx-auto px-6 sm:px-10 lg:px-16 py-12">
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
              {SPECS.map((spec) => (
                <div key={spec.label}>
                  <dt className="text-xs text-[#9ca3af] mb-1.5">{spec.label}</dt>
                  <dd className="text-sm font-medium text-[#f5f5f7] tabular-nums">{spec.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Closing invitation */}
        <section className="relative overflow-hidden border-t border-white/8">
          <div
            className="absolute inset-0 pointer-events-none bg-[radial-gradient(ellipse_at_50%_100%,rgba(242,169,59,0.14),transparent_62%)]"
            aria-hidden="true"
          />
          <div className="relative z-10 max-w-[1440px] mx-auto px-6 sm:px-10 lg:px-16 py-24 lg:py-28 text-center">
            <h2
              className="font-display font-semibold tracking-tight text-[#f5f5f7] max-w-2xl mx-auto leading-tight mb-4"
              style={{ fontSize: 'clamp(1.85rem, 3.2vw, 2.75rem)' }}
            >
              Ready when your library is.
            </h2>
            <p className="text-base text-[#9ca3af] max-w-xl mx-auto mb-8 leading-relaxed">
              Sign in with Google to browse your Drive folders on{' '}
              <span className="text-[#f5f5f7]">lumaire.entervive.pl</span>, or open a local video
              file right away without signing in.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5">
              <GoogleSignInButton
                onClick={onSignIn}
                isLoading={isSigningIn}
                label="Sign in with Google"
              />
              {onOpenSource && (
                <button
                  type="button"
                  onClick={() => onOpenSource('local')}
                  className="px-5 h-[46px] rounded-lg bg-[#111114] hover:bg-[#1a1a1f] border border-white/15 text-sm font-medium text-[#f5f5f7] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Open file or join room
                </button>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet footer */}
      <footer className="border-t border-white/10 bg-[#050505]">
        <div className="max-w-[1440px] mx-auto px-6 sm:px-10 lg:px-16 py-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-display font-semibold text-[#f5f5f7]">Lumaire</span>
            <span className="text-[#9ca3af]" aria-hidden="true">
              ·
            </span>
            <span className="text-[#9ca3af]">lumaire.entervive.pl</span>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#9ca3af]">
            <a href="#features" className="hover:text-[#f5f5f7] transition-colors whitespace-nowrap">
              Features
            </a>
            <a
              href="#watch-together"
              className="hover:text-[#f5f5f7] transition-colors whitespace-nowrap"
            >
              Watch Together
            </a>
            <a href="#playback" className="hover:text-[#f5f5f7] transition-colors whitespace-nowrap">
              Playback
            </a>
            <a href="#privacy" className="hover:text-[#f5f5f7] transition-colors whitespace-nowrap">
              Security
            </a>
            <a href="#apps" className="hover:text-[#f5f5f7] transition-colors whitespace-nowrap">
              Download Apps
            </a>
            <a href="/privacy" className="hover:text-[#f5f5f7] transition-colors whitespace-nowrap">
              Privacy Policy
            </a>
            <a href="/terms" className="hover:text-[#f5f5f7] transition-colors whitespace-nowrap">
              Terms of Service
            </a>
            {onOpenSource && (
              <button
                type="button"
                onClick={() => onOpenSource('room')}
                className="hover:text-[#f5f5f7] transition-colors cursor-pointer whitespace-nowrap"
              >
                Join room
              </button>
            )}
          </div>

          <p className="text-xs text-[#9ca3af] whitespace-nowrap">
            © 2026 Lumaire · MIT License
          </p>
        </div>
      </footer>
    </div>
  );
}
