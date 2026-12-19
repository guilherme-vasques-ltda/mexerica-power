// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Inspired by pingdotgg/t3code FileSelectionToolbar (MIT License).

import { normalizeLineRange, sanitizeCitationText } from './citationModel.ts'

import type { CitationSource } from './citationModel.ts'

export type ViewerCitationTarget =
  | {
      kind: 'file' | 'diff'
      filePath: string
      sourceText?: string
      side?: 'old' | 'new' | 'unified'
      language?: string
      /** Use 'document' for rendered markdown views where DOM offsets do not map to source lines. */
      mode?: 'source' | 'document'
    }
  | {
      kind: 'plan'
      planTitle: string
    }

export type ResolvedViewerSelection = {
  source: CitationSource
  excerpt: string
  rect: { left: number; top: number; right: number; bottom: number; width: number; height: number }
}

const IGNORED_SELECTOR =
  '[data-citation-ignore], [data-quote-ignore], input, textarea, select, button, [contenteditable="true"]'

function asElement(node: Node | null): Element | null {
  if (!node) return null

  return node.nodeType === 1 ? (node as Element) : node.parentElement
}

function isInsideIgnored(node: Node | null, root: HTMLElement): boolean {
  const el = asElement(node)

  if (!el) return false
  const ignored = el.closest(IGNORED_SELECTOR)

  return Boolean(ignored && (ignored === root || root.contains(ignored)))
}

function rectIntersectsViewport(
  rect: DOMRect | ResolvedViewerSelection['rect'],
  viewport: { width: number; height: number },
): boolean {
  if (rect.width <= 0 || rect.height <= 0) return false
  if (rect.right <= 0 || rect.bottom <= 0) return false
  if (rect.left >= viewport.width || rect.top >= viewport.height) return false

  return true
}

function countNewlinesBefore(text: string, offset: number): number {
  let count = 0
  const limit = Math.min(text.length, Math.max(0, offset))

  for (let i = 0; i < limit; i++) {
    if (text.charCodeAt(i) === 10) count += 1
  }

  return count
}

function lineRangeFromDataAttributes(root: HTMLElement, range: Range): [number, number] | null {
  const lineEls = root.querySelectorAll<HTMLElement>('[data-line]')

  if (lineEls.length === 0) return null
  let minLine = Infinity
  let maxLine = -Infinity

  for (const el of lineEls) {
    const raw = el.getAttribute('data-line')
    const lineNum = raw ? Number.parseInt(raw, 10) : NaN

    if (!Number.isFinite(lineNum) || lineNum < 1) continue
    try {
      if (range.intersectsNode(el)) {
        if (lineNum < minLine) minLine = lineNum
        if (lineNum > maxLine) maxLine = lineNum
      }
    } catch {
      // Ignore detached or cross-document range errors.
    }
  }

  if (!Number.isFinite(minLine) || !Number.isFinite(maxLine)) return null

  return [minLine, maxLine]
}

function lineRangeFromOffsets(
  root: HTMLElement,
  range: Range,
  excerpt: string,
  sourceText?: string,
): [number, number] {
  const container = root.querySelector('pre code, pre, code') ?? root
  let startOffset = -1
  let endOffset = -1

  if (typeof document !== 'undefined' && typeof document.createRange === 'function') {
    try {
      if (container.contains(range.startContainer) && container.contains(range.endContainer)) {
        const preStart = document.createRange()

        preStart.selectNodeContents(container)
        preStart.setEnd(range.startContainer, range.startOffset)
        startOffset = preStart.toString().replace(/\r\n?/g, '\n').length

        const preEnd = document.createRange()

        preEnd.selectNodeContents(container)
        preEnd.setEnd(range.endContainer, range.endOffset)
        endOffset = preEnd.toString().replace(/\r\n?/g, '\n').length
      }
    } catch {
      startOffset = -1
      endOffset = -1
    }
  }

  if (startOffset >= 0 && endOffset >= startOffset) {
    const text = (container.textContent ?? '').replace(/\r\n?/g, '\n')
    const startLine = countNewlinesBefore(text, startOffset) + 1
    // Exclude a trailing newline when the selection ends cleanly at the start of the next line.
    const adjustedEnd =
      endOffset > startOffset && text[endOffset - 1] === '\n' ? endOffset - 1 : endOffset
    const endLine = countNewlinesBefore(text, adjustedEnd) + 1

    return [startLine, endLine]
  }

  if (sourceText) {
    const normalizedSource = sourceText.replace(/\r\n?/g, '\n')
    const idx = normalizedSource.indexOf(excerpt)

    if (idx >= 0) {
      const startLine = countNewlinesBefore(normalizedSource, idx) + 1
      const endLine = startLine + countNewlinesBefore(excerpt, excerpt.length)

      return [startLine, endLine]
    }
  }

  const extraLines = countNewlinesBefore(excerpt, excerpt.length)

  return [1, 1 + extraLines]
}

