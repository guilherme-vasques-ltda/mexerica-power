// The Vault items open on a computer right now (MEP-3002): which turn opened each, so it is taken
// back when that turn ends. An item's id, never its name, its value or where its file is.
import { db } from '@/lib/db'

export type VaultOpening = {
  /** The number that names its folder on the computer. */
  _id: string
  teamId: string
  sessionId: string
  /** Null: the Agent was going on by itself, with no turn on record. */
  turnKey: string | null
  /** Who the turn acts as. */
  userId: string
  computer: { userId: string; deviceId: string }
  itemId: string
  /** The turn was known to be that person's alone when it opened. */
  alone: boolean
  openedAt: Date
  checkedAt: Date
  renewedAt: Date
  /** Being taken back: stays until the computer says it is gone. */
  closing?: true
}

export const VAULT_OPENINGS_COLLECTION = 'mexerica_vault_openings'
export const vaultOpenings = () => db().collection<VaultOpening>(VAULT_OPENINGS_COLLECTION)

/** Null with no database yet: no turn runs either. What cannot be read is an error. */
export function openingsOnRecord(): ReturnType<typeof vaultOpenings> | null {
  try {
    return vaultOpenings()
  } catch {
    return null
  }
}

export async function indexVaultOpenings(): Promise<void> {
  await vaultOpenings().createIndexes([
    { key: { sessionId: 1 } },
    { key: { 'computer.deviceId': 1 } },
    { key: { checkedAt: 1 } },
  ])
}
