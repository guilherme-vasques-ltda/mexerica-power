import { bool } from './env'

/**
 * Typed Vault entries (MEP-561): site logins, API keys, documents, identities and notes, each
 * sealed on the person's own devices. The server keeps an opaque id, a revision and ciphertext,
 * never a type, a title or a field. Off unless the operator sets it.
 */
export type MexericaVaultEntriesSettings = { enabled: boolean }

export function mexericaVaultEntriesConfig(): MexericaVaultEntriesSettings {
  return { enabled: bool('MEXERICA_VAULT_ENTRIES', false) }
}
