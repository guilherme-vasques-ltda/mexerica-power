// A turn that read what a model took for an order stops acting on its own until it ends: the same
// place that holds back what a live call or a webhook started (lib/agent/auto-mode/store.ts).
import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { ownerTypedSince } from '@/mexerica/owner-typed'

type SuspectDoc = {
  /** The conversation. */
  _id: string
  teamId: string
  /** The turn that read it; absent for one the runtime started by itself. */
  turnKey?: string
  at: Date
  expiresAt: Date
}

const KEPT_MS = 7 * 24 * 60 * 60 * 1000
let indexed: Promise<unknown> | undefined

export const suspectTurns = () => db().collection<SuspectDoc>('mexerica_outside_suspect_turns')

async function activeTurn(sessionId: string) {
  const doc = await agentConversations().findOne(
    { sessionId },
    { projection: { teamId: 1, 'claudeCodePreviewContext.activeTurnKey': 1 } },
  )

  return { teamId: doc?.teamId ?? '', turnKey: doc?.claudeCodePreviewContext?.activeTurnKey }
}

export async function markSuspectTurn(sessionId: string, now = new Date()): Promise<void> {
  indexed ??= suspectTurns()
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch(() => {
      // Only clears old marks: the turn is marked with or without it.
      indexed = undefined
    })
  await indexed
  const { teamId, turnKey } = await activeTurn(sessionId)

  await suspectTurns().replaceOne(
    { _id: sessionId },
    {
      teamId,
      ...(turnKey ? { turnKey } : {}),
      at: now,
      expiresAt: new Date(now.getTime() + KEPT_MS),
    },
    { upsert: true },
  )
}

async function suspect({ _id, turnKey, at }: SuspectDoc): Promise<boolean> {
  // A turn without a key of its own is over once the owner writes again.
  if (!turnKey) return !(await ownerTypedSince(_id, at))

  return (await activeTurn(_id)).turnKey === turnKey
}

/** Whether the current turn of any of these conversations read something suspicious. */
export async function inSuspectTurn(...sessionIds: string[]): Promise<boolean> {
  const marks = await suspectTurns()
    .find({ _id: { $in: [...new Set(sessionIds)] } })
    .toArray()

  for (const mark of marks) if (await suspect(mark)) return true

  return false
}
