import { sourceLanguage, sourceLines, yamlLines } from './blocks.ts'
import { indentJson, scanJson } from './json.ts'
import { indentMarkup, scanMarkup } from './markup.ts'
import { commandLines } from './shell.ts'
import { breakSql, sqlLines } from './sql.ts'
import { csvLines, tsvLines } from './table.ts'

import type { LineScan } from './blocks.ts'

export type CodePart = { language: string; source: string }
export type MessagePart = { text: string } | CodePart

type Found = { start: number; end: number; language: string }

const FENCE = /^ {0,3}(`{3,}|~{3,})/
// Lists, quotes, headings, tables and indented blocks belong to Markdown.
const MARKDOWN = /^(?: {4}|\t| {0,3}(?:[-*+]\s|\d{1,9}[.)]\s|>|#{1,6}\s|\|))/
const BRACKET = /[{[]/g
const ANY_CODE = /[{[<]|[;:=(\t]|,\S|^(?:\$ |[a-z][\w-]* )/m

/** JSON inside the line, from `at`: whole values with named fields, set apart from the words around. */
function jsonAt(text: string, at: number, lineStart: number): { found?: Found; next: number } {
  const scan = scanJson(text, at)

  if (scan.status === 'unfinished') return { next: text.length }
  if (scan.status === 'invalid') return { next: Math.max(scan.end, at + 1) }
  const before = at === lineStart ? ' ' : text.charAt(at - 1)
  // `field={…}` counts; the query of a web address does not.
  const word =
    text
      .slice(Math.max(lineStart, at - 200), at)
      .split(/\s/)
      .at(-1) ?? ''
  const after = text[scan.end] ?? ' '
  const alone = !text.slice(lineStart, at).trim() && /\s/.test(after)
  const apart = /[\s:=]/.test(before) && !word.includes('/') && /[\s.,;:!?)]/.test(after)

  return scan.keys >= (alone ? 1 : 2) && apart
    ? { found: { start: at, end: scan.end, language: 'json' }, next: scan.end }
    : { next: scan.end }
}

type Reader = (lines: string[], from: number) => LineScan
const READERS: [string, Reader][] = [
  ['bash', commandLines],
  ['sql', sqlLines],
  ['yaml', yamlLines],
  ['csv', csvLines],
  ['tsv', tsvLines],
  ['', sourceLines],
]

function find(text: string, streaming: boolean): Found[] {
  const lines = text.split('\n')
  const starts: number[] = []
  const found: Found[] = []
  // Each reader stays quiet up to where it last gave up, so no text is read twice by it.
  let jsonFrom = 0
  let markupFrom = 0
  const readFrom = READERS.map(() => 0)
  let fence = ''
  let math = false
  let at = 0

  for (const line of lines) {
    starts.push(at)
    at += line.length + 1
  }
  const startOf = (i: number) => starts[i] ?? text.length
  const lineOf = (i: number) => lines[i] ?? ''
  const lineAt = (offset: number, from: number) => {
    let i = from

    while (i + 1 < lines.length && startOf(i + 1) <= offset) i++

    return i
  }
  const blockAt = (from: number) => {
    for (const [r, [language, read]] of READERS.entries()) {
      if (from < (readFrom[r] ?? 0)) continue
      const { count, next } = read(lines, from)

      readFrom[r] = next
      if (count)
        return {
          count,
          language: language || sourceLanguage(lines.slice(from, from + count).join('\n')),
        }
    }

    return
  }
  const unsettled = (line: number) => streaming && line >= lines.length - 1
  const add = (item: Found) => {
    // While the reply is being written, what touches its end may still change.
    if (streaming && item.end >= text.length) return
    const last = found.at(-1)
    const gap = last && last.language === item.language ? text.slice(last.end, item.start) : 'x'

    if (last && !gap.trim() && (item.language !== 'json' || /^\r?\n$/.test(gap)))
      last.end = item.end
    else found.push(item)
  }

  for (let i = 0, column = 0; i < lines.length; i++, column = 0) {
    const line = lineOf(i)
    const marker = FENCE.exec(line)?.[1] ?? ''

    if (fence) {
      if (marker.startsWith(fence) && !line.trim().slice(marker.length)) fence = ''
      continue
    }
    if (marker) {
      fence = marker
      continue
    }
    if (line.split('$$').length % 2 === 0) math = !math
    if (math || !line.trim() || MARKDOWN.test(line)) continue
    const start = startOf(i)

    if (line[0] === '<' && start >= markupFrom) {
      const { end, language } = scanMarkup(text, start)

      markupFrom = end
      if (language) {
        add({ start, end, language })
        i = lineAt(end, i)
        column = end - startOf(i)
      }
    }
    if (column === 0 && /^[^\s{[]/.test(line)) {
      const block = blockAt(i)

      if (block) {
        const last = i + block.count - 1

        if (unsettled(last + 1)) break
        add({ start, end: startOf(last) + lineOf(last).length, language: block.language })
        i = last
        continue
      }
      // Lines still being written may turn out to be one block of code.
      if (unsettled(Math.max(...readFrom))) break
    }
    // Inside inline code it is already shown as code.
    let ticks = false
    let ticksTo = 0

    for (;;) {
      BRACKET.lastIndex = Math.max(column, jsonFrom - startOf(i))
      const open = BRACKET.exec(lineOf(i))?.index

      if (open === undefined) break
      for (; ticksTo < open; ticksTo++) if (lineOf(i).charAt(ticksTo) === '`') ticks = !ticks
      column = open + 1
      if (ticks) continue
      const { found: json, next } = jsonAt(text, startOf(i) + open, startOf(i))
      const at = i

      jsonFrom = next
      if (!json) continue
      add(json)
      i = lineAt(json.end, i)
      if (i === at) continue
      column = 0
      ticks = false
      ticksTo = json.end - startOf(i)
    }
  }

  return found
}

