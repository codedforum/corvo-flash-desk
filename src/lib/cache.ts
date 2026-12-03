import "server-only";

export type CacheStatus = "HIT" | "MISS" | "STALE";

export interface CacheMetadata {
  status: CacheStatus;
  ageMs: number;
  ttlMs: number;
  updatedAt: string;
}

interface CacheEntry<T> {
  value: T;
  createdAt: number;
  ttlMs: number;
}

const MAX_CACHE_ENTRIES = 500;

class ServerTtlCache {
  private readonly store = new Map<string, CacheEntry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();

  get<T>(key: string): { entry: CacheEntry<T>; ageMs: number; isFresh: boolean } | null {
    const raw = this.store.get(key);
    if (!raw) return null;
    const ageMs = Date.now() - raw.createdAt;
    return {
      entry: raw as CacheEntry<T>,
      ageMs,
      isFresh: ageMs <= raw.ttlMs,
    };
  }

  set<T>(key: string, value: T, ttlMs: number): void {
    if (this.store.size >= MAX_CACHE_ENTRIES && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      createdAt: Date.now(),
      ttlMs,
    });
  }

  async getOrFetch<T>(
    key: string,
    ttlMs: number,
    fetcher: () => Promise<T>,
    options?: { allowStaleOnError?: boolean; forceRefresh?: boolean }
  ): Promise<{ data: T; cache: CacheMetadata }> {
    const existing = this.get<T>(key);

    if (existing && existing.isFresh && !options?.forceRefresh) {
      return {
        data: existing.entry.value,
        cache: {
          status: "HIT",
          ageMs: existing.ageMs,
          ttlMs: existing.entry.ttlMs,
          updatedAt: new Date(existing.entry.createdAt).toISOString(),
        },
      };
    }

    const pending = this.inflight.get(key) as Promise<T> | undefined;
    if (pending) {
      try {
        const value = await pending;
        const fresh = this.get<T>(key);
        return {
          data: value,
          cache: {
            status: existing ? "HIT" : "MISS",
            ageMs: fresh ? fresh.ageMs : 0,
            ttlMs,
            updatedAt: new Date(fresh ? fresh.entry.createdAt : Date.now()).toISOString(),
          },
        };
      } catch (err) {
        if (existing && options?.allowStaleOnError !== false) {
          return {
            data: existing.entry.value,
            cache: {
              status: "STALE",
              ageMs: existing.ageMs,
              ttlMs: existing.entry.ttlMs,
              updatedAt: new Date(existing.entry.createdAt).toISOString(),
            },
          };
        }
        throw err;
      }
    }

    const fetchPromise = fetcher()
      .then((value) => {
        this.set(key, value, ttlMs);
        return value;
      })
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, fetchPromise);

    try {
      const value = await fetchPromise;
      const nowEntry = this.get<T>(key);
      return {
        data: value,
        cache: {
          status: "MISS",
          ageMs: nowEntry ? nowEntry.ageMs : 0,
          ttlMs,
          updatedAt: new Date(nowEntry ? nowEntry.entry.createdAt : Date.now()).toISOString(),
        },
      };
    } catch (err) {
      if (existing && options?.allowStaleOnError !== false) {
        return {
          data: existing.entry.value,
          cache: {
            status: "STALE",
            ageMs: existing.ageMs,
            ttlMs: existing.entry.ttlMs,
            updatedAt: new Date(existing.entry.createdAt).toISOString(),
          },
        };
      }
      throw err;
    }
  }

  stats(): { entries: number; inflight: number } {
    return {
      entries: this.store.size,
      inflight: this.inflight.size,
    };
  }
}

const globalForCache = globalThis as unknown as { __cgTerminalCache?: ServerTtlCache };

export const serverCache =
  globalForCache.__cgTerminalCache ?? (globalForCache.__cgTerminalCache = new ServerTtlCache());
