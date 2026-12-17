// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

const SENSITIVE_INPUT_TYPES = new Set(['password', 'hidden'])
const SENSITIVE_AUTOCOMPLETE = new Set([
  'current-password',
  'new-password',
  'one-time-code',
  'cc-number',
  'cc-csc',
  'cc-exp',
  'cc-exp-month',
  'cc-exp-year',
  'cc-name',
])
const SENSITIVE_NAME_RE =
  /(pass(word|wd|phrase)?|pwd|secret|token|api[-_]?key|otp|totp|2fa|mfa|cvv|cvc|csc|card[-_]?num|credit[-_]?card|ssn|cpf|cnpj|pin\b|auth[-_]?code)/i

const SECRET_JSON_KEY_RE =
  /("(?:password|passwd|secret|token|access_token|refresh_token|id_token|api_?key|authorization|cookie|set-cookie|client_secret|private_key|cvv|cvc)"\s*:\s*)"([^"\\]*(?:\\.[^"\\]*)*)"/gi
const BEARER_RE = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi

export type FieldDescriptor = {
  tag?: string
  type?: string
  autocomplete?: string
  name?: string
  id?: string
  ariaLabel?: string
  placeholder?: string
}

/** Returns true when a form field may contain credentials, payment, or 2FA secrets. */
export function isSensitiveField(field: FieldDescriptor): boolean {
  const tag = (field.tag ?? '').toLowerCase()
  const type = (field.type ?? '').toLowerCase()

  if (SENSITIVE_INPUT_TYPES.has(type)) return true
  const auto = (field.autocomplete ?? '').toLowerCase().trim()

  if (auto && auto.split(/\s+/).some((token) => SENSITIVE_AUTOCOMPLETE.has(token))) return true
  const combined = [field.name, field.id, field.ariaLabel, field.placeholder]
    .filter(Boolean)
    .join(' ')

  if (combined && SENSITIVE_NAME_RE.test(combined)) return true
  if (tag === 'input' && type === 'tel' && /otp|code|pin|sms|2fa/i.test(combined)) return true

  return false
}

/** Redacts `value="..."` attributes on input/textarea snippets before leaving the page. */
export function sanitizeOuterHtmlSnippet(html: string, maxLen = 1200): string {
  const redacted = html
    .replace(/\bvalue\s*=\s*"[^"]*"/gi, 'value="[REDACTED]"')
    .replace(/\bvalue\s*=\s*'[^']*'/gi, "value='[REDACTED]'")
    .trim()

  return redacted.length > maxLen ? `${redacted.slice(0, maxLen)}…` : redacted
}

/** Masks credentials and bearer tokens inside captured DevTools response bodies or logs. */
export function redactSecretsInText(input: string, maxLen = 12_000): string {
  const masked = input
    .replace(SECRET_JSON_KEY_RE, '$1"[REDACTED]"')
    .replace(BEARER_RE, '$1[REDACTED]')

  return masked.length > maxLen ? `${masked.slice(0, maxLen)}…` : masked
}

const SENSITIVE_HEADER_RE =
  /^(authorization|cookie|set-cookie|x-api-key|x-auth-token|proxy-authorization)$/i

export function sanitizeHeaders(
  headers: Record<string, string> | undefined,
): Record<string, string> {
  if (!headers) return {}
  const out: Record<string, string> = {}

  for (const [k, v] of Object.entries(headers)) {
    out[k] = SENSITIVE_HEADER_RE.test(k) ? '[REDACTED]' : String(v).slice(0, 400)
  }

  return out
}
