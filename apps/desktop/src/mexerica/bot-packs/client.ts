import { record } from '../whatsapp/contract.ts'

import type { WhatsappRequest } from '../whatsapp/client.ts'

/** What an owner sets for each connected server or team skill a Bot may already use (MEP-1574). */
export type PackState = 'always' | 'catalog' | 'off'

export type BotPack = {
  id: string
  kind: 'mcp' | 'skill'
  name: string
  description: string
  state: PackState
}

const PATH = '/agent/mexerica-bot-packs'
const ID = /^[A-Za-z0-9_-]{1,64}$/u
const STATES: readonly PackState[] = ['always', 'catalog', 'off']

/** True only where the server announces `botPacks: { version: 1 }`; an older server shows nothing. */
export function parsePacksOffer(value: unknown): boolean {
  return record(record(value).botPacks).version === 1
}

export function parseBotPacks(value: unknown): BotPack[] {
  const list = record(value).packs

  if (!Array.isArray(list)) throw new Error('Invalid packs')

  return list.map((entry) => {
    const pack = record(entry)
    const state = STATES.find((candidate) => candidate === pack.state)

    if (
      typeof pack.id !== 'string' ||
      (pack.kind !== 'mcp' && pack.kind !== 'skill') ||
      typeof pack.name !== 'string' ||
      typeof pack.description !== 'string' ||
      !state
    )
      throw new Error('Invalid packs')

    return { id: pack.id, kind: pack.kind, name: pack.name, description: pack.description, state }
  })
}

export const matchesPack = (pack: BotPack, query: string) => {
  const needle = query.trim().toLowerCase()

  return !needle || `${pack.name} ${pack.description}`.toLowerCase().includes(needle)
}

const packsPath = (botId: string) => {
  if (!ID.test(botId)) throw new Error('Invalid bot')

  return `${PATH}/bots/${botId}/packs`
}

export async function readBotPacksOffer(request: WhatsappRequest) {
  return parsePacksOffer(await request('GET', `${PATH}/capabilities`).catch(() => null))
}

/** Null when the server answers 404: an older server, the area off, or a bot no longer the caller's. */
export async function readBotPacks(request: WhatsappRequest, botId: string) {
  try {
    return parseBotPacks(await request('GET', packsPath(botId)))
  } catch (error) {
    if ((error as { status?: unknown } | null)?.status === 404) return null
    throw error
  }
}

/** The server takes the whole choice at once; `always` is sent as nothing. */
export async function saveBotPacks(request: WhatsappRequest, botId: string, packs: BotPack[]) {
  const states = Object.fromEntries(
    packs.filter((pack) => pack.state !== 'always').map((pack) => [pack.id, pack.state]),
  )

  return parseBotPacks(await request('PUT', packsPath(botId), { states }))
}
