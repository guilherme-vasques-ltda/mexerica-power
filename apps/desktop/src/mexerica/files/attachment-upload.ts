export type AttachmentUpload = {
  uploadId: string
  teamId: string
  userId: string
  scope: string
  sessionId?: string
  path: string
}

export type AttachmentProgress = { uploadId: string; percent: number }

export type AttachmentReference = {
  groupId: string
  expiresAt: string
  archive?: boolean
  archiveEntryCount?: number
  files: { fileName: string; size: number | null; status: string }[]
}
