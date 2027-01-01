// The streams an app keeps open for as long as it runs (MEP-2656). They never end on their own, so a
// server that stops closes them a few at a time: cut together, every app would come back at once.
import { logError } from '@/lib/observability'

const open = new Set<() => void>()

/** Keeps `close` until the returned release, called when the stream ends by itself. */
export function holdStream(close: () => void): () => void {
  open.add(close)

  return () => {
    open.delete(close)
  }
}

export const heldStreamCount = () => open.size

/** Closes what is open now, spread evenly over `spreadMs`; resolves once the last is closed. */
export async function closeStreamsForRestart(spreadMs: number): Promise<void> {
  const closing = [...open]

  await Promise.all(
    closing.map(async (close, i) => {
      await new Promise((resolve) => setTimeout(resolve, (spreadMs * i) / closing.length))
      if (!open.delete(close)) return
      try {
        close()
      } catch (error) {
        logError('mexerica.calm_shutdown.stream_close_failed', error)
      }
    }),
  )
}
