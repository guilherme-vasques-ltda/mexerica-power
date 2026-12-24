// The last stop of each person in a conversation, for their Chrome. Kept with the conversation, so
// that neither the app closing, a time limit nor a restart of the server lets stopped work go on.
import { readableByFilter } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'

export type ChromeStop = {
  /** Everything asked for up to here is over. */
  endedAt?: Date | null
  /** The pause that Continue may still lift. */
  pause?: { id: string; at: Date } | null
}
export type StopScope = { userId: string; conversationId: string }

const field = (userId: string) => `mexericaChromeStops.${userId}`
const own = ({ userId, conversationId }: StopScope) => ({
  $and: [{ sessionId: conversationId }, readableByFilter(userId)],
})

/** The newest stop in any of these conversations; 0 with none. */
export async function stoppedAt(userId: string, conversations: readonly string[]): Promise<number> {
  try {
    db()
  } catch {
    // No database yet, so no stop was kept either.
    return 0
  }
  const rows = await agentConversations()
    .find(
      { sessionId: { $in: [...conversations] }, [field(userId)]: { $exists: true } },
      { projection: { [field(userId)]: 1 } },
    )
    .toArray()

  return Math.max(
    0,
    ...rows.flatMap(({ mexericaChromeStops }) => {
      const stop = mexericaChromeStops?.[userId]

      return [stop?.endedAt?.getTime() ?? 0, stop?.pause?.at.getTime() ?? 0]
    }),
  )
}

/** The same pause renewed changes nothing. Another one leaves the one before it with no Continue. */
export async function savePause(scope: StopScope, id: string): Promise<void> {
  const stop = field(scope.userId)

  await agentConversations().updateOne({ ...own(scope), [`${stop}.pause.id`]: { $ne: id } }, [
    {
      $set: {
        [stop]: {
          endedAt: { $max: [`$${stop}.endedAt`, `$${stop}.pause.at`] },
          pause: { id, at: new Date() },
        },
      },
    },
  ])
}

/** Lifts only that pause: what an earlier stop ended stays over. */
export async function saveContinue(scope: StopScope, id: string): Promise<void> {
  const pause = `${field(scope.userId)}.pause`

  await agentConversations().updateOne(
    { ...own(scope), [`${pause}.id`]: id },
    { $unset: { [pause]: '' } },
  )
}

export async function saveEnd(scope: StopScope): Promise<void> {
  await agentConversations().updateOne(own(scope), {
    $set: { [field(scope.userId)]: { endedAt: new Date() } },
  })
}
