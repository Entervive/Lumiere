import { useState } from 'react';
import { ArrowLeft, Play, Users } from 'lucide-react';
import { PublicRoomResponse } from '../services/rooms';

import heroBackdrop from '../assets/images/cinema_connect_hero_1797840438164.webp';

const HERO_BACKDROP = heroBackdrop;

interface GuestJoinViewProps {
  room: PublicRoomResponse | null;
  isLoading: boolean;
  error: string | null;
  defaultName: string;
  onJoin: (displayName: string) => void;
  onBack: () => void;
}

export function GuestJoinView({
  room,
  isLoading,
  error,
  defaultName,
  onJoin,
  onBack,
}: GuestJoinViewProps) {
  const [name, setName] = useState(defaultName || '');
  const [thumbFailed, setThumbFailed] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onJoin(name.trim() || 'Guest');
  };

  const backdropSrc =
    room?.media.thumbUrl && !thumbFailed ? room.media.thumbUrl : HERO_BACKDROP;

  return (
    <div className="relative min-h-screen w-full bg-[#050505] text-[#f5f5f7] flex flex-col">
      <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none">
        <img
          src={backdropSrc}
          alt="Screening room backdrop"
          referrerPolicy="no-referrer"
          onError={() => setThumbFailed(true)}
          className="w-full h-full object-cover object-center opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#050505] via-[#050505]/78 to-[#050505]/65" />
      </div>

      <header className="relative z-10 px-6 sm:px-10 py-6 flex items-center justify-between">
        <span className="font-display text-xl font-semibold tracking-tight text-[#f5f5f7]">
          Lumaire
        </span>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs text-[#9ca3af] hover:text-[#f5f5f7] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Back to Lumaire
        </button>
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl bg-[#111114]/94 border border-white/12 backdrop-blur-md p-8 shadow-2xl">
          {isLoading ? (
            <div className="py-10 flex flex-col items-center gap-4">
              <div className="w-9 h-9 rounded-full border-2 border-white/15 border-t-[#f2a93b] animate-spin" />
              <p className="text-sm text-[#9ca3af]">Finding screening room…</p>
            </div>
          ) : error || !room ? (
            <div className="text-center space-y-4">
              <h1 className="font-display text-2xl font-semibold text-[#f5f5f7]">
                Room Unavailable
              </h1>
              <p className="text-sm text-[#9ca3af] leading-relaxed">
                {error || 'This Watch Together room has ended or could not be found.'}
              </p>
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-sm font-semibold cursor-pointer"
              >
                Open Lumaire
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              <div>
                <p className="text-xs font-medium text-[#f2a93b] mb-2 font-mono tabular-nums">
                  Watch Together · Room {room.roomId}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#f5f5f7] leading-tight">
                  {room.media.title}
                </h1>
                {room.media.subtitleLabel && (
                  <p className="text-sm text-[#b4b7bf] mt-1">{room.media.subtitleLabel}</p>
                )}
                <p className="mt-3 text-xs text-[#9ca3af] flex items-center gap-2">
                  <Users className="w-3.5 h-3.5 text-[#f2a93b]" aria-hidden="true" />
                  <span>
                    Hosted by {room.hostName} · {room.memberCount}{' '}
                    {room.memberCount === 1 ? 'viewer' : 'viewers'} watching
                  </span>
                </p>
              </div>

              <div>
                <label htmlFor="guest-name" className="block text-xs text-[#9ca3af] mb-1.5">
                  Your display name
                </label>
                <input
                  id="guest-name"
                  type="text"
                  maxLength={32}
                  required
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#050505] border border-white/14 text-sm text-[#f5f5f7] placeholder:text-[#71717a] focus:border-[#f2a93b] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-sm font-semibold transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                Join Screening
              </button>

              <p className="text-[11px] text-[#71717a] text-center leading-relaxed">
                No Google sign-in required. Video streams read-only from {room.hostName}’s room session.
              </p>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
