import { isOutsideOutputBlock } from './outside-content'

const MARKER_TEXT = '[… trecho intermediário omitido pelo Mexerica …]'
const MARKER = `\n${MARKER_TEXT}\n`
const MAX_CHANNEL_READ_BYTES = 1_024 * 1_024
const MIN_TEXT_BYTES = 4_096
const PREFIX_BYTES = 1_536
const SUFFIX_BYTES = 1_024
const TOOL_RESULT_FIELDS = new Set(['role', 'tool_call_id', 'name', 'content'])

type Json = Readonly<Record<string, unknown>>
export const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

// A run starts at its first symbol. Wrapped data must occupy adjacent lines.
const BINARY_RUN = /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{256}/u
const MIME_HEADER =
  /^[\t ]*(?:(?:content-type|content-transfer-encoding|content-disposition|mime-version):|(?:application|audio|font|image|message|model|multipart|text|video)\/[\w.+-]+\b)/imu
const DATA_OR_PEM = /\bdata:|-----BEGIN |-----END /iu
const MARKDOWN_LINK = /^\[[^\]\r\n]+\]\([^\s()]+\)/u
const JSON_START = /^(?:[["{+\-\d]|(?:true|false|null)(?=\s|$))/u
const STRUCTURED_LINE = /^[^\S\r\n\u2028\u2029]*(?:[[{]|`{3}|~{3})/mu

function hasWrappedBinary(text: string): boolean {
  const lines = /^[\t ]*([A-Za-z0-9+/_-]{64,255})={0,2}[\t ]*(?:\r\n|[\r\n]|$)/gmu
  let previousEnd = -1
  let symbols = 0

  for (const line of text.matchAll(lines)) {
    if (line.index !== previousEnd) symbols = 0
    symbols += line[1]?.length ?? 0
    if (symbols >= 256) return true
    previousEnd = line.index + line[0].length
  }

  return false
}

function binaryOrMarked(text: string): boolean {
  return (
    !text.isWellFormed() ||
    text.includes('\0') ||
    text.includes(MARKER_TEXT) ||
    MIME_HEADER.test(text) ||
    DATA_OR_PEM.test(text) ||
    BINARY_RUN.test(text) ||
    hasWrappedBinary(text)
  )
}

function looksLikeJson(text: string): boolean {
  const start = text.trimStart()

  // An inline Markdown link can start with the same bracket as a JSON array.
  return start.startsWith('{') || (start.startsWith('[') && !MARKDOWN_LINK.test(start))
}

function opaqueText(text: string): boolean {
  return JSON_START.test(text.trimStart()) || STRUCTURED_LINE.test(text) || binaryOrMarked(text)
}

function utf8Width(codePoint: number): number {
  if (codePoint <= 0x7f) return 1
  if (codePoint <= 0x7ff) return 2
  if (codePoint <= 0xffff) return 3

  return 4
}

function prefixEnd(text: string): number {
  let end = 0
  let bytes = 0

  for (const character of text) {
    bytes += utf8Width(character.codePointAt(0) ?? 0)
    if (bytes > PREFIX_BYTES) break
    end += character.length
  }
  if (text[end - 1] === '\r' && text[end] === '\n') end--

  return end
}

function suffixStart(text: string): number {
  let start = text.length
  let bytes = 0

  while (start > 0) {
    const last = text.charCodeAt(start - 1)
    const next = last >= 0xdc00 && last <= 0xdfff ? start - 2 : start - 1

    bytes += utf8Width(text.codePointAt(next) ?? 0)
    if (bytes > SUFFIX_BYTES) break
    start = next
  }
  if (text[start - 1] === '\r' && text[start] === '\n') start++

  return start
}

function trimMiddle(text: string): string {
  return `${text.slice(0, prefixEnd(text))}${MARKER}${text.slice(suffixStart(text))}`
}

function parseChannelRead(text: string) {
  let parsed: unknown

  try {
    parsed = JSON.parse(text)
  } catch {
    return
  }
  if (!isObject(parsed) || !Array.isArray(parsed.messages)) return
  const rows: unknown[] = parsed.messages

  if (rows.length === 0 || rows.length > 20) return
  const messages: { index: number; text: string }[] = []

  for (const row of rows) {
    if (!isObject(row) || typeof row.index !== 'number' || !Number.isSafeInteger(row.index)) {
      return
    }
    if (typeof row.text !== 'string') return
    messages.push({ index: row.index, text: row.text })
  }
  // Match the exact MCP serialization, including the key order and number representation.
  if (JSON.stringify({ messages }, null, 2) !== text) return

  return messages
}

function shortenChannelRead(text: string, size: number): string | undefined {
  if (size > MAX_CHANNEL_READ_BYTES) return
  const messages = parseChannelRead(text)

  if (!messages) return
  let changed = false

  for (const row of messages) {
    if (binaryOrMarked(row.text) || looksLikeJson(row.text)) return
    if (Buffer.byteLength(row.text) <= MIN_TEXT_BYTES) continue
    row.text = trimMiddle(row.text)
    changed = true
  }

  return changed ? JSON.stringify({ messages }, null, 2) : undefined
}

function shortenText(text: string): string | undefined {
  if (Buffer.byteLength(text) <= MIN_TEXT_BYTES || opaqueText(text)) return

  return trimMiddle(text)
}

const replacement = (text: string | undefined) =>
  text === undefined ? undefined : { content: text }

/** Only known text leaves may change. The surrounding tool result keeps its original shape. */
export function shortenToolResult(
  message: Json,
  name: string,
): { content: string | Json[] } | undefined {
  if (Object.keys(message).some((key) => !TOOL_RESULT_FIELDS.has(key))) return
  const content = message.content

  if (name === 'channel_read') {
    if (typeof content !== 'string') return
    const size = Buffer.byteLength(content)

    return size > MIN_TEXT_BYTES ? replacement(shortenChannelRead(content, size)) : undefined
  }
  if (typeof content === 'string') return replacement(shortenText(content))
  if (!Array.isArray(content)) return
  const note = content.length === 2 && isOutsideOutputBlock(content[0]) ? [content[0]!] : []

  if (content.length !== note.length + 1) return
  const part: unknown = content[note.length]

  if (!isObject(part) || part.type !== 'text' || typeof part.text !== 'string') return
  if (Object.keys(part).length !== 2) return
  const text = shortenText(part.text)

  return text === undefined ? undefined : { content: [...note, { ...part, text }] }
}
