import { useEffect, useState } from 'react';
import { Bookmark, BookOpen, Check, ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { resolveMediaUrl } from '../lib/api.ts';
import type { MediaItem } from '../types.ts';

export type AccentKind = 'tv' | 'anime' | 'manga';

const ACCENT_STYLES: Record<
  AccentKind,
  {
    pillBg: string;
    pillText: string;
    buttonBg: string;
    buttonHover: string;
    buttonText: string;
    dotActive: string;
    label: string;
    arrowHover: string;
    savedClass: string;
  }
> = {
  tv: {
    pillBg: 'bg-[#E50914]',
    pillText: 'text-white',
    buttonBg: 'bg-[#E50914]',
    buttonHover: 'hover:bg-[#f42432]',
    buttonText: 'text-white',
    dotActive: 'bg-[#E50914]',
    label: 'ApneTV Spotlight',
    arrowHover: 'hover:bg-[#E50914] hover:text-white',
    savedClass: 'border border-emerald-400/50 bg-emerald-500/20 text-emerald-100 hover:bg-emerald-500/30',
  },
  anime: {
    pillBg: 'bg-[#F47521]',
    pillText: 'text-black',
    buttonBg: 'bg-[#F47521]',
    buttonHover: 'hover:bg-[#ff8c3d]',
    buttonText: 'text-black',
    dotActive: 'bg-[#F47521]',
    label: 'Anime Spotlight',
    arrowHover: 'hover:bg-[#F47521] hover:text-black',
    savedClass: 'border border-[#2ABDBB]/50 bg-[#2ABDBB]/20 text-[#5eead4] hover:bg-[#2ABDBB]/30',
  },
  manga: {
    pillBg: 'bg-[#2ABDBB]',
    pillText: 'text-black',
    buttonBg: 'bg-[#2ABDBB]',
    buttonHover: 'hover:bg-[#49d4d2]',
    buttonText: 'text-black',
    dotActive: 'bg-[#2ABDBB]',
    label: 'Manga Spotlight',
    arrowHover: 'hover:bg-[#2ABDBB] hover:text-black',
    savedClass: 'border border-[#2ABDBB]/50 bg-[#2ABDBB]/20 text-[#5eead4] hover:bg-[#2ABDBB]/30',
  },
};

interface HeroSpotlightProps {
  item: MediaItem;
  items?: MediaItem[];
  accent?: AccentKind;
  inWatchlist: boolean;
  isItemInWatchlist?: (url: string) => boolean;
  primaryLabel?: string;
  onSelect: (item: MediaItem) => void;
  onToggleWatchlist: (item: MediaItem) => void;
}

export function HeroSpotlight({
  item,
  items,
  accent = 'tv',
  inWatchlist,
  isItemInWatchlist,
  primaryLabel,
  onSelect,
  onToggleWatchlist,
}: HeroSpotlightProps) {
  const styles = ACCENT_STYLES[accent];
  const isManga = accent === 'manga';
  const slides = items && items.length > 0 ? items : [item];
  const [activeIndex, setActiveIndex] = useState(0);
  const [logoFailed, setLogoFailed] = useState(false);

  const safeIndex = activeIndex % slides.length;
  const active = slides[safeIndex];
  const saved = isItemInWatchlist ? isItemInWatchlist(active.url) : inWatchlist;

  useEffect(() => {
    setLogoFailed(false);
  }, [active.id]);

  useEffect(() => {
    if (slides.length <= 1) return;
    const timer = setInterval(() => {
      setActiveIndex((i) => (i + 1) % slides.length);
    }, 7500);
    return () => clearInterval(timer);
  }, [slides.length]);

  const backdrop = active.banner || active.image;
  const metaBadge = active.channel || active.category;
  const actionLabel =
    primaryLabel ||
    (isManga ? 'Read Series' : active.kind === 'movie' ? 'Watch Movie' : 'Watch Now');

  return (
    <section
      aria-label={`Featured: ${active.title}`}
      className="relative flex min-h-[270px] items-end overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0D0F16] sm:min-h-[340px] lg:min-h-[400px]"
    >
      {backdrop && (
        <div className="pointer-events-none absolute inset-0">
          <img
            src={resolveMediaUrl(backdrop)}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover object-center opacity-55 sm:opacity-65"
          />
        </div>
      )}

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#090A0F] via-[#090A0F]/82 to-[#090A0F]/20"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090A0F] via-[#090A0F]/30 to-transparent"
      />

      {slides.length > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous featured title"
            onClick={() => setActiveIndex((i) => (i - 1 + slides.length) % slides.length)}
            className={`tv-focusable absolute left-3 top-1/2 z-20 hidden -translate-y-1/2 rounded-full border border-white/15 bg-black/70 p-2 text-white transition-colors sm:flex ${styles.arrowHover}`}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="Next featured title"
            onClick={() => setActiveIndex((i) => (i + 1) % slides.length)}
            className={`tv-focusable absolute right-3 top-1/2 z-20 hidden -translate-y-1/2 rounded-full border border-white/15 bg-black/70 p-2 text-white transition-colors sm:flex ${styles.arrowHover}`}
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      <div className="relative z-10 flex w-full items-end gap-5 p-5 sm:gap-7 sm:p-8 lg:p-10">
        {/* Crisp poster thumbnail on iPad/desktop for visual parity across TV, Anime & Manga */}
        {active.image && (
          <div className="hidden h-44 w-[118px] shrink-0 overflow-hidden rounded-xl border border-white/15 bg-[#14161F] shadow-2xl md:block lg:h-52 lg:w-[138px]">
            <img
              src={resolveMediaUrl(active.image)}
              alt={active.title}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover object-top"
            />
          </div>
        )}

        <div className="min-w-0 max-w-2xl flex-1">
          <div className="mb-2.5 flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold tracking-wider uppercase sm:text-[11px]">
            <span className={`rounded px-2 py-0.5 ${styles.pillBg} ${styles.pillText}`}>
              {styles.label}
            </span>
            {metaBadge && (
              <span className="rounded bg-white/12 px-2 py-0.5 text-zinc-200">
                {metaBadge}
              </span>
            )}
            {active.year && (
              <span className="rounded bg-white/12 px-2 py-0.5 text-zinc-200 tabular-nums">
                {active.year}
              </span>
            )}
            {active.rating && (
              <span className="rounded bg-amber-500/20 px-2 py-0.5 text-amber-300 tabular-nums">
                ★ {active.rating.toFixed(1)}
              </span>
            )}
            {active.episodeCount && (
              <span className="rounded bg-white/12 px-2 py-0.5 text-zinc-200 tabular-nums">
                {active.episodeCount}
              </span>
            )}
          </div>

          {active.logoUrl && !logoFailed ? (
            <img
              src={resolveMediaUrl(active.logoUrl)}
              alt={active.title}
              onError={() => setLogoFailed(true)}
              className="mb-2 max-h-20 w-auto max-w-[320px] object-contain sm:max-h-24"
            />
          ) : (
            <h1 className="line-clamp-2 font-display text-2xl font-extrabold tracking-tight text-white drop-shadow sm:text-4xl lg:text-5xl">
              {active.title}
            </h1>
          )}

          {active.synopsis && (
            <p className="mt-2 line-clamp-2 max-w-xl text-xs leading-relaxed text-zinc-300 sm:text-sm">
              {active.synopsis}
            </p>
          )}

          {active.genres && active.genres.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {active.genres.slice(0, 4).map((g) => (
                <span
                  key={g}
                  className="rounded-full border border-white/12 bg-white/5 px-2.5 py-0.5 text-[10px] font-medium text-zinc-300 sm:text-[11px]"
                >
                  {g}
                </span>
              ))}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              data-tv-hero-play="true"
              onClick={() => onSelect(active)}
              className={`tv-focusable inline-flex min-h-[42px] items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-extrabold shadow-lg transition-colors ${styles.buttonBg} ${styles.buttonHover} ${styles.buttonText}`}
            >
              {isManga ? (
                <BookOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              )}
              <span>{actionLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleWatchlist(active)}
              className={`tv-focusable inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
                saved ? styles.savedClass : 'border border-white/15 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {saved ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Bookmark className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{saved ? 'In My List' : 'My List'}</span>
            </button>
          </div>

          {slides.length > 1 && (
            <div className="mt-4 flex items-center gap-1.5" role="tablist" aria-label="Spotlight slides">
              {slides.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === safeIndex}
                  aria-label={`Show ${s.title}`}
                  onClick={() => setActiveIndex(idx)}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === safeIndex ? `w-7 ${styles.dotActive}` : 'w-2 bg-white/30 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
