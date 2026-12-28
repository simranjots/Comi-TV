export interface MangaCardItem {
  id: string;
  title: string;
  url: string;
  image: string;
  type?: string;
  status?: string;
  year?: string;
  authors?: string[];
  genres?: string[];
  official?: boolean;
  hasAnime?: boolean;
}

export interface MangaChapterItem {
  id: string;
  title: string;
  number: number | null;
  date?: string;
  url: string;
}

export interface MangaRelatedItem {
  title: string;
  url: string;
}

export interface MangaSeriesDetail {
  title: string;
  url: string;
  cover: string;
  synopsis?: string;
  authors?: string[];
  type?: string;
  status?: string;
  year?: string;
  genres?: string[];
  official?: boolean;
  hasAnime?: boolean;
  related: MangaRelatedItem[];
  chapters: MangaChapterItem[];
}

export interface MangaProgressRecord {
  seriesUrl: string;
  title: string;
  cover: string;
  type?: string;
  chapterUrl: string;
  chapterTitle: string;
  chapterNumber: number | null;
  pageIdx: number;
  totalPages: number;
  scrollRatio?: number;
  updatedAt: number;
}

export interface MangaBookmarkItem {
  url: string;
  title: string;
  image: string;
  type?: string;
  status?: string;
  year?: string;
  lastKnownLatest?: string;
  addedAt: number;
}

export type MangaLayoutMode = 'single' | 'spread' | 'webtoon';
export type MangaDirection = 'ltr' | 'rtl';
export type MangaWebtoonWidth = 'compact' | 'comfort' | 'full';

export interface MangaSeriesPrefs {
  layout?: MangaLayoutMode;
  direction?: MangaDirection;
  width?: MangaWebtoonWidth;
}

const PROGRESS_KEY = 'comi_manga_progress_v2';
const READ_KEY = 'comi_manga_read_chapters_v1';
const BOOKMARKS_KEY = 'comi_manga_bookmarks_v1';
const PREFS_KEY = 'comi_manga_prefs_v1';
const CHANGE_EVENT = 'comi:manga-store-changed';

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // ignore storage quota errors
  }
}

