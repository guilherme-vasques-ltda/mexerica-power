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
  const local = marks.flatMap(({ startsQuestionChain }) => startsQuestionChain ?? [])
  const incoming = marks.flatMap(({ botPass }) => botPass ?? [])

  const remote = incoming.flatMap(({ chainId }) => chainId ?? [])
  const ids = [...new Set([...local, ...remote])]

  if (!ids.length && !incoming.length) return

  const { sessionId, teamId, turnKey } = turn
  const scope = { sessionId, teamId, 'claudeCodePreviewContext.activeTurnKey': turnKey }

  await withTransaction(async (session) => {
    const row = await agentConversations().findOne(scope, {
      projection: { userId: 1, mexericaBotPass: 1 },
      session,
    })

    if (!row) return
    // Mark every chain in the turn as seen. Neither a replay nor a return to a
    // previously seen chain may replace the active count with a lower one.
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

    const start = local.find((id) => fresh.has(id))

    if (!start && !incoming.length) return
    const current = row.mexericaBotPass
    const previous = current ? [current] : []
    const pass = mergePasses(start ? [...previous, ...incoming] : [...incoming, ...previous])
    const newChain = remote.find((id) => fresh.has(id) && id !== current?.chainId)
    const chainId = start ?? newChain ?? current?.chainId
    // A mixed delivery takes the highest incoming count, including the count
    // already reached locally if the active chain is part of that delivery.
    const carriesCurrent = incoming.some(
      (entry) => !entry.chainId || entry.chainId === current?.chainId,
    )
    const currentCount = !newChain || carriesCurrent ? (current?.passes ?? 0) : 0
    const counted = newChain
      ? incoming
      : incoming.filter((entry) => !entry.chainId || entry.chainId === chainId)

    await agentConversations().updateOne(
      scope,
      {
        $set: {
          mexericaBotPass: {
            passes: start ? 0 : Math.max(currentCount, ...counted.map((entry) => entry.passes)),
            waiting: pass?.waiting ?? [],
            ...(chainId ? { chainId } : {}),
          },
        },
      },
      { session },
    )
  })
}
