// What a webhook delivery says that reads like an order to the Bot (MEP-1558). The signal is the one
// sanitizeWebText returns; the shared detector (MEP-1623) replaces `flagged` and nothing else here.
import { sanitizeWebText } from '@/mexerica/websearch/sanitize'
import { redactSecretsSync } from '@/lib/secrets/scan'

import type { OutsideSpan } from '../outside-content'

const WINDOW = 240
const STEP = WINDOW / 2
/** Scanned in pieces that overlap, so a long delivery stays cheap to check. */
const CHUNK = 16_000

const flagged = (text: string) =>
  sanitizeWebText(text, { maxChars: text.length }).injectionSignalsDetected

/** The event's own words on one line: escaped or real line breaks cannot split a sentence. */
function outsideWords(text: string, spans: readonly OutsideSpan[]): string {
  return spans
    .map(([start, end]) => text.slice(start, end))
    .join(' ')
    .replaceAll(/\\[nrt]/g, ' ')
    .replaceAll(/\p{Cf}/gu, '')
    .replaceAll(/[\s\p{Cc}]+/gu, ' ')
}

function* pieces(text: string, size: number, step: number): Generator<string> {
  for (let at = 0; at === 0 || at + size - step < text.length; at += step)
    yield text.slice(at, at + size)
}

/** The suspicious excerpt of what came from outside in `text`, or undefined when nothing is. */
export function suspiciousExcerpt(text: string, spans: readonly OutsideSpan[]): string | undefined {
  const words = outsideWords(text, spans)

  for (const chunk of pieces(words, CHUNK, CHUNK - WINDOW)) {
    if (!flagged(chunk)) continue
    for (const window of pieces(chunk, WINDOW, STEP))
      if (flagged(window)) return redactSecretsSync(window).trim()

    return redactSecretsSync(chunk.slice(0, WINDOW)).trim()
  }

  return undefined
}
