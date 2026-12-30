import { z } from 'zod'

const label = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\p{Cc}<>]+$/u)
const key = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{1,64}$/u)

export const deliveryShape = z
  .object({
    id: key.describe(
      'Stable identifier for this deliverable within the request. Reuse it across its steps.',
    ),
    name: label.optional().describe('Short display name for the deliverable. No instructions.'),
    part: key.optional().describe('Reuse for a revised attempt at this part by the same Bot.'),
  })
  .strict()

export type DeliveryLink = z.infer<typeof deliveryShape>
