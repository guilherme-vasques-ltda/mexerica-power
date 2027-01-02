import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import copy from './copy.json'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { SupportedLanguage } from '@/mexerica/error-copy'

export type RefusalReason = keyof typeof copy.en
export type QuestionRefusal = {
  at: Date
  reason: RefusalReason
  key: string
  name?: string
  limit?: number
}

const guidance: Partial<Record<RefusalReason, string>> = {
  passes: 'Answer the Agent that asked you with what you have and tell the person why you stopped.',
  daily: 'Continue with what you have or ask the person for help.',
  self: 'Continue the work in this conversation.',
}

function refusalText(
  language: SupportedLanguage,
  { reason, name, limit }: Omit<QuestionRefusal, 'at' | 'key'>,
) {
  return copy[language][reason].replace(/\{(name|limit)\}/g, (_, token: string) =>
    token === 'name' ? (name ?? '') : String(limit ?? ''),
  )
}

export async function refuse(
  source: AgentConversation,
  targetId: string,
  reason: RefusalReason,
  options: { name?: string; limit?: number; day?: string; cause?: AppError } = {},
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

export function questionRefusalLines(conversation: AgentConversation, language: SupportedLanguage) {
  return (conversation.mexericaQuestionRefusals ?? []).map((entry) => ({
    kind: 'bot_question_refused' as const,
    at: entry.at.toISOString(),
    reason: entry.reason,
    text: refusalText(language, entry),
  }))
}
