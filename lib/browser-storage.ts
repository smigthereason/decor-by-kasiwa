/** Browser persistence is optional; the in-memory shopping session still works. */
export function readBrowserArray<T>(key: string): T[] | undefined {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return undefined;
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value as T[] : undefined;
  } catch {
    return undefined;
  }
}

export function writeBrowserArray<T>(key: string, value: T[]): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // SecurityError (privacy settings) or QuotaExceededError must not crash React.
    return false;
  }
}
