const last = new Map<string, Promise<unknown>>()

/**
 * Runs the saves of one Bot's live voice one after the other: each reads the version the one before
 * left, so a pace and a voice picked in a row are both kept instead of one refusing the other.
 */
export function inTurn<T>(teamId: string, botId: string, save: () => Promise<T>): Promise<T> {
  const key = `${teamId}/${botId}`
  const turn = (last.get(key) ?? Promise.resolve()).then(save, save)

  last.set(key, turn)

  return turn
}
