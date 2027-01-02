import { randomUUID } from 'node:crypto'
import { app } from 'electron'
import { join } from 'node:path'
import { t } from '../../../../i18n.ts'
import { allowsCornerSendCookies } from '../cookie-reader.ts'
import { inspectCornerPage } from '../page-state.ts'
import { createMessageReader } from './evidence.ts'
import { createSendJournal } from './journal.ts'
import { applyResponseCookies } from './response-cookies.ts'
import { sendCornerPost } from './transport.ts'
import type { createSendNetwork } from './network.ts'
import type { SendStatus } from './journal.ts'
import type { Session, WebContents } from 'electron'
import type { CornerBrowserState } from '../../../../../../shared/mexerica/skyberga-corner.ts'

type Options = {
  page: WebContents
  session: Session
  network: ReturnType<typeof createSendNetwork>
  owner: AbortSignal
  scope: { account: string; server: string }
  show: (value: CornerBrowserState) => void
}

const SHOW_NOT_SENT = () => t('Message not sent')
const SHOW_UNCONFIRMED = () => t('Check the site before sending the message again.')

export function cornerSendConfirmation({ page, session, network, owner, scope, show }: Options) {
  const reader = createMessageReader(page)
  const journal = createSendJournal(join(app.getPath('userData'), 'skyberga-corner-send'), scope)
  let ticket: { id: string; finish: (yes: boolean) => void } | undefined
  let running: AbortController | undefined
  let returnTo: URL | undefined

  page.on('did-finish-load', () => void reader.baseline())

  function showOutcome(status: SendStatus) {
    if (owner.aborted) return
    const canOpenPage = Boolean(returnTo) && !page.isDestroyed()

    show(
      status === 'not-sent'
        ? { mode: 'stopped', result: SHOW_NOT_SENT(), canOpenPage }
        : { mode: 'unconfirmed', result: SHOW_UNCONFIRMED(), canOpenPage },
    )
  }

  function question(
    send: NonNullable<Extract<CornerBrowserState, { mode: 'asking' }>['question']['send']>,
    signal: AbortSignal,
  ) {
    const id = randomUUID()

    return new Promise<boolean>((resolve) => {
      const decline = () => finish(false)
      const timer = setTimeout(decline, 60_000)
      const finish = (yes: boolean) => {
        if (ticket?.id !== id) return
        ticket = undefined
        signal.removeEventListener('abort', decline)
        clearTimeout(timer)
        resolve(yes && !signal.aborted)
      }

      ticket = { id, finish }
      if (signal.aborted) return decline()
      signal.addEventListener('abort', decline, { once: true })
      show({
        mode: 'asking',
        question: {
          id,
          title: t('Send this message?'),
          timeout: t('Without an answer in one minute, nothing is sent.'),
          send,
        },
      })
    })
  }

  return {
    running: () => Boolean(running),
    isCapturing: (url: string) => network.isCapturing(url),
    cancel: () => running?.abort(),
    answer(id: string, yes: boolean) {
      if (ticket?.id === id) ticket.finish(yes)
    },
    async recover(url: URL) {
      const pending = await journal.remaining()

      if (!pending || owner.aborted) return false
      returnTo = url
      showOutcome(pending)
      await journal.dismiss().catch(() => {})

      return true
    },
    async openPage() {
      if (running) return false

      return returnTo ? network.fresh(returnTo) : true
    },
    async ask(label: string, current: () => boolean) {
      if (running || returnTo || !current()) return false
      const controller = new AbortController()
      const signal = AbortSignal.any([owner, controller.signal])
      const ready = () => !signal.aborted && current()
      let spent = false
      let offered = false
      let status: SendStatus = 'not-sent'

      running = controller
      try {
        if ((await inspectCornerPage(page, ready, true)).kind !== 'ready' || !ready()) return false
        const prepared = await reader.prepare(label, ready)

        if (!prepared || !ready()) return false
        const { evidence, frame, url, press } = prepared
        const pin = network.pin(url)

        if (!pin) return false
        offered = true
        returnTo = url
        if (
          !(await question(
            { site: url.hostname, to: evidence.recipient, message: evidence.message },
            signal,
          )) ||
          !ready()
        )
          return true
        show({ mode: 'sending' })
        const post = await network.capture(evidence.url, frame, evidence.body, signal, press)
        const canWrite = () => ready() && network.stillSafe() && network.certificateCurrent(pin)

        if (
          !post ||
          !canWrite() ||
          !(await allowsCornerSendCookies(session, post.url, post.headers.cookie, signal)) ||
          !canWrite()
        )
          return true
        await journal.begin()
        spent = true
        const result = await sendCornerPost({
          post,
          pageOrigin: pin.origin,
          certificate: pin.fingerprint,
          signal,
          beforeBody: async () => {
            if (!canWrite()) throw new Error('Send no longer allowed')
            await journal.beforeBody()
            if (!canWrite()) throw new Error('Send no longer allowed')
          },
        })

        status = result.status
        if (result.setCookie?.length && canWrite())
          await applyResponseCookies(session, post.url, result.setCookie, canWrite)

        return true
      } catch {
        if (spent)
          status = (await journal.remaining().catch(() => 'unconfirmed' as const)) ?? 'unconfirmed'

        return offered
      } finally {
        running = undefined
        if (offered && !owner.aborted) {
          showOutcome(status)
          if (spent) await journal.dismiss().catch(() => {})
        }
      }
    },
  }
}
