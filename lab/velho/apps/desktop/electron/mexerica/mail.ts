// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// E-mail's requests, each made as the account whose page asked (MEP-1587). Nothing here logs a
// request, and a refusal of an account change keeps only the server's code, never its text.
import { rename, rm, writeFile } from 'node:fs/promises'

import { BrowserWindow, dialog } from 'electron'

import { safeFileName } from '../../shared/mexerica/deliverables-zip.ts'
import { LEGAL_CONSENT_SUPPORT } from '../../shared/mexerica/legal-consent.ts'
import { MAIL_LIMITS } from '../../shared/mexerica/mail-contract.ts'
import { downloadPath, mailRequest, uploadRequest } from '../../shared/mexerica/mail-request.ts'
import { accountFailure, accountSignal, stillCurrent } from '../account-request.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'
import { assertSafeRequestRoute } from '../atlas/request-path.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'
import { backendFailure, tagRequest } from '../fetch-error.ts'

import type {
  Draft,
  MailDownload,
  MailOp,
  MailUpload,
} from '../../shared/mexerica/mail-contract.ts'
import type { SignedIn } from '../account-request.ts'
import type { IpcMainInvokeEvent } from 'electron'

/** A page left open from before an account change must not act as the new account. */
async function accountFor(userId: string): Promise<SignedIn> {
  const account = await agentAccount()

  if (!userId || account.userId !== userId) throw new Error('Mail account changed')

  return account
}

export async function runMail(userId: string, teamId: string, op: MailOp): Promise<unknown> {
  const { method, path, body, timeoutMs } = mailRequest(teamId, op)
  const account = await accountFor(userId)

  try {
    return await callJson(method, path, body, timeoutMs, account)
  } catch (error) {
    if (!(error instanceof AtlasHttpError)) throw error
    // The server has no E-mail, or its flag is off: the page and its button stay hidden.
    if (op.kind === 'state' && error.status === 404) return null
    if (op.kind === 'connect' || op.kind === 'updateAccount')
      throw new AtlasHttpError('Mail account request refused', error.status, error.code)
    throw error
  }
}

async function send(
  account: SignedIn,
  method: 'GET' | 'POST',
  route: string,
  file?: { bytes: Uint8Array; type: string },
): Promise<Response> {
  assertSafeRequestRoute(route)
  const headers: Record<string, string> = {
    authorization: `Bearer ${account.token}`,
    [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
    ...LEGAL_CONSENT_SUPPORT,
    ...(file ? { 'content-type': file.type } : {}),
  }
  const requestId = tagRequest(headers)
  let response: Response

  try {
    response = await fetch(`${account.api}${route}`, {
      method,
      headers,
      redirect: 'error',
      signal: accountSignal(account, 120_000),
      ...(file ? { body: new Uint8Array(file.bytes) } : {}),
    })
    stillCurrent(account)
  } catch (error) {
    // The query carries a file name, which stays out of the log.
    throw backendFailure(accountFailure(account, error), route.split('?')[0], requestId)
  }
  if (response.ok) return response
  const refusal = (await response.json().catch(() => null)) as {
    error?: { code?: string }
  } | null

  throw new AtlasHttpError(`HTTP ${String(response.status)}`, response.status, refusal?.error?.code)
}

export async function attachMail(
  userId: string,
  teamId: string,
  file: MailUpload,
): Promise<{ draft: Draft }> {
  const { path, type } = uploadRequest(teamId, file)
  const account = await accountFor(userId)
  const response = await send(account, 'POST', path, { bytes: file.bytes, type })
  const value = (await response.json()) as { draft: Draft }

  stillCurrent(account)

  return value
}

async function limitedBytes(response: Response): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let total = 0

  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    total += chunk.byteLength
    if (total > MAIL_LIMITS.downloadBytes)
      throw new AtlasHttpError('Attachment too large', 413, 'mail_too_large')
    chunks.push(chunk)
  }

  return Buffer.concat(chunks)
}

/** The name is the sender's: it only suggests what the save dialog shows, and nothing opens. */
export async function downloadMail(
  event: IpcMainInvokeEvent,
  userId: string,
  teamId: string,
  file: MailDownload,
): Promise<boolean> {
  const path = downloadPath(teamId, file)
  const account = await accountFor(userId)
  const parent = BrowserWindow.fromWebContents(event.sender)
  const options = {
    defaultPath: safeFileName(typeof file.name === 'string' ? file.name : '', '', 'attachment'),
  }
  const chosen =
    parent && !parent.isDestroyed()
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options)

  if (chosen.canceled || !chosen.filePath) return false
  stillCurrent(account)
  const bytes = await limitedBytes(await send(account, 'GET', path))
  const temporary = `${chosen.filePath}.${crypto.randomUUID()}.partial`

  try {
    await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 })
    stillCurrent(account)
    await rename(temporary, chosen.filePath)
  } finally {
    await rm(temporary, { force: true })
  }

  return true
}

export const mailChannels = {
  'mexerica:mail': (_event: unknown, userId: string, teamId: string, op: MailOp) =>
    runMail(userId, teamId, op),
  'mexerica:mailAttach': (_event: unknown, userId: string, teamId: string, file: MailUpload) =>
    attachMail(userId, teamId, file),
  'mexerica:mailDownload': (
    event: IpcMainInvokeEvent,
    userId: string,
    teamId: string,
    file: MailDownload,
  ) => downloadMail(event, userId, teamId, file),
}
