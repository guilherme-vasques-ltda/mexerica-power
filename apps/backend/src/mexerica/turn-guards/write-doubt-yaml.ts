const YAML_KV_PREFIX_RE = /(^|[\s,{"'[=.])((?:[a-z0-9_-]+\.)*[a-z_][a-z0-9_-]{1,48}):[ \t]+/gim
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

function yamlInlineStop(
  text: string,
  val: string,
  keyStart: number,
  lead: string,
  scanQuotedEnd: QuoteScanner,
): { stop: number; alreadyRedacted: boolean } {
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
    const idx = val.search(/[,}\]]/u)
    const stop = idx >= 0 ? idx : val.length

    return { stop, alreadyRedacted: false }
  }

  return { stop: val.length, alreadyRedacted: val.trimEnd() === '[redacted]' }
}

function redactMatchedYamlLine(
  match: RegExpExecArray,
  line: string,
  raw: string,
  cr: string,
  scanQuotedEnd: QuoteScanner,
): { text: string; startsBlock: boolean } {
  const indentStr = match[1] ?? ''
  const key = match[2] ?? ''
  const rest = line.slice(match[0].length)
  const val = rest.length > 0 ? rest : undefined

  if (val === undefined || YAML_BLOCK_VAL_RE.test(val.trim())) {
    return { text: `${indentStr}${key}: [redacted]${cr}`, startsBlock: true }
  }
  if (val.trim() === '[redacted]') return { text: raw, startsBlock: false }
  const stop = yamlQuotedStop(val, scanQuotedEnd)

  return { text: `${indentStr}${key}: [redacted]${val.slice(stop)}${cr}`, startsBlock: false }
}

function redactYamlLines(
  text: string,
  isSensitiveKey: KeyMatcher,
  scanQuotedEnd: QuoteScanner,
): string {
  const out: string[] = []
  let blockIndent: number | null = null

  for (const raw of text.split('\n')) {
    const cr = raw.endsWith('\r') ? '\r' : ''
    const line = cr ? raw.slice(0, -1) : raw
    const leadWs = line.length - line.trimStart().length

    if (blockIndent !== null && line.trim() === '') {
      out.push(raw)
      continue
    }
    if (blockIndent !== null && leadWs > blockIndent) {
      out.push(`${line.slice(0, leadWs)}[redacted]${cr}`)
      continue
    }
    blockIndent = null
    const m = YAML_LINE_RE.exec(line)

    if (!m || !isSensitiveKey(m[2] ?? '')) {
      out.push(raw)
      continue
    }
    const next = redactMatchedYamlLine(m, line, raw, cr, scanQuotedEnd)

    if (next.startsBlock) blockIndent = (m[1] ?? '').length
    out.push(next.text)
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
    const { stop, alreadyRedacted } = yamlInlineStop(
      text,
      val,
      m.index + lead.length,
      lead,
      scanQuotedEnd,
    )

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
