const YAML_KV_PREFIX_RE =
  /(^|[\s,{"'[=.])((?:[a-z0-9_-]+\.)*[a-z_][a-z0-9_-]{1,48}):(?:[ \t]+|(?=['"{[]))/gim
const YAML_LINE_RE =
  /^([ \t]*(?:-[ \t]+)*)((?:[a-z0-9_-]+\.)*[a-z_][a-z0-9_-]{1,48}):(?:[ \t]+|[ \t]*$)/iu
const YAML_BLOCK_VAL_RE = /^[|>](?:[+-]\d*|\d+[+-]?)?$/u

export type KeyMatcher = (key: string) => boolean
export type QuoteScanner = (text: string, start: number, quote: string) => number

function scanYamlSingleQuotedEnd(text: string, start: number): number {
  for (let i = start; i < text.length; i++) {
    if (text[i] === '\r' || text[i] === '\n') return i
    if (text[i] === "'") {
      if (text[i + 1] === "'") {
        i++
        continue
      }

      return i
    }
  }

  return text.length
}

function yamlQuotedStop(val: string, scanQuotedEnd: QuoteScanner): number {
  const first = val[0]

  if (first !== '"' && first !== "'") return val.length
  const end = first === "'" ? scanYamlSingleQuotedEnd(val, 1) : scanQuotedEnd(val, 1, first)

  return end < val.length && val[end] === first ? end + 1 : end
}

export type FlowScanOptions = {
  scanEscapedEnd?: (text: string, start: number) => number
  stopAtEol?: boolean
}

function advanceFlowQuote(
  text: string,
  i: number,
  scanQuotedEnd: QuoteScanner,
  scanEscapedEnd?: (text: string, start: number) => number,
): number | null {
  if (scanEscapedEnd && text.startsWith('\\"', i)) return scanEscapedEnd(text, i + 2)
  const ch = text[i]

  if (ch === '\\') return i + 2
  if (ch !== '"' && ch !== "'") return null
  const qEnd = ch === "'" ? scanYamlSingleQuotedEnd(text, i + 1) : scanQuotedEnd(text, i + 1, ch)

  return qEnd < text.length ? qEnd + 1 : text.length
}

function scanFlowDepth(
  text: string,
  start: number,
  scanQuotedEnd: QuoteScanner,
  options: FlowScanOptions & { initialDepth?: number } = {},
): { pos: number; depth: number } {
  const { scanEscapedEnd, stopAtEol = true, initialDepth = 0 } = options
  const allowParens = initialDepth === 0 && text[start] === '('
  let depth = initialDepth
  let i = start

  while (i < text.length) {
    const ch = text[i]

    if (stopAtEol && (ch === '\r' || ch === '\n')) return { pos: i, depth }
    const nextQuotePos = advanceFlowQuote(text, i, scanQuotedEnd, scanEscapedEnd)

    if (nextQuotePos !== null) {
      i = nextQuotePos
      continue
    }
    if (ch === '[' || ch === '{' || (allowParens && ch === '(')) depth++
    else if (ch === ']' || ch === '}' || (allowParens && ch === ')')) {
      depth--
      if (depth === 0) return { pos: i + 1, depth: 0 }
    }
    i++
  }

  return { pos: text.length, depth }
}

export function scanFlowCompositeEnd(
  text: string,
  start: number,
  scanQuotedEnd: QuoteScanner,
  options: FlowScanOptions = {},
): number {
  return scanFlowDepth(text, start, scanQuotedEnd, options).pos
}

function lineFlowDepth(text: string, pos: number): number {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1
  let depth = 0

  for (let i = lineStart; i < pos; i++) {
    const ch = text[i]

    if (ch === '{' || ch === '[') depth++
    else if ((ch === '}' || ch === ']') && depth > 0) depth--
  }

  return depth
}

function yamlInlineStop(args: {
  text: string
  val: string
  keyStart: number
  after: number
  lead: string
  scanQuotedEnd: QuoteScanner
}): { stop: number; alreadyRedacted: boolean } {
  const { text, val, keyStart, after, lead, scanQuotedEnd } = args
  const quoted = (val.startsWith('"') || val.startsWith("'")) && lead !== '"' && lead !== "'"

  if (quoted) {
    const stop = yamlQuotedStop(val, scanQuotedEnd)

    return { stop, alreadyRedacted: false }
  }
  if (lead === '"' || lead === "'") {
    const stop = scanQuotedEnd(val, 0, lead)

    return { stop, alreadyRedacted: val.slice(0, stop).trim() === '[redacted]' }
  }
  if (lineFlowDepth(text, keyStart) > 0) {
    if (/^\[redacted(?: private key)?\](?:[ \t]*[,}\]]|[ \t]*$)/u.test(val)) {
      return { stop: 0, alreadyRedacted: true }
    }
    const leadSpace = val.length - val.trimStart().length
    const first = val[leadSpace]

    if (first === '[' || first === '{') {
      const end = scanFlowCompositeEnd(text, after + leadSpace, scanQuotedEnd, {
        stopAtEol: false,
      })

      return { stop: end - after, alreadyRedacted: false }
    }
    const idx = val.search(/[,}\]]/u)
    const stop = idx >= 0 ? idx : val.length

    return { stop, alreadyRedacted: false }
  }

  return { stop: val.length, alreadyRedacted: val.trimEnd() === '[redacted]' }
}

