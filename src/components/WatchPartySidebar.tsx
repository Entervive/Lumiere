import { useEffect, useRef, useState } from 'react';
import { Check, Copy, LogOut, Send, Users, X } from 'lucide-react';
import { RoomChatMessage, RoomMember } from '../types';

const REACTION_CHOICES = ['👏', '😂', '😮', '❤️', '🔥', '😢'];

interface WatchPartySidebarProps {
  roomId: string;
  isHost: boolean;
  connected: boolean;
  reconnecting: boolean;
  members: RoomMember[];
  messages: RoomChatMessage[];
  selfClientId: string;
  onSendMessage: (text: string) => void;
  onSendReaction: (emoji: string) => void;
  onLeaveRoom: () => void;
  onCloseSidebar: () => void;
}

export function WatchPartySidebar({
  roomId,
  isHost,
  connected,
  reconnecting,
  members,
  messages,
  selfClientId,
  onSendMessage,
  onSendReaction,
  onLeaveRoom,
  onCloseSidebar,
}: WatchPartySidebarProps) {
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const inviteUrl = `${window.location.origin}/?room=${roomId}`;

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback hidden input copy if clipboard API unavailable
      const el = document.createElement('textarea');
      el.value = inviteUrl;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    onSendMessage(text);
    setDraft('');
  };

  return (
    <aside
      className="w-80 sm:w-[340px] max-w-[92vw] h-full bg-[#0c0c0f] border-l border-white/10 flex flex-col shrink-0 z-30"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-white/8 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#f2a93b] shrink-0" aria-hidden="true" />
            <h3 className="font-display text-sm font-semibold text-[#f5f5f7] truncate">
              Watch Together
            </h3>
          </div>
          <p className="text-[11px] text-[#9ca3af] font-mono tabular-nums mt-0.5">
            Room {roomId} · {reconnecting ? 'Reconnecting…' : connected ? 'Live sync' : 'Offline'}
          </p>
        </div>
        <button
          type="button"
          onClick={onCloseSidebar}
          aria-label="Hide Watch Party panel"
          className="p-1.5 rounded-lg text-[#9ca3af] hover:text-[#f5f5f7] hover:bg-white/8 cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Invite & Presence */}
      <div className="px-4 py-3 border-b border-white/8 space-y-3">
        <button
          type="button"
          onClick={handleCopyInvite}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#f2a93b]/14 hover:bg-[#f2a93b]/22 border border-[#f2a93b]/35 text-xs font-medium text-[#f2a93b] transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              Invite link copied
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              Copy invite link
            </>
          )}
        </button>

        <div className="flex flex-wrap gap-2">
          {members.map((m) => (
            <span
              key={m.clientId}
              className="inline-flex items-center gap-1.5 text-xs text-[#d1d5db]"
            >
              <span
                className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-semibold text-[#050505] shrink-0"
                style={{ backgroundColor: m.color }}
              >
                {m.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="max-w-[100px] truncate">{m.name}</span>
              {m.isHost && <span className="text-[10px] text-[#f2a93b]">Host</span>}
            </span>
          ))}
        </div>
      </div>

      {/* Chat feed */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {messages.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-xs text-[#71717a] leading-relaxed">
              Say hello to the room. Anyone here can pause, resume, or seek together.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isSelf = msg.clientId === selfClientId;
            return (
              <div key={msg.id} className="space-y-0.5">
                <div className="flex items-baseline gap-2">
                  <span
                    className="text-xs font-semibold truncate"
                    style={{ color: isSelf ? '#f2a93b' : msg.senderColor }}
                  >
                    {isSelf ? 'You' : msg.senderName}
                  </span>
                  <span className="text-[10px] font-mono tabular-nums text-[#52525b]">
                    {new Date(msg.sentAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="text-sm text-[#e5e7eb] leading-snug break-words">{msg.text}</p>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Reactions bar */}
      <div className="px-4 py-2 border-t border-white/8 flex items-center justify-between gap-1">
        {REACTION_CHOICES.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => onSendReaction(emoji)}
            aria-label={`Send ${emoji} reaction`}
            className="w-10 h-9 rounded-lg hover:bg-white/10 active:scale-90 transition-transform text-lg flex items-center justify-center cursor-pointer"
          >
            {emoji}
          </button>
        ))}
      </div>

      {/* Message input + Leave */}
      <div className="p-3 border-t border-white/8 space-y-2.5">
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            maxLength={400}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Message the room…"
            className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#050505] border border-white/12 text-sm text-[#f5f5f7] placeholder:text-[#71717a] focus:border-[#f2a93b] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!draft.trim() || !connected}
            aria-label="Send message"
            className="w-9 h-9 rounded-lg bg-[#f2a93b] hover:bg-[#f5b95b] text-[#050505] flex items-center justify-center disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>

        <button
          type="button"
          onClick={onLeaveRoom}
          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs text-[#9ca3af] hover:text-rose-400 hover:bg-white/6 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          {isHost ? 'End Watch Together room' : 'Leave room'}
        </button>
      </div>
    </aside>
  );
}
