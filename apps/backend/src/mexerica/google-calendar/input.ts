import { z } from 'zod'

const DATE = /^\d{4}-\d{2}-\d{2}$/u
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/u

const when = z
  .string()
  .max(40)
  .refine(
    (value) => (DATE.test(value) || DATE_TIME.test(value)) && Number.isFinite(Date.parse(value)),
    {
      message: 'Use YYYY-MM-DD or an ISO 8601 date and time with its offset',
    },
  )

const zone = z
  .string()
  .max(64)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value })

      return true
    } catch {
      return false
    }
  })

/** An event's fields as the app and the Bot send them; Google gets only what is given. */
export const eventInput = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  start: when.optional(),
  end: when.optional(),
  allDay: z.boolean().optional(),
  timeZone: zone.optional(),
  location: z.string().max(500).nullable().optional(),
  description: z.string().max(8000).nullable().optional(),
  attendees: z.array(z.string().trim().toLowerCase().email().max(254)).max(50).optional(),
})

export type EventInputBody = z.infer<typeof eventInput>
