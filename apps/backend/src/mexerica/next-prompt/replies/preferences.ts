import { z } from 'zod'

import { carriesCredential, redactReportText } from '@/mexerica/redaction'

// "Palavra-chave" means keyword. Only ignore this compound in the cue check.
// The full instructions still pass through the shared redaction rules.
export function validInstructions(text: string) {
  const cues = text.replace(/\bpalavras?[-‐‑ ]chaves?\b/giu, 'keyword')

  return !carriesCredential(cues) && redactReportText(text) === text
}

export const preferencesSchema = z.strictObject({
  selection: z
    .strictObject({
      runtimeId: z.string().min(1).max(512),
      model: z.string().min(1).max(200),
    })
    .nullable()
    .default(null),
  prompt: z.string().max(2000).trim(),
  personalize: z.boolean(),
})

export type ReplyPreferences = z.output<typeof preferencesSchema>
export const defaults: ReplyPreferences = { selection: null, prompt: '', personalize: true }
