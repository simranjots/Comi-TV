import { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertCircle,
  ArrowLeft,
  Captions,
  Check,
  FastForward,
  ListVideo,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  X,
} from 'lucide-react';
import { apiUrl, resolveMediaUrl } from '../lib/api.ts';
import type { EpisodeEntry, PlayResolveResponse } from '../types.ts';

interface VideoPlayerModalProps {
  targetUrl: string;
  targetTitle: string;
  episodes?: EpisodeEntry[];
  activeEpisodeIndex?: number;
  initialTimeSeconds?: number;
  onProgress?: (url: string, positionSeconds: number, durationSeconds: number) => void;
  onSelectEpisode?: (index: number) => void;
  onPlayEpisode?: (episode: EpisodeEntry) => void;
  onAdvanceNext?: (episode: EpisodeEntry) => void;
  onClose: () => void;
}

const SKIP_INTRO_KEY = 'comi_skip_intro_v1';
const MAX_SKIP_SERIES = 40;
const DEFAULT_SKIP_SEC = 75;
const OSD_AUTO_HIDE_MS = 4000;

function isAnimeUrl(url: string): boolean {
  return /(?:miruro\.cx|animepahe\.ch|anivault\.tv|reanime\.cz)/i.test(url);
}

function getSeriesKey(title: string): string {
  const base = title.split(/[—|]/)[0].replace(/\([^)]*\)/g, '').trim();
  const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
  return slug || 'default';
}

