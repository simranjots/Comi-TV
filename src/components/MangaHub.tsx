import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  Flame,
  Loader2,
  Play,
  RefreshCw,
  Sparkles,
  Tv,
  Upload,
  X,
} from 'lucide-react';
import { apiUrl, resolveMediaUrl } from '../lib/api.ts';
import {
  exportMangaLibraryJson,
  getAllMangaProgress,
  getMangaBookmarks,
  getMangaProgress,
  importMangaLibraryJson,
  removeMangaProgress,
  subscribeMangaStore,
  type MangaBookmarkItem,
  type MangaCardItem,
  type MangaProgressRecord,
  type MangaSeriesDetail,
} from '../lib/mangaStore.ts';
import { MangaDetailModal } from './MangaDetailModal.tsx';
import { MangaReaderModal } from './MangaReaderModal.tsx';

interface MangaCatalogResponse {
  featured: MangaCardItem | null;
  spotlight?: MangaCardItem[];
  trending: MangaCardItem[];
  latest: MangaCardItem[];
  manga?: MangaCardItem[];
  manhwa: MangaCardItem[];
  manhua?: MangaCardItem[];
  completed?: MangaCardItem[];
  categories: {
    action: MangaCardItem[];
    fantasy: MangaCardItem[];
    romance: MangaCardItem[];
    seinen?: MangaCardItem[];
  };
  allItems: MangaCardItem[];
  totalCount: number;
}

type MangaTab =
  | 'discover'
  | 'trending'
  | 'latest'
  | 'manga'
  | 'manhwa'
  | 'manhua'
  | 'completed'
  | 'action'
  | 'fantasy'
  | 'romance'
  | 'seinen'
  | 'mylist';

const TABS: Array<{ id: MangaTab; label: string }> = [
  { id: 'discover', label: 'Discover' },
  { id: 'trending', label: 'Top Trending' },
  { id: 'latest', label: 'Latest' },
  { id: 'manga', label: 'Manga' },
  { id: 'manhwa', label: 'Manhwa' },
  { id: 'manhua', label: 'Manhua' },
  { id: 'completed', label: 'Completed' },
  { id: 'action', label: 'Action' },
  { id: 'fantasy', label: 'Fantasy' },
  { id: 'romance', label: 'Romance' },
  { id: 'seinen', label: 'Seinen' },
  { id: 'mylist', label: 'My List' },
];

function normalizeBaseTitle(title: string): string {
  return title
    .replace(/\s*\((?:color|colored|full\s*color|official|digital|remastered)[^)]*\)\s*/gi, '')
    .replace(/\s*:\s*(?:official\s+colored|colored\s+edition)\s*$/gi, '')
    .replace(/[^a-z0-9]+/gi, ' ')
    .toLowerCase()
    .trim();
}

