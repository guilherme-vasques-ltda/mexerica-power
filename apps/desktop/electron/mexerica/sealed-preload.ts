// The bridge calls whose secrets main seals and opens: private rooms and typed Vault entries.
import { cloudKeysPreloadApi } from './cloud-keys/preload'
import { privateRoomPreloadApi } from './private-room-preload'
import { vaultEntriesPreloadApi } from './vault-entries/preload'
import { vaultPasswordPreloadApi } from './vault-password/preload'
import { vaultRestartPreloadApi } from './vault-restart-preload'
import { vaultTrustPreloadApi } from './vault-trust-preload'

export const sealedPreloadApi = {
  ...privateRoomPreloadApi,
  ...vaultEntriesPreloadApi,
  ...vaultTrustPreloadApi,
  ...vaultRestartPreloadApi,
  ...vaultPasswordPreloadApi,
  ...cloudKeysPreloadApi,
}
