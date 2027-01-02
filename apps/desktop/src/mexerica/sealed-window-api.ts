// The window API parts whose secrets main seals and opens: private rooms and typed Vault entries.
import type { CloudKeysWindowApi } from './cloud-keys/contract'
import type { PrivateRoomWindowApi } from './private-room/contract'
import type { VaultEntriesWindowApi } from './vault-entries/contract'
import type { VaultPasswordWindowApi } from './vault-password/contract'
import type { VaultRestartWindowApi } from './vault-restart/contract'
import type { VaultTrustWindowApi } from './vault-trust-contract'

export type SealedWindowApi = PrivateRoomWindowApi &
  VaultEntriesWindowApi &
  VaultTrustWindowApi &
  VaultRestartWindowApi &
  VaultPasswordWindowApi &
  CloudKeysWindowApi
