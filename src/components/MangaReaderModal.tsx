import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Columns2,
  HelpCircle,
  Images,
  List,
  Loader2,
  Maximize2,
  Minimize2,
  Rows3,
  Search,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiUrl } from '../lib/api.ts';
import {
  getMangaProgress,
  getMangaSeriesPrefs,
  getReadChapters,
  saveMangaProgress,
  saveMangaSeriesPrefs,
  type MangaChapterItem,
  type MangaDirection,
  type MangaLayoutMode,
  type MangaSeriesDetail,
  type MangaWebtoonWidth,
} from '../lib/mangaStore.ts';

interface MangaReaderModalProps {
  detail: MangaSeriesDetail;
  initialChapterIdx: number;
  initialPageIdx?: number;
  onClose: () => void;
}

const ZOOM_STEPS = [1, 1.25, 1.5, 2];

const WIDTH_CLASS: Record<MangaWebtoonWidth, string> = {
  compact: 'max-w-xl',
  comfort: 'max-w-3xl',
  full: 'max-w-5xl',
};

export function MangaReaderModal({
  detail,
  initialChapterIdx,
  initialPageIdx,
  onClose,
}: MangaReaderModalProps) {
  const seriesUrl = detail.url;
  const chapters = detail.chapters;
  const isManhwaLike = /manhwa|manhua|webtoon/i.test(detail.type || '');

  const savedPrefs = useMemo(() => getMangaSeriesPrefs(seriesUrl), [seriesUrl]);

  const [chapterIdx, setChapterIdx] = useState(
    Math.max(0, Math.min(chapters.length - 1, initialChapterIdx))
  );
  const [pages, setPages] = useState<string[]>([]);
  const [pageIdx, setPageIdx] = useState(initialPageIdx ?? 0);
  const [pendingResumePage, setPendingResumePage] = useState<number | null>(
    initialPageIdx !== undefined ? initialPageIdx : null
  );
  const [widePages, setWidePages] = useState<Record<string, boolean>>({});
  const [readSet, setReadSet] = useState<Set<string>>(() => getReadChapters(seriesUrl));

  const [loadingPages, setLoadingPages] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Per-series persisted reading mode (auto-selects Webtoon vertical scroll for Manhwa/Manhua!)
  const [layout, setLayout] = useState<MangaLayoutMode>(
    savedPrefs.layout || (isManhwaLike ? 'webtoon' : 'single')
  );
  const [direction, setDirection] = useState<MangaDirection>(savedPrefs.direction || 'ltr');
  const [webtoonWidth, setWebtoonWidth] = useState<MangaWebtoonWidth>(
    savedPrefs.width || 'comfort'
  );
  const [zoomIdx, setZoomIdx] = useState(0);

  const [chromeVisible, setChromeVisible] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [thumbsOpen, setThumbsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [chapterFilter, setChapterFilter] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudText, setHudText] = useState<string | null>(null);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const restoredScrollForChapterRef = useRef<string>('');

  const activeChapter: MangaChapterItem | null = chapters[chapterIdx] || null;
  const zoom = ZOOM_STEPS[zoomIdx];

  const flashHud = useCallback((msg: string) => {
    setHudText(msg);
    setTimeout(() => setHudText((cur) => (cur === msg ? null : cur)), 1350);
  }, []);

  const updateLayout = useCallback(
    (next: MangaLayoutMode) => {
      setLayout(next);
      setZoomIdx(0);
      saveMangaSeriesPrefs(seriesUrl, { layout: next });
      flashHud(
        next === 'webtoon'
          ? 'Vertical Scroll'
          : next === 'spread'
            ? '2-Page Book Spread'
            : 'Single Page Fit'
      );
    },
    [seriesUrl, flashHud]
  );

  const updateDirection = useCallback(
    (next: MangaDirection) => {
      setDirection(next);
      saveMangaSeriesPrefs(seriesUrl, { direction: next });
      flashHud(next === 'rtl' ? 'Right-to-Left (Manga)' : 'Left-to-Right');
    },
    [seriesUrl, flashHud]
  );

  const cycleWidth = useCallback(() => {
    const order: MangaWebtoonWidth[] = ['compact', 'comfort', 'full'];
    const next = order[(order.indexOf(webtoonWidth) + 1) % order.length];
    setWebtoonWidth(next);
    saveMangaSeriesPrefs(seriesUrl, { width: next });
    flashHud(`Strip Width: ${next.toUpperCase()}`);
  }, [webtoonWidth, seriesUrl, flashHud]);

  // 1. Fetch pages for active chapter
  useEffect(() => {
    if (!activeChapter) return;
    let cancelled = false;
    setLoadingPages(true);
    setError(null);
    setZoomIdx(0);
    setWidePages({});
    pageRefs.current = [];
    restoredScrollForChapterRef.current = '';

    fetch(apiUrl(`/api/manga/pages?url=${encodeURIComponent(activeChapter.url)}`))
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        return data as { pages: string[] };
      })
      .then((json) => {
        if (cancelled) return;
        const list = json.pages || [];
        setPages(list);

        if (pendingResumePage !== null && list.length > 0) {
          const clamped = Math.min(Math.max(0, pendingResumePage), list.length - 1);
          setPageIdx(clamped);
          setPendingResumePage(null);
          if (clamped > 0) {
            flashHud(`Resumed at Page ${clamped + 1} of ${list.length}`);
          }
        } else {
          setPageIdx(0);
          if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load chapter pages');
      })
      .finally(() => {
        if (!cancelled) setLoadingPages(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeChapter]); // eslint-disable-line react-hooks/exhaustive-deps

  // 2. Restore exact vertical scroll position when opening a Manhwa/Webtoon chapter
  useEffect(() => {
    if (layout !== 'webtoon' || loadingPages || pages.length === 0 || !activeChapter) return;
    if (restoredScrollForChapterRef.current === activeChapter.url) return;
    restoredScrollForChapterRef.current = activeChapter.url;

    const saved = getMangaProgress(seriesUrl);
    if (saved && saved.chapterUrl === activeChapter.url && saved.pageIdx > 0) {
      const targetEl = pageRefs.current[saved.pageIdx];
      if (targetEl) {
        requestAnimationFrame(() => {
          targetEl.scrollIntoView({ behavior: 'auto', block: 'start' });
        });
      }
    }
  }, [layout, loadingPages, pages.length, activeChapter, seriesUrl]);

  // 3. Track exact visible page while scrolling in Webtoon mode
  useEffect(() => {
    if (layout !== 'webtoon' || pages.length === 0) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            const idx = Number((entry.target as HTMLElement).dataset.pageIdx);
            if (Number.isFinite(idx)) {
              bestIdx = idx;
              bestRatio = entry.intersectionRatio;
            }
          }
        }
        if (bestIdx >= 0) setPageIdx(bestIdx);
      },
      { root: container, threshold: [0.2, 0.5, 0.8] }
    );

    pageRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [layout, pages]);

  // 4. Persist exact reading progress automatically on every page/chapter change
  useEffect(() => {
    if (!activeChapter || pages.length === 0) return;
    saveMangaProgress({
      seriesUrl,
      title: detail.title,
      cover: detail.cover,
      type: detail.type,
      chapterUrl: activeChapter.url,
      chapterTitle: activeChapter.title,
      chapterNumber: activeChapter.number,
      pageIdx,
      totalPages: pages.length,
      updatedAt: Date.now(),
    });
    setReadSet((prev) => {
      if (prev.has(activeChapter.url)) return prev;
      const next = new Set(prev);
      next.add(activeChapter.url);
      return next;
    });
  }, [seriesUrl, detail.title, detail.cover, detail.type, activeChapter, pageIdx, pages.length]);

  // 5. Preload next 4 pages + previous 1 page for zero-flash turning
  useEffect(() => {
    if (pages.length === 0) return;
    const toLoad = [pageIdx - 1, pageIdx + 1, pageIdx + 2, pageIdx + 3, pageIdx + 4];
    for (const i of toLoad) {
      const url = pages[i];
      if (!url) continue;
      const img = new Image();
      img.src = apiUrl(url);
    }
  }, [pages, pageIdx]);

  // Track Fullscreen status
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      rootRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  // Determine spread pages — auto-isolates wide double-page artwork!
  const spreadPages = useMemo(() => {
    if (pages.length === 0) return [];
    const cur = pages[pageIdx];
    if (layout !== 'spread' || !cur || widePages[cur]) return [cur];
    const next = pages[pageIdx + 1];
    if (!next || widePages[next]) return [cur];
    return direction === 'rtl' ? [next, cur] : [cur, next];
  }, [pages, pageIdx, layout, direction, widePages]);

  const activeStep = spreadPages.length === 2 ? 2 : 1;

  const hasNewerChapter = chapterIdx > 0; // Latest-first: index 0 is newest
  const hasOlderChapter = chapterIdx < chapters.length - 1;

  const goNextPage = useCallback(() => {
    if (pages.length === 0) return;
    if (pageIdx + activeStep < pages.length) {
      setZoomIdx(0);
      setPageIdx((p) => Math.min(pages.length - 1, p + activeStep));
    } else if (hasNewerChapter) {
      setPendingResumePage(null);
      setChapterIdx((c) => c - 1);
      flashHud(`Next: ${chapters[chapterIdx - 1]?.title || 'Chapter'}`);
    }
  }, [pages.length, pageIdx, activeStep, hasNewerChapter, chapterIdx, chapters, flashHud]);

  const goPrevPage = useCallback(() => {
    if (pages.length === 0) return;
    if (pageIdx > 0) {
      setZoomIdx(0);
      setPageIdx((p) => Math.max(0, p - (layout === 'spread' ? 2 : 1)));
    } else if (hasOlderChapter) {
      setPendingResumePage(null);
      setChapterIdx((c) => c + 1);
      flashHud(`Previous: ${chapters[chapterIdx + 1]?.title || 'Chapter'}`);
    }
  }, [pages.length, pageIdx, layout, hasOlderChapter, chapterIdx, chapters, flashHud]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      if (e.key === 'Escape') {
        if (helpOpen) setHelpOpen(false);
        else if (drawerOpen) setDrawerOpen(false);
        else if (thumbsOpen) setThumbsOpen(false);
        else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
        else onClose();
        return;
      }
      if (e.key === '?') {
        setHelpOpen((h) => !h);
        return;
      }
      const lower = e.key.toLowerCase();
      if (lower === 't') {
        setThumbsOpen((o) => !o);
        return;
      }
      if (lower === 'f') {
        toggleFullscreen();
        return;
      }
      if (lower === 'c') {
        setDrawerOpen((o) => !o);
        return;
      }
      if (lower === 'd') {
        updateLayout(layout === 'spread' ? 'single' : 'spread');
        return;
      }
      if (lower === 'w') {
        updateLayout(layout === 'webtoon' ? 'single' : 'webtoon');
        return;
      }
      if (lower === 'r') {
        updateDirection(direction === 'ltr' ? 'rtl' : 'ltr');
        return;
      }
      if (layout === 'webtoon') return;
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        if (direction === 'rtl' && e.key === 'ArrowRight') goPrevPage();
        else goNextPage();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (direction === 'rtl') goNextPage();
        else goPrevPage();
      } else if (e.key === 'Home') {
        setPageIdx(0);
      } else if (e.key === 'End' && pages.length > 0) {
        setPageIdx(pages.length - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    drawerOpen,
    helpOpen,
    thumbsOpen,
    onClose,
    layout,
    direction,
    goNextPage,
    goPrevPage,
    pages.length,
    toggleFullscreen,
    updateLayout,
    updateDirection,
  ]);

  const filteredChapters = useMemo(() => {
    const q = chapterFilter.trim().toLowerCase();
    if (!q) return chapters;
    return chapters.filter((c) => c.title.toLowerCase().includes(q));
  }, [chapters, chapterFilter]);

  const progressPct =
    pages.length > 0
      ? Math.min(100, ((Math.min(pages.length, pageIdx + activeStep)) / pages.length) * 100)
      : 0;

  return (
    <div
      ref={rootRef}
      data-tv-modal="true"
      role="dialog"
      aria-modal="true"
      aria-label={`Reading ${detail.title}`}
      className="fixed inset-0 z-50 flex h-dvh w-screen flex-col overflow-hidden bg-[#040406] text-zinc-100"
    >
      {/* Top Auto-Hiding VIZ Header */}
      {chromeVisible && (
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#0A0B10] px-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to series"
              className="tv-focusable flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-[#F47521] hover:text-black"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h2 className="truncate font-display text-sm font-extrabold text-white">
                {detail.title}
              </h2>
              <p className="truncate text-[11px] font-medium text-zinc-400">
                {activeChapter?.title || 'Loading...'}
                {activeChapter?.date ? ` · ${activeChapter.date}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Layout Mode Switcher */}
            <div className="flex items-center gap-0.5 rounded-lg bg-white/5 p-0.5">
              <button
                type="button"
                title="Single Page (Fit to Screen)"
                onClick={() => updateLayout('single')}
                className={`rounded-md p-1.5 ${layout === 'single' ? 'bg-[#F47521] text-black' : 'text-zinc-300 hover:text-white'}`}
              >
                <Square className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Book Spread (D)"
                onClick={() => updateLayout('spread')}
                className={`hidden rounded-md p-1.5 sm:inline-flex ${layout === 'spread' ? 'bg-[#F47521] text-black' : 'text-zinc-300 hover:text-white'}`}
              >
                <Columns2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Vertical Webtoon Scroll (W)"
                onClick={() => updateLayout('webtoon')}
                className={`rounded-md p-1.5 ${layout === 'webtoon' ? 'bg-[#F47521] text-black' : 'text-zinc-300 hover:text-white'}`}
              >
                <Rows3 className="h-4 w-4" />
              </button>
            </div>

            {layout === 'webtoon' ? (
              <button
                type="button"
                onClick={cycleWidth}
                title="Change reading strip width"
                className="hidden rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-bold uppercase text-zinc-200 hover:border-[#F47521] sm:inline-flex"
              >
                {webtoonWidth}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  title="Toggle Direction (R)"
                  onClick={() => updateDirection(direction === 'ltr' ? 'rtl' : 'ltr')}
                  className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-bold uppercase text-zinc-200 hover:border-[#F47521]"
                >
                  {direction}
                </button>
                <button
                  type="button"
                  title="Zoom"
                  onClick={() => setZoomIdx((i) => (i + 1) % ZOOM_STEPS.length)}
                  className="hidden items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-[11px] font-bold text-zinc-200 hover:border-[#F47521] md:inline-flex"
                >
                  {zoom > 1 ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}
                  <span>{zoom === 1 ? 'Fit' : `${Math.round(zoom * 100)}%`}</span>
                </button>
              </>
            )}

            {layout !== 'webtoon' && (
              <button
                type="button"
                onClick={() => setThumbsOpen((o) => !o)}
                title="Page Thumbnails (T)"
                className={`rounded-lg border p-1.5 ${
                  thumbsOpen
                    ? 'border-[#F47521] bg-[#F47521] text-black'
                    : 'border-white/10 bg-white/5 text-zinc-200 hover:border-[#F47521]'
                }`}
              >
                <Images className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setHelpOpen((h) => !h)}
              title="Keyboard Shortcuts (?)"
              className={`hidden rounded-lg border p-1.5 sm:inline-flex ${
                helpOpen
                  ? 'border-[#F47521] bg-[#F47521] text-black'
                  : 'border-white/10 bg-white/5 text-zinc-200 hover:border-[#F47521]'
              }`}
            >
              <HelpCircle className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              title="Fullscreen (F)"
              className="hidden rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-200 hover:border-[#F47521] sm:inline-flex"
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen((o) => !o)}
              title="Chapters (C)"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-xs font-bold text-white hover:bg-[#F47521] hover:text-black"
            >
              <List className="h-4 w-4" />
              <span className="hidden sm:inline">Chapters</span>
            </button>
          </div>
        </header>
      )}

      {/* HUD Toast */}
      {hudText && (
        <div className="pointer-events-none fixed left-1/2 top-16 z-50 -translate-x-1/2 rounded-full bg-black/90 px-4 py-1.5 text-xs font-bold text-[#F47521] shadow-2xl ring-1 ring-[#F47521]/40">
          {hudText}
        </div>
      )}

      {/* Main Reading Viewport */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {loadingPages ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-zinc-400">
            <Loader2 className="h-8 w-8 animate-spin text-[#F47521]" />
            <p className="text-xs font-medium">Loading {activeChapter?.title || 'chapter'}...</p>
          </div>
        ) : error ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <BookOpen className="h-10 w-10 text-[#F47521]" />
            <p className="max-w-md text-sm text-zinc-200">{error}</p>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-[#F47521] px-4 py-2 text-xs font-bold text-black"
            >
              Back to Series
            </button>
          </div>
        ) : layout === 'webtoon' ? (
          /* Seamless Vertical Scroll Mode (Manhwa / Manhua / Webtoon) */
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto"
            onClick={(e) => {
              // Tap image center to toggle distraction-free mode
              if ((e.target as HTMLElement).tagName !== 'BUTTON') {
                setChromeVisible((v) => !v);
              }
            }}
          >
            <div className={`mx-auto flex w-full flex-col items-center ${WIDTH_CLASS[webtoonWidth]}`}>
              {pages.map((src, i) => (
                <div
                  key={src}
                  data-page-idx={i}
                  ref={(el) => {
                    pageRefs.current[i] = el;
                  }}
                  className="w-full"
                >
                  <img
                    src={apiUrl(src)}
                    alt={`Page ${i + 1}`}
                    loading="lazy"
                    className="block h-auto w-full select-none"
                  />
                </div>
              ))}

              {/* End-of-Chapter Transition Card */}
              <div className="my-8 flex w-full flex-col items-center gap-4 rounded-2xl border border-white/10 bg-[#0F1119] p-6 text-center">
                <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Finished {activeChapter?.title}
                </p>
                <div className="flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    disabled={!hasOlderChapter}
                    onClick={() => {
                      setPendingResumePage(null);
                      setChapterIdx((c) => c + 1);
                    }}
                    className="rounded-xl border border-white/15 bg-white/10 px-5 py-3 text-xs font-bold text-white hover:bg-white/20 disabled:opacity-30"
                  >
                    ← {hasOlderChapter ? chapters[chapterIdx + 1].title : 'First Chapter'}
                  </button>
                  <button
                    type="button"
                    disabled={!hasNewerChapter}
                    onClick={() => {
                      setPendingResumePage(null);
                      setChapterIdx((c) => c - 1);
                    }}
                    className="rounded-xl bg-[#F47521] px-6 py-3 text-xs font-extrabold text-black hover:bg-[#ff8c3d] disabled:opacity-30"
                  >
                    {hasNewerChapter ? `Next: ${chapters[chapterIdx - 1].title} →` : 'Caught Up!'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Fit-to-Screen Single Page / Smart 2-Page Spread Mode */
          <div
            className={`relative flex min-h-0 flex-1 items-center justify-center select-none touch-pan-y ${
              zoom > 1 ? 'overflow-auto' : 'overflow-hidden'
            }`}
            onTouchStart={(e) => setTouchStartX(e.touches[0]?.clientX ?? null)}
            onTouchEnd={(e) => {
              if (touchStartX === null) return;
              const endX = e.changedTouches[0]?.clientX ?? touchStartX;
              const dx = endX - touchStartX;
              setTouchStartX(null);
              if (Math.abs(dx) < 50) return;
              if (dx < 0) {
                if (direction === 'rtl') goPrevPage();
                else goNextPage();
              } else {
                if (direction === 'rtl') goNextPage();
                else goPrevPage();
              }
            }}
          >
            {/* Left Tap Zone */}
            <button
              type="button"
              aria-label={direction === 'rtl' ? 'Next page' : 'Previous page'}
              onClick={direction === 'rtl' ? goNextPage : goPrevPage}
              className="group absolute inset-y-0 left-0 z-20 flex w-[28%] items-center justify-start pl-3 text-white/0 transition-colors hover:text-white/90"
            >
              <span className="rounded-full bg-black/75 p-2.5">
                <ChevronLeft className="h-6 w-6" />
              </span>
            </button>

            {/* Center Tap Zone: Single-click toggles toolbar, Double-click toggles 150% Zoom */}
            <button
              type="button"
              aria-label="Toggle reader toolbar"
              onClick={() => setChromeVisible((v) => !v)}
              onDoubleClick={() => setZoomIdx((i) => (i === 0 ? 2 : 0))}
              className="absolute inset-y-0 left-[28%] right-[28%] z-10 cursor-pointer bg-transparent"
            />

            {/* Right Tap Zone */}
            <button
              type="button"
              aria-label={direction === 'rtl' ? 'Previous page' : 'Next page'}
              onClick={direction === 'rtl' ? goPrevPage : goNextPage}
              className="group absolute inset-y-0 right-0 z-20 flex w-[28%] items-center justify-end pr-3 text-white/0 transition-colors hover:text-white/90"
            >
              <span className="rounded-full bg-black/75 p-2.5">
                <ChevronRight className="h-6 w-6" />
              </span>
            </button>

            <div
              className="relative flex h-full w-full items-center justify-center p-1 sm:p-2"
              style={zoom > 1 ? { transform: `scale(${zoom})`, transformOrigin: 'center center' } : undefined}
            >
              {spreadPages.map((src, idx) => (
                <img
                  key={`${src}-${idx}`}
                  src={apiUrl(src)}
                  alt={`Page ${pageIdx + idx + 1}`}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalHeight > 0 && img.naturalWidth > img.naturalHeight * 1.15) {
                      setWidePages((prev) => (prev[src] ? prev : { ...prev, [src]: true }));
                    }
                  }}
                  className={
                    layout === 'spread' && spreadPages.length === 2
                      ? 'h-full max-h-full max-w-[50%] object-contain'
                      : 'h-full max-h-full max-w-full object-contain'
                  }
                />
              ))}
              {layout === 'spread' && spreadPages.length === 2 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-1/2 w-8 -translate-x-1/2 bg-gradient-to-r from-transparent via-black/45 to-transparent"
                />
              )}
            </div>
          </div>
        )}

        {/* Searchable Chapters Drawer with Read Checkmarks */}
        {drawerOpen && (
          <aside className="absolute inset-y-0 right-0 z-40 flex w-80 max-w-[88vw] flex-col border-l border-white/10 bg-[#0D0F16] shadow-2xl">
            <div className="space-y-2.5 border-b border-white/10 p-3.5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-white">
                  Chapters ({chapters.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="search"
                  value={chapterFilter}
                  onChange={(e) => setChapterFilter(e.target.value)}
                  placeholder="Jump to chapter..."
                  className="w-full rounded-lg border border-white/10 bg-white/5 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-[#F47521] focus:outline-none"
                />
              </div>
            </div>
            <div className="flex-1 space-y-1 overflow-y-auto p-2">
              {filteredChapters.map((ch) => {
                const realIdx = chapters.findIndex((c) => c.id === ch.id);
                const active = realIdx === chapterIdx;
                const isRead = readSet.has(ch.url);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setPendingResumePage(null);
                      setChapterIdx(realIdx);
                      setDrawerOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-semibold ${
                      active
                        ? 'bg-[#F47521] text-black'
                        : isRead
                          ? 'text-zinc-400 hover:bg-white/10'
                          : 'text-zinc-100 hover:bg-white/10'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{ch.title}</span>
                      {ch.date && (
                        <span className={`block text-[10px] font-normal ${active ? 'text-black/70' : 'text-zinc-500'}`}>
                          {ch.date}
                        </span>
                      )}
                    </span>
                    <span className="ml-2 shrink-0">
                      {active ? (
                        <span className="rounded bg-black/20 px-1.5 py-0.5 text-[9px] font-bold uppercase">
                          Now
                        </span>
                      ) : isRead ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#5eead4]" />
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>
        )}
        {/* Keyboard Shortcuts Cheat Sheet (? key) */}
        {helpOpen && (
          <div
            className="absolute inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
            onClick={() => setHelpOpen(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#0E1019] p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-display text-sm font-extrabold text-white">
                  Reader Shortcuts
                </h3>
                <button
                  type="button"
                  onClick={() => setHelpOpen(false)}
                  className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-1.5 text-xs">
                {[
                  ['← / → / Space', 'Previous / Next Page'],
                  ['Double-Click Center', 'Toggle 150% Zoom'],
                  ['Single-Click Center', 'Hide / Show Controls'],
                  ['D', 'Toggle 2-Page Spread'],
                  ['W', 'Toggle Webtoon Vertical Scroll'],
                  ['R', 'Toggle LTR / RTL Direction'],
                  ['T', 'Toggle Page Thumbnails Strip'],
                  ['C', 'Open Chapters Drawer'],
                  ['F', 'Toggle Fullscreen'],
                  ['Home / End', 'First / Last Page'],
                  ['?', 'Show This Help'],
                  ['Esc', 'Close Overlay / Exit'],
                ].map(([key, label]) => (
                  <div key={key} className="flex items-center justify-between py-1">
                    <span className="text-zinc-300">{label}</span>
                    <kbd className="rounded bg-white/10 px-2 py-0.5 font-mono text-[10px] font-bold text-[#F47521]">
                      {key}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Page Thumbnail Scrubber Strip (MangaDex / MANGA Plus style) */}
      {chromeVisible && thumbsOpen && layout !== 'webtoon' && pages.length > 0 && (
        <div className="shrink-0 border-t border-white/10 bg-[#07080D] px-3 py-2">
          <div className="no-scrollbar flex gap-2 overflow-x-auto">
            {pages.map((src, i) => {
              const active = i === pageIdx;
              return (
                <button
                  key={src}
                  type="button"
                  onClick={() => {
                    setZoomIdx(0);
                    setPageIdx(i);
                  }}
                  className={`relative h-20 w-14 shrink-0 overflow-hidden rounded-md border-2 transition-all ${
                    active
                      ? 'scale-105 border-[#F47521] shadow-lg shadow-[#F47521]/30'
                      : 'border-white/10 opacity-65 hover:opacity-100'
                  }`}
                >
                  <img
                    src={apiUrl(src)}
                    alt={`Thumbnail ${i + 1}`}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                  <span
                    className={`absolute inset-x-0 bottom-0 text-center text-[9px] font-extrabold ${
                      active ? 'bg-[#F47521] text-black' : 'bg-black/75 text-white'
                    }`}
                  >
                    {i + 1}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Bottom Progress & Controls Bar */}
      {chromeVisible && pages.length > 0 && layout !== 'webtoon' && (
        <footer className="shrink-0 border-t border-white/10 bg-[#0A0B10]">
          <div className="h-0.5 w-full bg-white/10">
            <div
              className="h-full bg-[#F47521] transition-all duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex items-center gap-2 px-3 py-2 sm:gap-3 sm:px-5">
            <button
              type="button"
              onClick={direction === 'rtl' ? goNextPage : goPrevPage}
              className="flex h-10 items-center gap-1 rounded-lg bg-white/10 px-3 text-xs font-bold text-white hover:bg-[#F47521] hover:text-black shrink-0"
            >
              <ChevronLeft className="h-4 w-4" />
              <span className="hidden sm:inline">{direction === 'rtl' ? 'Next' : 'Prev'}</span>
            </button>

            <input
              type="range"
              min={0}
              max={Math.max(0, pages.length - 1)}
              value={pageIdx}
              onChange={(e) => setPageIdx(Number(e.target.value))}
              aria-label="Page slider"
              className="h-8 flex-1 accent-[#F47521]"
            />

            <span className="min-w-[82px] text-center text-xs font-bold tabular-nums text-zinc-200 shrink-0">
              {layout === 'spread' && spreadPages.length === 2
                ? `${pageIdx + 1}–${Math.min(pages.length, pageIdx + 2)} of ${pages.length}`
                : `${pageIdx + 1} of ${pages.length}`}
            </span>

            <button
              type="button"
              onClick={direction === 'rtl' ? goPrevPage : goNextPage}
              className="flex h-10 items-center gap-1 rounded-lg bg-[#F47521] px-3 text-xs font-bold text-black hover:bg-[#ff8c3d] shrink-0"
            >
              <span className="hidden sm:inline">{direction === 'rtl' ? 'Prev' : 'Next'}</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </footer>
      )}

      {/* Minimal Floating Progress Pill in Webtoon Mode */}
      {chromeVisible && pages.length > 0 && layout === 'webtoon' && (
        <div className="pointer-events-none fixed bottom-4 right-4 z-30 rounded-full bg-black/85 px-3.5 py-1.5 text-xs font-bold tabular-nums text-white shadow-xl ring-1 ring-white/15">
          {pageIdx + 1} / {pages.length}
        </div>
      )}
    </div>
  );
}
