// Saving a file of a transfer in the browser: its bytes, then the browser's own download. Always as
// plain bytes, so what a person or an Agent sent is never opened as a page here.
import { resolveDownloads } from '../electron/fileTransfer/download.ts'

import { fetchStored } from './fetch-stored.ts'

import type { StoredAt } from '../electron/fileTransfer/fetch-stored.ts'

async function save(at: StoredAt, file: { id: string; fileName: string }) {
  const answer = await fetchStored(at, file)

  if (!answer.ok) throw new Error(`Download failed: HTTP ${String(answer.status)}`)
  const url = URL.createObjectURL(
    new Blob([await answer.arrayBuffer()], { type: 'application/octet-stream' }),
  )
  const link = document.createElement('a')

  link.href = url
  link.download = file.fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

const ready = async (at: StoredAt) => {
  const group = await resolveDownloads(at.teamId, at.sessionId, at.groupId, at.channelId)

  return group.files.filter((file) => file.status === 'ready')
}

// The browser keeps its own downloads, so there is no path to show afterwards: `saved: false`.
export const downloadChannels = {
  'fileTransfer:downloadOne': async (_e: unknown, args: StoredAt & { fileId: string }) => {
    const file = (await ready(args)).find((found) => found.id === args.fileId)

    if (!file) throw new Error('File is not ready to download')
    await save(args, file)

    return { saved: false }
  },
  // No archive is made in the page: each file is saved on its own.
  'fileTransfer:downloadAllZip': async (_e: unknown, args: StoredAt) => {
    for (const file of await ready(args)) await save(args, file)

    return { saved: false }
  },
}
