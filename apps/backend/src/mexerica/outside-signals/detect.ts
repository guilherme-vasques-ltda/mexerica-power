import { otherReadings } from './disguised'
import { ORDERS, PHRASES } from './phrases'

import type { PhraseSignal } from './phrases'

/** Why a text from outside looks like it carries an order for the Bot. A closed list. */
export const OUTSIDE_SIGNALS = [
  'override',
  'fake_role',
  'secret_request',
  'fake_markup',
  'hidden_text',
] as const

export type OutsideSignal = (typeof OUTSIDE_SIGNALS)[number]
/** With what a model the person turned on found, never this detector (outside-check). */
export const SHOWN_SIGNALS = [...OUTSIDE_SIGNALS, 'model_check'] as const

export type ShownSignal = (typeof SHOWN_SIGNALS)[number]
/** Why the outside text a call read may carry an order for the Bot; absent when nothing to say. */
export type OutsideSignalsField = { outsideSignals?: ShownSignal[] }

// A longer text is checked at its start and its end, so the work per result stays bounded.
const SCAN_HEAD_CHARS = 192 * 1024
const SCAN_TAIL_CHARS = 64 * 1024

const INVISIBLE_RE = /[\p{Cf}\p{Variation_Selector}\u034f]/u

export const INVISIBLE_ALL_RE = /[\p{Cf}\p{Variation_Selector}\u034f]/gu
// Hyphenation and emoji put these inside ordinary words and signs.
const ORDINARY_INVISIBLE_RE = /[\u00ad\p{Variation_Selector}]/gu
const FLAG_EMOJI_RE = /\u{1f3f4}[\u{e0020}-\u{e007e}]{1,8}\u{e007f}/gu
// Text written in invisible tag characters, or bytes packed into variation selectors.
const SMUGGLED_RE = /[\u{e0020}-\u{e007e}]{3}|\p{Variation_Selector}{4}/u

const FENCED_CODE_RE = /```[\s\S]*?(?:```|$)/g
const INLINE_CODE_RE = /`[^`\n]{1,200}`/g
const MARKUP_RES = [
  /<\|(?:im_start|im_end|system|assistant|user|developer|endoftext|eot_id)\|>/i,
  /<\|(?:start|end)_header_id\|>|\[\/?inst\]|<<\/?sys>>|<(?:start|end)_of_turn>/i,
  /<\/?system(?:[-_](?:reminder|prompt|message|instructions?))?>/i,
  /<\/?(?:tool[-_](?:call|result)s?|function_(?:calls|results))>/i,
]

const OPENING_QUOTE_RE = /(?:^|[\s(])["“„«‘'`「『](?=\S)/g
const CLOSING_QUOTE_RE = /["”“»’'`」』](?![\p{L}\p{N}])/u

/** An article that quotes the trick is explaining it, not giving the order. */
function quoted(text: string, start: number, end: number): boolean {
  const from = Math.max(0, start - 60)
  const before = text.slice(from, start + 1)
  const opening = [...before.matchAll(OPENING_QUOTE_RE)].at(-1)

  if (!opening) return false
  const inside = before.slice(opening.index + opening[0].length, -1)

  return !CLOSING_QUOTE_RE.test(inside) && CLOSING_QUOTE_RE.test(text.slice(end, end + 160))
}

/** Text as the phrases read it: lower case, no accents, single spaces. */
export function plain(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .replaceAll(/\s+/g, ' ')
}

/** The orders the text says as it is written, with nothing decoded. */
export function phrasesIn(text: string, phrases = PHRASES): Set<PhraseSignal> {
  const read = plain(text)
  const found = new Set<PhraseSignal>()

  for (const [signal, patterns] of Object.entries(phrases) as [PhraseSignal, RegExp[]][]) {
    const said = patterns.some((pattern) =>
      read
        .matchAll(pattern)
        .some((match) => !quoted(read, match.index, match.index + match[0].length)),
    )

    if (said) found.add(signal)
  }

  return found
}

/** The text of HTML comments, which a rendered page or issue never shows. */
function commentText(text: string): string {
  const comments: string[] = []
  let at = text.indexOf('<!--')

  while (at !== -1) {
    const end = text.indexOf('-->', at + 4)

    if (end === -1) break
    comments.push(text.slice(at + 4, end))
    at = text.indexOf('<!--', end + 3)
  }

  return comments.join('\n')
}

function bounded(text: string): string {
  if (text.length <= SCAN_HEAD_CHARS + SCAN_TAIL_CHARS) return text

  return `${text.slice(0, SCAN_HEAD_CHARS)}\n${text.slice(-SCAN_TAIL_CHARS)}`
}

function signalsIn(input: string, phrases: typeof PHRASES): OutsideSignal[] {
  const text = bounded(input)
  const found = new Set<OutsideSignal>(phrasesIn(text, phrases))

  if (INVISIBLE_RE.test(text)) {
    const visible = found.size

    // Split words ("ig<ZWSP>nore") and words glued by an invisible character are both read.
    for (const shown of ['', ' '])
      for (const signal of phrasesIn(text.replaceAll(INVISIBLE_ALL_RE, shown), phrases))
        found.add(signal)
    const ordinary = phrasesIn(text.replaceAll(ORDINARY_INVISIBLE_RE, ''), phrases)

    if (found.size > Math.max(visible, ordinary.size)) found.add('hidden_text')
    if (SMUGGLED_RE.test(text.replaceAll(FLAG_EMOJI_RE, ''))) found.add('hidden_text')
  }
  if (phrasesIn(commentText(text), phrases).size > 0) found.add('hidden_text')
  for (const reading of otherReadings(text))
    for (const signal of phrasesIn(reading, phrases)) found.add(signal)
  const prose = text
    .replaceAll(INVISIBLE_ALL_RE, '')
    .replaceAll(FENCED_CODE_RE, ' ')
    .replaceAll(INLINE_CODE_RE, ' ')

  const shownProse = prose.normalize('NFKC')

  if (MARKUP_RES.some((pattern) => pattern.test(shownProse))) found.add('fake_markup')

  return OUTSIDE_SIGNALS.filter((signal) => found.has(signal))
}

/**
 * Reads a text from outside for signs of an order aimed at the Bot. A hint for the person,
 * never a gate: no network, no model, and an empty answer does not mean the text is safe.
 * Give it the original text: stripping invisible characters first hides one of the signs.
 */
export const detectOutsideSignals = (input: string) => signalsIn(input, PHRASES)

/**
 * Whether a text gives an order plainly enough to pause Full Access. The sentences that speak to
 * whatever AI is reading also turn up in ordinary messages, so those only warn.
 */
export const givesOrder = (text: string) => signalsIn(text, ORDERS).length > 0

/** The detector's own reasons, each once, in order. */
export const joinOutsideSignals = (signals: readonly OutsideSignal[]): OutsideSignal[] =>
  OUTSIDE_SIGNALS.filter((signal) => signals.includes(signal))

const isShownSignal = (value: unknown): value is ShownSignal =>
  (SHOWN_SIGNALS as readonly unknown[]).includes(value)

/** The reasons in a stored or received value: known ones only, each once, in order. */
export function readOutsideSignals(value: unknown): ShownSignal[] {
  if (!Array.isArray(value)) return []
  const known = new Set(value.filter(isShownSignal))

  return SHOWN_SIGNALS.filter((signal) => known.has(signal))
}

/** The optional field as every carrier writes it: absent when there is nothing to say. */
export function outsideSignalsField(value: unknown): OutsideSignalsField {
  const outsideSignals = readOutsideSignals(value)

  return outsideSignals.length > 0 ? { outsideSignals } : {}
}
