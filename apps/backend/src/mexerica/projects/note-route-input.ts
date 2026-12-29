import { z } from 'zod'

import { zv } from '@/lib/validate'

import { NOTE_LIMITS } from './notes'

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
export const notePatch = zv(
  'json',
  z
    .object({ version, kind: z.enum(['note', 'decision']), text: z.string().trim().min(1) })
    .strict()
    .refine((input) => input.text.length <= NOTE_LIMITS[input.kind], 'Too long'),
)
export const noteDelete = zv(
  'query',
  z
    .object({
      version: z.string().regex(/^[1-9]\d{0,8}$/),
      purge: z.enum(['true', 'false']).optional(),
    })
    .strict(),
)
