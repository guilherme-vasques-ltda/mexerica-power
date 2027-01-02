// MEP-796: a send whose sender chose to hold it for an offline computer, up to 24 hours.
// The session queue keeps its place; this record keeps the consent, the deadline, the
// message in full and the outcome, so a restart, a cancel or a late reconnect never runs
// it twice or after its time.
import { createHmac, randomUUID } from 'node:crypto'

import { BSON, MongoServerError } from 'mongodb'

import { config } from '@/config'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { canonicalize } from '@/lib/journal/canonical'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { computerWaitRecheckAt, unwrapUploadPart } from './rules'

import type { PromotionOriginal } from './rules'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { ClientSession, CreateIndexesOptions, IndexSpecification } from 'mongodb'

export { computerWaitRecheckAt }

export const COMPUTER_WAIT_MAX_MS = 24 * 60 * 60_000
/** An expired, failed or cancelled send stays recoverable as a draft this long. */
export const COMPUTER_WAIT_DRAFT_RETENTION_MS = 30 * 24 * 60 * 60_000
/** A start that neither handed the send over nor put it back within this is looked at again. */
export const COMPUTER_WAIT_STALE_DISPATCH_MS = 5 * 60_000

/**
 * `waiting` until a turn starts on it; `dispatching` while one does, and back to `waiting`
 * when the runtime never took it; `dispatched` once the agent answered. The rest are final:
 * nothing returns from them to a run without a new send.
 */
export type ComputerWaitStatus =
  'waiting' | 'dispatching' | 'dispatched' | 'cancelled' | 'expired' | 'failed'

export const RECOVERABLE: readonly ComputerWaitStatus[] = ['cancelled', 'expired', 'failed']

export type ComputerWait = {
  _id: string
  teamId: string
  sessionId: string
  /** The conversation's owner, whose session queue holds the send. */
  ownerUserId: string
  /** Who sent it and chose to wait; only they cancel it or recover it. */
  actorUserId: string
  intentId: string
  intentDigest?: string
  messageId: string
  runtimeId: string
  runtimeLabel?: string
  /** The computer's owner and device for a local runtime: its reconnect wakes the send. */
  deviceOwnerUserId?: string
  deviceId?: string
  status: ComputerWaitStatus
  acceptedAt: Date
  expiresAt: Date
  updatedAt: Date
  attempts: number
  dispatchStartedAt?: Date
  lastQueueCheckAt?: Date
  terminalAt?: Date
  noticedAt?: Date
  terminalReason?: string
  /** Its place in the session's durable queue order (sequence.ts); kept through repairs. */
  queueSequence?: number
  /** This attempt's delivery id: the runtime admits it once and answers for it (receipts.ts). */
  deliveryId?: string
  /** The runtime accepted the prompt. Only transcript persistence remains. */
  runtimeAcceptedAt?: Date
  /** An attempt whose acknowledgement was lost is asked about again no sooner than this. */
  reconcileAfter?: Date
  /** Uploaded files the send carries, kept downloadable while it can still run or be a draft. */
  attachments?: RetainedAttachment[]
  attachmentsRefreshedAt?: Date
  /** It was an ordinary queued send its sender chose to hold (promotion.ts). */
  promoted?: true
  /** Promotion wrote Mongo before finishing the Redis queue swap; cleared once visible there. */
  promotionPending?: true
  /** Active queue reorders fencing this pre-swap promotion until each swap commits or aborts. */
  reorderFences?: { op: string; at: Date }[]
  /** Active sweeper rollback fencing settlement until Redis swap completes. */
  rollbackFenceAt?: Date
  /** Monotonic rollback counter checked by settlement after verifying Redis. */
  rollbackSeq?: number
  /** Per-message reorder counter when promoted; checked by sweeper before late stamping. */
  moveEpoch?: number
  /** The queued send in full; dropped once it ran or its draft was discarded. */
  item?: PendingUserMessage
  /** Tiny pre-promotion diff (and optional legacy `originalItem`) for rollback without duplicating payload. */
  promotionOriginal?: PromotionOriginal
  originalItem?: PendingUserMessage
  draftDismissedAt?: Date
  /** The draft payload can be erased after this. Keep the compact delivery record. */
  purgeAt?: Date
}

