import { createHash } from 'node:crypto'

import { db } from '@/lib/db'

import type { Collection } from 'mongodb'

// The delivery collection and its keys, shared by idempotency.ts and the modules it re-exports.
export type BotDispatchProvider = 'github' | 'linear'
export type BotDispatchDeliveryStatus = 'pending' | 'dispatched' | 'confirmed'
export type BotDispatchConfirmationState = 'none' | 'claiming' | 'posted'

export type BotDispatchDeliveryKey = {
  provider: BotDispatchProvider
  deliveryId: string
  resourceKey: string
  botId: string
}

export type BotDispatchDeliveryDoc = BotDispatchDeliveryKey & {
  _id: string
  teamId: string
  ownerId: string
  status: BotDispatchDeliveryStatus
  admittedBy?: 'bot_dispatch' | 'resource_webhook'
  jobId?: string
  leaseToken?: string
  leaseExpiresAt?: Date
  sessionId?: string
  confirmationState?: BotDispatchConfirmationState
  confirmationLeaseToken?: string
  confirmationLeaseExpiresAt?: Date
  confirmationAttempted?: true
  confirmationAttemptedAt?: Date
  commentId?: string
  createdAt: Date
  updatedAt: Date
}

export class BotDispatchTransientError extends Error {
  readonly handledSessionIds?: ReadonlySet<string>
  readonly skipAllResourceWakes?: boolean

  constructor(
    message: string,
    context?: { handledSessionIds?: ReadonlySet<string>; skipAllResourceWakes?: boolean },
  ) {
    super(message)
    this.name = 'BotDispatchTransientError'
    this.handledSessionIds = context?.handledSessionIds
    this.skipAllResourceWakes = context?.skipAllResourceWakes
  }
}

// Literal collection name so MEP-183 registry.test.ts tracks it.
export const botDispatchDeliveries = (): Collection<BotDispatchDeliveryDoc> =>
  db().collection<BotDispatchDeliveryDoc>('mexerica_bot_dispatch_deliveries')

export function buildDeliveryKey(input: BotDispatchDeliveryKey): string {
  return createHash('sha256')
    .update(JSON.stringify([input.provider, input.deliveryId, input.resourceKey, input.botId]))
    .digest('hex')
}

export function buildSessionDeliveryKey(
  provider: BotDispatchProvider,
  deliveryId: string,
  sessionId: string,
): string {
  return createHash('sha256')
    .update(JSON.stringify(['session-delivery', provider, deliveryId, sessionId]))
    .digest('hex')
}
