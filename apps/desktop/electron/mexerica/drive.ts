import { BrowserWindow, dialog } from 'electron'

import { driveRequest } from '../../src/mexerica/drive/paths.ts'
import { downloadUrl } from '../../shared/mexerica/download-url.ts'
import { accountFailure, accountSignal, stillCurrent } from '../account-request.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'
import { AccountChangedError } from '../auth-session.ts'

import { saveDownload } from './bot-download.ts'

import type { DriveOperation, DriveResponse } from '../../src/mexerica/drive/contract.ts'
import type { IpcMainInvokeEvent } from 'electron'

/** Hold the same identity across the dialog, storage ticket and actual transfer. */
async function execute(
  event: IpcMainInvokeEvent,
  teamId: string,
  op: DriveOperation,
  savedName: (name: string) => string,
) {
  const { method, path, body } = driveRequest(teamId, op)
  const account = await agentAccount()

  // Unknown until the startup check; from then on, files chosen by one account stay its own.
  if (op.kind === 'upload' && account.userId && account.userId !== op.userId)
    throw new AccountChangedError()
  const request = () => callJson<{ upload?: unknown }>(method, path, body, 60_000, account)

  if (op.kind === 'download') {
    const parent = BrowserWindow.fromWebContents(event.sender)
    const options = { defaultPath: savedName(op.name) }
    const chosen = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options)

    if (chosen.canceled || !chosen.filePath) return false
    stillCurrent(account)
    const url = downloadUrl(await request(), account.api)

    if (!url) throw new Error('Invalid download URL')
    await saveDownload(account, url, chosen.filePath)

    return true
  }
  if (op.kind === 'upload') {
    const url = downloadUrl((await request()).upload, account.api)

    if (!url) throw new Error('Invalid upload URL')
    const result = await fetch(url, {
      method: 'PUT',
      body: op.bytes,
      redirect: 'error',
      signal: accountSignal(account, 600_000),
    }).catch((error: unknown) => {
      throw accountFailure(account, error)
    })

    await result.body?.cancel()
    stillCurrent(account)
    if (!result.ok) throw new AtlasHttpError('Upload failed', result.status)

    return true
  }

  return request()
}

export const driveHandler =
  (savedName: (name: string) => string) =>
  async (event: IpcMainInvokeEvent, teamId: string, op: DriveOperation): Promise<DriveResponse> => {
    try {
      return { ok: true, value: await execute(event, teamId, op, savedName) }
    } catch (error) {
      // Electron does not preserve status on thrown IPC errors. The editor needs 409 for merge.
      if (error instanceof AtlasHttpError)
        return { ok: false, status: error.status, message: error.message }

      // Named, so the page keeps quiet about an account that is gone (its isAccountGone).
      const gone =
        error instanceof AccountChangedError ||
        (error instanceof Error && error.message === 'Not signed in')

      return { ok: false, status: 0, message: gone ? String(error) : 'Drive unavailable' }
    }
  }
