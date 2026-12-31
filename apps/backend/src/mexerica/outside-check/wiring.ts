// The check with the server's own stores, the person's saved voice keys and the network.
import { config } from '@/config'
import { decryptLinearSecret, encryptLinearSecret } from '@/lib/byos/secrets'
import { logError, logEvent } from '@/lib/observability'
import { addressesRead } from '@/mexerica/destinations/addresses'
import { rememberRead } from '@/mexerica/destinations/store'
import { detectOutsideSignals, givesOrder } from '@/mexerica/outside-signals/detect'
import {
  accountDeletionRequested,
  deleteAllVoiceKeys,
  mongoVoiceKeyStore,
} from '@/mexerica/voice/key-store'

import { createOutsideCheck, outgoing } from './check'
import { mongoCheckChoiceStore } from './store'
import { markSuspectTurn } from './suspect-turn'

import type { ReadFrom } from '@/mexerica/destinations/store'
import type { OutsideCheck } from './check'
import type { OutsideCheckRouteDeps } from './routes'

let shared: OutsideCheck | undefined

export function outsideCheck(): OutsideCheck {
  shared ??= createOutsideCheck({
    settings: () => config.mexericaOutsideCheck,
    choices: mongoCheckChoiceStore(),
    keys: mongoVoiceKeyStore(),
    open: decryptLinearSecret,
    deletionPending: accountDeletionRequested,
    send: (url, init) => fetch(url, init),
    log: (entry) => logEvent('info', 'outside_check.done', { ...entry }),
    now: () => new Date(),
  })

  return shared
}

export const outsideCheckRouteDeps = (): OutsideCheckRouteDeps => ({
  settings: () => config.mexericaOutsideCheck,
  choices: mongoCheckChoiceStore(),
  keys: mongoVoiceKeyStore(),
  sealer: { seal: encryptLinearSecret, open: decryptLinearSecret },
  upstream: fetch,
  deletionPending: accountDeletionRequested,
  removeAll: deleteAllVoiceKeys,
  now: () => new Date(),
})

/** Whose choice and keys count: the owner of the Bot's conversation, whoever is talking to it. */
export type Reader = { sessionId: string; userId: string; conversationOwnerUserId?: string }
export type ReadCheck = {
  on: () => boolean
  /**
   * True when it reads like an order; the conversation then stops acting on its own. The model of
   * whoever turned it on decides about what it read. For everyone else, when it gives no answer and
   * for the middle of a long text, which is not sent to it, what the free detector finds, here
   * or before (`known`), is enough.
   */
  suspicious: (text: string, known?: boolean) => Promise<boolean>
  /** Keeps which addresses came from outside, so sending to one can be asked about. */
  noteAddresses: (value: unknown, from: ReadFrom, contacts?: boolean) => Promise<void>
}

export function readCheck(
  { sessionId, userId, conversationOwnerUserId }: Reader,
  check: OutsideCheck = outsideCheck(),
  mark: (sessionId: string) => Promise<void> = markSuspectTurn,
  remember: typeof rememberRead = rememberRead,
): ReadCheck {
  const ownerId = conversationOwnerUserId ?? userId

  return {
    on: () => check.on(),
    async noteAddresses(value, from, contacts = false) {
      await remember(ownerId, addressesRead(value, from === 'page'), from, contacts).catch(
        (error: unknown) => logError('destinations.note_failed', error, { session_id: sessionId }),
      )
    },
    async suspicious(text, known = false) {
      const outcome = await check.check({ ownerId, text, place: 'read' })

      if (outcome !== 'order') {
        const before = known && detectOutsideSignals(text).length === 0

        if (!before && !givesOrder(text)) return false
        if (outcome === 'none' && !outgoing(text).partial) return false
      }
      await mark(sessionId).catch((error: unknown) =>
        logError('outside_check.mark_failed', error, { session_id: sessionId }),
      )

      return true
    },
  }
}
