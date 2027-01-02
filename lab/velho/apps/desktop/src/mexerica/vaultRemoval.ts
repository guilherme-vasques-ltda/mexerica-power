import { t } from '../i18n/index.ts'

import type { VaultRemoval } from './vault-trust-contract.ts'

/**
 * What to say once a Vault device was removed (MEP-539): which session ended, honestly. Nothing
 * when the server does not say (an older one), where the removal dialog already explained it.
 */
export function removalMessage(result: VaultRemoval, name: string): string | null {
  if (result.thisDevice)
    return t('This device left the Vault. You are still signed in to this account.')
  if (result.sessionEnded === true)
    return t(
      '{name} left the Vault and its session was ended. If it was signed in another way, end those sessions in Signed-in devices.',
      { name },
    )
  if (result.sessionEnded === false)
    return t(
      '{name} left the Vault, but its session was not ended. If it was lost or stolen, end its session in Signed-in devices.',
      { name },
    )

  return null
}
