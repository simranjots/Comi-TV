import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Play,
  Search,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import { apiUrl, resolveMediaUrl } from '../lib/api.ts';
import {
  getMangaProgress,
  getReadChapters,
  isMangaBookmarked,
  markBookmarkLatestSeen,
  subscribeMangaStore,
  toggleChapterRead,
  toggleMangaBookmark,
  type MangaCardItem,
  type MangaChapterItem,
  type MangaProgressRecord,
  type MangaSeriesDetail,
} from '../lib/mangaStore.ts';

interface MangaDetailModalProps {
  seriesUrl: string;
  initialCard?: Partial<MangaCardItem>;
  onSelectSeries: (url: string, title?: string) => void;
  onStartReading: (detail: MangaSeriesDetail, chapterIdx: number, resumePageIdx?: number) => void;
  onWatchAnime?: (title: string) => void;
  onClose: () => void;
}

const RANGE_SIZE = 50;

export function MangaDetailModal({
  seriesUrl,
  initialCard,
  onSelectSeries,
  onStartReading,
  onWatchAnime,
  onClose,
}: MangaDetailModalProps) {
  const [detail, setDetail] = useState<MangaSeriesDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [hideRead, setHideRead] = useState(false);
  const [chapterQuery, setChapterQuery] = useState('');
  const [rangeIndex, setRangeIndex] = useState(0);
  const [showFullSynopsis, setShowFullSynopsis] = useState(false);

  const [progress, setProgress] = useState<MangaProgressRecord | null>(() =>
    getMangaProgress(seriesUrl)
  );
  const [readSet, setReadSet] = useState<Set<string>>(() => getReadChapters(seriesUrl));
  const [bookmarked, setBookmarked] = useState<boolean>(() => isMangaBookmarked(seriesUrl));

  useEffect(() => {
    const sync = () => {
      setProgress(getMangaProgress(seriesUrl));
      setReadSet(getReadChapters(seriesUrl));
      setBookmarked(isMangaBookmarked(seriesUrl));
    };
    sync();
    return subscribeMangaStore(sync);
  }, [seriesUrl]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setChapterQuery('');
    setRangeIndex(0);
    setShowFullSynopsis(false);

    fetch(apiUrl(`/api/manga/chapters?url=${encodeURIComponent(seriesUrl)}`))
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        return data as MangaSeriesDetail;
      })
      .then((json) => {
        if (!cancelled) {
          setDetail(json);
          if (json.chapters?.[0]?.title) {
            markBookmarkLatestSeen(seriesUrl, json.chapters[0].title);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load series');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [seriesUrl]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const chapters = detail?.chapters || [];

  // Chapters from backend are Latest-first (index 0 = newest, index N-1 = first)
  const orderedChapters = useMemo(() => {
    const base = sortOrder === 'desc' ? chapters : [...chapters].reverse();
    const q = chapterQuery.trim().toLowerCase();
    return base.filter((ch) => {
      if (hideRead && readSet.has(ch.url)) return false;
      if (q && !ch.title.toLowerCase().includes(q) && !(ch.date || '').includes(q)) return false;
      return true;
    });
  }, [chapters, sortOrder, hideRead, readSet, chapterQuery]);

  const rangeBuckets = useMemo(() => {
    if (orderedChapters.length <= RANGE_SIZE || chapterQuery.trim()) return [];
    const buckets: Array<{ label: string; start: number; end: number }> = [];
    for (let i = 0; i < orderedChapters.length; i += RANGE_SIZE) {
      const end = Math.min(orderedChapters.length, i + RANGE_SIZE);
      const first = orderedChapters[i];
      const last = orderedChapters[end - 1];
      const fLabel = first.number !== null ? `${first.number}` : `${i + 1}`;
      const lLabel = last.number !== null ? `${last.number}` : `${end}`;
      buckets.push({ label: `${fLabel}–${lLabel}`, start: i, end });
    }
    return buckets;
  }, [orderedChapters, chapterQuery]);

  const safeRangeIdx = Math.min(rangeIndex, Math.max(0, rangeBuckets.length - 1));
  const visibleStart = rangeBuckets[safeRangeIdx]?.start ?? 0;
  const visibleEnd = rangeBuckets[safeRangeIdx]?.end ?? orderedChapters.length;
  const visibleChapters = orderedChapters.slice(visibleStart, visibleEnd);

  const displayTitle = detail?.title || initialCard?.title || 'Manga';
  const coverSrc = resolveMediaUrl(detail?.cover || initialCard?.image || '');
  const displayType = detail?.type || initialCard?.type;
  const displayStatus = detail?.status || initialCard?.status;
  const displayYear = detail?.year || initialCard?.year;
  const displayAuthors = detail?.authors || initialCard?.authors;
  const displayGenres = detail?.genres || initialCard?.genres;

  const savedChapterIdx = useMemo(() => {
    if (!progress || chapters.length === 0) return -1;
    return chapters.findIndex((c) => c.url === progress.chapterUrl);
  }, [progress, chapters]);

  const firstChapterIdx = chapters.length > 0 ? chapters.length - 1 : -1;
  const latestChapterIdx = chapters.length > 0 ? 0 : -1;
  const readCount = useMemo(
    () => chapters.filter((c) => readSet.has(c.url)).length,
    [chapters, readSet]
  );

  const handleOpenChapter = (ch: MangaChapterItem, resumePage?: number) => {
    if (!detail) return;
    const realIdx = chapters.findIndex((c) => c.url === ch.url);
    if (realIdx >= 0) {
      onStartReading(detail, realIdx, resumePage);
    }
  };

  return (
    <div
      data-tv-modal="true"
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/85 p-3 sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0A0C12] shadow-2xl">
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close manga details"
          className="tv-focusable absolute right-4 top-4 z-30 flex h-9 w-9 items-center justify-center rounded-full bg-black/85 text-zinc-200 hover:bg-[#F47521] hover:text-black"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex-1 overflow-y-auto">
          {/* VIZ-Style Editorial Hero Header */}
          <section className="relative overflow-hidden bg-[#08090E]">
            {coverSrc && (
              <img
                src={coverSrc}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-20 blur-2xl"
              />
            )}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0A0C12] via-[#0A0C12]/75 to-[#0A0C12]/40"
            />

            <div className="relative z-10 flex flex-col gap-5 p-5 sm:flex-row sm:items-end sm:gap-7 sm:p-8">
              {/* Crisp Portrait Cover */}
              <div className="h-52 w-36 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-[#14161F] shadow-2xl sm:h-64 sm:w-44">
                {coverSrc ? (
                  <img
                    src={coverSrc}
                    alt={displayTitle}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover object-center"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <BookOpen className="h-10 w-10 text-zinc-600" />
                  </div>
                )}
              </div>

              {/* Metadata + Actions */}
              <div className="min-w-0 flex-1 space-y-3">
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider">
                  {displayType && (
                    <span className="rounded bg-[#F47521] px-2 py-0.5 text-black">
                      {displayType}
                    </span>
                  )}
                  {(detail?.official || initialCard?.official) && (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
                      <Sparkles className="h-3 w-3" />
                      Official
                    </span>
                  )}
                  {(detail?.hasAnime || initialCard?.hasAnime) && (
                    <span className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-2 py-0.5 text-sky-300">
                      <Tv className="h-3 w-3" />
                      Anime
                    </span>
                  )}
                  {displayStatus && (
                    <span className="rounded bg-white/12 px-2 py-0.5 text-zinc-200">
                      {displayStatus}
                    </span>
                  )}
                  {displayYear && (
                    <span className="rounded bg-white/12 px-2 py-0.5 text-zinc-200 tabular-nums">
                      {displayYear}
                    </span>
                  )}
                </div>

                <div>
                  <h2 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-4xl">
                    {displayTitle}
                  </h2>
                  {displayAuthors && displayAuthors.length > 0 && (
                    <p className="mt-1 text-xs font-medium text-zinc-300">
                      By <span className="text-white">{displayAuthors.join(', ')}</span>
                    </p>
                  )}
                </div>

                {displayGenres && displayGenres.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {displayGenres.slice(0, 7).map((g) => (
                      <span
                        key={g}
                        className="rounded-full border border-white/12 bg-white/5 px-2.5 py-0.5 text-[11px] font-medium text-zinc-300"
                      >
                        {g}
                      </span>
                    ))}
                  </div>
                )}

                {detail?.synopsis && (
                  <div className="max-w-2xl">
                    <p
                      className={`text-sm leading-relaxed text-zinc-300 ${
                        showFullSynopsis ? '' : 'line-clamp-3'
                      }`}
                    >
                      {detail.synopsis}
                    </p>
                    {detail.synopsis.length > 220 && (
                      <button
                        type="button"
                        onClick={() => setShowFullSynopsis((v) => !v)}
                        className="mt-1 text-xs font-semibold text-[#F47521] hover:underline"
                      >
                        {showFullSynopsis ? 'Show less' : 'Read more'}
                      </button>
                    )}
                  </div>
                )}

                {/* Primary CTAs */}
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  {detail && savedChapterIdx >= 0 && progress ? (
                    <button
                      type="button"
                      onClick={() =>
                        onStartReading(detail, savedChapterIdx, progress.pageIdx)
                      }
                      className="tv-focusable inline-flex items-center gap-2 rounded-lg bg-[#F47521] px-5 py-2.5 text-sm font-extrabold text-black shadow-lg shadow-[#F47521]/25 hover:bg-[#ff8c3d]"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      <span>
                        Continue {progress.chapterTitle}
                        {progress.totalPages > 0 ? ` · P.${progress.pageIdx + 1}` : ''}
                      </span>
                    </button>
                  ) : (
                    detail &&
                    firstChapterIdx >= 0 && (
                      <button
                        type="button"
                        onClick={() => onStartReading(detail, firstChapterIdx, 0)}
                        className="tv-focusable inline-flex items-center gap-2 rounded-lg bg-[#F47521] px-5 py-2.5 text-sm font-extrabold text-black shadow-lg shadow-[#F47521]/25 hover:bg-[#ff8c3d]"
                      >
                        <BookOpen className="h-4 w-4" />
                        <span>Start Reading ({chapters[firstChapterIdx].title})</span>
                      </button>
                    )
                  )}

                  {detail && latestChapterIdx >= 0 && latestChapterIdx !== savedChapterIdx && (
                    <button
                      type="button"
                      onClick={() => onStartReading(detail, latestChapterIdx, 0)}
                      className="tv-focusable inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-bold text-white hover:bg-white/20"
                    >
                      <span>Read Latest ({chapters[latestChapterIdx].title})</span>
                    </button>
                  )}

                  {(detail?.hasAnime || initialCard?.hasAnime) && onWatchAnime && (
                    <button
                      type="button"
                      onClick={() => onWatchAnime(displayTitle)}
                      className="tv-focusable inline-flex items-center gap-2 rounded-lg border border-sky-400/40 bg-sky-500/15 px-4 py-2.5 text-sm font-bold text-sky-200 hover:bg-sky-500/25"
                    >
                      <Tv className="h-4 w-4" />
                      <span>Watch Anime</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const next = toggleMangaBookmark({
                        url: seriesUrl,
                        title: displayTitle,
                        image: detail?.cover || initialCard?.image || '',
                        type: displayType,
                        status: displayStatus,
                        year: displayYear,
                        lastKnownLatest: chapters[0]?.title,
                      });
                      setBookmarked(next);
                    }}
                    className={`tv-focusable inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold ${
                      bookmarked
                        ? 'border-[#2ABDBB]/50 bg-[#2ABDBB]/20 text-[#5eead4]'
                        : 'border-white/15 bg-white/5 text-zinc-200 hover:bg-white/15'
                    }`}
                  >
                    {bookmarked ? <Check className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
                    <span>{bookmarked ? 'Saved' : 'Add to List'}</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Related Series / Colored Editions */}
          {detail?.related && detail.related.length > 0 && (
            <section className="border-t border-white/10 bg-[#0D0F16] px-5 py-3.5 sm:px-8">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Related &amp; Editions
                </span>
                {detail.related.slice(0, 8).map((rel) => (
                  <button
                    key={rel.url}
                    type="button"
                    onClick={() => onSelectSeries(rel.url, rel.title)}
                    className="rounded-full border border-white/12 bg-white/5 px-3 py-1 text-xs font-semibold text-zinc-200 hover:border-[#F47521] hover:text-white"
                  >
                    {rel.title}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Full Chapter List Section */}
          <section className="border-t border-white/10 p-5 sm:p-8">
            {loading ? (
              <div className="flex items-center gap-3 py-10 text-sm text-zinc-400">
                <Loader2 className="h-5 w-5 animate-spin text-[#F47521]" />
                <span>Loading full chapter list...</span>
              </div>
            ) : error ? (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
                {error}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="font-display text-lg font-extrabold text-white">
                      Chapters
                      <span className="ml-2 text-sm font-semibold text-zinc-400 tabular-nums">
                        {chapters.length} total
                        {readCount > 0 ? ` · ${readCount} read` : ''}
                      </span>
                    </h3>
                    {chapters.length > 0 && readCount > 0 && (
                      <div className="mt-1.5 h-1 w-44 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full bg-[#2ABDBB]"
                          style={{ width: `${Math.min(100, (readCount / chapters.length) * 100)}%` }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Chapter Controls: Search | Hide Read | Sort */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                      <input
                        type="search"
                        value={chapterQuery}
                        onChange={(e) => {
                          setChapterQuery(e.target.value);
                          setRangeIndex(0);
                        }}
                        placeholder="Find chapter..."
                        className="w-40 rounded-lg border border-white/12 bg-white/5 py-1.5 pl-8 pr-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-[#F47521] focus:outline-none sm:w-48"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setHideRead((v) => !v);
                        setRangeIndex(0);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                        hideRead
                          ? 'border-[#2ABDBB]/50 bg-[#2ABDBB]/20 text-[#5eead4]'
                          : 'border-white/12 bg-white/5 text-zinc-300 hover:bg-white/10'
                      }`}
                    >
                      {hideRead ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      <span>{hideRead ? 'Unread Only' : 'All'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSortOrder((o) => (o === 'desc' ? 'asc' : 'desc'));
                        setRangeIndex(0);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/10"
                    >
                      {sortOrder === 'desc' ? (
                        <ArrowDownWideNarrow className="h-3.5 w-3.5 text-[#F47521]" />
                      ) : (
                        <ArrowUpNarrowWide className="h-3.5 w-3.5 text-[#F47521]" />
                      )}
                      <span>{sortOrder === 'desc' ? 'Newest First' : 'Oldest First'}</span>
                    </button>
                  </div>
                </div>

                {/* Range Pills for huge series (e.g. One Piece 1,200+ chapters) */}
                {rangeBuckets.length > 1 && (
                  <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
                    {rangeBuckets.map((b, idx) => (
                      <button
                        key={`${b.label}-${idx}`}
                        type="button"
                        onClick={() => setRangeIndex(idx)}
                        className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-bold tabular-nums ${
                          idx === safeRangeIdx
                            ? 'bg-[#F47521] text-black'
                            : 'border border-white/10 bg-white/5 text-zinc-300 hover:border-white/25'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                )}

                {visibleChapters.length === 0 ? (
                  <div className="rounded-xl border border-white/10 bg-[#12141E] p-8 text-center text-sm text-zinc-400">
                    No chapters matched this filter.
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-[#10121B]">
                    {visibleChapters.map((ch) => {
                      const isRead = readSet.has(ch.url);
                      const isLast = progress?.chapterUrl === ch.url;
                      const isLatest = chapters[0]?.url === ch.url;
                      const pct =
                        isLast && progress && progress.totalPages > 0
                          ? Math.min(100, Math.round(((progress.pageIdx + 1) / progress.totalPages) * 100))
                          : 0;

                      return (
                        <div
                          key={ch.id}
                          className={`group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-white/[0.05] ${
                            isLast ? 'bg-[#F47521]/[0.07]' : ''
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleOpenChapter(ch, isLast && progress ? progress.pageIdx : 0)}
                            className="tv-focusable flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`font-display text-sm font-bold ${
                                    isLast
                                      ? 'text-[#ff9c54]'
                                      : isRead
                                        ? 'text-zinc-400'
                                        : 'text-white group-hover:text-[#ff9c54]'
                                  }`}
                                >
                                  {ch.title}
                                </span>
                                {isLast && (
                                  <span className="rounded bg-[#F47521] px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-black">
                                    Last · P.{(progress?.pageIdx ?? 0) + 1}
                                  </span>
                                )}
                                {isLatest && !isLast && (
                                  <span className="rounded bg-[#F47521]/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-[#F47521]">
                                    Latest
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex items-center gap-3 text-[11px] text-zinc-500 tabular-nums">
                                {ch.date && <span>{ch.date}</span>}
                                {isLast && pct > 0 && (
                                  <span className="text-[#F47521]">{pct}% complete</span>
                                )}
                              </div>
                              {isLast && pct > 0 && (
                                <div className="mt-1.5 h-1 w-40 overflow-hidden rounded-full bg-white/10">
                                  <div className="h-full bg-[#F47521]" style={{ width: `${pct}%` }} />
                                </div>
                              )}
                            </div>
                          </button>

                          {/* Toggle Read Checkmark */}
                          <button
                            type="button"
                            onClick={() => toggleChapterRead(seriesUrl, ch.url, !isRead)}
                            aria-label={isRead ? 'Mark as unread' : 'Mark as read'}
                            title={isRead ? 'Read (click to unmark)' : 'Mark as read'}
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                              isRead
                                ? 'bg-[#2ABDBB]/20 text-[#5eead4] hover:bg-[#2ABDBB]/30'
                                : 'bg-white/5 text-zinc-500 hover:bg-white/15 hover:text-zinc-200'
                            }`}
                          >
                            <CheckCircle2 className="h-4 w-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
