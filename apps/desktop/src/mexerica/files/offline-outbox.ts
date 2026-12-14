export type OutboxLocation = {
  userId: string
  teamId: string
  sessionId: string
}

export type OfflineAttachment = {
  uploadId: string
  path: string
  size: number
  mtimeMs: number
  sha256: string
}

export type OutboxItem = {
  id: string
  text: string
  state: 'offline' | 'unconfirmed'
}

export type OutboxCommand =
  | { type: 'list' }
  | { type: 'enqueue'; text: string }
  | { type: 'claim' | 'discard' | 'reconcile'; id: string }

export type OutboxReply = { items: OutboxItem[]; claimed?: { item: OutboxItem; scope: string } }
