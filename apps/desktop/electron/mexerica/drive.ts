import { BrowserWindow, dialog } from 'electron'

import { downloadUrl } from '../../shared/mexerica/download-url.ts'
import { isNetworkError } from '../../src/api/errors.ts'
import { driveRequest } from '../../src/mexerica/drive/paths.ts'
import { accountFailure, accountSignal, stillCurrent } from '../account-request.ts'
import { agentAccount, AtlasHttpError, callJson, httpRefusal } from '../agent/http.ts'
import { AccountChangedError } from '../auth-session.ts'

import { saveDownload } from './bot-download.ts'
import { failureText } from './failure-text.ts'

import type { DriveOperation, DriveResponse } from '../../src/mexerica/drive/contract.ts'
import type { SignedIn } from '../account-request.ts'
import type { IpcMainInvokeEvent } from 'electron'

/**
 * A connection that broke off anywhere, a transfer or half an answer included, worded for
 * `failureText` as a request with no answer. A refusal, or a disk that is full, stays itself.
 */
function brokenOff(account: SignedIn, error: unknown): unknown {
  const why = accountFailure(account, error)

  if (why instanceof AtlasHttpError || !isNetworkError(why)) return why

  return new Error('backend request failed', { cause: why })
}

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
  const failed = (error: unknown): never => {
    throw brokenOff(account, error)
  }
  const request = () =>
    callJson<{ upload?: unknown }>(
      method,
      path,
      body,
      // The server answers once the bytes are copied, as long as an upload of them may take.
      op.kind === 'copyFile' ? 600_000 : 60_000,
      account,
    ).catch(failed)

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
    await saveDownload(account, url, chosen.filePath).catch(failed)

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
    }).catch(failed)

    const refusal = result.ok ? undefined : await httpRefusal(result)

    if (!refusal) await result.body?.cancel()
    stillCurrent(account)
    if (refusal) throw refusal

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
      return {
        ok: false,
        status: error instanceof AtlasHttpError ? error.status : 0,
        message: failureText(error, 'Drive unavailable'),
      }
    }
  }
