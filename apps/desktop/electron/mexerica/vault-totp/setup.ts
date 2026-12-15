// The setup of a login's one-time code (MEP-804), main's side of its dedicated window. Only the
// window opened for that login may save, from its own main frame on its internal page, with the
// nonce it was given, for the account that opened it. The login and revision come from main,
// never from the page. Answers are a fixed code; no exception, argument or link goes back.
import { randomBytes } from 'node:crypto'

import type { TotpResult, TotpStore } from './store.ts'

/** The setup page is an internal data: page; anything else in that window is not it. */
export const SETUP_PAGE_PREFIX = 'data:text/html;charset=utf-8,'
const MAX_URI_CHARS = 8192
const FORM_KEYS = ['allowedDomains', 'totpUri']

type Frame = { url: string } | null
export type SetupEvent = { sender: { id: number; mainFrame: Frame }; senderFrame: Frame }
type Pending = {
  nonce: string
  id: string
  revision: number
  userId: string
  done: boolean
  finish: (how: 'saved' | 'cancelled') => void
}

export type SetupDeps = {
  store: Pick<TotpStore, 'save'>
  /** The signed-in user now, or null. */
  account: () => Promise<string | null>
}

/** 128 random bits, given to one setup window's preload only. */
export const newSetupNonce = () => randomBytes(16).toString('base64url')

const denied: TotpResult = { ok: false, code: 'unavailable' }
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

  /** The setup this event may act on, or null. */
  const mine = (event: SetupEvent, nonce: unknown) => {
    const found = pending.get(event.sender.id)
    const frame = event.senderFrame

    if (!found || found.done || !frame || frame !== event.sender.mainFrame) return null
    if (!frame.url.startsWith(SETUP_PAGE_PREFIX)) return null

    return typeof nonce === 'string' && nonce === found.nonce ? found : null
  }

  return {
    /** Registers the window `contentsId` for one login, with the nonce its preload was given. */
    begin(
      contentsId: number,
      at: { id: string; revision: number; userId: string },
      finish: Pending['finish'],
      nonce: string = newSetupNonce(),
    ): string {
      pending.set(contentsId, {
        id: at.id,
        revision: at.revision,
        userId: at.userId,
        nonce,
        done: false,
        finish,
      })

      return nonce
    },

    async save(
      event: SetupEvent,
      nonce: unknown,
      input: unknown,
    ): Promise<TotpResult | typeof refused> {
      const found = mine(event, nonce)
      const form = found && formOf(input)

      if (!found || !form || (await d.account().catch(() => null)) !== found.userId) return refused
      const result = await d.store
        .save(found.id, found.revision, form.totpUri, form.allowedDomains)
        .catch(() => denied)

      if (result.ok) {
        found.done = true
        found.finish('saved')
      }

      return result.ok ? { ok: true } : { ok: false, code: result.code }
    },

    cancel(event: SetupEvent, nonce: unknown): boolean {
      const found = mine(event, nonce)

      if (!found) return false
      found.done = true
      found.finish('cancelled')

      return true
    },

    /** The window closed or was destroyed: its setup is over. */
    end(contentsId: number): void {
      const found = pending.get(contentsId)

      pending.delete(contentsId)
      if (found && !found.done) {
        found.done = true
        found.finish('cancelled')
      }
    },
  }
}

export type Setups = ReturnType<typeof createSetups>
