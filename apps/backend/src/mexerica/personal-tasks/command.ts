// What every change to a person's tasks carries: its target, a once-only id and the entry's revision.
import { z } from 'zod'

export const id = z.string().uuid()
export const base = {
  id,
  opId: z.string().regex(/^\d{13}-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
}
export const update = { ...base, baseRev: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }
