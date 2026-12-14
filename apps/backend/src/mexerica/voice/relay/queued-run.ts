import { hasPendingUserMessage } from '@/lib/agent/pending-messages'
import { activeRunForSession } from '@/lib/agent/run-admission'

const QUEUE_POLL_MS = 500
/** How long the run that took a queued message may take to show, once the message left the queue. */
const QUEUE_START_MS = 30_000

export type QueuedRunOptions = {
  userId: string
  sessionId: string
  messageId: string
  /** Whether the conversation holds the message, by its id, before the answer this run stored. */
  taken: (runId: string) => Promise<boolean>
  /** Whether the call ended: nothing of it keeps waiting. */
  over?: () => boolean
  pollMs?: number
  startMs?: number
  queued?: typeof hasPendingUserMessage
  running?: (
    userId: string,
    sessionId: string,
  ) => Promise<{ streamId: string; actorUserId?: string } | null>
}

/**
 * The run that took a message queued behind a busy turn, once that run is over: a turn that
 * started after the message was sent, for the person who sent it. Null for the turn that was
 * already running, whose answer is to what came before, and for a turn someone else started;
 * null too when the call ended first, when no run showed, or when the conversation does not hold
 * the message by its id before that run's answer. The answer is never guessed.
 */
export async function queuedRun(options: QueuedRunOptions): Promise<string | null> {
  const { userId, sessionId, messageId, over } = options
  const queued = options.queued ?? hasPendingUserMessage
  const running = options.running ?? activeRunForSession
  const pause = () => new Promise((resolve) => setTimeout(resolve, options.pollMs ?? QUEUE_POLL_MS))
  const current = () => running(userId, sessionId)
  const busy = (await current())?.streamId

  while (await queued(userId, sessionId, messageId)) {
    if (over?.()) return null
    await pause()
  }
  const deadline = Date.now() + (options.startMs ?? QUEUE_START_MS)
  let run = await current()

  while (run === null && Date.now() < deadline && !over?.()) {
    await pause()
    run = await current()
  }
  if (!run || run.streamId === busy || (run.actorUserId ?? userId) !== userId) return null
  const mine = run.streamId

  while ((await current())?.streamId === mine) {
    if (over?.()) return null
    await pause()
  }

  return !over?.() && (await options.taken(mine)) ? mine : null
}
