import { catalogConnectionKey } from '../../src/mexerica/chat-connect/contract.ts'
import { parseBotAccess, parseBotsToConfirm } from '../../src/mexerica/composio/bot-access.ts'
import { call } from '../atlas/client.ts'

import type { BotAccessChoice } from '../../src/mexerica/composio/bot-access.ts'

const accessPath = (teamId: string, id: string) =>
  `/connection-policies/${encodeURIComponent(teamId)}/connections/${encodeURIComponent(catalogConnectionKey(id))}/bots`

export const botAccessChannels = {
  /** Before a new account, or for one already connected with `id`. */
  'mexerica:botsToConfirm': async (_event: unknown, teamId: string, id?: string) =>
    parseBotsToConfirm(
      await call(
        'GET',
        id
          ? `${accessPath(teamId, id)}-to-confirm`
          : `/connection-policies/${encodeURIComponent(teamId)}/bots-to-confirm`,
      ),
    ),
  'mexerica:botAccess': async (_event: unknown, teamId: string, id: string) =>
    parseBotAccess(await call('GET', accessPath(teamId, id))),
  'mexerica:writeBotAccess': async (
    _event: unknown,
    teamId: string,
    id: string,
    choice: BotAccessChoice,
    revision: number,
  ) =>
    parseBotAccess(
      await call('PUT', accessPath(teamId, id), { choice, revision }, { retry: false }),
    ),
}