function resolvePlanSection(root: HTMLElement, range: Range): string | undefined {
  const startEl = asElement(range.startContainer)

  if (!startEl) return undefined
  const marked = startEl.closest('[data-plan-section]')

  if (marked && root.contains(marked)) {
    const label = marked.getAttribute('data-plan-section')?.trim()

    if (label) return label
  }

  const headings = [...root.querySelectorAll('h1, h2, h3, h4')]

  for (let i = headings.length - 1; i >= 0; i--) {
    const heading = headings[i]

    if (
      heading.contains(range.startContainer) ||
      Boolean(heading.compareDocumentPosition(range.startContainer) & 4)
    ) {
      const text = heading.textContent?.trim()

      if (text) return text
    }
  }

  return undefined
}

export function resolveViewerSelection(
  root: HTMLElement | null,
  selection: Selection | null,
  target: ViewerCitationTarget,
  viewport: { width: number; height: number } = {
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  },
): ResolvedViewerSelection | null {
  if (!root || !selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const { anchorNode, focusNode } = selection

  if (!anchorNode || !focusNode) return null
  if (!root.contains(anchorNode) || !root.contains(focusNode)) return null
  if (isInsideIgnored(anchorNode, root) || isInsideIgnored(focusNode, root)) return null

  const range = selection.getRangeAt(0)

  if (isInsideIgnored(range.commonAncestorContainer, root)) return null

  const excerpt = sanitizeCitationText(selection.toString())

  if (!excerpt.trim()) return null

  const rawRect = range.getBoundingClientRect()

  if (!rectIntersectsViewport(rawRect, viewport)) return null

  const rect = {
    left: rawRect.left,
    top: rawRect.top,
    right: rawRect.right,
    bottom: rawRect.bottom,
    width: rawRect.width,
    height: rawRect.height,
  }

  if (target.kind === 'plan') {
    const section = resolvePlanSection(root, range)

    return {
      source: section
        ? { kind: 'plan', planTitle: target.planTitle, section }
        : { kind: 'plan', planTitle: target.planTitle },
      excerpt,
      rect,
    }
  }

  if (target.kind === 'file' && target.mode === 'document') {
    const section = resolvePlanSection(root, range)

    return {
      source: {
        kind: 'file',
        filePath: target.filePath,
        ...(section ? { section } : {}),
        ...(target.language ? { language: target.language } : {}),
      },
      excerpt,
      rect,
    }
  }

  const [rawStart, rawEnd] =
    lineRangeFromDataAttributes(root, range) ??
    lineRangeFromOffsets(root, range, excerpt, target.sourceText)
  const { startLine, endLine } = normalizeLineRange(rawStart, rawEnd)
  const source: CitationSource =
    target.kind === 'diff'
      ? {
          kind: 'diff',
          filePath: target.filePath,
          startLine,
          endLine,
          ...(target.side ? { side: target.side } : {}),
          ...(target.language ? { language: target.language } : {}),
        }
      : {
          kind: 'file',
          filePath: target.filePath,
          startLine,
          endLine,
          ...(target.language ? { language: target.language } : {}),
        }

  return { source, excerpt, rect }
}

/** Positions the toolbar above the selection (flips below near top) and clamps inside viewport. */
export function computeToolbarPosition(
  selectionRect: { left: number; top: number; right: number; bottom: number; width: number },
  toolbarSize: { width: number; height: number },
  viewport: { width: number; height: number },
  gap = 8,
  margin = 8,
): { left: number; top: number; placement: 'above' | 'below' } {
  const centerX = selectionRect.left + selectionRect.width / 2
  const maxLeft = Math.max(margin, viewport.width - toolbarSize.width - margin)
  const left = Math.min(maxLeft, Math.max(margin, centerX - toolbarSize.width / 2))

  const aboveTop = selectionRect.top - toolbarSize.height - gap
  const belowTop = selectionRect.bottom + gap
  const maxTop = Math.max(margin, viewport.height - toolbarSize.height - margin)

  if (aboveTop >= margin) {
    return { left, top: Math.min(maxTop, aboveTop), placement: 'above' }
  }

  return { left, top: Math.min(maxTop, Math.max(margin, belowTop)), placement: 'below' }
}
