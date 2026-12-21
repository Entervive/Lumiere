import { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface MediaRowProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}

export function MediaRow({ title, subtitle, children, action }: MediaRowProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollByAmount = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({
      left: direction * Math.max(360, el.clientWidth * 0.78),
      behavior: 'smooth',
    });
  };

  return (
    <section className="relative group/row py-5">
      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 flex items-baseline justify-between gap-4 mb-4">
        <div className="min-w-0">
          <h2 className="font-display text-lg sm:text-xl font-semibold tracking-tight text-[#f5f5f7] truncate">
            {title}
          </h2>
          {subtitle && (
            <p className="text-xs text-[#9ca3af] mt-0.5 truncate">{subtitle}</p>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {action}
          <div className="hidden sm:flex items-center gap-1">
            <button
              type="button"
              aria-label={`Scroll ${title} left`}
              onClick={() => scrollByAmount(-1)}
              className="w-8 h-8 rounded-full bg-white/6 hover:bg-white/14 text-[#f5f5f7] flex items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={`Scroll ${title} right`}
              onClick={() => scrollByAmount(1)}
              className="w-8 h-8 rounded-full bg-white/6 hover:bg-white/14 text-[#f5f5f7] flex items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 flex gap-4 sm:gap-5 overflow-x-auto no-scrollbar pb-2 scroll-smooth"
      >
        {children}
      </div>
    </section>
  );
}
