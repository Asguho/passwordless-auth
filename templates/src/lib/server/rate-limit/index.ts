import { error } from "@sveltejs/kit";

interface LogEntry {
  readonly timestamp: number;
}

export function createRateLimiter(maxAttempts: number, windowMs: number) {
  const store = new Map<string, LogEntry[]>();
  const cleanupInterval = setInterval(cleanUp, windowMs);
  cleanupInterval.unref();

  function check(identifier: string) {
    const now = Date.now();
    const windowStart = now - windowMs;
    let logs = store.get(identifier) ?? [];
    logs = logs.filter((log) => log.timestamp > windowStart);

    if (logs.length >= maxAttempts) {
      error(429, "Too Many Requests");
    }
    logs.push({ timestamp: now });
    store.set(identifier, logs);
  }

  function cleanUp() {
    const windowStart = Date.now() - windowMs;

    for (const [key, logs] of store.entries()) {
      const filtered = logs.filter((log) => log.timestamp > windowStart);
      if (filtered.length === 0) {
        store.delete(key);
      } else {
        store.set(key, filtered);
      }
    }
  }

  return { check };
}
