// Open IMAP connections, one per account, kept for a short while. The account's password never leaves here.
import { ImapFlow } from 'imapflow'

import { AppError } from '@/lib/errors'

import { markReconnect, passwordOf } from './accounts'
import { mailErrors } from './errors'
import { limitAnswers } from './imap-limits'
import { NETWORK_TIMEOUT_MS, dialPublic } from './network'

import type { ImapRow } from './accounts'
import type { MailDial } from './network'

const IDLE_MS = 60_000
const MB = 1024 * 1024
/** One answer. The largest attachment (`LIMITS.downloadBytes`) still fits when it comes in one piece. */
const ANSWER = {
  maxLineLength: 8 * MB,
  maxLiteralSize: 36 * MB,
  maxResponseSize: 40 * MB,
  maxResponseTokens: 200_000,
}
/** Everything the server says until it accepts the sign-in, and then for one piece of work. */
const SIGN_IN_BYTES = MB
const WORK_BYTES = 8 * MB

/** Work that reads the content of a message. */
export const CONTENT_BYTES = 64 * MB
const METER_MS = 50

/** How much the server may have sent, in all, by now. */
type Room = { bytes: number }

type Entry = {
  revision: number
  client: Promise<ImapFlow>
  busy: number
  room: Room
  /** Closes the connection, even one still being made. */
  close: () => void
  idle?: ReturnType<typeof setTimeout>
}

const isSignInFailure = (error: unknown) =>
  (error as { authenticationFailed?: unknown } | null)?.authenticationFailed === true

async function connect(
  row: ImapRow,
  dial: MailDial,
  gone: AbortSignal,
  room: Room,
  close: () => void,
): Promise<ImapFlow> {
  const target = await dial(row.imap)

  if (gone.aborted) throw mailErrors.unreachable()
  const client = new ImapFlow({
    host: target.address,
    port: target.port,
    secure: target.secure,
    ...(target.secure ? {} : { doSTARTTLS: true }),
    servername: target.tls.servername,
    tls: { ...target.tls, minVersion: 'TLSv1.2' },
    auth: { user: row.username, pass: passwordOf(row) },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: NETWORK_TIMEOUT_MS,
    greetingTimeout: NETWORK_TIMEOUT_MS,
    socketTimeout: 2 * NETWORK_TIMEOUT_MS,
    ...ANSWER,
  })

  limitAnswers(client)
  const meter = setInterval(() => {
    if (client.stats().received > room.bytes) close()
  }, METER_MS)

  // Without a listener a dropped connection would end the process; the next call reconnects.
  client.on('error', () => {})
  client.once('close', () => {
    clearInterval(meter)
  })
  const closed = new Promise<never>((_resolve, reject) => {
    gone.addEventListener(
      'abort',
      () => {
        clearInterval(meter)
        client.close()
        reject(mailErrors.unreachable())
      },
      { once: true },
    )
  })

  await Promise.race([client.connect(), closed])

  return client
}

export function createImapPool(dial: MailDial = dialPublic) {
  const entries = new Map<string, Entry>()

  function drop(id: string, entry = entries.get(id)) {
    if (!entry) return
    if (entries.get(id) === entry) entries.delete(id)
    clearTimeout(entry.idle)
    entry.close()
  }

  async function acquire(
    row: ImapRow,
    signal: AbortSignal,
  ): Promise<{ entry: Entry; client: ImapFlow }> {
    const current = entries.get(row._id)

    if (current?.revision === row.revision) {
      const client = await current.client.catch(() => undefined)

      if (client?.usable) return { entry: current, client }
    }
    if (current && entries.get(row._id) === current) drop(row._id, current)
    let entry = entries.get(row._id)

    if (entry?.revision !== row.revision) {
      const gone = new AbortController()
      const room = { bytes: SIGN_IN_BYTES }
      const opened: Entry = {
        revision: row.revision,
        client: connect(row, dial, gone.signal, room, () => {
          drop(row._id, opened)
        }),
        busy: 0,
        room,
        close: () => {
          signal.removeEventListener('abort', off)
          gone.abort()
        },
      }
      const off = () => {
        drop(row._id, opened)
      }

      signal.addEventListener('abort', off, { once: true })
      entries.set(row._id, opened)
      entry = opened
    }

    return { entry, client: await entry.client }
  }

  /**
   * Runs `work` on the account's connection. `signal` belongs to the running plugin: switching it off
   * closes the connection, idle or not. So does a server that sends more than `maxBytes` for it.
   */
  async function use<T>(
    row: ImapRow,
    signal: AbortSignal,
    work: (client: ImapFlow) => Promise<T>,
    maxBytes = WORK_BYTES,
  ): Promise<T> {
    const limit = AbortSignal.any([signal, AbortSignal.timeout(NETWORK_TIMEOUT_MS)])
    let held: Entry | undefined
    let stop = () => {}
    const stopped = new Promise<never>((_resolve, reject) => {
      stop = () => {
        drop(row._id, held)
        reject(mailErrors.unreachable())
      }
      limit.addEventListener('abort', stop, { once: true })
    })

    const run = async () => {
      const { entry, client } = await acquire(row, signal)

      held = entry
      if (limit.aborted) throw mailErrors.unreachable()
      clearTimeout(entry.idle)
      entry.room.bytes = (entry.busy ? entry.room.bytes : client.stats().received) + maxBytes
      entry.busy++
      try {
        return await work(client)
      } finally {
        entry.busy--
        if (!client.usable) drop(row._id, entry)
        else if (!entry.busy) {
          entry.idle = setTimeout(() => {
            drop(row._id, entry)
          }, IDLE_MS)
          entry.idle.unref?.()
        }
      }
    }

    try {
      return await Promise.race([run(), stopped])
    } catch (error) {
      if (error instanceof AppError) throw error
      const entry = entries.get(row._id)

      if (isSignInFailure(error)) {
        drop(row._id, entry)
        await markReconnect(row)
        throw mailErrors.signIn()
      }
      if (entry && !(await entry.client.catch(() => undefined))?.usable) drop(row._id, entry)
      throw mailErrors.unreachable()
    } finally {
      limit.removeEventListener('abort', stop)
    }
  }

  return {
    use,
    drop: (id: string) => {
      drop(id)
    },
  }
}

export type ImapPool = ReturnType<typeof createImapPool>
