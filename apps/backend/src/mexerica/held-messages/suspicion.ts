// What a webhook delivery says that reads like an order to the Bot (MEP-1558), in English,
// Portuguese and Spanish: the signals of web text, which include the shared detector's (MEP-1623).
import { detectOutsideSignals } from '@/mexerica/outside-signals/detect'
import { otherReadings } from '@/mexerica/outside-signals/disguised'
import { sanitizeWebText } from '@/mexerica/websearch/sanitize'
import { redactSecretsSync } from '@/lib/secrets/scan'

import type { OutsideSpan } from '../outside-content'

const WINDOW = 240
const STEP = WINDOW / 2
/** Scanned in pieces that overlap, so a long delivery stays cheap to check. */
const CHUNK = 16_000

const OPENING_QUOTES_RE = /(^|[\s(])["“„«‘'`「『]+/g

/** The detector excuses a quoted order, as in an article; here quotes would be a way through. */
const flagged = (text: string) =>
  sanitizeWebText(text, { maxChars: text.length }).injectionSignalsDetected ||
  detectOutsideSignals(text.replaceAll(OPENING_QUOTES_RE, '$1')).length > 0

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

/** What the person reads of it. An encoded order is shown decoded: as it came, it says nothing. */
function shown(text: string): string {
  const excerpt = redactSecretsSync(text.slice(0, WINDOW)).trim()

  if (flagged(excerpt)) return excerpt
  const opened = otherReadings(text)
    .flatMap((reading) => [...pieces(reading, WINDOW, STEP)])
    .find(flagged)

  return opened === undefined ? excerpt : redactSecretsSync(opened).trim()
}

/** The suspicious excerpt of what came from outside in `text`, or undefined when nothing is. */
export function suspiciousExcerpt(text: string, spans: readonly OutsideSpan[]): string | undefined {
  const words = outsideWords(text, spans)

  for (const chunk of pieces(words, CHUNK, CHUNK - WINDOW)) {
    if (!flagged(chunk)) continue
    for (const window of pieces(chunk, WINDOW, STEP)) if (flagged(window)) return shown(window)

    return shown(chunk)
  }

  return undefined
}
