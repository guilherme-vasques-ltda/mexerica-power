/** A picture the agent pushed for one of a question's options, and the part of it to show. */
export type OptionImage = {
  groupId: string
  fileId: string
  contentType: string
  alt: string
  crop?: { x: number; y: number; width: number; height: number }
}

/** More about one of a question's options, matched by its exact text. */
export type OptionDetail = { option: string; effect?: string; image?: OptionImage }

/** What the server keeps of a question's details, open or closed. */
export type RecordedDetails = {
  optionDetails?: OptionDetail[]
  questions?: { question: string; optionDetails?: OptionDetail[] }[]
}

const ID = /^[a-f\d]{24}$/i
const PICTURES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const INSIDE = 1 + 1e-9

const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value)
const words = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const record = (value: unknown) =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined

function parseCrop(value: unknown): OptionImage['crop'] | null {
  const { x, y, width, height } = record(value) ?? {}
  const sides = [x, y, width, height]

  if (!sides.every((side) => typeof side === 'number' && side >= 0 && side <= 1)) return null
  const crop = { x, y, width, height } as NonNullable<OptionImage['crop']>
  const inside = crop.x + crop.width <= INSIDE && crop.y + crop.height <= INSIDE

  return crop.width > 0 && crop.height > 0 && inside ? crop : null
}

function parseImage(value: unknown): OptionImage | undefined {
  const { groupId, fileId, contentType, alt, crop: asked } = record(value) ?? {}
  const crop = asked === undefined ? undefined : parseCrop(asked)

  if (!isId(groupId) || !isId(fileId) || crop === null || !words(alt)) return undefined
  if (typeof contentType !== 'string' || !PICTURES.has(contentType)) return undefined

  return { groupId, fileId, contentType, alt: words(alt), ...(crop && { crop }) }
}

/** Untrusted as read: a detail names its option, and a picture that does not check out is left out. */
export function parseOptionDetails(value: unknown): OptionDetail[] | undefined {
  if (!Array.isArray(value)) return undefined
  const details = value.flatMap((entry: unknown) => {
    const { option, effect, image: asked } = record(entry) ?? {}

    if (typeof option !== 'string' || !option.trim()) return []
    const image = parseImage(asked)

    return [{ option, ...(words(effect) && { effect: words(effect) }), ...(image && { image }) }]
  })

  return details.length ? details : undefined
}

export const detailOf = (details: readonly OptionDetail[] | undefined, option: string) =>
  details?.find((detail) => detail.option === option)

/**
 * A card's questions with what the server keeps of them, which wins over the words the stored call
 * had: the call never names a picture, and the Bot may have changed it since.
 */
export function withRecordedDetails<Q extends { question: string; optionDetails?: OptionDetail[] }>(
  questions: Q[],
  recorded: RecordedDetails | undefined,
): Q[] {
  if (!recorded) return questions

  return questions.map((entry) => {
    const kept = recorded.questions?.length
      ? recorded.questions.find(({ question }) => question === entry.question)
      : recorded

    return kept ? { ...entry, optionDetails: parseOptionDetails(kept.optionDetails) } : entry
  })
}
