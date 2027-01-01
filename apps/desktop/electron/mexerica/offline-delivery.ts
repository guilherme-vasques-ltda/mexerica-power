// How a message kept without a connection reaches the server (MEP-725): what the server can take,
// whether it already has the message, the files it is missing, and the send itself.
import { MACHINE_MEMORY_FULL, machineMemoryRefusal } from '../../shared/mexerica/machine-memory'
import { announcesOfflineSend } from '../../src/mexerica/queue/contract'
import { chatHeaders, CLIENT_CAPABILITIES } from '../agent/chat-request'
import { call } from '../atlas/client'
import { atlasErrorInfo } from '../atlas/error'
import { readDeviceIdentity } from '../main/device-identity'
import { beginWorkspaceTurn } from '../project-workspaces/turns'

import { DeliveryFailure, refusedDelivery } from './delivery-failure'
import { agentHere, engineHold } from './engine-hold'
import { rememberOfflineSend } from './offline-announced'
import { uploadPost } from './resumable'
import { uploadInParts } from './upload-parts'

import type { KeptSend, OutboxScope } from './offline-outbox'
import type { AttachmentReference } from '../../src/mexerica/files/attachment-upload'
import type { OutboxMessage } from '../../shared/mexerica/offline-outbox'
import type { SignedIn } from '../account-request'

/** A send may take the server this long to store before it answers. */
const POST_TIMEOUT_MS = 45_000

/** `call` as a delivery sees it: the status it was refused with, or 0 for a lost connection. */
async function ask<T>(account: SignedIn, route: string): Promise<T> {
  let status = 0

  try {
    return await call<T>('GET', route, undefined, {
      account,
      retry: false,
      noRedirect: true,
      onHttpError: (code) => {
        status = code
      },
    })
  } catch (error) {
    throw new DeliveryFailure(status, atlasErrorInfo(error).code)
  }
}

export type Sending = SignedIn & { hub: string; userId: string }

export async function announced(account: SignedIn) {
  try {
    const on = announcesOfflineSend(await ask(account, '/agent/mexerica-queue/capabilities'))

    rememberOfflineSend(account, on)

    return on
  } catch (error) {
    if (!(error instanceof DeliveryFailure) || error.status !== 404) throw error
    rememberOfflineSend(account, false)

    return false
  }
}

/** An old server cannot take the message twice safely, so what it already shows decides. */
export async function alreadyThere(
  account: SignedIn,
  { teamId, sessionId }: OutboxScope,
  id: string,
) {
  const path = `/agent/conversations/${encodeURIComponent(sessionId)}`
  const team = `teamId=${encodeURIComponent(teamId)}`
  const [page, pending] = await Promise.all([
    ask<{ messages: { id?: string; role?: string }[] }>(account, `${path}?${team}&tail=100`).catch(
      () => null,
    ),
    ask<{ messages: { id?: string; mine?: boolean }[] }>(account, `${path}/queue?${team}`).catch(
      () => null,
    ),
  ])

  return Boolean(
    page?.messages.some((message) => message.id === id && message.role === 'user') ||
    pending?.messages.some((message) => message.id === id && message.mine === true),
  )
}

const agentOf = ({ request }: Pick<KeptSend, 'request'>) =>
  agentHere(request.runtimeId, readDeviceIdentity().deviceId)

/** The agent's program is being updated. */
export const held = (send: KeptSend) => engineHold.updating(agentOf(send))

export async function post(
  account: Sending,
  { teamId, sessionId }: OutboxScope,
  { id, request }: KeptSend,
  message: OutboxMessage,
  once: boolean,
) {
  const { locale, ...fields } = request
  const release = await beginWorkspaceTurn({
    account,
    teamId,
    sessionId,
    runtimeId: request.runtimeId,
    path: request.workspace?.path,
  }).catch(() => {
    throw new DeliveryFailure(409, 'workspace_unavailable')
  })
  const agent = agentOf({ request })
  const sent = await engineHold.send(agent)

  try {
    const response = await fetch(`${account.api}/agent/chat`, {
      method: 'POST',
      headers: { ...chatHeaders(account), ...(locale ? { 'x-atlas-locale': locale } : {}) },
      redirect: 'error',
      signal: AbortSignal.any([account.signal, AbortSignal.timeout(POST_TIMEOUT_MS)]),
      body: JSON.stringify({
        ...fields,
        id: sessionId,
        teamId,
        messages: [message],
        streamId: id,
        clientCapabilities: CLIENT_CAPABILITIES,
        ...(once ? { sendOnce: true } : {}),
      }),
    }).catch(() => {
      throw new DeliveryFailure(0)
    })

    if (response.ok) {
      // The turn goes on without this reader; the conversation follows it like any other.
      await response.body?.cancel().catch(() => {})

      return
    }
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: string; details?: unknown }
    } | null

    // A full machine answers with the busy AI's code; trying again in a moment does not help it.
    throw refusedDelivery(
      response.status,
      machineMemoryRefusal(body?.error?.details) ? MACHINE_MEMORY_FULL : body?.error?.code,
      agent !== undefined,
    )
  } finally {
    release()
    sent()
  }
}

export async function uploadKept(
  account: Sending,
  scope: OutboxScope,
  send: KeptSend,
  save: () => Promise<unknown>,
  progress: (percent: number) => void,
  signal: AbortSignal,
): Promise<AttachmentReference[]> {
  const total = send.files.reduce((sum, { size }) => sum + size, 0) || 1
  const references: AttachmentReference[] = []
  let before = 0

  for (const file of send.files) {
    const { archiveEntryCount, contentType, name, path, size, transfer } = file
    const sent = before
    const group = await uploadInParts(
      [{ path, relPath: name, fileName: name, size, contentType }],
      {
        teamId: scope.teamId,
        post: uploadPost(account),
        slot: transfer,
        save: async (slot) => {
          file.transfer = slot
          await save()
        },
        signal: AbortSignal.any([signal, account.signal]),
        progress: (percent) =>
          progress(Math.floor(((sent + (size * percent) / 100) / total) * 100)),
      },
    ).catch((error: unknown) => {
      // The account changed under it: the message waits for that account.
      throw account.signal.aborted ? new DeliveryFailure(0) : error
    })

    before += size
    references.push({
      groupId: group.groupId,
      expiresAt: group.expiresAt!,
      files: group.files.map(({ fileName, size: bytes, status }) => ({
        fileName,
        size: bytes,
        status,
      })),
      ...(archiveEntryCount === undefined ? {} : { archive: true, archiveEntryCount }),
    })
  }

  return references
}
