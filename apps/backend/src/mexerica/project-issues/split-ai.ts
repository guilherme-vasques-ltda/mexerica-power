// The AI that answers a split: one the person connected themself, never one the team or Mexerica
// pays for.
import { getConversationBySessionId } from '@/lib/agent/db'
import { resolveLocalRuntimeEndpoint } from '@/lib/claude-code-preview/local-runtime-catalog'
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { AppError } from '@/lib/errors'
import { listOwnKeyRuntimes } from '@/mexerica/next-prompt/replies/pi-keys'
import { ownAiAnswer } from '@/mexerica/own-ai-answer'
import { quickQuestionCatalog } from '@/mexerica/quick-question/catalog'

import { issueNotFound } from './session'

import type { Owner } from '../linear/connections'

export const SPLIT_TIMEOUT_MS = 75_000

type Question = Parameters<typeof ownAiAnswer>[0]

const connect: NonNullable<Parameters<typeof ownAiAnswer>[1]> = (endpoint) =>
  OpenAbAcpClient.connect({ ...endpoint, callTimeoutMs: 15_000, promptTimeoutMs: SPLIT_TIMEOUT_MS })

/** What a split runs on; tests replace the computer and the AI. */
export const splitAiDeps = {
  runtimes: listOwnKeyRuntimes,
  endpoint: resolveLocalRuntimeEndpoint,
  bot: getConversationBySessionId,
  answer: (question: Question) => ownAiAnswer(question, connect),
}

export const splitUnsupported = () =>
  new AppError(409, 'issue_split_unsupported', 'None of your AIs can suggest this')

/** The connection of the Agent asked for, or the first of the person's own that can answer. */
export async function splitConnection({ teamId, userId }: Owner, botId?: string) {
  const { usable } = quickQuestionCatalog(await splitAiDeps.runtimes(teamId, userId), userId)
  const bot = botId ? await splitAiDeps.bot(botId) : undefined

  if (botId && (bot?.userId !== userId || bot.teamId !== teamId || bot.archivedAt))
    throw issueNotFound()
  const found = bot
    ? usable.find(({ connection }) => connection.runtimeId === bot.runtimeId)
    : usable[0]

  if (!found) throw splitUnsupported()
  const { runtimeId, models } = found.connection
  const picked = bot?.initialSessionConfig?.model
  const model = picked && models.includes(picked) ? picked : models[0]
  const endpoint = await splitAiDeps
    .endpoint(teamId, runtimeId, userId, 'transport')
    .catch((error: unknown) => {
      if (error instanceof AppError && error.status < 500) throw splitUnsupported()
      throw error
    })

  return { provider: found.instance.provider, endpoint, ...(model ? { model } : {}) }
}
