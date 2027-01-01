import type { PinnedPageReading } from './pinned-page'

type ReadingMeta = Pick<PinnedPageReading, 'checkedAt' | 'calls' | 'usageUnknown'>
export type ClaimEvidence = ReadingMeta &
  ({ status: 'supported' | 'contradiction'; excerpt: string } | { status: 'unproven' })

const comparable = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/[.!。！]$/u, '')

const substance = (text: string) =>
  comparable(text)
    .match(/[+-]?\p{N}+(?:[.,]\p{N}+)*|[\p{L}\p{M}\p{S}%]+/gu)
    ?.join('') ?? ''

/** Ignore cosmetic changes to casing, whitespace and ordinary punctuation. */
export const materialChange = (before: string, after: string) =>
  substance(before) !== substance(after)

function quantityContext(text: string): string | null {
  const quantities = [...text.matchAll(/\p{N}+(?:[.,]\p{N}+)*/gu)]

  // Same unit and complete surrounding wording have to match. A shared number alone is no proof.
  return quantities.length === 1 && (text.match(/\p{L}+/gu)?.length ?? 0) >= 3
    ? text.replace(quantities[0]![0], '\uFFFC')
    : null
}

export function isDeclarativePassage(text: string): boolean {
  return !/[?？؟﹖]/u.test(text) && /\p{L}/u.test(text)
}

export function declarativePassages(text: string) {
  return text
    .split(/\r?\n/u)
    .flatMap((line) =>
      /^\s*[>“"'\x60]/u.test(line)
        ? []
        : line.replace(/^\s*(?:#{1,6}|[-*])\s+/u, '').split(/(?<=[.!?。！？؟﹖])\s+/u),
    )
    .map((line) => line.trim())
    .filter((line) => line.length <= 1_000 && isDeclarativePassage(line))
}

/** Compare just this claim with this reading, with no earlier verdict or proposal as input. */
export function assessClaim(claim: string, reading: PinnedPageReading): ClaimEvidence {
  const { checkedAt, calls, usageUnknown } = reading
  const receipt = { checkedAt, calls, ...(usageUnknown && { usageUnknown }) }

  if (reading.status !== 'read' || reading.truncated || !isDeclarativePassage(claim))
    return { status: 'unproven', ...receipt }
  const wording = comparable(claim)
  const shape = quantityContext(wording)
  let supporting: string | undefined
  let conflicting: string | undefined

  for (const passage of declarativePassages(reading.text)) {
    const found = comparable(passage)

    if (found === wording) supporting ??= passage
    else if (shape && quantityContext(found) === shape) {
      if (conflicting && comparable(conflicting) !== found)
        return { status: 'unproven', ...receipt }
      conflicting = passage
    }
  }
  if (supporting && !conflicting) return { status: 'supported', excerpt: supporting, ...receipt }
  if (conflicting && !supporting)
    return { status: 'contradiction', excerpt: conflicting, ...receipt }

  return { status: 'unproven', ...receipt }
}
