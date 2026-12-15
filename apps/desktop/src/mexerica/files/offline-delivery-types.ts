import type { OfflineAttachment } from './offline-outbox.ts'

export type DeliveryScope = { device: string; hub: string; user: string; team: string }
export type StoredUpload = {
  id: string
  uploadId: string
  length: number
  sha256: string
  expiresAt: number
}
export type Entry = {
  selection: OfflineAttachment
  status: 'pending' | 'ready' | 'unconfirmed' | 'changed' | 'expired'
  upload?: StoredUpload
}
export type DeliveryDraft = {
  scope: DeliveryScope
  id: string
  conversationId: string
  text: string
  status: 'waiting' | 'unconfirmed'
  revision: number
  files: Entry[]
  execution?: DeliveryExecution
}
type Submission = {
  id: string
  conversationId: string
  text: string
  groups: string[]
  execution?: DeliveryExecution
}
export type DeliveryExecution = { runtime: string; model?: string; mode: 'auto' | 'bypass' }

type Receipt = { type: 'accepted'; receipt: string } | { type: 'unknown' | 'not_seen' }
type UploadProbe =
  { type: 'confirmed'; upload: StoredUpload } | { type: 'unknown' | 'retry_authorized' }
type DraftStore = {
  create(scope: DeliveryScope, draft: DeliveryDraft): Promise<boolean>
  list(scope: DeliveryScope): Promise<DeliveryDraft[]>
  replace(scope: DeliveryScope, draft: DeliveryDraft, expectedRevision: number): Promise<boolean>
  remove(scope: DeliveryScope, id: string, expectedRevision: number): Promise<boolean>
}
type DeliveryServer = {
  capabilities(scope: DeliveryScope): Promise<{ uploads?: unknown; receipts?: unknown }>
  verifyLocal(selection: OfflineAttachment): Promise<boolean>
  verifyUpload(
    scope: DeliveryScope,
    conversation: string,
    file: OfflineAttachment,
  ): Promise<UploadProbe>
  transfer(
    scope: DeliveryScope,
    conversation: string,
    file: OfflineAttachment,
    progress: (percent: number) => void,
    signal: AbortSignal,
  ): Promise<StoredUpload>
  receipt(scope: DeliveryScope, conversation: string, id: string): Promise<Receipt>
  submit(scope: DeliveryScope, intent: Submission): Promise<Receipt>
}
export type DeliveryPorts = {
  now: () => number
  online: () => boolean
  scope(): DeliveryScope | null
  id: () => string
  store: DraftStore
  server: DeliveryServer
  progress?(id: string, uploadId: string, percent: number): void
}
