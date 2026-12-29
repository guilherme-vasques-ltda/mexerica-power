// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Full Access, per conversation: when the switch is on, the runtime's permission
// requests are allowed without asking (see openab-permission-bridge). A Task
// under a Bot has no switch of its own and runs in the mode of its topmost
// parent, the conversation its credentials come from. The collection keeps its
// original name; it once also held per-command grants.
import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { isBergaSession, refuseBerga } from '@/mexerica/berga/marker'
import { mayInheritFullAccess } from '@/mexerica/berga/permission-mode'
import { webhookMarked } from '@/mexerica/bot-dispatch/permission-guard'
import { inSuspectTurn } from '@/mexerica/outside-check/suspect-turn'

import type { Collection, ObjectId } from 'mongodb'

export async function setupAutoModeIndexes(): Promise<void> {
  try {
    await authorizations().createIndex(
      { conversationId: 1, userId: 1 },
      { unique: true, background: true },
    )
    // The switch lives as long as its conversation. A TTL on updatedAt used to
    // delete it a week after it was set, however active the conversation was.
    try {
      await authorizations().dropIndex('updatedAt_1')
    } catch (err) {
      if ((err as { codeName?: string }).codeName !== 'IndexNotFound') throw err
    }
  } catch (err) {
    logError('agent.auto_mode.indexes_create_failed', err)
  }
}

type AutoModeAuthorizationsDoc = {
  _id?: ObjectId
  conversationId: string
  userId: string
  bypass?: boolean
  createdAt: Date
  updatedAt: Date
}

const AUTHORIZATIONS_COLLECTION = 'auto_mode_authorizations'
const authorizations = (): Collection<AutoModeAuthorizationsDoc> =>
  db().collection<AutoModeAuthorizationsDoc>(AUTHORIZATIONS_COLLECTION)

/** The conversation whose switch `conversationId` runs under: itself unless it is a Task under a Bot. */
export async function modeSource(conversationId: string): Promise<string> {
  return (await credentialSourceOf(conversationId))?.sessionId ?? conversationId
}

/** First-turn preference: never overwrite an explicit toggle or a retry's state. */
export async function initializeSessionBypass(
  conversationId: string,
  userId: string,
  enabled: boolean,
  inserted?: (row: Record<string, unknown>) => void,
): Promise<void> {
  if ((await modeSource(conversationId)) !== conversationId) return
  const bypass = enabled && !(await isBergaSession(conversationId))
  const now = new Date()

  const result = await authorizations().updateOne(
    { conversationId, userId },
    {
      $setOnInsert: {
        conversationId,
        userId,
        createdAt: now,
        updatedAt: now,
        bypass,
      },
    },
    { upsert: true },
  )

  if (inserted && result.upsertedId)
    inserted({
      _id: result.upsertedId,
      conversationId,
      userId,
      createdAt: now,
      updatedAt: now,
      bypass,
    })
}

export async function setSessionBypass(
  conversationId: string,
  userId: string,
  enabled: boolean,
): Promise<void> {
  if ((await modeSource(conversationId)) !== conversationId) {
    throw new AppError(
      409,
      'mode_follows_bot',
      "A Task under a Bot runs in its Bot's permission mode. Change the mode on the Bot.",
    )
  }
  if (enabled) await refuseBerga('full_access', conversationId)
  const now = new Date()

  await authorizations().updateOne(
    { conversationId, userId },
    {
      $setOnInsert: { conversationId, userId, createdAt: now },
      $set: { bypass: enabled, updatedAt: now },
    },
    { upsert: true },
  )
}

/** The switch as it is stored, whatever holds it off for a turn: what the conversation goes back to. */
export async function fullAccessSwitch(conversationId: string, userId: string): Promise<boolean> {
  const filter = { conversationId: await modeSource(conversationId), userId, bypass: true }

  return (await authorizations().findOne(filter, { projection: { _id: 1 } })) !== null
}

/** Turns off a Task's own switch, which its Bot's hides, so it is not found on once the Task leaves. */
export async function dropOwnBypass(conversationId: string, userId: string): Promise<void> {
  await authorizations().updateOne(
    { conversationId, userId, bypass: true },
    { $set: { bypass: false, updatedAt: new Date() } },
  )
}

export async function getSessionBypass(conversationId: string, userId: string): Promise<boolean> {
  const source = await modeSource(conversationId)
  const doc = await authorizations().findOne(
    { conversationId: source, userId },
    { projection: { bypass: 1 } },
  )

  // A switch stored before BERGA was protected never turns it on.
  if (!doc?.bypass || (await isBergaSession(source))) return false
  // Mexerica (MEP-903): webhook-dispatched sessions never inherit Full Access from a Bot.
  if (await webhookMarked(conversationId, source)) return false
  // Mexerica (MEP-1744): one that read a hidden order asks before acting until its owner writes.
  if (await inSuspectTurn(conversationId, source)) return false
  if (source === conversationId) return true

  return mayInheritFullAccess(conversationId, userId, source)
}