export type RetainedAttachment = {
  groupId: string
  files: { fileName: string; size: number | null }[]
}

export const computerWaits = () => db().collection<ComputerWait>('mexerica_computer_waits')

export async function setupComputerWaitIndexes(): Promise<void> {
  const col = computerWaits()
  const specs: [IndexSpecification, CreateIndexesOptions][] = [
    [
      { teamId: 1, sessionId: 1, actorUserId: 1, intentId: 1 },
      { unique: true, name: 'computer_wait_intent_unique' },
    ],
    [
      { teamId: 1, sessionId: 1, messageId: 1 },
      { unique: true, name: 'computer_wait_message_unique' },
    ],
    [
      { deviceOwnerUserId: 1, deviceId: 1, status: 1 },
      { name: 'computer_wait_device', partialFilterExpression: { status: 'waiting' } },
    ],
    [{ status: 1, expiresAt: 1 }, { name: 'computer_wait_due' }],
    [{ teamId: 1, sessionId: 1, actorUserId: 1, updatedAt: -1 }, { name: 'computer_wait_sender' }],
    [{ ownerUserId: 1, sessionId: 1, status: 1, expiresAt: 1 }, { name: 'computer_wait_session' }],
    [
      { teamId: 1, sessionId: 1, queueSequence: 1 },
      {
        unique: true,
        name: 'computer_wait_sequence_unique',
        partialFilterExpression: { queueSequence: { $exists: true } },
      },
    ],
    [
      { status: 1, reconcileAfter: 1 },
      { name: 'computer_wait_reconcile', partialFilterExpression: { status: 'dispatching' } },
    ],
    [{ status: 1, lastQueueCheckAt: 1, expiresAt: 1 }, { name: 'computer_wait_repair' }],
  ]

  for (const [keys, opts] of specs) await col.createIndex(keys, opts)
  // A TTL would erase the terminal intent and make a delayed retry eligible for a new wait.
  await col.dropIndex('computer_wait_purge').catch((error: unknown) => {
    if (!(error instanceof MongoServerError) || error.code !== 27) throw error
  })
  await col.createIndex(
    { purgeAt: 1 },
    { name: 'computer_wait_payload_purge', partialFilterExpression: { item: { $exists: true } } },
  )
}

export const settled = (now: Date) => ({
  terminalAt: now,
  updatedAt: now,
  purgeAt: new Date(now.getTime() + COMPUTER_WAIT_DRAFT_RETENTION_MS),
})

/**
 * Records the sender's consent and the 24-hour deadline, which starts now and never
 * moves. The same intent sent again (a retried request) gets the same record back.
 */
