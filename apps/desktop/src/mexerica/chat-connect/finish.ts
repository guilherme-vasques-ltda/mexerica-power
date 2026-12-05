import { api } from '../../api'
import { t } from '../../i18n'
import { catalogNameService } from '../composio/contract'

import { catalogConnectionKey } from './contract'

import type { CatalogConnection } from '../composio/contract'
import type { ConnectionEffect } from '../connection-policy-contract'

/** Names the connection, enables it for the chosen Bots, then has the server answer the card. */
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

  if (name && name !== connection.displayName) {
    const target = { kind: 'personal', service: catalogNameService(connection.toolkit) } as const
    const named = (await api.atlasConnectionNames(target))?.find((row) => row.id === connection.id)

    if (named?.editable) {
      await api.atlasRenameConnection(target, { id: named.id, name, revision: named.revision })
    }
  }
  for (const botId of args.botIds) {
    const entry = (await api.atlasConnectionPolicies(teamId, botId))?.connections.find(
      (row) => row.connection === key,
    )
    const effects = args.effects.filter((effect) => entry?.applicableEffects.includes(effect))

    if (!entry || effects.length === 0) throw new Error(t('This Bot cannot use what you chose.'))
    await api.atlasWriteConnectionPolicy(teamId, {
      botId,
      connection: key,
      write: { mode: 'selected', effects, revision: entry.policy.revision },
    })
  }

  return api.atlasChatConnectAnswer(teamId, {
    sessionId: args.sessionId,
    requestId: args.requestId,
    connection: key,
    botIds: args.botIds,
  })
}
