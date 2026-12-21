import {
  readBotPacks,
  readBotPacksOffer,
  saveBotPacks,
} from '../../src/mexerica/bot-packs/client.ts'
import { callJson } from '../agent/http.ts'

import type { BotPack } from '../../src/mexerica/bot-packs/client.ts'
import type { WhatsappRequest } from '../../src/mexerica/whatsapp/client.ts'

const request: WhatsappRequest = (method, path, body) => callJson(method, path, body)

/** The packs card's IPC channels, spread into the app's (main-channels.ts). */
export const botPacksChannels = {
  'mexerica:botPacksOffer': () => readBotPacksOffer(request),
  'mexerica:botPacks': (_e: unknown, botId: string) => readBotPacks(request, botId),
  'mexerica:saveBotPacks': (_e: unknown, botId: string, packs: BotPack[]) =>
    saveBotPacks(request, botId, packs),
}
