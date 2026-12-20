// DOM visual masking engine for Desktop Broadcast Mode (MEP-1203).
// Adapted from MIT pingdotgg/t3code `useBroadcastMode.ts` with block-level
// text-node joining, debounced/capped MutationObserver batching, safe
// fallbacks when CSS Custom Highlight API is unavailable, and full cleanup.

import {
  BLOCK_SELECTOR,
  collectBlockTextNodes,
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
} from './broadcastDomHelpers.ts'

import type { Segment } from './broadcastDomHelpers.ts'

const DEBOUNCE_MS = 180
const MAX_NODES_PER_FLUSH = 250
const MAX_BLOCK_TEXT_LENGTH = 32_768

export type MaskBroadcastOptions = {
  cssText?: string
  debounceMs?: number
  maxNodesPerFlush?: number
}

/**
 * Enables visual Broadcast Mode masking on `doc`.
 * Returns a cleanup function that disconnects observers, cancels timers,
 * removes listeners, clears highlights/attributes, and removes injected styles.
 */
export function maskBroadcastText(doc: Document, options: MaskBroadcastOptions = {}): () => void {
  const root = doc.body ?? doc.documentElement

  if (!root) return () => undefined

  const debounceMs = options.debounceMs ?? DEBOUNCE_MS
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
    const all: AbstractRange[] = []

    for (const ranges of blockRanges.values()) {
      for (const r of ranges) all.push(r)
    }
    if (all.length === 0) registry.delete(HIGHLIGHT_NAME)
    else registry.set(HIGHLIGHT_NAME, new HighlightCtor(...all))
  }

  const scanBlock = (block: Element) => {
    if (isSkippedElement(block) || !doc.contains(block)) {
      blockRanges.delete(block)
      clearFallbackForBlock(block)

      return
    }
    const textNodes = collectBlockTextNodes(block)

    if (textNodes.length === 0) {
      blockRanges.delete(block)
      clearFallbackForBlock(block)

      return
    }
    const segments: Segment[] = []
    let joined = ''

    for (const node of textNodes) {
      const value = node.nodeValue ?? ''

      if (joined.length + value.length > MAX_BLOCK_TEXT_LENGTH) break
      const start = joined.length

      joined += value
      segments.push({ node, start, end: joined.length })
    }
    const ranges: AbstractRange[] = []
    const localFallback = new Set<Element>()

    mapRangesToDom(doc, segments, joined, ranges, localFallback, useHighlights)
    if (useHighlights) {
      if (ranges.length > 0) blockRanges.set(block, ranges)
      else blockRanges.delete(block)
    } else {
      clearFallbackForBlock(block)
      const applied = new Set<Element>()

      for (const el of localFallback) {
        if (!isFormField(el)) {
          el.setAttribute(MASK_ATTR, '')
          applied.add(el)
        }
      }
      if (applied.size > 0) fallbackByBlock.set(block, applied)
    }
  }

  const queueForNode = (parent: Element | null) => {
    if (!parent || isSkippedElement(parent)) return
    const block = parent.closest(BLOCK_SELECTOR)

    if (block && !isSkippedElement(block)) dirtyQueue.add(block)
    else if (!isFormField(parent)) dirtyQueue.add(parent)
  }

  const scanSubtree = (node: Node) => {
    if (node.nodeType === 3) {
      queueForNode(node.parentElement)

      return
    }
    if (node.nodeType !== 1) return
    const el = node as Element

    if (isSkippedElement(el)) return
    if (isFormField(el)) {
      maskFieldIfSensitive(el)

      return
    }
    // Always re-scan an enclosing block (handles inline elements added/removed inside <p>/<code>).
    const enclosing = el.closest(BLOCK_SELECTOR)

    if (enclosing && !isSkippedElement(enclosing)) dirtyQueue.add(enclosing)

    const walker = doc.createTreeWalker(el, 1 | 4)
    let current: Node | null = el

    while (current) {
      if (current.nodeType === 3) {
        if (current.nodeValue) queueForNode(current.parentElement)
      } else if (current.nodeType === 1) {
        const curEl = current as Element

        if (isFormField(curEl)) maskFieldIfSensitive(curEl)
        else if (curEl.matches(BLOCK_SELECTOR) && !isSkippedElement(curEl)) dirtyQueue.add(curEl)
      }
      current = walker.nextNode()
    }
  }

  const flush = () => {
    timer = null
    if (disposed) return
    const batch: Element[] = []

    for (const el of dirtyQueue) {
      batch.push(el)
      dirtyQueue.delete(el)
      if (batch.length >= maxNodesPerFlush) break
    }
    for (const el of batch) scanBlock(el)
    applyHighlightRegistry()
    if (dirtyQueue.size > 0 && !disposed) timer = setTimeout(flush, debounceMs)
  }

  const handleFieldEvent = (event: Event) => {
    const target = event.target

    if (target && isFormField(target as Node)) {
      maskFieldIfSensitive(target as HTMLInputElement | HTMLTextAreaElement)
    }
  }

  doc.addEventListener('input', handleFieldEvent, true)
  doc.addEventListener('focusout', handleFieldEvent, true)
  scanSubtree(root)
  flush()

  const ObserverCtor = doc.defaultView?.MutationObserver ?? globalThis.MutationObserver
  const observer = ObserverCtor
    ? new ObserverCtor((mutations) => {
        if (disposed) return
        for (const m of mutations) {
          if (m.type === 'characterData') scanSubtree(m.target)
          else if (m.type === 'childList') {
            if (m.target) scanSubtree(m.target)
            for (const added of m.addedNodes) scanSubtree(added)
          }
        }
        if (dirtyQueue.size > 0 && timer === null) timer = setTimeout(flush, debounceMs)
      })
    : null

  observer?.observe(root, { childList: true, subtree: true, characterData: true })

  return () => {
    if (disposed) return
    disposed = true
    if (timer !== null) clearTimeout(timer)
    timer = null
    observer?.disconnect()
    doc.removeEventListener('input', handleFieldEvent, true)
    doc.removeEventListener('focusout', handleFieldEvent, true)
    dirtyQueue.clear()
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
