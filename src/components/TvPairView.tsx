import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, ShieldCheck, Tv } from 'lucide-react';
import {
  getAccessToken,
  getCurrentIdToken,
  getCurrentRefreshToken,
  googleSignIn,
} from '../services/auth';
import { restoreMediaSession } from '../services/drive';
import { storage } from '../services/storage';
import { GoogleSignInButton } from './GoogleSignInButton';

import heroBackdrop from '../assets/images/cinema_connect_hero_1797840438164.webp';

const HERO_BACKDROP = heroBackdrop;

interface TvCodeInfo {
  valid: boolean;
  code: string;
  deviceName: string;
  status: 'pending' | 'approved' | 'cancelled';
  expiresAt: number;
}

interface TvPairViewProps {
  initialCode?: string | null;
  signedInEmail?: string | null;
  signedInName?: string | null;
  onBack: () => void;
}

function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function TvPairView({
  initialCode,
  signedInEmail,
  signedInName,
  onBack,
}: TvPairViewProps) {
  const [codeInput, setCodeInput] = useState(() => normalizeCode(initialCode || ''));
  const [codeInfo, setCodeInfo] = useState<TvCodeInfo | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isAuthorizing, setIsAuthorizing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [approvedDevice, setApprovedDevice] = useState<string | null>(null);
  const [hasCookieSession, setHasCookieSession] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void restoreMediaSession().then((restored) => {
      if (cancelled) return;
      const emailMatches =
        !restored?.userEmail ||
        !signedInEmail ||
        restored.userEmail.toLowerCase() === signedInEmail.toLowerCase();
      setHasCookieSession(Boolean(restored && emailMatches));
    });
    return () => {
      cancelled = true;
    };
  }, [signedInEmail]);

  useEffect(() => {
    const cleaned = normalizeCode(codeInput);
    if (cleaned.length !== 6) {
      setCodeInfo(null);
      return;
    }

    let cancelled = false;
    const verify = async () => {
      setIsChecking(true);
      setError(null);
      try {
        const res = await fetch(`/api/tv-auth/codes/${encodeURIComponent(cleaned)}`);
        const data = (await res.json()) as TvCodeInfo & { error?: string };
        if (cancelled) return;
        if (!res.ok || !data.valid) {
          setCodeInfo(null);
          setError(data.error || 'This TV code is expired or invalid.');
        } else {
          setCodeInfo(data);
        }
      } catch {
        if (!cancelled) {
          setCodeInfo(null);
          setError('Unable to reach Lumaire. Check your connection and try again.');
        }
      } finally {
        if (!cancelled) setIsChecking(false);
      }
    };

    void verify();
    return () => {
      cancelled = true;
    };
  }, [codeInput]);

  const submitAuthorization = async (
    code: string,
    firebaseIdToken: string,
    firebaseRefreshToken?: string | null,
    driveAccessToken?: string | null,
    displayName?: string | null
  ) => {
    const res = await fetch('/api/tv-auth/authorize', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code,
        firebaseIdToken,
        firebaseRefreshToken: firebaseRefreshToken || undefined,
        driveAccessToken: driveAccessToken || undefined,
        displayName: displayName || undefined,
        connectedFolders: storage.getFolders(),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      deviceName?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Could not approve TV sign-in.');
    }
    setApprovedDevice(data.deviceName || 'Google TV');
  };

  const handleApproveExisting = async () => {
    const cleaned = normalizeCode(codeInput);
    if (cleaned.length !== 6 || !codeInfo?.valid) return;
    setIsAuthorizing(true);
    setError(null);
    try {
      let accessToken = getAccessToken();
      let idToken = await getCurrentIdToken(true);
      let refreshToken = getCurrentRefreshToken();
      let displayName = signedInName;

      if ((!accessToken && !hasCookieSession) || !idToken) {
        const result = await googleSignIn();
        accessToken = result.accessToken;
        idToken = await result.user.getIdToken(true);
        refreshToken = result.user.refreshToken || refreshToken;
        displayName = result.user.displayName;
      }

      await submitAuthorization(cleaned, idToken, refreshToken, accessToken, displayName);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Sign-in was cancelled or blocked. Please try again.'
      );
    } finally {
      setIsAuthorizing(false);
    }
  };

  const handleSignInAndApprove = async (selectAccount = false) => {
    const cleaned = normalizeCode(codeInput);
    if (cleaned.length !== 6 || !codeInfo?.valid) return;
    setIsAuthorizing(true);
    setError(null);
    try {
      const result = await googleSignIn(selectAccount);
      const idToken = await result.user.getIdToken(true);
      await submitAuthorization(
        cleaned,
        idToken,
        result.user.refreshToken || null,
        result.accessToken,
        result.user.displayName
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Sign-in was cancelled or blocked. Please allow pop-ups and try again.'
      );
    } finally {
      setIsAuthorizing(false);
    }
  };

  const hasLiveSession = Boolean(signedInEmail && (getAccessToken() || hasCookieSession));

  return (
    <div className="relative min-h-screen w-full bg-[#050505] text-[#f5f5f7] flex flex-col">
      <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none">
        <img
          src={HERO_BACKDROP}
          alt=""
          className="w-full h-full object-cover object-center opacity-45"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#050505] via-[#050505]/82 to-[#050505]/70" />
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
        <div className="w-full max-w-md rounded-2xl bg-[#111114]/94 border border-white/12 backdrop-blur-md p-8 shadow-2xl space-y-6">
          {approvedDevice ? (
            <div className="text-center space-y-4 py-4">
              <CheckCircle2 className="w-12 h-12 text-[#f2a93b] mx-auto" aria-hidden="true" />
              <h1 className="font-display text-2xl font-semibold text-[#f5f5f7]">
                TV Connected
              </h1>
              <p className="text-sm text-[#9ca3af] leading-relaxed">
                {approvedDevice} is now signing into your Lumaire library. You can close this tab and pick up your remote.
              </p>
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] text-sm font-semibold cursor-pointer"
              >
                Open Lumaire
              </button>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <p className="inline-flex items-center gap-2 text-xs font-medium text-[#f2a93b]">
                  <Tv className="w-4 h-4" aria-hidden="true" />
                  Sign in on TV
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#f5f5f7]">
                  Pair your Google TV
                </h1>
                <p className="text-sm text-[#9ca3af] leading-relaxed">
                  Enter the 6-character code shown on your television to link your read-only Google Drive library.
                </p>
              </div>

              <div>
                <label htmlFor="tv-pair-code" className="block text-xs text-[#9ca3af] mb-2">
                  TV Pairing Code
                </label>
                <input
                  id="tv-pair-code"
                  type="text"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  maxLength={6}
                  value={codeInput}
                  onChange={(e) => setCodeInput(normalizeCode(e.target.value))}
                  placeholder="AB3K9P"
                  className="w-full px-4 py-3 rounded-xl bg-[#050505] border border-white/14 text-center font-mono text-2xl tracking-[0.28em] text-[#f5f5f7] placeholder:text-white/20 focus:border-[#f2a93b] focus:outline-none uppercase"
                />
                {isChecking && (
                  <p className="mt-2 text-xs text-[#9ca3af]">Checking code…</p>
                )}
                {codeInfo?.valid && (
                  <p className="mt-2 text-xs text-[#f2a93b]">
                    Ready to connect <span className="font-medium text-[#f5f5f7]">{codeInfo.deviceName}</span>
                  </p>
                )}
                {error && (
                  <p role="alert" className="mt-2 text-xs text-rose-300 leading-relaxed">
                    {error}
                  </p>
                )}
              </div>

              {codeInfo?.valid && (
                <div className="space-y-3">
                  {hasLiveSession ? (
                    <>
                      <button
                        type="button"
                        disabled={isAuthorizing}
                        onClick={() => void handleApproveExisting()}
                        className="w-full py-3 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] disabled:opacity-60 text-[#050505] text-sm font-semibold transition-colors cursor-pointer"
                      >
                        {isAuthorizing ? 'Connecting TV…' : `Approve ${codeInfo.deviceName}`}
                      </button>
                      <button
                        type="button"
                        disabled={isAuthorizing}
                        onClick={() => void handleSignInAndApprove(true)}
                        className="w-full py-2.5 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-[#f5f5f7] transition-colors cursor-pointer"
                      >
                        Use a different Google account
                      </button>
                      <p className="text-[11px] text-[#9ca3af] text-center">
                        Signed in as {signedInEmail}
                      </p>
                    </>
                  ) : (
                    <div className="flex flex-col items-center gap-3">
                      <GoogleSignInButton
                        onClick={() => void handleSignInAndApprove()}
                        isLoading={isAuthorizing}
                        label={`Sign in & Connect ${codeInfo.deviceName}`}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="pt-4 border-t border-white/8 flex items-start gap-2.5 text-[11px] text-[#9ca3af] leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-[#f2a93b] shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Lumaire requests read-only Drive access (<code className="font-mono text-[#f5f5f7]">drive.readonly</code>) and passes your single-use approval directly through server memory — never written to disk or databases.
                </span>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
