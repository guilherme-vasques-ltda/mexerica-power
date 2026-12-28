// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/** Runs `poll` on an interval, but not while the window is hidden: coming back runs it at once. */
export function pollWhileVisible(poll: () => void, intervalMs: number): () => void {
  const pollIfVisible = () => {
    if (document.visibilityState !== 'hidden') poll()
  }
  const timer = setInterval(pollIfVisible, intervalMs)

  document.addEventListener('visibilitychange', pollIfVisible)

  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', pollIfVisible)
  }
}
