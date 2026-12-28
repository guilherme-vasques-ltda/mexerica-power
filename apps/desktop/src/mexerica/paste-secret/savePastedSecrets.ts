// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { atlasError } from '../../api/errors.ts'
import { t } from '../../i18n/index.ts'
import { vaultSaveTarget } from '../vault-card/vaultSecretModel.ts'

import type { VaultItemSummary, VaultStatus } from '../../types/vault'
import type { PastedSecretItem } from './detectPastedSecrets'

export type SaveBatchDeps = {
  vaultStatus: () => Promise<VaultStatus>
  vaultItems: () => Promise<VaultItemSummary[]>
  vaultSet: (
    name: string,
    value: string,
    deviceIds: string[],
    updatedAt: string | null,
  ) => Promise<unknown>
}

export type SavedSecretRef = { readonly id: number; readonly name: string }

export type FailedSecretRef = {
  readonly id: number
  readonly name: string
  readonly error: unknown
}

export type SaveBatchResult = {
  readonly saved: SavedSecretRef[]
  readonly failed: FailedSecretRef[]
}

/**
 * Saves a batch of pasted secrets to the Vault. Returns only ids and names (never secret values)
 * so mutation caches never retain sensitive data while callers keep failed items to retry.
 */
export async function savePastedSecretBatch(
  items: readonly PastedSecretItem[],
  deps: SaveBatchDeps,
): Promise<SaveBatchResult> {
  const [status, existing] = await Promise.all([deps.vaultStatus(), deps.vaultItems()])
  const saved: SavedSecretRef[] = []
  const failed: FailedSecretRef[] = []
  const seenNames = new Set<string>()

  for (const item of items) {
    if (seenNames.has(item.name)) {
      failed.push({
        id: item.id,
        name: item.name,
        error: atlasError({
          code: 'vault_desktop',
          message: t('Another pasted key uses this name.'),
        }),
      })
      continue
    }
    seenNames.add(item.name)
    const target = vaultSaveTarget(status, existing, item.name)

    if (!target) {
      failed.push({
        id: item.id,
        name: item.name,
        error: atlasError({
          code: 'vault_desktop',
          message: t('Turn on the Vault on this computer in Settings first.'),
        }),
      })
      continue
    }
    if (target.updatedAt) {
      failed.push({
        id: item.id,
        name: item.name,
        error: atlasError({
          code: 'vault_desktop',
          message: t('A secret with this name already exists. Pick another name.'),
        }),
      })
      continue
    }
    try {
      await deps.vaultSet(item.name, item.value, target.deviceIds, null)
      saved.push({ id: item.id, name: item.name })
    } catch (error) {
      failed.push({ id: item.id, name: item.name, error })
    }
  }

  return { saved, failed }
}
