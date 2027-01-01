// What never leaves the app or the server in an error report, telemetry event or support text:
// the person's name inside home-folder paths, e-mail addresses, sign-ins inside links, sensitive link parameters,
// Authorization and cookie headers, and well-known key shapes. Pure TypeScript with no Node or
// browser API, so the Desktop (main and window) and the server run the very same rules.
//
// Bias: over-redact. A lost word costs a little readability; a leaked credential cannot be
// taken back. Every pattern is bounded so a long hostile input stays linear.

export const REDACTED = '[•••]'
export const HOME_USER = REDACTED
export const TOO_DEEP = '[too deep]'
export const CIRCULAR = '[circular]'

/** How many levels of objects `redactDeep` walks before it replaces the rest. */
export const MAX_DEPTH = 8

// A folder name ends at a separator or a character no path name holds. A name with spaces
// ("Maria Clara") only counts as one when a separator follows it, so a sentence after a bare
// home path is not swallowed whole.
const NAME_CHAR = String.raw`[^\s/\\"'<>|:*?]`
const NAME = String.raw`(?:${NAME_CHAR}{1,128}(?: ${NAME_CHAR}{1,128}){1,4}(?=[/\\])|${NAME_CHAR}{1,128})`

const UNIX_HOME = new RegExp(
  String.raw`(?<![\w.-])((?:/mnt/[a-z])?/Users/|(?:/var)?/home/)${NAME}`,
  'gi',
)
const WINDOWS_HOME = new RegExp(
  String.raw`\b([a-z]:(?:\\+|/)(?:Users|Documents and Settings)(?:\\+|/))${NAME}`,
  'gi',
)

const PRIVATE_KEY =
  /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----[A-Za-z0-9+/=\s\\]{0,65536}(?:-----END [A-Z0-9 ]{0,40}PRIVATE KEY-----)?/g

const HEADER =
  /\b((?:proxy-)?authorization|set-cookie|cookie|x-api-key|api-key|x-auth-token)(\\?["']?[ \t]{0,8}[:=][ \t]{0,8}\\?["']?)[^\r\n"'\\]{1,8192}/gi

const BEARER = /\b(Bearer)\s{1,8}[A-Za-z0-9._~+/=-]{8,4096}/gi

const URL_USERINFO = /\b([a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/?#@"'<>\\]{1,512}@/gi

// An address: a local part, @, and two or more labels ending in a letters-only top level, so
// package versions (react@18.2.0) and decorators stay.
const EMAIL =
  /(?<![\w.%+-])[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}\.){1,8}[A-Za-z]{2,24}(?![\w-])/g

const SENSITIVE_WORD = String.raw`(?:token|key|secret|passw(?:or)?d|pwd|pass|code|signature|sig|auth|credential|session|jwt|otp)`
const QUERY_PARAM = new RegExp(
  String.raw`([?&#;][\w.-]{0,40}?${SENSITIVE_WORD}[\w.-]{0,40}=)[^&#\s"'<>\\]{1,8192}`,
  'gi',
)

const ASSIGNMENT_WORD = String.raw`(?:passw(?:or)?d|passphrase|pwd|secret|token(?!s)|api[_-]?key|access[_-]?key|private[_-]?key|credential(?!s))`
const ASSIGNMENT = new RegExp(
  String.raw`\b([\w.-]{0,40}?${ASSIGNMENT_WORD}[\w-]{0,20}\\?["']?[ \t]{0,8}[:=][ \t]{0,8}\\?["']?)(?!\[•••\])[^\s"'&,;}\\]{1,8192}`,
  'gi',
)

const KEY_SHAPES: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{20,512}/g,
  /\b(?:gh[pousr]_[A-Za-z0-9]{30,255}|github_pat_[A-Za-z0-9_]{22,255})/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bxox[abposr]-[A-Za-z0-9-]{10,255}/g,
  /\bAIza[A-Za-z0-9_-]{35}/g,
  /\bglpat-[A-Za-z0-9_-]{20,255}/g,
  /\bshp(?:at|ca|pa|ss)_[A-Fa-f0-9]{32}\b/g,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,255}/g,
  /\bwhsec_[A-Za-z0-9]{20,255}/g,
  /\bnpm_[A-Za-z0-9]{36}\b/g,
  /\bhf_[A-Za-z0-9]{30,64}\b/g,
  /\bphx_[A-Za-z0-9]{30,64}\b/g,
  /\beyJ[A-Za-z0-9_-]{5,4096}\.[A-Za-z0-9_-]{5,8192}\.[A-Za-z0-9_-]{5,4096}/g,
]

