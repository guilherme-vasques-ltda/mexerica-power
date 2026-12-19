// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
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

export type SaveBatchResult = {
  readonly saved: PastedSecretItem[]
  readonly failed: { item: PastedSecretItem; error: unknown }[]
}

/**
 * Saves a batch of pasted secrets to the Vault. Successful items are returned separately so
 * callers can insert their names and clear them from memory while keeping failures to retry.
 */
export async function savePastedSecretBatch(
  items: readonly PastedSecretItem[],
  deps: SaveBatchDeps,
): Promise<SaveBatchResult> {
  const [status, existing] = await Promise.all([deps.vaultStatus(), deps.vaultItems()])
  const saved: PastedSecretItem[] = []
  const failed: { item: PastedSecretItem; error: unknown }[] = []

  for (const item of items) {
    const target = vaultSaveTarget(status, existing, item.name)

    if (!target) {
      failed.push({
        item,
        error: new Error(t('Turn on the Vault on this computer in Settings first.')),
      })
      continue
    }
    if (target.updatedAt) {
      failed.push({
        item,
        error: new Error(t('A secret with this name already exists. Pick another name.')),
      })
      continue
    }
    try {
      await deps.vaultSet(item.name, item.value, target.deviceIds, null)
      saved.push(item)
    } catch (error) {
      failed.push({ item, error })
    }
  }

  return { saved, failed }
}
