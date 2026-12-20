import { privateHostReason } from '@/lib/net/safe-outbound'

export const MAX_ELICITATION_MESSAGE_CHARS = 2000
export const MAX_ELICITATION_URL_CHARS = 2048

const COLLAPSED_SENSITIVE = [
  'password',
  'passwd',
  'passphrase',
  'passcode',
  'senha',
  'apikey',
  'accesstoken',
  'refreshtoken',
  'authtoken',
  'bearertoken',
  'idtoken',
  'secretkey',
  'privatekey',
  'chaveprivada',
  'chaveapi',
  'clientsecret',
  'signingkey',
  'sshkey',
  'pgpkey',
  'encryptionkey',
  'credencial',
  'credential',
  'segredo',
  'secret',
  'pincode',
  'mfatoken',
  'mfacode',
  'verificationcode',
  'codigoverificacao',
  'cardnumber',
  'creditcard',
  'debitcard',
  'numerocartao',
  'cartao',
  'routingnumber',
]

const TOKEN_SENSITIVE = new Set([
  'pwd',
  'pin',
  'otp',
  'totp',
  '2fa',
  'cvv',
  'cvc',
  'csc',
  'pan',
  'iban',
  'ssn',
  'cpf',
  'token',
])

type UrlResult =
  { ok: true; url: string; host: string } | { ok: false; code: -32602; message: string }

function stripDiacritics(input: string): string {
  return input.normalize('NFD').replace(/[\u0300-\u036f]/gu, '')
}

function tokenizeWords(input: string): string[] {
  const spaced = stripDiacritics(input).replace(/([a-z0-9])([A-Z])/gu, '$1 $2')

  return spaced
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter(Boolean)
}

function textMatchesSensitive(raw: unknown): boolean {
  if (typeof raw !== 'string' || !raw.trim()) return false
  const stripped = stripDiacritics(raw).toLowerCase()
  const collapsed = stripped.replace(/[^a-z0-9]/gu, '')

  if (COLLAPSED_SENSITIVE.some((term) => collapsed.includes(term))) return true
  const words = tokenizeWords(raw)

  for (let i = 0; i < words.length; i++) {
    const word = words[i]!

    if (TOKEN_SENSITIVE.has(word)) return true
    if (i + 1 < words.length) {
      const pair = `${word}${words[i + 1]!}`

      if (COLLAPSED_SENSITIVE.some((term) => pair === term)) return true
    }
  }

  return false
}

export function isSensitiveField(key: string, prop: Record<string, unknown>): boolean {
  if (prop.format === 'password' || prop.writeOnly === true) return true

  return (
    textMatchesSensitive(key) ||
    textMatchesSensitive(prop.title) ||
    textMatchesSensitive(prop.description)
  )
}

function stripControlChars(input: string, keepNewlineTab: boolean): string {
  let out = ''

  for (const ch of input) {
    const code = ch.codePointAt(0) ?? 0

    if (
      code === 127 ||
      (code < 32 && (!keepNewlineTab || (code !== 9 && code !== 10 && code !== 13)))
    ) {
      if (!keepNewlineTab) out += ' '
      continue
    }
    out += ch
  }

  return out
}

export function parseElicitationMessage(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const clean = stripControlChars(raw, true).trim()

  if (!clean || Array.from(clean).length > MAX_ELICITATION_MESSAGE_CHARS) return null

  return clean
}

export function validateElicitationUrl(raw: unknown): UrlResult {
  if (typeof raw !== 'string') {
    return { ok: false, code: -32602, message: 'URL elicitation requires a string url.' }
  }
  const trimmed = raw.trim()

  if (!trimmed || trimmed.length > MAX_ELICITATION_URL_CHARS) {
    return {
      ok: false,
      code: -32602,
      message: 'URL elicitation exceeds maximum length or is empty.',
    }
  }
  const parsed = URL.parse(trimmed)

  if (!parsed || parsed.protocol !== 'https:' || !parsed.hostname) {
    return { ok: false, code: -32602, message: 'URL elicitation must use a valid https:// URL.' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, code: -32602, message: 'URL elicitation must not embed credentials.' }
  }
  const privateReason = privateHostReason(parsed)

  if (privateReason) {
    return { ok: false, code: -32602, message: `URL elicitation rejected: ${privateReason}.` }
  }

  return { ok: true, url: parsed.href, host: parsed.host }
}
