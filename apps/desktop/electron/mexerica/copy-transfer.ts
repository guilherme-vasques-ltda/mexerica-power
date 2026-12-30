import { COPY_TRANSFER_MAX_BYTES } from '../../shared/mexerica/copy-transfer.ts'
import { readCappedBytes } from '../fileTransfer/read-capped.ts'

import { stageCopiedFile } from './copy-transfer-files.ts'

import type { CopyTransferResult, CopyTransferSource } from '../../shared/mexerica/copy-transfer.ts'
import type { TransferGroup } from '../fileTransfer/types.ts'
import type { ClipboardState } from './copy-transfer-clipboard.ts'

type Access = {
  signal: AbortSignal
  resolve: () => Promise<TransferGroup | null>
}

const expiresAt = (group: TransferGroup) =>
  group.expiresAt === undefined ? Infinity : Date.parse(group.expiresAt)

const availableFile = (group: TransferGroup | null, source: CopyTransferSource) =>
  group?.groupId === source.groupId && expiresAt(group) > Date.now()
    ? group.files.find(
        (file) => file.id === source.fileId && file.status === 'ready' && file.downloadUrl,
      )
    : undefined

export function createTransferClipboard(
  directory: () => string,
  write: (path: string) => Promise<void>,
  holdClipboard: () => () => Promise<ClipboardState>,
) {
  let pending: AbortController | undefined
  let commits: Promise<unknown> = Promise.resolve()

  return async function copy(
    source: CopyTransferSource,
    getAccess: () => Promise<Access>,
    page: AbortSignal,
    focused: () => boolean,
  ): Promise<CopyTransferResult> {
    pending?.abort()
    const request = new AbortController()

    pending = request
    const clipboardState = holdClipboard()
    let staged: Awaited<ReturnType<typeof stageCopiedFile>> | undefined
    let copied = false
    let account: AbortSignal | undefined
    let signal = AbortSignal.any([page, request.signal])

    try {
      const access = await getAccess()

      account = access.signal
      signal = AbortSignal.any([signal, access.signal, AbortSignal.timeout(90_000)])
      signal.throwIfAborted()
      const file = availableFile(await access.resolve(), source)

      signal.throwIfAborted()
      if (!file?.downloadUrl) return 'unavailable'
      if ((file.size ?? 0) > COPY_TRANSFER_MAX_BYTES) return 'too-large'
      const response = await fetch(file.downloadUrl, { signal })

      if (!response.ok || !response.body) {
        await response.body?.cancel().catch(() => {})

        return [401, 403, 404, 410].includes(response.status) ? 'unavailable' : 'failed'
      }
      if (Number(response.headers.get('content-length')) > COPY_TRANSFER_MAX_BYTES) {
        await response.body.cancel().catch(() => {})

        return 'too-large'
      }
      const bytes = await readCappedBytes(response.body, COPY_TRANSFER_MAX_BYTES)

      signal.throwIfAborted()
      if (!bytes) return 'too-large'
      if (typeof file.size === 'number' && file.size !== bytes.byteLength) return 'failed'
      const entry = await stageCopiedFile(directory(), file.fileName, bytes)

      staged = entry
      const commit = commits.then(async (): Promise<CopyTransferResult> => {
        signal.throwIfAborted()
        // A still-valid presigned URL does not prove the person can still open the card.
        const current = availableFile(await access.resolve(), source)

        signal.throwIfAborted()
        if (!current || current.fileName !== file.fileName || current.size !== file.size)
          return 'unavailable'
        const state = await clipboardState()

        signal.throwIfAborted()
        if (state !== 'same')
          return state === 'changed' ? 'clipboard-changed' : 'clipboard-unreadable'
        if (!focused()) return 'failed'
        await write(entry.path)
        copied = true
        entry.retainForPaste()

        return 'copied'
      })

      commits = commit.catch(() => {})

      return await commit
    } catch {
      if (request.signal.aborted) return 'superseded'

      return page.aborted || account?.aborted ? 'unavailable' : 'failed'
    } finally {
      if (!copied) await staged?.remove()
      if (pending === request) pending = undefined
    }
  }
}
