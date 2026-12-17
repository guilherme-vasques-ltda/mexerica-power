import { redactSignedTokens } from '@/lib/claude-code-preview/mcp-token'

const SENSITIVE_TOKEN_RE = /pass(?:word|phrase)?|secret|token|cookie|bearer/iu
const SENSITIVE_AUTH_RE =
  /api[-_]?key|auth(?:orization)?|private[-_]?key|credential|session[-_]?id/iu
const INLINE_BEARER_RE = /\bbearer\s+[^\s"']{6,}/giu
const INLINE_URL_CREDS_RE = /(\b[a-z][a-z0-9+.-]{0,19}:\/\/)[^/\s]{1,256}@/giu
const INLINE_HEADER_KEY_RE =
  /\b(x-api-key|x-auth-token|x-secret-key|x-api-secret)\s*:\s*(?:"[^"]*"|'[^']*'|[^\s"',}]+)/giu
const INLINE_HEADER_AUTH_PREFIX_RE = /\b((?:proxy-)?authorization)\s*:/giu
const INLINE_HEADER_COOKIE_RE = /\b((?:set-)?cookie)\s*:\s*(?:"[^"]*"|'[^']*'|[^"'\r\n}]+)/giu
const INLINE_ASSIGN_TOKEN_RE =
  /\b(\w*(?:key|token|secret)\w*)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"']+)/giu
const INLINE_ASSIGN_PASS_RE =
  /\b(\w*(?:password|passphrase|credential|auth)\w*)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"']+)/giu
const INLINE_FLAG_TOKEN_RE =
  /(--(?:api-key|api_key|key|token|user)[=\s]+)(?:"[^"]*"|'[^']*'|[^\s"']+)/giu
const INLINE_FLAG_SECRET_RE = /(--(?:secret|password|auth)[=\s]+)(?:"[^"]*"|'[^']*'|[^\s"']+)/giu
const INLINE_FLAG_USER_QUOTED_RE =
  /((?:^|\s)-u)(\s*)(?:"((?:\\.|[^"\\\r\n])+)"|'((?:\\.|[^'\\\r\n])+)')/gu
