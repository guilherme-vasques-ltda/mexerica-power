// The Vault password's main-process calls (MEP-1017); the window never sees a key or the seal.
import { vaultPassword } from './service.ts'

import type { SecretKind } from './crypto.ts'

export function vaultPasswordChannels(password = vaultPassword()) {
  return {
    'vaultPassword:status': () => password.status(),
    'vaultPassword:newKey': () => password.newRecoveryKey(),
    'vaultPassword:create': (_e: unknown, kind: SecretKind, secret: string, fresh?: boolean) =>
      password.create(kind, secret, fresh === true),
    'vaultPassword:unlock': (_e: unknown, secret: string) => password.unlock(secret),
    'vaultPassword:sync': () => password.sync(),
  }
}
