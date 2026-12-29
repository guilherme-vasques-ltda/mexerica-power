import { getConversationBySessionId } from '@/lib/agent/db'
import { redactSignedTokens } from '@/lib/claude-code-preview/mcp-token'
import { redactTokenShapes } from '@/lib/secrets/scan'
import { privateBotOf } from '@/mexerica/bot-chat-plan/origin'
import { pendingKeyStart } from '@/mexerica/secrets/pending-key'

import type { PostDraft } from './reader'
import type { PostDraftUpdate } from './update'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

/** How often a draft moves on: each step masks the whole text again. */
const STEP_MS = 150

/**
 * The text so far, masked as the stored post will be (transcript-message-writes.ts). A word that
 * may be the start of a key waits for its end, so no part of one is ever shown.
 */
export async function maskedSoFar(raw: string, done = false): Promise<string> {
  const masked = await redactTokenShapes(redactSignedTokens(done ? raw : withoutOpenKey(raw)))

  return masked.trimStart()
}

function withoutOpenKey(raw: string): string {
  let end = pendingKeyStart(raw)

  while (end > 0 && /[!-~]/.test(raw[end - 1]!)) end -= 1
  const shown = raw.slice(0, end)

  // Holding a word back can leave a key open again, such as a block without its last line's end.
  return pendingKeyStart(shown) < end ? withoutOpenKey(shown) : shown
}

type Turn = {
  sessionId: string
  teamId: string
  userId: string
  actorUserId: string
  run: () => {
    channelIds?: string[]
    postDraft?: PostDraft
    subscribers: Iterable<{ poke: () => void }>
  }
}

/** Only the Bot's owner, in their own 1:1 chat with it, and only in the turn that chat woke. */
async function mayShow(
  { sessionId, teamId, userId, actorUserId, run }: Turn,
  channelId: string,
  chatOf: typeof getConversationBySessionId,
) {
  if (actorUserId !== userId || !run().channelIds?.includes(channelId)) return false
  const chat = await chatOf(channelId)

  return Boolean(
    chat && chat.teamId === teamId && !chat.archivedAt && privateBotOf(chat, userId) === sessionId,
  )
}

/**
 * Shows the post a Bot is writing to its owner while it writes. The draft is one value on the run,
 * replaced as it grows: never a stored message, a frame, a notification or a mirrored copy. The
 * post itself goes out exactly as before.
 */
export function livePostDraft(turn: Turn, chatOf = getConversationBySessionId) {
  let live:
    | {
        id: string
        channelId: string
        raw: string
        done?: boolean
        stepping: boolean
        behind: boolean
      }
    | undefined

  const show = (draft: PostDraft) => {
    const run = turn.run()

    run.postDraft = draft
    for (const subscriber of run.subscribers) subscriber.poke()
  }
  const close = (end: 'posted' | 'dropped') => {
    if (!live) return
    show({ id: live.id, channelId: live.channelId, text: '', end })
    live = undefined
  }
  /** Shows what there is, and once more after a pause while pieces came in the meantime. */
  const step = async (draft: NonNullable<typeof live>): Promise<void> => {
    if (draft.stepping) return
    draft.stepping = true
    draft.behind = false
    try {
      const text = await maskedSoFar(draft.raw, draft.done)

      if (live !== draft) return
      if (text) show({ id: draft.id, channelId: draft.channelId, text })
      await new Promise((resolve) => setTimeout(resolve, STEP_MS))
    } finally {
      draft.stepping = false
    }
    if (live === draft && draft.behind) await step(draft)
  }

  return {
    write({ toolCallId: id, channelId, at, text, done }: PostDraftUpdate) {
      if (at === 0) {
        // Whole but not out yet: it still goes out, so its reader keeps it until it does.
        close(live?.done ? 'posted' : 'dropped')
        // `stepping` until its reader is known to be allowed: a later piece must not show it first.
        const draft = { id, channelId, raw: text, done, stepping: true, behind: true }

        live = draft
        void mayShow(turn, channelId, chatOf)
          .catch(() => false)
          .then((may) => {
            if (live !== draft) return
            if (!may) {
              live = undefined

              return
            }
            draft.stepping = false
            void step(draft).catch(() => close('dropped'))
          })

        return
      }
      // A piece was lost on the way: the post shows whole, as without a draft.
      if (live?.id !== id || live.raw.length !== at) {
        if (live?.id === id) close('dropped')

        return
      }
      live.raw += text
      live.done = done
      live.behind = true
      void step(live).catch(() => close('dropped'))
    },
    /** The agent went on to something else: a post it had not finished never goes out. */
    leftOff() {
      if (live && !live.done) close('dropped')
    },
    tool(update: Extract<PreviewAgentUpdate, { kind: 'tool' }>) {
      if (update.toolCallId === live?.id) {
        if (update.status === 'completed') close('posted')
        else if (update.status === 'failed') close('dropped')
      } else if (update.acpCall?.started && !update.parentToolUseId) this.leftOff()
    },
    end: () => close('dropped'),
  }
}
