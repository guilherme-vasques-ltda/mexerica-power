import { createContext } from 'react'

import { sanitizeQuoteSelectionText } from './contract.ts'

import type { QuoteSelectionTarget } from './contract.ts'

export const IndicatorQuote = createContext<((quote: QuoteSelectionTarget) => void) | undefined>(
  undefined,
)

/** Resolve the enclosing message at click time, just as for a text selection. */
export function quoteIndicator(
  target: HTMLElement,
  fields: (string | undefined)[],
  quote: (selection: QuoteSelectionTarget) => void,
) {
  const source = target.closest<HTMLElement>('[data-quotable-message-id]')
  const messageId = source?.dataset.quotableMessageId

  if (!messageId) return
  const text = sanitizeQuoteSelectionText(fields.filter(Boolean).join(' · '))

  if (text) quote({ messageId, text, authorName: source.dataset.quotableAuthor ?? '' })
}
