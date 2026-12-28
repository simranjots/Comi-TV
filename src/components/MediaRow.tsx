import { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { MediaItem } from '../types.ts';
import type { AccentKind } from './HeroSpotlight.tsx';
import { MediaCard } from './MediaCard.tsx';

const ROW_ACCENT: Record<AccentKind, { bar: string; link: string; btnHover: string }> = {
  tv: {
    bar: 'bg-[#E50914]',
    link: 'text-[#ff4d57] hover:bg-[#E50914]/15',
    btnHover: 'hover:border-[#E50914] hover:text-white',
  },
  anime: {
    bar: 'bg-[#F47521]',
    link: 'text-[#F47521] hover:bg-[#F47521]/15',
    btnHover: 'hover:border-[#F47521] hover:text-white',
  },
  manga: {
    bar: 'bg-[#2ABDBB]',
    link: 'text-[#2ABDBB] hover:bg-[#2ABDBB]/15',
    btnHover: 'hover:border-[#2ABDBB] hover:text-white',
  },
};

interface MediaRowProps {
  title: string;
  subtitle?: string;
  accent?: AccentKind;
  items: MediaItem[];
  onSelect: (item: MediaItem) => void;
  onRemoveItem?: (item: MediaItem) => void;
  onClearAll?: () => void;
  progressByUrl?: Record<string, number>;
  onViewAll?: () => void;
  variant?: 'poster' | 'landscape';
}

export function MediaRow({
  title,
  subtitle,
  accent = 'tv',
  items,
  onSelect,
  onRemoveItem,
  onClearAll,
  progressByUrl,
  onViewAll,
  variant = 'poster',
}: MediaRowProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const ui = ROW_ACCENT[accent];

  if (items.length === 0) return null;

  const scroll = (dir: -1 | 1) => {
    scrollerRef.current?.scrollBy({ left: dir * 600, behavior: 'smooth' });
  };

  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-4">
        <div className="flex min-w-0 items-start gap-2.5">
          <span aria-hidden="true" className={`mt-1 h-5 w-1 shrink-0 rounded-full ${ui.bar}`} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-extrabold tracking-tight text-white sm:text-xl">
                {title}
              </h2>
              {onViewAll && (
                <button
                  type="button"
                  data-tv-utility="true"
                  onClick={onViewAll}
                  className={`tv-focusable inline-flex items-center gap-0.5 rounded-md px-2 py-0.5 text-xs font-bold transition-colors ${ui.link}`}
                >
                  <span>View All</span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            {subtitle && <p className="text-xs text-zinc-400">{subtitle}</p>}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {onClearAll && (
            <button
              type="button"
              data-tv-utility="true"
              onClick={onClearAll}
              className="tv-focusable rounded-md px-2.5 py-1 text-xs font-medium text-zinc-400 hover:bg-red-500/20 hover:text-red-200"
            >
              Clear
            </button>
          )}
          <div className="hidden items-center gap-1.5 sm:flex">
            <button
              type="button"
              aria-label={`Scroll ${title} left`}
              onClick={() => scroll(-1)}
              className={`flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/5 text-zinc-300 transition-colors ${ui.btnHover}`}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label={`Scroll ${title} right`}
              onClick={() => scroll(1)}
              className={`flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/5 text-zinc-300 transition-colors ${ui.btnHover}`}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollerRef}
        data-tv-carousel="true"
        className="no-scrollbar -mx-4 flex snap-x snap-proximity gap-3.5 overflow-x-auto px-4 py-1 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10"
      >
        {items.map((item) => (
          <div
            key={item.id}
            className={
              variant === 'landscape'
                ? 'w-[240px] shrink-0 snap-start sm:w-[272px] lg:w-[290px]'
                : 'w-[144px] shrink-0 snap-start sm:w-[164px] md:w-[174px] lg:w-[186px]'
            }
          >
            <MediaCard
              item={item}
              accent={accent}
              onSelect={onSelect}
              onRemove={onRemoveItem ? () => onRemoveItem(item) : undefined}
              progressPercent={progressByUrl?.[item.url]}
              variant={variant}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
