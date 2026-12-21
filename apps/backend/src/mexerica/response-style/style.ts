import { z } from 'zod'

export const RESPONSE_STYLE_MAX_CHARS = 1_200

export const DEFAULT_RESPONSE_STYLE = [
  'Keep answers short and factual.',
  'Use short sentences and plain words.',
  'Lead with the answer, then add only the detail that helps.',
  'Do not use exclamation marks.',
  'Do not invent data. When you do not know, say so.',
].join('\n')

/** Any tag of ours loses its `<`, so the style can never open or close a block. */
const OWN_TAG = /<(\s{0,8}\/?\s{0,8}(?:nuphos|mexerica)_)/giu
// eslint-disable-next-line no-control-regex -- stripping control characters is the point
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u2028\u2029]/gu

export function normalizeResponseStyle(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/\r\n?/gu, '\n')
    .replace(CONTROL, '')
    .replace(OWN_TAG, '&lt;$1')
    .split('\n')
    .map((line) => line.replace(/[^\S\n]+/gu, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()
}

export const responseStylePatch = z.union([
  z
    .object({
      text: z
        .string()
        .transform(normalizeResponseStyle)
        .refine((text) => text.length <= RESPONSE_STYLE_MAX_CHARS, {
          message: `The response style can have at most ${String(RESPONSE_STYLE_MAX_CHARS)} characters`,
        }),
    })
    .strict(),
  z.object({ reset: z.literal(true) }).strict(),
])

export type ResponseStylePatch = z.infer<typeof responseStylePatch>

export type EffectiveResponseStyle = {
  text: string
  maxChars: number
  isDefault: boolean
}
