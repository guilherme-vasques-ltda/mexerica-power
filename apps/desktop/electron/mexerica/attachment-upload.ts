import { isUploadOffline } from '../../shared/mexerica/upload-offline'
import { signedIn, stillCurrent } from '../account-request'
import { postFileTransfer } from '../atlas/misc'
import { uploadFiles } from '../fileTransfer/upload'

import { attachmentScope } from './draft-scope'
import { offlineSendAnnounced } from './offline-announced'
import { resumableTransfer } from './resumable'

import type { AttachmentUpload } from '../../src/mexerica/files/attachment-upload'
import type { IpcMainInvokeEvent, WebContents } from 'electron'

const active = new WeakMap<WebContents, Map<string, AbortController>>()
const UUID = /^[0-9a-f-]{36}$/u

/** The first message's files, sent before its conversation exists. */
export async function uploadResumable(args: Parameters<typeof uploadFiles>[0]) {
  const account = await signedIn()

  return uploadFiles(
    args,
    undefined,
    offlineSendAnnounced(account) ? resumableTransfer(account) : undefined,
  )
}

export const attachmentUploadChannels = {
  'mexerica:attachmentScope': async (_: unknown, userId: string) => {
    const account = await signedIn()

    if (account.userId !== userId) throw new Error('Attachment scope changed')

    return attachmentScope(account)
  },
  'mexerica:uploadAttachment': async (
    { sender }: IpcMainInvokeEvent,
    request: AttachmentUpload,
  ) => {
    if (!UUID.test(request.uploadId) || !request.path || request.path.length > 8192)
      throw new Error('Invalid attachment')
    const jobs = active.get(sender) ?? new Map<string, AbortController>()

    if (jobs.has(request.uploadId) || jobs.size >= 24) throw new Error('Attachment upload busy')
    const controller = new AbortController()
    const gone = () => controller.abort()

    jobs.set(request.uploadId, controller)
    active.set(sender, jobs)
    sender.once('destroyed', gone)
    try {
      const account = await signedIn()

      if (
        account.userId !== request.userId ||
        attachmentScope(account) !== request.scope ||
        sender.isDestroyed()
      )
        throw new Error('Attachment scope changed')
      const signal = AbortSignal.any([account.signal, controller.signal])
      const progress = (percent: number) => {
        if (!signal.aborted && !sender.isDestroyed())
          sender.send('mexerica:attachmentProgress', { uploadId: request.uploadId, percent })
      }
      const question = request.answer

      if (
        question &&
        (!request.sessionId ||
          !question.requestId ||
          question.requestId.length > 200 ||
          !Number.isSafeInteger(question.revision) ||
          question.revision < 0 ||
          !Number.isInteger(question.index) ||
          question.index < 0 ||
          question.index > 3)
      )
        throw new Error('Invalid answer attachment')

      const label =
        question &&
        `mexerica:answer:${String(question.revision)}:${String(question.index)}:${question.requestId}`
      const result = await uploadFiles(
        { teamId: request.teamId, sessionId: request.sessionId, filePaths: [request.path] },
        {
          signal,
          post: (teamId, sessionId, suffix, body) => {
            signal.throwIfAborted()

            return postFileTransfer(
              teamId,
              sessionId,
              suffix,
              label && !suffix ? { ...(body as object), label } : body,
              account,
            )
          },
          progress,
        },
        !question && offlineSendAnnounced(account)
          ? resumableTransfer(account, { signal, progress })
          : undefined,
      )

      stillCurrent(account)
      signal.throwIfAborted()
      if (!result.expiresAt || result.files.length !== 1 || result.files[0]?.status !== 'ready')
        throw new Error('Attachment was not confirmed')

      return {
        groupId: result.groupId,
        expiresAt: result.expiresAt,
        archive: result.archive,
        archiveEntryCount: result.archiveEntryCount,
        files: result.files.map(({ fileName, size, status }) => ({ fileName, size, status })),
      }
    } catch (error) {
      if (isUploadOffline(error)) throw error
      throw new Error('Attachment upload did not complete', { cause: error })
    } finally {
      jobs.delete(request.uploadId)
      sender.removeListener('destroyed', gone)
    }
  },
  'mexerica:cancelAttachment': ({ sender }: IpcMainInvokeEvent, id: string) => {
    active.get(sender)?.get(id)?.abort()
  },
}
