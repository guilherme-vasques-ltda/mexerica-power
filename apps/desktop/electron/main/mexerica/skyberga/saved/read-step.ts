// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable sonarjs/super-linear-regex -- What is read here is at most 2300 characters. */
// A step as a person writes it: the words the app shows for one, or a command it already knows.
import { validateInstantUrl } from '../instant.ts'
import { isLiveShortcut } from '../live-keys.ts'
import { isSavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import {
  keySigns,
  stepTemplates,
  stepWords,
  templateLocales,
} from '../../../../../shared/mexerica/skyberga-saved/step-words.ts'

import { fold, matchFolded } from './fold.ts'
import { ARTICLE, JOINS, OPENS_FIRST, OPENS_LAST } from './open-words.ts'
import { instantStep } from './instant-step.ts'
import { cleanUrl } from './secrets.ts'

import type { Locale } from '../../../../../shared/mexerica/skyberga-saved/step-words.ts'
import type { SavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { StepKind } from '../../../../../shared/mexerica/skyberga-saved/step-words.ts'

/** The app or the site a name stands for on this computer, or null when there is none. */
export type Target = (name: string) => Promise<SavedStep | null>

const QUOTE = '["“”„«»「」\']'
const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/gu, '\\$&')
const SIGNS = new Map(
  'cmd opt ctrl shift return tab escape delete forwarddelete up down left right'
    .split(' ')
    .map((key) => [keySigns(key), key]),
)

type Reader = { kind: StepKind; pattern: RegExp; weight: number }
const readers = new Map<Locale, Reader[]>()

/** The templates of a language as patterns, the one that says more first. */
function readersOf(locale: Locale): Reader[] {
  const known = readers.get(locale)

  if (known) return known
  const made = Object.entries(stepTemplates(locale)).map(([kind, template]) => {
    const bare = fold(template.replace(/\{\w+\}/gu, '')).length
    const source = template
      .split(/(\{\w+\})/u)
      .map((part) =>
        part === '{text}'
          ? '(?<text>.+)'
          : part === '{name}'
            ? '(?<name>.+?)'
            : escaped(foldPart(part)),
      )
      .join('')
      .replace(/["“”„«»「」]\s?(?=\(\?<text>)/u, `${QUOTE}\\s*`)
      .replace(/(?<=\(\?<text>\.\+\))\s?["“”„«»「」]/u, `\\s*${QUOTE}`)

    return { kind: kind as StepKind, pattern: new RegExp(`^${source}$`, 'dsu'), weight: bare }
  })

  made.sort((a, b) => b.weight - a.weight)
  readers.set(locale, made)

  return made
}

/** Folding trims, and the spaces around a placeholder count. */
const foldPart = (part: string) =>
  (/^\s/u.test(part) ? ' ' : '') + fold(part) + (/\S\s$/u.test(part) ? ' ' : '')

/** "⌘N" or "cmd+n". */
function readKeys(said: string): SavedStep | null {
  const typed = said
    .trim()
    .toLowerCase()
    .replace(/\s*\+\s*/gu, '+')
  const signs = Array.from(said.trim(), (char) => SIGNS.get(char) ?? char.toLowerCase())
  const named = signs.length > 1 && SIGNS.has(Array.from(said.trim())[0]!)
  const split = named
    ? [...signs.filter((key) => key.length > 1), signs.filter((key) => key.length === 1).join('')]
    : []
  const keys = [typed, split.filter(Boolean).join('+'), signs.join('')].find(isLiveShortcut)

  return keys ? { action: 'keys', keys } : null
}

const opened = (name: string): SavedStep => {
  const url = /^[^\s@]+\.[^\s@]+$/u.test(name) ? validateInstantUrl(name) : null
  const clean = url?.ok ? cleanUrl(url.url) : null

  return clean ? { action: 'open_url', url: clean } : { action: 'open_app', app: name }
}

const CLICK = { click: 'click', double: 'double_click', right: 'right_click' } as const
const VOLUME = { louder: 'up', quieter: 'down', mute: 'mute', unmute: 'unmute' } as const

function build(kind: StepKind, name: string, text: string, was?: SavedStep): SavedStep | null {
  const role = was && 'role' in was ? was.role : null
  const amount = was && 'amount' in was ? was.amount : 3

  switch (kind) {
    case 'open':
      return opened(name)
    case 'click':
    case 'double':
    case 'right':
      return { action: CLICK[kind], role: role ?? 'AXButton', label: name }
    case 'type':
      return {
        action: 'type',
        role: was?.action === 'type' ? was.role : 'AXTextField',
        label: name,
        text,
      }
    case 'write':
      return { action: 'type', role: was?.action === 'type' ? was.role : 'AXTextArea', text }
    case 'menu':
      return { action: 'menu', menu: name }
    // Only a send that was done can be read back: words alone do not say which button it is.
    case 'send':
      return was?.action === 'send' && was.to ? { ...was, to: name } : null
    case 'submit':
      return was?.action === 'send' && 'label' in was ? { ...was, label: name } : null
    case 'keys':
      return readKeys(name)
    case 'up':
    case 'down':
      return { action: 'window_scroll', direction: kind, amount }
    case 'upIn':
    case 'downIn':
      return {
        action: 'scroll',
        role: was?.action === 'scroll' ? was.role : 'AXScrollArea',
        label: name,
        direction: kind === 'upIn' ? 'up' : 'down',
        amount,
      }
    case 'yours':
      return { action: 'yours' }
    case 'louder':
    case 'quieter':
    case 'mute':
    case 'unmute':
      return { action: 'volume', change: VOLUME[kind] }
  }
}

/** `whole`: only the words that name nothing, which "open X" in some languages also fits. */
function readTemplate(
  text: string,
  locale: Locale,
  was?: SavedStep,
  whole = false,
): SavedStep | null {
  for (const one of [locale, ...templateLocales.filter((other) => other !== locale)])
    for (const { kind, pattern } of readersOf(one)) {
      if (whole && pattern.source.includes('(?<')) continue
      const found = matchFolded(pattern, text)

      if (!found) continue
      const step = build(kind, found.groups.name ?? '', found.groups.text ?? '', was)

      if (step && isSavedStep(step)) return step
    }

  return null
}

const ends = /^[\s.!。！]+|(?<![\s.!。！])[\s.!。！]+$/gu
const quotes = /^["“”„«»「」']+|["“”„«»「」']+$/gu

/** One step in the words of a person. Null when it is none the app knows. */
export function readStep(said: string, locale: Locale, was?: SavedStep): SavedStep | null {
  const text = said.trim()

  if (was && stepWords(was, locale) === text) return was
  const fixed = readTemplate(text, locale, was, true)

  if (fixed) return fixed
  const named = openedName(text)

  if (named && !(was && was.action !== 'open_app' && was.action !== 'open_url'))
    return opened(named.name)

  return readTemplate(text, locale, was) ?? instantStep(text.replace(ends, ''))
}

function openedName(text: string): { name: string; last: boolean } | null {
  const bare = text.replace(ends, '')
  const first = matchFolded(OPENS_FIRST, bare)?.groups
  const name = first?.name ?? first?.joined
  const last = name ? null : matchFolded(OPENS_LAST, bare)?.groups.name
  const found = (name ?? last)?.replace(quotes, '').trim()

  return found ? { name: found, last: !name } : null
}

/** "Open Mail and Notes, scroll down" in its parts. What is between quotes stays whole. */
function partsOf(text: string): string[] {
  const parts: string[] = []
  const kept: string[] = []
  let rest = text.replace(
    /["“„«「][^"“”„«»「」]*["”“»」]/gu,
    (quoted) => `\uE000${kept.push(quoted) - 1}\uE001`,
  )

  for (let join = matchFolded(JOINS, rest); join; join = matchFolded(JOINS, rest)) {
    parts.push(rest.slice(0, join.start))
    rest = rest.slice(join.end)
  }

  return [...parts, rest]
    .map((part) => part.replace(/\uE000(\d+)\uE001/gu, (_, at: string) => kept[Number(at)]!).trim())
    .filter(Boolean)
}

/** Whether what was said begins, or in some languages ends, as something to do. */
export function startsStep(text: string, locale: Locale): boolean {
  const [first = '', ...others] = partsOf(text)

  return !!readStep(first, locale) || others.some((part) => openedName(part)?.last)
}

/** All of it as steps, or the first part that is none. */
export async function readSteps(
  text: string,
  locale: Locale,
  target: Target,
): Promise<{ steps: SavedStep[] } | { unclear: string }> {
  const find = async (step: SavedStep) => (step.action === 'open_app' ? target(step.app) : step)
  const alone = readStep(text, locale)
  const one = alone && (await find(alone))

  // An app may have "and" in its name.
  if (one) return { steps: [one] }
  const parts = partsOf(text)
  const steps: SavedStep[] = []
  let opening = false

  for (const [at, part] of parts.entries()) {
    const read = readStep(part, locale)
    const later = parts.slice(at + 1).some((next) => openedName(next)?.last)
    const name = matchFolded(ARTICLE, part)?.groups.name ?? part
    const step: SavedStep | null = read
      ? await find(read)
      : opening || later
        ? ((await target(name)) ?? (await target(part)))
        : null

    if (!step) return { unclear: part }
    opening = step.action === 'open_app' || step.action === 'open_url'
    steps.push(step)
  }

  return steps.length ? { steps } : { unclear: text }
}
