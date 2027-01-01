// DOM visual masking engine for Desktop Broadcast Mode (MEP-1203).
// Adapted from MIT pingdotgg/t3code `useBroadcastMode.ts` with block-level
// text-node joining, debounced/capped MutationObserver batching, safe
// fallbacks when CSS Custom Highlight API is unavailable, and full cleanup.

import {
  collectBlockText,
  getHighlightCtor,
  getHighlightRegistry,
  HIGHLIGHT_ATTR,
  HIGHLIGHT_NAME,
  injectStyles,
  isFormField,
  isSkippedElement,
  mapRangesToDom,
  MASK_ATTR,
  maskFieldIfSensitive,
  MODE_ATTR,
  PENDING_ATTR,
} from './broadcastDomHelpers.ts'
import { findBroadcastRanges, scanBroadcastWindow } from './broadcastPatterns.ts'
import { compileBroadcastTerms } from './broadcastTerms.ts'
import { watchBroadcastText } from './watchBroadcastText.ts'

import type { Segment } from './broadcastDomHelpers.ts'

const DEBOUNCE_MS = 180
const MAX_NODES_PER_FLUSH = 250
// Time one flush spends on the rest of long blocks before it lets the window paint.
const SLICE_MS = 12

/** A block being read window by window: what was found so far and where the next window starts. */
type BlockScan = {
  block: Element
  segments: Segment[]
  joined: string
  from: number
  ranges: AbstractRange[]
  masked: Set<Element>
}

/** Also checks each element's own text: joined, "Ana" and the counter beside it read as one word. */
function maskInlineParts(
  doc: Document,
  scan: BlockScan,
  customTerms: RegExp,
  useHighlights: boolean,
) {
  const byParent = new Map<Element | null, Segment[]>()

  for (const segment of scan.segments) {
    const parent = segment.node.parentElement
    const part = byParent.get(parent) ?? []
    const start = part.at(-1)?.end ?? 0

    part.push({ node: segment.node, start, end: start + segment.end - segment.start })
    byParent.set(parent, part)
  }
  if (byParent.size < 2) return
  for (const part of byParent.values()) {
    const matches = findBroadcastRanges(part.map(({ node }) => node.data).join(''), customTerms)

    mapRangesToDom(doc, part, matches, scan.ranges, scan.masked, useHighlights)
  }
}

export type MaskBroadcastOptions = {
  cssText?: string
  debounceMs?: number
  maxNodesPerFlush?: number
  terms?: readonly string[]
}

/**
 * Enables visual Broadcast Mode masking on `doc`.
 * Returns a cleanup function that disconnects observers, cancels timers,
 * removes listeners, clears highlights/attributes, and removes injected styles.
 */
