// Proof branch only: the store extension's own reading, locks and guarded input, called from the lab.
import { lockForAction, lookTab, performObservedAction } from '../../../../extension/src/background/cdp-driver'
import type { BrowserAction } from '../../../../extension/src/shared/protocol'

Object.assign(globalThis, {
  bench: {
    look: (tabId: number) => lookTab(tabId),
    async act(tabId: number, action: BrowserAction) {
      const lock = await lockForAction(tabId, action)
      if (lock) return { locked: lock.kind }
      return performObservedAction({
        tabId,
        action,
        settle: true,
        newLock: () => lockForAction(tabId, action),
        progress: { sent: false, stopped: () => false },
      })
    },
  },
})
