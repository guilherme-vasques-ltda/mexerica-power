import { catalogConnectionKey } from '../../src/mexerica/chat-connect/contract.ts'
import { parseBotAccess } from '../../src/mexerica/composio/bot-access.ts'
import { call } from '../atlas/client.ts'

import type { BotAccessChoice } from '../../src/mexerica/composio/bot-access.ts'

const accessPath = (teamId: string, id: string) =>
  `/connection-policies/${encodeURIComponent(teamId)}/connections/${encodeURIComponent(catalogConnectionKey(id))}/bots`

export const botAccessChannels = {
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
