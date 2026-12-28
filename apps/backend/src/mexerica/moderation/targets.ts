import { z } from 'zod'

import { agentMessages, getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { pageUrl } from '../pages/gateway'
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
  Exclude<Target, { kind: 'message' }> | (Extract<Target, { kind: 'message' }> & { bot: boolean })

const missing = () =>
  new AppError(404, 'moderation_target_not_found', 'Content not available to report')

export const moderationTargetDeps = {
  readConversation: getReadableConversation,
  readMessage: (sessionId: string, userId: string, messageId: string) =>
    agentMessages().findOne({ sessionId, userId, messageId }),
  readMember: getTeamMembership,
  readPage: async (url: string) => {
    const response = await fetch(url, {
      method: 'HEAD',
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
    })

    return (
      response.status === 200 &&
      Boolean(response.headers.get('Content-Type')?.startsWith('text/html'))
    )
  },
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

    if (!(await deps.readPage(url).catch(() => false))) throw missing()

    return { target: { kind: 'page', url } }
  }
  if (target.kind === 'member') {
    if (!teamId || target.memberId === userId || !(await deps.readMember(target.memberId, teamId)))
      throw missing()

    return { target }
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

  return { target: { ...target, bot }, excerpt: maskReportText(excerpt).slice(0, 1000) }
}
