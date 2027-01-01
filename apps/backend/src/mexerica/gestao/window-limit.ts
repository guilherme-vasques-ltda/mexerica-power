// A fixed-window counter per key, kept in memory. Windows that are over are dropped as it goes, so
// the map never grows with keys that stopped asking.
export class WindowLimit {
  private windows = new Map<string, { start: number; count: number }>()

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Counts one request; true when it is past the limit. */
  hit(key: string, now: number): boolean {
    for (const [seen, window] of this.windows) {
      if (now - window.start < this.windowMs) break
      this.windows.delete(seen)
    }
    const window = this.windows.get(key)

    if (!window || now - window.start >= this.windowMs) {
      this.windows.delete(key)
      this.windows.set(key, { start: now, count: 1 })

      return this.max < 1
    }
    window.count += 1

    return window.count > this.max
  }

  get size() {
    return this.windows.size
  }
}

type Limits = {
  perMinute?: number
  searchesPer10Minutes?: number
  browsesPer10Minutes?: number
  readsPer10Minutes?: number
}

/** How much one operator may ask of this server. */
export const windowLimits = (limits: Limits) => ({
  general: new WindowLimit(limits.perMinute ?? 120, 60_000),
  searches: new WindowLimit(limits.searchesPer10Minutes ?? 30, 10 * 60_000),
  browses: new WindowLimit(limits.browsesPer10Minutes ?? 60, 10 * 60_000),
  refreshes: new WindowLimit(60, 10 * 60_000),
  reads: new WindowLimit(limits.readsPer10Minutes ?? 120, 10 * 60_000),
  ticketWrites: new WindowLimit(60, 10 * 60_000),
})
