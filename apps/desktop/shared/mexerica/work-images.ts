export type WorkImage = {
  id: string
  groupId: string
  sessionId: string
  source: string
  fileName: string
  contentType: string
  receivedAt: string
  expiresAt: string
}

export type WorkImagePage = {
  readAt: string
  next: string | null
  images: WorkImage[]
}
