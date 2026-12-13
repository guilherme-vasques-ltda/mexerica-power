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
