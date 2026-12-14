// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Session-scoped command prefix approvals for `local_exec`: lets a person approve a
// safe, narrow prefix like `git pull` once in a session without switching to Full Access.

import { z } from 'zod'

const MAX_PREFIX_TOKENS = 6
const MAX_TOKEN_CHARS = 64

export const LOCAL_EXEC_APPROVAL_FIELDS = {
  justification: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .optional()
    .describe('Short plain-language reason shown to the user if this command needs approval.'),
  prefix_rule: z
    .array(z.string().trim().min(1).max(MAX_TOKEN_CHARS))
    .min(1)
    .max(MAX_PREFIX_TOKENS)
    .optional()
    .describe(
      'Optional reusable command prefix for session-scoped approval (e.g. ["git", "pull"]). Simple commands without shell chaining or redirection only.',
    ),
}
const MAX_GRANTS = 500
const GRANT_TTL_MS = 6 * 60 * 60 * 1000

// Any shell chaining, redirection, subshell, backgrounding or newline disqualifies a
// command from prefix approval so `git pull && rm -rf /` can never match `["git", "pull"]`.
const SHELL_META = /[;|&`<>()\n\r]/u
const SUBSTITUTION = /\$\(|\$\{/u

// Shells, privilege escalators and meta-executors are never allowed as the first token of
// a reusable prefix rule.
const FORBIDDEN_FIRST_TOKENS: ReadonlySet<string> = new Set([
  'sh',
  'bash',
  'zsh',
  'fish',
  'dash',
  'ksh',
  'csh',
  'tcsh',
  'pwsh',
  'powershell',
  'cmd',
  'cmd.exe',
  'sudo',
  'su',
  'doas',
  'env',
  'eval',
  'exec',
  'xargs',
  'nohup',
  'osascript',
])

// Generic interpreters or destructive utilities cannot be approved as a bare 1-token prefix
// (e.g. `["rm"]` or `["node"]`), though a narrower multi-token prefix may still be valid.
const FORBIDDEN_SOLO_TOKENS: ReadonlySet<string> = new Set([
  'rm',
  'rmdir',
  'dd',
  'mkfs',
  'chmod',
  'chown',
  'kill',
  'killall',
  'pkill',
  'curl',
  'wget',
  'python',
  'python3',
  'node',
  'bun',
  'deno',
  'ruby',
  'perl',
  'php',
  'ssh',
  'scp',
  'rsync',
  'docker',
  'kubectl',
  'aws',
  'gcloud',
  'az',
  'terraform',
  'git',
])

/**
 * Splits a simple command into tokens, or returns null when it contains shell control
 * syntax, redirection, command substitution, or unbalanced quotes.
 */
export function parseSimpleCommandTokens(command: string): string[] | null {
  const trimmed = command.trim()

  if (!trimmed || SHELL_META.test(trimmed) || SUBSTITUTION.test(trimmed)) return null
  const tokens: string[] = []
  let current = ''
  let quote: "'" | '"' | null = null
  let escaped = false
  let inToken = false

  for (const ch of trimmed) {
    if (escaped) {
      current += ch
      escaped = false
      inToken = true
      continue
    }
    if (ch === '\\' && quote !== "'") {
      escaped = true
      inToken = true
      continue
    }
    if (quote) {
      if (ch === quote) quote = null
      else current += ch
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      inToken = true
      continue
    }
    if (/\s/u.test(ch)) {
      if (inToken) {
        tokens.push(current)
        current = ''
        inToken = false
      }
      continue
    }
    current += ch
    inToken = true
  }
  if (escaped || quote !== null) return null
  if (inToken) tokens.push(current)

  return tokens.length ? tokens : null
}

function normalizedBaseCommand(token: string): string {
  const slash = Math.max(token.lastIndexOf('/'), token.lastIndexOf('\\'))

  return (slash >= 0 ? token.slice(slash + 1) : token).toLowerCase()
}

/**
 * Validates a proposed `prefix_rule` against `command`. Returns the normalized prefix
 * tokens when safe and matching, or null when the rule is unsafe or does not match.
 */
export function validatePrefixRule(
  command: string,
  rawPrefix: readonly string[] | undefined,
): string[] | null {
  if (!Array.isArray(rawPrefix) || rawPrefix.length === 0 || rawPrefix.length > MAX_PREFIX_TOKENS) {
    return null
  }
  const prefix: string[] = []

  for (const item of rawPrefix) {
    if (typeof item !== 'string') return null
    const token = item.trim()

    if (
      !token ||
      token.length > MAX_TOKEN_CHARS ||
      /\s/u.test(token) ||
      SHELL_META.test(token) ||
      SUBSTITUTION.test(token)
    ) {
      return null
    }
    prefix.push(token)
  }
  const head = prefix[0]

  if (!head) return null
  const first = normalizedBaseCommand(head)

  if (FORBIDDEN_FIRST_TOKENS.has(first)) return null
  if (prefix.length === 1 && FORBIDDEN_SOLO_TOKENS.has(first)) return null

  const commandTokens = parseSimpleCommandTokens(command)

  if (!commandTokens || commandTokens.length < prefix.length) return null
  for (let i = 0; i < prefix.length; i++) {
    if (commandTokens[i] !== prefix[i]) return null
  }

  return prefix
}

export function formatPrefixRule(prefix: readonly string[]): string {
  return prefix.join(' ')
}

export type PrefixGrantScope = {
  sessionId: string
  userId: string
  deviceId: string
}

type PrefixEntry = {
  prefix: readonly string[]
  expiresAt: number
}

const grants = new Map<string, PrefixEntry[]>()

function scopeKey(scope: PrefixGrantScope): string {
  return `${scope.sessionId}:${scope.userId}:${scope.deviceId}`
}

function pruneScope(key: string, now: number): PrefixEntry[] {
  const entries = grants.get(key)

  if (!entries) return []
  const live = entries.filter((entry) => entry.expiresAt > now)

  if (live.length === 0) {
    grants.delete(key)

    return []
  }
  if (live.length !== entries.length) grants.set(key, live)

  return live
}

/** Records a session+actor+device-scoped reusable command prefix approval. */
export function grantCommandPrefix(
  scope: PrefixGrantScope,
  prefix: readonly string[],
  now = Date.now(),
): void {
  if (!prefix.length) return
  const key = scopeKey(scope)
  const live = pruneScope(key, now)
  const serialized = JSON.stringify(prefix)
  const next = live.filter((entry) => JSON.stringify(entry.prefix) !== serialized)

  next.push({ prefix: [...prefix], expiresAt: now + GRANT_TTL_MS })
  grants.set(key, next)
  for (const oldest of grants.keys()) {
    if (grants.size <= MAX_GRANTS) break
    grants.delete(oldest)
  }
}

/** Whether `command` matches an active prefix approval for this session, actor, and device. */
export function hasApprovedCommandPrefix(
  scope: PrefixGrantScope,
  command: string,
  now = Date.now(),
): boolean {
  const tokens = parseSimpleCommandTokens(command)

  if (!tokens) return false
  const live = pruneScope(scopeKey(scope), now)

  return live.some(
    ({ prefix }) =>
      tokens.length >= prefix.length && prefix.every((token, index) => tokens[index] === token),
  )
}

export function clearApprovedCommandPrefixes(): void {
  grants.clear()
}
