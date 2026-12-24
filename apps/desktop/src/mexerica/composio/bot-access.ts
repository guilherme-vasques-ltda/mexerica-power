/**
 * Which of the person's Bots use one Mexerica Plugins account: all of them, the ones made later
 * included, or the ones picked. Every Bot named gets every action, so a choice is only ever sent
 * with the owner's confirmation.
 */
export type BotAccessChoice =
  | { mode: 'all'; confirmAllActions: true }
  | { mode: 'selected'; botIds: string[]; confirmAllActions: true }

export type BotAccessMode = BotAccessChoice['mode']
export type BotAccessView = { mode: BotAccessMode; revision: number }

export const botAccessChoice = (mode: BotAccessMode, botIds: string[]): BotAccessChoice =>
  mode === 'all'
    ? { mode, confirmAllActions: true }
    : { mode, botIds: [...new Set(botIds)], confirmAllActions: true }

/** Reads the server's answer; a shape this app does not know is refused, never guessed. */
export function parseBotAccess(value: unknown): BotAccessView {
  const { mode, revision } = (value ?? {}) as Partial<Record<keyof BotAccessView, unknown>>

  if (
    (mode !== 'all' && mode !== 'selected') ||
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 0
  ) {
    throw new Error('Invalid Bot access response')
  }

  return { mode, revision }
}
