import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { canonicalize } from '@/lib/journal/canonical'
import { MongoServerError } from 'mongodb'

import type { ClientSession } from 'mongodb'

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const principalPattern = /^[a-z0-9_-]{1,128}$/u
const purpose = 'mep725/v1'

export const validReceiptId = (id: unknown): id is string =>
  typeof id === 'string' && idPattern.test(id)

export type ReceiptScope = {
  teamId: string
  ownerUserId: string
  actorUserId: string
  sessionId: string
  clientMessageId: string
}

export type ReceiptIntent = {
  text: string
  attachments: readonly { id: string; sha256: string }[]
  runtime: string
  runtimeId?: string
  model: string
  mode: string
}

type ReceiptKey = { version: string; key: Buffer }
type Terminal = 'completed' | 'refused'
type ReceiptStatus = 'accepted' | 'uncertain' | Terminal
type Receipt = ReceiptScope & {
  _id: string
  messageId: string
  runId: string
  status: ReceiptStatus
  fingerprint: string
  keyVersion: string
  createdAt: Date
  updatedAt: Date
}

type Replay = {
  scope: ReceiptScope
  intent: ReceiptIntent
  key: ReceiptKey
  reload: (messageId: string) => Promise<ReceiptIntent | null>
}
type Accept = Replay & { persist: (messageId: string, session: ClientSession) => Promise<void> }

export const chatReceipts = () => db().collection<Receipt>('mexerica_chat_receipts')

const conflict = () =>
  new AppError(409, 'message_receipt_conflict', 'This message does not match the accepted request.')

function stableKey(scope: ReceiptScope) {
  const { teamId, ownerUserId, actorUserId, sessionId, clientMessageId } = scope

  if (
    !validReceiptId(clientMessageId) ||
    !validReceiptId(sessionId) ||
    ![teamId, ownerUserId, actorUserId].every((id) => principalPattern.test(id))
  )
    throw new AppError(
      400,
      'invalid_message_receipt',
      'A valid conversation and message id are required.',
    )

  return createHash('sha256')
    .update(canonicalize([purpose, teamId, ownerUserId, actorUserId, sessionId, clientMessageId]))
    .digest('hex')
}

function fingerprint(id: string, intent: ReceiptIntent, { key }: ReceiptKey) {
  const { text, attachments, runtime, runtimeId, model, mode } = intent

  return createHmac('sha256', key)
    .update(
      canonicalize([
        purpose,
        id,
        text,
        attachments.map(({ id, sha256 }) => [id, sha256]),
        runtime,
        runtimeId ?? null,
        model,
        mode,
      ]),
    )
    .digest()
}

function publicReceipt({ _id, messageId, runId, status }: Receipt) {
  return { version: 1 as const, id: _id, messageId, runId, status }
}

async function sameIntent(existing: Receipt, input: Replay, digest: Buffer) {
  if (existing.keyVersion === input.key.version) {
    const saved = Buffer.from(existing.fingerprint, 'hex')

    return saved.length === digest.length && timingSafeEqual(digest, saved)
  }
  const previous = await input.reload(existing.messageId)

  return (
    previous !== null && timingSafeEqual(digest, fingerprint(existing._id, previous, input.key))
  )
}

export async function replayChatReceipt(input: Replay) {
  const id = stableKey(input.scope)
  const existing = await chatReceipts().findOne({ _id: id })

  if (!existing) return null
  if (!(await sameIntent(existing, input, fingerprint(id, input.intent, input.key))))
    throw conflict()

  return publicReceipt(existing)
}

export async function acceptChatReceipt(input: Accept) {
  const id = stableKey(input.scope)
  const digest = fingerprint(id, input.intent, input.key)
  let existing = await chatReceipts().findOne({ _id: id })

  if (!existing) {
    const now = new Date()
    const receipt: Receipt = {
      ...input.scope,
      _id: id,
      messageId: randomUUID(),
      runId: randomUUID(),
      status: 'accepted',
      fingerprint: digest.toString('hex'),
      keyVersion: input.key.version,
      createdAt: now,
      updatedAt: now,
    }

    try {
      await withTransaction(async (session) => {
        await chatReceipts().insertOne(receipt, { session })
        await input.persist(receipt.messageId, session)
      })

      return publicReceipt(receipt)
    } catch (error) {
      if (!(error instanceof MongoServerError) || error.code !== 11000) throw error
      existing = await chatReceipts().findOne({ _id: id })
      if (!existing) throw error
    }
  }
  if (!(await sameIntent(existing, input, digest))) throw conflict()

  return publicReceipt(existing)
}

export async function readChatReceipt(scope: ReceiptScope) {
  const found = await chatReceipts().findOne({ _id: stableKey(scope) })

  return found && publicReceipt(found)
}

export async function startReceiptedDelivery(id: string) {
  return await chatReceipts().findOneAndUpdate(
    { _id: id, status: 'accepted' },
    { $set: { status: 'uncertain', updatedAt: new Date() } },
    { returnDocument: 'after' },
  )
}

export async function finishReceiptedDelivery(id: string, runId: string, status: Terminal) {
  await chatReceipts().updateOne(
    { _id: id, runId, status: 'uncertain' },
    { $set: { status, updatedAt: new Date() } },
  )
}
