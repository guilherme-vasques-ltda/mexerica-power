import { z } from 'zod'

import { config } from '@/config'
import { agentMessages, getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { callPages, pageUrl } from '../pages/gateway'
import { maskReportText } from '../support-tickets/mask'

const id = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9_.:@-]+$/u)
const link = z
  .string()
  .trim()
  .regex(/^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.mexerica\.page\/?$/u)

export const reportBody = z.strictObject({
  reason: z.string().trim().min(1).max(240),
  target: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('message'), conversationId: id, messageId: id }),
    z.strictObject({ kind: z.literal('member'), memberId: id }),
    z.strictObject({ kind: z.literal('page'), url: link }),
  ]),
})

type Target = z.infer<typeof reportBody>['target']
export type ModerationTarget =
  | (Extract<Target, { kind: 'page' }> & { pageId: string; version: number; accountId: string })
  | (Extract<Target, { kind: 'member' }> & { accountId: string })
  | (Extract<Target, { kind: 'message' }> & {
      bot: boolean
      rowId: string
      ownerId: string
      accountId?: string
    })

const missing = () =>
  new AppError(404, 'moderation_target_not_found', 'Content not available to report')

export const moderationTargetDeps = {
  readConversation: getReadableConversation,
  readMessage: (sessionId: string, userId: string, messageId: string) =>
    agentMessages().findOne({ sessionId, userId, messageId }),
  readMember: getTeamMembership,
  readPage: async (slug: string) =>
    config.mexericaPages ? callPages(config.mexericaPages, 'find', '', { slug }) : null,
}

export async function validateTarget(
  target: Target,
  userId: string,
  teamId: string | undefined,
  deps = moderationTargetDeps,
): Promise<{ target: ModerationTarget; excerpt?: string }> {
  if (target.kind === 'page') {
    const slug = new URL(target.url).hostname.split('.')[0]!
    const url = pageUrl(slug)

    const page = await deps.readPage(slug)

    if (page?.visibility !== 'link' || page.suspended) throw missing()

    return {
      target: { kind: 'page', url, pageId: page.id, version: page.version, accountId: page.owner },
    }
  }
  if (target.kind === 'member') {
    if (!teamId || target.memberId === userId || !(await deps.readMember(target.memberId, teamId)))
      throw missing()

    return { target: { ...target, accountId: target.memberId } }
  }
  const conversation = await deps.readConversation(target.conversationId, userId, teamId)

  if (!conversation || (conversation.teamId && conversation.teamId !== teamId)) throw missing()
  const message = await deps.readMessage(
    conversation.sessionId,
    conversation.userId,
    target.messageId,
  )
  const sender = message?.metadata?.sender
  const bot = sender?.type === 'agent' || message?.role === 'assistant'

  if (
    !message ||
    message.moderationRemovedAt ||
    message.turnKind ||
    sender?.type === 'system' ||
    (!bot && (sender?.id ?? conversation.userId) === userId)
  )
    throw missing()

  let excerpt = ''

  for (const part of message.parts) {
    const value = part as { type?: unknown; text?: unknown } | null

    if (value?.type === 'text' && typeof value.text === 'string')
      excerpt += `${excerpt ? '\n' : ''}${value.text.slice(0, 4000)}`
    if (excerpt.length >= 4000) break
  }

  const accountId =
    !bot && !message.metadata?.unattested && !sender?.removed
      ? (sender?.id ?? conversation.userId)
      : undefined

  return {
    target: {
      ...target,
      bot,
      rowId: message._id.toHexString(),
      ownerId: conversation.userId,
      ...(accountId ? { accountId } : {}),
    },
    excerpt: maskReportText(excerpt).slice(0, 1000),
  }
}
