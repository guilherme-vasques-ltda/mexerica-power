// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { stripInvisibleChars } from '@/mexerica/invisible-chars'

// Text from another service is data. Before any limit, drop control and invisible characters,
// the call's own credential and anything shaped like a secret.
const CONTROL =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu

export const REMOVED = '[segredo removido]'
const whole = (pattern: RegExp): [RegExp, string] => [pattern, REMOVED]
const SECRETS: [RegExp, string][] = [
  whole(
    /-----BEGIN [A-Z0-9 ]*KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*KEY(?: BLOCK)?-----|$)/g,
  ),
  whole(/\bgh[opusr]_[A-Za-z0-9]{16,}/g),
  whole(/\bgithub_pat_\w{20,}/g),
  whole(/\bsk-(?:ant-)?[\w-]{16,}/g),
  whole(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g),
  whole(/\bxox[abposr]-[A-Za-z0-9-]{10,}/g),
  whole(/\bAIza[\w-]{30,}/g),
  whole(/\bglpat-[\w-]{20,}/g),
  whole(/\bnpm_[A-Za-z0-9]{30,}/g),
  whole(/\b[sr]k_(?:live|test)_\w{16,}/g),
  whole(/\bSG\.[\w-]{16,}\.[\w-]{16,}/g),
  whole(/\bhf_[A-Za-z0-9]{20,}/g),
  whole(/\bya29\.[\w-]{20,}/g),
  whole(/\bSK[0-9a-fA-F]{32}\b/g),
  whole(/https:\/\/hooks\.slack\.com\/services\/[\w/]+/g),
  whole(/https:\/\/(?:[\w-]+\.)?discord(?:app)?\.com\/api\/webhooks\/[\w/-]+/g),
  [/\bBasic\s+[A-Za-z0-9+/=]{8,}/g, `Basic ${REMOVED}`],
  whole(/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g),
  [/\bBearer\s+[\w.~+/=-]{8,}/gi, `Bearer ${REMOVED}`],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+(?::[^\s/@]+)?@/gi, `$1${REMOVED}@`],
]

// `name = value` or `"name": "value"`; the name decides.
const PAIR =
  /(["']?([\w.-]{1,80})["']?\s{0,4}[:=]\s{0,4})("[^"\n]{0,4096}"|'[^'\n]{0,4096}'|[^\s"',]{1,4096})/g
const SECRET_WORDS = [
  /api[_-]?key|secret|token|passw(?:or)?d|pwd|credential/i,
  /private[_-]?key|access[_-]?key|session|cookie|authorization|dsn|webhook/i,
  /(?:^|[_.-])auth(?:$|[_.-])/i,
]
const secretName = (key: string) => SECRET_WORDS.some((word) => word.test(key))

export function redact(value: string, token: string): string {
  let text = stripInvisibleChars(value.replace(CONTROL, ''))

  if (token) text = text.split(token).join(REMOVED)
  for (const [pattern, replacement] of SECRETS) text = text.replace(pattern, replacement)

  return text.replace(PAIR, (match, prefix: string, key: string, value: string) => {
    if (!secretName(key)) return match
    const quote = value.startsWith('"') || value.startsWith("'") ? value[0] : ''

    return `${prefix}${quote}${REMOVED}${quote}`
  })
}

/** One line, cut at `max` characters after redaction. */
export function line(value: string, token: string, max: number): string {
  return redact(value, token).replace(/\s+/g, ' ').trim().slice(0, max)
}

/** Paragraphs kept, cut at `max` characters after redaction. */
export function block(value: string, token: string, max: number): string {
  return redact(value, token).trim().slice(0, max)
}