/** Detect credential-shaped content without altering files or treating plain email as a key. */
export function containsCredential(text: string): boolean {
  return [PRIVATE_KEY, HEADER, BEARER, URL_USERINFO, QUERY_PARAM, ASSIGNMENT, ...KEY_SHAPES].some(
    (pattern) => {
      pattern.lastIndex = 0
      const found = pattern.test(text)

      pattern.lastIndex = 0

      return found
    },
  )
}

/** The text with personal folder names, e-mail addresses, sign-ins, sensitive parameters, headers and keys hidden. */
export function redactText(text: string): string {
  let out = text
    .replace(PRIVATE_KEY, REDACTED)
    .replace(HEADER, `$1$2${REDACTED}`)
    .replace(BEARER, `$1 ${REDACTED}`)
    .replace(URL_USERINFO, `$1${REDACTED}@`)
    .replace(EMAIL, REDACTED)
    .replace(QUERY_PARAM, `$1${REDACTED}`)
    .replace(ASSIGNMENT, `$1${REDACTED}`)

  for (const shape of KEY_SHAPES) out = out.replace(shape, REDACTED)

  return out.replace(UNIX_HOME, `$1${HOME_USER}`).replace(WINDOWS_HOME, `$1${HOME_USER}`)
}

const SECRET_KEY =
  /authorization|cookie|passw(?:or)?d|passphrase|secret|token(?!s)|api[-_]?key|access[-_]?key|private[-_]?key|credential|signature/i

function hideUnderSecretKey(key: string, value: unknown): boolean {
  return (
    SECRET_KEY.test(key) &&
    (typeof value === 'string' || typeof value === 'object') &&
    value !== null
  )
}

function walk(value: unknown, depth: number, path: WeakSet<object>): unknown {
  if (typeof value === 'string') return redactText(value)
  if (typeof value !== 'object' || value === null) return value
  if (value instanceof Date) return value
  if (path.has(value)) return CIRCULAR
  if (depth >= MAX_DEPTH) return TOO_DEEP

  path.add(value)
  try {
    return walkObject(value, depth + 1, path)
  } finally {
    path.delete(value)
  }
}

function walkEntries(entries: Iterable<[string, unknown]>, depth: number, path: WeakSet<object>) {
  const out: Record<string, unknown> = {}

  for (const [key, child] of entries) {
    out[redactText(key)] = hideUnderSecretKey(key, child) ? REDACTED : walk(child, depth, path)
  }

  return out
}

function walkObject(value: object, depth: number, path: WeakSet<object>): unknown {
  if (Array.isArray(value)) return value.map((item) => walk(item, depth, path))
  if (value instanceof Map) {
    return new Map([...value].map(([k, v]) => [walk(k, depth, path), walk(v, depth, path)]))
  }
  if (value instanceof Set) return new Set([...value].map((item) => walk(item, depth, path)))
  if (value instanceof Error) {
    const copy = new Error(redactText(value.message))

    copy.name = redactText(value.name)
    copy.stack = typeof value.stack === 'string' ? redactText(value.stack) : undefined
    if (value.cause !== undefined) copy.cause = walk(value.cause, depth, path)
    Object.assign(copy, walkEntries(Object.entries(value), depth, path))

    return copy
  }

  return walkEntries(Object.entries(value), depth, path)
}

/**
 * A cleaned copy of `value`: every string through `redactText`, every value under a
 * secret-looking key hidden whole (numbers and booleans stay, so counts survive), Errors kept
 * as Errors. Stops at `MAX_DEPTH` and at cycles; the original is never changed.
 */
export function redactDeep<T>(value: T): T {
  return walk(value, 0, new WeakSet()) as T
}
