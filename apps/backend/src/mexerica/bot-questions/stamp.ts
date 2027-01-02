import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { db, withTransaction } from '@/lib/db'

import { mergePasses } from './pass'

type ChainStart = { _id: string; sessionId: string; teamId: string; userId: string }

export const QUESTION_STARTS_COLLECTION = 'mexerica_bot_question_starts'
const starts = () => db().collection<ChainStart>(QUESTION_STARTS_COLLECTION)

export const eraseQuestionStarts = (filter: { teamId: string } | { userId: string }) =>
  starts().deleteMany(filter)

export async function stampBotPass(
  turn: { sessionId: string; teamId: string; turnKey: string },
  messages: { metadata?: unknown }[],
) {
  if (!config.mexericaBotQuestions.enabled) return
  const marks = messages.flatMap(({ metadata }) => parseMessageMetadata(metadata) ?? [])
  const ids = [...new Set(marks.flatMap(({ startsQuestionChain }) => startsQuestionChain ?? []))]
  const incoming = marks.flatMap(({ botPass }) => botPass ?? [])

  if (!ids.length && !incoming.length) return

  const { sessionId, teamId, turnKey } = turn
  const scope = { sessionId, teamId, 'claudeCodePreviewContext.activeTurnKey': turnKey }

  await withTransaction(async (session) => {
    const row = await agentConversations().findOne(scope, {
      projection: { userId: 1, mexericaBotPass: 1 },
      session,
    })

    if (!row) return
    // A start receipt and its reset must land together, even on another replica.
    const reset =
      ids.length > 0 &&
      (
        await starts().bulkWrite(
          ids.map((id) => ({
            updateOne: {
              filter: { _id: `${sessionId}:${id}` },
              update: { $setOnInsert: { sessionId, teamId, userId: row.userId } },
              upsert: true,
            },
          })),
          { session },
        )
      ).upsertedCount > 0

    if (!reset && !incoming.length) return
    const current = row.mexericaBotPass
    const previous = current ? [current] : []
    const merged = mergePasses(reset ? [...previous, ...incoming] : [...incoming, ...previous])
    // Each agent input carries its own count. A fresh request in the same
    // batch starts at zero, so it cannot lower any agent input's count.
    const sameTurn = !reset && current?.turnKey === turnKey
    const passes = Math.max(sameTurn ? current.passes : 0, ...incoming.map((item) => item.passes))

    await agentConversations().updateOne(
      scope,
      { $set: { mexericaBotPass: { turnKey, passes, waiting: merged?.waiting ?? [] } } },
      { session },
    )
  })
}
