import { record } from '../whatsapp/contract.ts'

import type { WhatsappRequest } from '../whatsapp/client.ts'

/** What an owner sets for each server, connection and team skill a Bot may already use (MEP-1574, MEP-1597). */
export type PackState = 'always' | 'catalog' | 'off'

const OTHER_KINDS = ['plugin', 'connector', 'skill'] as const

export type PackKind = 'mcp' | (typeof OTHER_KINDS)[number]

export type BotPack = {
  id: string
  kind: PackKind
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

function parseList(list: unknown, kinds: readonly PackKind[]): BotPack[] {
  if (!Array.isArray(list)) throw new Error('Invalid packs')

  return list.map((entry) => {
    const pack = record(entry)
    const kind = kinds.find((candidate) => candidate === pack.kind)
    const state = STATES.find((candidate) => candidate === pack.state)

    if (
      typeof pack.id !== 'string' ||
      !kind ||
      typeof pack.name !== 'string' ||
      typeof pack.description !== 'string' ||
      !state
    )
      throw new Error('Invalid packs')

    return { id: pack.id, kind, name: pack.name, description: pack.description, state }
  })
}

/** What the server lists, and whether it knows kinds beyond servers; an older one sends only those. */
export type BotPackList = { packs: BotPack[]; allKinds: boolean }

export function parseBotPacks(value: unknown): BotPackList {
  const { packs, otherPacks } = record(value)
  const servers = parseList(packs, ['mcp'])

  return otherPacks === undefined
    ? { packs: servers, allKinds: false }
    : { packs: [...servers, ...parseList(otherPacks, OTHER_KINDS)], allKinds: true }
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

/**
 * The server takes the whole choice at once; `always` is sent as nothing. Only a server that listed
 * the other kinds is told they are in this choice.
 */
export async function saveBotPacks(
  request: WhatsappRequest,
  botId: string,
  { packs, allKinds }: BotPackList,
) {
  const states = Object.fromEntries(
    packs.filter((pack) => pack.state !== 'always').map((pack) => [pack.id, pack.state]),
  )

  return parseBotPacks(
    await request('PUT', packsPath(botId), {
      states,
      ...(allKinds ? { kinds: ['mcp', ...OTHER_KINDS] } : {}),
    }),
  )
}
