import { hasPendingUserMessage } from '@/lib/agent/pending-messages'
import { logError } from '@/lib/observability'

const POLL_MS = 500
/** While a turn runs, the conversation is read again only this many polls apart. */
const READ_EVERY = 6
/** How long a message that left the queue may take to show in the conversation. */
const START_MS = 30_000

export type FollowOptions = {
  userId: string
  sessionId: string
  messageId: string
  /** Whether a turn runs in the conversation, or waits for an answer, on any server. */
  busy: () => Promise<boolean>
  history: () => Promise<{ messageId: string; role: string }[]>
  /** Whether the call ended: nothing of it keeps waiting, and the work itself goes on. */
  over?: () => boolean
  pollMs?: number
  startMs?: number
  queued?: typeof hasPendingUserMessage
}

/**
 * Waits for the turn of a message this call sent to be over, and answers its id: the message left
 * the queue, is in the conversation, and either nothing runs there any more or a later message was
 * taken, since each request said gets a turn of its own. Null when the call ended first or the
 * message never showed; the answer is never guessed.
 */
export async function followed(options: FollowOptions): Promise<string | null> {
  const { userId, sessionId, messageId, over } = options
  const queued = options.queued ?? hasPendingUserMessage
  const pause = () => Bun.sleep(options.pollMs ?? POLL_MS)

  try {
    let until: number | undefined
    let polls = 0

    while (!over?.()) {
      if (await queued(userId, sessionId, messageId)) until = undefined
      else {
        const busy = await options.busy()

        until ??= Date.now() + (options.startMs ?? START_MS)
        if (!busy || polls++ % READ_EVERY === 0) {
          const messages = await options.history()
          const at = messages.findIndex((message) => message.messageId === messageId)

          if (at >= 0 && (!busy || messages.slice(at + 1).some(({ role }) => role === 'user')))
            return messageId
          if (at < 0 && !busy && Date.now() > until) return null
        }
      }
      await pause()
    }
  } catch (error) {
    logError('mexerica.voice.relay.follow_failed', error, { session_id: sessionId })
  }

  return null
}
