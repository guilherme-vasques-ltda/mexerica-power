/** The key of a Mexerica Plugins account in the Bots' permissions. */
export const catalogConnectionKey = (id: string) => `composio:${id}`

/**
 * Which of the person's Bots use one Mexerica Plugins account: all of them, the ones made later
 * included, or the ones picked. Every Bot named gets every action, so a choice is only ever sent
 * with the owner's confirmation.
 */
export type BotAccessChoice =
  | { mode: 'all'; botIds: string[]; listVersion: string; confirmAllActions: true }
  | { mode: 'selected'; botIds: string[]; confirmAllActions: true }

export type BotAccessMode = BotAccessChoice['mode']
export type BotAccessView = { mode: BotAccessMode; revision: number }

/** The person's Bots as they are shown before choosing all, and which list that was. */
export type BotsToConfirm = {
  version: string
  bots: {
    sessionId: string
    title: string
    avatar?: string
    avatarBackground?: string
    madeByOwner: boolean
  }[]
}

export const pickedBots = (botIds: string[]): BotAccessChoice => ({
  mode: 'selected',
  botIds: [...new Set(botIds)],
  confirmAllActions: true,
})

/** All, over the list shown: every Bot on it but the ones turned off there. */
export const allBots = ({ version, bots }: BotsToConfirm, off: string[]): BotAccessChoice => ({
  mode: 'all',
  botIds: bots.map(({ sessionId }) => sessionId).filter((id) => !off.includes(id)),
  listVersion: version,
  confirmAllActions: true,
})

/** Whether an account is open to the Bots made later; opening gives them every action. */
export const newBotsBody = (allowed: boolean) =>
  allowed ? { allowed, confirmAllActions: true as const } : { allowed }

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

export function parseBotsToConfirm(value: unknown): BotsToConfirm {
  const { version, bots } = (value ?? {}) as Partial<Record<keyof BotsToConfirm, unknown>>
  const known = (bot: Partial<Record<string, unknown>> | null) =>
    typeof bot?.sessionId === 'string' &&
    typeof bot.title === 'string' &&
    typeof bot.madeByOwner === 'boolean'

  if (typeof version !== 'string' || !version || !Array.isArray(bots) || !bots.every(known))
    throw new Error('Invalid Bots to confirm response')

  return { version, bots: bots as BotsToConfirm['bots'] }
}
