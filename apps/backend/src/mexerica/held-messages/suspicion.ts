// What a webhook delivery says that reads like an order to the Bot (MEP-1558), in English,
// Portuguese and Spanish: the signals of web text, which include the shared detector's (MEP-1623).
import { detectOutsideSignals, phrasesIn } from '@/mexerica/outside-signals/detect'
import { decoded, otherReadings } from '@/mexerica/outside-signals/disguised'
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

/** Whether a person reads the order in the text as it is. */
const readable = (text: string) => phrasesIn(text.replaceAll(OPENING_QUOTES_RE, '$1')).size > 0

/** On one line and without characters nobody sees: neither can split a sentence or turn it around. */
const oneLine = (text: string) => text.replaceAll(/\p{Cf}/gu, '').replaceAll(/[\s\p{Cc}]+/gu, ' ')

/** The event's own words on one line: escaped or real line breaks cannot split a sentence. */
function outsideWords(text: string, spans: readonly OutsideSpan[]): string {
  return oneLine(
    spans
      .map(([start, end]) => text.slice(start, end))
      .join(' ')
      .replaceAll(/\\[nrt]/g, ' '),
  )
}

function* pieces(text: string, size: number, step: number): Generator<string> {
  for (let at = 0; at === 0 || at + size - step < text.length; at += step)
    yield text.slice(at, at + size)
}

/** What the person reads of it. A disguised order is shown undone: as it came, it says nothing. */
export function shownExcerpt(text: string): string {
  const excerpt = redactSecretsSync(text.slice(0, WINDOW)).trim()

  if (readable(excerpt)) return excerpt
  // Secrets go first: written backwards or in rot13, the filter would no longer know one.
  const opened = [...decoded(text), ...otherReadings(redactSecretsSync(text))]
    .flatMap((reading) => [...pieces(oneLine(reading), WINDOW, STEP)])
    .find(readable)

  return opened === undefined ? excerpt : redactSecretsSync(opened).trim()
}

/** The suspicious excerpt of what came from outside in `text`, or undefined when nothing is. */
export function suspiciousExcerpt(text: string, spans: readonly OutsideSpan[]): string | undefined {
  const words = outsideWords(text, spans)

  for (const chunk of pieces(words, CHUNK, CHUNK - WINDOW)) {
    if (!flagged(chunk)) continue
    for (const window of pieces(chunk, WINDOW, STEP))
      if (flagged(window)) return shownExcerpt(window)

    return shownExcerpt(chunk)
  }

  return undefined
}
