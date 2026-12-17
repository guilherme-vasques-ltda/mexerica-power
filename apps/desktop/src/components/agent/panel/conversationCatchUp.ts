import { wakeupTailLeavesHole } from '../../../lib/runtimeWakeup.ts'

/**
 * Until a runtime is attached, the backend has nothing to report: a turn this tab is starting
 * creates the session itself, and its first runtime frame attaches the tab. Probing earlier
 * reads "disconnected" ("Connection lost"). Mexerica (MEP-796): a first message held for its
 * computer waits outside the transcript, so its stored tab stays empty until the server runs
 * it, and must catch up then.
 */
export function probesBeforeAttach(tab: {
  attached?: boolean
  stored?: boolean
  streaming: boolean
  messageCount: number
}): boolean {
  if (tab.attached || (tab.stored === true && !tab.streaming)) return true

  return tab.messageCount > 0 && !tab.streaming
}

/** Transcript ownership is transport bookkeeping, independent of runtime activity.
 * During a fresh retry the runtime is idle and no backend run exists yet. */
export function shouldDeferTranscriptCatchUp(
  tab: { streaming: boolean; streamId: string | null },
  activeRun: { streamId: string } | null | undefined,
): boolean {
  return (
    tab.streaming && Boolean(tab.streamId) && (!activeRun || activeRun.streamId === tab.streamId)
  )
}

/**
 * An idle tab takes the stored transcript. It is now the record of the turns it
 * holds, the failed one's own line included, so a live stream's error is gone.
 * The catch-up calls this only when the stored transcript changed: it holds the
 * failed turn or a later one. A failure that never reached it (a connection lost
 * before the backend recorded anything) leaves it unchanged, and the error stays.
 */
export function adoptStoredTranscript<T extends { error: string | null }, M>(
  tab: T,
  stored: { messages: M; historyBaseIndex: number },
): T & { messages: M; historyBaseIndex: number } {
  return { ...tab, ...stored, error: null }
}

type CatchUpTab = {
  streaming: boolean
  historyBaseIndex?: number
  messages: readonly unknown[]
}

/** A history response must not resurrect a failed attempt after reset-partial,
 * or overwrite frames/messages that arrived while the request was in flight. */
export async function fetchWakeupTranscriptTail<
  T extends CatchUpTab,
  D extends { messagesFirstIndex?: number },
>(
  readTab: () => T | undefined,
  load: (tail: number) => Promise<D>,
  tail: number,
  fullTail: number,
): Promise<{ detail: D; latest: T } | null> {
  const source = readTab()

  if (!source || source.streaming) return null
  const stillCurrent = () => {
    const latest = readTab()

    return latest && !latest.streaming && latest.messages === source.messages ? latest : null
  }
  let detail = await load(tail)
  let latest = stillCurrent()

  if (!latest) return null
  if (
    wakeupTailLeavesHole(
      detail.messagesFirstIndex ?? 0,
      latest.historyBaseIndex,
      latest.messages.length,
    )
  ) {
    detail = await load(fullTail)
    latest = stillCurrent()
    if (!latest) return null
  }

  return { detail, latest }
}
