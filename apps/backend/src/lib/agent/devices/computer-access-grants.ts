// One-off standing-access approvals (MEP-393): when the owner answers "yes" on
// the chat card for this conversation, the grant lets later calls of the same
// kind on the same computer run without another card, until the conversation
// ends. A grant is keyed by the conversation's owner, so a shared conversation
// acting for someone else never inherits it.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'

import type { ComputerAccessKind } from './computer-access'
import type { Collection } from 'mongodb'

export type ComputerAccessGrantDoc = {
  _id?: string
  /** The conversation the owner approved in. */
  sessionId: string
  /** The conversation's owner, who answered the card. */
  ownerUserId: string
  deviceId: string
  kind: ComputerAccessKind
  createdAt: Date
  updatedAt: Date
}

const grants = (): Collection<ComputerAccessGrantDoc> =>
  db().collection<ComputerAccessGrantDoc>('mexerica_computer_access_grants')

export async function setupComputerAccessGrantIndexes(): Promise<void> {
  await grants().createIndex(
    { sessionId: 1, deviceId: 1, kind: 1 },
    { unique: true, background: true },
  )
}

export async function grantComputerAccessInConversation(input: {
  sessionId: string
  ownerUserId: string
  deviceId: string
  kind: ComputerAccessKind
}): Promise<void> {
  const now = new Date()

  await grants().updateOne(
    { sessionId: input.sessionId, deviceId: input.deviceId, kind: input.kind },
    {
      $setOnInsert: {
        sessionId: input.sessionId,
        deviceId: input.deviceId,
        kind: input.kind,
        _id: randomUUID(),
        createdAt: now,
      },
      $set: { ownerUserId: input.ownerUserId, updatedAt: now },
    },
    { upsert: true },
  )
}

export async function hasComputerAccessGrant(input: {
  sessionId: string
  ownerUserId: string
  deviceId: string
  kind: ComputerAccessKind
}): Promise<boolean> {
  const doc = await grants().findOne(
    { sessionId: input.sessionId, deviceId: input.deviceId, kind: input.kind },
    { projection: { _id: 1 } },
  )

  return doc !== null && doc.ownerUserId === input.ownerUserId
}

/** Drops every one-off grant for a device; turning a switch off calls this. */
export async function revokeComputerAccessGrants(deviceId: string): Promise<void> {
  await grants().deleteMany({ deviceId })
}
