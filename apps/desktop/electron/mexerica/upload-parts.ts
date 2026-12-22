// Sends a file in parts and goes on from the ones the store already has (MEP-725).
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'

import { DeliveryFailure } from './delivery-failure.ts'

import type {
  CreatedTransfer,
  LocalEntry,
  PostTransfer,
  TransferGroup,
  TransferSlot,
} from '../fileTransfer/types.ts'

type Part = { number: number; offset: number; size: number; uploadUrl?: string }
type Parts = { contentType: string | null; parts: Part[] }

const AT_ONCE = 3
/** Rounds in a row that may bring nothing new before the connection counts as lost. */
const IDLE_ROUNDS = 3

export type PartsUpload = {
  teamId: string
  sessionId?: string
  label?: string
  post: PostTransfer
  slot?: TransferSlot
  /** Kept before the first byte goes, so a later try finds the same place on the server. */
  save?: (slot: TransferSlot | undefined) => Promise<void> | void
  signal?: AbortSignal
  progress?: (percent: number) => void
  send?: typeof fetch
  wait?: (ms: number) => Promise<unknown>
  now?: () => number
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function putPart(
  entry: LocalEntry,
  part: Part,
  contentType: string | null,
  { signal, send = fetch }: PartsUpload,
  sent: (bytes: number) => void,
) {
  const file = part.size
    ? createReadStream(entry.path, { start: part.offset, end: part.offset + part.size - 1, signal })
    : null
  let bytes = 0
  const body = async function* () {
    for await (const chunk of file!) {
      bytes += (chunk as Buffer).byteLength
      yield chunk as Buffer
      sent(bytes)
    }
    // Longer files are cut at the part; a shorter one is no longer the file that was picked.
    if (bytes !== part.size) throw new DeliveryFailure(400, 'file_changed')
  }

  try {
    const response = await send(part.uploadUrl!, {
      method: 'PUT',
      headers: {
        'Content-Length': String(part.size),
        ...(contentType ? { 'Content-Type': contentType } : {}),
      },
      signal,
      body: file ? body() : new Uint8Array(),
      duplex: 'half',
      redirect: 'error',
    } as RequestInit)

    await response.body?.cancel().catch(() => {})
    if (!response.ok) throw new DeliveryFailure(response.status)
  } catch (error) {
    signal?.throwIfAborted()
    const size = await stat(entry.path).then(
      (now) => now.size,
      () => -1,
    )

    if (size !== entry.size) throw new DeliveryFailure(400, 'file_changed')
    throw error instanceof DeliveryFailure ? error : new DeliveryFailure(0)
  } finally {
    file?.destroy()
  }
}

async function sendFile(
  entry: LocalEntry,
  partsOf: () => Promise<Parts>,
  options: PartsUpload,
  sent: (bytes: number) => void,
) {
  const { signal, wait = pause } = options
  let left = Infinity

  for (let idle = 0; ;) {
    signal?.throwIfAborted()
    const { contentType, parts } = await partsOf()
    const missing = parts.filter((part) => part.uploadUrl)
    const going = new Map<number, number>()
    let held = entry.size - missing.reduce((sum, { size }) => sum + size, 0)
    const report = () => sent(held + [...going.values()].reduce((sum, n) => sum + n, 0))
    let failure: unknown

    report()
    if (!missing.length) return
    idle = missing.length < left ? 0 : idle + 1
    left = missing.length
    const queue = [...missing]

    await Promise.all(
      Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
        for (let part = queue.shift(); part && !failure; part = queue.shift()) {
          const { number, size } = part

          try {
            await putPart(entry, part, contentType, options, (bytes) => {
              going.set(number, bytes)
              report()
            })
            held += size
          } catch (error) {
            failure ??= error
          }
          going.delete(number)
          report()
        }
      }),
    )
    signal?.throwIfAborted()
    if (failure instanceof DeliveryFailure && failure.code === 'file_changed') throw failure
    // A file of one part is not listed back, so it is done once the store took it.
    if (!failure && parts.length === 1) return
    if (failure && idle >= IDLE_ROUNDS) throw new DeliveryFailure(0)
    if (!failure && idle >= IDLE_ROUNDS) throw new DeliveryFailure(502)
    if (failure) await wait(1000 * 2 ** idle)
  }
}

/** Uploads `entries` as one transfer; only what the server is missing leaves the device. */
export async function uploadInParts(
  entries: LocalEntry[],
  options: PartsUpload,
): Promise<TransferGroup> {
  const { teamId, sessionId, label, post, save, signal, progress, now = Date.now } = options
  let slot = options.slot && Date.parse(options.slot.expiresAt) > now() ? options.slot : undefined
  const total = entries.reduce((sum, { size }) => sum + size, 0)
  const done = new Map<string, number>()
  let last = -1
  const report = (relPath: string, bytes: number) => {
    done.set(relPath, bytes)
    const percent = total
      ? Math.floor(([...done.values()].reduce((sum, n) => sum + n, 0) / total) * 100)
      : 100

    if (percent <= last) return
    last = percent
    progress?.(percent)
  }

  for (let restarted = false; ; restarted = true) {
    signal?.throwIfAborted()
    if (!slot) {
      const created = await post<CreatedTransfer>(teamId, sessionId, '', {
        direction: 'upload',
        ...(label ? { label } : {}),
        files: entries.map(({ fileName, relPath, size, contentType }) => ({
          fileName,
          relPath,
          size,
          contentType,
        })),
      })

      slot = {
        groupId: created.groupId,
        expiresAt: created.expiresAt,
        files: created.files.map(({ id, relPath }) => ({ id, relPath })),
      }
      await save?.(slot)
    }
    const { groupId, expiresAt, files } = slot

    try {
      for (const entry of entries) {
        const id = files.find(({ relPath }) => relPath === entry.relPath)?.id

        if (!id) throw new DeliveryFailure(404)
        await sendFile(
          entry,
          () => post<Parts>(teamId, sessionId, `/${groupId}/files/${id}/parts`),
          options,
          (bytes) => report(entry.relPath, bytes),
        )
      }
      const group = await post<TransferGroup>(teamId, sessionId, `/${groupId}/finalize`)

      if (group.files.every(({ status }) => status === 'ready'))
        return { ...group, archive: false, expiresAt }
      if (restarted) throw new DeliveryFailure(502)
    } catch (error) {
      const gone = error instanceof DeliveryFailure && [404, 410].includes(error.status)

      if (!gone || restarted) throw error
    }
    // The server no longer has this transfer, or could not close it: once, from the start.
    slot = undefined
    await save?.(undefined)
  }
}
