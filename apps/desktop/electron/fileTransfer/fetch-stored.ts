// The bytes of a file of a transfer, from the object storage. The web client has its own of this
// (web/fetch-stored.ts): a page cannot ask the storage itself.

export type StoredAt = {
  teamId: string
  sessionId?: string
  groupId: string
  channelId?: string
}

export const fetchStored = (_at: StoredAt, file: { id: string; downloadUrl: string }) =>
  fetch(file.downloadUrl)
