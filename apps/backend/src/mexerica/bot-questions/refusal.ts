import { getReadableConversation } from '@/lib/agent/db/conversations'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import copy from './copy.json'
import withoutTarget from './copy-without-target.json'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { SupportedLanguage } from '@/mexerica/error-copy'

export type RefusalReason = keyof typeof copy.en
export type QuestionRefusal = {
  at: Date
  reason: RefusalReason
  key: string
  targetBotId?: string
  limit?: number
}

const guidance: Partial<Record<RefusalReason, string>> = {
  passes: 'Answer the Agent that asked you with what you have and tell the person why you stopped.',
  daily: 'Continue with what you have or ask the person for help.',
  self: 'Continue the work in this conversation.',
}

function refusalText(
  language: SupportedLanguage,
  { reason, limit }: Pick<QuestionRefusal, 'reason' | 'limit'>,
  name?: string,
) {
  const generic = withoutTarget[language]
  const text =
    !name && reason in generic ? generic[reason as keyof typeof generic] : copy[language][reason]

  return text.replace(/\{(name|limit)\}/g, (_, token: string) =>
    token === 'name' ? (name ?? '') : String(limit ?? ''),
  )
}

export async function refuse(
  source: AgentConversation,
  targetId: string,
  reason: RefusalReason,
  options: { targetBotId?: string; limit?: number; day?: string; cause?: AppError } = {},
) {
  const { day, cause, ...fields } = options
  const turn = source.claudeCodePreviewContext?.activeTurnKey
  const key = JSON.stringify([day ?? turn, reason, targetId])
  const entry = { at: new Date(), key, reason, ...fields }

  await agentConversations().updateOne(
    {
      sessionId: source.sessionId,
      teamId: source.teamId,
      userId: source.userId,
      'mexericaQuestionRefusals.key': { $ne: key },
    },
    { $push: { mexericaQuestionRefusals: { $each: [entry], $slice: -50 } } },
  )

  const text = [
    `Question refused (${reason}): ${refusalText('en', entry)}`,
    cause?.message ?? guidance[reason] ?? 'Check the destination with the person.',
    'Do not repeat this request.',
  ].join(' ')

  return new AppError(409, `bot_question_${reason}`, text, undefined, { cause })
}

export async function questionRefusalLines(
  conversation: AgentConversation,
  viewerId: string,
  teamId: string | undefined,
  language: SupportedLanguage,
) {
  const entries = conversation.mexericaQuestionRefusals ?? []
  const ids = new Set(entries.flatMap(({ targetBotId }) => targetBotId ?? []))
  const names = new Map<string, string>()

  await Promise.all(
    [...ids].map(async (id) => {
      const target = await getReadableConversation(id, viewerId, teamId)

      if (target?.title && target.teamId === conversation.teamId) names.set(id, target.title)
    }),
  )

  return entries.map((entry) => ({
    kind: 'bot_question_refused' as const,
    at: entry.at.toISOString(),
    reason: entry.reason,
    text: refusalText(language, entry, entry.targetBotId && names.get(entry.targetBotId)),
  }))
}

export async function throwDeliveryRefusal(
  error: unknown,
  targetId: string,
  targetBotId: string,
  source: AgentConversation,
): Promise<never> {
  if (error instanceof AppError && error.code === 'thread_target_unknown')
    throw await refuse(source, targetId, 'unknown')
  if (error instanceof AppError && error.code === 'thread_target_unavailable')
    throw await refuse(source, targetId, 'unavailable', { targetBotId, cause: error })
  throw error
}
