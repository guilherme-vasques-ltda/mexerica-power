import { bool, optional } from './env'
import { filesPlace } from './files-place'

import type { FilesPlace } from './files-place'

/**
 * Typed Vault entries (MEP-561): site logins, API keys, documents, identities and notes, each
 * sealed on the person's own devices. The server keeps an opaque id, a revision and ciphertext,
 * never a type, a title or a field. Off unless the operator sets it. Documents need durable file
 * storage of the Vault's own (`files`); without it they are not offered, never kept somewhere a
 * restart wipes.
 */
export type MexericaVaultEntriesSettings = { enabled: boolean; files?: FilesPlace | null }

const place = () =>
  filesPlace({
    dir: optional('MEXERICA_VAULT_FILES_DIR'),
    bucket: optional('MEXERICA_VAULT_FILES_S3_BUCKET'),
    endpoint: optional('MEXERICA_VAULT_FILES_S3_ENDPOINT'),
    region: optional('MEXERICA_VAULT_FILES_S3_REGION'),
    accessKeyId: optional('MEXERICA_VAULT_FILES_S3_ACCESS_KEY_ID'),
    secretAccessKey: optional('MEXERICA_VAULT_FILES_S3_SECRET_ACCESS_KEY'),
  })

export function mexericaVaultEntriesConfig(): MexericaVaultEntriesSettings {
  const enabled = bool('MEXERICA_VAULT_ENTRIES', false)

  return { enabled, files: enabled ? place() : null }
}
