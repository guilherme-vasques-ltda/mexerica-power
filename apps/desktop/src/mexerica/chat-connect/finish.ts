import { api } from '../../api'
import { t } from '../../i18n'
import { catalogNameService } from '../composio/contract'

import { catalogConnectionKey } from './contract'

import type { CatalogConnection } from '../composio/contract'
import type { ConnectionEffect } from '../connection-policy-contract'

/**
 * Checks every chosen Bot first, so nothing is enabled when one of them cannot use the connection;
 * then names the connection, enables it for each Bot and has the server answer the card. A write
 * that fails after others were saved says how many were.
 */
export async function finish(args: {
  teamId: string
  sessionId: string
  requestId: string
  connection: CatalogConnection
  name: string
  botIds: string[]
  effects: ConnectionEffect[]
}) {
  const { teamId, connection } = args
  const key = catalogConnectionKey(connection.id)
  const name = args.name.trim()
  const writes = await Promise.all(
    args.botIds.map(async (botId) => {
      const entry = (await api.atlasConnectionPolicies(teamId, botId))?.connections.find(
        (row) => row.connection === key,
      )
      const effects = args.effects.filter((effect) => entry?.applicableEffects.includes(effect))

      if (!entry || effects.length === 0) throw new Error(t('This Bot cannot use what you chose.'))

      return {
        botId,
        connection: key,
        write: { mode: 'selected' as const, effects, revision: entry.policy.revision },
      }
    }),
  )

  if (name && name !== connection.displayName) {
    const target = { kind: 'personal', service: catalogNameService(connection.toolkit) } as const
    const named = (await api.atlasConnectionNames(target))?.find((row) => row.id === connection.id)

    if (named?.editable) {
      await api.atlasRenameConnection(target, { id: named.id, name, revision: named.revision })
    }
  }
  let saved = 0

  try {
    for (const change of writes) {
      await api.atlasWriteConnectionPolicy(teamId, change)
      saved += 1
    }
  } catch (err) {
    if (saved === 0) throw err
    throw new Error(
      t('It was enabled for {count} of the Bots before it failed. Check them in Bot details.', {
        count: saved,
      }),
      { cause: err },
    )
  }

  return api.atlasChatConnectAnswer(teamId, {
    sessionId: args.sessionId,
    requestId: args.requestId,
    connection: key,
    botIds: args.botIds,
  })
}
