import { secretSavedReply } from '../../components/agent/panel/connectCardModel.ts'

import type { VaultItemSummary, VaultStatus } from '../../types/vault'

const marked = (value: unknown) =>
  Boolean(value) &&
  typeof value === 'object' &&
  (value as { secretDestination?: unknown }).secretDestination === 'vault'

/**
 * Whether a secret card saves to the Vault: the server marks it on the call's result (and an
 * Inbox record on its input). An older server marks nothing, and the file card stays.
 */
export function savesToVault(input: unknown, output: unknown): boolean {
  return marked(input) || marked(output)
}

/**
 * Whether this computer can save to the Vault: false once its status says it is not
 * enrolled, so the card says why and offers to turn it on; undefined until it is known.
 */
export function vaultIsOn(status: VaultStatus | undefined): boolean | undefined {
  if (!status) return undefined

  return status.devices.some((d) => d.id === status.thisDeviceId && d.state === 'enrolled')
}

/** The reply once saved: it opens as every secret card's does, so all clients read it as saved. */
export function vaultSavedReply(name: string): string {
  return `${secretSavedReply(name)}the Vault`
}

/** The Vault item a card's name already holds, which saving replaces on all of its devices. */
export function existingVaultItem(
  items: readonly VaultItemSummary[],
  name: string,
): VaultItemSummary | undefined {
  return items.find((item) => item.name === name)
}

/**
 * The devices the item is shared with once saved, and the version it replaces: an item of
 * that name keeps its devices; a new one is this computer's, where the agent opens it.
 */
export function vaultSaveTarget(
  status: VaultStatus,
  items: readonly VaultItemSummary[],
  name: string,
): { deviceIds: string[]; updatedAt: string | null } | null {
  const existing = existingVaultItem(items, name)

  if (existing) return { deviceIds: existing.deviceIds, updatedAt: existing.updatedAt }

  return status.thisDeviceId ? { deviceIds: [status.thisDeviceId], updatedAt: null } : null
}
