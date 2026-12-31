import { z } from 'zod'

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

export const optionDetailsList = z
  .array(
    z.strictObject({
      option: z.string().trim().min(1).max(300),
      effect: z.string().trim().min(1).max(200).optional(),
      image: image.optional(),
    }),
  )
  .min(1)
  .max(5)

export const optionDetailsField = optionDetailsList.describe(
  'You made the versions and ask which direction: per `option` (same text), a short `effect` and/or `image` (a transfer-push.sh groupId, `fileName` if it has several files, `alt`, `crop` in fractions 0 to 1). Single choice only. A pick is a preference: it authorizes no publishing or spending.',
)
