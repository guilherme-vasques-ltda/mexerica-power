/** Existing session read permission, never channel membership, grants Task access. */
export async function readBotTaskAccess(read: () => Promise<unknown>): Promise<boolean> {
  try {
    await read()

    return true
  } catch {
    return false
  }
}
