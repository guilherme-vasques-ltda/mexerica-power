// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { join } from 'node:path'
import { secureStorageEnabled } from '../../../auth/token-store.ts'
import { authSession } from '../../../auth-session.ts'
import { userDir } from '../../local-runtime/controller-types.ts'
import { PROVIDER_KEYCHAIN_SERVICE, providerAccount } from '../../local-runtime/custom-provider.ts'
import { getLocalRuntimeState, localProviderCredentials } from '../../local-runtime/index.ts'
import { createDecisionCredentials, macKeyPresence } from './decision-credentials.ts'
import type { skybergaProviderKeychain } from './settings-ipc.ts'

export function desktopDecisionCredentials(
  dir: string,
  keychain: ReturnType<typeof skybergaProviderKeychain>,
) {
  const nativePresence = (item: string) => macKeyPresence(PROVIDER_KEYCHAIN_SERVICE, item)

  return createDecisionCredentials(
    { ...keychain, has: nativePresence },
    {
      store: secureStorageEnabled()
        ? { get: localProviderCredentials.get, has: nativePresence }
        : localProviderCredentials,
      at(source) {
        const agent = source === 'gemini' ? 'antigravity' : 'codex'
        const local = getLocalRuntimeState()
        const user = authSession.context().userId

        if (!user || local.userId !== user) return null
        const saved = local.customProviders?.[agent]
        const cli = local.agents?.[agent]?.cli

        return {
          account: providerAccount(userDir(join(dir, 'local-runtime'), user), agent),
          saved,
          oauth:
            cli?.installed === true &&
            cli.loggedIn === true &&
            (agent === 'antigravity' || (!cli.apiKey && /^ChatGPT\b/i.test(cli.account ?? ''))),
        }
      },
    },
  )
}