export function maskBroadcastText(doc: Document, options: MaskBroadcastOptions = {}): () => void {
  const root = doc.body ?? doc.documentElement

  if (!root) return () => undefined

  const customTerms = compileBroadcastTerms(options.terms ?? [])
  const debounceMs = options.debounceMs ?? (customTerms ? 0 : DEBOUNCE_MS)
  const maxNodesPerFlush = options.maxNodesPerFlush ?? MAX_NODES_PER_FLUSH
  const registry = getHighlightRegistry(doc)
  const HighlightCtor = getHighlightCtor(doc)
  const useHighlights = Boolean(registry && HighlightCtor)

  doc.documentElement?.setAttribute(MODE_ATTR, 'on')
  if (useHighlights) doc.documentElement?.setAttribute(HIGHLIGHT_ATTR, '')

  const removeStyles = options.cssText ? injectStyles(doc, options.cssText) : () => undefined
  const blockRanges = new Map<Element, AbstractRange[]>()
  const fallbackByBlock = new Map<Element, Set<Element>>()
  const dirtyQueue = new Set<Element>()
  const unfinished = new Map<Element, BlockScan>()
  let timer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  const clearFallbackForBlock = (block: Element) => {
    const prev = fallbackByBlock.get(block)

    if (!prev) return
    for (const el of prev) el.removeAttribute(MASK_ATTR)
    fallbackByBlock.delete(block)
  }

  const applyHighlightRegistry = () => {
    if (!useHighlights || !registry || !HighlightCtor) return
    if (blockRanges.size === 0) {
      registry.delete(HIGHLIGHT_NAME)

      return
    }
    const highlight = new HighlightCtor()

    // Above the find bar and the comments, whose own colors would show the text again.
    highlight.priority = 1

    for (const ranges of blockRanges.values()) {
      for (const r of ranges) highlight.add(r)
    }
    registry.set(HIGHLIGHT_NAME, highlight)
  }

  const scanBlock = (block: Element) => {
    if (isSkippedElement(block) || !doc.contains(block)) {
      blockRanges.delete(block)
      clearFallbackForBlock(block)

      return
    }
    const { segments, joined } = collectBlockText(block, customTerms !== null)

    if (segments.length === 0) {
      blockRanges.delete(block)
      clearFallbackForBlock(block)

      return
    }
    const scan: BlockScan = { block, segments, joined, from: 0, ranges: [], masked: new Set() }

    if (customTerms) maskInlineParts(doc, scan, customTerms, useHighlights)
    readWindow(scan)
  }

  /** Reads one window of a block; until the last one, the text not read yet is masked whole. */
  const readWindow = (scan: BlockScan) => {
    const { block, segments, joined } = scan
    const { ranges: matches, next } = scanBroadcastWindow(joined, scan.from, customTerms)
    const ranges = scan.ranges
    const unread: AbstractRange[] = []
    const masked = new Set<Element>()

    scan.from = next
    mapRangesToDom(doc, segments, matches, ranges, scan.masked, useHighlights)
    if (next < joined.length) {
      unfinished.set(block, scan)
      mapRangesToDom(
        doc,
        segments,
        [{ start: next, end: joined.length }],
        unread,
        masked,
        useHighlights,
      )
    } else unfinished.delete(block)
    if (useHighlights) {
      if (ranges.length + unread.length > 0) blockRanges.set(block, [...ranges, ...unread])
      else blockRanges.delete(block)
    }
    clearFallbackForBlock(block)
    for (const el of scan.masked) masked.add(el)
    for (const el of masked) {
      if (isFormField(el)) masked.delete(el)
      else el.setAttribute(MASK_ATTR, '')
    }
    if (masked.size > 0) fallbackByBlock.set(block, masked)
  }

  const queueBlock = (block: Element) => {
    if (dirtyQueue.has(block)) return
    if (customTerms) {
      // A CSS range from the last scan cannot cover changed or unscanned text.
      block.setAttribute(PENDING_ATTR, '')
      unfinished.delete(block)
    }
    dirtyQueue.add(block)
  }

  const flush = () => {
    timer = null
    if (disposed) return
    const batch: Element[] = []

    for (const el of dirtyQueue) {
      // A long block that changes while it is read is read again once done.
      if (unfinished.has(el)) continue
      batch.push(el)
      dirtyQueue.delete(el)
      if (batch.length >= maxNodesPerFlush) break
    }
    const deadline = performance.now() + SLICE_MS

    for (const el of batch) {
      scanBlock(el)
      if (customTerms) el.removeAttribute(PENDING_ATTR)
    }
    for (const [block, scan] of unfinished) {
      while (unfinished.has(block) && performance.now() < deadline) readWindow(scan)
    }
    applyHighlightRegistry()
    if (unfinished.size > 0) timer = setTimeout(flush, 0)
    else if (dirtyQueue.size > 0) timer = setTimeout(flush, debounceMs)
  }

  const handleFieldEvent = (event: Event) => {
    const target = event.target

    if (target && isFormField(target as Node)) {
      maskFieldIfSensitive(target as HTMLInputElement | HTMLTextAreaElement, customTerms)
    }
  }

  doc.addEventListener('input', handleFieldEvent, true)
  doc.addEventListener('focusout', handleFieldEvent, true)
  const stopWatching = watchBroadcastText(doc, root, customTerms, queueBlock, () => {
    if (disposed || dirtyQueue.size === 0 || timer !== null) return
    // Read before this frame paints, so a reply being written never blinks.
    if (debounceMs === 0) flush()
    else timer = setTimeout(flush, debounceMs)
  })

  flush()

  return () => {
    if (disposed) return
    disposed = true
    if (timer !== null) clearTimeout(timer)
    timer = null
    stopWatching()
    doc.removeEventListener('input', handleFieldEvent, true)
    doc.removeEventListener('focusout', handleFieldEvent, true)
    for (const el of dirtyQueue) el.removeAttribute(PENDING_ATTR)
    dirtyQueue.clear()
    unfinished.clear()
    blockRanges.clear()
    registry?.delete(HIGHLIGHT_NAME)
    doc.documentElement?.removeAttribute(HIGHLIGHT_ATTR)
    doc.documentElement?.removeAttribute(MODE_ATTR)
    for (const set of fallbackByBlock.values()) {
      for (const el of set) el.removeAttribute(MASK_ATTR)
    }
    fallbackByBlock.clear()
    for (const el of doc.querySelectorAll(`[${MASK_ATTR}]`)) el.removeAttribute(MASK_ATTR)
    removeStyles()
  }
}
