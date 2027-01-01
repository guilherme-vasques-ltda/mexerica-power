// Stands in for electron/fileTransfer/fetch-stored.ts: the page's own server reads the file. It is
// told which of the API's routes names it, never an address.
import { API_ORIGIN } from './api-origin.ts'

import type { StoredAt } from '../electron/fileTransfer/fetch-stored.ts'

function routeOf({ teamId, sessionId, groupId, channelId }: StoredAt): string {
  const [team, group] = [encodeURIComponent(teamId), encodeURIComponent(groupId)]

  if (channelId)
    return `/agent/channels/${encodeURIComponent(channelId)}/attachments/${group}?teamId=${team}`
  const conversation = sessionId ? `/agent-sessions/${encodeURIComponent(sessionId)}` : ''

  return `${conversation}/teams/${team}/file-transfers/${group}/download`
}

export const fetchStored = (at: StoredAt, file: { id: string }) =>
  fetch(
    `${API_ORIGIN}/web-file?from=${encodeURIComponent(routeOf(at))}&file=${encodeURIComponent(file.id)}`,
  )
