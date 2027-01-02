import { randomUUID } from 'node:crypto'

import { pageVerifier, signPageMessage } from '../../../../shared/mexerica/skyberga-chrome-wire.ts'

import type {
  PageCryptoKey,
  PageWireScope,
  SignedPageMessage,
} from '../../../../shared/mexerica/skyberga-chrome-wire.ts'

const CALL_MS = 3000

type Outcome = { state: 'not_sent' } | { state: 'unknown' } | { state: 'answered'; data: unknown }
type Pending = {
  id: string
  sequence: number
  deadline: number
  wire?: SignedPageMessage
  sent: boolean
  finish: (outcome: Outcome) => void
}

export function chromePageExchange(
  scope: Omit<PageWireScope, 'kind'>,
  own: PageCryptoKey,
  browser: PageCryptoKey,
  ready: () => void = () => {},
  uncertain: () => void = () => {},
  clock = Date.now,
) {
  const context = { ...scope }
  const verify = pageVerifier(browser, { ...context, kind: 'result' }, clock)
  let pending: Pending | undefined
  let sequence = 0
  let closed = false
  let unknown = false

  const lost = (one: Pending) => one.finish({ state: one.sent ? 'unknown' : 'not_sent' })

  return {
    installation: context.installation,
    call(data: unknown, signal: AbortSignal): Promise<Outcome> {
      if (unknown) return Promise.resolve({ state: 'unknown' })
      if (closed || pending || signal.aborted) return Promise.resolve({ state: 'not_sent' })

      return new Promise((resolve) => {
        const one: Pending = {
          id: randomUUID(),
          sequence: ++sequence,
          deadline: clock() + CALL_MS,
          sent: false,
          finish(outcome) {
            if (pending !== one) return
            pending = undefined
            clearTimeout(timer)
            signal.removeEventListener('abort', abandon)
            if (outcome.state === 'unknown') {
              unknown = true
              closed = true
            }
            resolve(outcome)
            if (unknown) uncertain()
          },
        }
        const abandon = () => lost(one)
        const timer = setTimeout(abandon, CALL_MS)

        pending = one
        signal.addEventListener('abort', abandon, { once: true })
        void signPageMessage(own, {
          ...context,
          kind: 'command',
          commandId: one.id,
          sequence: one.sequence,
          expires: one.deadline,
          data,
        })
          .then((wire) => {
            if (pending !== one) return
            one.wire = wire
            ready()
          })
          .catch(abandon)
      })
    },
    poll(): SignedPageMessage | undefined {
      const one = pending

      if (!one) return
      if (clock() >= one.deadline) {
        lost(one)

        return
      }
      if (!one.wire || one.sent) return
      one.sent = true

      return one.wire
    },
    async answer(raw: unknown, allowed: () => boolean = () => true): Promise<boolean> {
      const one = pending

      if (!one?.sent) return false
      const reply = await verify(raw, one.id)

      if (pending !== one) return false
      if (clock() >= one.deadline || !allowed()) {
        lost(one)

        return false
      }
      if (!reply || reply.sequence !== one.sequence) return false
      one.finish({ state: 'answered', data: reply.data })

      return true
    },
    close() {
      closed = true
      if (pending) lost(pending)
    },
  }
}
