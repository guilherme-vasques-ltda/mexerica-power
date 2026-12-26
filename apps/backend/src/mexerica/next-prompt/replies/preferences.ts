import { z } from 'zod'

import { carriesCredential, redactReportText } from '@/mexerica/redaction'

export const preferencesSchema = z.strictObject({
  selection: z
    .strictObject({
      runtimeId: z.string().min(1).max(512),
      model: z.string().min(1).max(200),
    })
    .nullable()
    .default(null),
  prompt: z
    .string()
    .max(2000)
    .trim()
    .refine((text) => !carriesCredential(text) && redactReportText(text) === text),
  personalize: z.boolean(),
})

export type ReplyPreferences = z.output<typeof preferencesSchema>
export const defaults: ReplyPreferences = { selection: null, prompt: '', personalize: true }