function readSkipIntroMap(): Record<string, { d: number; t: number }> {
  try {
    const raw = localStorage.getItem(SKIP_INTRO_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function loadSeriesSkipSeconds(seriesKey: string): number {
  const map = readSkipIntroMap();
  const entry = map[seriesKey];
  if (entry && typeof entry.d === 'number' && entry.d >= 20 && entry.d <= 240) {
    return Math.round(entry.d);
  }
  return DEFAULT_SKIP_SEC;
}

function saveSeriesSkipSeconds(seriesKey: string, seconds: number): number {
  const clamped = Math.max(20, Math.min(240, Math.round(seconds)));
  try {
    const map = readSkipIntroMap();
    map[seriesKey] = { d: clamped, t: Date.now() };
    const keys = Object.keys(map);
    if (keys.length > MAX_SKIP_SERIES) {
      keys.sort((a, b) => (map[a]?.t || 0) - (map[b]?.t || 0));
      for (let i = 0; i < keys.length - MAX_SKIP_SERIES; i += 1) {
        delete map[keys[i]];
      }
    }
    localStorage.setItem(SKIP_INTRO_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
  return clamped;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatServerLabel(raw: string, index: number): string {
  const trimmed = raw
    .replace(/\s*-\s*.*(?:link|episode|movie).*$/i, '')
    .replace(/\s*\(.*?\)\s*/g, '')
    .trim();
  return trimmed || `Server ${index + 1}`;
}

function extractEpNum(ep: EpisodeEntry, fallback: number): number {
  const m = ep.url.match(/[?&]ep=(\d+)/);
  return m ? Number.parseInt(m[1], 10) : fallback + 1;
}

export function VideoPlayerModal({
  targetUrl,
  targetTitle,
  episodes = [],
  activeEpisodeIndex = -1,
  initialTimeSeconds = 0,
  onProgress,
  onSelectEpisode,
  onPlayEpisode,
  onAdvanceNext,
  onClose,
}: VideoPlayerModalProps) {
  const animeSource = isAnimeUrl(targetUrl);
  const accentBg = animeSource ? 'bg-[#F47521]' : 'bg-[#E50914]';
  const accentText = animeSource ? 'text-[#F47521]' : 'text-[#E50914]';
  const accentBorder = animeSource ? 'border-[#F47521]' : 'border-[#E50914]';
  const accentSoftBg = animeSource ? 'bg-[#F47521]/15' : 'bg-[#E50914]/15';
  const accentSoftBorder = animeSource ? 'border-[#F47521]/60' : 'border-[#E50914]/60';
  const accentBadgeText = animeSource ? 'text-black' : 'text-white';

  const [mirrorIndex, setMirrorIndex] = useState(0);
  const [audioMode, setAudioMode] = useState<'sub' | 'dub'>(() =>
    /[?&]audio=dub/i.test(targetUrl) ? 'dub' : 'sub'
  );
  const [ccEnabled, setCcEnabled] = useState(true);
  const [selectedSubIndex, setSelectedSubIndex] = useState<number>(0);
  const [subOffsetSec, setSubOffsetSec] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem('comi_sub_offset_v1'));
      return Number.isFinite(v) ? v : 0;
    } catch {
      return 0;
    }
  });
  const ptsOffsetRef = useRef<number>(0);
  const origCueTimesRef = useRef<WeakMap<TextTrackCue, { start: number; end: number }>>(new WeakMap());

  const [streamData, setStreamData] = useState<PlayResolveResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [useMp4Fallback, setUseMp4Fallback] = useState(false);
  const [useStreamProxy, setUseStreamProxy] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [activeMenu, setActiveMenu] = useState<'none' | 'episodes' | 'servers'>('none');
  const [settingsTab, setSettingsTab] = useState<'audio' | 'subtitles' | 'servers'>('servers');
  const [hudText, setHudText] = useState<string | null>(null);
  const [skipSeconds, setSkipSeconds] = useState(() =>
    loadSeriesSkipSeconds(getSeriesKey(targetTitle))
  );
  const [introSkipped, setIntroSkipped] = useState(false);
  const [autoSkip, setAutoSkip] = useState(() => {
    try {
      return localStorage.getItem('comi_auto_skip_v1') === '1';
    } catch {
      return false;
    }
  });
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [nextPromptDismissed, setNextPromptDismissed] = useState(false);
  const [lazyEpisodes, setLazyEpisodes] = useState<EpisodeEntry[]>([]);
  const [loadingEpisodes, setLoadingEpisodes] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const seekBarRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const playBtnRef = useRef<HTMLButtonElement>(null);
  const skipBtnRef = useRef<HTMLButtonElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const retryBtnRef = useRef<HTMLButtonElement>(null);
  const hlsRef = useRef<Hls | null>(null);

  const lastProgressSyncRef = useRef(0);
  const appliedInitialSeekRef = useRef(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isScrubbingRef = useRef(false);
  const openingSeekRef = useRef<{ start: number; lastAt: number } | null>(null);
  const lastSkipRef = useRef<{ at: number; amount: number } | null>(null);
  const resumeTimeRef = useRef(0);
  const advancedNextRef = useRef(false);

  const hasSubtitles = Boolean(streamData?.subtitles && streamData.subtitles.length > 0);
  const hasDubOption = Boolean(streamData?.availableAudio?.includes('dub'));
  const showTabbedOptions = animeSource || hasSubtitles || hasDubOption;

  const flushProgressNow = useCallback(
    (pos?: number, dur?: number) => {
      if (!onProgress) return;
      const v = videoRef.current;
      const p = pos ?? v?.currentTime ?? 0;
      const d = dur ?? v?.duration ?? 0;
      if (Number.isFinite(p) && Number.isFinite(d) && d > 0 && p > 0) {
        lastProgressSyncRef.current = Date.now();
        onProgress(targetUrl, p, d);
      }
    },
    [onProgress, targetUrl]
  );

  useEffect(() => {
    return () => {
      flushProgressNow();
    };
  }, [flushProgressNow]);

  const scrubToClientX = useCallback(
    (clientX: number, barEl: HTMLElement) => {
      const video = videoRef.current;
      if (!video || !Number.isFinite(duration) || duration <= 0) return;
      const rect = barEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      video.currentTime = ratio * duration;
      setCurrentTime(video.currentTime);
    },
    [duration]
  );

  const showHud = useCallback((label: string) => {
    setHudText(label);
    if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
    hudTimerRef.current = setTimeout(() => setHudText(null), 1100);
  }, []);

  const scheduleOsdHide = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    if (isPlaying && !loading && !error && activeMenu === 'none') {
      hideTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, OSD_AUTO_HIDE_MS);
    }
  }, [isPlaying, loading, error, activeMenu]);

  const revealControls = useCallback(
    (focusPriority = false) => {
      setControlsVisible(true);
      scheduleOsdHide();
      if (focusPriority) {
        requestAnimationFrame(() => {
          const target =
            nextBtnRef.current ||
            skipBtnRef.current ||
            playBtnRef.current ||
            retryBtnRef.current;
          target?.focus({ preventScroll: true });
        });
      }
    },
    [scheduleOsdHide]
  );

  const hideControls = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    setActiveMenu('none');
    setControlsVisible(false);
  }, []);

  // Sync player & OSD state with native Android MainActivity
  useEffect(() => {
    const w = window as unknown as {
      ComiPlayerBridge?: { setPlayerState?: (active: boolean, osdOpen: boolean) => void };
    };
    const activeVideo = Boolean(!loading && !error && streamData && !streamData.embedUrl);
    const osdOpen =
      controlsVisible ||
      activeMenu !== 'none' ||
      loading ||
      Boolean(error) ||
      nextCountdown !== null;
    w.ComiPlayerBridge?.setPlayerState?.(activeVideo, osdOpen);
  }, [loading, error, streamData, controlsVisible, activeMenu, nextCountdown]);

  useEffect(() => {
    return () => {
      const w = window as unknown as {
        ComiPlayerBridge?: { setPlayerState?: (active: boolean, osdOpen: boolean) => void };
      };
      w.ComiPlayerBridge?.setPlayerState?.(false, false);
    };
  }, []);

  useEffect(() => {
    setMirrorIndex(0);
    setAudioMode(/[?&]audio=dub/i.test(targetUrl) ? 'dub' : 'sub');
    setCcEnabled(true);
    setSelectedSubIndex(0);
    setSettingsTab(isAnimeUrl(targetUrl) ? 'audio' : 'servers');
    setUseMp4Fallback(false);
    setUseStreamProxy(false);
    setCurrentTime(0);
    setDuration(0);
    appliedInitialSeekRef.current = false;
    lastProgressSyncRef.current = 0;
    resumeTimeRef.current = 0;
    setIntroSkipped(false);
    setNextCountdown(null);
    setNextPromptDismissed(false);
    setActiveMenu('none');
    setLazyEpisodes([]);
    openingSeekRef.current = null;
    lastSkipRef.current = null;
    advancedNextRef.current = false;
    setControlsVisible(true);
  }, [targetUrl]);

  // Auto-select English default subtitle whenever streamData updates
  useEffect(() => {
    const subs = streamData?.subtitles || [];
    if (subs.length === 0) return;
    const enDefaultIdx = subs.findIndex(
      (s) => s.isDefault || s.language.startsWith('en') || /\benglish\b/i.test(s.label)
    );
    setSelectedSubIndex(enDefaultIdx >= 0 ? enDefaultIdx : 0);
  }, [streamData?.subtitles]);

  // Apply non-cumulative subtitle timing offset to active WebVTT cues
  const applySubOffset = useCallback(
    (offset: number) => {
      const video = videoRef.current;
      if (!video) return;
      const track = video.textTracks[selectedSubIndex];
      if (!track || !track.cues) return;
      for (let i = 0; i < track.cues.length; i += 1) {
        const cue = track.cues[i];
        let orig = origCueTimesRef.current.get(cue);
        if (!orig) {
          orig = { start: cue.startTime, end: cue.endTime };
          origCueTimesRef.current.set(cue, orig);
        }
        cue.startTime = Math.max(0, orig.start + offset);
        cue.endTime = Math.max(cue.startTime + 0.1, orig.end + offset);
      }
    },
    [selectedSubIndex]
  );

  const shiftSubOffset = useCallback(
    (delta: number | 'reset') => {
      setSubOffsetSec((prev) => {
        const next = delta === 'reset' ? 0 : Math.round((prev + delta) * 10) / 10;
        try {
          localStorage.setItem('comi_sub_offset_v1', String(next));
        } catch {
          // ignore storage errors
        }
        requestAnimationFrame(() => applySubOffset(next + ptsOffsetRef.current));
        showHud(
          next === 0
            ? 'Subtitle Sync: Reset (0.0s)'
            : `Subtitle Sync: ${next > 0 ? '+' : ''}${next.toFixed(1)}s`
        );
        return next;
      });
    },
    [applySubOffset, showHud]
  );

  // Sync HTML5 video textTracks mode with ccEnabled and selectedSubIndex
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !hasSubtitles) return;
    const syncTracks = () => {
      const tracks = video.textTracks;
      for (let i = 0; i < tracks.length; i += 1) {
        tracks[i].mode = ccEnabled && i === selectedSubIndex ? 'showing' : 'disabled';
      }
      if (subOffsetSec !== 0) applySubOffset(subOffsetSec);
    };
    syncTracks();
    const t1 = setTimeout(syncTracks, 150);
    const t2 = setTimeout(syncTracks, 600);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [ccEnabled, selectedSubIndex, hasSubtitles, loading, subOffsetSec, applySubOffset]);

  const handleSwitchAudio = useCallback(
    (nextAudio: 'sub' | 'dub') => {
      if (nextAudio === audioMode) return;
      const v = videoRef.current;
      if (v && Number.isFinite(v.currentTime) && v.currentTime > 5) {
        resumeTimeRef.current = v.currentTime;
      }
      setMirrorIndex(0);
      setAudioMode(nextAudio);
      showHud(nextAudio === 'dub' ? 'Audio: English Dub' : 'Audio: Japanese Sub');
    },
    [audioMode, showHud]
  );

  useEffect(() => {
    setSkipSeconds(loadSeriesSkipSeconds(getSeriesKey(streamData?.title || targetTitle)));
  }, [streamData?.title, targetTitle]);

  const fetchPlayLink = useCallback(
    async (
      url: string,
      mirror: number,
      audio: 'sub' | 'dub',
      signal?: AbortSignal,
      forceRefresh = false
    ) => {
      setLoading(true);
      setError(null);
      setUseMp4Fallback(false);
      setUseStreamProxy(false);

      try {
        const refreshParam = forceRefresh ? '&refresh=1' : '';
        const audioParam = isAnimeUrl(url) ? `&audio=${audio}` : '';
        const res = await fetch(
          apiUrl(`/api/play?url=${encodeURIComponent(url)}&mirror=${mirror}${audioParam}${refreshParam}`),
          { signal }
        );
        const data = await res.json();
        if (signal?.aborted) return;
        if (!res.ok) {
          throw new Error(data.error || `Playback link failed (HTTP ${res.status})`);
        }
        setStreamData(data as PlayResolveResponse);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to extract video link');
        setStreamData(null);
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchPlayLink(targetUrl, mirrorIndex, audioMode, controller.signal);
    return () => controller.abort();
  }, [targetUrl, mirrorIndex, audioMode, fetchPlayLink]);

  useEffect(() => {
    const video = videoRef.current;
    if (loading || !video || !streamData) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const rawHlsUrl = !useMp4Fallback ? streamData.hlsUrl : null;
    const isAlreadyProxied = Boolean(rawHlsUrl && rawHlsUrl.includes('/api/stream-proxy?'));
    const hlsUrl = rawHlsUrl
      ? isAlreadyProxied
        ? apiUrl(rawHlsUrl)
        : useStreamProxy
          ? apiUrl(`/api/stream-proxy?url=${encodeURIComponent(rawHlsUrl)}`)
          : rawHlsUrl
      : null;
    const mp4Url = streamData.mp4Url
      ? streamData.mp4Url.includes('/api/stream-proxy?')
        ? apiUrl(streamData.mp4Url)
        : streamData.mp4Url
      : null;

    const supportsNativeHls = Boolean(
      !useStreamProxy && !isAlreadyProxied && video.canPlayType('application/vnd.apple.mpegurl')
    );

    if (hlsUrl) {
      if (supportsNativeHls) {
        video.src = hlsUrl;
        video.play().catch(() => {});
      } else if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: false,
          lowLatencyMode: false,
          maxAudioFramesDrift: 1,
          stretchShortVideoTrack: true,
          startFragPrefetch: true,
        });
        hlsRef.current = hls;
        hls.loadSource(hlsUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          ptsOffsetRef.current = 0;
          video.play().catch(() => {});
        });
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal) {
            hls.destroy();
            hlsRef.current = null;
            if (!isAlreadyProxied && !useStreamProxy && data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              if (video.currentTime > 5) resumeTimeRef.current = video.currentTime;
              setUseStreamProxy(true);
            } else if (mp4Url) {
              if (video.currentTime > 5) resumeTimeRef.current = video.currentTime;
              setUseMp4Fallback(true);
            } else {
              setError('Stream failed to load. Try another server.');
            }
          }
        });
      } else if (mp4Url) {
        setUseMp4Fallback(true);
      }
    } else if (mp4Url) {
      video.src = mp4Url;
      video.play().catch(() => {});
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [loading, streamData, useMp4Fallback, useStreamProxy]);

  useEffect(() => {
    if (!isPlaying || loading || error || activeMenu !== 'none') {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      setControlsVisible(true);
      return;
    }
    scheduleOsdHide();
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [isPlaying, loading, error, activeMenu, scheduleOsdHide]);

  useEffect(() => {
    if (error) {
      retryBtnRef.current?.focus({ preventScroll: true });
    } else if (!loading && streamData) {
      requestAnimationFrame(() => playBtnRef.current?.focus({ preventScroll: true }));
    }
  }, [error, loading, streamData]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
      showHud('Playing');
    } else {
      video.pause();
      flushProgressNow();
      showHud('Paused');
      requestAnimationFrame(() => playBtnRef.current?.focus({ preventScroll: true }));
    }
  }, [showHud, flushProgressNow]);

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const video = videoRef.current;
      if (!video || !Number.isFinite(video.duration)) return;
      const prev = video.currentTime;
      const next = Math.max(0, Math.min(video.duration, prev + deltaSeconds));
      video.currentTime = next;
      setCurrentTime(next);
      flushProgressNow(next, video.duration);
      showHud(`${deltaSeconds > 0 ? `+${deltaSeconds}s` : `${deltaSeconds}s`} · ${formatDuration(next)}`);

      if (!streamData?.skipTimes?.length) {
        const key = getSeriesKey(streamData?.title || targetTitle);
        const now = Date.now();
        if (deltaSeconds < 0 && lastSkipRef.current && now - lastSkipRef.current.at < 12000) {
          const adjusted = saveSeriesSkipSeconds(key, lastSkipRef.current.amount + deltaSeconds);
          lastSkipRef.current = { at: now, amount: adjusted };
          setSkipSeconds(adjusted);
          return;
        }
        if (deltaSeconds > 0 && prev < 240 && next <= 300) {
          const anchor =
            openingSeekRef.current && now - openingSeekRef.current.lastAt < 5000
              ? openingSeekRef.current.start
              : prev;
          openingSeekRef.current = { start: anchor, lastAt: now };
          const jumped = Math.round(next - anchor);
          if (jumped >= 30 && jumped <= 150) {
            setSkipSeconds(saveSeriesSkipSeconds(key, jumped));
          }
        }
      }
    },
    [streamData?.title, streamData?.skipTimes, targetTitle, showHud, flushProgressNow]
  );

  const toggleAutoSkip = useCallback(() => {
    setAutoSkip((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('comi_auto_skip_v1', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      showHud(next ? 'Auto-Skip Intro & Outro: ON' : 'Auto-Skip Intro & Outro: OFF');
      return next;
    });
  }, [showHud]);

  const introRange = streamData?.skipTimes?.find((t) => t.kind === 'intro') || null;
  const outroRange = streamData?.skipTimes?.find((t) => t.kind === 'outro') || null;

  const handleSkipIntro = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const hasDur = Number.isFinite(video.duration) && video.duration > 5;
    const maxTarget = hasDur ? video.duration - 5 : Number.POSITIVE_INFINITY;
    const rawTarget = introRange ? introRange.end : video.currentTime + skipSeconds;
    const target = Math.max(0, Math.min(maxTarget, rawTarget));

    if (video.readyState < 1) {
      resumeTimeRef.current = target;
      setCurrentTime(target);
      setIntroSkipped(true);
      showHud(`Skipping Intro → ${formatDuration(target)}`);
      return;
    }

    try {
      video.currentTime = target;
    } catch {
      resumeTimeRef.current = target;
    }
    setCurrentTime(target);
    if (hasDur) {
      flushProgressNow(target, video.duration);
    }
    lastSkipRef.current = { at: Date.now(), amount: skipSeconds };
    setIntroSkipped(true);
    showHud(
      introRange
        ? `Skipped Intro → ${formatDuration(target)}`
        : `Skipped Intro (+${skipSeconds}s)`
    );
    playBtnRef.current?.focus({ preventScroll: true });
    scheduleOsdHide();
  }, [introRange, skipSeconds, showHud, scheduleOsdHide, flushProgressNow]);

  useEffect(() => {
    const w = window as unknown as {
      __comiControl?: (action: string) => void;
    };
    w.__comiControl = (action: string) => {
      if (action === 'ff') seekBy(15);
      else if (action === 'rew') seekBy(-15);
      else if (action === 'toggle') togglePlay();
      else if (action === 'play') {
        videoRef.current?.play().catch(() => {});
        showHud('Playing');
      } else if (action === 'pause') {
        videoRef.current?.pause();
        showHud('Paused');
      } else if (action === 'open_osd') revealControls(true);
      else if (action === 'close_osd') hideControls();
      else if (action === 'skip_intro') handleSkipIntro();
    };
    return () => {
      delete w.__comiControl;
    };
  }, [seekBy, togglePlay, showHud, revealControls, hideControls, handleSkipIntro]);

  const rawAllEpisodes =
    episodes.length > 0
      ? episodes
      : streamData?.episodes && streamData.episodes.length > 0
        ? streamData.episodes
        : lazyEpisodes;

  const allEpisodes = animeSource
    ? rawAllEpisodes
        .map((ep, idx) => ({ ep, num: extractEpNum(ep, idx) }))
        .sort((a, b) => b.num - a.num)
        .map((x) => x.ep)
    : rawAllEpisodes;

  const resolvedActiveIdx = animeSource
    ? allEpisodes.findIndex((e) => e.url === targetUrl)
    : episodes.length > 0 && activeEpisodeIndex >= 0
      ? activeEpisodeIndex
      : allEpisodes.findIndex((e) => e.url === targetUrl);

  const currentEpNumber =
    animeSource && resolvedActiveIdx >= 0
      ? extractEpNum(allEpisodes[resolvedActiveIdx], resolvedActiveIdx)
      : (() => {
          const m = targetUrl.match(/[?&]ep=(\d+)/);
          return m ? Number.parseInt(m[1], 10) : 1;
        })();

  const resolvedNextEpisode: EpisodeEntry | null = animeSource
    ? allEpisodes.find((e, idx) => extractEpNum(e, idx) === currentEpNumber + 1) ??
      streamData?.nextEpisode ??
      null
    : allEpisodes.length > 0 && resolvedActiveIdx > 0
      ? allEpisodes[resolvedActiveIdx - 1]
      : streamData?.nextEpisode ?? null;

  const hasNextEpisode = Boolean(resolvedNextEpisode);

  const openEpisodesDrawer = useCallback(() => {
    setActiveMenu((prev) => {
      const next = prev === 'episodes' ? 'none' : 'episodes';
      if (next === 'episodes' && allEpisodes.length === 0 && streamData?.showUrl && !loadingEpisodes) {
        setLoadingEpisodes(true);
        fetch(apiUrl(`/api/details?url=${encodeURIComponent(streamData.showUrl)}`))
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (d && Array.isArray(d.episodes)) {
              setLazyEpisodes(d.episodes as EpisodeEntry[]);
            }
          })
          .catch(() => {})
          .finally(() => setLoadingEpisodes(false));
      }
      return next;
    });
  }, [allEpisodes.length, streamData?.showUrl, loadingEpisodes]);

  const playNextEpisode = useCallback(() => {
    setNextCountdown(null);
    setActiveMenu('none');
    if (animeSource) {
      if (resolvedNextEpisode && onPlayEpisode) onPlayEpisode(resolvedNextEpisode);
      else if (hasNextEpisode && episodes.length > 0 && onSelectEpisode && resolvedActiveIdx > 0) {
        onSelectEpisode(resolvedActiveIdx - 1);
      }
      return;
    }
    if (hasNextEpisode && episodes.length > 0 && onSelectEpisode && resolvedActiveIdx > 0) {
      onSelectEpisode(resolvedActiveIdx - 1);
    } else if (resolvedNextEpisode && onPlayEpisode) {
      onPlayEpisode(resolvedNextEpisode);
    }
  }, [animeSource, hasNextEpisode, episodes.length, onSelectEpisode, resolvedActiveIdx, resolvedNextEpisode, onPlayEpisode]);

  // Auto-skip intro/outro when enabled (exact timestamps only)
  useEffect(() => {
    if (!autoSkip || loading || error) return;
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    if (introRange && !introSkipped && currentTime >= introRange.start && currentTime < introRange.end - 1) {
      const target = Math.min(video.duration - 5, introRange.end);
      video.currentTime = target;
      setCurrentTime(target);
      setIntroSkipped(true);
      showHud(`Auto-Skipped Intro → ${formatDuration(target)}`);
      return;
    }
    if (outroRange && resolvedNextEpisode && !advancedNextRef.current && currentTime >= outroRange.start) {
      advancedNextRef.current = true;
      showHud('Auto-Skipping Outro → Next Episode');
      playNextEpisode();
    }
  }, [autoSkip, loading, error, currentTime, introRange, outroRange, introSkipped, resolvedNextEpisode, showHud, playNextEpisode]);

  useEffect(() => {
    if (nextCountdown === null) return;
    if (nextCountdown <= 0) {
      playNextEpisode();
      return;
    }
    const t = setTimeout(() => setNextCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => clearTimeout(t);
  }, [nextCountdown, playNextEpisode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeMenu !== 'none') {
          e.preventDefault();
          e.stopPropagation();
          setActiveMenu('none');
          playBtnRef.current?.focus({ preventScroll: true });
          return;
        }
        if (controlsVisible && isPlaying && !error && nextCountdown === null) {
          e.preventDefault();
          e.stopPropagation();
          hideControls();
          return;
        }
      }
      if ((e.key === 'Enter' || e.key === ' ') && activeMenu === 'none' && !loading && !error) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'BUTTON' && tag !== 'A' && tag !== 'INPUT') {
          e.preventDefault();
          e.stopPropagation();
          togglePlay();
          return;
        }
      }
      if (e.target === seekBarRef.current) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          e.stopPropagation();
          seekBy(-15);
          scheduleOsdHide();
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          seekBy(15);
          scheduleOsdHide();
          return;
        }
      }
      if (controlsVisible && activeMenu === 'none') {
        scheduleOsdHide();
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [
    activeMenu,
    controlsVisible,
    isPlaying,
    loading,
    error,
    nextCountdown,
    togglePlay,
    hideControls,
    seekBy,
    scheduleOsdHide,
  ]);

  const showSkipIntro = Boolean(
    !introSkipped &&
      !loading &&
      !error &&
      (introRange
        ? currentTime >= Math.max(0, introRange.start - 1) && currentTime < introRange.end - 1
        : initialTimeSeconds < 240 && currentTime < 240 && duration > skipSeconds + 15)
  );

  const showSkipOutro = Boolean(
    outroRange &&
      resolvedNextEpisode &&
      !loading &&
      !error &&
      !nextPromptDismissed &&
      currentTime >= outroRange.start &&
      currentTime <= outroRange.end + 5
  );

  const showNextPrompt = Boolean(
    resolvedNextEpisode &&
      !loading &&
      !error &&
      (nextCountdown !== null ||
        showSkipOutro ||
        (!nextPromptDismissed && duration > 120 && duration - currentTime <= 20))
  );

  const activeMirrorLabel = streamData?.mirrors?.[streamData.activeMirrorIndex]
    ? formatServerLabel(
        streamData.mirrors[streamData.activeMirrorIndex].label,
        streamData.activeMirrorIndex
      )
    : 'Server';

  return (
    <div
      ref={containerRef}
      data-tv-modal="true"
      data-tv-player="true"
      role="dialog"
      aria-modal="true"
      aria-label={`Playing ${streamData?.title || targetTitle}`}
      onMouseMove={() => revealControls(false)}
      onPointerDown={() => revealControls(false)}
      className={`fixed inset-0 z-50 overflow-hidden bg-black text-zinc-100 ${
        !controlsVisible ? 'cursor-none' : ''
      }`}
    >
      {/* Layer 0: Full-Bleed Cinema Video */}
      {!loading && !error && streamData && (
        <video
          ref={videoRef}
          poster={resolveMediaUrl(streamData.posterUrl) || undefined}
          crossOrigin={hasSubtitles ? 'anonymous' : undefined}
          playsInline
          onClick={() => revealControls(true)}
          onPlay={() => setIsPlaying(true)}
          onPause={() => {
            setIsPlaying(false);
            flushProgressNow();
          }}
          onDurationChange={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onLoadedMetadata={(e) => {
            const video = e.currentTarget;
            if (Number.isFinite(video.duration) && video.duration > 0) {
              setDuration(video.duration);
            }
            const targetResume =
              resumeTimeRef.current > 5
                ? resumeTimeRef.current
                : !appliedInitialSeekRef.current && initialTimeSeconds > 5
                  ? initialTimeSeconds
                  : 0;
            if (
              targetResume > 5 &&
              Number.isFinite(video.duration) &&
              targetResume < video.duration - 5
            ) {
              appliedInitialSeekRef.current = true;
              resumeTimeRef.current = 0;
              video.currentTime = targetResume;
              setCurrentTime(targetResume);
            }
          }}
          onSeeked={(e) => {
            const video = e.currentTarget;
            setCurrentTime(video.currentTime);
            if (ccEnabled && video.textTracks.length > 0) {
              const tracks = video.textTracks;
              for (let i = 0; i < tracks.length; i += 1) {
                if (i === selectedSubIndex) {
                  tracks[i].mode = 'hidden';
                }
              }
              requestAnimationFrame(() => {
                for (let i = 0; i < tracks.length; i += 1) {
                  tracks[i].mode = i === selectedSubIndex ? 'showing' : 'hidden';
                }
              });
            }
          }}
          onTimeUpdate={(e) => {
            const video = e.currentTarget;
            setCurrentTime(video.currentTime);
            if (Number.isFinite(video.duration) && video.duration > 0) {
              setDuration(video.duration);
            }
            if (video.currentTime > 0 && Number.isFinite(video.duration) && video.duration > 0) {
              if (
                !advancedNextRef.current &&
                resolvedNextEpisode &&
                onAdvanceNext &&
                video.currentTime / video.duration >= 0.94
              ) {
                advancedNextRef.current = true;
                onAdvanceNext(resolvedNextEpisode);
              }
              if (onProgress) {
                const now = Date.now();
                if (now - lastProgressSyncRef.current >= 3000) {
                  lastProgressSyncRef.current = now;
                  onProgress(targetUrl, video.currentTime, video.duration);
                }
              }
            }
          }}
          onEnded={() => {
            setIsPlaying(false);
            flushProgressNow();
            if (resolvedNextEpisode) {
              if (!advancedNextRef.current && onAdvanceNext) {
                advancedNextRef.current = true;
                onAdvanceNext(resolvedNextEpisode);
              }
              setNextCountdown(8);
              requestAnimationFrame(() => nextBtnRef.current?.focus({ preventScroll: true }));
            }
          }}
          onError={() => {
            if (!useMp4Fallback && streamData?.mp4Url) {
              setUseMp4Fallback(true);
            } else {
              setError('Video playback error. Try changing the server.');
            }
          }}
          className="absolute inset-0 z-0 h-full w-full bg-black object-contain"
        >
          {(streamData.subtitles || []).map((sub, idx) => (
            <track
              key={`${sub.language}-${sub.label}-${idx}`}
              kind="subtitles"
              src={apiUrl(sub.url)}
              srcLang={sub.language}
              label={sub.label}
              default={idx === selectedSubIndex && ccEnabled}
              onLoad={(e) => {
                if (idx === selectedSubIndex) {
                  const tr = e.currentTarget.track;
                  tr.mode = ccEnabled ? 'showing' : 'disabled';
                  if (subOffsetSec !== 0) applySubOffset(subOffsetSec);
                }
              }}
            />
          ))}
        </video>
      )}

      {/* Loading / Error Overlays */}
      {loading && (
        <div className="relative z-10 flex h-full w-full flex-col items-center justify-center gap-4 p-8 text-center">
          <Loader2 className={`h-10 w-10 animate-spin ${accentText}`} aria-hidden="true" />
          <p className="font-display text-base font-semibold text-white">
            Loading stream...
          </p>
          <button
            type="button"
            onClick={onClose}
            className="tv-focusable mt-1 rounded-full bg-white/15 px-5 py-2 text-xs font-medium text-white hover:bg-white/25"
          >
            Cancel
          </button>
        </div>
      )}

      {!loading && error && (
        <div className="relative z-10 flex h-full w-full items-center justify-center p-6">
          <div className="flex max-w-md flex-col items-center gap-4 rounded-2xl bg-[#14161F] p-7 text-center shadow-2xl">
            <AlertCircle className={`h-10 w-10 ${accentText}`} aria-hidden="true" />
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-white">
                Stream Unavailable
              </h3>
              <p className="text-xs text-zinc-300">{error}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                ref={retryBtnRef}
                type="button"
                onClick={() => fetchPlayLink(targetUrl, mirrorIndex, audioMode, undefined, true)}
                className="tv-focusable rounded-md bg-white px-4 py-2 text-xs font-bold text-black hover:bg-white/90"
              >
                Retry
              </button>
              {streamData && streamData.mirrors.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setMirrorIndex((i) => (i + 1) % streamData.mirrors.length)
                  }
                  className="tv-focusable rounded-md bg-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/25"
                >
                  Next Server
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="tv-focusable rounded-md bg-white/10 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/20"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transient Feedback Pill */}
      {hudText && (
        <div className="pointer-events-none absolute left-1/2 top-7 z-40 -translate-x-1/2 rounded-full bg-black/85 px-4 py-1.5 font-display text-xs font-bold tracking-wide text-white shadow-xl">
          {hudText}
        </div>
      )}

      {/* Floating Skip Intro Pill */}
      {showSkipIntro && activeMenu === 'none' && !showNextPrompt && (
        <button
          ref={skipBtnRef}
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            handleSkipIntro();
          }}
          className={`tv-focusable absolute right-8 z-50 inline-flex items-center gap-2 rounded-md bg-white px-4 py-2.5 text-xs font-bold text-black shadow-2xl hover:bg-white/90 ${
            controlsVisible ? 'bottom-24' : 'bottom-8'
          }`}
        >
          <FastForward className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
          <span>
            Skip Intro{introRange ? ` → ${formatDuration(introRange.end)}` : ''}
          </span>
        </button>
      )}

      {/* Next Episode Countdown Overlay */}
      {showNextPrompt && resolvedNextEpisode && activeMenu === 'none' && (
        <div
          className={`absolute right-8 z-30 flex items-center gap-3 rounded-xl bg-[#14161F]/95 px-4 py-3 shadow-2xl ${
            controlsVisible ? 'bottom-24' : 'bottom-8'
          }`}
        >
          <div className="min-w-0">
            <p className={`text-[11px] font-bold uppercase tracking-wider ${accentText}`}>
              {nextCountdown !== null ? `Next in ${nextCountdown}s` : 'Up Next'}
            </p>
            <p className="max-w-[220px] truncate text-xs font-semibold text-white">
              {resolvedNextEpisode.title}
            </p>
          </div>
          <button
            ref={nextBtnRef}
            type="button"
            data-tv-next-btn="true"
            onClick={playNextEpisode}
            className="tv-focusable rounded-md bg-white px-3.5 py-2 text-xs font-bold text-black hover:bg-white/90"
          >
            Play Next
          </button>
          <button
            type="button"
            onClick={() => {
              setNextCountdown(null);
              setNextPromptDismissed(true);
            }}
            className="tv-focusable rounded-md bg-white/15 px-2.5 py-2 text-xs font-medium text-white hover:bg-white/25"
          >
            Stay
          </button>
        </div>
      )}

      {/* Floating Popover: Server Changer (ApneTV) OR Tabbed Audio/Subtitles/Servers (Anime) */}
      {activeMenu === 'servers' && streamData && (
        showTabbedOptions ? (
          <div className="absolute bottom-20 right-6 z-30 flex w-[340px] max-w-[92vw] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#12141D] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-3 pt-2.5 pb-2">
              <div className="flex items-center gap-1 rounded-lg bg-white/5 p-0.5">
                {(
                  [
                    { id: 'audio', label: 'Audio' },
                    { id: 'subtitles', label: 'Subtitles' },
                    { id: 'servers', label: `Servers (${streamData.mirrors.length})` },
                  ] as const
                ).map((tab) => {
                  const isActive = settingsTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSettingsTab(tab.id)}
                      className={`tv-focusable rounded-md px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                        isActive
                          ? `${accentBg} ${accentBadgeText}`
                          : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                aria-label="Close options menu"
                onClick={() => setActiveMenu('none')}
                className="tv-focusable rounded-full p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="max-h-72 overflow-y-auto p-3">
              {settingsTab === 'audio' && (
                <div className="space-y-2">
                  <p className="px-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Choose Playback Audio
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        handleSwitchAudio('sub');
                        setActiveMenu('none');
                      }}
                      className={`tv-focusable flex items-center justify-between rounded-xl border px-3.5 py-3 text-left transition-colors ${
                        audioMode === 'sub'
                          ? `${accentBorder} ${accentSoftBg} text-white`
                          : 'border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10'
                      }`}
                    >
                      <div>
                        <p className="text-xs font-bold">Japanese (Original)</p>
                        <p className="text-[11px] text-zinc-400">With English subtitles</p>
                      </div>
                      {audioMode === 'sub' && (
                        <span className={`rounded-full ${accentBg} px-2 py-0.5 text-[10px] font-extrabold ${accentBadgeText}`}>
                          ACTIVE
                        </span>
                      )}
                    </button>

                    {hasDubOption ? (
                      <button
                        type="button"
                        onClick={() => {
                          handleSwitchAudio('dub');
                          setActiveMenu('none');
                        }}
                        className={`tv-focusable flex items-center justify-between rounded-xl border px-3.5 py-3 text-left transition-colors ${
                          audioMode === 'dub'
                            ? `${accentBorder} ${accentSoftBg} text-white`
                            : 'border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10'
                        }`}
                      >
                        <div>
                          <p className="text-xs font-bold">English (Dubbed)</p>
                          <p className="text-[11px] text-zinc-400">Full English voice cast</p>
                        </div>
                        {audioMode === 'dub' && (
                          <span className={`rounded-full ${accentBg} px-2 py-0.5 text-[10px] font-extrabold ${accentBadgeText}`}>
                            ACTIVE
                          </span>
                        )}
                      </button>
                    ) : (
                      <div className="rounded-xl border border-white/5 bg-white/[0.02] px-3.5 py-2.5 text-[11px] text-zinc-500">
                        English Dub is not available for this episode yet.
                      </div>
                    )}
                  </div>

                  <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
                    <div className="flex items-center justify-between px-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      <span>Intro / Outro Skip</span>
                      {introRange || outroRange ? (
                        <span className="text-amber-400">Detected</span>
                      ) : (
                        <span className="text-zinc-500">Unavailable</span>
                      )}
                    </div>
                    {(introRange || outroRange) && (
                      <div className="flex flex-wrap gap-1.5 px-1 text-[11px] text-zinc-300 tabular-nums">
                        {introRange && (
                          <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-amber-300">
                            Intro {formatDuration(introRange.start)}–{formatDuration(introRange.end)}
                          </span>
                        )}
                        {outroRange && (
                          <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-amber-300">
                            Outro {formatDuration(outroRange.start)}–{formatDuration(outroRange.end)}
                          </span>
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={toggleAutoSkip}
                      className={`tv-focusable flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
                        autoSkip
                          ? `${accentSoftBorder} ${accentSoftBg} text-white`
                          : 'border-white/10 bg-white/5 text-zinc-300'
                      }`}
                    >
                      <span>Auto-Skip Intro &amp; Outro</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                          autoSkip ? `${accentBg} ${accentBadgeText}` : 'bg-white/15 text-zinc-300'
                        }`}
                      >
                        {autoSkip ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {settingsTab === 'subtitles' && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCcEnabled((prev) => {
                        const next = !prev;
                        showHud(next ? 'Subtitles: ON' : 'Subtitles: OFF');
                        return next;
                      });
                    }}
                    className={`tv-focusable flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
                      ccEnabled
                        ? `${accentSoftBorder} ${accentSoftBg} text-white`
                        : 'border-white/10 bg-white/5 text-zinc-300'
                    }`}
                  >
                    <span>Subtitles</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                        ccEnabled ? `${accentBg} ${accentBadgeText}` : 'bg-white/15 text-zinc-300'
                      }`}
                    >
                      {ccEnabled ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <div className="rounded-xl border border-white/10 bg-white/5 p-2.5">
                    <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      <span>Timing Sync Offset</span>
                      <span className={`tabular-nums ${accentText}`}>
                        {subOffsetSec > 0 ? '+' : ''}
                        {subOffsetSec.toFixed(1)}s
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {([-1, -0.5, 'reset', 0.5, 1] as const).map((step) => (
                        <button
                          key={String(step)}
                          type="button"
                          onClick={() => shiftSubOffset(step)}
                          className="tv-focusable rounded-md bg-white/10 py-1.5 text-[10px] font-bold text-white hover:bg-white/20"
                        >
                          {step === 'reset' ? '0s' : `${step > 0 ? '+' : ''}${step}s`}
                        </button>
                      ))}
                    </div>
                  </div>

                  {streamData.subtitles && streamData.subtitles.length > 0 ? (
                    <div className="flex flex-col gap-1 pt-1">
                      {streamData.subtitles.map((sub, idx) => {
                        const active = ccEnabled && selectedSubIndex === idx;
                        return (
                          <button
                            key={`${sub.language}-${sub.label}-${idx}`}
                            type="button"
                            onClick={() => {
                              setSelectedSubIndex(idx);
                              setCcEnabled(true);
                              showHud(`Subtitles: ${sub.label}`);
                            }}
                            className={`tv-focusable flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold ${
                              active
                                ? 'bg-white text-black'
                                : 'bg-white/5 text-zinc-200 hover:bg-white/15'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="truncate">{sub.label}</span>
                              {sub.isDefault && (
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                    active ? 'bg-black/15 text-black' : `${accentSoftBg} ${accentText}`
                                  }`}
                                >
                                  Default
                                </span>
                              )}
                            </span>
                            {active && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="py-4 text-center text-xs text-zinc-400">
                      No subtitle tracks detected for this stream.
                    </p>
                  )}
                </div>
              )}

              {settingsTab === 'servers' && (
                <div className="space-y-1.5">
                  <p className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Switch mirror if playback buffers
                  </p>
                  {streamData.mirrors.map((m) => {
                    const active = m.index === streamData.activeMirrorIndex;
                    return (
                      <button
                        key={m.index}
                        type="button"
                        onClick={() => {
                          setMirrorIndex(m.index);
                          setActiveMenu('none');
                        }}
                        className={`tv-focusable flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-semibold ${
                          active
                            ? 'bg-white text-black'
                            : 'bg-white/5 text-zinc-200 hover:bg-white/15'
                        }`}
                      >
                        <span>{formatServerLabel(m.label, m.index)}</span>
                        {active && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="absolute bottom-20 right-8 z-30 w-64 rounded-xl bg-[#14161F] p-3 shadow-2xl">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                Select Server
              </span>
              <button
                type="button"
                aria-label="Close server menu"
                onClick={() => setActiveMenu('none')}
                className="tv-focusable rounded p-1 text-zinc-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex flex-col gap-1.5">
              {streamData.mirrors.map((m) => {
                const active = m.index === streamData.activeMirrorIndex;
                return (
                  <button
                    key={m.index}
                    type="button"
                    autoFocus={active}
                    onClick={() => {
                      setMirrorIndex(m.index);
                      setActiveMenu('none');
                    }}
                    className={`tv-focusable flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold ${
                      active
                        ? 'bg-white text-black'
                        : 'bg-white/5 text-zinc-200 hover:bg-white/15'
                    }`}
                  >
                    <span>{formatServerLabel(m.label, m.index)}</span>
                    {active && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        )
      )}

      {/* Floating Drawer: Episodes Picker */}
      {activeMenu === 'episodes' && (
        <div className="absolute inset-y-4 right-4 z-30 flex w-80 max-w-[85vw] flex-col rounded-2xl bg-[#11131C] p-4 shadow-2xl">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-white">
              Episodes {allEpisodes.length > 0 ? `(${allEpisodes.length})` : ''}
            </h3>
            <button
              type="button"
              aria-label="Close episodes list"
              onClick={() => setActiveMenu('none')}
              className="tv-focusable rounded-full bg-white/10 p-1.5 text-zinc-300 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="no-scrollbar flex-1 space-y-2 overflow-y-auto pr-1">
            {loadingEpisodes ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-300">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Loading episodes...</span>
              </div>
            ) : allEpisodes.length === 0 ? (
              <p className="py-6 text-center text-xs text-zinc-400">
                No other episodes listed for this title.
              </p>
            ) : (
              allEpisodes.map((ep, idx) => {
                const isCurrent = idx === resolvedActiveIdx || ep.url === targetUrl;
                return (
                  <button
                    key={ep.id}
                    type="button"
                    autoFocus={isCurrent}
                    onClick={() => {
                      setActiveMenu('none');
                      if (!animeSource && episodes.length > 0 && onSelectEpisode) {
                        onSelectEpisode(idx);
                      } else {
                        onPlayEpisode?.(ep);
                      }
                    }}
                    className={`tv-focusable flex w-full items-center gap-3 rounded-lg p-2 text-left ${
                      isCurrent
                        ? 'bg-white text-black'
                        : 'bg-white/5 text-zinc-200 hover:bg-white/15'
                    }`}
                  >
                    <span
                      className={`flex h-6 w-8 shrink-0 items-center justify-center rounded text-[11px] font-bold tabular-nums ${
                        isCurrent ? 'bg-black text-white' : 'bg-white/10 text-zinc-300'
                      }`}
                    >
                      {animeSource ? extractEpNum(ep, idx) : idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-xs font-semibold">
                        <span className="truncate">{ep.episodeName || ep.dateLabel}</span>
                        {ep.filler && (
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                              isCurrent ? 'bg-black/15 text-black' : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            Filler
                          </span>
                        )}
                      </p>
                      <p
                        className={`truncate text-[11px] ${
                          isCurrent ? 'text-zinc-700' : 'text-zinc-400'
                        }`}
                      >
                        {ep.dateLabel}
                      </p>
                    </div>
                    {isCurrent && <Play className="h-3.5 w-3.5 shrink-0 fill-current" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Minimal Netflix-Style Top + Bottom Small-Icon Overlay */}
      {!loading && !error && streamData && controlsVisible && (
        <>
          <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-4 bg-gradient-to-b from-black/80 to-transparent px-6 pt-5 pb-12 sm:px-8">
            <div className="pointer-events-auto flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                aria-label="Back"
                className="tv-focusable flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white hover:bg-white hover:text-black shrink-0"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <h2 className="truncate font-display text-sm font-bold text-white sm:text-base">
                {streamData.title || targetTitle}
              </h2>
            </div>
          </header>

          <footer className="absolute inset-x-0 bottom-0 z-20 flex flex-col gap-2.5 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-6 pt-12 pb-5 sm:px-8">
            {/* Thin Seek Progress Bar (with amber Intro/Outro markers when available) */}
            <div className="flex items-center gap-3">
              <div
                ref={seekBarRef}
                role="slider"
                tabIndex={0}
                aria-label="Seek timeline — Left or Right to scrub"
                aria-valuemin={0}
                aria-valuemax={Math.floor(duration)}
                aria-valuenow={Math.floor(currentTime)}
                onPointerDown={(e) => {
                  isScrubbingRef.current = true;
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  scrubToClientX(e.clientX, e.currentTarget);
                }}
                onPointerMove={(e) => {
                  if (!isScrubbingRef.current) return;
                  scrubToClientX(e.clientX, e.currentTarget);
                }}
                onPointerUp={(e) => {
                  if (!isScrubbingRef.current) return;
                  isScrubbingRef.current = false;
                  e.currentTarget.releasePointerCapture?.(e.pointerId);
                }}
                onPointerCancel={() => {
                  isScrubbingRef.current = false;
                }}
                className="tv-focusable group relative flex h-5 flex-1 cursor-pointer touch-none items-center rounded-full px-1"
              >
                <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/25">
                  {duration > 0 && introRange && (
                    <div
                      title={`Intro: ${formatDuration(introRange.start)} – ${formatDuration(introRange.end)}`}
                      className="pointer-events-none absolute inset-y-0 z-10 bg-amber-400/75"
                      style={{
                        left: `${Math.max(0, Math.min(100, (introRange.start / duration) * 100))}%`,
                        width: `${Math.max(1, Math.min(100, ((introRange.end - introRange.start) / duration) * 100))}%`,
                      }}
                    />
                  )}
                  {duration > 0 && outroRange && (
                    <div
                      title={`Outro: ${formatDuration(outroRange.start)} – ${formatDuration(outroRange.end)}`}
                      className="pointer-events-none absolute inset-y-0 z-10 bg-amber-400/75"
                      style={{
                        left: `${Math.max(0, Math.min(100, (outroRange.start / duration) * 100))}%`,
                        width: `${Math.max(1, Math.min(100, ((outroRange.end - outroRange.start) / duration) * 100))}%`,
                      }}
                    />
                  )}
                  <div
                    className={`relative z-20 h-full rounded-full ${accentBg}`}
                    style={{
                      width: `${duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
              <span className="text-xs font-semibold text-zinc-200 tabular-nums shrink-0">
                {formatDuration(currentTime)} / {formatDuration(duration)}
              </span>
            </div>

            {/* Single Clean Small-Icon Overlay Bar */}
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => seekBy(-15)}
                  aria-label="Rewind 15 seconds"
                  title="Rewind 15s"
                  className="tv-focusable flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/25"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  ref={playBtnRef}
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="tv-focusable flex h-10 w-10 items-center justify-center rounded-full bg-white text-black hover:bg-white/90"
                >
                  {isPlaying ? (
                    <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => seekBy(15)}
                  aria-label="Forward 15 seconds"
                  title="Forward 15s"
                  className="tv-focusable flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/25"
                >
                  <RotateCw className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* Compact Icon Actions */}
              <div className="flex items-center gap-2">
                {(allEpisodes.length > (animeSource ? 0 : 1) || Boolean(streamData.showUrl)) && (
                  <button
                    type="button"
                    onClick={openEpisodesDrawer}
                    aria-label="Episode list"
                    title="Episodes"
                    className={`tv-focusable inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold ${
                      activeMenu === 'episodes'
                        ? `${accentBg} ${accentBadgeText}`
                        : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                  >
                    <ListVideo className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Episodes</span>
                  </button>
                )}

                {resolvedNextEpisode && (
                  <button
                    type="button"
                    onClick={playNextEpisode}
                    aria-label="Next Episode"
                    title="Next Episode"
                    className="tv-focusable inline-flex h-9 items-center gap-1.5 rounded-full bg-white/15 px-3 text-xs font-semibold text-white hover:bg-white/25"
                  >
                    <SkipForward className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Next Ep</span>
                  </button>
                )}

                {hasSubtitles && (
                  <button
                    type="button"
                    onClick={() => {
                      setCcEnabled((prev) => {
                        const next = !prev;
                        showHud(next ? 'Subtitles: ON' : 'Subtitles: OFF');
                        return next;
                      });
                    }}
                    aria-label={ccEnabled ? 'Turn subtitles off' : 'Turn subtitles on'}
                    title={ccEnabled ? 'Subtitles ON' : 'Subtitles OFF'}
                    className={`tv-focusable inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold ${
                      ccEnabled
                        ? `${accentBg} ${accentBadgeText}`
                        : 'bg-white/15 text-zinc-300 hover:bg-white/25'
                    }`}
                  >
                    <Captions className="h-4 w-4" aria-hidden="true" />
                    <span>{ccEnabled ? 'CC ON' : 'CC OFF'}</span>
                  </button>
                )}

                {hasDubOption && (
                  <button
                    type="button"
                    onClick={() => handleSwitchAudio(audioMode === 'dub' ? 'sub' : 'dub')}
                    aria-label="Switch audio language"
                    title="Switch between Japanese Sub and English Dub"
                    className="tv-focusable inline-flex h-9 items-center gap-1.5 rounded-full bg-white/15 px-3 text-xs font-bold text-white hover:bg-white/25"
                  >
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{audioMode === 'dub' ? 'EN DUB' : 'JP SUB'}</span>
                  </button>
                )}

                {streamData.mirrors.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setActiveMenu((m) => (m === 'servers' ? 'none' : 'servers'))
                    }
                    aria-label={showTabbedOptions ? 'Audio, Subtitles & Servers' : 'Change server'}
                    title={showTabbedOptions ? 'Options' : 'Server'}
                    className={`tv-focusable inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold ${
                      activeMenu === 'servers'
                        ? 'bg-white text-black'
                        : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className={showTabbedOptions ? 'hidden md:inline' : ''}>
                      {activeMirrorLabel}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </footer>
        </>
      )}
    </div>
  );
}
