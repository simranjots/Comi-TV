import { useState } from 'react';
import { BookOpen, Film, Play, Tv, X } from 'lucide-react';
import { resolveMediaUrl } from '../lib/api.ts';
import type { MediaItem } from '../types.ts';
import type { AccentKind } from './HeroSpotlight.tsx';

interface MediaCardProps {
  item: MediaItem;
  accent?: AccentKind;
  onSelect: (item: MediaItem) => void;
  onRemove?: () => void;
  progressPercent?: number;
  variant?: 'poster' | 'landscape';
}

function inferAccent(item: MediaItem): AccentKind {
  if (/(?:miruro\.cx|animepahe\.ch|anivault\.tv|reanime\.cz)/i.test(item.sourceDomain || item.url)) {
    return 'anime';
  }
  if (/weebcentral\.com/i.test(item.sourceDomain || item.url)) {
    return 'manga';
  }
  return 'tv';
}

const ACCENT_UI: Record<
  AccentKind,
  {
    primaryBadge: string;
    progressBar: string;
    playBg: string;
    removeHover: string;
    borderHover: string;
  }
> = {
  tv: {
    primaryBadge: 'bg-[#E50914] text-white',
    progressBar: 'bg-[#E50914]',
    playBg: 'bg-[#E50914] text-white',
    removeHover: 'hover:bg-[#E50914] hover:text-white',
    borderHover: 'group-hover:border-[#E50914]/80',
  },
  anime: {
    primaryBadge: 'bg-[#F47521] text-black',
    progressBar: 'bg-[#F47521]',
    playBg: 'bg-[#F47521] text-black',
    removeHover: 'hover:bg-[#F47521] hover:text-black',
    borderHover: 'group-hover:border-[#F47521]/80',
  },
  manga: {
    primaryBadge: 'bg-[#2ABDBB] text-black',
    progressBar: 'bg-[#2ABDBB]',
    playBg: 'bg-[#2ABDBB] text-black',
    removeHover: 'hover:bg-[#2ABDBB] hover:text-black',
    borderHover: 'group-hover:border-[#2ABDBB]/80',
  },
};

export function MediaCard({
  item,
  accent,
  onSelect,
  onRemove,
  progressPercent,
  variant = 'poster',
}: MediaCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedAccent = accent || inferAccent(item);
  const ui = ACCENT_UI[resolvedAccent];

  const aspectClass = variant === 'landscape' ? 'aspect-video' : 'aspect-[2/3]';
  const FallbackIcon =
    resolvedAccent === 'manga'
      ? BookOpen
      : item.kind === 'movie'
        ? Film
        : item.kind === 'episode'
          ? Play
          : Tv;

  const badge = (() => {
    if (resolvedAccent === 'anime') {
      if (item.kind === 'episode') {
        return { label: item.episodeCount || 'NEW', className: ui.primaryBadge };
      }
      if (item.kind === 'movie') {
        return { label: 'MOVIE', className: 'bg-[#2ABDBB] text-black' };
      }
      if (item.kind === 'web-series') {
        return { label: item.category || 'ONA', className: 'bg-black/80 text-[#F47521]' };
      }
      return null;
    }
    if (item.category === 'CAM / Early Release') {
      return { label: 'CAM', className: 'bg-amber-500/90 text-black' };
    }
    if (item.category === 'HD Movie' || item.category === 'Trending Movie') {
      return { label: 'HD', className: 'bg-black/80 text-emerald-300' };
    }
    if (item.kind === 'episode') {
      return { label: 'NEW', className: ui.primaryBadge };
    }
    if (item.kind === 'web-series') {
      return { label: 'SERIES', className: 'bg-black/80 text-zinc-200' };
    }
    return null;
  })();

  const subMeta = [
    resolvedAccent === 'tv' ? item.channel || item.category : item.episodeCount || item.category,
    item.updatedAt,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="group relative w-full">
      {onRemove && (
        <button
          type="button"
          data-tv-utility="true"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          aria-label={`Remove ${item.title}`}
          className={`tv-focusable touch-visible absolute right-1.5 top-1.5 z-20 flex h-7 w-7 items-center justify-center rounded-full bg-black/85 text-zinc-200 transition-colors ${ui.removeHover}`}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        onClick={() => onSelect(item)}
        className="tv-focusable flex w-full flex-col rounded-xl text-left"
      >
        <div
          className={`relative w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#14161F] transition-colors ${ui.borderHover} ${aspectClass}`}
        >
          {badge && (
            <span
              className={`pointer-events-none absolute left-2 top-2 z-10 rounded-md px-1.5 py-0.5 text-[9px] font-extrabold tracking-wider uppercase ${badge.className}`}
            >
              {badge.label}
            </span>
          )}
          {resolvedAccent === 'anime' && item.updatedAt && item.updatedAt.startsWith('★') && (
            <span className="pointer-events-none absolute right-2 top-2 z-10 rounded-md bg-black/80 px-1.5 py-0.5 text-[9px] font-bold text-amber-400">
              {item.updatedAt}
            </span>
          )}
          {item.image && !imgFailed ? (
            <img
              src={resolveMediaUrl(item.image)}
              alt={item.title}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="tv-focus-zoom h-full w-full object-cover object-top transition-transform duration-200"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#1C1F2E] via-[#13151E] to-[#0D0E14] p-3 text-center">
              <FallbackIcon className="h-7 w-7 text-zinc-500" aria-hidden="true" />
              <span className="line-clamp-2 text-[11px] font-medium text-zinc-400">
                {item.title}
              </span>
            </div>
          )}

          <div className="tv-focus-reveal pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity duration-150">
            <div className={`flex h-11 w-11 items-center justify-center rounded-full shadow-lg ${ui.playBg}`}>
              {resolvedAccent === 'manga' ? (
                <BookOpen className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
              )}
            </div>
          </div>

          {typeof progressPercent === 'number' && progressPercent > 0 && (
            <div
              aria-label={`${Math.round(progressPercent)}% watched`}
              className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-black/60"
            >
              <div
                className={`h-full ${ui.progressBar}`}
                style={{ width: `${Math.min(100, Math.max(4, progressPercent))}%` }}
              />
            </div>
          )}
        </div>

        <div className="min-w-0 px-0.5 pt-2">
          <p className="line-clamp-2 font-display text-[13px] font-bold leading-snug text-zinc-100 group-hover:text-white">
            {item.title}
          </p>
          {subMeta && (
            <p className="mt-0.5 truncate text-[11px] font-medium text-zinc-400">
              {subMeta}
            </p>
          )}
        </div>
      </button>
    </div>
  );
}
