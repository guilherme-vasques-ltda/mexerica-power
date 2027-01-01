// Delivers what this device kept while it had no connection (MEP-725): in order within each
// conversation, one at a time, again with the same id until the server says it took the message.
import { DeliveryFailure } from './delivery-failure.ts'

import type { AttachmentReference } from '../../src/mexerica/files/attachment-upload.ts'
import type { OutboxMessage } from '../../shared/mexerica/offline-outbox.ts'
import type { KeptSend, OfflineOutbox, OutboxScope } from './offline-outbox.ts'

export const TOO_OLD_MS = 24 * 60 * 60_000
const FIRST_WAIT_MS = 2_000
const MAX_WAIT_MS = 60_000

/** While the AI takes no message, the same retries and pace as the iOS and Android apps. */
export const BUSY_RETRIES = 30
const BUSY_FIRST_WAIT_MS = 500
const BUSY_MAX_WAIT_MS = 3_000

type Account = Pick<OutboxScope, 'hub' | 'userId'>

export type SendPorts<A extends Account> = {
  /** Null while signed out. */
  account(): Promise<A | null>
  /** Whether this server takes each message once however many times it arrives. */
  once(account: A): Promise<boolean>
  upload(
    account: A,
    scope: OutboxScope,
    send: KeptSend,
    progress: (percent: number) => void,
    signal: AbortSignal,
  ): Promise<AttachmentReference[]>
  /** Resolves once the server has the message; throws a DeliveryFailure otherwise. */
  post(
    account: A,
    scope: OutboxScope,
    send: KeptSend,
    message: OutboxMessage,
    once: boolean,
  ): Promise<void>
  /** Whether the conversation already shows the message; for servers that cannot take it once. */
  arrived(account: A, scope: OutboxScope, id: string): Promise<boolean>
  delivered(scope: OutboxScope, id: string): void
  online(): boolean
  /** The agent's program is being updated: the message waits for the end. */
  held?: (send: KeptSend) => boolean
  wait?: (run: () => void, ms: number) => () => void
}

const later = (run: () => void, ms: number) => {
  const timer = setTimeout(run, ms)

  timer.unref()

  return () => clearTimeout(timer)
}

export function offlineSender<A extends Account>(
  outbox: () => Pick<OfflineOutbox, 'all' | 'update' | 'remove'>,
  ports: SendPorts<A>,
) {
  const wait = ports.wait ?? later
  const progress = new Map<string, number>()
  const sending = new Map<string, AbortController>()
  let running: Promise<void> | null = null
  let again = false
  let tries = 0
  // The most refusals in a row among the messages this round found the AI busy for.
  let busiest = 0
  let cancelWait: (() => void) | undefined

  /** `next`: go on with the conversation. `later`: it waits, and what was written after it too. */
  async function deliver(account: A, scope: OutboxScope, send: KeptSend) {
    const store = outbox()
    const refuse = async () => {
      await store.update(scope, send.id, { state: 'failed' })

      return 'next' as const
    }
    const done = async () => {
      await store.remove(scope, send.id)
      tries = 0
      ports.delivered(scope, send.id)

      return 'next' as const
    }

    if (send.state === 'failed') return 'next' as const
    if (Date.now() - send.createdAt > TOO_OLD_MS) return await refuse()
    if (ports.held?.(send)) return 'later' as const
    const stop = new AbortController()

    sending.set(send.id, stop)
    try {
      const once = await ports.once(account)

      if (send.state === 'unconfirmed' && !once)
        return (await ports.arrived(account, scope, send.id)) ? await done() : ('later' as const)
      let message = send.message

      if (send.files.length) {
        // Only a server that resumes files is ever given one; this one no longer does.
        if (!once) return await refuse()
        const files = await ports.upload(
          account,
          scope,
          send,
          (percent) => progress.set(send.id, percent),
          stop.signal,
        )

        message = {
          ...message,
          parts: [
            ...message.parts,
            ...files.map((file) => ({
              type: 'data-attachment',
              data: { type: 'transfer-upload', status: 'ready', ...file },
            })),
          ],
        }
      }
      // Cancelled while its files went: nothing is sent.
      if (!(await store.update(scope, send.id, { state: 'unconfirmed', sent: true })))
        return 'next' as const
      try {
        await ports.post(account, scope, send, message, once)
      } catch (error) {
        // Refused outright on its first try, so it did not arrive.
        if (
          error instanceof DeliveryFailure &&
          error.status > 0 &&
          error.status < 500 &&
          error.code !== 'send_in_progress' &&
          !send.sent
        )
          await store.update(scope, send.id, { state: 'offline', sent: false })
        throw error
      }

      return await done()
    } catch (error) {
      if (stop.signal.aborted) return 'next' as const
      if (error instanceof DeliveryFailure && error.busy) {
        const busy = (send.busy ?? 0) + 1

        await store.update(scope, send.id, { busy })
        if (busy > BUSY_RETRIES) return await refuse()
        busiest = Math.max(busiest, busy)

        return 'later' as const
      }
      if (send.busy) await store.update(scope, send.id, { busy: undefined })
      if (error instanceof DeliveryFailure && error.passing) return 'later' as const

      return await refuse()
    } finally {
      sending.delete(send.id)
      progress.delete(send.id)
    }
  }

  async function round(): Promise<boolean> {
    const account = await ports.account()

    if (!account) return false
    const queues = await outbox().all(account)

    if (!queues.length) return false
    if (!ports.online()) return true
    const waiting = await Promise.all(
      queues.map(async ({ scope, items }) => {
        for (const send of items) {
          const result = await deliver(account, scope, send)

          if (result === 'later') return true
        }

        return false
      }),
    )

    return waiting.some(Boolean)
  }

  function kick() {
    cancelWait?.()
    cancelWait = undefined
    if (running) {
      again = true

      return
    }
    busiest = 0
    running = round()
      .catch(() => true)
      .then((waiting) => {
        running = null
        if (again) {
          again = false
          kick()
        } else if (waiting) {
          cancelWait = wait(kick, nextWait())
        }
      })
  }

  function nextWait() {
    // Offline costs nothing to look at, and the network's return is what people wait for.
    if (!ports.online()) return FIRST_WAIT_MS
    if (busiest) return Math.min(BUSY_MAX_WAIT_MS, BUSY_FIRST_WAIT_MS * 2 ** (busiest - 1))

    return Math.min(MAX_WAIT_MS, FIRST_WAIT_MS * 2 ** Math.min(tries++, 5))
  }

  async function settled(): Promise<void> {
    if (!running) return
    await running
    await settled()
  }

  return {
    kick,
    /** Looks at once, unless a try is already under way or waiting its turn. */
    start() {
      if (!running && !cancelWait) kick()
    },
    progress: (id: string) => progress.get(id),
    /** Ends a delivery under way, before its message is posted. */
    cancel: (id: string) => sending.get(id)?.abort(),
    settled,
  }
}