/** Splits a message into its words and the code in it. Joined again, the parts are the exact message. */
export function detectCode(text: string, streaming = false): MessagePart[] {
  if (!ANY_CODE.test(text)) return [{ text }]
  const parts: MessagePart[] = []
  let at = 0

  for (const { start, end, language } of find(text, streaming)) {
    if (start > at) parts.push({ text: text.slice(at, start) })
    parts.push({ language, source: text.slice(start, end) })
    at = end
  }
  if (at < text.length || parts.length === 0) parts.push({ text: text.slice(at) })

  return parts
}

/** The code with line breaks and indentation. What its author already indented stays as written. */
export function formatCode(language: string, source: string): string {
  if (/\n[ \t]+\S/.test(source)) return source
  if (language === 'json') return indentJson(source)
  if (language === 'html' || language === 'xml') return indentMarkup(source, language)

  return language === 'sql' ? breakSql(source) : source
}

/** The comma or period right after a block. Alone at the start of the next line it reads as a mistake. */
function punctuationAfter(parts: MessagePart[], i: number): string {
  const [part, next] = [parts[i], parts[i + 1]]

  return part && 'source' in part && next && 'text' in next
    ? (/^[.,;:]+(?=\s|$)/.exec(next.text)?.[0] ?? '')
    : ''
}

/**
 * The message in Markdown, with a fence named `detected-<language>` around each part found.
 * Punctuation left alone after a block goes in the fence's info, out of sight.
 */
export function fenceDetectedCode(text: string, streaming = false): string {
  const parts = detectCode(text, streaming)

  if (!parts.some((part) => 'source' in part)) return text

  return parts
    .map((part, i) => {
      if ('text' in part) {
        const text = part.text.slice(punctuationAfter(parts, i - 1).length)

        return text.trim() ? text.replace(/^[ \t]+/, '') : ''
      }
      const longest = Math.max(2, ...(part.source.match(/`+/g) ?? []).map((run) => run.length))
      const fence = '`'.repeat(longest + 1)

      const info = `detected-${part.language} ${punctuationAfter(parts, i)}`.trim()

      return `\n\n${fence}${info}\n${part.source}\n${fence}\n\n`
    })
    .join('')
    .trim()
}
