import { createHash } from 'node:crypto'

import { declarativePassages, isDeclarativePassage } from '@/mexerica/research/claim-evidence'

export type Fact = { excerpt: string; value: string }

function normalize(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/\s+/gu, ' ')
    .replace(/[.!。！]$/u, '')
}

function quantity(text: string) {
  const [value, extra] = text.matchAll(/[+−-]?\p{Nd}+(?:[.,]\p{Nd}+)*/gu)

  return extra ? undefined : value
}

/** Use the whole declarative phrase, including the unit, as the context of one value. */
export function fingerprint(text: string) {
  const normalized = normalize(text)
  const found = quantity(normalized)
  const position = found?.index

  if (
    !found ||
    position === undefined ||
    !isDeclarativePassage(text) ||
    ((normalized.match(/\p{L}+/gu)?.length ?? 0) < 3 &&
      (normalized.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/gu)
        ?.length ?? 0) < 6)
  )
    return null
  const context =
    normalized.slice(0, position) + '\uFFFC' + normalized.slice(position + found[0].length)

  return createHash('sha256').update(context).digest('hex')
}

function matches(text: string, context: string): Fact[] {
  return declarativePassages(text).flatMap((excerpt) => {
    if (fingerprint(excerpt) !== context) return []
    const value = quantity(excerpt)?.[0]

    return value ? [{ excerpt, value }] : []
  })
}

const valueOf = (value: string) => value.normalize('NFKC').replace('−', '-')

export function observedFact(text: string, context: string): Fact | null {
  const [first, ...others] = matches(text, context)

  return first && others.every(({ value }) => valueOf(value) === valueOf(first.value))
    ? first
    : null
}

export function olderValues(previous: Fact, current: Fact, earlier: string[]): string[] {
  const values = new Set([valueOf(previous.value), ...earlier])

  values.delete(valueOf(current.value))

  return [...values].slice(0, 30)
}

export function findProposal(text: string, context: string, previous: string[], latest: Fact) {
  const [match, ...others] = matches(text, context)

  if (!match || others.length || !previous.includes(valueOf(match.value))) return null
  const start = text.indexOf(match.excerpt)
  const found = quantity(match.excerpt)
  const position = found?.index

  if (start < 0 || text.indexOf(match.excerpt, start + 1) >= 0 || !found || position === undefined)
    return null
  const replacement =
    match.excerpt.slice(0, position) +
    latest.value +
    match.excerpt.slice(position + found[0].length)

  return { original: match.excerpt, replacement, start }
}