function clubEditions(list: MangaCardItem[]): Array<MangaCardItem & { editionCount?: number }> {
  const groups = new Map<string, MangaCardItem[]>();
  for (const item of list) {
    const key = normalizeBaseTitle(item.title) || item.id;
    const arr = groups.get(key) || [];
    arr.push(item);
    groups.set(key, arr);
  }
  const out: Array<MangaCardItem & { editionCount?: number }> = [];
  for (const group of groups.values()) {
    const primary = group.find((g) => !/\(color/i.test(g.title)) || group[0];
    out.push({ ...primary, editionCount: group.length > 1 ? group.length : undefined });
  }
  return out;
}

interface CardProps {
  item: MangaCardItem & { editionCount?: number };
  rank?: number;
  progress?: MangaProgressRecord | null;
  onOpen: (item: MangaCardItem) => void;
}

function VizCard({ item, rank, progress, onOpen }: CardProps) {
  const pct =
    progress && progress.totalPages > 0
      ? Math.min(100, Math.round(((progress.pageIdx + 1) / progress.totalPages) * 100))
      : 0;

  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className={`tv-focusable group flex shrink-0 flex-col gap-2 rounded-lg text-left ${
        rank !== undefined ? 'w-[172px] sm:w-[196px]' : 'w-full'
      }`}
    >
      <div className="relative flex w-full items-end gap-1">
        {rank !== undefined && (
          <span
            aria-hidden="true"
            className="select-none font-display text-5xl font-black leading-none tracking-tighter text-white/15 transition-colors group-hover:text-[#2ABDBB] sm:text-6xl"
          >
            {rank}
          </span>
        )}
        <div className="relative aspect-[2/3] flex-1 overflow-hidden rounded-xl border border-white/[0.08] bg-[#14161F] transition-colors group-hover:border-[#2ABDBB]/80">
          {item.type && (
            <span className="absolute left-2 top-2 z-10 rounded-md bg-black/80 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-[#2ABDBB]">
              {item.type}
            </span>
          )}
          {item.editionCount && item.editionCount > 1 ? (
            <span className="absolute right-2 top-2 z-10 rounded-md bg-[#2ABDBB] px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-black">
              {item.editionCount} Eds
            </span>
          ) : item.official ? (
            <span className="absolute right-2 top-2 z-10 rounded-md bg-emerald-500/90 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-black">
              Official
            </span>
          ) : null}

          <img
            src={resolveMediaUrl(item.image)}
            alt={item.title}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="tv-focus-zoom h-full w-full object-cover object-top transition-transform duration-200"
          />

          <div className="tv-focus-reveal pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity duration-150">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#2ABDBB] text-black shadow-lg">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>

          {pct > 0 && (
            <div className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
              <div className="h-full bg-[#2ABDBB]" style={{ width: `${Math.max(5, pct)}%` }} />
            </div>
          )}
        </div>
      </div>

      <div className={`min-w-0 px-0.5 ${rank !== undefined ? 'pl-8' : ''}`}>
        <p className="line-clamp-2 font-display text-[13px] font-bold leading-snug text-zinc-100 group-hover:text-white">
          {item.title}
        </p>
        <p className="mt-0.5 truncate text-[11px] font-medium text-zinc-400">
          {progress
            ? `${progress.chapterTitle} · P.${progress.pageIdx + 1}`
            : [item.status, item.year].filter(Boolean).join(' · ') || item.authors?.[0] || ''}
        </p>
      </div>
    </button>
  );
}

interface RowProps {
  title: string;
  subtitle?: string;
  items: MangaCardItem[];
  progressMap: Record<string, MangaProgressRecord>;
  ranked?: boolean;
  onOpen: (item: MangaCardItem) => void;
  onViewAll?: () => void;
}

