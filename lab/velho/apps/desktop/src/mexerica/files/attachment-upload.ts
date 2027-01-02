import type {
  OutboxCommand,
  OutboxLocation,
  OutboxReply,
} from '../../../shared/mexerica/offline-outbox'

export type AttachmentUpload = {
  uploadId: string
  teamId: string
  userId: string
  scope: string
  sessionId?: string
  path: string
  answer?: { requestId: string; revision: number; index: number }
}

export type AttachmentProgress = { uploadId: string; percent: number }

export type AttachmentReference = {
  groupId: string
  expiresAt: string
  archive?: boolean
  archiveEntryCount?: number
  files: { fileName: string; size: number | null; status: string }[]
}

export type DraftWindowApi = {
  mexericaAttachmentScope(userId: string): Promise<string>
  mexericaOfflineOutbox(
    location: OutboxLocation,
    command: OutboxCommand,
    scope: string,
  ): Promise<OutboxReply>
  onMexericaOutboxDelivered(cb: (payload: unknown) => void): () => void
  mexericaUploadAttachment(request: AttachmentUpload): Promise<AttachmentReference>
  mexericaCancelAttachment(id: string): Promise<void>
  onMexericaAttachmentProgress(cb: (payload: unknown) => void): () => void
}
