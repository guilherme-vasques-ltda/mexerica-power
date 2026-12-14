// The bridge calls whose secrets main seals and opens: private rooms and typed Vault entries.
import { privateRoomPreloadApi } from './private-room-preload'
import { vaultEntriesPreloadApi } from './vault-entries/preload'
import { vaultTrustPreloadApi } from './vault-trust-preload'

export const sealedPreloadApi = {
  ...privateRoomPreloadApi,
  ...vaultEntriesPreloadApi,
  ...vaultTrustPreloadApi,
}
