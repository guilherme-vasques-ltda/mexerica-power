// One-off standing-access approvals (MEP-393): when the owner answers "yes" on
// the chat card for this conversation, the grant lets later calls of the same
// kind on the same computer run without another card, until the conversation
// ends. A grant is keyed by the conversation's owner, so a shared conversation
// acting for someone else never inherits it.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { skybergaChatOf } from '@/mexerica/skyberga/chat-marker'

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
  /** The computer's cut mark when the owner said yes; a later stop voids the grant (MEP-1077). */
  stopMark?: string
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
  stopMark?: string
}): Promise<void> {
  // Skyberga's own chat acts only while its session is open, so no yes outlives it there.
  if (await skybergaChatOf(input.sessionId)) return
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
      $set: {
        ownerUserId: input.ownerUserId,
        updatedAt: now,
        ...(input.stopMark === undefined ? {} : { stopMark: input.stopMark }),
      },
      ...(input.stopMark === undefined ? { $unset: { stopMark: '' as const } } : {}),
    },
    { upsert: true },
  )
}

/** A grant counts only at the cut mark it was given in: a person's stop since then voids it. */
export async function hasComputerAccessGrant(input: {
  sessionId: string
  ownerUserId: string
  deviceId: string
  kind: ComputerAccessKind
  stopMark?: string
}): Promise<boolean> {
  const doc = await grants().findOne(
    {
      sessionId: input.sessionId,
      ownerUserId: input.ownerUserId,
      deviceId: input.deviceId,
      kind: input.kind,
    },
    { projection: { _id: 1, stopMark: 1 } },
  )

  return doc !== null && doc.stopMark === input.stopMark
}

/** The computers this conversation holds one-off approvals on. */
export async function computerAccessGrantDevices(sessionId: string): Promise<string[]> {
  const docs = await grants()
    .find({ sessionId }, { projection: { deviceId: 1 } })
    .toArray()

  return [...new Set(docs.map((doc) => doc.deviceId))]
}

/** Drops every one-off approval of a conversation, on every computer it used. */
export async function revokeComputerAccessGrantsForSession(sessionId: string): Promise<void> {
  await grants().deleteMany({ sessionId })
}

/** Drops every one-off grant for a device; turning a switch off calls this. */
export async function revokeComputerAccessGrants(deviceId: string): Promise<void> {
  await grants().deleteMany({ deviceId })
}
