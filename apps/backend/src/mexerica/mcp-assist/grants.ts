import { db } from '@/lib/db'

import { ASSISTED_MCP, grantSchema } from './contract'

import type { Grant } from './contract'
import type { ClientSession } from 'mongodb'

const grants = () => db().collection<Grant & { _id: string }>('mexerica_mcp_device_grants')

export async function saveDeviceGrant(input: Grant, session: ClientSession) {
  if (!ASSISTED_MCP || !session.inTransaction()) throw new Error('MCP authorization disabled')
  const grant = grantSchema.parse(input)

  await grants().insertOne({ ...grant, _id: grant.id }, { session })
}

export async function currentGrant(grant: Grant) {
  const expected = grantSchema.parse(grant)

  return Boolean(
    await grants().findOne({ ...expected, _id: expected.id }, { projection: { _id: 1 } }),
  )
}

export async function forgetDeviceGrant(
  filter:
    | { userId: string; deviceId: string }
    | { teamId: string; serverId: string }
    | { userId: string; id: string },
  session?: ClientSession,
) {
  if (ASSISTED_MCP) await grants().deleteMany(filter, { session })
}
