import { offer } from '../whatsapp/client.ts'
import { ID, record } from '../whatsapp/contract.ts'

import type { WhatsappRequest } from '../whatsapp/client.ts'

/**
 * The bot's transcription and translation tools (MEP-191), chosen by its owner. A server announces
 * them as `transcription.botTools: 1`; without it, or with the route answering 404, nothing shows.
 */
export type BotTools = { transcription: boolean; translation: boolean }

/** What the server offers; translation is a switch only where the server translates. */
export type BotToolsOffer = { translation: boolean }

const PATH = '/agent/mexerica-transcription'

export function parseBotToolsOffer(value: unknown): BotToolsOffer | null {
  const body = record(value)
  const transcription = record(body.transcription)

  if (transcription.version !== 1 || transcription.botTools !== 1) return null

  return { translation: record(body.translation).version === 1 }
}

export function parseBotTools(value: unknown): BotTools {
  const tools = record(record(value).tools)

  if (typeof tools.transcription !== 'boolean' || typeof tools.translation !== 'boolean')
    throw new Error('Invalid bot tools')

  return { transcription: tools.transcription, translation: tools.translation }
}

const toolsPath = (botId: string) => {
  if (!ID.test(botId)) throw new Error('Invalid bot')

  return `${PATH}/bots/${botId}/tools`
}

export async function readBotToolsOffer(request: WhatsappRequest) {
  return parseBotToolsOffer(await offer(request, `${PATH}/capabilities`))
}

/** Null when the server answers 404: an older one, the area off, or a bot no longer the caller's. */
export async function readBotTools(request: WhatsappRequest, botId: string) {
  try {
    return parseBotTools(await request('GET', toolsPath(botId)))
  } catch (error) {
    if ((error as { status?: unknown } | null)?.status === 404) return null
    throw error
  }
}

/** The server takes both switches at once, nothing else. */
export async function saveBotTools(request: WhatsappRequest, botId: string, tools: BotTools) {
  const body = parseBotTools({ tools })

  return parseBotTools(await request('PUT', toolsPath(botId), body))
}
