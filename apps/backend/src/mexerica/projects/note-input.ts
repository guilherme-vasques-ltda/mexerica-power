import { AppError } from '@/lib/errors'
import { redactSecrets } from '@/lib/secrets/scan'
import { terms } from '../notebooks/store'
import { z } from 'zod'
import { captureSchema } from '../wiki-source'
import { referencesSchema } from './references'
/** The limits the Desktop's project memory already had. */
export const NOTE_LIMITS = { note: 800, decision: 500, perKind: 24 } as const

export const noteSchema = z
  .object({
    kind: z.enum(['note', 'decision']),
    text: z.string().trim().min(1),
    references: referencesSchema.optional(),
    capture: captureSchema.optional(),
  })
  .strict()
  .refine((input) => input.text.length <= NOTE_LIMITS[input.kind], 'Too long')

export type NoteInput = z.infer<typeof noteSchema>
export async function checked(input: NoteInput) {
  if ((await redactSecrets(input.text)).matches.length)
    throw new AppError(400, 'invalid_request', 'Remove credentials from the project note')

  return { kind: input.kind, text: input.text, words: terms(input.text) }
}

export type NoteChange = NoteInput | 'forget' | 'purge'