export function subscribeMangaStore(callback: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(CHANGE_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

// --- Reading Progress ---
export function getAllMangaProgress(): MangaProgressRecord[] {
  const map = safeReadJson<Record<string, MangaProgressRecord>>(PROGRESS_KEY, {});
  return Object.values(map).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function getMangaProgress(seriesUrl: string): MangaProgressRecord | null {
  const map = safeReadJson<Record<string, MangaProgressRecord>>(PROGRESS_KEY, {});
  return map[seriesUrl] || null;
}

export function saveMangaProgress(record: MangaProgressRecord): void {
  const map = safeReadJson<Record<string, MangaProgressRecord>>(PROGRESS_KEY, {});
  map[record.seriesUrl] = record;
  // Also auto-mark this chapter as started/read
  const readMap = safeReadJson<Record<string, string[]>>(READ_KEY, {});
  const list = new Set(readMap[record.seriesUrl] || []);
  list.add(record.chapterUrl);
  readMap[record.seriesUrl] = Array.from(list);
  try {
    localStorage.setItem(READ_KEY, JSON.stringify(readMap));
  } catch {
    // ignore
  }
  safeWriteJson(PROGRESS_KEY, map);
}

export function removeMangaProgress(seriesUrl: string): void {
  const map = safeReadJson<Record<string, MangaProgressRecord>>(PROGRESS_KEY, {});
  delete map[seriesUrl];
  safeWriteJson(PROGRESS_KEY, map);
}

// --- Read Chapters ---
export function getReadChapters(seriesUrl: string): Set<string> {
  const map = safeReadJson<Record<string, string[]>>(READ_KEY, {});
  return new Set(map[seriesUrl] || []);
}

export function toggleChapterRead(seriesUrl: string, chapterUrl: string, markRead: boolean): void {
  const map = safeReadJson<Record<string, string[]>>(READ_KEY, {});
  const set = new Set(map[seriesUrl] || []);
  if (markRead) set.add(chapterUrl);
  else set.delete(chapterUrl);
  map[seriesUrl] = Array.from(set);
  safeWriteJson(READ_KEY, map);
}

// --- Bookmarks / Reading List ---
export function getMangaBookmarks(): MangaBookmarkItem[] {
  const map = safeReadJson<Record<string, MangaBookmarkItem>>(BOOKMARKS_KEY, {});
  return Object.values(map).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}

export function isMangaBookmarked(seriesUrl: string): boolean {
  const map = safeReadJson<Record<string, MangaBookmarkItem>>(BOOKMARKS_KEY, {});
  return Boolean(map[seriesUrl]);
}

export function toggleMangaBookmark(item: Omit<MangaBookmarkItem, 'addedAt'>): boolean {
  const map = safeReadJson<Record<string, MangaBookmarkItem>>(BOOKMARKS_KEY, {});
  if (map[item.url]) {
    delete map[item.url];
    safeWriteJson(BOOKMARKS_KEY, map);
    return false;
  }
  map[item.url] = { ...item, addedAt: Date.now() };
  safeWriteJson(BOOKMARKS_KEY, map);
  return true;
}

export function markBookmarkLatestSeen(seriesUrl: string, latestChapterTitle: string): void {
  const map = safeReadJson<Record<string, MangaBookmarkItem>>(BOOKMARKS_KEY, {});
  if (!map[seriesUrl] || map[seriesUrl].lastKnownLatest === latestChapterTitle) return;
  map[seriesUrl] = { ...map[seriesUrl], lastKnownLatest: latestChapterTitle };
  safeWriteJson(BOOKMARKS_KEY, map);
}

// --- Full Library Backup & Restore (Mihon / Tachimanga style) ---
export interface MangaLibraryBackup {
  version: 1;
  exportedAt: string;
  progress: Record<string, MangaProgressRecord>;
  readChapters: Record<string, string[]>;
  bookmarks: Record<string, MangaBookmarkItem>;
  prefs: Record<string, MangaSeriesPrefs>;
}

export function exportMangaLibraryJson(): string {
  const backup: MangaLibraryBackup = {
    version: 1,
    exportedAt: new Date().toISOString(),
    progress: safeReadJson<Record<string, MangaProgressRecord>>(PROGRESS_KEY, {}),
    readChapters: safeReadJson<Record<string, string[]>>(READ_KEY, {}),
    bookmarks: safeReadJson<Record<string, MangaBookmarkItem>>(BOOKMARKS_KEY, {}),
    prefs: safeReadJson<Record<string, MangaSeriesPrefs>>(PREFS_KEY, {}),
  };
  return JSON.stringify(backup, null, 2);
}

export function importMangaLibraryJson(raw: string): {
  bookmarks: number;
  progress: number;
  readSeries: number;
} {
  const parsed = JSON.parse(raw) as Partial<MangaLibraryBackup>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup JSON file.');
  }
  const curProg = safeReadJson<Record<string, MangaProgressRecord>>(PROGRESS_KEY, {});
  const curRead = safeReadJson<Record<string, string[]>>(READ_KEY, {});
  const curBook = safeReadJson<Record<string, MangaBookmarkItem>>(BOOKMARKS_KEY, {});
  const curPref = safeReadJson<Record<string, MangaSeriesPrefs>>(PREFS_KEY, {});

  const nextProg = { ...curProg, ...(parsed.progress || {}) };
  const nextBook = { ...curBook, ...(parsed.bookmarks || {}) };
  const nextPref = { ...curPref, ...(parsed.prefs || {}) };
  const nextRead: Record<string, string[]> = { ...curRead };
  if (parsed.readChapters && typeof parsed.readChapters === 'object') {
    for (const [k, v] of Object.entries(parsed.readChapters)) {
      if (!Array.isArray(v)) continue;
      nextRead[k] = Array.from(new Set([...(nextRead[k] || []), ...v]));
    }
  }

  localStorage.setItem(PROGRESS_KEY, JSON.stringify(nextProg));
  localStorage.setItem(READ_KEY, JSON.stringify(nextRead));
  localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(nextBook));
  localStorage.setItem(PREFS_KEY, JSON.stringify(nextPref));
  window.dispatchEvent(new Event(CHANGE_EVENT));

  return {
    bookmarks: Object.keys(parsed.bookmarks || {}).length,
    progress: Object.keys(parsed.progress || {}).length,
    readSeries: Object.keys(parsed.readChapters || {}).length,
  };
}

// --- Per-Series Reader Preferences ---
export function getMangaSeriesPrefs(seriesUrl: string): MangaSeriesPrefs {
  const map = safeReadJson<Record<string, MangaSeriesPrefs>>(PREFS_KEY, {});
  return map[seriesUrl] || {};
}

export function saveMangaSeriesPrefs(seriesUrl: string, patch: Partial<MangaSeriesPrefs>): void {
  const map = safeReadJson<Record<string, MangaSeriesPrefs>>(PREFS_KEY, {});
  map[seriesUrl] = { ...(map[seriesUrl] || {}), ...patch };
  safeWriteJson(PREFS_KEY, map);
}
