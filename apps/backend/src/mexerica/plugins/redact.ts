// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// Text from another service is data. Before any limit, drop control and direction characters,
// the call's own credential and anything shaped like a secret.
// eslint-disable-next-line no-control-regex
const CONTROL =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu
export const REMOVED = '[segredo removido]'
const whole = (pattern: RegExp): [RegExp, string] => [pattern, REMOVED]
const SECRETS: [RegExp, string][] = [
  whole(/-----BEGIN [A-Z0-9 ]*KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*KEY-----|$)/g),
  whole(/\bgh[opusr]_[A-Za-z0-9]{16,}/g),
  whole(/\bgithub_pat_\w{20,}/g),
  whole(/\bsk-(?:ant-)?[\w-]{16,}/g),
  whole(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g),
  whole(/\bxox[abposr]-[A-Za-z0-9-]{10,}/g),
  whole(/\bAIza[\w-]{30,}/g),
  whole(/\bglpat-[\w-]{20,}/g),
  whole(/\bnpm_[A-Za-z0-9]{30,}/g),
  whole(/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g),
  [/\bBearer\s+[\w.~+/=-]{8,}/gi, `Bearer ${REMOVED}`],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi, `$1${REMOVED}@`],
  [
    /(["']?[\w.-]*(?:api[_-]?key|secret|token|password|passwd|pwd|credential|private[_-]?key|access[_-]?key)[\w.-]*["']?\s*[:=]\s*)(["']?)[^\s"',;]+\2/gi,
    `$1$2${REMOVED}$2`,
  ],
]

export function redact(value: string, token: string): string {
  let text = value.replace(CONTROL, '')

  if (token) text = text.split(token).join(REMOVED)
  for (const [pattern, replacement] of SECRETS) text = text.replace(pattern, replacement)

  return text
}

/** One line, cut at `max` characters after redaction. */
export function line(value: string, token: string, max: number): string {
  return redact(value, token).replace(/\s+/g, ' ').trim().slice(0, max)
}

/** Paragraphs kept, cut at `max` characters after redaction. */
export function block(value: string, token: string, max: number): string {
  return redact(value, token).trim().slice(0, max)
}
