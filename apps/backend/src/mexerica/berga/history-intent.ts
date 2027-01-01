import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { fullyCarriedHistoryStart } from '@/lib/claude-code-preview/preview-history-preamble'
import { carriesOutsideSpans } from '@/mexerica/stored-message-text'

import { answerOf, LINE_CHARS, MAX_ITEMS, messageText, newest } from './history-parts'

import type { UIMessage } from 'ai'

const INTENT_CHARS = 1_500
const OMITTED = '[…]'
const GAP = ` ${OMITTED} `
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const LATER = 'Later instructions older than the recent turns; a newer one overrides an older one'

export type IntentSection = { full: string; fit: (budget: number) => string }

export function isOwnerMessage(message: UIMessage, ownerId: string): boolean {
  if (message.role !== 'user' || answerOf(message) || carriesOutsideSpans(message.metadata))
    return false
  // Older direct conversations stored no attribution. With attribution, require the actual owner.
  if (message.metadata == null) return true
  const metadata = parseMessageMetadata(message.metadata)

  return (
    metadata?.source === 'nuphos' &&
    metadata.sender.type === 'user' &&
    metadata.sender.id === ownerId &&
    !metadata.sender.removed &&
    !metadata.unattested &&
    !metadata.cliTokenId &&
    !metadata.guest &&
    !metadata.decisionId
  )
}

/** Three literal excerpts, in source order. Cuts fall between graphemes, including accents and emoji. */
export function ownerExcerpt(text: string, limit: number): string {
  if (text.length <= limit) return text
  if (limit < GAP.length * 2 + 6) return OMITTED.slice(0, Math.max(0, limit))
  const clusters = graphemes.segment(text)
  const floor = (at: number) => clusters.containing(at)?.index ?? at
  const ceil = (at: number) => {
    const cluster = clusters.containing(at)

    return cluster && cluster.index < at ? cluster.index + cluster.segment.length : at
  }
  const width = Math.floor((limit - GAP.length * 2) / 3)
  const middle = Math.floor((text.length - width) / 2)
  const first = text.slice(0, floor(width)).trimEnd()
  const center = text.slice(ceil(middle), floor(middle + width)).trim()
  const last = text.slice(ceil(text.length - width)).trimStart()

  return [first, center, last].join(GAP)
}

const excerptText = (message: UIMessage) => messageText(message).replace(/\s+/gu, ' ').trim()

function original(message: UIMessage): IntentSection {
  const heading = `Original request (message ${message.id}):\n`
  const text = excerptText(message)
  const fit = (budget: number) =>
    budget >= heading.length + OMITTED.length
      ? heading + ownerExcerpt(text, Math.min(INTENT_CHARS, budget - heading.length))
      : OMITTED.slice(0, Math.max(0, budget))

  return { full: heading + ownerExcerpt(text, INTENT_CHARS), fit }
}

function later(messages: UIMessage[]): IntentSection {
  const entries = messages.map((message) => ({
    text: excerptText(message),
    ref: ` (message ${message.id})`,
  }))
  const heading = `${LATER}:\n`
  const row = ({ text, ref }: (typeof entries)[number], limit: number) =>
    `- ${ownerExcerpt(text, limit)}${ref}`
  const full = heading + newest(entries.map((entry) => row(entry, LINE_CHARS))).join('\n')
  const fit = (budget: number) => {
    if (full.length <= budget) return full
    if (budget < heading.length + OMITTED.length) return OMITTED.slice(0, Math.max(0, budget))
    const kept: string[] = []
    let remaining = budget - heading.length - OMITTED.length

    for (const entry of entries.slice(-MAX_ITEMS).reverse()) {
      const overhead = entry.ref.length + 3
      // Leave room for another direction when a long passage would take the entire allowance.
      const share =
        remaining > 280 && entry.text.length > 180 && kept.length < 2
          ? Math.floor(remaining / 2)
          : remaining
      const available = Math.min(LINE_CHARS, share - overhead)

      if (available < OMITTED.length) break
      const line = row(entry, available)

      kept.unshift(line)
      remaining -= line.length + 1
    }

    return heading + [OMITTED, ...kept].join('\n')
  }

  return { full, fit }
}

export function intentSections(prior: UIMessage[], ownerId: string): (IntentSection | null)[] {
  const requests = prior
    .slice(0, fullyCarriedHistoryStart(prior))
    .filter((message) => isOwnerMessage(message, ownerId) && messageText(message).trim())
  const [first, ...earlier] = requests

  return [first ? original(first) : null, earlier.length ? later(earlier) : null]
}
