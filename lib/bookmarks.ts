/** Document bookmarks, kept in this browser only (localStorage). */
const KEY = "sg-bookmarks";

export function parseBookmarks(raw: string | null): string[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export const toggleBookmark = (list: string[], id: string) =>
  list.includes(id) ? list.filter((v) => v !== id) : [...list, id];

const listeners = new Set<() => void>();

export function subscribeBookmarks(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function isBookmarked(id: string) {
  try {
    return parseBookmarks(localStorage.getItem(KEY)).includes(id);
  } catch {
    return false;
  }
}

/** Returns false when the browser refuses to save. */
export function saveBookmarkToggle(id: string): boolean {
  try {
    const next = toggleBookmark(parseBookmarks(localStorage.getItem(KEY)), id);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    return false;
  }
  listeners.forEach((notify) => notify());
  return true;
}
