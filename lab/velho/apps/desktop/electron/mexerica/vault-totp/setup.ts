// The setup of a login's one-time code (MEP-804), main's side of its dedicated window. Only the
// window opened for that login may save, from its own main frame on its internal page, with the
// nonce it holds now. Each attempt spends the nonce before anything is awaited, so one attempt
// runs at a time; a refused one hands the window a new nonce for the next. The account, device,
// login and revision are fixed when the window opens, never taken from the page. Any sign-out,
// the same account signing in again included, ends the setup at once. A save in flight stops
// before its commit; one past it finishes, and the window reports what is actually kept: never
// "cancelled" for a code that was saved. Answers are a fixed code only.
import { randomBytes } from 'node:crypto'

import type { TotpResult, TotpStore, TotpTarget } from './store.ts'

/** The setup page is an internal data: page; anything else in that window is not it. */
export const SETUP_PAGE_PREFIX = 'data:text/html;charset=utf-8,'
const MAX_URI_CHARS = 8192
const FORM_KEYS = ['allowedDomains', 'totpUri']

type Frame = { url: string } | null
export type SetupEvent = { sender: { id: number; mainFrame: Frame }; senderFrame: Frame }
type Pending = {
  target: TotpTarget
  /** The nonce the window holds now; `spent`, the one of the attempt in flight. */
  nonce: string
  spent: string | null
  busy: boolean
  /** Asked to end while a save ran: it ends as that save turns out. */
  stopping: boolean
  closed: boolean
  finish: (how: 'saved' | 'cancelled') => void
  /** Takes the window down at once; `finish` still reports how the save in flight turns out. */
  dismiss: () => void
}
export type SetupAnswer =
  | { ok: true }
  | { ok: false; code: Exclude<TotpResult, { ok: true }>['code']; nonce: string }
  | { ok: false; code: 'denied' }

export type SetupDeps = { store: Pick<TotpStore, 'save'> }

/** 128 random bits, given to one setup window's preload only. */
export const newSetupNonce = () => randomBytes(16).toString('base64url')

const refused = { ok: false, code: 'denied' } as const

function formOf(input: unknown): { totpUri: string; allowedDomains: unknown[] } | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null
  const keys = Object.keys(input)

  if (keys.length !== FORM_KEYS.length || !FORM_KEYS.every((key) => keys.includes(key))) return null
  const { totpUri, allowedDomains } = input as Record<string, unknown>

  if (typeof totpUri !== 'string' || totpUri.length > MAX_URI_CHARS) return null

  return Array.isArray(allowedDomains) ? { totpUri, allowedDomains } : null
}

export function createSetups(d: SetupDeps) {
  const pending = new Map<number, Pending>()

  /** The open setup of the window that sent `event`, from its main frame on its page. */
  const windowOf = (event: SetupEvent) => {
    const found = pending.get(event.sender.id)
    const frame = event.senderFrame

    if (!found || found.closed || found.stopping || !frame || frame !== event.sender.mainFrame)
      return null

    return frame.url.startsWith(SETUP_PAGE_PREFIX) ? found : null
  }
  const close = (found: Pending, how: 'saved' | 'cancelled') => {
    if (found.closed) return
    found.closed = true
    found.finish(how)
  }
  /** Ends the setup now, or once its save in flight is settled. */
  const stop = (found: Pending) => {
    if (found.busy) found.stopping = true
    else close(found, 'cancelled')
  }
  /** A sign-out: the window goes now, even while its save is checked; that save never commits. */
  const signedOut = (found: Pending) => {
    stop(found)
    if (found.busy) found.dismiss()
  }

  return {
    /** Registers the window `contentsId` for `target`, with the nonce its preload was given. */
    begin(
      contentsId: number,
      target: TotpTarget,
      finish: Pending['finish'],
      nonce: string = newSetupNonce(),
      dismiss: Pending['dismiss'] = () => {},
    ): string {
      const found: Pending = {
        target: { ...target },
        nonce,
        spent: null,
        busy: false,
        stopping: false,
        closed: false,
        finish,
        dismiss,
      }

      pending.set(contentsId, found)
      if (target.signal.aborted) close(found, 'cancelled')
      else target.signal.addEventListener('abort', () => signedOut(found), { once: true })

      return nonce
    },

    async save(event: SetupEvent, nonce: unknown, input: unknown): Promise<SetupAnswer> {
      const found = windowOf(event)
      const form = formOf(input)

      if (!found || found.busy || nonce !== found.nonce || !form) return refused
      // Spent before the first await: a second attempt with it, at once or later, is refused.
      found.busy = true
      found.spent = found.nonce
      found.nonce = newSetupNonce()
      const result = await d.store
        .save(
          found.target,
          form.totpUri,
          form.allowedDomains,
          () => !found.closed && !found.stopping,
        )
        .catch((): TotpResult => ({ ok: false, code: 'unavailable' }))

      Object.assign(found, { busy: false, spent: null })
      // What the store says is what happened: saved stays saved, even in a closing window.
      if (result.ok) close(found, 'saved')
      if (!result.ok && (found.stopping || result.code === 'cancelled')) close(found, 'cancelled')
      if (found.closed) return result.ok ? { ok: true } : refused

      return result.ok ? { ok: true } : { ok: false, code: result.code, nonce: found.nonce }
    },

    cancel(event: SetupEvent, nonce: unknown): boolean {
      const found = windowOf(event)

      if (!found || (nonce !== found.nonce && nonce !== found.spent)) return false
      stop(found)

      return true
    },

    /** The window closed or was destroyed: its setup ends, as its save in flight turns out. */
    end(contentsId: number): void {
      const found = pending.get(contentsId)

      pending.delete(contentsId)
      if (found) stop(found)
    },
  }
}

export type Setups = ReturnType<typeof createSetups>
