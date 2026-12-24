/**
 * Which of the person's Bots use one Mexerica Plugins account: all of them, the ones made later
 * included, or the ones picked. Every Bot named gets every action, so a choice is only ever sent
 * with the owner's confirmation.
 */
export type BotAccessChoice =
  | { mode: 'all'; botIds?: string[]; confirmAllActions: true }
  | { mode: 'selected'; botIds: string[]; confirmAllActions: true }

export type BotAccessMode = BotAccessChoice['mode']
export type BotAccessView = { mode: BotAccessMode; revision: number }

/** With all, `confirmed` names the Bots all does not reach on its own that the owner turned on. */
export const botAccessChoice = (
  mode: BotAccessMode,
  botIds: string[],
  confirmed: string[] = [],
): BotAccessChoice =>
  mode === 'all'
    ? { mode, ...(confirmed.length > 0 && { botIds: confirmed }), confirmAllActions: true }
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

/** The person's Bots that choosing all leaves off until each one is turned on. */
export function parseBotsToConfirm(value: unknown): string[] {
  const { botIds } = (value ?? {}) as { botIds?: unknown }

  if (!Array.isArray(botIds) || !botIds.every((id): id is string => typeof id === 'string'))
    throw new Error('Invalid Bots to confirm response')

  return botIds
}