function MangaCarouselRow({
  title,
  subtitle,
  items,
  progressMap,
  ranked = false,
  onOpen,
  onViewAll,
}: RowProps) {
  const ref = useRef<HTMLDivElement>(null);
  const clubbed = useMemo(
    () => (ranked ? clubEditions(items).slice(0, 10) : clubEditions(items)),
    [items, ranked]
  );
  if (clubbed.length === 0) return null;

  const scroll = (dir: -1 | 1) => {
    ref.current?.scrollBy({ left: dir * 600, behavior: 'smooth' });
  };

  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-4">
        <div className="flex items-start gap-2.5 min-w-0">
          <span aria-hidden="true" className="mt-1 h-5 w-1 shrink-0 rounded-full bg-[#2ABDBB]" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-extrabold tracking-tight text-white sm:text-xl">
                {title}
              </h2>
              {onViewAll && (
                <button
                  type="button"
                  onClick={onViewAll}
                  className="inline-flex items-center gap-0.5 rounded-md px-2 py-0.5 text-xs font-bold text-[#2ABDBB] transition-colors hover:bg-[#2ABDBB]/15"
                >
                  <span>View All</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {subtitle && <p className="text-xs text-zinc-400">{subtitle}</p>}
          </div>
        </div>
        <div className="hidden items-center gap-1.5 sm:flex shrink-0">
          <button
            type="button"
            aria-label={`Scroll ${title} left`}
            onClick={() => scroll(-1)}
            className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/5 text-zinc-300 transition-colors hover:border-[#2ABDBB] hover:text-white"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label={`Scroll ${title} right`}
            onClick={() => scroll(1)}
            className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/5 text-zinc-300 transition-colors hover:border-[#2ABDBB] hover:text-white"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div ref={ref} className="no-scrollbar -mx-4 flex snap-x snap-proximity gap-3.5 overflow-x-auto px-4 py-1 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10">
        {clubbed.map((item, idx) => (
          <div key={item.id} className={ranked ? 'shrink-0 snap-start' : 'w-[144px] shrink-0 snap-start sm:w-[164px] md:w-[174px] lg:w-[186px]'}>
            <VizCard
              item={item}
              rank={ranked ? idx + 1 : undefined}
              progress={progressMap[item.url]}
              onOpen={onOpen}
            />
          </div>
        ))}
      </div>
    </section>
  );
}

interface MangaHubProps {
  searchQuery?: string;
  onWatchAnime?: (title: string) => void;
}

export function MangaHub({ searchQuery = '', onWatchAnime }: MangaHubProps) {
  const [data, setData] = useState<MangaCatalogResponse | null>(null);
  const [activeTab, setActiveTab] = useState<MangaTab>('discover');
  const [spotIdx, setSpotIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Synced local library state (Continue Reading + My List)
  const [historyList, setHistoryList] = useState<MangaProgressRecord[]>(() =>
    getAllMangaProgress()
  );
  const [bookmarks, setBookmarks] = useState<MangaBookmarkItem[]>(() => getMangaBookmarks());

  // Detail modal & Reader modal state
  const [selectedSeries, setSelectedSeries] = useState<{
    url: string;
    card?: Partial<MangaCardItem>;
  } | null>(null);
  const [readerState, setReaderState] = useState<{
    detail: MangaSeriesDetail;
    chapterIdx: number;
    pageIdx?: number;
  } | null>(null);
  const [quickResumingUrl, setQuickResumingUrl] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [newUpdatesByUrl, setNewUpdatesByUrl] = useState<Record<string, string>>({});
  const importInputRef = useRef<HTMLInputElement>(null);

  // Quietly check bookmarked series for newly released chapters since last visit
  useEffect(() => {
    if (bookmarks.length === 0) return;
    let cancelled = false;
    const toCheck = bookmarks.slice(0, 8);
    Promise.allSettled(
      toCheck.map((bm) =>
        fetch(apiUrl(`/api/manga/chapters?url=${encodeURIComponent(bm.url)}`))
          .then((r) => (r.ok ? r.json() : null))
          .then((d: MangaSeriesDetail | null) => {
            const latest = d?.chapters?.[0]?.title;
            if (latest && bm.lastKnownLatest && latest !== bm.lastKnownLatest) {
              return { url: bm.url, latest };
            }
            return null;
          })
      )
    ).then((results) => {
      if (cancelled) return;
      const updates: Record<string, string> = {};
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value) {
          updates[r.value.url] = r.value.latest;
        }
      }
      if (Object.keys(updates).length > 0) {
        setNewUpdatesByUrl(updates);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [bookmarks.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleExportBackup = () => {
    const json = exportMangaLibraryJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `comi-anime-manga-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupNotice('Library backup exported!');
    setTimeout(() => setBackupNotice(null), 3000);
  };

  const handleImportBackup = (file?: File) => {
    if (!file) return;
    file.text().then((text) => {
      const stats = importMangaLibraryJson(text);
      setBackupNotice(
        `Restored ${stats.bookmarks} bookmarks, ${stats.progress} reading positions & ${stats.readSeries} read histories.`
      );
      setTimeout(() => setBackupNotice(null), 4000);
    }).catch(() => {
      setBackupNotice('Invalid backup file.');
      setTimeout(() => setBackupNotice(null), 3000);
    });
  };

  // Live full-catalog search + sort + Load More state
  const [searchResults, setSearchResults] = useState<MangaCardItem[]>([]);
  const [searchSort, setSearchSort] = useState<'Popularity' | 'Latest Updates' | 'Best Match'>(
    'Popularity'
  );
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [searchOffset, setSearchOffset] = useState(0);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const sync = () => {
      setHistoryList(getAllMangaProgress());
      setBookmarks(getMangaBookmarks());
    };
    return subscribeMangaStore(sync);
  }, []);

  const progressMap = useMemo(() => {
    const map: Record<string, MangaProgressRecord> = {};
    for (const p of historyList) map[p.seriesUrl] = p;
    return map;
  }, [historyList]);

  const loadCatalog = (force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);
    setError(null);
    fetch(apiUrl(`/api/manga${force ? '?refresh=1' : ''}`))
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<MangaCatalogResponse>;
      })
      .then((json) => setData(json))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load manga'))
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  };

  useEffect(() => {
    loadCatalog(false);
  }, []);

  // Rotate spotlight smoothly every 8 seconds
  const spotlightSlides = useMemo(
    () => (data?.spotlight && data.spotlight.length > 0 ? data.spotlight : data?.featured ? [data.featured] : []),
    [data]
  );
  useEffect(() => {
    if (spotlightSlides.length <= 1) return;
    const t = setInterval(() => setSpotIdx((i) => (i + 1) % spotlightSlides.length), 8000);
    return () => clearInterval(t);
  }, [spotlightSlides.length]);

  // Live full-library search
  const runSearch = (q: string, sort: string, offset: number, append: boolean) => {
    setSearching(true);
    const qs = new URLSearchParams({ q, sort, offset: String(offset) });
    fetch(apiUrl(`/api/manga/search?${qs.toString()}`))
      .then((r) => (r.ok ? r.json() : { items: [], hasMore: false }))
      .then((d: { items?: MangaCardItem[]; hasMore?: boolean }) => {
        const next = d.items || [];
        setSearchResults((prev) => (append ? [...prev, ...next] : next));
        setSearchHasMore(Boolean(d.hasMore));
        setSearchOffset(offset + next.length);
      })
      .catch(() => {
        if (!append) setSearchResults([]);
        setSearchHasMore(false);
      })
      .finally(() => setSearching(false));
  };

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearchHasMore(false);
      setSearchOffset(0);
      return;
    }
    const timer = setTimeout(() => runSearch(q, searchSort, 0, false), 300);
    return () => clearTimeout(timer);
  }, [searchQuery, searchSort]);

  // 1-click resume from Continue Reading shelf directly into the Reader at exact saved page!
  const handleQuickResume = async (rec: MangaProgressRecord) => {
    setQuickResumingUrl(rec.seriesUrl);
    try {
      const res = await fetch(
        apiUrl(`/api/manga/chapters?url=${encodeURIComponent(rec.seriesUrl)}`)
      );
      if (!res.ok) throw new Error('Unable to resume');
      const detail = (await res.json()) as MangaSeriesDetail;
      const idx = detail.chapters.findIndex((c) => c.url === rec.chapterUrl);
      setReaderState({
        detail,
        chapterIdx: idx >= 0 ? idx : 0,
        pageIdx: idx >= 0 ? rec.pageIdx : 0,
      });
    } catch {
      setSelectedSeries({
        url: rec.seriesUrl,
        card: { title: rec.title, image: rec.cover, type: rec.type },
      });
    } finally {
      setQuickResumingUrl(null);
    }
  };

  const openDetail = (item: MangaCardItem) => {
    setSelectedSeries({ url: item.url, card: item });
  };

  const tabItems = useMemo(() => {
    if (!data) return [];
    if (activeTab === 'trending') return clubEditions(data.trending);
    if (activeTab === 'latest') return clubEditions(data.latest);
    if (activeTab === 'manga') return clubEditions(data.manga || []);
    if (activeTab === 'manhwa') return clubEditions(data.manhwa);
    if (activeTab === 'manhua') return clubEditions(data.manhua || []);
    if (activeTab === 'completed') return clubEditions(data.completed || []);
    if (activeTab === 'action') return clubEditions(data.categories.action);
    if (activeTab === 'fantasy') return clubEditions(data.categories.fantasy);
    if (activeTab === 'romance') return clubEditions(data.categories.romance);
    if (activeTab === 'seinen') return clubEditions(data.categories.seinen || []);
    return clubEditions(data.allItems);
  }, [data, activeTab]);

  const officialHits = useMemo(
    () => (data?.trending || []).filter((i) => i.official),
    [data]
  );

  const isSearching = searchQuery.trim().length > 0;
  const activeSpot = spotlightSlides[spotIdx % Math.max(1, spotlightSlides.length)] || null;
  const activeSpotProgress = activeSpot ? getMangaProgress(activeSpot.url) : null;

  return (
    <div className="space-y-7">
      {/* Manga Category Tabs Bar (matches ApneTV & Anime underline style) */}
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] pb-2">
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto sm:gap-2">
          {TABS.map((t) => {
            const active = !isSearching && activeTab === t.id;
            const count = t.id === 'mylist' ? bookmarks.length : undefined;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`tv-focusable tv-nav-item relative whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
                  active ? 'text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t.label}
                {count !== undefined && count > 0 ? ` (${count})` : ''}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-3 -bottom-2 h-0.5 rounded-full bg-[#2ABDBB]"
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => loadCatalog(true)}
          disabled={refreshing}
          className="tv-focusable inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">{refreshing ? 'Syncing...' : 'Refresh'}</span>
        </button>
      </div>

      {loading ? (
        <div className="flex items-center gap-3 py-16 text-sm text-zinc-400">
          <Loader2 className="h-5 w-5 animate-spin text-[#2ABDBB]" />
          <span>Loading your manga &amp; manhwa library...</span>
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-5 text-sm text-red-200">
          Failed to load manga: {error}
        </div>
      ) : isSearching ? (
        /* Live Full-Catalog Search Results */
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-extrabold text-white">
                Search: &ldquo;{searchQuery.trim()}&rdquo;
              </h2>
              <p className="text-xs text-zinc-400 tabular-nums">
                {searching && searchResults.length === 0
                  ? 'Searching full library...'
                  : `${searchResults.length} results loaded`}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {(['Popularity', 'Latest Updates', 'Best Match'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSearchSort(s)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    searchSort === s
                      ? 'bg-[#2ABDBB] text-black'
                      : 'border border-white/10 bg-white/5 text-zinc-300 hover:text-white'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {searching && searchResults.length === 0 ? (
            <div className="flex items-center gap-2 py-10 text-sm text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-[#2ABDBB]" />
              <span>Searching thousands of titles...</span>
            </div>
          ) : searchResults.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#13151E] p-10 text-center text-sm text-zinc-400">
              No titles matched &ldquo;{searchQuery.trim()}&rdquo;.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {searchResults.map((item) => (
                  <VizCard
                    key={item.id}
                    item={item}
                    progress={progressMap[item.url]}
                    onOpen={openDetail}
                  />
                ))}
              </div>
              {searchHasMore && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={searching}
                    onClick={() => runSearch(searchQuery.trim(), searchSort, searchOffset, true)}
                    className="rounded-xl border border-white/15 bg-white/10 px-6 py-2.5 text-xs font-bold text-white hover:bg-[#2ABDBB] hover:text-black disabled:opacity-50"
                  >
                    {searching ? 'Loading more...' : 'Load More Results'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      ) : activeTab === 'mylist' ? (
        /* Mihon / Tachimanga Style Reading List + Backup/Restore + Update Badges */
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-extrabold text-white">My Reading List</h2>
              <p className="text-xs text-zinc-400 tabular-nums">
                {bookmarks.length} saved
                {Object.keys(newUpdatesByUrl).length > 0
                  ? ` · ${Object.keys(newUpdatesByUrl).length} with new chapters`
                  : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportBackup}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-zinc-200 hover:border-[#2ABDBB] hover:text-white"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export Backup</span>
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-zinc-200 hover:border-[#2ABDBB] hover:text-white"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import Backup</span>
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  handleImportBackup(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          {backupNotice && (
            <div className="rounded-xl border border-[#2ABDBB]/40 bg-[#2ABDBB]/15 px-4 py-2 text-xs font-semibold text-[#5eead4]">
              {backupNotice}
            </div>
          )}

          {bookmarks.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-[#10121B] p-12 text-center">
              <Bookmark className="h-8 w-8 text-zinc-500" />
              <p className="text-sm text-zinc-300">
                No manga saved yet. Open any series and click <strong>Add to List</strong>.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {bookmarks.map((bm) => {
                const newCh = newUpdatesByUrl[bm.url];
                return (
                  <div key={bm.url} className="relative">
                    {newCh && (
                      <span className="pointer-events-none absolute -top-2 left-2 z-20 rounded-full bg-[#2ABDBB] px-2 py-0.5 text-[9px] font-extrabold uppercase text-black shadow-lg">
                        NEW · {newCh}
                      </span>
                    )}
                    <VizCard
                      item={{
                        id: bm.url,
                        url: bm.url,
                        title: bm.title,
                        image: bm.image,
                        type: bm.type,
                        status: bm.status,
                        year: bm.year,
                      }}
                      progress={progressMap[bm.url]}
                      onOpen={openDetail}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : data && activeTab === 'discover' ? (
        <div className="space-y-8">
          {/* Unified Manga Spotlight (matches ApneTV & Anime HeroSpotlight) */}
          {activeSpot && (
            <section className="relative flex min-h-[270px] items-end overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0D0F16] sm:min-h-[340px] lg:min-h-[400px]">
              <img
                src={resolveMediaUrl(activeSpot.image)}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-45"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#090A0F] via-[#090A0F]/82 to-[#090A0F]/20"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090A0F] via-[#090A0F]/30 to-transparent"
              />
              <div className="relative z-10 flex w-full items-end gap-5 p-5 sm:gap-7 sm:p-8 lg:p-10">
                <div className="h-36 w-24 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-[#14161F] shadow-2xl sm:h-44 sm:w-[118px] lg:h-52 lg:w-[138px]">
                  <img
                    src={resolveMediaUrl(activeSpot.image)}
                    alt={activeSpot.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover object-top"
                  />
                </div>
                <div className="min-w-0 max-w-2xl flex-1">
                  <div className="mb-2.5 flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider sm:text-[11px]">
                    <span className="inline-flex items-center gap-1 rounded bg-[#2ABDBB] px-2 py-0.5 text-black">
                      <Flame className="h-3 w-3 fill-current" />
                      Manga Spotlight
                    </span>
                    {activeSpot.type && (
                      <span className="rounded bg-white/12 px-2 py-0.5 text-zinc-200">
                        {activeSpot.type}
                      </span>
                    )}
                    {activeSpot.official && (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
                        <Sparkles className="h-3 w-3" />
                        Official
                      </span>
                    )}
                    {activeSpot.hasAnime && (
                      <span className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-2 py-0.5 text-sky-300">
                        <Tv className="h-3 w-3" />
                        Anime
                      </span>
                    )}
                    {activeSpot.year && (
                      <span className="rounded bg-white/12 px-2 py-0.5 text-zinc-200 tabular-nums">
                        {activeSpot.year}
                      </span>
                    )}
                  </div>

                  <h1 className="line-clamp-2 font-display text-2xl font-extrabold tracking-tight text-white sm:text-4xl lg:text-5xl">
                    {activeSpot.title}
                  </h1>
                  {activeSpot.authors && activeSpot.authors.length > 0 && (
                    <p className="mt-1 text-xs font-medium text-zinc-300">
                      By <span className="text-white">{activeSpot.authors.join(', ')}</span>
                    </p>
                  )}

                  {activeSpot.genres && activeSpot.genres.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {activeSpot.genres.slice(0, 4).map((g) => (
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
                      onClick={() => openDetail(activeSpot)}
                      className="tv-focusable inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2ABDBB] px-5 py-2.5 text-sm font-extrabold text-black shadow-lg shadow-[#2ABDBB]/20 hover:bg-[#49d4d2]"
                    >
                      <BookOpen className="h-4 w-4" />
                      <span>
                        {activeSpotProgress
                          ? `Continue ${activeSpotProgress.chapterTitle}`
                          : 'Read Series'}
                      </span>
                    </button>
                  </div>

                  {spotlightSlides.length > 1 && (
                    <div className="mt-4 flex items-center gap-1.5">
                      {spotlightSlides.map((s, idx) => (
                        <button
                          key={s.id}
                          type="button"
                          aria-label={`Spotlight ${s.title}`}
                          onClick={() => setSpotIdx(idx)}
                          className={`h-1.5 rounded-full transition-all ${
                            idx === spotIdx % spotlightSlides.length
                              ? 'w-7 bg-[#2ABDBB]'
                              : 'w-2 bg-white/30 hover:bg-white/60'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Continue Reading Shelf (Mihon / VIZ Style — 1-Click Resume!) */}
          {historyList.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2.5">
                <span aria-hidden="true" className="h-5 w-1 rounded-full bg-[#2ABDBB]" />
                <div>
                  <h2 className="font-display text-lg font-extrabold text-white sm:text-xl">
                    Continue Reading
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Pick up right where you left off — exact chapter &amp; page saved
                  </p>
                </div>
              </div>

              <div className="no-scrollbar -mx-4 flex snap-x snap-proximity gap-3.5 overflow-x-auto px-4 py-1 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10">
                {historyList.slice(0, 12).map((rec) => {
                  const pct =
                    rec.totalPages > 0
                      ? Math.min(100, Math.round(((rec.pageIdx + 1) / rec.totalPages) * 100))
                      : 0;
                  const busy = quickResumingUrl === rec.seriesUrl;
                  return (
                    <div
                      key={rec.seriesUrl}
                      className="group relative flex w-[270px] shrink-0 snap-start items-center gap-3 overflow-hidden rounded-xl border border-white/10 bg-[#12141E] p-2.5 transition-colors hover:border-[#2ABDBB]"
                    >
                      <button
                        type="button"
                        onClick={() => handleQuickResume(rec)}
                        className="tv-focusable flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left"
                      >
                        <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-lg bg-[#1A1D2B]">
                          {rec.cover ? (
                            <img
                              src={resolveMediaUrl(rec.cover)}
                              alt={rec.title}
                              className="h-full w-full object-cover object-top"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center">
                              <BookOpen className="h-5 w-5 text-zinc-500" />
                            </div>
                          )}
                          <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                            {busy ? (
                              <Loader2 className="h-4 w-4 animate-spin text-[#2ABDBB]" />
                            ) : (
                              <Play className="h-4 w-4 fill-current text-[#2ABDBB]" />
                            )}
                          </div>
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="truncate font-display text-sm font-bold text-white">
                            {rec.title}
                          </p>
                          <p className="truncate text-xs font-semibold text-[#2ABDBB]">
                            {rec.chapterTitle}
                          </p>
                          <p className="text-[11px] text-zinc-400 tabular-nums">
                            Page {rec.pageIdx + 1} of {rec.totalPages} · {pct}%
                          </p>
                          <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                            <div className="h-full bg-[#2ABDBB]" style={{ width: `${Math.max(4, pct)}%` }} />
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        aria-label={`Remove ${rec.title} from Continue Reading`}
                        onClick={() => removeMangaProgress(rec.seriesUrl)}
                        className="touch-visible absolute right-2 top-2 rounded-full p-1 text-zinc-400 opacity-0 transition-opacity hover:bg-white/10 hover:text-white group-hover:opacity-100"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Editorial Numbered Top 10 Trending */}
          <MangaCarouselRow
            title="Top 10 Most Popular"
            subtitle="Highest-ranked manga & manhwa right now"
            items={data.trending}
            progressMap={progressMap}
            ranked
            onOpen={openDetail}
            onViewAll={() => setActiveTab('trending')}
          />

          {/* Latest Updates */}
          <MangaCarouselRow
            title="Latest Chapter Updates"
            subtitle="Fresh releases updated today"
            items={data.latest}
            progressMap={progressMap}
            onOpen={openDetail}
            onViewAll={() => setActiveTab('latest')}
          />

          {/* Official Translations Spotlight (MANGA Plus / VIZ vibe) */}
          {officialHits.length >= 4 && (
            <MangaCarouselRow
              title="Official Translations"
              subtitle="Clean, official high-resolution releases"
              items={officialHits}
              progressMap={progressMap}
              onOpen={openDetail}
            />
          )}

          {/* Top Manhwa & Webtoons */}
          <MangaCarouselRow
            title="Top Manhwa & Webtoons"
            subtitle="Full-color Korean hits — auto-opens in Vertical Scroll"
            items={data.manhwa}
            progressMap={progressMap}
            onOpen={openDetail}
            onViewAll={() => setActiveTab('manhwa')}
          />

          {/* Completed Classics */}
          {data.completed && data.completed.length > 0 && (
            <MangaCarouselRow
              title="Completed Classics"
              subtitle="Binge full finished stories from Chapter 1 to Finale"
              items={data.completed}
              progressMap={progressMap}
              onOpen={openDetail}
              onViewAll={() => setActiveTab('completed')}
            />
          )}

          <MangaCarouselRow
            title="Action & Shounen"
            items={data.categories.action}
            progressMap={progressMap}
            onOpen={openDetail}
            onViewAll={() => setActiveTab('action')}
          />

          <MangaCarouselRow
            title="Fantasy & Adventure"
            items={data.categories.fantasy}
            progressMap={progressMap}
            onOpen={openDetail}
            onViewAll={() => setActiveTab('fantasy')}
          />

          <MangaCarouselRow
            title="Seinen Masterpieces"
            items={data.categories.seinen || []}
            progressMap={progressMap}
            onOpen={openDetail}
            onViewAll={() => setActiveTab('seinen')}
          />

          <MangaCarouselRow
            title="Romance & Drama"
            items={data.categories.romance}
            progressMap={progressMap}
            onOpen={openDetail}
            onViewAll={() => setActiveTab('romance')}
          />

          {data.manhua && data.manhua.length > 0 && (
            <MangaCarouselRow
              title="Top Manhua"
              subtitle="Popular Chinese full-color series"
              items={data.manhua}
              progressMap={progressMap}
              onOpen={openDetail}
              onViewAll={() => setActiveTab('manhua')}
            />
          )}
        </div>
      ) : (
        /* Category Grid View */
        <section className="space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-2xl font-extrabold text-white">
              {TABS.find((t) => t.id === activeTab)?.label}
            </h2>
            <span className="text-xs text-zinc-400 tabular-nums">{tabItems.length} titles</span>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {tabItems.map((item) => (
              <VizCard
                key={item.id}
                item={item}
                progress={progressMap[item.url]}
                onOpen={openDetail}
              />
            ))}
          </div>
        </section>
      )}

      {/* VIZ-Style Series Detail Modal */}
      {selectedSeries && !readerState && (
        <MangaDetailModal
          seriesUrl={selectedSeries.url}
          initialCard={selectedSeries.card}
          onSelectSeries={(url, title) => setSelectedSeries({ url, card: { title } })}
          onStartReading={(detail, chapterIdx, resumePageIdx) => {
            setReaderState({ detail, chapterIdx, pageIdx: resumePageIdx });
          }}
          onWatchAnime={onWatchAnime}
          onClose={() => setSelectedSeries(null)}
        />
      )}

      {/* Fullscreen VIZ / Webtoon Reader */}
      {readerState && (
        <MangaReaderModal
          detail={readerState.detail}
          initialChapterIdx={readerState.chapterIdx}
          initialPageIdx={readerState.pageIdx}
          onClose={() => setReaderState(null)}
        />
      )}
    </div>
  );
}
