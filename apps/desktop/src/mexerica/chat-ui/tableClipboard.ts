// Adapted from pingdotgg/t3code (MIT) markdownClipboard.ts for Mexerica chat tables.
import { mexericaLight } from '../theme/lightPalette.ts'

import {
  buildTableGrid,
  codeFenceFor,
  monospaceWidth,
  padToWidth,
  tableCellSpan,
  tableSections,
} from './tableGrid.ts'

import type { Theme } from '../../../../../packages/design-tokens/src/tokens.mjs'

export type TableClipboardPayload = { text: string; html: string }

const NODE_TYPE_ELEMENT = 1
const NODE_TYPE_TEXT = 3
const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG'])
const BLOCK_TAGS = new Set(
  'ARTICLE BLOCKQUOTE DD DETAILS DIV DL DT FIELDSET FIGCAPTION FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE SECTION TABLE TR UL'.split(
    ' ',
  ),
)
const BLOCK_EDGE = '\u0001'
const LINE_BREAK = '\u0002'
const NBSP_MARK = '\u0003'
const COLLAPSIBLE_WS = /[ \t\n\r\f]+/g

function tokenColor(theme: Theme, key: string): string {
  const value = theme[key]

  return typeof value === 'string' ? value : value.color
}

const TABLE_STYLE = 'border-collapse:collapse'
const CELL_STYLE = `border:1px solid ${tokenColor(mexericaLight, 'line.control')};padding:6px 12px;vertical-align:top`
const HEADER_STYLE = `${CELL_STYLE};background-color:${tokenColor(mexericaLight, 'surface.panel')};color:${tokenColor(mexericaLight, 'text.primary')};font-weight:600`

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function trimSpaces(text: string, start: boolean, end: boolean): string {
  let lo = 0
  let hi = text.length

  if (start) while (lo < hi && text[lo] === ' ') lo++
  if (end) while (hi > lo && text[hi - 1] === ' ') hi--

  return text.slice(lo, hi)
}

function isSkippedElement(element: Element): boolean {
  const tag = element.tagName.toUpperCase()

  if (SKIPPED_TAGS.has(tag) || element.getAttribute('aria-hidden') === 'true') return true

  return (
    tag === 'BUTTON' && !element.closest('th') && (element.textContent ?? '').trim().length === 0
  )
}

function collectCellParts(node: Node, parts: string[], preformatted: boolean): void {
  for (const child of node.childNodes) {
    if (child.nodeType === NODE_TYPE_TEXT) {
      const raw = child.textContent ?? ''

      parts.push(
        preformatted
          ? raw
              .replace(/\r\n?|\n/g, LINE_BREAK)
              .replaceAll('\t', '\u00a0\u00a0\u00a0\u00a0')
              .replaceAll(' ', '\u00a0')
          : raw.replaceAll('\u00a0', NBSP_MARK),
      )
      continue
    }
    if (child.nodeType !== NODE_TYPE_ELEMENT) continue
    const el = child as Element
    const tag = el.tagName.toUpperCase()

    if (isSkippedElement(el)) continue
    if (tag === 'BR') {
      parts.push(LINE_BREAK)
      continue
    }
    if (tag === 'PRE') {
      const code: string[] = []

      collectCellParts(el, code, true)
      const joined = code.join('')

      parts.push(BLOCK_EDGE, joined.endsWith(LINE_BREAK) ? joined.slice(0, -1) : joined, BLOCK_EDGE)
      continue
    }
    if (tag === 'CODE') {
      collectCellParts(el, parts, true)
      continue
    }
    const boundary = BLOCK_TAGS.has(tag) ? BLOCK_EDGE : tag === 'TD' || tag === 'TH' ? ' ' : ''

    parts.push(boundary)
    collectCellParts(el, parts, preformatted)
    parts.push(boundary)
  }
}

function htmlCellContent(cell: Element): string {
  const parts: string[] = []

  collectCellParts(cell, parts, false)
  const raw = parts.join('').replace(COLLAPSIBLE_WS, ' ')
  let html = ''
  let chunk = ''
  let atStart = true
  let pendingEdge = false
  const flush = () => {
    const text = atStart || pendingEdge ? trimSpaces(chunk, true, false) : chunk

    chunk = ''
    if (!text) return
    if (pendingEdge && !atStart) html = `${trimSpaces(html, false, true)}<br>`
    html += escapeHtml(text.replaceAll(NBSP_MARK, '\u00a0')).replaceAll('\u00a0', '&nbsp;')
    atStart = false
    pendingEdge = false
  }

  for (const ch of raw) {
    if (ch === LINE_BREAK) {
      flush()
      html = `${trimSpaces(html, false, true)}<br>`
      atStart = true
      pendingEdge = false
    } else if (ch === BLOCK_EDGE) {
      flush()
      pendingEdge = true
    } else {
      chunk += ch
    }
  }
  flush()

  return trimSpaces(html, false, true)
}

function plainCellText(cell: Element): string {
  const parts: string[] = []

  collectCellParts(cell, parts, false)

  return trimSpaces(
    parts
      .join('')
      .replaceAll(BLOCK_EDGE, ' ')
      .replaceAll(LINE_BREAK, ' ')
      .replaceAll(NBSP_MARK, ' ')
      .replace(COLLAPSIBLE_WS, ' ')
      .replaceAll('\u00a0', ' '),
    true,
    true,
  )
}

