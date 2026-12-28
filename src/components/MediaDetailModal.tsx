import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Film,
  Layers,
  Loader2,
  Play,
  Tv,
  X,
} from 'lucide-react';
import { apiUrl, resolveMediaUrl } from '../lib/api.ts';
import type {
  EpisodeEntry,
  MediaDetailResponse,
  MediaItem,
  SeasonGroup,
} from '../types.ts';

interface MediaDetailModalProps {
  item: MediaItem;
  catalogPool?: MediaItem[];
  inWatchlist?: boolean;
  onToggleWatchlist?: (item: MediaItem) => void;
  onSelectSeasonItem?: (item: MediaItem) => void;
  onPlay: (
    url: string,
    title: string,
    episodes?: EpisodeEntry[],
    activeEpisodeIndex?: number
  ) => void;
  onClose: () => void;
}

const SEASON_TITLE_RE = /\b(?:season|s)\s*0*(\d{1,2})\b/i;

function splitSeriesSeasonTitle(title: string): { base: string; seasonNum: number | null } {
  const match = title.match(SEASON_TITLE_RE);
  if (!match) {
    return { base: title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), seasonNum: null };
  }
  const seasonNum = Number.parseInt(match[1], 10);
  const stripped = title
    .replace(SEASON_TITLE_RE, '')
    .replace(/[-:|()]+/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return { base: stripped, seasonNum: Number.isNaN(seasonNum) ? null : seasonNum };
}

