// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../../i18n/index.ts'
import { runtimeStateOf } from '../../../lib/agentRuntimeStates.ts'
import { wakeupTailLeavesHole } from '../../../lib/runtimeWakeup.ts'
import { pollChat } from '../../../mexerica/chat-relist/chatPace.ts'

import type { Message, Tab } from './model.ts'

const polling = new Set<string>()

export function singleConversationRead(
  key: string,
  isCurrent: () => boolean,
  read: (manual: boolean) => Promise<void>,
) {
  let pending: Promise<void> | undefined

  return (manual = false) => {
    if (!isCurrent()) return Promise.resolve()
    if (pending) return pending
    if (polling.has(key)) return Promise.resolve()
    polling.add(key)
    pending = read(manual).finally(() => {
      polling.delete(key)
      pending = undefined
    })

    return pending
  }
}

const WAKEUP_POLL_MS = 4_000
const FOLLOW_UP_MS = 400
const LAST_FOLLOW_UP_MS = 1_600
const FOLLOW_UP_READS_MS = [FOLLOW_UP_MS, 800, LAST_FOLLOW_UP_MS]

type FollowedTab = Pick<Tab, 'streaming' | 'queued' | 'queueHeld' | 'messages'>

const holdsQueued = (tab: FollowedTab) =>
  !tab.queueHeld && Boolean(tab.queued?.some((item) => !item.failed))

/**
 * Reads the conversation now, on the regular poll and shortly after it changes, until the
 * returned function runs. The server announces a queued message just before the runtime takes
 * it, so a read made on the announcement still finds no run to join: one more follows every
 * change, and two later ones while a turn is expected.
 */
export function scheduleReads(
  { teamId, sessionId }: { teamId: string; sessionId: string },
  read: () => Promise<void>,
  readTab: () => FollowedTab | undefined,
) {
  let timer: number | undefined
  let latest = 0
  let step = 0
  let reading = false
  const idleTab = () => {
    const tab = readTab()

    return tab?.streaming ? undefined : tab
  }
  const readIn = (wait: number) => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void readAndFollow(), wait)
  }

  async function readAndFollow() {
    timer = undefined
    if (!idleTab()) return
    reading = true
    await read()
    reading = false
    const tab = idleTab()
    const wait = FOLLOW_UP_READS_MS[step]

    if (!tab || !wait) return
    if (step > 0 && !holdsQueued(tab) && tab.messages.at(-1)?.role !== 'user') return
    step += 1
    latest = Date.now() + LAST_FOLLOW_UP_MS
    readIn(wait)
  }

  const stopChanges = window.api.onAgentChanges((change) => {
    if (change.sessionId !== sessionId || !idleTab()) return
    // The read under way may have missed this change: the follow-ups start over after it.
    step = 0
    if (reading) return
    if (timer === undefined) return void readAndFollow()
    // A burst shares one read, and `latest` keeps a steady stream from postponing it forever.
    step = 1
    readIn(Math.min(FOLLOW_UP_MS, Math.max(0, latest - Date.now())))
  })
  const opened = idleTab()

  void (opened && holdsQueued(opened) ? readAndFollow() : read())
  const stopPoll = pollChat({ teamId, sessionId }, () => void read(), WAKEUP_POLL_MS, {
    // Only a chat at rest hears of all that its read would show.
    busy: () => {
      const tab = idleTab()

      const now = runtimeStateOf(sessionId)

      return !tab || holdsQueued(tab) || now?.state === 'active' || Boolean(now?.requestPending)
    },
  })

  return () => {
    stopPoll()
    window.clearTimeout(timer)
    stopChanges()
  }
}

export const unconfirmedChatNotice = () => t('Could not confirm what happened to this message.')

export function hasStoredReply(local: Message[], stored: Message[]): boolean {
  const prompt = local.findLast((message) => message.role === 'user')
  const index = prompt ? stored.findIndex((message) => message.id === prompt.id) : -1

  return (
    !prompt ||
    (index >= 0 && stored[index + 1]?.role === 'assistant' && stored[index + 1]!.parts.length > 0)
  )
}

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
 * During a retry there may be no run yet. While an approval continuation connects,
 * the server may still report the run whose question was just answered. */
export function shouldDeferTranscriptCatchUp(
  tab: Pick<Tab, 'streaming' | 'streamId' | 'connected'>,
  activeRun: { streamId: string } | null | undefined,
): boolean {
  return (
    tab.streaming &&
    Boolean(tab.streamId) &&
    (!tab.connected || !activeRun || activeRun.streamId === tab.streamId)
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
