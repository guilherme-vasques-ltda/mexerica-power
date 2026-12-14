import { createHash, randomUUID } from 'node:crypto'
import { open } from 'node:fs/promises'

import type { OfflineAttachment } from '../../src/mexerica/files/offline-outbox.ts'

async function fingerprint(path: string): Promise<Omit<OfflineAttachment, 'path' | 'uploadId'>> {
  const handle = await open(path, 'r')

  try {
    const before = await handle.stat()

    if (!before.isFile()) throw new Error('Choose a file')
    const hash = createHash('sha256')
    let bytes = 0

    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      const block = chunk as Buffer

      bytes += block.length
      if (bytes > before.size) throw new Error('The selected file changed')
      hash.update(block)
    }
    const after = await handle.stat()

    if (
      bytes !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs ||
      after.size !== before.size
    )
      throw new Error('The selected file changed')

    return { size: before.size, mtimeMs: before.mtimeMs, sha256: hash.digest('hex') }
  } finally {
    await handle.close()
  }
}

export async function snapshotOfflineAttachment(path: string): Promise<OfflineAttachment> {
  try {
    return offlineAttachmentMetadata({ path, uploadId: randomUUID(), ...(await fingerprint(path)) })
  } catch {
    throw new Error('The selected file could not be queued')
  }
}

export function offlineAttachmentMetadata({
  path,
  uploadId,
  size,
  mtimeMs,
  sha256,
}: OfflineAttachment): OfflineAttachment {
  return { path, uploadId, size, mtimeMs, sha256 }
}

export async function verifyOfflineAttachment(item: OfflineAttachment) {
  const current = await fingerprint(item.path).catch(() => null)

  if (
    !current ||
    current.size !== item.size ||
    current.mtimeMs !== item.mtimeMs ||
    current.sha256 !== item.sha256
  )
    throw new Error('The selected file changed')
}
