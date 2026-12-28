import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Film,
  Gamepad2,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import comiTvIcon from './assets/images/comi_tv_icon_v2_1796496869790.jpg';
import {
  AlphabetFilterBar,
  matchesAlphabetFilter,
} from './components/AlphabetFilterBar.tsx';
import { HeroSpotlight } from './components/HeroSpotlight.tsx';
import { MediaCard } from './components/MediaCard.tsx';
import { MediaRow } from './components/MediaRow.tsx';
import { RemotePad } from './components/RemotePad.tsx';
import { useTvNavigation } from './hooks/useTvNavigation.ts';

const MangaHub = lazy(() =>
  import('./components/MangaHub.tsx').then((m) => ({ default: m.MangaHub }))
);
const MediaDetailModal = lazy(() =>
  import('./components/MediaDetailModal.tsx').then((m) => ({ default: m.MediaDetailModal }))
);
const SourcesModal = lazy(() =>
  import('./components/SourcesModal.tsx').then((m) => ({ default: m.SourcesModal }))
);
const VideoPlayerModal = lazy(() =>
  import('./components/VideoPlayerModal.tsx').then((m) => ({ default: m.VideoPlayerModal }))
);
import { useWatchHistory } from './hooks/useWatchHistory.ts';
import { useWatchlist } from './hooks/useWatchlist.ts';
import { apiUrl, resolveMediaUrl } from './lib/api.ts';
import type {
  CatalogResponse,
  ChannelDetailResponse,
  EpisodeEntry,
  MediaItem,
} from './types.ts';

type AppSection = 'tv' | 'anime' | 'manga';
type NavTab = 'home' | 'serials' | 'movies' | 'web-series' | 'channels';
type AnimeNavTab = 'home' | 'tv' | 'movies' | 'ona' | 'genres';
type MovieLang = 'all' | 'hindi' | 'punjabi' | 'regional' | 'old';

const SECTION_ITEMS: Array<{
  id: AppSection;
  label: string;
  activeClass: string;
  icon: typeof Tv;
}> = [
  { id: 'tv', label: 'ApneTV', activeClass: 'bg-[#E50914] text-white', icon: Tv },
  { id: 'anime', label: 'Anime', activeClass: 'bg-[#F47521] text-black', icon: Sparkles },
  { id: 'manga', label: 'Manga', activeClass: 'bg-[#2ABDBB] text-black', icon: BookOpen },
];

const NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'serials', label: 'Serials' },
  { id: 'movies', label: 'Movies' },
  { id: 'web-series', label: 'Web Series' },
  { id: 'channels', label: 'Channels' },
];

const ANIME_NAV_ITEMS: Array<{ id: AnimeNavTab; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'tv', label: 'TV Anime' },
  { id: 'movies', label: 'Movies' },
  { id: 'ona', label: 'ONA & Specials' },
  { id: 'genres', label: 'Genres' },
];

const MOVIE_LANGS: Array<{ id: MovieLang; label: string }> = [
  { id: 'all', label: 'All Movies' },
  { id: 'hindi', label: 'Hindi' },
  { id: 'punjabi', label: 'Punjabi' },
  { id: 'regional', label: 'Regional Dubbed' },
  { id: 'old', label: 'Classic' },
];

function isAnimeDomain(domainOrUrl?: string): boolean {
  if (!domainOrUrl) return false;
  return /(?:miruro\.cx|animepahe\.ch|anivault\.tv|reanime\.cz)/i.test(domainOrUrl);
}

