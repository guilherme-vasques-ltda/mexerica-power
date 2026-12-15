// fill_totp's live wiring on Desktop (MEP-804), used by the browser streams only.
import { secureStorageEnabled } from '../../auth/token-store.ts'
import { browserTabs } from '../../main/local-runtime/browser-tabs.ts'

import { createAuthorizations } from './authorization.ts'
import { createFillTotp, FILL_TOTP_RELEASED } from './fill.ts'
import { entryClient, totpStore, totpWho } from './live.ts'
import { liveClocks } from './timing.ts'

export const fillAuthorizations = createAuthorizations()

/** Whether this Desktop announces fill_totp: only once the protected flow ships. */
export const browserTotpReady = () => FILL_TOTP_RELEASED && secureStorageEnabled()

export const fillTotpCall = createFillTotp({
  ready: browserTotpReady,
  account: async () => totpWho().catch(() => null),
  tabOrigin: (session, tab) => {
    const contents = browserTabs(session).find((one) => one.id === tab)

    return contents ? (URL.parse(contents.getURL())?.origin ?? null) : null
  },
  store: totpStore,
  describe: async (id) =>
    (await entryClient.list()).find((entry) => entry.id === id)?.shown?.title ?? null,
  // The approval dialog and the protected page ship together, behind FILL_TOTP_RELEASED.
  approve: () => Promise.resolve(null),
  flow: null,
  auth: fillAuthorizations,
  clocks: liveClocks,
  timeoutMs: 120_000,
})
