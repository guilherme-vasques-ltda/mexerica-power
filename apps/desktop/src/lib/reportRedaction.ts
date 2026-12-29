// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Redaction for anything that leaves the app as telemetry. Error text often
// echoes backend payloads, and this tool handles tokens, kubeconfigs, and pod
// logs — strip likely-sensitive substrings and cap the length before reporting.
// Telemetry needs the failure shape, not the full payload.
//
// Lives apart from `analytics.ts` so it can be tested without pulling in
// posthog-js and `import.meta.env`. Under-redacting is a privacy bug, so the
// patterns are exercised directly in reportRedaction.test.ts.

import { sourceText } from '../i18n/index.ts'

/** Upper bound on reported text, applied after redaction. */
export const MAX_REPORT_TEXT_LENGTH = 500

// `sonarjs/super-linear-regex` wants every quantifier bounded, so the email
// pattern spells out the protocol maxima rather than convenience numbers — a
// bound below the real maximum would match an address only partially and leave
// the tail (i.e. the domain) in the report.
//   - local part: RFC 5321 §4.5.3.1.1 caps it at 64 octets.
//   - each label: RFC 1035 §2.3.4 caps it at 63 octets.
//   - label count: a 253-octet name built from 1-octet labels holds at most
//     127 of them, so 1 leading label + up to 127 more covers every legal name.
const EMAIL = /[A-Z0-9._%+-]{1,64}@[A-Z0-9-]{1,63}(?:\.[A-Z0-9-]{1,63}){1,127}/gi

const AFTER_ESCAPE = String.raw`(?<=\\[nrt]|\[[\d;]{0,16}m)`
const atStart = (rule: RegExp) =>
  new RegExp(String.raw`(?:\b|${AFTER_ESCAPE})${rule.source}`, rule.flags)

