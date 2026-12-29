import { z } from 'zod'

import { zv } from '@/lib/validate'

import { noteSchema } from './note-input'

export const notesQuery = zv(
  'query',
  z
    .object({
      query: z.string().max(256).optional(),
      state: z.enum(['active', 'forgotten']).optional(),
    })
    .strict(),
)
export const version = z.number().int().positive().safe()
export const notePatch = zv('json', noteSchema.safeExtend({ version }))
export const noteDelete = zv(
  'query',
  z
    .object({
      version: z.string().regex(/^[1-9]\d{0,8}$/),
      purge: z.enum(['true', 'false']).optional(),
    })
    .strict(),
)
