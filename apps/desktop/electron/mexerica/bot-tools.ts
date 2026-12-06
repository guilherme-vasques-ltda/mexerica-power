import {
  readBotTools,
  readBotToolsOffer,
  saveBotTools,
} from '../../src/mexerica/bot-tools/client.ts'
import { callJson } from '../agent/http.ts'

import type { BotTools } from '../../src/mexerica/bot-tools/client.ts'
import type { WhatsappRequest } from '../../src/mexerica/whatsapp/client.ts'

const request: WhatsappRequest = (method, path, body) => callJson(method, path, body)

/** The bot tools card's IPC channels, spread into the app's (main-channels.ts). */
export const botToolsChannels = {
  'mexerica:botToolsOffer': () => readBotToolsOffer(request),
  'mexerica:botTools': (_e: unknown, botId: string) => readBotTools(request, botId),
  'mexerica:saveBotTools': (_e: unknown, botId: string, tools: BotTools) =>
    saveBotTools(request, botId, tools),
}
