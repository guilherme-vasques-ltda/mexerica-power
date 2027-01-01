// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Asked at each opening and each time an account leaves, so it also happens with the bar closed.
import { join } from 'node:path'

import { app, net } from 'electron'

import { normalizedApi } from '../../../../auth/accounts.ts'
import { listAccountConfigs } from '../../../../auth/config.ts'
import { authSession } from '../../../../auth-session.ts'

import { systemVault } from './desktop-vault.ts'
import { forgetErased } from './erased.ts'
import { createSavedStore } from './store.ts'

const ASK_MS = 10_000
let asking: Promise<void> | null = null

export function forgetErasedRequests(): Promise<void> {
  asking ??= forgetErased({
    store: createSavedStore(join(app.getPath('userData'), 'skyberga-saved-v1'), systemVault),
    async signedIn({ api, userId }) {
      const accounts = await listAccountConfigs()

      return accounts.some(
        (one) => one.userInfo?.id === userId && normalizedApi(one.api) === normalizedApi(api),
      )
    },
    get: (url) => net.fetch(url, { signal: AbortSignal.timeout(ASK_MS) }),
  })
    // The next opening asks again.
    .catch(() => {})
    .finally(() => {
      asking = null
    })

  return asking
}

authSession.subscribe(() => void forgetErasedRequests())
