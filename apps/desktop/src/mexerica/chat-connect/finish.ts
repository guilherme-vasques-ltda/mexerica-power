import { api } from '../../api'
import { catalogNameService } from '../composio/contract'

import { MAX_CARD_BOTS, catalogConnectionKey } from './contract'

import type { CatalogConnection } from '../composio/contract'
import type { ConnectionEffect } from '../connection-policy-contract'

/**
 * Checks every chosen Bot first, so nothing is enabled when one of them cannot use the connection
 * (the result says so); then names the connection, enables it for each Bot and has the server answer the card. A failure
 * after a Bot was enabled is not thrown: the result says how many were, for the card to tell.
 */
export type FinishResult =
  | { answered: Awaited<ReturnType<typeof api.atlasChatConnectAnswer>> }
  | { refused: true }
  | { tooManyBots: number }
  | { saved: number }

export async function finish(args: {
  teamId: string
  sessionId: string
  requestId: string
  connection: CatalogConnection
  name: string
  botIds: string[]
  effects: ConnectionEffect[]
}): Promise<FinishResult> {
  const { connection } = args
  const name = args.name.trim()

  return enableAndAnswer({
    ...args,
    key: catalogConnectionKey(connection.id),
    beforeWrites: async () => {
      if (!name || name === connection.displayName) return
      const target = { kind: 'personal', service: catalogNameService(connection.toolkit) } as const
      const named = (await api.atlasConnectionNames(target))?.find(
        (row) => row.id === connection.id,
      )

      if (named?.editable) {
        await api.atlasRenameConnection(target, { id: named.id, name, revision: named.revision })
      }
    },
  })
}

/** The same checks and writes for any connection the Bot permissions name, by its key. */
export async function enableAndAnswer(args: {
  teamId: string
  sessionId: string
  requestId: string
  key: string
  botIds: string[]
  effects: ConnectionEffect[]
  /** The person's consent to every action, for a connection whose actions are not classified. */
  allActions?: boolean
  beforeWrites?: () => Promise<void>
}): Promise<FinishResult> {
  const { teamId, key } = args

  // The server names at most this many Bots: refuse before any is read or enabled.
  if (new Set(args.botIds).size > MAX_CARD_BOTS) return { tooManyBots: MAX_CARD_BOTS }
  const writes = await Promise.all(
    args.botIds.map(async (botId) => {
      const entry = (await api.atlasConnectionPolicies(teamId, botId))?.connections.find(
        (row) => row.connection === key,
      )

      if (!entry) return null
      const { revision } = entry.policy

      if (entry.applicableEffects.length === 0) {
        return args.allActions
          ? {
              botId,
              connection: key,
              write: { mode: 'all' as const, confirmAllActions: true as const, revision },
            }
          : null
      }
      const effects = args.effects.filter((effect) => entry.applicableEffects.includes(effect))

      if (effects.length === 0) return null

      return { botId, connection: key, write: { mode: 'selected' as const, effects, revision } }
    }),
  )

  if (writes.some((write) => write === null)) return { refused: true }

  await args.beforeWrites?.()
  let saved = 0

  try {
    for (const change of writes.filter((write) => write !== null)) {
      await api.atlasWriteConnectionPolicy(teamId, change)
      saved += 1
    }

    return {
      answered: await api.atlasChatConnectAnswer(teamId, {
        sessionId: args.sessionId,
        requestId: args.requestId,
        connection: key,
        botIds: args.botIds,
      }),
    }
  } catch (err) {
    if (saved === 0) throw err

    return { saved }
  }
}
