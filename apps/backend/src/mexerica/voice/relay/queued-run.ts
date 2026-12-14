import { hasPendingUserMessage } from '@/lib/agent/pending-messages'
import { activeRunForSession } from '@/lib/agent/run-admission'

const QUEUE_POLL_MS = 500
/** How long the run that took a queued message may take to show, once the message left the queue. */
const QUEUE_START_MS = 30_000

export type QueuedRunOptions = {
  userId: string
  sessionId: string
  messageId: string
  /** Whether the conversation now holds the message, by its id. */
  taken: () => Promise<boolean>
  /** Whether the call ended: nothing of it keeps waiting. */
  over?: () => boolean
  pollMs?: number
  startMs?: number
  queued?: typeof hasPendingUserMessage
  running?: (userId: string, sessionId: string) => Promise<{ streamId: string } | null>
}

/**
 * The run that took a message queued behind a busy turn, once that run is over: the turn that was
 * running when the message left the queue, or the one the queue started for it. Null when the call
 * ended first, when no run showed, or when the conversation does not hold the message by its id:
 * the answer is never guessed from where a message sits.
 */
export async function queuedRun(options: QueuedRunOptions): Promise<string | null> {
  const { userId, sessionId, messageId, over } = options
  const queued = options.queued ?? hasPendingUserMessage
  const running = options.running ?? activeRunForSession
  const pause = () => new Promise((resolve) => setTimeout(resolve, options.pollMs ?? QUEUE_POLL_MS))
  const current = async () => (await running(userId, sessionId))?.streamId ?? null

  while (await queued(userId, sessionId, messageId)) {
    if (over?.()) return null
    await pause()
  }
  const deadline = Date.now() + (options.startMs ?? QUEUE_START_MS)
  let run = await current()

  // The busy turn took it at a step, or the queue starts a turn for it: that one is not the busy one.
  while (run === null && Date.now() < deadline && !over?.()) {
    await pause()
    run = await current()
  }
  if (run === null) return null
  const mine = run

  while ((await current()) === mine) {
    if (over?.()) return null
    await pause()
  }

  return !over?.() && (await options.taken()) ? mine : null
}
