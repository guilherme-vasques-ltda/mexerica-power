import { createHash, randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { toolError } from '@/lib/mcp/protocol'
import { outsideOutputBlocks } from '@/mexerica/outside-content'
import { ownerTypedSince } from '@/mexerica/owner-typed'

import { safeOrdinaryResult } from './ordinary-reply'

type Audience = { teamId: string; sessionId: string; actorId: string }
type ReadMark = Audience & {
  _id: string
  turnId: string
  revision: string
  at: Date
  expiresAt: Date
}

export const CATALOG_EXTERNAL_READS = 'mexerica_mcp_external_reads'

const reads = () => db().collection<ReadMark>('mexerica_mcp_external_reads')
const ttl = 7 * 24 * 60 * 60 * 1000
let indexed: Promise<unknown> | undefined

const key = ({ teamId, sessionId, actorId }: Audience) =>
  createHash('sha256')
    .update(JSON.stringify([teamId, sessionId, actorId]))
    .digest('hex')

export async function markCatalogExternalRead(audience: Audience, turnId: string) {
  indexed ??= reads()
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch((err: unknown) => {
      indexed = undefined
      throw err
    })
  await indexed
  const at = new Date()
  const { teamId, sessionId, actorId } = audience

  await reads().updateOne(
    { _id: key(audience) },
    {
      $set: {
        teamId,
        sessionId,
        actorId,
        at,
        turnId,
        revision: randomUUID(),
        expiresAt: new Date(at.getTime() + ttl),
      },
    },
    { upsert: true, writeConcern: { w: 'majority' } },
  )
}

export async function externalReadRevision(audience: Audience, turnId?: string) {
  const row = await reads().findOne({ _id: key(audience), expiresAt: { $gt: new Date() } })

  if (!row || (row.turnId !== turnId && (await ownerTypedSince(audience.sessionId, row.at))))
    return ''

  return row.revision
}

export const eraseCatalogExternalReadsForTeam = (teamId: string) => reads().deleteMany({ teamId })
export const eraseCatalogExternalReadsForAccount = (actorId: string) =>
  reads().deleteMany({ actorId })

export async function publishMarkedOrdinaryResult(
  result: Record<string, unknown>,
  protectedValues: readonly string[],
  mark: () => Promise<boolean>,
) {
  const safe = safeOrdinaryResult(result, protectedValues)

  if (safe && (await mark().catch(() => false)))
    return { ...safe, content: [...outsideOutputBlocks(), ...safe.content] }

  return toolError('The external result could not be shared.')
}
