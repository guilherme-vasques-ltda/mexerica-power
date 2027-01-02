import { isDuplicateKey } from '@/mexerica/duplicate-key'

/** Whether the upsert took a call; false when its row exists and no longer fits the filter. */
export async function countedUpsert(write: () => Promise<unknown>, again = true): Promise<boolean> {
  try {
    await write()

    return true
  } catch (error) {
    // The row did not match, so the upsert tried to add another one and met the key.
    if (!isDuplicateKey(error)) throw error

    // Two first calls at once: the other one added the row, so this one may still count in it.
    return again && countedUpsert(write, false)
  }
}
