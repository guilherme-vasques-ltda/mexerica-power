// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { chunkTextByLength } from './normalize'
import { finalizeDocument } from './quality'
import { DEFAULT_DOC_LIMITS, checkDeadline } from './types'

import type { DocLimits, DocSegment, ExtractedDocument } from './types'

const HTML_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  apos: "'",
  quot: '"',
  lt: '<',
  gt: '>',
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  copy: '©',
  reg: '®',
  euro: '€',
  aacute: 'á',
  agrave: 'à',
  acirc: 'â',
  atilde: 'ã',
  ccedil: 'ç',
  eacute: 'é',
  ecirc: 'ê',
  iacute: 'í',
  oacute: 'ó',
  ocirc: 'ô',
  otilde: 'õ',
  uacute: 'ú',
  uuml: 'ü',
}

function decodeHtmlEntities(input: string): string {
  if (!input.includes('&')) return input

  return input.replace(
    /&(?:#(x[\da-f]+|\d+);|([a-z][a-z\d]{1,15});)/giu,
    (raw, num?: string, named?: string) => {
      if (named) {
        return HTML_ENTITIES[named] ?? HTML_ENTITIES[named.toLowerCase()] ?? raw
      }
      if (!num) return raw
      const isHex = num[0]?.toLowerCase() === 'x'
      const cp = Number.parseInt(isHex ? num.slice(1) : num, isHex ? 16 : 10)

      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)
        ? String.fromCodePoint(cp)
        : ''
    },
  )
}

export function parseCsvRows(
  input: string,
  delimiter: ',' | '\t',
  deadlineAt?: number,
): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false

  for (let i = 0; i < input.length; i++) {
    if (i % 50_000 === 0) checkDeadline(deadlineAt)
    const ch = input[i]!

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cell += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
    } else if (ch === delimiter) {
      row.push(cell.replace(/\s+/gu, ' ').trim())
      cell = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[i + 1] === '\n') i++
      row.push(cell.replace(/\s+/gu, ' ').trim())
      if (row.some(Boolean)) rows.push(row)
      row = []
      cell = ''
    } else {
      cell += ch
    }
  }
  row.push(cell.replace(/\s+/gu, ' ').trim())
  if (row.some(Boolean)) rows.push(row)

  return rows
}

export function extractCsv(
  text: string,
  fileName: string,
  contentType?: string | null,
  limits: DocLimits = DEFAULT_DOC_LIMITS,
  deadlineAt?: number,
): ExtractedDocument {
  const isTsv =
    fileName.toLowerCase().endsWith('.tsv') ||
    contentType?.toLowerCase().includes('tab-separated-values') === true
  const rows = parseCsvRows(text, isTsv ? '\t' : ',', deadlineAt)
  const lines = rows.map((cols) => cols.join(' | '))
  const header = lines[0] ?? ''
  const segments: DocSegment[] = []
  let current: string[] = []
  let len = 0
  let index = 1

  const flush = () => {
    if (current.length === 0) return
    const body = current.join('\n')

    segments.push({ index, label: `Section ${String(index)}`, text: body, charCount: body.length })
    index++
    current = []
    len = 0
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!

    if (current.length > 0 && len + line.length + 1 > 4_000) {
      flush()
      if (header && i > 0) {
        current.push(header)
        len += header.length + 1
      }
    }
    current.push(line)
    len += line.length + 1
  }
  flush()

  return finalizeDocument({
    kind: 'csv',
    segments,
    maxChars: limits.maxExtractedChars,
    emptyNote: 'The CSV/TSV file contains no rows.',
  })
}

const INVISIBLE_SELECTOR =
  'head, title, meta, link, script, style, template, noscript, iframe, object, svg, canvas, [hidden]'
const BLOCK_TAGS = new Set(
  'address article aside blockquote dd div dl dt footer h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table tr ul'.split(
    ' ',
  ),
)

function isHiddenStyle(style: string): boolean {
  return /display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)/iu.test(style)
}

export function extractHtml(
  html: string,
  limits: DocLimits = DEFAULT_DOC_LIMITS,
  deadlineAt?: number,
): ExtractedDocument {
  checkDeadline(deadlineAt)
  const visible = new HTMLRewriter()
    .on(INVISIBLE_SELECTOR, {
      element(el) {
        el.remove()
      },
    })
    .on('[style], [aria-hidden]', {
      element(el) {
        const style = el.getAttribute('style') ?? ''
        const aria = el.getAttribute('aria-hidden')?.trim().toLowerCase()

        if (aria === 'true' || isHiddenStyle(style)) el.remove()
      },
    })
    .onDocument({
      comments(comment) {
        comment.remove()
      },
    })
    .transform(html)

  const chunks: string[] = []
  let inRowCellCount = 0

  new HTMLRewriter()
    .on('*', {
      element(el) {
        if (el.tagName === 'br') chunks.push('\n')
        if (el.tagName === 'tr') inRowCellCount = 0
        if (el.tagName === 'td' || el.tagName === 'th') {
          if (inRowCellCount > 0) chunks.push(' | ')
          inRowCellCount++
        }
        if (BLOCK_TAGS.has(el.tagName)) {
          chunks.push('\n')
          el.onEndTag(() => {
            chunks.push('\n')
          })
        }
      },
    })
    .onDocument({
      text(chunk) {
        chunks.push(decodeHtmlEntities(chunk.text))
      },
    })
    .transform(visible)

  const { segments, truncated } = chunkTextByLength(
    chunks.join(''),
    4_000,
    'Section',
    limits.maxExtractedChars,
  )

  return finalizeDocument({
    kind: 'html',
    segments,
    truncated,
    maxChars: limits.maxExtractedChars,
    emptyNote: 'The HTML document has no visible text.',
  })
}
