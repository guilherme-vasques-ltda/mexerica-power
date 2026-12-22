// Open IMAP connections, one per account, kept for a short while. The account's password never leaves here.
import { ImapFlow } from 'imapflow'

import { AppError } from '@/lib/errors'

import { markReconnect, passwordOf } from './accounts'
import { mailErrors } from './errors'
import { NETWORK_TIMEOUT_MS, dialPublic } from './network'

import type { AccountRow } from './accounts'
import type { MailDial } from './network'

const IDLE_MS = 60_000

type Entry = {
  revision: number
  client: Promise<ImapFlow>
  busy: number
  /** Closes the connection, even one still being made. */
  close: () => void
  idle?: ReturnType<typeof setTimeout>
}

const isSignInFailure = (error: unknown) =>
  (error as { authenticationFailed?: unknown } | null)?.authenticationFailed === true

async function connect(row: AccountRow, dial: MailDial, gone: AbortSignal): Promise<ImapFlow> {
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
  })

  // Without a listener a dropped connection would end the process; the next call reconnects.
  client.on('error', () => {})
  const closed = new Promise<never>((_resolve, reject) => {
    gone.addEventListener(
      'abort',
      () => {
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
    row: AccountRow,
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
      const opened: Entry = {
        revision: row.revision,
        client: connect(row, dial, gone.signal),
        busy: 0,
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
   * closes the connection, idle or not.
   */
  async function use<T>(
    row: AccountRow,
    signal: AbortSignal,
    work: (client: ImapFlow) => Promise<T>,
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
