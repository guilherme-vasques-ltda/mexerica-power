import { z } from 'zod'

import { carriesCredential, redactReportText } from '@/mexerica/redaction'

// "Palavra-chave" means keyword. Only ignore this compound in the cue check.
// The full instructions still pass through the shared redaction rules.
export function validInstructions(text: string) {
  const cues = text.replace(/\bpalavras?[-‐‑ ]chaves?\b/giu, 'keyword')

  return !carriesCredential(cues) && redactReportText(text) === text
}

const selection = z.strictObject({
  runtimeId: z.string().trim().min(1).max(512),
  model: z.string().trim().min(1).max(200),
})

export const preferencesSchema = z.strictObject({
  selection: selection.nullable().default(null),
  // Omitted by old clients. Preserve what another device chose.
  decision: z
    .discriminatedUnion('mode', [
      z.strictObject({ mode: z.literal('off') }),
      z.strictObject({ mode: z.literal('chat') }),
      selection.extend({ mode: z.literal('model') }),
    ])
    .optional(),
  prompt: z.string().max(2000).trim(),
  personalize: z.boolean(),
})

export type ReplyPreferences = z.output<typeof preferencesSchema>
export type ReplyPick = z.output<typeof selection>
export const defaults: ReplyPreferences = {
  selection: null,
  decision: { mode: 'off' },
  prompt: '',
  personalize: true,
}

export function samePick(a: ReplyPick | null | undefined, b: ReplyPick) {
  return a?.runtimeId === b.runtimeId && a.model === b.model
}