export default function App() {
  const [section, setSection] = useState<AppSection>('tv');
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [animeTab, setAnimeTab] = useState<AnimeNavTab>('home');

  // ApneTV state
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Anime state (loaded lazily only when user opens the Anime tab)
  const [animeCatalog, setAnimeCatalog] = useState<CatalogResponse | null>(null);
  const [animeLoading, setAnimeLoading] = useState(false);
  const [animeRefreshing, setAnimeRefreshing] = useState(false);
  const [animeError, setAnimeError] = useState<string | null>(null);
  const [selectedAnimeGenre, setSelectedAnimeGenre] = useState<string>('');
  const [animeGenreDetail, setAnimeGenreDetail] = useState<ChannelDetailResponse | null>(null);
  const [animeGenreLoading, setAnimeGenreLoading] = useState(false);
  const [animeLetter, setAnimeLetter] = useState<string>('ALL');

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedChannelSlug, setSelectedChannelSlug] = useState<string>('');
  const [channelDetail, setChannelDetail] = useState<ChannelDetailResponse | null>(null);
  const [channelLoading, setChannelLoading] = useState(false);

  const [serialChannelFilter, setSerialChannelFilter] = useState<string>('all');
  const [serialStatusFilter, setSerialStatusFilter] = useState<'all' | 'current' | 'archive'>('all');
  const [serialLetter, setSerialLetter] = useState<string>('ALL');

  const [movieLang, setMovieLang] = useState<MovieLang>('all');
  const [movieViewMode, setMovieViewMode] = useState<'featured' | 'az'>('featured');
  const [hideCamMovies, setHideCamMovies] = useState<boolean>(true);
  const [movieLetter, setMovieLetter] = useState<string>('ALL');
  const [moviesList, setMoviesList] = useState<MediaItem[]>([]);
  const [moviesLoading, setMoviesLoading] = useState(false);

  const [wsViewMode, setWsViewMode] = useState<'featured' | 'az'>('featured');
  const [wsLetter, setWsLetter] = useState<string>('ALL');

  const [selectedItem, setSelectedItem] = useState<MediaItem | null>(null);
  const [playerSession, setPlayerSession] = useState<{
    targetUrl: string;
    targetTitle: string;
    episodes?: EpisodeEntry[];
    activeEpisodeIndex?: number;
  } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [remoteVisible, setRemoteVisible] = useState(false);
  const [clientPopupsBlocked, setClientPopupsBlocked] = useState(0);
  const [visibleLimit, setVisibleLimit] = useState(60);

  useEffect(() => {
    setVisibleLimit(60);
  }, [
    section,
    activeTab,
    animeTab,
    animeLetter,
    serialChannelFilter,
    serialStatusFilter,
    serialLetter,
    movieLang,
    movieViewMode,
    hideCamMovies,
    movieLetter,
    wsViewMode,
    wsLetter,
    searchQuery,
  ]);

  const { history, recordPlay, updateProgress, getSavedPosition, removeHistoryItem, clearHistory } = useWatchHistory();
  const { watchlist, isInWatchlist, toggleWatchlist, removeFromWatchlist, clearWatchlist } = useWatchlist();

  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastSyncRef = useRef<number>(Date.now());
  const hydratedUrlsRef = useRef<Set<string>>(new Set());
  const inFlightPosterUrlsRef = useRef<Set<string>>(new Set());

  const fetchCatalog = useCallback(async (forceRefresh = false, silent = false) => {
    if (!silent) {
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
    }

    try {
      const res = await fetch(apiUrl(forceRefresh ? '/api/catalog?refresh=1' : '/api/catalog'));
      if (!res.ok) {
        throw new Error(`Catalog request failed (HTTP ${res.status})`);
      }
      const data = (await res.json()) as CatalogResponse;
      lastSyncRef.current = Date.now();
      setCatalog(data);
      setMoviesList((prev) => (movieLang === 'all' || prev.length === 0 ? data.movies : prev));
      if (data.channels.length > 0) {
        setSelectedChannelSlug((prev) => prev || data.channels[0].slug);
      }
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Unable to load media catalog');
      }
    } finally {
      if (!silent) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [movieLang]);

  const fetchAnimeCatalog = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setAnimeRefreshing(true);
    else setAnimeLoading(true);
    setAnimeError(null);

    try {
      const res = await fetch(
        apiUrl(forceRefresh ? '/api/anime/catalog?refresh=1' : '/api/anime/catalog')
      );
      if (!res.ok) {
        throw new Error(`Anime catalog failed (HTTP ${res.status})`);
      }
      const data = (await res.json()) as CatalogResponse;
      setAnimeCatalog(data);
      if (data.channels.length > 0) {
        setSelectedAnimeGenre((prev) => prev || data.channels[0].slug);
      }
    } catch (err) {
      setAnimeError(err instanceof Error ? err.message : 'Unable to load anime catalog');
    } finally {
      setAnimeLoading(false);
      setAnimeRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchCatalog(false, false);
  }, [fetchCatalog]);

  // Lazy-load Anime catalog only when the user actually opens the Anime tab
  useEffect(() => {
    if (section === 'anime' && !animeCatalog && !animeLoading && !animeError) {
      void fetchAnimeCatalog(false);
    }
  }, [section, animeCatalog, animeLoading, animeError, fetchAnimeCatalog]);

  // Auto-sync ApneTV catalog every 10 minutes and when returning to the tab
  useEffect(() => {
    const TEN_MINUTES_MS = 10 * 60 * 1000;
    const TWO_MINUTES_MS = 2 * 60 * 1000;

    const timer = setInterval(() => {
      void fetchCatalog(false, true);
    }, TEN_MINUTES_MS);

    const onVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastSyncRef.current > TWO_MINUTES_MS
      ) {
        void fetchCatalog(false, true);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [fetchCatalog]);

  // Fetch specific ApneTV channel details
  useEffect(() => {
    if (section !== 'tv' || activeTab !== 'channels' || !selectedChannelSlug) return;
    let cancelled = false;
    setChannelLoading(true);

    fetch(apiUrl(`/api/channel?slug=${encodeURIComponent(selectedChannelSlug)}`))
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load channel shows');
        return res.json() as Promise<ChannelDetailResponse>;
      })
      .then((data) => {
        if (!cancelled) {
          setChannelDetail(data);
          setChannelLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setChannelDetail(null);
          setChannelLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [section, activeTab, selectedChannelSlug]);

  // Fetch specific Anime genre/category details
  useEffect(() => {
    if (section !== 'anime' || animeTab !== 'genres' || !selectedAnimeGenre) return;
    let cancelled = false;
    setAnimeGenreLoading(true);

    fetch(apiUrl(`/api/anime/channel?slug=${encodeURIComponent(selectedAnimeGenre)}`))
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load anime category');
        return res.json() as Promise<ChannelDetailResponse>;
      })
      .then((data) => {
        if (!cancelled) {
          setAnimeGenreDetail(data);
          setAnimeGenreLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAnimeGenreDetail(null);
          setAnimeGenreLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [section, animeTab, selectedAnimeGenre]);

  // Fetch ApneTV movies by language category when changed
  useEffect(() => {
    if (section !== 'tv' || activeTab !== 'movies') return;
    if (movieLang === 'all' && catalog?.movies) {
      setMoviesList(catalog.movies);
      return;
    }

    let cancelled = false;
    setMoviesLoading(true);

    fetch(apiUrl(`/api/movies?lang=${encodeURIComponent(movieLang)}`))
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load movies');
        return res.json() as Promise<{ movies: MediaItem[] }>;
      })
      .then((data) => {
        if (!cancelled) {
          setMoviesList(data.movies);
          setMoviesLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setMoviesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [section, activeTab, movieLang, catalog?.movies]);

  const handleBack = useCallback(() => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => void;
    };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      if (typeof doc.exitFullscreen === 'function') {
        doc.exitFullscreen().catch(() => {});
      } else if (typeof doc.webkitExitFullscreen === 'function') {
        doc.webkitExitFullscreen();
      }
      return;
    }
    if (playerSession) {
      setPlayerSession(null);
      return;
    }
    if (selectedItem) {
      setSelectedItem(null);
      return;
    }
    if (settingsOpen) {
      setSettingsOpen(false);
      return;
    }
    // Let Manga detail/reader modals handle their own Escape/Back without switching tabs behind them
    if (section === 'manga' && document.querySelector('[data-tv-modal="true"]')) {
      return;
    }
    if (searchQuery || searchOpen) {
      setSearchQuery('');
      setSearchOpen(false);
      return;
    }
    if (section === 'tv' && activeTab !== 'home') {
      setActiveTab('home');
      return;
    }
    if (section === 'anime' && animeTab !== 'home') {
      setAnimeTab('home');
      return;
    }
    if (section !== 'tv') {
      setSection('tv');
    }
  }, [playerSession, selectedItem, settingsOpen, section, searchQuery, searchOpen, activeTab, animeTab]);

  const handleQuickSearch = useCallback(() => {
    setSearchOpen(true);
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  }, []);

  const handlePopupBlocked = useCallback(() => {
    setClientPopupsBlocked((c) => c + 1);
  }, []);

  const handleSelectItem = useCallback(
    (item: MediaItem) => {
      if (item.kind === 'episode') {
        recordPlay(item);
        setPlayerSession({
          targetUrl: item.url,
          targetTitle: item.title,
        });
        return;
      }
      setSelectedItem(item);
    },
    [recordPlay]
  );

  const handleStartPlay = useCallback(
    (
      url: string,
      title: string,
      episodes?: EpisodeEntry[],
      activeEpisodeIndex?: number
    ) => {
      if (selectedItem) {
        recordPlay({
          ...selectedItem,
          url,
          title,
          kind: selectedItem.kind === 'movie' ? 'movie' : 'episode',
        });
      }
      setPlayerSession({
        targetUrl: url,
        targetTitle: title,
        episodes,
        activeEpisodeIndex,
      });
    },
    [recordPlay, selectedItem]
  );

  const handleWatchAnimeFromManga = useCallback((title: string) => {
    setSection('anime');
    setAnimeTab('home');
    setSearchQuery(title);
    setSearchOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useTvNavigation({
    hasModalOpen: Boolean(playerSession || selectedItem || settingsOpen),
    onBack: handleBack,
    onQuickSearch: handleQuickSearch,
    onPopupBlocked: handlePopupBlocked,
  });

  const normalizedQuery = searchQuery.trim().toLowerCase();

  // Separate domain-scoped Watchlist & Continue Watching
  const tvHistory = useMemo(
    () => history.filter((h) => !isAnimeDomain(h.item.sourceDomain || h.item.url)),
    [history]
  );
  const animeHistory = useMemo(
    () => history.filter((h) => isAnimeDomain(h.item.sourceDomain || h.item.url)),
    [history]
  );
  const tvWatchlist = useMemo(
    () => watchlist.filter((w) => !isAnimeDomain(w.sourceDomain || w.url)),
    [watchlist]
  );
  const animeWatchlist = useMemo(
    () => watchlist.filter((w) => isAnimeDomain(w.sourceDomain || w.url)),
    [watchlist]
  );

  const searchResults = useMemo(() => {
    if (!catalog || !normalizedQuery || section !== 'tv') return [];
    const pool = [
      ...catalog.trendingTv,
      ...catalog.trendingMovies,
      ...catalog.trendingWebSeries,
      ...catalog.shows,
      ...catalog.movies,
      ...catalog.webSeries,
    ];
    const seen = new Set<string>();
    return pool.filter((item) => {
      if (seen.has(item.url)) return false;
      const match =
        item.title.toLowerCase().includes(normalizedQuery) ||
        (item.channel?.toLowerCase().includes(normalizedQuery) ?? false) ||
        (item.category?.toLowerCase().includes(normalizedQuery) ?? false);
      if (match) seen.add(item.url);
      return match;
    });
  }, [catalog, normalizedQuery, section]);

  const animeSearchResults = useMemo(() => {
    if (!animeCatalog || !normalizedQuery || section !== 'anime') return [];
    const pool = [
      ...animeCatalog.trendingTv,
      ...animeCatalog.trendingMovies,
      ...animeCatalog.trendingWebSeries,
      ...animeCatalog.shows,
      ...animeCatalog.movies,
      ...animeCatalog.webSeries,
      ...animeCatalog.latestEpisodes,
    ];
    const seen = new Set<string>();
    return pool.filter((item) => {
      if (seen.has(item.url)) return false;
      const match =
        item.title.toLowerCase().includes(normalizedQuery) ||
        (item.category?.toLowerCase().includes(normalizedQuery) ?? false) ||
        (item.genres?.some((g) => g.toLowerCase().includes(normalizedQuery)) ?? false);
      if (match) seen.add(item.url);
      return match;
    });
  }, [animeCatalog, normalizedQuery, section]);

  const filteredSerials = useMemo(() => {
    if (!catalog) return [];
    let base =
      serialChannelFilter === 'all'
        ? catalog.shows
        : catalog.shows.filter((s) => s.channelSlug === serialChannelFilter);

    if (serialStatusFilter === 'current') {
      base = base.filter((s) => s.category !== 'Archive Show');
    } else if (serialStatusFilter === 'archive') {
      base = base.filter((s) => s.category === 'Archive Show');
    }

    if (serialLetter !== 'ALL') {
      base = base.filter((s) => matchesAlphabetFilter(s.title, serialLetter));
    }

    if (!normalizedQuery) return base;
    return base.filter((s) => s.title.toLowerCase().includes(normalizedQuery));
  }, [catalog, serialChannelFilter, serialStatusFilter, serialLetter, normalizedQuery]);

  const filteredMovies = useMemo(() => {
    let base = moviesList;
    if (hideCamMovies) {
      base = base.filter((m) => m.category !== 'CAM / Early Release');
    }
    if (!normalizedQuery && movieViewMode === 'featured') {
      const withPosters = base.filter((m) => Boolean(m.image));
      if (withPosters.length > 0) base = withPosters;
    } else if (movieViewMode === 'az' && movieLetter !== 'ALL') {
      base = base.filter((m) => matchesAlphabetFilter(m.title, movieLetter));
    }
    if (!normalizedQuery) return base;
    return base.filter((m) => m.title.toLowerCase().includes(normalizedQuery));
  }, [moviesList, hideCamMovies, movieViewMode, movieLetter, normalizedQuery]);

  const filteredWebSeries = useMemo(() => {
    let base = catalog?.webSeries || [];
    if (!normalizedQuery && wsViewMode === 'featured') {
      const withPosters = base.filter((w) => Boolean(w.image));
      if (withPosters.length > 0) base = withPosters;
    } else if (wsViewMode === 'az' && wsLetter !== 'ALL') {
      base = base.filter((w) => matchesAlphabetFilter(w.title, wsLetter));
    }
    if (!normalizedQuery) return base;
    return base.filter((w) => w.title.toLowerCase().includes(normalizedQuery));
  }, [catalog?.webSeries, wsViewMode, wsLetter, normalizedQuery]);

  const filteredAnimeGrid = useMemo(() => {
    if (!animeCatalog) return [];
    let base =
      animeTab === 'tv'
        ? animeCatalog.shows
        : animeTab === 'movies'
          ? animeCatalog.movies
          : animeTab === 'ona'
            ? animeCatalog.webSeries
            : [];
    if (animeLetter !== 'ALL') {
      base = base.filter((i) => matchesAlphabetFilter(i.title, animeLetter));
    }
    if (normalizedQuery) {
      base = base.filter((i) => i.title.toLowerCase().includes(normalizedQuery));
    }
    return base;
  }, [animeCatalog, animeTab, animeLetter, normalizedQuery]);

  // Automatically hydrate missing ApneTV poster thumbnails for currently visible cards
  useEffect(() => {
    if (section !== 'tv') return;
    let visibleItems: MediaItem[] = [];
    if (normalizedQuery && activeTab === 'home') {
      visibleItems = searchResults.slice(0, visibleLimit);
    } else if (activeTab === 'home' && catalog) {
      visibleItems = [...catalog.latestEpisodes.slice(0, 24)];
    } else if (activeTab === 'serials') {
      visibleItems = filteredSerials.slice(0, visibleLimit);
    } else if (activeTab === 'movies') {
      visibleItems = filteredMovies.slice(0, visibleLimit);
    } else if (activeTab === 'web-series') {
      visibleItems = filteredWebSeries.slice(0, visibleLimit);
    } else if (activeTab === 'channels' && channelDetail) {
      visibleItems = [...channelDetail.currentShows, ...channelDetail.archiveShows].slice(0, visibleLimit);
    }

    const missingUrls = visibleItems
      .filter(
        (item) =>
          !item.image &&
          !hydratedUrlsRef.current.has(item.url) &&
          !inFlightPosterUrlsRef.current.has(item.url)
      )
      .map((item) => item.url);

    if (missingUrls.length === 0) return;

    const BATCH_SIZE = 24;
    const chunks: string[][] = [];
    for (let i = 0; i < missingUrls.length; i += BATCH_SIZE) {
      chunks.push(missingUrls.slice(i, i + BATCH_SIZE));
    }

    missingUrls.forEach((u) => inFlightPosterUrlsRef.current.add(u));

    const patchList = (list: MediaItem[], posters: Record<string, string>) =>
      list.map((item) =>
        !item.image && posters[item.url] ? { ...item, image: posters[item.url] } : item
      );

    for (const chunk of chunks) {
      fetch(apiUrl('/api/posters'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: chunk }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { posters?: Record<string, string> } | null) => {
          if (!data?.posters) return;
          const posters = data.posters;
          for (const url of chunk) {
            if (posters[url]) hydratedUrlsRef.current.add(url);
          }
          if (Object.keys(posters).length === 0) return;

          setCatalog((prev) =>
            prev
              ? {
                  ...prev,
                  shows: patchList(prev.shows, posters),
                  movies: patchList(prev.movies, posters),
                  webSeries: patchList(prev.webSeries, posters),
                  latestEpisodes: patchList(prev.latestEpisodes, posters),
                  trendingWebSeries: patchList(prev.trendingWebSeries, posters),
                }
              : prev
          );
          setMoviesList((prev) => patchList(prev, posters));
          setChannelDetail((prev) =>
            prev
              ? {
                  ...prev,
                  currentShows: patchList(prev.currentShows, posters),
                  archiveShows: patchList(prev.archiveShows, posters),
                }
              : prev
          );
        })
        .catch(() => {})
        .finally(() => {
          chunk.forEach((u) => inFlightPosterUrlsRef.current.delete(u));
        });
    }
  }, [
    section,
    activeTab,
    normalizedQuery,
    visibleLimit,
    catalog,
    searchResults,
    filteredSerials,
    filteredMovies,
    filteredWebSeries,
    channelDetail,
  ]);

  const watchApneStatus = catalog?.sources.find((s) => s.id === 'watchapne');

  const continueWatchingProgress = useMemo(() => {
    const map: Record<string, number> = {};
    for (const entry of history) {
      if (entry.positionSeconds && entry.durationSeconds && entry.durationSeconds > 0) {
        map[entry.item.url] = Math.round((entry.positionSeconds / entry.durationSeconds) * 100);
      }
    }
    return map;
  }, [history]);

  const openChannel = (slug: string) => {
    setSelectedChannelSlug(slug);
    setActiveTab('channels');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openAnimeGenre = (slug: string) => {
    setSelectedAnimeGenre(slug);
    setAnimeTab('genres');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const searchPlaceholder =
    section === 'manga'
      ? 'Search manga...'
      : section === 'anime'
        ? 'Search anime...'
        : 'Search TV & movies...';

  const activeCatalogPool = useMemo(() => {
    if (selectedItem && isAnimeDomain(selectedItem.sourceDomain || selectedItem.url)) {
      return [
        ...(animeCatalog?.shows || []),
        ...(animeCatalog?.movies || []),
        ...(animeCatalog?.webSeries || []),
      ];
    }
    return [...(catalog?.shows || []), ...(catalog?.webSeries || [])];
  }, [selectedItem, animeCatalog, catalog]);

  const combinedSources = useMemo(
    () => [...(catalog?.sources || []), ...(animeCatalog?.sources || [])],
    [catalog?.sources, animeCatalog?.sources]
  );

  return (
    <div className="min-h-screen bg-[#090A0F] text-zinc-100">
      {/* Unified Responsive Header: CoMi | ApneTV · Anime · Manga | Search · Settings */}
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#090A0F]/95 safe-top">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 sm:flex-nowrap sm:gap-5 sm:px-6 lg:px-10">
          <div className="flex select-none items-center gap-2.5 font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 sm:text-xl">
            <div className="h-8 w-8 overflow-hidden rounded-xl border border-white/15 bg-[#0B0D14] shadow-md shrink-0 sm:h-9 sm:w-9">
              <img
                src={comiTvIcon}
                alt="CoMi icon"
                className="h-full w-full object-cover"
              />
            </div>
            <span>CoMi</span>
          </div>

          {/* Top-Level Section Switcher: full-width segmented bar on iPhone, centered pill on iPad/desktop */}
          <div
            role="tablist"
            aria-label="Content sections"
            className="order-3 grid w-full grid-cols-3 items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] p-1 sm:order-2 sm:flex sm:w-auto"
          >
            {SECTION_ITEMS.map((sec) => {
              const isActive = section === sec.id;
              const Icon = sec.icon;
              return (
                <button
                  key={sec.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    setSection(sec.id);
                    setSearchQuery('');
                    setSearchOpen(false);
                    window.scrollTo({ top: 0, behavior: 'auto' });
                  }}
                  className={`tv-focusable inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors sm:px-4 ${
                    isActive ? sec.activeClass : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{sec.label}</span>
                </button>
              );
            })}
          </div>

          <div className="order-2 flex items-center gap-1.5 shrink-0 sm:order-3 sm:gap-2">
            {searchOpen || searchQuery ? (
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-400"
                  aria-hidden="true"
                />
                <input
                  id="media-search-input"
                  name="search"
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  aria-label="Search media catalog"
                  className="w-40 rounded-full border border-white/20 bg-white/10 py-1.5 pl-9 pr-8 text-xs text-white placeholder:text-zinc-400 focus:border-white/50 focus:outline-none sm:w-64"
                />
                <button
                  type="button"
                  aria-label="Close search"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchOpen(false);
                  }}
                  className="absolute right-2 rounded-full p-1 text-zinc-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-tv-icon="true"
                onClick={handleQuickSearch}
                aria-label={searchPlaceholder}
                title="Search ( / )"
                className="tv-focusable tv-nav-item flex h-9 w-9 items-center justify-center rounded-full text-zinc-300"
              >
                <Search className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            )}

            {!(window as unknown as { ComiPlayerBridge?: unknown; __COMI_IOS__?: boolean }).ComiPlayerBridge &&
              !(window as unknown as { __COMI_IOS__?: boolean }).__COMI_IOS__ && (
              <button
                type="button"
                data-tv-icon="true"
                onClick={() => setRemoteVisible((v) => !v)}
                aria-label="Toggle TV Remote D-Pad"
                title="TV Remote"
                className={`tv-focusable tv-nav-item flex h-9 w-9 items-center justify-center rounded-full ${
                  remoteVisible ? 'bg-white/15 text-white' : 'text-zinc-300'
                }`}
              >
                <Gamepad2 className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              data-tv-icon="true"
              onClick={() => setSettingsOpen(true)}
              aria-label="Settings and Source Diagnostics"
              title="Settings"
              className="tv-focusable tv-nav-item flex h-9 w-9 items-center justify-center rounded-full text-zinc-300"
            >
              <Settings className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Contextual Sub-Navigation Bar (ApneTV or Anime) */}
        {section === 'tv' && (
          <nav
            aria-label="ApneTV categories"
            className="no-scrollbar mx-auto flex max-w-[1440px] items-center justify-between gap-4 overflow-x-auto border-t border-white/[0.06] px-4 py-2 sm:px-6 lg:px-10"
          >
            <div className="flex items-center gap-2 sm:gap-4">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-tv-underline="true"
                  onClick={() => setActiveTab(item.id)}
                  className={`tv-focusable tv-nav-item relative rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 sm:text-sm ${
                    isActive ? 'text-white' : 'text-zinc-400'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-3 -bottom-1.5 h-0.5 rounded-full bg-[#E50914]"
                    />
                  )}
                </button>
              );
            })}
            </div>
            {catalog && (
              <button
                type="button"
                onClick={() => void fetchCatalog(true)}
                disabled={refreshing}
                className="tv-focusable inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 hover:text-white disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">{refreshing ? 'Syncing...' : 'Refresh'}</span>
              </button>
            )}
          </nav>
        )}

        {section === 'anime' && (
          <nav
            aria-label="Anime categories"
            className="no-scrollbar mx-auto flex max-w-[1440px] items-center justify-between gap-4 overflow-x-auto border-t border-white/[0.06] px-4 py-2 sm:px-6 lg:px-10"
          >
            <div className="flex items-center gap-2 sm:gap-4">
              {ANIME_NAV_ITEMS.map((item) => {
                const isActive = animeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-tv-underline="true"
                    onClick={() => setAnimeTab(item.id)}
                    className={`tv-focusable tv-nav-item relative rounded-lg px-3 py-1 text-xs font-semibold whitespace-nowrap shrink-0 sm:text-sm ${
                      isActive ? 'text-white' : 'text-zinc-400'
                    }`}
                  >
                    {item.label}
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-3 -bottom-1 h-0.5 rounded-full bg-[#F47521]"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {animeCatalog && (
              <button
                type="button"
                onClick={() => void fetchAnimeCatalog(true)}
                disabled={animeRefreshing}
                className="tv-focusable inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 hover:text-white disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${animeRefreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">{animeRefreshing ? 'Syncing...' : 'Refresh'}</span>
              </button>
            )}
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-[1440px] space-y-6 px-4 pt-4 pb-16 sm:px-6 sm:pt-5 lg:px-10 safe-bottom">
        {/* ======================== MANGA SECTION ======================== */}
        {section === 'manga' ? (
          <Suspense
            fallback={
              <div className="flex items-center gap-3 py-20 text-sm text-zinc-400">
                <Loader2 className="h-5 w-5 animate-spin text-[#2ABDBB]" aria-hidden="true" />
                <span>Loading Manga Hub...</span>
              </div>
            }
          >
            <MangaHub searchQuery={searchQuery} onWatchAnime={handleWatchAnimeFromManga} />
          </Suspense>
        ) : section === 'anime' ? (
          /* ======================== ANIME SECTION ======================== */
          <>
            {animeError && (
              <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-red-500/30 bg-red-500/10 p-5 sm:flex-row sm:items-center">
                <div className="flex items-center gap-3 text-sm text-red-200">
                  <AlertCircle className="h-5 w-5 shrink-0 text-red-400" aria-hidden="true" />
                  <span>{animeError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchAnimeCatalog(true)}
                  className="tv-focusable inline-flex items-center gap-2 rounded-lg bg-[#F47521] px-4 py-2 text-xs font-extrabold text-black hover:bg-[#ff8c3d]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {animeLoading && !animeCatalog ? (
              <div className="space-y-6">
                <div className="h-64 animate-pulse rounded-2xl bg-[#13151E]" />
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div key={i} className="aspect-[2/3] animate-pulse rounded-xl bg-[#13151E]" />
                  ))}
                </div>
              </div>
            ) : normalizedQuery && animeTab === 'home' ? (
              <section className="space-y-5">
                <div className="flex items-baseline justify-between">
                  <h1 className="font-display text-2xl font-bold text-white">
                    Anime Results for &ldquo;{searchQuery}&rdquo;
                  </h1>
                  <span className="text-sm text-zinc-400 tabular-nums">
                    {animeSearchResults.length} matches
                  </span>
                </div>
                {animeSearchResults.length === 0 ? (
                  <div className="flex flex-col items-center gap-4 rounded-2xl border border-white/10 bg-[#13151E] p-10 text-center">
                    <p className="text-sm text-zinc-300">
                      No anime matched &ldquo;{searchQuery}&rdquo;.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSearchOpen(false);
                      }}
                      className="tv-focusable rounded-lg border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
                    >
                      Clear Search
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                    {animeSearchResults.slice(0, visibleLimit).map((item) => (
                      <MediaCard key={item.id} item={item} onSelect={handleSelectItem} />
                    ))}
                  </div>
                )}
              </section>
            ) : animeTab === 'home' && animeCatalog ? (
              <div className="space-y-7">
                {animeCatalog.featured && (
                  <HeroSpotlight
                    item={animeCatalog.featured}
                    items={animeCatalog.spotlightItems}
                    accent="anime"
                    inWatchlist={isInWatchlist(animeCatalog.featured.url)}
                    isItemInWatchlist={isInWatchlist}
                    onSelect={handleSelectItem}
                    onToggleWatchlist={toggleWatchlist}
                  />
                )}

                {animeWatchlist.length > 0 && (
                  <MediaRow
                    title="My Anime List"
                    subtitle="Bookmarked anime series and movies"
                    accent="anime"
                    items={animeWatchlist}
                    onSelect={handleSelectItem}
                    onRemoveItem={(item) => removeFromWatchlist(item.url)}
                  />
                )}

                {animeHistory.length > 0 && (
                  <MediaRow
                    title="Continue Watching"
                    subtitle="Pick up right where you left off"
                    accent="anime"
                    items={animeHistory.map((h) => h.item)}
                    onSelect={handleSelectItem}
                    onRemoveItem={(item) => removeHistoryItem(item.url)}
                    progressByUrl={continueWatchingProgress}
                  />
                )}

                {animeCatalog.trendingTv.length > 0 && (
                  <MediaRow
                    title="Trending Anime"
                    subtitle="Popular seasonal and classic series"
                    accent="anime"
                    items={animeCatalog.trendingTv}
                    onSelect={handleSelectItem}
                    onViewAll={() => setAnimeTab('tv')}
                  />
                )}

                {animeCatalog.latestEpisodes.length > 0 && (
                  <MediaRow
                    title="Latest Episodes"
                    subtitle="Freshly updated sub & dub releases"
                    accent="anime"
                    items={animeCatalog.latestEpisodes}
                    onSelect={handleSelectItem}
                    variant="landscape"
                  />
                )}

                {animeCatalog.trendingMovies.length > 0 && (
                  <MediaRow
                    title="Anime Movies"
                    subtitle="Feature films and theatrical specials"
                    accent="anime"
                    items={animeCatalog.trendingMovies}
                    onSelect={handleSelectItem}
                    onViewAll={() => setAnimeTab('movies')}
                  />
                )}

                {animeCatalog.trendingWebSeries.length > 0 && (
                  <MediaRow
                    title="ONA & Specials"
                    subtitle="Original net animations, OVAs, and specials"
                    accent="anime"
                    items={animeCatalog.trendingWebSeries}
                    onSelect={handleSelectItem}
                    onViewAll={() => setAnimeTab('ona')}
                  />
                )}

                {animeCatalog.channels.length > 0 && (
                  <section className="space-y-4 border-t border-white/[0.06] pt-8">
                    <div>
                      <h2 className="font-display text-xl font-semibold tracking-tight text-zinc-50 sm:text-2xl">
                        Browse Anime by Genre
                      </h2>
                      <p className="mt-0.5 text-sm text-zinc-400">
                        Jump straight into Action, Fantasy, Romance, Sci-Fi &amp; more
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2.5">
                      {animeCatalog.channels.map((ch) => (
                        <button
                          key={ch.slug}
                          type="button"
                          onClick={() => openAnimeGenre(ch.slug)}
                          className="tv-focusable rounded-xl border border-white/10 bg-[#13151E] px-4 py-2.5 text-xs font-bold text-zinc-200 hover:border-[#F47521] hover:text-white"
                        >
                          {ch.name}
                          {ch.showCount > 0 ? (
                            <span className="ml-1.5 text-zinc-500 tabular-nums">{ch.showCount}</span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            ) : animeTab === 'genres' && animeCatalog ? (
              <div className="space-y-6">
                <div className="space-y-4">
                  <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                    Anime Genres &amp; Categories
                  </h1>
                  <div className="flex flex-wrap gap-2">
                    {animeCatalog.channels.map((ch) => {
                      const active = ch.slug === selectedAnimeGenre;
                      return (
                        <button
                          key={ch.slug}
                          type="button"
                          onClick={() => setSelectedAnimeGenre(ch.slug)}
                          className={`tv-focusable rounded-lg px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-[#F47521] text-black'
                              : 'border border-white/10 bg-[#13151E] text-zinc-300 hover:border-white/25 hover:text-white'
                          }`}
                        >
                          {ch.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {animeGenreLoading ? (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                    {Array.from({ length: 12 }).map((_, i) => (
                      <div key={i} className="aspect-[2/3] animate-pulse rounded-xl bg-[#13151E]" />
                    ))}
                  </div>
                ) : animeGenreDetail &&
                  (animeGenreDetail.currentShows.length > 0 ||
                    animeGenreDetail.archiveShows.length > 0) ? (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                    {[...animeGenreDetail.currentShows, ...animeGenreDetail.archiveShows]
                      .slice(0, visibleLimit)
                      .map((item) => (
                        <MediaCard key={item.id} item={item} onSelect={handleSelectItem} />
                      ))}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-white/10 bg-[#13151E] p-8 text-center text-sm text-zinc-400">
                    Select a genre above to browse anime titles.
                  </div>
                )}
              </div>
            ) : animeCatalog ? (
              <div className="space-y-6">
                <div>
                  <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                    {animeTab === 'tv'
                      ? 'TV Anime Series'
                      : animeTab === 'movies'
                        ? 'Anime Movies'
                        : 'ONA & Specials'}
                  </h1>
                  <p className="mt-1 text-sm text-zinc-400 tabular-nums">
                    {filteredAnimeGrid.length} titles available
                  </p>
                </div>

                <AlphabetFilterBar selected={animeLetter} onSelect={setAnimeLetter} />

                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                  {filteredAnimeGrid.slice(0, visibleLimit).map((item) => (
                    <MediaCard key={item.id} item={item} onSelect={handleSelectItem} />
                  ))}
                </div>
                {filteredAnimeGrid.length > visibleLimit && (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((n) => n + 60)}
                      className="tv-focusable rounded-xl border border-white/15 bg-[#13151E] px-6 py-2.5 text-xs font-semibold text-white hover:bg-white/10"
                    >
                      Show More ({filteredAnimeGrid.length - visibleLimit} remaining)
                    </button>
                  </div>
                )}
              </div>
            ) : null}
          </>
        ) : (
          /* ======================== APNETV SECTION ======================== */
          <>
            {error && (
              <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-red-500/30 bg-red-500/10 p-5 sm:flex-row sm:items-center">
                <div className="flex items-center gap-3 text-sm text-red-200">
                  <AlertCircle className="h-5 w-5 shrink-0 text-red-400" aria-hidden="true" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => fetchCatalog(true)}
                  className="tv-focusable inline-flex items-center gap-2 rounded-lg bg-red-500 px-4 py-2 text-xs font-semibold text-white hover:bg-red-600"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {loading && !catalog ? (
              <div className="space-y-10">
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div
                      key={i}
                      className="aspect-[2/3] animate-pulse rounded-xl bg-[#13151E]"
                    />
                  ))}
                </div>
              </div>
            ) : normalizedQuery && activeTab === 'home' ? (
              <section className="space-y-5">
                <div className="flex items-baseline justify-between">
                  <h1 className="font-display text-2xl font-bold text-white">
                    Search Results for &ldquo;{searchQuery}&rdquo;
                  </h1>
                  <span className="text-sm text-zinc-400 tabular-nums">
                    {searchResults.length} matches
                  </span>
                </div>
                {searchResults.length === 0 ? (
                  <div className="flex flex-col items-center gap-4 rounded-2xl border border-white/10 bg-[#13151E] p-10 text-center">
                    <p className="text-sm text-zinc-300">
                      No shows, movies, or series matched &ldquo;{searchQuery}&rdquo;.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSearchOpen(false);
                      }}
                      className="tv-focusable rounded-lg border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
                    >
                      Clear Search
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                    {searchResults.slice(0, visibleLimit).map((item) => (
                      <MediaCard key={item.id} item={item} onSelect={handleSelectItem} />
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <>
                {activeTab === 'home' && catalog && (
                  <div className="space-y-6">
                    {catalog.featured && (
                      <HeroSpotlight
                        item={catalog.featured}
                        items={
                          catalog.trendingTv.filter((i) => Boolean(i.image)).length > 0
                            ? catalog.trendingTv.filter((i) => Boolean(i.image)).slice(0, 5)
                            : undefined
                        }
                        accent="tv"
                        inWatchlist={isInWatchlist(catalog.featured.url)}
                        isItemInWatchlist={isInWatchlist}
                        onSelect={handleSelectItem}
                        onToggleWatchlist={toggleWatchlist}
                      />
                    )}

                    {catalog.shows.length === 0 &&
                      catalog.movies.length === 0 &&
                      catalog.webSeries.length === 0 && (
                        <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 sm:flex-row sm:items-center">
                          <div className="flex items-center gap-3 text-sm text-amber-100">
                            <AlertCircle className="h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
                            <div>
                              <p className="font-semibold">Content temporarily unavailable</p>
                              <p className="mt-0.5 text-xs text-amber-200/80">
                                Upstream sources returned 0 items (possible Cloudflare block or network timeout).
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => fetchCatalog(true)}
                              disabled={refreshing}
                              className="tv-focusable inline-flex items-center gap-2 rounded-lg bg-[#E50914] px-4 py-2 text-xs font-semibold text-white hover:bg-[#F42432] disabled:opacity-50"
                            >
                              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                              <span>{refreshing ? 'Retrying...' : 'Retry'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setSettingsOpen(true)}
                              className="tv-focusable rounded-lg border border-white/15 bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/20"
                            >
                              Settings
                            </button>
                          </div>
                        </div>
                      )}

                    {tvWatchlist.length > 0 && (
                      <MediaRow
                        title="My List"
                        subtitle="Bookmarked shows, movies, and series"
                        items={tvWatchlist}
                        onSelect={handleSelectItem}
                        onRemoveItem={(item) => removeFromWatchlist(item.url)}
                        onClearAll={clearWatchlist}
                      />
                    )}

                    {tvHistory.length > 0 && (
                      <MediaRow
                        title="Continue Watching"
                        subtitle="Recently played shows, episodes, and movies"
                        items={tvHistory.map((h) => h.item)}
                        onSelect={handleSelectItem}
                        onRemoveItem={(item) => removeHistoryItem(item.url)}
                        onClearAll={clearHistory}
                        progressByUrl={continueWatchingProgress}
                      />
                    )}

                    <MediaRow
                      title="Trending TV"
                      subtitle="Top serials and television shows right now"
                      items={catalog.trendingTv}
                      onSelect={handleSelectItem}
                      onViewAll={() => setActiveTab('serials')}
                    />

                    <MediaRow
                      title="Trending Movies"
                      subtitle="Most watched Hindi, Punjabi, and regional films"
                      items={catalog.trendingMovies}
                      onSelect={handleSelectItem}
                      onViewAll={() => setActiveTab('movies')}
                    />

                    {catalog.trendingWebSeries.length > 0 && (
                      <MediaRow
                        title="Trending Web Series"
                        subtitle="Featured streaming series"
                        items={catalog.trendingWebSeries}
                        onSelect={handleSelectItem}
                        onViewAll={() => setActiveTab('web-series')}
                      />
                    )}

                    <MediaRow
                      title="Latest Episodes"
                      subtitle="Recently aired episodes ready to stream"
                      items={catalog.latestEpisodes}
                      onSelect={handleSelectItem}
                      variant="landscape"
                    />

                    <MediaRow
                      title="Movies"
                      subtitle="Latest and classic films"
                      items={catalog.movies.slice(0, 20)}
                      onSelect={setSelectedItem}
                      onViewAll={() => setActiveTab('movies')}
                    />

                    <MediaRow
                      title="Popular Hindi Serials"
                      subtitle="Daily serials across StarPlus, Zee TV, Colors, and Sony TV"
                      items={catalog.shows.slice(0, 20)}
                      onSelect={setSelectedItem}
                      onViewAll={() => setActiveTab('serials')}
                    />

                    {catalog.channels.length > 0 && (
                      <section className="space-y-4 border-t border-white/[0.06] pt-8">
                        <div className="flex items-end justify-between">
                          <div>
                            <h2 className="font-display text-xl font-semibold tracking-tight text-zinc-50 sm:text-2xl">
                              Browse by TV Channel
                            </h2>
                            <p className="mt-0.5 text-sm text-zinc-400">
                              Select a network to browse current and classic serials
                            </p>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 lg:grid-cols-8">
                          {catalog.channels.map((ch) => (
                            <button
                              key={ch.slug}
                              type="button"
                              onClick={() => openChannel(ch.slug)}
                              className="tv-focusable group flex flex-col justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#13151E] p-4 text-left transition-all duration-150"
                            >
                              <div className="flex items-center justify-between gap-2">
                                {ch.previewPoster ? (
                                  <img
                                    src={resolveMediaUrl(ch.previewPoster)}
                                    alt={ch.name}
                                    referrerPolicy="no-referrer"
                                    className="h-7 w-7 rounded-md bg-white/5 object-contain p-0.5"
                                  />
                                ) : (
                                  <Tv
                                    className="h-5 w-5 text-zinc-400 group-hover:text-white"
                                    aria-hidden="true"
                                  />
                                )}
                                <span className="text-xs text-zinc-500 tabular-nums">
                                  {ch.showCount > 0 ? `${ch.showCount} shows` : 'Channel'}
                                </span>
                              </div>
                              <div>
                                <h3 className="font-display text-sm font-semibold text-white">
                                  {ch.name}
                                </h3>
                              </div>
                            </button>
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                )}

                {activeTab === 'channels' && catalog && (
                  <div className="space-y-8">
                    <div className="space-y-4">
                      <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                        Browse by Channel
                      </h1>
                      <div className="flex flex-wrap gap-2">
                        {catalog.channels.map((ch) => {
                          const active = ch.slug === selectedChannelSlug;
                          return (
                            <button
                              key={ch.slug}
                              type="button"
                              onClick={() => setSelectedChannelSlug(ch.slug)}
                              className={`tv-focusable rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                                active
                                  ? 'bg-[#E50914] text-white'
                                  : 'border border-white/10 bg-[#13151E] text-zinc-300 hover:border-white/25 hover:text-white'
                              }`}
                            >
                              {ch.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {channelLoading ? (
                      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                        {Array.from({ length: 12 }).map((_, i) => (
                          <div
                            key={i}
                            className="aspect-[2/3] animate-pulse rounded-xl bg-[#13151E]"
                          />
                        ))}
                      </div>
                    ) : channelDetail ? (
                      <div className="space-y-10">
                        <section className="space-y-4">
                          <div className="flex items-baseline justify-between">
                            <h2 className="font-display text-xl font-semibold text-white">
                              {channelDetail.channel.name} — Current Shows
                            </h2>
                            <span className="text-xs text-zinc-400 tabular-nums">
                              {channelDetail.currentShows.length} shows
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                            {channelDetail.currentShows.map((show) => (
                              <MediaCard
                                key={show.id}
                                item={show}
                                onSelect={setSelectedItem}
                              />
                            ))}
                          </div>
                        </section>

                        {channelDetail.archiveShows.length > 0 && (
                          <section className="space-y-4">
                            <div className="flex items-baseline justify-between">
                              <h2 className="font-display text-xl font-semibold text-white">
                                Archive &amp; Completed Shows
                              </h2>
                              <span className="text-xs text-zinc-400 tabular-nums">
                                {channelDetail.archiveShows.length} shows
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                              {channelDetail.archiveShows.map((show) => (
                                <MediaCard
                                  key={show.id}
                                  item={show}
                                  onSelect={setSelectedItem}
                                />
                              ))}
                            </div>
                          </section>
                        )}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-white/10 bg-[#13151E] p-8 text-center text-sm text-zinc-400">
                        Select a channel above to load its show catalog.
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'serials' && catalog && (
                  <div className="space-y-6">
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                      <div>
                        <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                          All Hindi Serials
                        </h1>
                        <p className="mt-1 text-sm text-zinc-400 tabular-nums">
                          {filteredSerials.length} shows available
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {(
                          [
                            { id: 'all', label: 'All Shows' },
                            { id: 'current', label: 'Currently Airing' },
                            { id: 'archive', label: 'Archive / Old' },
                          ] as const
                        ).map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => setSerialStatusFilter(st.id)}
                            className={`tv-focusable rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                              serialStatusFilter === st.id
                                ? 'bg-white text-black font-semibold'
                                : 'border border-white/10 bg-[#13151E] text-zinc-300 hover:text-white'
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setSerialChannelFilter('all')}
                        className={`tv-focusable rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          serialChannelFilter === 'all'
                            ? 'bg-[#E50914] text-white'
                            : 'border border-white/10 bg-[#13151E] text-zinc-300 hover:text-white'
                        }`}
                      >
                        All Channels
                      </button>
                      {catalog.channels.map((ch) => (
                        <button
                          key={ch.slug}
                          type="button"
                          onClick={() => setSerialChannelFilter(ch.slug)}
                          className={`tv-focusable rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            serialChannelFilter === ch.slug
                              ? 'bg-[#E50914] text-white'
                              : 'border border-white/10 bg-[#13151E] text-zinc-300 hover:text-white'
                          }`}
                        >
                          {ch.name}
                        </button>
                      ))}
                    </div>

                    <AlphabetFilterBar selected={serialLetter} onSelect={setSerialLetter} />

                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                      {filteredSerials.slice(0, visibleLimit).map((show) => (
                        <MediaCard
                          key={show.id}
                          item={show}
                          onSelect={setSelectedItem}
                        />
                      ))}
                    </div>
                    {filteredSerials.length > visibleLimit && (
                      <div className="flex justify-center pt-2">
                        <button
                          type="button"
                          onClick={() => setVisibleLimit((n) => n + 60)}
                          className="tv-focusable rounded-xl border border-white/15 bg-[#13151E] px-6 py-2.5 text-xs font-semibold text-white hover:bg-white/10"
                        >
                          Show More ({filteredSerials.length - visibleLimit} remaining)
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'web-series' && catalog && (
                  <div className="space-y-6">
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                      <div>
                        <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                          Web Series
                        </h1>
                        <p className="mt-1 text-sm text-zinc-400 tabular-nums">
                          {filteredWebSeries.length} series{' '}
                          {wsViewMode === 'featured' && !normalizedQuery
                            ? 'featured with posters'
                            : 'in directory'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setWsViewMode('featured')}
                          className={`tv-focusable rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            wsViewMode === 'featured'
                              ? 'bg-white text-black font-semibold'
                              : 'border border-white/10 bg-[#13151E] text-zinc-300 hover:text-white'
                          }`}
                        >
                          Latest &amp; Featured
                        </button>
                        <button
                          type="button"
                          onClick={() => setWsViewMode('az')}
                          className={`tv-focusable rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            wsViewMode === 'az'
                              ? 'bg-white text-black font-semibold'
                              : 'border border-white/10 bg-[#13151E] text-zinc-300 hover:text-white'
                          }`}
                        >
                          Full A–Z Directory ({catalog.webSeries.length})
                        </button>
                      </div>
                    </div>

                    {wsViewMode === 'az' && (
                      <AlphabetFilterBar selected={wsLetter} onSelect={setWsLetter} />
                    )}

                    {watchApneStatus && watchApneStatus.status !== 'ok' && (
                      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-amber-500/25 bg-amber-500/10 p-5 sm:flex-row sm:items-center">
                        <div className="space-y-1">
                          <p className="text-sm font-semibold text-amber-200">
                            watchapne.biz blocked server-side fetch ({watchApneStatus.message})
                          </p>
                          <p className="text-xs text-zinc-300">
                            Cloudflare restricts datacenter IP addresses on watchapne.biz. Cross-linked series are shown below, or you can import the full page source via Settings.
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => fetchCatalog(true)}
                            className="tv-focusable inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/20 whitespace-nowrap shrink-0"
                          >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Retry Fetch</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setSettingsOpen(true)}
                            className="tv-focusable rounded-lg bg-[#E50914] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#F42432] whitespace-nowrap shrink-0"
                          >
                            Open Settings
                          </button>
                        </div>
                      </div>
                    )}

                    {filteredWebSeries.length === 0 ? (
                      <div className="rounded-2xl border border-white/10 bg-[#13151E] p-10 text-center">
                        <p className="text-sm text-zinc-300">
                          No web series loaded yet. Use Retry Fetch or Import HTML in Settings.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                          {filteredWebSeries.slice(0, visibleLimit).map((ws) => (
                            <MediaCard
                              key={ws.id}
                              item={ws}
                              onSelect={setSelectedItem}
                            />
                          ))}
                        </div>
                        {filteredWebSeries.length > visibleLimit && (
                          <div className="flex justify-center pt-2">
                            <button
                              type="button"
                              onClick={() => setVisibleLimit((n) => n + 60)}
                              className="tv-focusable rounded-xl border border-white/15 bg-[#13151E] px-6 py-2.5 text-xs font-semibold text-white hover:bg-white/10"
                            >
                              Show More ({filteredWebSeries.length - visibleLimit} remaining)
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {activeTab === 'movies' && (
                  <div className="space-y-6">
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                      <div>
                        <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                          Movies
                        </h1>
                        <p className="mt-1 text-sm text-zinc-400 tabular-nums">
                          {filteredMovies.length} movies{' '}
                          {movieViewMode === 'featured' && !normalizedQuery
                            ? 'featured with posters'
                            : 'in directory'}
                          {hideCamMovies ? ' · CAM hidden' : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setMovieViewMode('featured')}
                          className={`tv-focusable rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            movieViewMode === 'featured'
                              ? 'bg-white text-black font-semibold'
                              : 'border border-white/10 bg-[#13151E] text-zinc-300 hover:text-white'
                          }`}
                        >
                          Latest &amp; Featured
                        </button>
                        <button
                          type="button"
                          onClick={() => setMovieViewMode('az')}
                          className={`tv-focusable rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            movieViewMode === 'az'
                              ? 'bg-white text-black font-semibold'
                              : 'border border-white/10 bg-[#13151E] text-zinc-300 hover:text-white'
                          }`}
                        >
                          Full A–Z Directory ({moviesList.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setHideCamMovies((v) => !v)}
                          aria-pressed={hideCamMovies}
                          className={`tv-focusable rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            hideCamMovies
                              ? 'border border-emerald-400/40 bg-emerald-500/20 text-emerald-200'
                              : 'border border-amber-400/40 bg-amber-500/15 text-amber-200'
                          }`}
                        >
                          {hideCamMovies ? 'HD Only (CAM Hidden)' : 'Showing CAM / Low Quality'}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {MOVIE_LANGS.map((lang) => (
                        <button
                          key={lang.id}
                          type="button"
                          onClick={() => setMovieLang(lang.id)}
                          className={`tv-focusable rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            movieLang === lang.id
                              ? 'bg-[#E50914] text-white'
                              : 'border border-white/10 bg-[#13151E] text-zinc-300 hover:text-white'
                          }`}
                        >
                          {lang.label}
                        </button>
                      ))}
                    </div>

                    {movieViewMode === 'az' && (
                      <AlphabetFilterBar selected={movieLetter} onSelect={setMovieLetter} />
                    )}

                    {moviesLoading ? (
                      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                        {Array.from({ length: 12 }).map((_, i) => (
                          <div
                            key={i}
                            className="aspect-[2/3] animate-pulse rounded-xl bg-[#13151E]"
                          />
                        ))}
                      </div>
                    ) : filteredMovies.length === 0 ? (
                      <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-[#13151E] p-10 text-center">
                        <Film className="h-8 w-8 text-zinc-500" aria-hidden="true" />
                        <p className="text-sm text-zinc-300">No movies matched your filter.</p>
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                          {filteredMovies.slice(0, visibleLimit).map((movie) => (
                            <MediaCard
                              key={movie.id}
                              item={movie}
                              onSelect={setSelectedItem}
                            />
                          ))}
                        </div>
                        {filteredMovies.length > visibleLimit && (
                          <div className="flex justify-center pt-2">
                            <button
                              type="button"
                              onClick={() => setVisibleLimit((n) => n + 60)}
                              className="tv-focusable rounded-xl border border-white/15 bg-[#13151E] px-6 py-2.5 text-xs font-semibold text-white hover:bg-white/10"
                            >
                              Show More ({filteredMovies.length - visibleLimit} remaining)
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </main>

      <Suspense fallback={null}>
        {selectedItem && !playerSession && (
          <MediaDetailModal
            item={selectedItem}
            catalogPool={activeCatalogPool}
            inWatchlist={isInWatchlist(selectedItem.url)}
            onToggleWatchlist={toggleWatchlist}
            onSelectSeasonItem={(nextSeason) => setSelectedItem(nextSeason)}
            onPlay={handleStartPlay}
            onClose={() => setSelectedItem(null)}
          />
        )}

        {playerSession && (
          <VideoPlayerModal
            targetUrl={playerSession.targetUrl}
            targetTitle={playerSession.targetTitle}
            episodes={playerSession.episodes}
            activeEpisodeIndex={playerSession.activeEpisodeIndex}
            initialTimeSeconds={getSavedPosition(playerSession.targetUrl)}
            onProgress={updateProgress}
            onSelectEpisode={(idx) => {
              const ep = playerSession.episodes?.[idx];
              if (!ep) return;
              recordPlay({
                id: ep.id,
                title: ep.title,
                url: ep.url,
                image: ep.image || selectedItem?.image || '',
                kind: 'episode',
                channel: selectedItem?.channel,
                channelSlug: selectedItem?.channelSlug,
                sourceDomain:
                  selectedItem?.sourceDomain ||
                  (isAnimeDomain(ep.url) ? 'miruro.cx' : 'apnetv.xyz'),
              });
              setPlayerSession({
                targetUrl: ep.url,
                targetTitle: ep.title,
                episodes: playerSession.episodes,
                activeEpisodeIndex: idx,
              });
            }}
            onPlayEpisode={(ep) => {
              recordPlay({
                id: ep.id,
                title: ep.title,
                url: ep.url,
                image: ep.image || selectedItem?.image || '',
                kind: 'episode',
                channel: selectedItem?.channel,
                channelSlug: selectedItem?.channelSlug,
                sourceDomain:
                  selectedItem?.sourceDomain ||
                  (isAnimeDomain(ep.url) ? 'miruro.cx' : 'apnetv.xyz'),
              });
              const matchedIdx = playerSession.episodes?.findIndex((e) => e.url === ep.url) ?? -1;
              setPlayerSession({
                targetUrl: ep.url,
                targetTitle: ep.title,
                episodes: playerSession.episodes,
                activeEpisodeIndex: matchedIdx,
              });
            }}
            onAdvanceNext={(ep) => {
              recordPlay({
                id: ep.id,
                title: ep.title,
                url: ep.url,
                image: ep.image || selectedItem?.image || '',
                kind: 'episode',
                channel: selectedItem?.channel,
                channelSlug: selectedItem?.channelSlug,
                sourceDomain:
                  selectedItem?.sourceDomain ||
                  (isAnimeDomain(ep.url) ? 'miruro.cx' : 'apnetv.xyz'),
              });
            }}
            onClose={() => setPlayerSession(null)}
          />
        )}

        {settingsOpen && (catalog || animeCatalog) && (
          <SourcesModal
            sources={combinedSources}
            totalBlockedAds={(catalog?.totalBlockedAds || 0) + (animeCatalog?.totalBlockedAds || 0)}
            clientPopupsBlocked={clientPopupsBlocked}
            onRefresh={() => {
              void fetchCatalog(true);
              if (animeCatalog || section === 'anime') void fetchAnimeCatalog(true);
            }}
            refreshing={refreshing || animeRefreshing}
            onClearLocalData={() => {
              clearHistory();
              clearWatchlist();
            }}
            onImportedWebSeries={(items) => {
              setCatalog((prev) =>
                prev
                  ? {
                      ...prev,
                      webSeries: [
                        ...items,
                        ...prev.webSeries.filter(
                          (existing) => !items.some((i) => i.url === existing.url)
                        ),
                      ],
                    }
                  : prev
              );
              setSection('tv');
              setActiveTab('web-series');
            }}
            onClose={() => setSettingsOpen(false)}
          />
        )}
      </Suspense>

      {remoteVisible && (
        <RemotePad
          hasModalOpen={Boolean(playerSession || selectedItem || settingsOpen)}
          onBack={handleBack}
          onClose={() => setRemoteVisible(false)}
        />
      )}
    </div>
  );
}
