// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Asked at each opening and each time an account leaves, so it also happens with the bar closed.
import { join } from 'node:path'

import { app, net } from 'electron'

import { normalizedApi } from '../../../../auth/accounts.ts'
import { listAccountConfigs } from '../../../../auth/config.ts'
import { authSession } from '../../../../auth-session.ts'

import { notesStore } from '../notes/store.ts'

import { systemVault } from './desktop-vault.ts'
import { forgetErased } from './erased.ts'
import { createSavedStore } from './store.ts'

const ASK_MS = 10_000
let asking: Promise<void> = Promise.resolve()

export function forgetErasedRequests(): Promise<void> {
  // One after the other: an account may leave while the last question is out.
  asking = asking
    .then(async () => {
      const root = app.getPath('userData')
      const deps: Omit<Parameters<typeof forgetErased>[0], 'store'> = {
        async signedIn({ api, userId }) {
          const accounts = await listAccountConfigs()

          return accounts.some(
            (one) => one.userInfo?.id === userId && normalizedApi(one.api) === normalizedApi(api),
          )
        },
        get: (url) => net.fetch(url, { signal: AbortSignal.timeout(ASK_MS) }),
      }

      for (const store of [
        createSavedStore(join(root, 'skyberga-saved-v1'), systemVault),
        notesStore(root),
      ])
        await forgetErased({ store, ...deps })
    })
    .catch(() => {
      // The next opening asks again.
    })

  return asking
}

authSession.subscribe(() => void forgetErasedRequests())