function resolveAlignment(align: string, rtl: boolean): string {
  const value = align.toLowerCase()

  if (value === 'start') return rtl ? 'right' : 'left'
  if (value === 'end') return rtl ? 'left' : 'right'

  return ['left', 'center', 'right', 'justify'].includes(value) ? value : ''
}

function htmlTableCell(cell: Element, rtl: boolean): string {
  const isHeader = cell.tagName.toUpperCase() === 'TH'
  const tag = isHeader ? 'th' : 'td'
  const rawAlign = (cell as HTMLElement).style.textAlign || (cell.getAttribute('align') ?? '')
  const textAlign = resolveAlignment(rawAlign || (isHeader ? 'start' : ''), rtl)
  const baseStyle = isHeader ? HEADER_STYLE : CELL_STYLE
  const style = textAlign ? `${baseStyle};text-align:${textAlign}` : baseStyle
  const cols = tableCellSpan(cell, 'colSpan', 'colspan')
  const rows = tableCellSpan(cell, 'rowSpan', 'rowspan')
  const colAttr = cols > 1 ? ` colspan="${String(cols)}"` : ''
  const rowAttr = rows !== 1 ? ` rowspan="${String(rows)}"` : ''

  return `<${tag} style="${style}"${colAttr}${rowAttr}>${htmlCellContent(cell)}</${tag}>`
}

function htmlTableSection(tag: string, rows: readonly Element[], rtl: boolean): string[] {
  let hasCells = false
  const lines = rows.map((row) => {
    const cells = [...row.children].filter((c) => ['TH', 'TD'].includes(c.tagName.toUpperCase()))

    hasCells ||= cells.length > 0

    return `    <tr>${cells.map((cell) => htmlTableCell(cell, rtl)).join('')}</tr>`
  })

  return hasCells ? [`  <${tag}>`, ...lines, `  </${tag}>`] : []
}

function isTableRtl(table: Element): boolean {
  const dir = table.getAttribute('dir')

  return (
    dir === 'rtl' ||
    (dir !== 'ltr' && table.ownerDocument.defaultView?.getComputedStyle(table).direction === 'rtl')
  )
}

/**
 * Serializes a rendered `<table>` into inline-styled HTML using light-theme design tokens
 * so pasted tables remain readable on light backgrounds (email, docs, wikis).
 */
export function serializeTableElementToHtml(table: Element): string {
  const rtl = isTableRtl(table)
  const lines = tableSections(table).flatMap((s) => htmlTableSection(s.tag, s.rows, rtl))
  const open = `<table dir="${rtl ? 'rtl' : 'ltr'}" style="${TABLE_STYLE}">`

  return lines.length > 0 ? [open, ...lines, '</table>'].join('\n') : ''
}

/**
 * Serializes a rendered `<table>` into space-aligned monospace columns for chat apps.
 * Plain text is wrapped in a dynamic code fence; HTML wraps the aligned text in `<pre>`.
 */
export function serializeTableElementForChat(table: Element): TableClipboardPayload {
  const rows = buildTableGrid(table, plainCellText)

  if (rows.length === 0) return { text: '', html: '' }
  const rtl = isTableRtl(table)
  const cols = rows.reduce((max, row) => Math.max(max, row.length), 0)
  const texts = rows.map((row) =>
    Array.from({ length: cols }, (_, c) => (c in row ? row[c].text : '')),
  )
  const widths = Array.from({ length: cols }, (_, c) =>
    texts.reduce((max, cells) => Math.max(max, monospaceWidth(cells[c] ?? '')), 1),
  )
  const aligns = widths.map((_, c) => {
    const header = c in rows[0] ? (rows[0][c].cell as HTMLElement) : undefined
    const rawAlign = header?.style.textAlign || (header?.getAttribute('align') ?? '')

    return resolveAlignment(rawAlign, rtl)
  })
  const formatRow = (cells: string[]) =>
    widths
      .map((w, c) => padToWidth(cells[c] ?? '', w, aligns[c] ?? ''))
      .join('  ')
      .trimEnd()
  const [header = [], ...body] = texts
  const aligned = [
    formatRow(header),
    widths.map((w) => '-'.repeat(w)).join('  '),
    ...body.map(formatRow),
  ].join('\n')
  const fence = codeFenceFor(aligned)

  return {
    text: `${fence}\n${aligned}\n${fence}`,
    html: `<meta charset="utf-8"><pre>${escapeHtml(aligned)}</pre>`,
  }
}

/** Returns true when the browser supports writing typed `ClipboardItem` blobs. */
export function canWriteClipboardItems(): boolean {
  return (
    typeof ClipboardItem !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function'
  )
}

/** Writes plain text and optional HTML to the clipboard, falling back to plain text. */
export async function writeRichTableToClipboard(plain: string, html?: string): Promise<void> {
  if (html && canWriteClipboardItems()) {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([plain], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      }),
    ])

    return
  }
  await navigator.clipboard.writeText(plain)
}
