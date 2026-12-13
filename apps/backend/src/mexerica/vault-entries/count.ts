// How many items a vault holds, legacy and typed (MEP-561): both share one limit, so the legacy
// item write counts entries too. Kept apart so lib/vault.ts reads it without a cycle.
import { db } from '@/lib/db'

export const countVaultHoldings = async (
  userId: string,
  legacy: { countDocuments: (filter: { userId: string }) => Promise<number> },
) =>
  (await legacy.countDocuments({ userId })) +
  (await db().collection('mexerica_vault_entries').countDocuments({ userId }))
