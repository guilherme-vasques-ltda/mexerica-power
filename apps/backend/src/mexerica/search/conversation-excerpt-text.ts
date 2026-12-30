import { carriesOutsideSpans } from '@/mexerica/stored-message-text'

import { conversationSearchText } from './extract-parts'
import { findContextMatchRanges } from './snippet'

import type { HighlightRange } from './types'
import type { AgentMessage } from '@/lib/agent/db/shared'

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const CONTEXT_LIMIT = 600
const PASSAGE_LIMIT = 6

export function visibleExcerptText(message: AgentMessage) {
  return message.metadata?.botTopicRelay || carriesOutsideSpans(message.metadata)
    ? null
    : conversationSearchText(message.parts)
}

function mergeMatchWindows(
  text: string,
  words: Intl.Segments,
  matches: HighlightRange[],
  radius: number,
) {
  const merged: HighlightRange[] = []

  for (const { start, end } of matches) {
    const first = words.containing(Math.max(0, start - radius))
    const last = words.containing(Math.min(text.length, end + radius) - 1)
    const open = {
      start: first?.index ?? start,
      end: last ? last.index + last.segment.length : end,
    }
    const previous = merged.at(-1)

    if (previous && previous.end >= open.start) previous.end = Math.max(previous.end, open.end)
    else merged.push(open)
  }

  return merged
}

/** A dense match region or a long neighboring message retains both edges within the budget. */
function boundedWindow(range: HighlightRange, words: Intl.Segments, max: number) {
  const { start, end } = range

  if (end - start <= max) return [range]
  const head = words.containing(start + Math.floor(max / 2))
  const tail = words.containing(end - Math.ceil(max / 2) - 1)

  return [
    { start, end: head?.index ?? start },
    { start: tail ? tail.index + tail.segment.length : end, end },
  ].filter((item) => item.end > item.start)
}

function excerpts(text: string, ranges: HighlightRange[], limited = false) {
  return ranges.map(({ start, end }, index) => ({
    text: text.slice(start, end),
    omitted_before: start > (ranges[index - 1]?.end ?? 0),
    omitted_after:
      end < (ranges[index + 1]?.start ?? text.length) || (limited && index === ranges.length - 1),
  }))
}

export function messagePassages(text: string, tokens: readonly string[], radius: number) {
  const matches = findContextMatchRanges(text, tokens)
  const words = GRAPHEMES.segment(text)
  const ranges = mergeMatchWindows(text, words, matches, radius).flatMap((range) =>
    boundedWindow(range, words, radius * 4),
  )
  const bounded =
    ranges.length > PASSAGE_LIMIT ? [...ranges.slice(0, 3), ...ranges.slice(-3)] : ranges

  return excerpts(text, bounded)
}

export function neighborPassages(text: string, limited: boolean) {
  return excerpts(
    text,
    boundedWindow({ start: 0, end: text.length }, GRAPHEMES.segment(text), CONTEXT_LIMIT),
    limited,
  )
}
