import { mexericaLiveReplyEnabled } from '@/config/mexerica-live-reply'
import { getConversationBySessionId } from '@/lib/agent/db'
import { getTeamMembership } from '@/lib/identity'
import { privateBotOf } from '@/mexerica/bot-chat-plan/origin'

import { maskedSoFar } from './mask'

import type { PostDraft } from './reader'
import type { PostDraftUpdate } from './update'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

/** How often a draft moves on: each step masks the whole text again. */
const STEP_MS = 150
/** How often a draft that keeps growing asks again whether its owner may still see it. */
const CHECK_MS = 2_000

type Turn = {
  sessionId: string
  teamId: string
  userId: string
  actorUserId: string
  run: () => {
    channelIds?: string[]
    postDrafts?: Map<string, PostDraft>
    subscribers: Iterable<{ poke: () => void }>
  }
}
type Live = {
  id: string
  channelId: string
  raw: string
  done?: true
  stepping: boolean
  behind: boolean
  checkedAt: number
}
const reads = { chatOf: getConversationBySessionId, membershipOf: getTeamMembership }

/** Only the Bot's owner, in their own 1:1 chat with it, and only in the turn that chat woke. */
async function mayShow(
  { sessionId, teamId, userId, actorUserId, run }: Turn,
  channelId: string,
  { chatOf, membershipOf }: typeof reads,
) {
  if (!mexericaLiveReplyEnabled() || actorUserId !== userId) return false
  if (!run().channelIds?.includes(channelId)) return false
  const [chat, member] = await Promise.all([chatOf(channelId), membershipOf(userId, teamId)])

  return Boolean(
    member &&
    chat &&
    chat.teamId === teamId &&
    !chat.archivedAt &&
    privateBotOf(chat, userId) === sessionId,
  )
}

/**
 * Shows the posts a Bot is writing to its owner while it writes them. A draft is one value on the
 * run, replaced as it grows: never a stored message, a frame, a notification or a mirrored copy.
 * The post itself goes out exactly as before. With no reader that asked, nothing is masked or read.
 */
export function livePostDraft(turn: Turn, read = reads) {
  const live = new Map<string, Live>()

  const show = (draft: PostDraft) => {
    const run = turn.run()

    run.postDrafts?.set(draft.id, draft)
    for (const subscriber of run.subscribers) subscriber.poke()
  }
  const close = ({ id, channelId }: Live, end: 'posted' | 'dropped') => {
    live.delete(id)
    if (turn.run().postDrafts?.has(id)) show({ id, channelId, text: '', end })
  }
  const grow = async (draft: Live) => {
    const { id, channelId } = draft

    if (Date.now() - draft.checkedAt > CHECK_MS) {
      if (!(await mayShow(turn, channelId, read))) return close(draft, 'dropped')
      draft.checkedAt = Date.now()
    }
    const { raw, done } = draft
    const text = await maskedSoFar(raw, done)

    if (text && live.get(id) === draft) show({ id, channelId, text, ...(done && { whole: done }) })
  }
  /** Shows what there is, and once more after a pause while pieces came in the meantime. */
  const step = async (draft: Live): Promise<void> => {
    draft.behind = true
    if (draft.stepping) return
    draft.stepping = true
    try {
      while (draft.behind && live.get(draft.id) === draft) {
        // With no reader yet it stays behind, so one that comes late has it, whole or not.
        draft.behind = !turn.run().postDrafts
        if (!draft.behind) await grow(draft)
        await new Promise((resolve) => setTimeout(resolve, STEP_MS))
      }
    } catch {
      close(draft, 'dropped')
    } finally {
      draft.stepping = false
    }
  }
  /** The agent went on to something else: a post it had not finished never goes out. */
  const leftOff = () => {
    for (const draft of [...live.values()]) if (!draft.done) close(draft, 'dropped')
  }

  return {
    write({ toolCallId: id, channelId, at, text, done }: PostDraftUpdate) {
      let draft = live.get(id)

      if (at === 0) {
        leftOff()
        draft = { id, channelId, raw: '', stepping: false, behind: false, checkedAt: 0 }
        live.set(id, draft)
      }
      if (!draft) return
      // A piece was lost on the way: the post shows whole, as without a draft.
      if (draft.raw.length !== at) return close(draft, 'dropped')
      draft.raw += text
      draft.done = done
      void step(draft)
    },
    leftOff,
    tool(update: Extract<PreviewAgentUpdate, { kind: 'tool' }>) {
      const draft = live.get(update.toolCallId)

      if (draft) {
        if (update.status === 'completed') close(draft, 'posted')
        else if (update.status === 'failed') close(draft, 'dropped')
      } else if (update.acpCall?.started && !update.parentToolUseId) leftOff()
    },
    /** A whole post whose result never came may be out: its reader looks at the chat to know. */
    end: () => {
      for (const draft of [...live.values()]) close(draft, draft.done ? 'posted' : 'dropped')
    },
  }
}