const PRIVATE_KEY = /-----BEGIN [A-Z ]{0,32}PRIVATE KEY-----[\s\S]{0,65536}/g
const CONNECTION_CREDENTIALS = atStart(
  /([a-z][a-z0-9+.-]{1,31}:\/\/)[^/\s:@]{1,256}:[^@\s/]{1,512}@/gi,
)
// Any number of backslashes may precede a quote, as in JSON encoded again.
const SECRET_FIELD_PREFIX = atStart(/([a-z][a-z0-9_-]{0,63})((?:\\*["'])?\s*[:=]\s*)/gi)
const OPENING_QUOTE = /\\*["']/y
const SECRET_FIELDS = new Set([
  'access_token',
  'api_key',
  'apikey',
  'aws_secret_access_key',
  'aws_session_token',
  'client_secret',
  'passphrase',
  'passwd',
  'password',
  'private_key',
  'refresh_token',
  'secret_key',
  'secretaccesskey',
  'sessiontoken',
  'token',
])

// Where the value that `opening` starts at `start` ends: after its closing quote,
// or else at the end of the line.
function scanQuoted(value: string, start: number, opening: string) {
  const quote = opening.at(-1)
  const depth = opening.length - 1
  let backslashes = 0
  let end = start + opening.length

  while (end < value.length && value[end] !== '\n' && value[end] !== '\r') {
    const character = value[end]

    end += 1
    // The closing quote has as many backslashes as the opening one, after
    // any literal backslashes that end the value.
    if (character === quote && backslashes % (2 * (depth + 1)) === depth) {
      return { end, closed: true }
    }
    // With fewer backslashes than the opening one, the quote ends the string
    // around the value, so the value was cut off before it.
    if (character === quote && backslashes < depth) {
      return { end: end - 1 - backslashes, closed: false }
    }
    backslashes = character === '\\' ? backslashes + 1 : 0
  }

  return { end, closed: false }
}

function unquotedEnd(value: string, start: number) {
  let end = start

  while (end < value.length && !/[\s"',;&}\]]/.test(value[end])) end += 1

  return end
}

// In `\ntoken=` the `n` reads as the first letter of the field's name.
function isSecretField(field: string, before: string | undefined) {
  const name = field.toLowerCase().replaceAll('-', '_')
  const escaped = before === '\\' && /^[nrt]/.test(name)

  return SECRET_FIELDS.has(name) || (escaped && SECRET_FIELDS.has(name.slice(1)))
}

function redactSecretAssignments(value: string): string {
  let output = ''
  let copiedUntil = 0

  for (const match of value.matchAll(SECRET_FIELD_PREFIX)) {
    if (!isSecretField(match[1], value[match.index - 1])) continue

    const valueStart = match.index + match[0].length

    OPENING_QUOTE.lastIndex = valueStart
    const opening = OPENING_QUOTE.exec(value)?.[0]
    let valueEnd: number
    let replacement = '[redacted]'

    if (opening) {
      const quoted = scanQuoted(value, valueStart, opening)

      valueEnd = quoted.end
      replacement = `${opening}[redacted]${quoted.closed ? opening : ''}`
    } else {
      // An unquoted value stops at a quote or a space, so inside hidden text it adds
      // nothing, and reading it again would take quadratic time.
      if (valueStart < copiedUntil) continue
      valueEnd = unquotedEnd(value, valueStart)
      if (valueEnd === valueStart) continue
    }

    // An assignment that starts inside what is already hidden can reach past it.
    if (valueEnd <= copiedUntil) continue
    if (valueStart >= copiedUntil) output += value.slice(copiedUntil, valueStart) + replacement
    copiedUntil = valueEnd
  }

  return output + value.slice(copiedUntil)
}

const ARN = atStart(
  /arn:aws[a-z-]{0,16}:[a-z0-9-]{1,32}:[a-z0-9-]{0,32}:\d{0,12}:[^\s"',;)]{1,256}/g,
)
const ACCOUNT_ID = /(?<![\d-])\d{12}(?![\d-])/g
const UUID = atStart(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi)
const OBJECT_ID = atStart(/[0-9a-f]{24}\b/gi)
const QUOTED_PATH = /(["'])(?:\/|[a-z]:\\)[^"'\n]{1,512}\1/giu
// A file or folder name, and a user's folder name, which may hold spaces.
const SEGMENT = String.raw`[\p{L}\p{N}_.@+~-]{1,64}`
const USER_NAME = `${SEGMENT}(?: ${SEGMENT}){0,2}`
const HOME_PATH = new RegExp(
  String.raw`(?:(?<![\p{L}\p{N}_.:/-])|${AFTER_ESCAPE})(?:\/(?:Users|home)\/|[a-z]:\\{1,32}Users\\{1,32})${USER_NAME}[/\\][^\s"']{0,512}`,
  'giu',
)
const UNIX_PATH =
  /(?:(?<![\p{L}\p{N}_.:/-])|(?<=\\[nrt]|\[[\d;]{0,16}m))(?:\/[\p{L}\p{N}_.@+~-]{1,128}){2,32}/gu
const FILE_URL = new RegExp(
  String.raw`(?:\b|${AFTER_ESCAPE})file:\/\/(?:\/(?:[a-z]:\/)?(?:Users|home)\/${USER_NAME}(?=\/))?[^\s"'<>]{0,1024}`,
  'giu',
)
const WINDOWS_PATH = atStart(/[a-z]:\\{1,32}(?:[^\\\s"']{1,128}\\{1,32}){0,32}[^\\\s"']{1,128}/giu)

/** Text with cloud ids and local paths replaced by placeholders. */
function redactIdentifiers(value: string): string {
  return value
    .replace(ARN, '[redacted_arn]')
    .replace(FILE_URL, '[redacted_path]')
    .replace(QUOTED_PATH, '$1[redacted_path]$1')
    .replace(HOME_PATH, '[redacted_path]')
    .replace(WINDOWS_PATH, '[redacted_path]')
    .replace(UNIX_PATH, '[redacted_path]')
    .replace(UUID, '[redacted_id]')
    .replace(OBJECT_ID, '[redacted_id]')
    .replace(ACCOUNT_ID, '[redacted_id]')
}

export function sanitizeReportText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined

  // Report the English key, not the user's translation, so one failure stays
  // one group in every locale.
  const specificallyRedacted = sourceText(value)
    .replace(PRIVATE_KEY, '[redacted_private_key]')
    .replace(CONNECTION_CREDENTIALS, '$1[redacted_credentials]@')
    .replace(atStart(/Authorization\s*[:=]\s*[^\r\n,;]{1,4096}/gi), 'Authorization: [redacted]')
    .replace(atStart(/Bearer\s+[a-z0-9._~+/=-]+/gi), 'Bearer [redacted]')
    .replace(atStart(/Basic\s+[a-z0-9+/=]{8,}/gi), 'Basic [redacted]')
    .replace(atStart(/(?:AKIA|ASIA)[A-Z0-9]{16}\b/g), '[redacted_aws_access_key]')
    .replace(
      atStart(/eyJ[A-Za-z0-9_-]{5,2048}\.[A-Za-z0-9_-]{1,4096}\.[A-Za-z0-9_-]{1,4096}\b/g),
      '[redacted_jwt]',
    )
    .replace(
      atStart(/(?:sk|phc|ghp|gho|glpat|xox[a-z]|nup|nus)[-_][A-Za-z0-9_-]{8,}\b/g),
      '[redacted_key]',
    )

  return redactIdentifiers(
    redactSecretAssignments(specificallyRedacted).replace(EMAIL, '[redacted_email]'),
  ).slice(0, MAX_REPORT_TEXT_LENGTH)
}
