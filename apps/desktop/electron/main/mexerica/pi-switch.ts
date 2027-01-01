// Follows the server's switch for the Pi this app carries. Until this account's server says it is on,
// the app is as it was before it carried one: a Pi the person installed runs, and nothing else.
import { setTimeout as delay } from 'node:timers/promises'

import { hasBundledPi, preferBundledPi } from './bundled-pi.ts'

const ASK_AGAIN_MS = 15_000

type Host = {
  /** Lists the Pi in this app where IA do Mexerica can answer through it. */
  offerPi: () => Promise<void>
  /** Looks for Pi's program again, which starts it again only if that changed. */
  refresh: (restart: boolean, providers: ['pi']) => Promise<unknown>
}

export function createPiSwitch(host: () => Host, changed: () => void, askAgainMs = ASK_AGAIN_MS) {
  let account: string | undefined
  let position = false
  let turn = 0

  return {
    /** Whether a key may be connected to it and a conversation started on it. */
    on: () => position,
    /** Whether this computer's Pi answers through IA do Mexerica. */
    relays: () => position || hasBundledPi(),
    /** Another account, or another server, has not said anything yet. */
    signedIn(next: string) {
      if (next === account) return
      account = next
      position = false
      turn += 1
      preferBundledPi(false)
    },
    /** What the server said, which a dropped connection does not take back. */
    async follow(next: boolean, inTurn: () => Promise<boolean>) {
      if (next === position) return
      position = next
      const mine = ++turn

      changed()
      // Pi's program only changes between turns.
      while (await inTurn().catch(() => false)) {
        await delay(askAgainMs, undefined, { ref: false })
        if (mine !== turn) return
      }
      if (mine !== turn) return
      preferBundledPi(next)
      if (next) await host().offerPi()
      await host().refresh(false, ['pi'])
    },
  }
}

export type PiSwitch = ReturnType<typeof createPiSwitch>
