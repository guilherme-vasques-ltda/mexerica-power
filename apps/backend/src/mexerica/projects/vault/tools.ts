// The project's choice over vault_list and vault_get (MEP-2945).
import { AppError } from '@/lib/errors'
import { items as vaultItems } from '@/lib/vault'

import { vaultGate } from './gate'

import type { Turn } from './gate'
import type { VaultShared } from '@/lib/agent/devices/local-runtime/instances'

/** Word for word what the computer says of an item it does not have. */
const ABSENT = 'This item is not shared with this computer'
const TURN_ON =
  'This project may not use this Vault item yet, or someone else wrote in this turn. The person who owns it turns it on in the project: Project settings, Vault. Tell them so; do not ask for the value.'
const SOME_OFF =
  'The person has other items shared with this computer that this project may not use now. They turn them on in the project: Project settings, Vault.'

export async function listForProject(
  turn: Turn,
  list: () => Promise<VaultShared>,
): Promise<VaultShared & { note?: string }> {
  const shared = await list()
  const gate = await vaultGate(turn)

  if (!gate) return shared
  const [passes, vaults] = await Promise.all([
    gate.items(shared.items.map(({ userId, item }) => ({ owner: userId, item }))),
    gate.owners(shared.vaults),
  ])

  return {
    ...shared,
    vaults,
    items: shared.items.filter((_, at) => passes[at]),
    ...(shared.items.some((item, at) => item.userId === turn.userId && !passes[at])
      ? { note: SOME_OFF }
      : {}),
  }
}

export async function openForProject(
  turn: Turn,
  ref: { owner: string; item: string },
  open: () => Promise<string>,
): Promise<string> {
  const check = async () => {
    const gate = await vaultGate(turn)

    if (!gate || (await gate.items([ref]))[0]) return
    const own =
      ref.owner === turn.userId &&
      (await vaultItems().findOne({ userId: ref.owner, name: ref.item }))

    throw new AppError(409, 'vault_item_outside_project', own ? TURN_ON : ABSENT)
  }

  await check()
  const path = await open()

  // Someone may have written in the turn, or the choice changed, while the computer opened it.
  await check()

  return path
}
