// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A Live caption: one short line of what Live heard, said or is doing, pushed from main to the
// panel on its own channel. It is shown and dropped, never stored or logged.
import { counter, id, literal, record, type Infer } from './schema.ts'

export const SKYBERGA_LIVE_CAPTION_IPC = 'skyberga:v2:live:caption'
/** Characters, counted by code point, a caption line keeps. */
export const LIVE_CAPTION_MAX = 200

export const isLiveCaptionKind = literal('user', 'model', 'step')
export type LiveCaptionKind = Infer<typeof isLiveCaptionKind>

// Control characters, line and paragraph separators, bidirectional overrides and lone
// surrogates.
const unsafe =
  /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/

const captionText = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= LIVE_CAPTION_MAX * 2 &&
  value.trim() === value &&
  !unsafe.test(value) &&
  Array.from(value).length <= LIVE_CAPTION_MAX

export const isLiveCaption = record({
  sessionId: id,
  generation: counter,
  kind: isLiveCaptionKind,
  text: captionText,
})
export type LiveCaption = Infer<typeof isLiveCaption>

/**
 * The line a caption may carry: unsafe characters and runs of space become one space, and a
 * long line keeps its end, the part just said. Null when nothing is left.
 */
export function liveCaptionText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const flat = raw.replace(new RegExp(unsafe.source, 'g'), ' ').replace(/\s+/gu, ' ').trim()
  const text = Array.from(flat).slice(-LIVE_CAPTION_MAX).join('').trim()

  return text ? text : null
}
