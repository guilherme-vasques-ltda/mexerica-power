import { actorFor, missing, permissions } from './access'
import { documents } from './storage'

import type { Actor } from './access'
import type { DocumentRow } from './storage'
import type { BotStorageContext } from '../bot-storage/files'

export type ReviewAccess = { ctx: BotStorageContext; actor: Actor }

export const revision = (row: DocumentRow, version: number) =>
  row.head.version === version ? row.head : row.history.find((v) => v.version === version)

export async function manager(actor: Actor, row: DocumentRow) {
  const live = await actorFor(actor.teamId, actor.userId)
  const rights = await permissions(live)(row)

  if (row.scope === 'bot' || row.archived || !rights?.canManage) return missing()

  return { actor: live, payer: rights.payer }
}

export async function readManaged(actor: Actor, id: string) {
  const row = await documents().findOne({ teamId: actor.teamId, _id: id })

  if (!row) return missing()
  await manager(actor, row)

  return row
}

export const fence = (row: DocumentRow) => ({
  _id: row._id,
  teamId: row.teamId,
  sequence: row.sequence,
  archived: false,
})