export function MediaDetailModal({
  item,
  catalogPool = [],
  inWatchlist = false,
  onToggleWatchlist,
  onSelectSeasonItem,
  onPlay,
  onClose,
}: MediaDetailModalProps) {
  const [details, setDetails] = useState<MediaDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeSeasonLabel, setActiveSeasonLabel] = useState<string | null>(null);
  const [rangeIndex, setRangeIndex] = useState(0);

  const episodeRowRef = useRef<HTMLDivElement>(null);
  const playBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setActiveSeasonLabel(null);
    setRangeIndex(0);

    if (item.kind === 'episode') {
      setDetails({
        title: item.title,
        url: item.url,
        image: item.image,
        kind: 'episode',
        episodes: [
          {
            id: item.id,
            title: item.title,
            dateLabel: 'Latest Episode',
            image: item.image || undefined,
            url: item.url,
          },
        ],
        related: [],
        blockedAdsCount: 0,
      });
      setLoading(false);
      return;
    }

    fetch(apiUrl(`/api/details?url=${encodeURIComponent(item.url)}`), {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || `Failed to load details (${res.status})`);
        }
        return res.json() as Promise<MediaDetailResponse>;
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          setDetails(data);
          if (data.seasons && data.seasons.length > 0) {
            const matched = data.seasons.find((s) => s.url === item.url);
            setActiveSeasonLabel(matched?.label || data.seasons[0].label);
          }
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Unable to fetch details');
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [item]);

  // Auto-focus primary Play button once ready for smooth TV D-pad entry
  useEffect(() => {
    if (!loading) {
      playBtnRef.current?.focus();
    }
  }, [loading, item.url]);

  const siblingSeasons = useMemo(() => {
    if (item.kind === 'movie' || catalogPool.length === 0) return [];
    const { base } = splitSeriesSeasonTitle(item.title);
    if (!base || base.length < 3) return [];
    const matched: Array<{ label: string; seasonNum: number; item: MediaItem }> = [];
    const seenUrl = new Set<string>();
    for (const candidate of catalogPool) {
      if (candidate.kind === 'movie' || !candidate.url) continue;
      if (seenUrl.has(candidate.url)) continue;
      const parsed = splitSeriesSeasonTitle(candidate.title);
      if (parsed.base === base) {
        seenUrl.add(candidate.url);
        const sNum = parsed.seasonNum ?? 1;
        matched.push({ label: `Season ${sNum}`, seasonNum: sNum, item: candidate });
      }
    }
    if (matched.length < 2) return [];
    matched.sort((a, b) => a.seasonNum - b.seasonNum);
    return matched;
  }, [item.kind, item.title, catalogPool]);

  const inPageSeasons: SeasonGroup[] = details?.seasons || [];
  const activeInPageSeason =
    inPageSeasons.find((s) => s.label === activeSeasonLabel && Array.isArray(s.episodes)) || null;

  const allEpisodes: EpisodeEntry[] = activeInPageSeason?.episodes || details?.episodes || [];
  const rangeSize = 15;
  const rangeBuckets = useMemo(() => {
    if (allEpisodes.length <= rangeSize) return [];
    const buckets: Array<{ label: string; start: number; end: number }> = [];
    for (let i = 0; i < allEpisodes.length; i += rangeSize) {
      const end = Math.min(allEpisodes.length, i + rangeSize);
      buckets.push({ label: `${i + 1}–${end}`, start: i, end });
    }
    return buckets;
  }, [allEpisodes.length]);

  const visibleStart = rangeBuckets[rangeIndex]?.start ?? 0;
  const visibleEnd = rangeBuckets[rangeIndex]?.end ?? allEpisodes.length;
  const visibleEpisodes = allEpisodes.slice(visibleStart, visibleEnd);

  const displayImage = resolveMediaUrl(item.image || details?.image || '');
  const displayTitle = details?.title || item.title;
  const metaParts = [
    item.channel || item.category || (item.kind === 'movie' ? 'Movie' : 'Serial'),
    siblingSeasons.length > 1
      ? `${siblingSeasons.length} Seasons`
      : inPageSeasons.length > 1
        ? `${inPageSeasons.length} Seasons`
        : details?.episodeCount || item.episodeCount,
    item.sourceDomain,
  ].filter(Boolean);

  const primaryEpisode = allEpisodes[0];
  const canPlayDirect =
    item.kind === 'movie' || item.kind === 'episode' || Boolean(primaryEpisode);

  const handlePrimaryPlay = () => {
    if (primaryEpisode && allEpisodes.length > 0) {
      onPlay(primaryEpisode.url, primaryEpisode.title, allEpisodes, 0);
    } else {
      onPlay(item.url, displayTitle);
    }
  };

  const scrollEpisodes = (dir: -1 | 1) => {
    const el = episodeRowRef.current;
    if (!el) return;
    el.scrollBy({
      left: dir * Math.max(el.clientWidth * 0.75, 280),
      behavior: 'auto',
    });
  };

  return (
    <div
      data-tv-modal="true"
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/85 p-4 sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#11131B] shadow-2xl">
        <div className="flex flex-col overflow-y-auto">
          {/* Top Show / Movie Overview Split */}
          <div className="grid grid-cols-1 md:grid-cols-[230px_1fr]">
            <div className="relative aspect-[3/4] w-full bg-[#13151E] md:aspect-auto md:min-h-[290px]">
              {displayImage ? (
                <img
                  src={displayImage}
                  alt={displayTitle}
                  referrerPolicy="no-referrer"
                  className="h-full w-full bg-[#13151E] object-contain"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  {item.kind === 'movie' ? (
                    <Film className="h-14 w-14 text-zinc-600" aria-hidden="true" />
                  ) : (
                    <Tv className="h-14 w-14 text-zinc-600" aria-hidden="true" />
                  )}
                </div>
              )}
              <div
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#11131B] via-transparent to-transparent md:bg-gradient-to-r md:from-transparent md:to-[#11131B]/60"
                aria-hidden="true"
              />
            </div>

            <div className="flex flex-col justify-center gap-4 p-6 sm:p-8">
              <div className="space-y-2">
                <p className="text-xs font-medium text-zinc-400 tabular-nums">
                  {metaParts.join(' · ')}
                </p>
                <h2 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  {displayTitle}
                </h2>
                {details?.synopsis && (
                  <p className="line-clamp-3 text-sm leading-relaxed text-zinc-300">
                    {details.synopsis}
                  </p>
                )}
              </div>

              {/* Unified Season Selector (in-page or sibling catalog seasons) */}
              {(siblingSeasons.length > 1 || inPageSeasons.length > 1) && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 mr-1">
                    <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Seasons:</span>
                  </span>
                  {siblingSeasons.length > 1
                    ? siblingSeasons.map((s) => {
                        const active = s.item.url === item.url;
                        return (
                          <button
                            key={s.item.url}
                            type="button"
                            onClick={() => !active && onSelectSeasonItem?.(s.item)}
                            className={`tv-focusable rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                              active
                                ? 'bg-white text-black'
                                : 'border border-white/15 bg-[#181B26] text-zinc-200 hover:border-white/40 hover:text-white'
                            }`}
                          >
                            {s.label}
                          </button>
                        );
                      })
                    : inPageSeasons.map((s) => {
                        const active = s.label === activeSeasonLabel;
                        return (
                          <button
                            key={s.label}
                            type="button"
                            onClick={() => {
                              setRangeIndex(0);
                              if (s.episodes && s.episodes.length > 0) {
                                setActiveSeasonLabel(s.label);
                              } else if (s.url && s.url !== item.url) {
                                onSelectSeasonItem?.({
                                  ...item,
                                  title: `${displayTitle.replace(SEASON_TITLE_RE, '').trim()} ${s.label}`,
                                  url: s.url,
                                });
                              }
                            }}
                            className={`tv-focusable rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                              active
                                ? 'bg-white text-black'
                                : 'border border-white/15 bg-[#181B26] text-zinc-200 hover:border-white/40 hover:text-white'
                            }`}
                          >
                            {s.label}
                          </button>
                        );
                      })}
                </div>
              )}

              {/* Primary Action Row (Play auto-focused, Close inline — no trap corner X) */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                {canPlayDirect && (
                  <button
                    ref={playBtnRef}
                    type="button"
                    autoFocus
                    onClick={handlePrimaryPlay}
                    className="tv-focusable inline-flex items-center gap-2.5 rounded-lg bg-[#E50914] px-6 py-3 text-sm font-semibold text-white hover:bg-[#F42432] whitespace-nowrap shrink-0"
                  >
                    <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                    <span>
                      {primaryEpisode
                        ? primaryEpisode.episodeName
                          ? `Play Latest (${primaryEpisode.episodeName})`
                          : `Play Latest (${primaryEpisode.dateLabel})`
                        : item.kind === 'movie'
                          ? 'Play Movie'
                          : 'Play Now'}
                    </span>
                  </button>
                )}
                {onToggleWatchlist && (
                  <button
                    type="button"
                    onClick={() =>
                      onToggleWatchlist({
                        ...item,
                        title: displayTitle,
                        image: displayImage,
                      })
                    }
                    className={`tv-focusable inline-flex items-center gap-2 rounded-lg border px-5 py-3 text-sm font-semibold whitespace-nowrap shrink-0 ${
                      inWatchlist
                        ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                        : 'border-white/15 bg-white/5 text-zinc-100 hover:bg-white/15'
                    }`}
                  >
                    {inWatchlist ? (
                      <Check className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Bookmark className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{inWatchlist ? 'In My List' : '+ My List'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close details"
                  className="tv-focusable inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-3 text-sm font-medium text-zinc-200 hover:bg-white/15 hover:text-white whitespace-nowrap shrink-0"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  <span>Close</span>
                </button>
              </div>
            </div>
          </div>

          {/* Bottom Episode Card Carousel + Quick Range Filter */}
          <div className="border-t border-white/10 bg-[#0D0F16] p-6 sm:px-8 sm:py-5">
            {loading ? (
              <div className="flex items-center gap-3 py-6 text-sm text-zinc-400">
                <Loader2 className="h-5 w-5 animate-spin text-zinc-300" aria-hidden="true" />
                <span>Loading episodes &amp; thumbnails...</span>
              </div>
            ) : error ? (
              <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-red-500/25 bg-red-500/10 p-4 sm:flex-row sm:items-center">
                <p className="text-sm text-red-200">{error}</p>
                <button
                  type="button"
                  onClick={() => onPlay(item.url, displayTitle)}
                  className="tv-focusable inline-flex items-center gap-2 rounded-lg bg-[#E50914] px-4 py-2 text-xs font-semibold text-white hover:bg-[#F42432] shrink-0"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Try Playing Direct URL</span>
                </button>
              </div>
            ) : allEpisodes.length > 0 ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-zinc-100">
                      {activeInPageSeason ? `${activeInPageSeason.label} Episodes` : 'Episodes'}
                    </h3>
                    <p className="text-xs text-zinc-400 tabular-nums">
                      {allEpisodes.length} episodes available · Select a card to play
                    </p>
                  </div>

                  {/* Episode Range Pills so TV users reach older episodes in 2 clicks */}
                  <div className="flex flex-wrap items-center gap-2">
                    {rangeBuckets.map((b, bIdx) => (
                      <button
                        key={b.label}
                        type="button"
                        onClick={() => {
                          setRangeIndex(bIdx);
                          if (episodeRowRef.current) episodeRowRef.current.scrollLeft = 0;
                        }}
                        className={`tv-focusable rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums ${
                          bIdx === rangeIndex
                            ? 'bg-[#E50914] text-white'
                            : 'border border-white/10 bg-[#171A25] text-zinc-300 hover:border-white/30'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-label="Scroll episodes left"
                      onClick={() => scrollEpisodes(-1)}
                      className="tv-focusable flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#171A25] text-zinc-300 hover:bg-white/10 hover:text-white"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Scroll episodes right"
                      onClick={() => scrollEpisodes(1)}
                      className="tv-focusable flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#171A25] text-zinc-300 hover:bg-white/10 hover:text-white"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div
                  ref={episodeRowRef}
                  data-tv-carousel="true"
                  className="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 py-3 scroll-auto"
                >
                  {visibleEpisodes.map((ep, localIdx) => {
                    const globalIdx = visibleStart + localIdx;
                    const cardThumb = resolveMediaUrl(ep.image || displayImage);
                    const primaryText = ep.episodeName || ep.dateLabel;
                    const secondaryText = ep.episodeName ? ep.dateLabel : displayTitle;

                    return (
                      <button
                        key={ep.id}
                        type="button"
                        onClick={() =>
                          onPlay(ep.url, ep.title, allEpisodes, globalIdx)
                        }
                        className="tv-focusable group flex w-[220px] shrink-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-[#161924] text-left sm:w-[240px]"
                      >
                        <div className="relative aspect-video w-full overflow-hidden bg-[#1D2030]">
                          {cardThumb ? (
                            <img
                              src={cardThumb}
                              alt={ep.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="tv-focus-zoom h-full w-full bg-[#13151E] object-contain"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1C1F2E] to-[#11131B]">
                              <Tv className="h-7 w-7 text-zinc-500" aria-hidden="true" />
                            </div>
                          )}

                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent"
                          />

                          <div className="tv-focus-reveal pointer-events-none absolute inset-0 flex items-center justify-center opacity-0">
                            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#E50914] text-white shadow-lg">
                              <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-col gap-0.5 p-3">
                          <span className="line-clamp-1 font-display text-sm font-semibold text-zinc-100">
                            {primaryText}
                          </span>
                          <span className="line-clamp-1 text-xs text-zinc-400 tabular-nums">
                            {secondaryText}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <p className="py-2 text-xs text-zinc-400">
                {item.kind === 'movie'
                  ? 'Ready to stream — click Play Movie above to start playback.'
                  : 'No playable episodes are currently listed upstream for this title.'}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
