import { isAbsolute } from 'node:path'

import { bool, optional } from './env'

/** Where typed Vault document files go: a folder on a persistent volume, or a bucket. */
export type VaultFilesPlace =
  | { dir: string }
  | {
      bucket: string
      endpoint: string
      region: string
      accessKeyId: string
      secretAccessKey: string
    }

/**
 * Typed Vault entries (MEP-561): site logins, API keys, documents, identities and notes, each
 * sealed on the person's own devices. The server keeps an opaque id, a revision and ciphertext,
 * never a type, a title or a field. Off unless the operator sets it. Documents need durable file
 * storage of the Vault's own (`files`); without it they are not offered, never kept somewhere a
 * restart wipes.
 */
export type MexericaVaultEntriesSettings = { enabled: boolean; files?: VaultFilesPlace | null }

function filesPlace(): VaultFilesPlace | null {
  const bucket = optional('MEXERICA_VAULT_FILES_S3_BUCKET')

  if (bucket) {
    const endpoint = optional('MEXERICA_VAULT_FILES_S3_ENDPOINT')
    const region = optional('MEXERICA_VAULT_FILES_S3_REGION')
    const accessKeyId = optional('MEXERICA_VAULT_FILES_S3_ACCESS_KEY_ID')
    const secretAccessKey = optional('MEXERICA_VAULT_FILES_S3_SECRET_ACCESS_KEY')

    return endpoint && region && accessKeyId && secretAccessKey
      ? { bucket, endpoint: new URL(endpoint).origin, region, accessKeyId, secretAccessKey }
      : null
  }
  const dir = optional('MEXERICA_VAULT_FILES_DIR')

  return dir && isAbsolute(dir) ? { dir } : null
}

export function mexericaVaultEntriesConfig(): MexericaVaultEntriesSettings {
  const enabled = bool('MEXERICA_VAULT_ENTRIES', false)

  return { enabled, files: enabled ? filesPlace() : null }
}
