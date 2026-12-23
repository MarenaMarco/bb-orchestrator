export const PAUSE_FIRST_MS = 15 * 60_000;
/** GitHub's own limit window is an hour. */
export const PAUSE_MAX_MS = 60 * 60_000;

export interface GhPause {
  until(): number | null;
  active(): boolean;
  trip(message?: string): number;
  ok(): void;
  words(): string | null;
}

export function createGhPause(opts: { now: () => number; log?: (m: string) => void }): GhPause {
  const now = opts.now;
  let pausedUntil: number | null = null;
  let length = 0;
  let refusals = 0;

  const until = (): number | null => {
    if (pausedUntil !== null && now() >= pausedUntil) {
      pausedUntil = null;
      length = 0;
      opts.log?.("pr feedback: GitHub's limit pause ended; its reads resume");
    }
    return pausedUntil;
  };

  return {
    until,
    active: () => until() !== null,
    trip: (message) => {
      const t = now();
      if (pausedUntil !== null) return pausedUntil; // one pause, not an extension per caller
      refusals = Math.min(4, refusals + 1);
      const retryAfter = Number(/retry-after:\s*(\d+)/i.exec(message ?? "")?.[1]) * 1000;
      const resetIn = Number(/x-ratelimit-reset:\s*(\d+)/i.exec(message ?? "")?.[1]) * 1000 - t;
      const evidence = Math.max(retryAfter || 0, resetIn || 0);
      length = Math.min(PAUSE_MAX_MS, evidence > 0 ? evidence : PAUSE_FIRST_MS * 2 ** (refusals - 1));
      pausedUntil = t + length;
      opts.log?.(`pr feedback: GitHub's rate limit refused a read; its reads are paused for ${Math.round(length / 60_000)} min`);
      return pausedUntil;
    },
    ok: () => {
      refusals = 0;
    },
    words: () => {
      const u = until();
      return u === null ? null : `${Math.round(length / 60_000)} min`;
    },
  };
}
