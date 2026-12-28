/** Runs `sweep` 30 seconds after start and every five minutes; a failed run waits for the next. */
export function startDepartureSweep(sweep: () => Promise<unknown>) {
  const tick = () => void sweep().catch(() => undefined)

  setTimeout(tick, 30_000).unref()
  setInterval(tick, 5 * 60_000).unref()
}
