// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { conclusionSelection } from '../conclusion-image/selection.ts'

import { sanitizeQuoteSelectionText } from './contract.ts'

import type { QuoteSelectionTarget } from './contract.ts'

export type SelectionRect = {
  top: number
  bottom: number
  left: number
  width: number
  height: number
}

export type PopoverSize = { width: number; height: number }
export type ViewportSize = { width: number; height: number }
export type PopoverPosition = { top: number; left: number; placement: 'above' | 'below' }
export type ReadSelectionResult = QuoteSelectionTarget & {
  rect: SelectionRect
  fullText: string
  conclusion: boolean
}

const QUOTE_IGNORE_SELECTOR =
  '[data-quote-ignore], button, input, textarea, select, [contenteditable="true"]'
const MESSAGE_SELECTOR = '[data-quotable-message-id]'
const POPOVER_GAP = 8
const DEFAULT_MARGIN = 12

function elementOf(node: Node | null): Element | null {
  if (!node) return null

  return node.nodeType === 1 ? (node as Element) : node.parentElement
}

function clamp(value: number, min: number, max: number): number {
  if (max <= min) return min

  return Math.min(Math.max(value, min), max)
}

function rangeBoundingRect(range: Range): SelectionRect | null {
  const rect = range.getBoundingClientRect()

  if (rect.width > 0 || rect.height > 0) {
    return {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    }
  }

  const clientRects = typeof range.getClientRects === 'function' ? [...range.getClientRects()] : []
  const visible = clientRects.filter((item) => item.width > 0 || item.height > 0)

  if (visible.length === 0) return null
  const top = Math.min(...visible.map((item) => item.top))
  const bottom = Math.max(...visible.map((item) => item.bottom))
  const left = Math.min(...visible.map((item) => item.left))
  const right = Math.max(...visible.map((item) => item.right))

  return { top, bottom, left, width: right - left, height: bottom - top }
}

function intersectsRoot(rect: SelectionRect, root: HTMLElement): boolean {
  const rootRect = root.getBoundingClientRect()

  if (rootRect.width <= 0 || rootRect.height <= 0) return true

  return (
    rect.bottom > rootRect.top &&
    rect.top < rootRect.bottom &&
    rect.left + rect.width > rootRect.left &&
    rect.left < rootRect.right
  )
}

/**
 * Reads the current DOM selection if and only if it belongs entirely to a
 * single quotable message inside `root` and is outside ignored controls.
 */
export function readSelectionQuote(
  root: HTMLElement | null,
  selection: Selection | null,
): ReadSelectionResult | null {
  if (!root || !selection || selection.isCollapsed || selection.rangeCount === 0) return null

  const anchorEl = elementOf(selection.anchorNode)
  const focusEl = elementOf(selection.focusNode)

  if (!anchorEl || !focusEl || !root.contains(anchorEl) || !root.contains(focusEl)) return null
  if (anchorEl.closest(QUOTE_IGNORE_SELECTOR) || focusEl.closest(QUOTE_IGNORE_SELECTOR)) {
    return null
  }

  const anchorMessage = anchorEl.closest<HTMLElement>(MESSAGE_SELECTOR)
  const focusMessage = focusEl.closest<HTMLElement>(MESSAGE_SELECTOR)

  if (!anchorMessage || anchorMessage !== focusMessage || !root.contains(anchorMessage)) {
    return null
  }

  const range = selection.getRangeAt(0)
  const common = elementOf(range.commonAncestorContainer)

  if (!common || !anchorMessage.contains(common)) return null

  const messageId = anchorMessage.getAttribute('data-quotable-message-id')?.trim()

  if (!messageId) return null

  const fullText = selection.toString().trim()
  const text = sanitizeQuoteSelectionText(fullText)

  if (!text) return null

  const rect = rangeBoundingRect(range)

  if (!rect || (rect.width <= 0 && rect.height <= 0) || !intersectsRoot(rect, root)) {
    return null
  }

  const authorName = anchorMessage.getAttribute('data-quotable-author')?.trim() || ''

  return { messageId, authorName, text, rect, fullText, conclusion: conclusionSelection(range) }
}

/** Computes a viewport-clamped popover position above or below `selectionRect`. */
export function computePopoverPosition(
  selectionRect: SelectionRect,
  popoverSize: PopoverSize,
  viewport: ViewportSize,
  margin = DEFAULT_MARGIN,
): PopoverPosition {
  const aboveTop = selectionRect.top - popoverSize.height - POPOVER_GAP
  const belowTop = selectionRect.bottom + POPOVER_GAP
  const placement: PopoverPosition['placement'] = aboveTop >= margin ? 'above' : 'below'
  const rawTop = placement === 'above' ? aboveTop : belowTop
  const maxLeft = Math.max(margin, viewport.width - popoverSize.width - margin)
  const maxTop = Math.max(margin, viewport.height - popoverSize.height - margin)

  return {
    placement,
    left: clamp(
      selectionRect.left + selectionRect.width / 2 - popoverSize.width / 2,
      margin,
      maxLeft,
    ),
    top: clamp(rawTop, margin, maxTop),
  }
}
