import { useEffect } from 'react';
import { Check, Info, AlertCircle } from 'lucide-react';

export interface ToastMessage {
  id: number;
  text: string;
  tone?: 'info' | 'success' | 'error';
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(onDismiss, 3600);
    return () => window.clearTimeout(timer);
  }, [toast, onDismiss]);

  if (!toast) return null;

  const Icon =
    toast.tone === 'error'
      ? AlertCircle
      : toast.tone === 'success'
      ? Check
      : Info;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-lg bg-[#18181d]/95 border border-white/12 text-sm text-[#f5f5f7] shadow-2xl backdrop-blur-md flex items-center gap-2.5 max-w-[90vw]"
    >
      <Icon
        className={`w-4 h-4 shrink-0 ${
          toast.tone === 'error'
            ? 'text-rose-400'
            : toast.tone === 'success'
            ? 'text-[#f2a93b]'
            : 'text-[#9ca3af]'
        }`}
        aria-hidden="true"
      />
      <span className="truncate">{toast.text}</span>
    </div>
  );
}