export async function acceptComputerWait(
  args: {
    teamId: string
    sessionId: string
    ownerUserId: string
    actorUserId: string
    intentId: string
    runtimeId: string
    runtimeLabel?: string
    item: PendingUserMessage
    promotionOriginal?: PromotionOriginal
    queueSequence: number
    attachments?: RetainedAttachment[]
    promoted?: true
    moveEpoch?: number
  },
  now = new Date(),
  session?: ClientSession,
): Promise<ComputerWait> {
  const device = parseLocalRuntimeId(args.runtimeId)
  const intentDigest = computerWaitDigest(args.runtimeId, args.item)
  const wait: ComputerWait = {
    _id: randomUUID(),
    teamId: args.teamId,
    sessionId: args.sessionId,
    ownerUserId: args.ownerUserId,
    actorUserId: args.actorUserId,
    intentId: args.intentId,
    intentDigest,
    messageId: args.item.id,
    runtimeId: args.runtimeId,
    ...(args.runtimeLabel ? { runtimeLabel: args.runtimeLabel } : {}),
    ...(device ? { deviceOwnerUserId: device.userId, deviceId: device.deviceId } : {}),
    status: 'waiting',
    acceptedAt: now,
    expiresAt: new Date(now.getTime() + COMPUTER_WAIT_MAX_MS),
    updatedAt: now,
    attempts: 0,
    queueSequence: args.queueSequence,
    ...(args.attachments?.length ? { attachments: args.attachments } : {}),
    ...(args.promoted ? { promoted: true as const, promotionPending: true as const } : {}),
    ...(args.moveEpoch !== undefined ? { moveEpoch: args.moveEpoch } : {}),
    item: { ...args.item, ...(args.promoted ? {} : { queueSequence: args.queueSequence }) },
    ...(args.promotionOriginal ? { promotionOriginal: args.promotionOriginal } : {}),
  }

  if (BSON.calculateObjectSize(wait) > 1024 * 1024)
    throw new AppError(413, 'message_too_large', 'This message is too large to hold')
  try {
    await computerWaits().insertOne(wait, { session })

    return wait
  } catch (error) {
    if (session || !isDuplicateKey(error)) throw error
  }
  const existing = await computerWaits().findOne({
    teamId: args.teamId,
    sessionId: args.sessionId,
    $or: [{ actorUserId: args.actorUserId, intentId: args.intentId }, { messageId: args.item.id }],
  })

  if (
    existing?.actorUserId !== args.actorUserId ||
    existing.intentId !== args.intentId ||
    existing.messageId !== args.item.id ||
    (existing.intentDigest ??
      (existing.item && computerWaitDigest(existing.runtimeId, existing.item))) !== intentDigest
  )
    throw computerWaitConflict()

  return existing
}

/** The queue entry's pointer to its record: the record, not the entry, decides whether it runs. */
export function stampComputerWait(
  item: PendingUserMessage,
  wait: Pick<ComputerWait, '_id' | 'expiresAt' | 'runtimeLabel' | 'queueSequence'>,
): PendingUserMessage {
  return {
    id: item.id,
    source: 'app.computer_wait',
    actorUserId: item.actorUserId,
    renderedText: '',
    receivedAt: item.receivedAt,
    ...(typeof wait.queueSequence === 'number' ? { queueSequence: wait.queueSequence } : {}),
    ...(item.chat
      ? {
          chat: {
            streamId: item.chat.streamId,
            message: { id: item.id, role: 'user', parts: [] },
            locale: item.chat.locale,
            localTools: false,
          },
        }
      : {}),
    computerWait: {
      waitId: wait._id,
      expiresAt: wait.expiresAt.toISOString(),
      ...(wait.runtimeLabel ? { runtimeLabel: wait.runtimeLabel } : {}),
    },
  }
}

function computerWaitDigest(runtimeId: string, item: PendingUserMessage): string {
  const key = config.auth.jwtSecret

  if (!key)
    throw new AppError(503, 'computer_wait_storage_unavailable', 'Computer waits are unavailable')

  return createHmac('sha256', key)
    .update('mep796/intent/v3\0')
    .update(
      canonicalize({
        runtimeId,
        // Files by group only: what the store reports about them is not part of the intent.
        parts: (item.chat?.message.parts ?? []).map((part) => {
          const upload = unwrapUploadPart(part)

          return upload ? { type: 'transfer-upload', groupId: upload.groupId } : part
        }),
        mentions: item.metadata?.mentions?.map((mention) => mention.id) ?? [],
        locale: item.chat?.locale ?? null,
        ...(item.chat?.initialSessionConfig
          ? { initialSessionConfig: item.chat.initialSessionConfig }
          : {}),
      }),
    )
    .digest('hex')
}

export const computerWaitConflict = () =>
  new AppError(
    409,
    'computer_wait_intent_conflict',
    'This message was already sent another way. Reload the conversation.',
  )

export async function assertNotHeldMessage(teamId: string, sessionId: string, messageId: string) {
  if (await computerWaits().findOne({ teamId, sessionId, messageId }, { projection: { _id: 1 } }))
    throw computerWaitConflict()
}