function isYamlBlockContinuation(
  line: string,
  leadWs: number,
  blockIndent: number | null,
): boolean {
  if (blockIndent === null) return false
  if (leadWs > blockIndent) return true

  return leadWs === blockIndent && /^-(?:[ \t]|$)/u.test(line.slice(leadWs))
}

function unclosedYamlFlowDepth(
  match: RegExpExecArray,
  line: string,
  scanQuotedEnd: QuoteScanner,
): number {
  const rest = line.slice(match[0].length)
  const leadSpace = rest.length - rest.trimStart().length
  const first = rest[leadSpace]

  return first === '[' || first === '{' ? scanFlowDepth(rest, leadSpace, scanQuotedEnd).depth : 0
}

function redactMatchedYamlLine(
  match: RegExpExecArray,
  line: string,
  raw: string,
  cr: string,
  scanQuotedEnd: QuoteScanner,
): string {
  const indentStr = match[1] ?? ''
  const key = match[2] ?? ''
  const rest = line.slice(match[0].length)
  const val = rest.length > 0 ? rest : undefined

  if (val === undefined || YAML_BLOCK_VAL_RE.test(val.trim())) {
    return `${indentStr}${key}: [redacted]${cr}`
  }
  if (val.trim() === '[redacted]') return raw
  const stop = yamlQuotedStop(val, scanQuotedEnd)

  return `${indentStr}${key}: [redacted]${val.slice(stop)}${cr}`
}

function redactYamlLines(
  text: string,
  isSensitiveKey: KeyMatcher,
  scanQuotedEnd: QuoteScanner,
): string {
  const out: string[] = []
  let blockIndent: number | null = null
  let flowDepth = 0

  for (const raw of text.split('\n')) {
    const cr = raw.endsWith('\r') ? '\r' : ''
    const line = cr ? raw.slice(0, -1) : raw
    const leadWs = line.length - line.trimStart().length

    if (flowDepth > 0) {
      const next = scanFlowDepth(line, 0, scanQuotedEnd, { initialDepth: flowDepth })

      flowDepth = next.depth
      out.push(
        `${line.slice(0, leadWs)}[redacted]${flowDepth === 0 ? line.slice(next.pos) : ''}${cr}`,
      )
      continue
    }
    if (blockIndent !== null && line.trim() === '') {
      out.push(raw)
      continue
    }
    if (isYamlBlockContinuation(line, leadWs, blockIndent)) {
      out.push(`${line.slice(0, leadWs)}[redacted]${cr}`)
      continue
    }
    blockIndent = null
    const m = YAML_LINE_RE.exec(line)

    if (!m || !isSensitiveKey(m[2] ?? '')) {
      out.push(raw)
      continue
    }
    flowDepth = unclosedYamlFlowDepth(m, line, scanQuotedEnd)
    if (flowDepth > 0) {
      out.push(`${m[1] ?? ''}${m[2] ?? ''}: [redacted]${cr}`)
      continue
    }
    out.push(redactMatchedYamlLine(m, line, raw, cr, scanQuotedEnd))
    blockIndent = (m[1] ?? '').length
  }

  return out.join('\n')
}

function redactYamlInline(
  text: string,
  isSensitiveKey: KeyMatcher,
  scanQuotedEnd: QuoteScanner,
): string {
  YAML_KV_PREFIX_RE.lastIndex = 0
  let out = ''
  let cursor = 0

  for (let m = YAML_KV_PREFIX_RE.exec(text); m; m = YAML_KV_PREFIX_RE.exec(text)) {
    const lead = m[1] ?? ''
    const key = m[2] ?? ''

    if (!isSensitiveKey(key)) continue
    const after = m.index + m[0].length
    const eol = text.indexOf('\n', after)
    const lineEnd = eol >= 0 ? eol : text.length
    const val = text.slice(after, lineEnd).replace(/\r$/u, '')
    const { stop, alreadyRedacted } = yamlInlineStop({
      text,
      val,
      keyStart: m.index + lead.length,
      after,
      lead,
      scanQuotedEnd,
    })

    if (alreadyRedacted) continue
    out += `${text.slice(cursor, after)}[redacted]`
    cursor = after + stop
    YAML_KV_PREFIX_RE.lastIndex = cursor
  }

  return cursor === 0 ? text : `${out}${text.slice(cursor)}`
}

export function redactYamlSecrets(
  text: string,
  isSensitiveKey: KeyMatcher,
  scanQuotedEnd: QuoteScanner,
): string {
  return redactYamlInline(
    redactYamlLines(text, isSensitiveKey, scanQuotedEnd),
    isSensitiveKey,
    scanQuotedEnd,
  )
}
