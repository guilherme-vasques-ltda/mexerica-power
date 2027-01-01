// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

type Delivery = {
  requestId: string
  noticeAcceptedAt?: string
  fetchedAt?: string
  answeredAt?: string
}

export type BridgeReceipt = Delivery & {
  linkId: string
  state: 'pending' | 'claimed' | 'recoverable' | 'answered' | 'expired' | 'canceled'
  createdAt?: string
  expiresAt: string
  attempt?: 1 | 2
}

export type BridgeGrant = {
  channel: string
  kind: 'direct' | 'room'
  paused?: boolean
  waiting?: boolean
  delivery?: Delivery
  /** A successful check-in for this conversation. Null means it has never happened. */
  lastCheckInAt?: string | null
  pendingCount?: number
  recoverableCount?: number
  receipts?: BridgeReceipt[]
}

export type ReceiptRequest = {
  kind: 'receipts'
  channel: string
  requestIds: string[]
}

export type BellTestView = {
  status: 'scheduled' | 'accepted' | 'rejected' | 'unreachable'
  scheduledAt: string
  completedAt?: string
}

export type BellView =
  | { configured: false }
  | {
      configured: true
      on: boolean
      /** Only the host of the routine address; the key never comes back. */
      host: string
      state: 'off' | 'idle' | 'rung' | 'missed'
      notifiedAt?: string
      failed?: 'rejected' | 'unreachable'
      /** The failure was for a test notice without any waiting requests to signal. */
      testOnlyFailure?: true
      test?: BellTestView
    }
