// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Batch detection for pasted secrets on this computer only: detected values stay in
// memory until the person saves them to the Vault, pastes one as text, or discards them.
import { SECRET_NAME } from '../../components/agent/panel/secretCardModel.ts'

import { detectSecret } from './detectSecret.ts'

export type DetectedPastedSecret = {
  /** The secret value without any `NAME=` or `export NAME=` wrapper. */
  readonly value: string
  /** The assignment's name, or a suggested name inferred from the key shape. */
  readonly name: string
  /** The original pasted line, kept only for an explicit "Paste as text" choice. */
  readonly text: string
}

export type PastedSecretBatch = {
  readonly secrets: DetectedPastedSecret[]
  readonly remainingText: string
}

export type PastedSecretItem = DetectedPastedSecret & { readonly id: number }

export type SecretDuplicateKind = 'vault' | 'batch'

type PastedKeyShape = {
  readonly name: string
  /** Group 1 is the documented prefix; group 2, if any, is the random part. */
  readonly pattern: RegExp
  /** Random-part alphabet check so camelCase names and slugs do not match. */
  readonly body: 'alnum' | 'letters' | null
}

// Documented whole-token key shapes (including T3 Code's MIT-licensed patterns).
const PASTED_KEY_SHAPES: readonly PastedKeyShape[] = [
  { name: 'OPENROUTER_API_KEY', pattern: /^(sk-or-v1-)[0-9a-f]{64}$/, body: null },
  {
    name: 'ANTHROPIC_API_KEY',
    pattern: /^(sk-ant-(?:api03|admin01)-)([A-Za-z0-9_-]{93})AA$/,
    body: 'alnum',
  },
  {
    name: 'CLAUDE_CODE_OAUTH_TOKEN',
    pattern: /^(sk-ant-oat01-)[A-Za-z0-9_-]{80,120}$/,
    body: 'alnum',
  },
  {
    name: 'OPENAI_API_KEY',
    pattern:
      /^(sk-(?:proj|svcacct|admin)-)(?:[A-Za-z0-9_-]{74}|[A-Za-z0-9_-]{58})T3BlbkFJ(?:[A-Za-z0-9_-]{74}|[A-Za-z0-9_-]{58})$/,
    body: 'alnum',
  },
  {
    name: 'OPENAI_API_KEY',
    pattern: /^(sk-)[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}$/,
    body: 'alnum',
  },
  { name: 'GITHUB_TOKEN', pattern: /^(gh[pousr]_)[A-Za-z0-9]{36}$/, body: 'alnum' },
  {
    name: 'GITHUB_TOKEN',
    pattern: /^(github_pat_)[A-Za-z0-9]{22}_[A-Za-z0-9]{59}$/,
    body: 'alnum',
  },
  { name: 'GOOGLE_API_KEY', pattern: /^(AIza)[0-9A-Za-z_-]{35}$/, body: 'alnum' },
  { name: 'GROQ_API_KEY', pattern: /^(gsk_)[A-Za-z0-9]{52}$/, body: 'alnum' },
  { name: 'XAI_API_KEY', pattern: /^(xai-)[A-Za-z0-9]{80}$/, body: 'alnum' },
  { name: 'HF_TOKEN', pattern: /^(hf_)[A-Za-z]{34}$/, body: 'letters' },
  { name: 'PERPLEXITY_API_KEY', pattern: /^(pplx-)[A-Za-z0-9]{48}$/, body: 'alnum' },
  { name: 'REPLICATE_API_TOKEN', pattern: /^(r8_)[A-Za-z0-9]{37}$/, body: 'alnum' },
  {
    name: 'STRIPE_SECRET_KEY',
    pattern: /^((?:sk|rk)_(?:live|test)_)[A-Za-z0-9]{24,247}$/,
    body: 'alnum',
  },
  { name: 'NPM_TOKEN', pattern: /^(npm_)[A-Za-z0-9]{36}$/, body: 'alnum' },
  { name: 'LINEAR_API_KEY', pattern: /^(lin_api_)[A-Za-z0-9]{40}$/, body: 'alnum' },
  {
    name: 'SENDGRID_API_KEY',
    pattern: /^(SG\.)[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/,
    body: 'alnum',
  },
  {
    name: 'SLACK_TOKEN',
    pattern: /^(xox[bp]-)\d{6,}-\d{6,}(?:-\d{6,})?-[A-Za-z0-9]{24,64}$/,
    body: null,
  },
]

// Variables with these prefixes are shipped to the browser by build tools.
const PUBLIC_ENV_PREFIXES = [
  'NEXT_PUBLIC_',
  'NUXT_PUBLIC_',
  'EXPO_PUBLIC_',
  'PUBLIC_',
  'VITE_',
  'REACT_APP_',
  'VUE_APP_',
  'GATSBY_',
  'STORYBOOK_',
]

const PEM_PRIVATE_KEY_GLOBAL =
  /-----BEGIN [A-Z0-9 ]{0,32}PRIVATE KEY(?: BLOCK)?-----[\s\S]{1,16384}?-----END [A-Z0-9 ]{0,32}PRIVATE KEY(?: BLOCK)?-----/g

const PASTED_ASSIGNMENT =
  /^(?:export\s+)?([A-Za-z_]\w{0,63})\s*=\s*(["']?)([^\s"'#]+)\2(?:\s+#.*)?$/

const SECRET_ENV_SUFFIXES = [
  'SECRET',
  'PASSWORD',
  'PASSWD',
  'PWD',
  'TOKEN',
  'API_KEY',
  'PRIVATE_KEY',
  'ACCESS_KEY',
  'AUTH_KEY',
  'SIGNING_KEY',
  'ENCRYPTION_KEY',
  'MASTER_KEY',
]

function isSecretEnvName(name: string): boolean {
  const upper = name.toUpperCase()

  return SECRET_ENV_SUFFIXES.some((suffix) => upper === suffix || upper.endsWith(`_${suffix}`))
}

const CREDENTIAL_URL = /^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]*:[^/\s@]+@[^\s]+$/i

const PLACEHOLDER_EXACT = new Set([
  'changeme',
  'change_me',
  'change-me',
  'placeholder',
  'example',
  'replace_me',
  'replace-me',
  'replaceme',
  'todo',
  'fixme',
  'dummy',
  'sample',
  'true',
  'false',
  'null',
  'undefined',
  'none',
])

const PLACEHOLDER_SUBSTRINGS = [
  'your-',
  'your_',
  'goes-here',
  'goes_here',
  'replace-me',
  'example-key',
]

function isPlaceholderValue(value: string): boolean {
  const lower = value.toLowerCase()

  if (PLACEHOLDER_EXACT.has(lower)) return true
  if (PLACEHOLDER_SUBSTRINGS.some((part) => lower.includes(part))) return true
  if (/^(?:<[^>]+>|\$\{[^}]+\}|x{4,}|\*{4,})$/.test(lower)) return true

  return false
}

function looksRandom(body: string, alphabet: 'alnum' | 'letters'): boolean {
  return /[a-z]/.test(body) && /[A-Z]{2}/.test(body) && (alphabet === 'letters' || /\d/.test(body))
}

function matchDocumentedKey(value: string): string | null {
  for (const shape of PASTED_KEY_SHAPES) {
    const match = shape.pattern.exec(value)

    if (match === null) continue
    const prefix = match[1] ?? ''
    const body = match[2] ?? value.slice(prefix.length)

    if (shape.body !== null && !looksRandom(body, shape.body)) return null

    return shape.name
  }

  return null
}

function isPublicEnvName(name: string): boolean {
  const upper = name.toUpperCase()

  return PUBLIC_ENV_PREFIXES.some((prefix) => upper.startsWith(prefix))
}

function matchValueAsSecret(value: string): string | null {
  if (isPlaceholderValue(value)) return null
  const documented = matchDocumentedKey(value)

  if (documented) return documented
  if (CREDENTIAL_URL.test(value)) return 'DATABASE_URL'
  // Reuse MEP-528 shapes only when the entire token is the secret (avoids prose/URL matches).
  const fallback = detectSecret(value)

  if (fallback && fallback.value === value) return fallback.suggestedName

  return null
}

/** True when `name` is a valid Vault item name and does not look like a secret itself. */
export function isValidSecretName(name: string): boolean {
  return SECRET_NAME.test(name) && matchValueAsSecret(name) === null
}

/** Detects a single `NAME=value`, `export NAME=value`, or bare key on one line. */
export function detectPastedSecretLine(line: string): DetectedPastedSecret | null {
  const trimmed = line.trim()

  if (trimmed.length === 0 || trimmed.length > 512) return null
  const assignment = PASTED_ASSIGNMENT.exec(trimmed)

  if (assignment) {
    const assignedName = assignment[1]

    if (isPublicEnvName(assignedName)) return null
    const value = assignment[3]
    const matched = matchValueAsSecret(value)

    if (matched) return { value, name: assignedName, text: line }
    if (isSecretEnvName(assignedName) && value.length >= 6 && !isPlaceholderValue(value)) {
      return { value, name: assignedName, text: line }
    }

    return null
  }
  const matched = matchValueAsSecret(trimmed)

  if (!matched) return null

  return { value: trimmed, name: matched, text: line }
}

/**
 * Separates secret lines (single key, multiple keys, PEM blocks, or `.env` blocks) from plain text.
 * Returns null when nothing secret-like is found.
 */
export function detectPastedSecrets(text: string): PastedSecretBatch | null {
  const secrets: DetectedPastedSecret[] = []
  // Extract full multiline PEM private keys before line-by-line scanning.
  const withoutPem = text.replace(PEM_PRIVATE_KEY_GLOBAL, (pem) => {
    secrets.push({ value: pem, name: 'PRIVATE_KEY', text: pem })

    return ''
  })
  const parts = withoutPem.split(/(\r\n?|\n)/)
  let remaining = ''

  for (let i = 0; i < parts.length; i += 2) {
    const line = parts[i] ?? ''
    const ending = parts[i + 1] ?? ''
    const secret = detectPastedSecretLine(line)

    if (!secret) remaining += line + ending
    else secrets.push(secret)
  }

  if (secrets.length === 0) return null

  return {
    secrets,
    remainingText: remaining.trim() ? remaining : '',
  }
}

/** Flags each chip whose name collides with the Vault or another chip in the same batch. */
export function findDuplicateSecrets(
  items: readonly Pick<PastedSecretItem, 'id' | 'name'>[],
  vaultNames: ReadonlySet<string>,
): Map<number, SecretDuplicateKind> {
  const counts = new Map<string, number>()

  for (const item of items) counts.set(item.name, (counts.get(item.name) ?? 0) + 1)
  const duplicates = new Map<number, SecretDuplicateKind>()

  for (const item of items) {
    if (vaultNames.has(item.name)) duplicates.set(item.id, 'vault')
    else if ((counts.get(item.name) ?? 0) > 1) duplicates.set(item.id, 'batch')
  }

  return duplicates
}

/** Masks a secret value for display inside the chip popover. */
export function maskSecretValue(value: string): string {
  return value.length > 8 ? `•••• •••• ${value.slice(-4)}` : '••••••••'
}
