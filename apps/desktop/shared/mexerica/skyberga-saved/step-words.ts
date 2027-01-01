// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The words of a saved step, one table that writes the sentence and reads it back.
import { EAST_STEP_WORDS } from './step-words-east.ts'
import { WEST_STEP_WORDS } from './step-words-west.ts'

import type { SavedStep } from './types.ts'

export type StepWords = Record<
  | 'open'
  | 'click'
  | 'double'
  | 'right'
  | 'typeIn'
  | 'type'
  | 'pick'
  | 'press'
  | 'down'
  | 'up'
  | 'downIn'
  | 'upIn'
  | 'louder'
  | 'quieter'
  | 'mute'
  | 'unmute',
  string
>

const WORDS = { ...WEST_STEP_WORDS, ...EAST_STEP_WORDS }

export type StepLocale = keyof typeof WORDS

export const STEP_LOCALES = Object.keys(WORDS) as StepLocale[]

const VOLUME = { up: 'louder', down: 'quieter', mute: 'mute', unmute: 'unmute' } as const

const shownUrl = (url: string) => url.replace(/^https:\/\//, '').replace(/^([^/]+)\/$/, '$1')

function parts(step: SavedStep): [keyof StepWords, Record<string, string>] {
  switch (step.action) {
    case 'open_app':
      return ['open', { x: step.app }]
    case 'open_url':
      return ['open', { x: shownUrl(step.url) }]
    case 'keys':
      return ['press', { x: step.keys }]
    case 'menu':
      return ['pick', { x: step.menu }]
    case 'window_scroll':
      return [step.direction, {}]
    case 'scroll':
      return [`${step.direction}In`, { x: step.label }]
    case 'click':
      return ['click', { x: step.label }]
    case 'double_click':
      return ['double', { x: step.label }]
    case 'right_click':
      return ['right', { x: step.label }]
    case 'type':
      return step.label
        ? ['typeIn', { text: step.text, x: step.label }]
        : ['type', { text: step.text }]
    case 'volume':
      return [VOLUME[step.change], {}]
  }
}

const wordsIn = (locale: string) => WORDS[locale as StepLocale] ?? WORDS.en

export function stepText(step: SavedStep, locale: string): string {
  const [key, values] = parts(step)

  return wordsIn(locale)[key].replace(/\{(x|text)\}/g, (_, name: string) => values[name])
}

const QUOTES = '[“”„"«»「」『』]'

function pattern(template: string) {
  const source = template
    .replace(/[.*+?^$()|[\]\\]/g, '\\$&')
    // One pass, so a class just written is not read as a quote again.
    .replace(/« | »|[“”„"「」'’]/g, (mark) => {
      if (mark === "'" || mark === '’') return "['’]"

      return `\\s*${QUOTES}\\s*`
    })
    .replace('{x}', '(?<x>.+?)')
    .replace('{text}', '(?<text>[\\s\\S]+)')

  return new RegExp(`^${source}$`, 'iu')
}

type Template = { key: keyof StepWords; weight: number; match: RegExp }

// The template with the most words of its own wins: "open the menu of X" is not "open X".
const TEMPLATES: Template[] = Object.values(WORDS)
  .flatMap((words) =>
    (Object.entries(words) as [keyof StepWords, string][]).map(([key, template]) => ({
      key,
      weight: template.replace(/\{(x|text)\}/g, '').length,
      match: pattern(template),
    })),
  )
  .sort((a, b) => b.weight - a.weight)

const ADDRESS =
  /^(?:https?:\/\/)?(?:localhost|(?:[\p{L}\p{N}-]+\.)+\p{L}{2,})(?::\d+)?(?:\/\S*)?$/iu

function opened(target: string): SavedStep | null {
  if (!ADDRESS.test(target)) return { action: 'open_app', app: target }
  try {
    const url = new URL(/^https?:/i.test(target) ? target : `https://${target}`)

    return { action: 'open_url', url: url.href }
  } catch {
    return null
  }
}

const CLICKS = { click: 'click', double: 'double_click', right: 'right_click' } as const

/** The role of a control is not in the sentence: it comes from what stood there before. */
function build(
  key: keyof StepWords,
  { x = '', text = '' }: Record<string, string>,
  was?: SavedStep,
): SavedStep | null {
  switch (key) {
    case 'open':
      return opened(x)
    case 'press':
      return /^[a-z0-9+=\-[\],./]+$/i.test(x) ? { action: 'keys', keys: x.toLowerCase() } : null
    case 'pick':
      return x.includes('>') ? { action: 'menu', menu: x } : null
    case 'up':
    case 'down': {
      const amount = was?.action === 'window_scroll' ? was.amount : 3

      return { action: 'window_scroll', direction: key, amount }
    }
    case 'upIn':
    case 'downIn': {
      if (was?.action !== 'scroll') return null
      const direction = key === 'upIn' ? 'up' : 'down'

      return { action: 'scroll', role: was.role, label: x, direction, amount: was.amount }
    }
    case 'click':
    case 'double':
    case 'right':
      return was?.action === CLICKS[key] ? { action: CLICKS[key], role: was.role, label: x } : null
    case 'typeIn':
      return was?.action === 'type' ? { action: 'type', role: was.role, label: x, text } : null
    case 'type': {
      const role = was?.action === 'type' && !was.label ? was.role : 'AXTextArea'

      return { action: 'type', role, text }
    }
    case 'louder':
      return { action: 'volume', change: 'up' }
    case 'quieter':
      return { action: 'volume', change: 'down' }
    case 'mute':
    case 'unmute':
      return { action: 'volume', change: key }
  }
}

/** Null when the sentence is not one of a step. `fallback` reads what the templates do not. */
export function readStep(
  sentence: string,
  was?: SavedStep,
  fallback?: (text: string) => SavedStep | null,
): SavedStep | null {
  const said = sentence.normalize('NFC').trim()

  if (was && STEP_LOCALES.some((locale) => stepText(was, locale) === said)) return was
  const bare = said.replace(/(?<![.!。！])[.!。！]+$/u, '')

  for (const { key, match } of TEMPLATES) {
    const found = match.exec(bare)

    if (found) return build(key, { ...found.groups }, was)
  }

  return fallback?.(said) ?? null
}
