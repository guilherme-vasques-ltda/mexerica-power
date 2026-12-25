// Who a Job under a Bot works for (MEP-2041). The Bot's own conversation has the rule of the person's
// calendar; a Job has no chat of its own, so the request it follows says who asked and who reads the
// answer. Everything here is what the server recorded, read again on each call.
import { generalAccessOf } from '@/lib/agent/db/access'
import { conversationParticipantIds } from '@/lib/agent/db/participants'
import { agentConversations } from '@/lib/agent/db/shared'

import { askedByOwner } from '../chrome-extension/asker'
import { externalLinks, internal } from '../internal-audience'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const conversationOf = (sessionId: string, { teamId, userId }: PreviewToolContext) =>
  agentConversations().findOne({ sessionId, teamId, userId })

/** The conversations the running turn's request came through, and the chats it speaks in. */
function requestPath({ claudeCodePreviewContext, mexericaChromeAsks }: AgentConversation) {
  const active = claudeCodePreviewContext?.activeTurnKey
  const ask = mexericaChromeAsks?.findLast(({ turnKey }) => turnKey === active)

  return [...(ask?.through ?? []), ...(ask?.chats ?? []).map(({ id }) => id)]
}

/** The chats that opened this Job, and each Job above it up to the Bot. */
async function openedFrom(job: AgentConversation, botId: string, ctx: PreviewToolContext) {
  const chats: string[] = []
  const seen = new Set<string>()
  let at: AgentConversation | null = job

  while (at && at.sessionId !== botId && !seen.has(at.sessionId)) {
    seen.add(at.sessionId)
    chats.push(...(at.originChannelIds ?? []))
    at = at.parentSessionId ? await conversationOf(at.parentSessionId, ctx) : null
  }

  return chats
}

/**
 * Whether only the owner asked for what this Job is doing, and nobody else reads where it came from.
 * A group counts as read by others even while the owner is alone there: anyone may be brought in.
 */
export async function askedPrivately(ctx: PreviewToolContext, botId: string): Promise<boolean> {
  if (!(await askedByOwner(ctx))) return false
  const job = await conversationOf(ctx.sessionId, ctx)

  if (!job) return true
  const ids = [...new Set([...requestPath(job), ...(await openedFrom(job, botId, ctx))])]

  if (!ids.length) return true
  const [rows, links] = await Promise.all([
    agentConversations()
      .find({ sessionId: { $in: ids }, teamId: ctx.teamId, userId: ctx.userId })
      .toArray(),
    externalLinks(ids),
  ])

  return (
    rows.length === ids.length &&
    rows.every((row) =>
      row.kind === 'channel'
        ? !row.group &&
          internal(row, ctx.teamId, links) &&
          generalAccessOf(row) === 'none' &&
          conversationParticipantIds(row).length === 1
        : !row.external,
    )
  )
}
