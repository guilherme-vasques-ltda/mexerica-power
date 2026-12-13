// Vault items the app keeps for itself (MEP-501, MEP-538): the private project notes keyring
// is the only copy of that key, so deleting it leaves those notes unreadable for good. The
// app rewrites it with PUT; no generic route deletes it, and no computer lists or reads it,
// whatever client asks. Desktop keeps the same prefix in project-notes/reserved.ts.
import { AppError } from '@/lib/errors'

const PREFIX = 'mexerica.project-notes.'

export const keptByApp = (name: string): boolean => name.startsWith(PREFIX)

/** Refuses a delete of an item the app keeps for itself. */
export function refuseDeletingKept(name: string): void {
  if (keptByApp(name))
    throw new AppError(403, 'vault_item_kept', 'This item is kept by the app and cannot be deleted')
}
