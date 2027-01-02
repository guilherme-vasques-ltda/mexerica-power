import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { db, withTransaction } from '@/lib/db'

import { mergePasses } from './pass'

import type { ClientSession } from 'mongodb'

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
  const ids = new Set(marks.flatMap(({ startsQuestionChain }) => startsQuestionChain ?? []))
  const incoming = marks.flatMap(({ botPass }) => botPass ?? [])

  if (!ids.size && !incoming.length) return

  const { sessionId, teamId, turnKey } = turn
  const scope = { sessionId, teamId, 'claudeCodePreviewContext.activeTurnKey': turnKey }

  const update = async (session?: ClientSession) => {
    const row = await agentConversations().findOne(scope, {
      projection: { userId: 1, mexericaBotPass: 1 },
      session,
    })

    if (!row) return
    // The receipt and reset succeed together. The same input can return through a
    // queue, another replica or the saved transcript after this turn has spent passes.
    const reset =
      ids.size > 0 &&
      (
        await starts().bulkWrite(
          [...ids].map((id) => ({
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
    const previous = row.mexericaBotPass ? [row.mexericaBotPass] : []
    // A new request resets the count and gives pending replies priority within the cap.
    const pass = mergePasses(reset ? [...previous, ...incoming] : [...incoming, ...previous])

    if (reset && pass) pass.passes = 0
    await agentConversations().updateOne(
      scope,
      pass ? { $set: { mexericaBotPass: pass } } : { $unset: { mexericaBotPass: '' } },
      { session },
    )
  }

  if (ids.size) await withTransaction(update)
  else await update()
}
