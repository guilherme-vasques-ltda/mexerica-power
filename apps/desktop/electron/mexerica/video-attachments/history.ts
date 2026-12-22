import { writeFile } from 'node:fs/promises'

import { BrowserWindow, dialog } from 'electron'

import { stillCurrent } from '../../account-request.ts'
import { agentAccount } from '../../agent/http.ts'
import { requireMainProcessConsent } from '../../consent.ts'
import { t } from '../../main/i18n.ts'
import { attachmentPage } from '../responses-attachment-consent.ts'

import type { IpcMainInvokeEvent } from 'electron'

type HistoryScope = { team: string; conversation: string; owner: string }
type Action = 'save' | 'remove'
const id = /^[a-zA-Z0-9_-]{1,128}$/u
const videoId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u

async function openArchive(event: IpcMainInvokeEvent, context: HistoryScope) {
  const page = attachmentPage(event)
  const account = await agentAccount()

  if (
    !account.userId ||
    context?.owner !== account.userId ||
    typeof context.team !== 'string' ||
    typeof context.conversation !== 'string' ||
    !id.test(context.team) ||
    !id.test(context.conversation)
  )
    throw new Error('Local video is unavailable.')
  const { selectedVideoArchive } = await import('./archive-electron.ts')
  const signal = AbortSignal.any([page, account.signal])
  const check = () => {
    signal.throwIfAborted()
    stillCurrent(account)
  }

  return {
    archive: selectedVideoArchive(),
    scope: {
      hub: account.api,
      account: account.userId,
      team: context.team,
      conversation: context.conversation,
    },
    signal,
    check,
  }
}

export const selectedVideoHistoryChannels = {
  'mexerica:listLocalVideos': async (event: IpcMainInvokeEvent, context: HistoryScope) => {
    try {
      const { archive, scope, check } = await openArchive(event, context)

      return await archive.list(scope, check)
    } catch {
      return []
    }
  },
  'mexerica:localVideoAction': async (
    event: IpcMainInvokeEvent,
    context: HistoryScope,
    message: string,
    action: Action,
  ) => {
    try {
      if (
        typeof message !== 'string' ||
        !videoId.test(message) ||
        (action !== 'save' && action !== 'remove')
      )
        return 'failed'
      const { archive, scope, signal, check } = await openArchive(event, context)

      if (action === 'remove') {
        const title = t('Remove the local video?')
        const approved = await requireMainProcessConsent(
          event.sender,
          {
            title,
            message: title,
            detail: t('This removes the copy kept in this conversation.'),
            confirmLabel: t('Remove'),
          },
          signal,
        )

        if (!approved) return 'cancelled'
        await archive.remove(scope, message, check)

        return 'ok'
      }
      const window = BrowserWindow.fromWebContents(event.sender)

      if (!window) return 'failed'
      const title = t('Save a copy')
      const approved = await requireMainProcessConsent(
        event.sender,
        {
          title,
          message: title,
          detail: t('Mexerica reads the original only on this device.'),
          confirmLabel: t('Save a copy'),
        },
        signal,
      )

      if (!approved) return 'cancelled'
      const clip = await archive.read(scope, message, check)

      if (!clip) return 'failed'
      try {
        const extension =
          clip.mime === 'video/quicktime' ? 'mov' : clip.mime === 'video/webm' ? 'webm' : 'mp4'
        const selection = await dialog.showSaveDialog(window, {
          title,
          defaultPath: `${t('Video')}.${extension}`,
          filters: [{ name: t('Video'), extensions: [extension] }],
        })

        check()
        if (selection.canceled || !selection.filePath) return 'cancelled'
        await writeFile(selection.filePath, clip.bytes, { mode: 0o600, flag: 'wx' })

        return 'ok'
      } finally {
        clip.bytes.fill(0)
      }
    } catch {
      return 'failed'
    }
  },
}
