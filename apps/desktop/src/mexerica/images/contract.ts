// What Desktop and the server agree on for images (MEP-1599): the person's own fal.ai key, the Bots
// let in, and the card where they confirm each image. An older server announces nothing.
import { parseSavedKeys } from '../voice/saved-keys.ts'

import { falBatchId } from './fal-batch.ts'

import type { SavedKey } from '../voice/saved-keys'

export const FAL = { name: 'fal.ai', keysUrl: 'https://fal.ai/dashboard/keys' }

/** The card the server draws in the chat, under this bare name; another server's tool is prefixed. */
const IMAGE_CARD_TOOL = 'mexerica_image_order'
const ORDER_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u

export type ImageOffer = { model: string; perDay: number }
export type ImageState = { key: SavedKey<'fal'> | null; bots: string[] }

const SIZES = ['square', 'landscape', 'portrait'] as const

export type ImageSize = (typeof SIZES)[number]

const STATES = [
  'waiting',
  'sending',
  'running',
  'ready',
  'failed',
  'canceled',
  'uncertain',
  'expired',
] as const

export type ImageOrderState = (typeof STATES)[number]

export type ImageOrder = {
  id: string
  botId: string
  teamId: string
  prompt: string
  size: ImageSize
  width: number
  height: number
  maxCostUsd: number
  /** What a confirmation is tied to. */
  digest: string
  state: ImageOrderState
  problem?: string
  mayHaveCharged: boolean
  file?: { id: string; name: string; type: string }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

/** Null on a server without images, or whose offer this app cannot read: nothing is shown. */
export function parseImageOffer(value: unknown): ImageOffer | null {
  const offer = isRecord(value) ? value.images : null

  return isRecord(offer) && isText(offer.model) && positive(offer.perDay)
    ? { model: offer.model, perDay: offer.perDay }
    : null
}

/** The state as the server holds it; an answer this app cannot read fails, never reads as "none". */
export function parseImageState(value: unknown): ImageState {
  const bots = isRecord(value) ? value.bots : null

  if (!Array.isArray(bots) || !bots.every(isText)) throw new Error('Unexpected images answer')

  return { key: parseSavedKeys(value, ['fal'])[0] ?? null, bots }
}

/** Whether the Bot of a conversation may send its own requests on the key, and if the key works. */
export type FalGrant = { botId: string; allowed: boolean; key: boolean; perDay: number }

/** Null when it is not this person's Bot, or on a server that keeps the key to images alone. */
export function parseFalGrant(value: unknown): FalGrant | null {
  if (value === null) return null
  if (
    !isRecord(value) ||
    !isText(value.botId) ||
    typeof value.allowed !== 'boolean' ||
    typeof value.key !== 'boolean' ||
    !positive(value.perDay)
  )
    throw new Error('Unexpected fal.ai answer')

  return { botId: value.botId, allowed: value.allowed, key: value.key, perDay: value.perDay }
}

export type FalGrants = { bots: string[]; perDay: number }

export function parseFalGrants(value: unknown): FalGrants | null {
  if (value === null) return null
  const { bots, perDay } = isRecord(value) ? value : {}

  if (!Array.isArray(bots) || !bots.every(isText) || !positive(perDay))
    throw new Error('Unexpected fal.ai answer')

  return { bots, perDay }
}

function parseFile(value: unknown): ImageOrder['file'] {
  return isRecord(value) &&
    isText(value.id) &&
    isText(value.name) &&
    (value.type === 'image/jpeg' || value.type === 'image/png')
    ? { id: value.id, name: value.name, type: value.type }
    : undefined
}

/** One request as the card shows it; one with a part missing fails, so nobody confirms it unseen. */
export function parseImageOrder(value: unknown): ImageOrder {
  const body = isRecord(value) ? value : {}
  const size = SIZES.find((one) => one === body.size)
  const state = STATES.find((one) => one === body.state)
  const file = parseFile(body.file)

  if (
    !isText(body.id) ||
    !ORDER_ID.test(body.id) ||
    !isText(body.botId) ||
    !isText(body.teamId) ||
    !isText(body.prompt) ||
    !isText(body.digest) ||
    !positive(body.width) ||
    !positive(body.height) ||
    !positive(body.maxCostUsd) ||
    typeof body.mayHaveCharged !== 'boolean' ||
    !size ||
    !state ||
    (state === 'ready' && !file)
  )
    throw new Error('Unexpected image request')

  return {
    id: body.id,
    botId: body.botId,
    teamId: body.teamId,
    prompt: body.prompt,
    size,
    width: body.width,
    height: body.height,
    maxCostUsd: body.maxCostUsd,
    digest: body.digest,
    state,
    ...(isText(body.problem) ? { problem: body.problem } : {}),
    mayHaveCharged: body.mayHaveCharged,
    ...(file ? { file } : {}),
  }
}

type CardPart = { toolName: string; input?: unknown }

/** The request a card part names, or null when the part is not one this app knows. */
export function imageOrderId(part: CardPart): string | null {
  if (part.toolName !== IMAGE_CARD_TOOL || !isRecord(part.input)) return null
  const card = part.input.mexericaImageOrder

  return isRecord(card) &&
    Object.keys(card).length === 1 &&
    isText(card.orderId) &&
    ORDER_ID.test(card.orderId)
    ? card.orderId
    : null
}

export const isImageCardPart = (part: CardPart) =>
  imageOrderId(part) !== null || falBatchId(part) !== null
