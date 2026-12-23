import { attachmentBatch } from './attachmentBatch.ts'
import { fileNameFromPath } from './textUtils.ts'

import { isUploadOffline } from '../../../../shared/mexerica/upload-offline.ts'

import type { TransferUploadPart } from './parts.ts'
import type { AttachmentProgress } from '../../../mexerica/files/attachment-upload.ts'

const drafts = new Map<string, ReturnType<typeof attachmentBatch>>()

export function attachmentDraftActions(id: string) {
  return drafts.get(id)
}

export async function runAttachmentDraft(input: {
  id: string
  teamId: string
  userId: string
  sessionId?: string
  paths: string[]
  changed: (part: TransferUploadPart) => void
}) {
  const scope = await window.api.mexericaAttachmentScope(input.userId)
  let lost: (error: unknown) => void = () => {}
  const connectionLost = new Promise<never>((_, reject) => {
    lost = reject
  })

  connectionLost.catch(() => {})
  const progressById = new Map<string, (n: number) => void>()
  const unsubscribe = window.api.onMexericaAttachmentProgress((value) => {
    const event = value as AttachmentProgress

    progressById.get(event.uploadId)?.(event.percent)
  })
  const batch = attachmentBatch(input.paths, {
    async upload(path, signal, progress) {
      const uploadId = crypto.randomUUID()
      const cancel = () => void window.api.mexericaCancelAttachment(uploadId).catch(() => {})

      signal.throwIfAborted()
      progressById.set(uploadId, progress)
      signal.addEventListener('abort', cancel, { once: true })
      try {
        return await window.api.mexericaUploadAttachment({
          uploadId,
          teamId: input.teamId,
          userId: input.userId,
          sessionId: input.sessionId,
          scope,
          path,
        })
      } catch (error) {
        if (isUploadOffline(error)) lost(error)
        throw error
      } finally {
        progressById.delete(uploadId)
        signal.removeEventListener('abort', cancel)
      }
    },
    changed() {
      const files = batch.files().flatMap((file, index) =>
        file.status === 'removed'
          ? []
          : [
              {
                fileName: fileNameFromPath(file.path),
                size: null,
                status: file.status,
                ...(file.percent === undefined ? {} : { progress: file.percent }),
                draftIndex: index,
              },
            ],
      )

      input.changed({
        type: 'transfer-upload',
        groupId: '',
        draftId: input.id,
        status: 'uploading',
        files,
      })
    },
  })

  drafts.set(input.id, batch)
  try {
    const references = await Promise.race([batch.start(), connectionLost])

    if ((await window.api.mexericaAttachmentScope(input.userId)) !== scope)
      throw new Error('Attachment scope changed')

    return {
      scope,
      parts: references.map(
        ({ groupId, archive, archiveEntryCount, files }): TransferUploadPart => ({
          type: 'transfer-upload',
          groupId,
          status: 'ready',
          files,
          ...(archive ? { archive: true } : {}),
          ...(archiveEntryCount !== undefined ? { archiveEntryCount } : {}),
        }),
      ),
    }
  } finally {
    drafts.delete(input.id)
    unsubscribe()
  }
}
