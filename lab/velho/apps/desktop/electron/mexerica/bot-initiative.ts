import {
  initiativePath,
  readBotInitiative,
  readInitiativeTest,
} from '../../shared/mexerica/bot-initiative.ts'
import { AtlasHttpError, callJson } from '../agent/http.ts'

import type { BotInitiativeRequest } from '../../shared/mexerica/bot-initiative.ts'

/** The server gives the model 40 seconds. */
const TEST_MS = 60_000

/** Reads, changes or tries out a Bot starting a conversation (MEP-1769). */
export async function botInitiative(request: BotInitiativeRequest) {
  const path = initiativePath(request.botId)

  if (request.type === 'test')
    return readInitiativeTest(await callJson('POST', `${path}/test`, undefined, TEST_MS))
  try {
    return readBotInitiative(
      await (request.type === 'set'
        ? callJson('PUT', path, request.change)
        : callJson('GET', path)),
    )
  } catch (error) {
    if (request.type === 'read' && error instanceof AtlasHttpError && error.status === 404)
      return { supported: false as const }
    throw error
  }
}

export const botInitiativeChannels = {
  'mexerica:botInitiative': (_event: unknown, request: BotInitiativeRequest) =>
    botInitiative(request),
}
