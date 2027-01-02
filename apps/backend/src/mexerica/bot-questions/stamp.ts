import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { db, withTransaction } from '@/lib/db'

import { mergePasses, replyReceipt } from './pass'

type QuestionReceipt = { _id: string; sessionId: string; teamId: string; userId: string }

export const QUESTION_STARTS_COLLECTION = 'mexerica_bot_question_starts'
const starts = () => db().collection<QuestionReceipt>(QUESTION_STARTS_COLLECTION)

export const eraseQuestionStarts = (filter: { teamId: string } | { userId: string }) =>
  starts().deleteMany(filter)

export async function stampBotPass(
  turn: { sessionId: string; teamId: string; turnKey: string },
  messages: { id: string; metadata?: unknown }[],
) {
  if (!config.mexericaBotQuestions.enabled) return
  const marks = messages.map(({ id, metadata }) => ({ id, mark: parseMessageMetadata(metadata) }))
  const startIds = marks.flatMap(({ mark }) => mark?.startsQuestionChain ?? [])
  const incoming = marks.flatMap(({ id, mark }) =>
    mark?.botPass ? [{ id, pass: mark.botPass }] : [],
  )
  const ids = [
    ...new Set([
      ...startIds,
      ...incoming.flatMap(({ id, pass }) => pass.waiting.map((reply) => replyReceipt(reply, id))),
    ]),
  ]

  if (!startIds.length && !incoming.length) return

  const { sessionId, teamId, turnKey } = turn
  const scope = { sessionId, teamId, 'claudeCodePreviewContext.activeTurnKey': turnKey }

  await withTransaction(async (session) => {
    const row = await agentConversations().findOne(scope, {
      projection: { userId: 1, mexericaBotPass: 1 },
      session,
    })

    if (!row) return
    // Receipts and their effects must land together, even on another replica.
    const fresh = new Set<string>()

    if (ids.length) {
      const { upsertedIds } = await starts().bulkWrite(
        ids.map((id) => ({
          updateOne: {
            filter: { _id: `${sessionId}:${id}` },
            update: { $setOnInsert: { sessionId, teamId, userId: row.userId } },
            upsert: true,
          },
        })),
        { session },
      )

      for (const index of Object.keys(upsertedIds)) fresh.add(ids[Number(index)]!)
    }

    const reset = startIds.some((id) => fresh.has(id))

    if (!reset && !incoming.length) return
    const current = row.mexericaBotPass
    const previous = current ? [current] : []
    const arrivals = incoming.map(({ id, pass }) => {
      const waiting = pass.waiting.filter((reply) => fresh.has(replyReceipt(reply, id)))

      for (const reply of waiting) fresh.delete(replyReceipt(reply, id))

      return { passes: pass.passes, waiting }
    })
    const merged = mergePasses(reset ? [...previous, ...arrivals] : [...arrivals, ...previous])
    // Each agent input carries its own count. A fresh request in the same
    // batch starts at zero, so it cannot lower any agent input's count.
    const sameTurn = !reset && current?.turnKey === turnKey
    const passes = Math.max(
      sameTurn ? current.passes : 0,
      ...incoming.map(({ pass }) => pass.passes),
    )

    await agentConversations().updateOne(
      scope,
      { $set: { mexericaBotPass: { turnKey, passes, waiting: merged?.waiting ?? [] } } },
      { session },
    )
  })
}
