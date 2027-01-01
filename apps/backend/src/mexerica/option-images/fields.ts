import { z } from 'zod'

import type { AskedOptionDetail } from './types'

const fraction = z.number().min(0).max(1)
const INSIDE = 1 + 1e-9

const crop = z
  .strictObject({ x: fraction, y: fraction, width: fraction, height: fraction })
  .refine(
    ({ x, y, width, height }) =>
      width > 0 && height > 0 && x + width <= INSIDE && y + height <= INSIDE,
    'The crop must have an area and lie inside the picture.',
  )

const image = z.strictObject({
  groupId: z.string().min(1),
  fileName: z.string().min(1).optional(),
  alt: z.string().trim().min(1).max(300),
  crop: crop.optional(),
})

export const strictOptionDetails = z
  .array(
    z.strictObject({
      option: z.string().trim().min(1).max(300),
      effect: z.string().trim().min(1).max(200).optional(),
      image: image.optional(),
    }),
  )
  .min(1)
  .max(5)

// Every Agent carries its tools on every turn, so they advertise the shape once, in words, and
// `strictOptionDetails` checks it when the question is asked.
const advertised = z.array(z.looseObject({})) as unknown as z.ZodType<AskedOptionDetail[]>

export const subOptionDetailsField = advertised

export const optionDetailsField = advertised.describe(
  'To pick between versions you made, single choice: [{option (same text), effect?, image?: {groupId (transfer-push.sh), fileName?, alt, crop?: {x,y,width,height} 0-1}}]. A pick authorizes no publishing or spending.',
)

export const sameOptionDetailsField = advertised.describe(
  "Same as request_user_decision's `optionDetails`.",
)
