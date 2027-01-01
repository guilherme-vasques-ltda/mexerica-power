import { parseMessageMetadata, renderAttributedMessage } from '@/lib/agent/message-metadata'

import { relayBody } from './bot-topics/relay-types'
import { outsideSpansBody, settledOutsideSpans, splitsPair } from './outside-content'
import { savedHelpBody } from './skyberga/saved-help'

import type { OutsideSpan } from './outside-content'

/**
 * How a stored message's text is shown to the model: blank space trimmed from both ends, then at
 * most `end.max` code units kept from the start before `end.marker`, then `start.drop` code
 * units cut from the start after `start.marker`. A cut never splits a character in two.
 */
export type StoredTextView = {
  trim?: boolean
  end?: { max: number; marker: string }
  start?: { drop: number; marker: string }
}

type Shown = { text: string; spans?: OutsideSpan[] }

/** `text.slice(from, to)` between `before` and `after`, with its ranges moved along. */
function windowed(shown: Shown, from: number, to: number, before = '', after = ''): Shown {
  const spans = shown.spans?.flatMap(([start, end]): OutsideSpan[] =>
    end > from && start < to
      ? [[Math.max(start, from) - from + before.length, Math.min(end, to) - from + before.length]]
      : [],
  )

  return { text: before + shown.text.slice(from, to) + after, ...(spans ? { spans } : {}) }
}

function viewed(stored: Shown, view: StoredTextView): Shown {
  let shown = stored

  if (view.trim) {
    const from = shown.text.length - shown.text.trimStart().length

    shown = windowed(shown, from, from + shown.text.trim().length)
  }
  if (view.end && shown.text.length > view.end.max) {
    const to = view.end.max - (splitsPair(shown.text, view.end.max) ? 1 : 0)

    shown = windowed(shown, 0, to, '', view.end.marker)
  }
  if (view.start) {
    const from = view.start.drop + (splitsPair(shown.text, view.start.drop) ? 1 : 0)

    shown = windowed(shown, from, shown.text.length, view.start.marker)
  }

  return shown
}

/**
 * The one place a stored message's text meets its marked ranges on its way to the model: the
 * ranges are settled against the text as stored, then trimmed and cut together with it. A message
 * with nothing marked left after the cuts keeps its words as they are.
 */
function shownForModel(
  stored: string,
  metadata: unknown,
  view: StoredTextView,
): { text: string; metadata: unknown } {
  const attribution = parseMessageMetadata(metadata)
  const spans = settledOutsideSpans(attribution, stored)
  const shown = viewed({ text: stored, ...(spans ? { spans } : {}) }, view)

  if (attribution?.outsideSpans === undefined) return { text: shown.text, metadata }
  const { outsideSpans: _stored, ...rest } = attribution

  return {
    text: shown.text,
    metadata: shown.spans?.length ? { ...rest, outsideSpans: shown.spans } : rest,
  }
}

/** Whether a stored message carries ranges of outside text, read only through this module. */
export function carriesOutsideSpans(metadata: unknown): boolean {
  return parseMessageMetadata(metadata)?.outsideSpans !== undefined
}

/** A stored message as the model reads it: metadata block, then its text as `view` shows it. */
export function renderStoredMessage(
  id: string,
  stored: string,
  metadata: unknown,
  view: StoredTextView = {},
): string {
  const shown = shownForModel(stored, metadata, view)

  return renderAttributedMessage(id, shown.text, shown.metadata)
}

/** A stored message's text as the model reads it, without its metadata block. */
export function storedMessageBody(
  stored: string,
  metadata: unknown,
  view: StoredTextView = {},
): string {
  const shown = shownForModel(stored, metadata, view)
  const attribution = parseMessageMetadata(shown.metadata)

  if (attribution?.savedHelp) return savedHelpBody(shown.text)

  return attribution?.botTopicRelay
    ? relayBody(shown.text)
    : outsideSpansBody(attribution, shown.text)
}
