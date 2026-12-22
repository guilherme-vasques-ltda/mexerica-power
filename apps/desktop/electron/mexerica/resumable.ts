// The normal send's uploads go by parts too, and a file whose connection dropped keeps its place on
// the server for the message this device then keeps (MEP-725).
import { UPLOAD_OFFLINE } from '../../src/mexerica/files/upload-offline'
import { call } from '../atlas/client'
import { atlasErrorInfo } from '../atlas/error'

import { DeliveryFailure } from './delivery-failure'
import { uploadInParts } from './upload-parts'

import type { SignedIn } from '../account-request'
import type { LocalEntry, PostTransfer, TransferSlot } from '../fileTransfer/types'
import type { UploadTransfer } from '../fileTransfer/upload'

/** Joining a large file's parts takes the store longer than an ordinary request. */
const TRANSFER_TIMEOUT_MS = 60_000

/** Create, parts and finalize as one account; a refusal carries its status, a lost connection 0. */
export const uploadPost =
  (account: SignedIn): PostTransfer =>
  async <T>(teamId: string, sessionId: string | undefined, suffix: string, body?: unknown) => {
    const team = `/teams/${encodeURIComponent(teamId)}/file-transfers${suffix}`
    let status = 0

    try {
      return await call<T>(
        'POST',
        sessionId ? `/agent-sessions/${encodeURIComponent(sessionId)}${team}` : team,
        body,
        {
          account,
          retry: false,
          noRedirect: true,
          timeoutMs: TRANSFER_TIMEOUT_MS,
          onHttpError: (code) => {
            status = code
          },
        },
      )
    } catch (error) {
      throw new DeliveryFailure(status, atlasErrorInfo(error).code)
    }
  }

const unfinished = new Map<string, TransferSlot>()
const keyOf = ({ path, size }: Pick<LocalEntry, 'path' | 'size'>) => `${String(size)}:${path}`

/** Where a file of the last send stopped, once: the message kept for it takes it over. */
export function unfinishedTransfer(entry: Pick<LocalEntry, 'path' | 'size'>) {
  const slot = unfinished.get(keyOf(entry))

  unfinished.delete(keyOf(entry))

  return slot
}

export const resumableTransfer =
  (
    account: SignedIn,
    { signal, progress }: { signal?: AbortSignal; progress?: (percent: number) => void } = {},
  ): UploadTransfer =>
  async (entries, { teamId, sessionId, label }) => {
    const only = entries.length === 1 ? entries[0] : undefined
    const group = await uploadInParts(entries, {
      teamId,
      sessionId,
      label,
      post: uploadPost(account),
      signal: signal ? AbortSignal.any([signal, account.signal]) : account.signal,
      progress,
      slot: only && unfinished.get(keyOf(only)),
      save: (slot) => {
        if (!only) return
        if (unfinished.size > 50) unfinished.clear()
        if (slot) unfinished.set(keyOf(only), slot)
        else unfinished.delete(keyOf(only))
      },
    }).catch((error: unknown) => {
      throw error instanceof DeliveryFailure && error.passing ? new Error(UPLOAD_OFFLINE) : error
    })

    if (only) unfinished.delete(keyOf(only))

    return group
  }