const INLINE_FLAG_USER_BARE_RE = /((?:^|\s)-u\s?)([^\s"':]{1,64}:[^\s"']+)/gu
const JSON_KV_PREFIX_RE = /(\\"|["'])([\w-]{1,64})\1\s*:/gu
const YAML_KV_RE = /(^|[\s,{"'])([a-z_][a-z0-9_-]{1,48}):[ \t]+([^\r\n]+)/gim
const YAML_LINE_RE = /^([ \t]*)([a-z_][a-z0-9_-]{1,48}):(?:[ \t]+(\S[^\r\n]*)|[ \t]*)$/iu
const YAML_BLOCK_VAL_RE = /^[|>](?:[+-]\d*|\d+[+-]?)?$/u
const PEM_BEGIN_RE = /^-----BEGIN [A-Z0-9 ]{0,32}PRIVATE KEY[A-Z0-9 ]{0,16}-----/u
const PEM_END_RE = /^-----END [A-Z0-9 ]{0,32}PRIVATE KEY[A-Z0-9 ]{0,16}-----/u
const MYSQL_CMD_RE = /\b(?:mysql|mariadb)/iu
const MYSQL_PASS_FLAG_RE = /(\s-p)(?:"[^"]*"|'[^']*'|[^\s"'-][^\s"']*)/gu
const SSHPASS_RE = /(\bsshpass\s+-p\s*)(?:"[^"\r\n]+"|'[^'\r\n]+'|[^\s"']+)/gu
const JSON_ESCAPED_REDACTED_RE = /^\s*\[redacted\]\\"/iu

export const ARGV_SECRET_FLAG_RE = /^--(?:api-key|api_key|key|token|user|secret|password|auth)$/iu
export const ARGV_DB_CMD_RE = /(?:^|[/\\])(?:mysql\w*|mariadb\w*|mongo(?:sh)?|sshpass)(?:\.exe)?$/iu

export const isSensitiveKey = (key: string): boolean =>
  SENSITIVE_TOKEN_RE.test(key) || SENSITIVE_AUTH_RE.test(key)

function scanQuotedEnd(text: string, start: number, quote: string): number {
  for (let i = start; i < text.length; i++) {
    if (text[i] === '\\') {
      i++
      continue
    }
    if (text[i] === quote) return i
    if (text[i] === '\r' || text[i] === '\n') return i
  }

  return text.length
}

function scanEscapedQuotedEnd(text: string, start: number): number {
  for (let i = start; i < text.length; i++) {
    if (text[i] === '\r' || text[i] === '\n') return i
    if (text[i] === '\\') {
      if (text[i + 1] === '"') return i + 2
      i++
    }
  }

  return text.length
}

function scanBareJsonValueEnd(text: string, start: number): number {
  let i = start

  while (i < text.length && !/[\s,}\]\\"']/u.test(text[i] ?? '')) i++

  return i
}

function replaceJsonValue(text: string, afterColon: number): { end: number; text: string } | null {
  let pos = afterColon

  while (pos < text.length && (text[pos] === ' ' || text[pos] === '\t')) pos++
  if (pos >= text.length) return null
  const ws = text.slice(afterColon, pos)

  if (text.startsWith('\\"', pos)) {
    const end = scanEscapedQuotedEnd(text, pos + 2)

    return { end, text: `${ws}\\"[redacted]\\"` }
  }
  const ch = text[pos]

  if (ch === '"' || ch === "'") {
    const end = scanQuotedEnd(text, pos + 1, ch)
    const closed = end < text.length && text[end] === ch

    return { end: closed ? end + 1 : end, text: `${ws}${ch}[redacted]${closed ? ch : ''}` }
  }
  if (ch === '{' || ch === '[') return null
  const end = scanBareJsonValueEnd(text, pos)

  return end > pos ? { end, text: `${ws}[redacted]` } : null
}

function redactJsonKeyValues(text: string): string {
  JSON_KV_PREFIX_RE.lastIndex = 0
  let out = ''
  let cursor = 0

  for (let m = JSON_KV_PREFIX_RE.exec(text); m; m = JSON_KV_PREFIX_RE.exec(text)) {
    if (!isSensitiveKey(m[2] ?? '')) continue
    const after = m.index + m[0].length
    const rep = replaceJsonValue(text, after)

    if (!rep) continue
    out += `${text.slice(cursor, after)}${rep.text}`
    cursor = rep.end
    JSON_KV_PREFIX_RE.lastIndex = rep.end
  }

  return cursor === 0 ? text : `${out}${text.slice(cursor)}`
}

function redactPemPrivateKeys(text: string): string {
  let out = ''
  let cursor = 0
  let searchFrom = 0

  for (;;) {
    const pos = text.indexOf('-----BEGIN ', searchFrom)

    if (pos < 0) break
    const head = PEM_BEGIN_RE.exec(text.slice(pos))

    if (!head) {
      searchFrom = pos + 11
      continue
    }
    const endPos = text.indexOf('-----END ', pos + head[0].length)
    const foot = endPos >= 0 ? PEM_END_RE.exec(text.slice(endPos)) : null
    const stop = endPos >= 0 && foot ? endPos + foot[0].length : text.length

    out += `${text.slice(cursor, pos)}[redacted private key]`
    cursor = stop
    searchFrom = stop
  }

  return cursor === 0 ? text : `${out}${text.slice(cursor)}`
}

function yamlQuotedStop(val: string): number {
  const first = val[0]

  if (first !== '"' && first !== "'") return val.length
  const end = scanQuotedEnd(val, 1, first)

  return end < val.length && val[end] === first ? end + 1 : end
}

function inYamlFlowMapping(text: string, keyStart: number): boolean {
  let k = keyStart

  while (k > 0 && (text[k - 1] === ' ' || text[k - 1] === '\t')) k--

  return k > 0 && (text[k - 1] === '{' || text[k - 1] === ',')
}

function yamlValueStop(text: string, val: string, keyStart: number, lead: string): number {
  const quoted = (val.startsWith('"') || val.startsWith("'")) && lead !== '"' && lead !== "'"

  if (quoted) return yamlQuotedStop(val)
  if (!inYamlFlowMapping(text, keyStart)) return val.length
  const idx = val.search(/[,}]/u)

  return idx >= 0 ? idx : val.length
}

function redactMatchedYamlLine(
  indentStr: string,
  key: string,
  val: string | undefined,
  raw: string,
  cr: string,
): { text: string; startsBlock: boolean } {
  if (val === undefined || YAML_BLOCK_VAL_RE.test(val.trim())) {
    return { text: `${indentStr}${key}: [redacted]${cr}`, startsBlock: true }
  }
  if (val.startsWith('[redacted]')) return { text: raw, startsBlock: false }
  const stop = yamlQuotedStop(val)

  return { text: `${indentStr}${key}: [redacted]${val.slice(stop)}${cr}`, startsBlock: false }
}

function redactYamlLines(text: string): string {
  const out: string[] = []
  let blockIndent: number | null = null

  for (const raw of text.split('\n')) {
    const cr = raw.endsWith('\r') ? '\r' : ''
    const line = cr ? raw.slice(0, -1) : raw
    const leadWs = /^[ \t]*/.exec(line)?.[0].length ?? 0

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
    const indentStr = m[1] ?? ''
    const next = redactMatchedYamlLine(indentStr, m[2] ?? '', m[3], raw, cr)

    if (next.startsBlock) blockIndent = indentStr.length
    out.push(next.text)
  }

  return out.join('\n')
}

function findAuthValueEnd(text: string, start: number, quote: string | null): number {
  if (quote) {
    const end = scanQuotedEnd(text, start, quote)

    if (end < text.length && text[end] === quote) return end
  }
  let end = start

  while (end < text.length && text[end] !== '\r' && text[end] !== '\n') end++

  return end
}

function redactHeaderAuth(text: string): string {
  INLINE_HEADER_AUTH_PREFIX_RE.lastIndex = 0
  let out = ''
  let cursor = 0

  for (
    let m = INLINE_HEADER_AUTH_PREFIX_RE.exec(text);
    m;
    m = INLINE_HEADER_AUTH_PREFIX_RE.exec(text)
  ) {
    const start = m.index
    const after = start + m[0].length
    const prev = text[start - 1] ?? ''
    const jsonQuoted = start >= 2 && text.slice(start - 2, start) === '\\"'

    if (jsonQuoted && JSON_ESCAPED_REDACTED_RE.test(text.slice(after))) continue
    const quote = (prev === '"' || prev === "'") && !jsonQuoted ? prev : null
    const end = findAuthValueEnd(text, after, quote)

    out += `${text.slice(cursor, start)}${m[1] ?? m[0]}: [redacted]`
    cursor = end
    INLINE_HEADER_AUTH_PREFIX_RE.lastIndex = end
  }

  return cursor === 0 ? text : `${out}${text.slice(cursor)}`
}

const FLAG_REDACTED = '$1[redacted]'

export function redactInlineSecrets(text: string): string {
  const step1 = redactPemPrivateKeys(redactJsonKeyValues(redactSignedTokens(text)))
    .replace(INLINE_BEARER_RE, 'Bearer [redacted]')
    .replace(INLINE_URL_CREDS_RE, '$1[redacted]@')
    .replace(INLINE_HEADER_KEY_RE, '$1: [redacted]')
  const afterLines = redactYamlLines(redactHeaderAuth(step1)).replace(
    INLINE_HEADER_COOKIE_RE,
    '$1: [redacted]',
  )
  const step2 = afterLines
    .replace(YAML_KV_RE, (m, lead: string, key: string, val: string, offset: number) => {
      if (!isSensitiveKey(key) || val.startsWith('[redacted]')) return m
      const stop = yamlValueStop(afterLines, val, offset + lead.length, lead)

      return `${lead}${key}: [redacted]${val.slice(stop)}`
    })
    .replace(INLINE_ASSIGN_TOKEN_RE, '$1=[redacted]')
    .replace(INLINE_ASSIGN_PASS_RE, '$1=[redacted]')
    .replace(INLINE_FLAG_TOKEN_RE, FLAG_REDACTED)
    .replace(INLINE_FLAG_SECRET_RE, FLAG_REDACTED)
    .replace(
      INLINE_FLAG_USER_QUOTED_RE,
      (m, prefix: string, sp: string, dq: string | undefined, sq: string | undefined) =>
        sp === '' || (dq ?? sq ?? '').includes(':') ? `${prefix}${sp}[redacted]` : m,
    )
    .replace(INLINE_FLAG_USER_BARE_RE, FLAG_REDACTED)
    .replace(SSHPASS_RE, FLAG_REDACTED)

  return MYSQL_CMD_RE.test(step2) ? step2.replace(MYSQL_PASS_FLAG_RE, FLAG_REDACTED) : step2
}
