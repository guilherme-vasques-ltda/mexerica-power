// The batch of requests an Agent wants to send to fal.ai on the person's saved key, as the server read
// it. Nothing in it goes out before the person approves it on its card.
const BATCH_CARD_TOOL = 'mexerica_fal_batch'
const BATCH_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u

const STATES = ['preparing', 'waiting', 'approved', 'refused', 'replaced', 'expired'] as const

export type FalBatchState = (typeof STATES)[number]

export type FalBatchItem = {
  model: string
  prompt: string
  settings: { name: string; value: string }[]
  files: number
}

export type FalBatch = {
  id: string
  state: FalBatchState
  count: number
  /** What an approval is tied to. */
  digest: string
  /** Null when fal.ai did not say what all of it costs. */
  costUsd: number | null
  items: FalBatchItem[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const isCount = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0
const isCost = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0)

function parseItem(value: unknown): FalBatchItem {
  const { model, prompt, settings, files } = isRecord(value) ? value : {}

  if (!isText(model) || typeof prompt !== 'string' || !isCount(files) || !Array.isArray(settings))
    throw new Error('Unexpected fal.ai batch')

  return {
    model,
    prompt,
    files,
    settings: settings.map((setting: unknown) => {
      const { name, value: said } = isRecord(setting) ? setting : {}

      if (typeof name !== 'string' || typeof said !== 'string')
        throw new Error('Unexpected fal.ai batch')

      return { name, value: said }
    }),
  }
}

/** One with a part missing fails, so nobody approves what they did not see. */
export function parseFalBatch(value: unknown): FalBatch {
  const body = isRecord(value) ? value : {}
  const { id, count, digest, costUsd, items } = body
  const state = STATES.find((one) => one === body.state)

  if (
    !isText(id) ||
    !isText(digest) ||
    !state ||
    !isCount(count) ||
    !isCost(costUsd) ||
    !Array.isArray(items) ||
    (state === 'waiting' && items.length !== count)
  )
    throw new Error('Unexpected fal.ai batch')

  return { id, state, count, digest, costUsd, items: items.map(parseItem) }
}

/** The batch a card part names, or null when the part is not one. */
export function falBatchId(part: { toolName: string; input?: unknown }): string | null {
  if (part.toolName !== BATCH_CARD_TOOL || !isRecord(part.input)) return null
  const card = part.input.mexericaFalBatch

  return isRecord(card) && isText(card.batchId) && BATCH_ID.test(card.batchId) ? card.batchId : null
}

/** Whether every request makes one video, by what fal.ai calls its model: then the count is of videos. */
export const isVideoBatch = ({ items }: FalBatch) =>
  items.length > 0 &&
  items.every(
    ({ model, settings }) =>
      /video|h3-max/iu.test(model) &&
      settings.every(({ name, value }) => !/^num_(?!frames)/iu.test(name) || value === '1'),
  )
