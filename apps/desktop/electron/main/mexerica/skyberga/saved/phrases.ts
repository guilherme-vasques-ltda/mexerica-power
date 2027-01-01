// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the person says about saved requests, and the steps of "when I say". Whole sentences only.
import { readStep } from '../../../../../shared/mexerica/skyberga-saved/step-words.ts'

import { capture } from './match.ts'
import { BARE, JOINS, OPEN } from './open-words.ts'
import { REMOVE, SAVE, TEACH_MARKED, TEACH_OPEN } from './phrase-tables.ts'

import type { SavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'

export type Split = { name: string; steps: string }
export type SavedPhrase =
  | { kind: 'save'; name: string }
  /** Several `splits` when speech dropped the comma: `sure` is false then. */
  | { kind: 'teach'; splits: Split[]; sure: boolean }
  | { kind: 'remove'; name: string }

const POLITE = [
  'por favor',
  'pfv',
  'please',
  "s'il te plaît",
  "s'il vous plaît",
  'bitte',
  'per favore',
  'per piacere',
  'proszę',
  'пожалуйста',
  'будь ласка',
  'tolong',
  'कृपया',
  'দয়া করে',
  'প্লিজ',
  'براہ کرم',
  'مہربانی کرکے',
  'お願いします',
  '부탁해',
  'หน่อย',
  'ด้วย',
  'ครับ',
  'ค่ะ',
]
const polite = POLITE.map((words) => words.replaceAll(' ', '\\s+')).join('|')
const EDGES = new RegExp(`^(?:${polite})[\\s,،]+|(?<![\\s,،])[\\s,،]*(?:${polite})$`, 'giu')
const MARKS = '\\s"\'“”„«»‘’「」『』'
const QUOTES = new RegExp(`^[${MARKS}]+|(?<![${MARKS}.!。！])[${MARKS}.!。！]+$`, 'gu')
/** Longer than any of these sentences: it is something for the conversation. */
const MAX_SENTENCE = 600

export const bareName = (name: string) => name.replace(QUOTES, '')

const sentence = (text: string) =>
  text
    .normalize('NFC')
    .trim()
    .replace(/(?<![\s.!。！])[\s.!。！]+$/u, '')
    .replace(EDGES, '')

function openSplits(rest: string): { splits: Split[]; sure: boolean } {
  const comma = /[,،，、]/u.exec(rest)

  if (comma)
    return {
      splits: [{ name: bareName(rest.slice(0, comma.index)), steps: rest.slice(comma.index + 1) }],
      sure: true,
    }
  const splits = [...rest.matchAll(/\s+/gu)].map((gap) => ({
    name: bareName(rest.slice(0, gap.index)),
    steps: rest.slice(gap.index + gap[0].length),
  }))

  return { splits, sure: false }
}

export function parseSavedPhrase(text: string): SavedPhrase | null {
  if (text.length > MAX_SENTENCE || /[?？؟]\s*$/u.test(text)) return null
  const said = sentence(text)
  const saved = capture(SAVE, said)

  if (saved) {
    const name = bareName(saved.name || saved.other || '')

    return name ? { kind: 'save', name } : null
  }
  const removed = capture(REMOVE, said)

  if (removed) return { kind: 'remove', name: bareName(removed.name) }
  const marked = capture(TEACH_MARKED, said)

  if (marked)
    return {
      kind: 'teach',
      splits: [{ name: bareName(marked.name), steps: marked.steps }],
      sure: true,
    }
  const open = capture(TEACH_OPEN, said)
  const found = open && openSplits(open.rest)

  return found?.splits.length ? { kind: 'teach', ...found } : null
}

/** The app or site a name stands for, or null when this computer knows none. */
export type Target = (name: string) => Promise<SavedStep | null>
type Part = { step: SavedStep; verb?: boolean; bare?: boolean }
type Read = { parts: Part[] } | { failed: string }

/** True when `text` asks to open something, whether or not that something exists. */
export const asksToOpen = (text: string) => capture(OPEN, sentence(text)) !== null

async function readPart(
  text: string,
  target: Target,
  fallback: (text: string) => SavedStep | null,
): Promise<Part | null> {
  const opening = capture(OPEN, text)

  if (opening) {
    const step = await target(bareName(opening.app))

    if (step) return { step, verb: true }
  }
  const other = readStep(text, undefined, fallback)

  // A sentence of a step may name an app this computer does not have.
  if (other && other.action !== 'open_app') return { step: other }
  const named = other && (await target(other.app))

  if (named) return { step: named }
  const bare = capture(BARE, text)
  const step = bare && (await target(bareName(bare.app)))

  return step ? { step, bare: true } : null
}

/** The steps in the order said, or the first part that is no simple step. */
export async function readSteps(
  text: string,
  target: Target,
  fallback: (text: string) => SavedStep | null,
): Promise<{ steps: SavedStep[] } | { part: string }> {
  const seen = new Map<string, Promise<Read>>()

  // The longest start that is a step wins, so a name that holds an "and" stays whole.
  async function read(rest: string): Promise<Read> {
    const whole = await readPart(rest, target, fallback)

    if (whole) return { parts: [whole] }
    let failed = rest

    for (const join of [...rest.matchAll(JOINS)].reverse()) {
      const head = rest.slice(0, join.index).trim()
      const tail = rest.slice(join.index + join[0].length).trim()
      const first = head && tail ? await readPart(head, target, fallback) : null

      if (!first) continue
      const after = await once(tail)

      if ('parts' in after) return { parts: [first, ...after.parts] }
      failed = after.failed
    }

    return { failed }
  }
  function once(rest: string) {
    const found = seen.get(rest) ?? read(rest)

    seen.set(rest, found)

    return found
  }
  const said = sentence(text)
  const found = await once(said)

  if ('failed' in found) return { part: found.failed }
  // A bare name opens only beside one that says "open".
  const { parts } = found
  const opens = (part?: Part): boolean => part !== undefined && Boolean(part.verb ?? part.bare)
  const lent = parts.map(({ verb }) => Boolean(verb))

  for (const _ of parts)
    parts.forEach((part, at) => {
      if (part.bare && [at - 1, at + 1].some((next) => opens(parts[next]) && lent[next]))
        lent[at] = true
    })
  const alone = parts.findIndex((part, at) => part.bare && !lent[at])

  return alone >= 0 ? { part: said } : { steps: parts.map(({ step }) => step) }
}
